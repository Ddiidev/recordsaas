import { randomUUID } from 'node:crypto'
import http, { type Server } from 'node:http'
import path from 'node:path'
import Store from 'electron-store'
import log from 'electron-log/main'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { app, type IpcMainEvent } from 'electron'
import type {
  McpAction,
  McpEditorRequest,
  McpEditorResponse,
  McpServerStatus,
  McpSettings,
} from '../../../src/types/mcp'
import { MCP_OPERATIONS, MCP_TOOL_SCHEMAS, describeOperation, getMcpHelp } from '../../../src/lib/mcp/catalog'
import { appState } from '../state'
import type { RecordingGeometry } from '../state'
import { createEditorWindow } from '../windows/editor-window'
import { handleListSavedProjects } from '../ipc/handlers/file-system'

const DEFAULT_PORT = 32123
const MIN_PORT = 1024
const MAX_PORT = 65535
const store = new Store({ defaults: { mcp: { enabled: false, port: DEFAULT_PORT } } })

type McpJob = {
  id: string
  operation: string
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  createdAt: string
  updatedAt: string
  result?: unknown
  error?: string
  cancellable: boolean
  cancellationRequested?: boolean
  progress?: number
  cancel?: () => Promise<void>
}

type McpProjectLoadPayload = {
  videoPath: string
  metadataPath: string
  webcamVideoPath?: string
  audioPath?: string
  systemAudioPath?: string
  mediaAudioPath?: string
  originalProjectPath?: string
  recordingGeometry: RecordingGeometry
  scaleFactor: number
  mcpRequestId?: string
}

const jobs = new Map<string, McpJob>()
const editorRequests = new Map<
  string,
  { resolve: (value: McpEditorResponse) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
>()
const projectLoadRequests = new Map<
  string,
  { resolve: () => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
>()
let httpServer: Server | null = null
let serverStatus: McpServerStatus = { enabled: false, port: DEFAULT_PORT, running: false, endpoint: null }
let settingsQueue: Promise<unknown> = Promise.resolve()
let commandQueue: Promise<unknown> = Promise.resolve()

function serializeCommand<T>(execute: () => Promise<T>): Promise<T> {
  const result = commandQueue.then(execute)
  commandQueue = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

export const getMcpSettings = (): McpSettings => ({
  enabled: store.get('mcp.enabled', false) === true,
  port: store.get('mcp.port', DEFAULT_PORT) as number,
})

export function getMcpServerStatus(): McpServerStatus {
  return { ...serverStatus, ...getMcpSettings() }
}

const publishStatus = () => {
  serverStatus = { ...serverStatus, ...getMcpSettings() }
  for (const window of [appState.editorWin, appState.recorderWin]) {
    if (window && !window.isDestroyed()) window.webContents.send('mcp:status-changed', getMcpServerStatus())
  }
}

const toToolResult = (value: unknown, isError = false) => {
  const output = value && typeof value === 'object' ? value : { result: value }
  const text = JSON.stringify(output)
  return { content: [{ type: 'text' as const, text }], structuredContent: output as Record<string, unknown>, isError }
}

const requestEditor = (action: McpAction, input: unknown, timeoutMs = 10 * 60_000): Promise<McpEditorResponse> => {
  const editor = appState.editorWin
  if (!editor || editor.isDestroyed() || editor.webContents.isLoadingMainFrame()) {
    return Promise.reject(
      new Error('The editor is not ready. Open a project in RecordSaaS before calling editor tools.'),
    )
  }

  const request: McpEditorRequest = { id: randomUUID(), action, input }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      editorRequests.delete(request.id)
      reject(new Error(`Editor MCP request timed out after ${timeoutMs} ms.`))
    }, timeoutMs)
    editorRequests.set(request.id, { resolve, reject, timer })
    editor.webContents.send('mcp:renderer-request', request)
  })
}

export function handleMcpEditorResponse(event: IpcMainEvent, response: McpEditorResponse): void {
  if (!response || typeof response.id !== 'string' || event.sender !== appState.editorWin?.webContents) return
  const pending = editorRequests.get(response.id)
  if (!pending) return
  clearTimeout(pending.timer)
  editorRequests.delete(response.id)
  if (response.error) pending.reject(new Error(response.error))
  else pending.resolve(response)
}

export function rejectEditorMcpRequests(reason = 'The editor window closed before completing the MCP request.'): void {
  for (const [id, pending] of editorRequests) {
    clearTimeout(pending.timer)
    pending.reject(new Error(reason))
    editorRequests.delete(id)
  }
  for (const [id, pending] of projectLoadRequests) {
    clearTimeout(pending.timer)
    pending.reject(new Error(reason))
    projectLoadRequests.delete(id)
  }
}

export function handleMcpProjectLoadResponse(event: IpcMainEvent, payload: { id: string; error?: string }): void {
  if (!payload || typeof payload.id !== 'string' || event.sender !== appState.editorWin?.webContents) return
  const pending = projectLoadRequests.get(payload.id)
  if (!pending) return
  clearTimeout(pending.timer)
  projectLoadRequests.delete(payload.id)
  if (payload.error) pending.reject(new Error(payload.error))
  else pending.resolve()
}

function awaitProjectLoad(id: string, start: () => void): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      projectLoadRequests.delete(id)
      reject(new Error('Editor did not finish loading the project within 5 minutes.'))
    }, 5 * 60_000)
    projectLoadRequests.set(id, { resolve, reject, timer })
    try {
      start()
    } catch (error) {
      clearTimeout(timer)
      projectLoadRequests.delete(id)
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

async function openMcpProjectPayload(id: string, payload: McpProjectLoadPayload): Promise<void> {
  const editor = appState.editorWin
  if (editor && !editor.isDestroyed()) {
    await awaitProjectLoad(id, () => editor.webContents.send('project:open', { ...payload, mcpRequestId: id }))
    return
  }
  await awaitProjectLoad(id, () =>
    createEditorWindow(
      payload.videoPath,
      payload.metadataPath,
      payload.recordingGeometry,
      payload.webcamVideoPath,
      payload.audioPath,
      payload.systemAudioPath,
      payload.mediaAudioPath,
      payload.scaleFactor,
      payload.originalProjectPath,
      id,
    ),
  )
  appState.recorderWin?.close()
}

export async function importMcpProjectIntoEditor(projectFilePath: string) {
  if (!path.isAbsolute(projectFilePath)) throw new Error('Project imports require an absolute local path.')
  const { importProjectFromPath } = await import('./recording-manager')
  const mcpRequestId = randomUUID()
  return importProjectFromPath(projectFilePath, {
    targetEditor: true,
    onProjectOpened: (payload: McpProjectLoadPayload) => openMcpProjectPayload(mcpRequestId, payload),
  }).then((result) => {
    if (result.canceled) throw new Error('The project import was cancelled or failed.')
    return { success: true, filePath: result.filePath }
  })
}

export async function importMcpVideoIntoEditor(videoFilePath: string) {
  if (!path.isAbsolute(videoFilePath)) throw new Error('Video imports require an absolute local path.')
  const { openVideoPathInEditor } = await import('./recording-manager')
  const mcpRequestId = randomUUID()
  const result = await openVideoPathInEditor(videoFilePath, (payload) => openMcpProjectPayload(mcpRequestId, payload))
  return { success: true, filePath: result.filePath }
}

export function listMcpJobs() {
  return Array.from(jobs.values()).map(({ cancel: _cancel, ...job }) => job)
}

export async function cancelMcpJob(jobId: string) {
  const job = jobs.get(jobId)
  if (!job) throw new Error(`Unknown job "${jobId}".`)
  if (job.status !== 'running') return { jobId, status: job.status }
  if (!job.cancellable || !job.cancel)
    throw new Error(`Operation "${job.operation}" cannot be cancelled safely after it starts.`)
  await job.cancel()
  if (job.status === 'running') job.cancellationRequested = true
  job.updatedAt = new Date().toISOString()
  return { jobId, status: job.status, cancellationRequested: job.cancellationRequested === true }
}

function createServer(): McpServer {
  const server = new McpServer(
    { name: 'recordsaas-editor', version: app.getVersion() },
    {
      instructions:
        'RecordSaaS is a video editor. Start with editor_state, request editor_help for the relevant operation, call editor_command, then inspect state. The active timeline may be a main project or nested monitor: always include its contextId on edits. Timeline zoom changes viewport scale; zoom regions change the image. Cut regions suppress intervals and their overlapping visual effects in the output. Take positions are derived from ordered source clips and transitions.',
    },
  )

  server.registerTool(
    'editor_help',
    {
      title: 'RecordSaaS editor help',
      description:
        'Read concise editor concepts, supported operations, argument schemas and examples. Details load by topic or operation.',
      inputSchema: MCP_TOOL_SCHEMAS.help.shape,
    },
    async ({ topic, operation }) => {
      try {
        return toToolResult(getMcpHelp(topic, operation))
      } catch (error) {
        return toToolResult({ error: (error as Error).message }, true)
      }
    },
  )

  server.registerResource(
    'editor-guide',
    new ResourceTemplate('recordsaas://help/{topic}', { list: undefined }),
    {
      title: 'RecordSaaS editor guide',
      description: 'Detailed operation schemas, editor concepts and examples by topic.',
      mimeType: 'application/json',
    },
    async (_uri, { topic }) => ({
      contents: [
        {
          uri: `recordsaas://help/${topic}`,
          mimeType: 'application/json',
          text: JSON.stringify(getMcpHelp(String(topic))),
        },
      ],
    }),
  )

  server.registerResource(
    'editor-operation',
    new ResourceTemplate('recordsaas://operations/{operation}', { list: undefined }),
    {
      title: 'RecordSaaS editor operation',
      description: 'Exact input schema and effects for one editor operation.',
      mimeType: 'application/json',
    },
    async (_uri, { operation }) => ({
      contents: [
        {
          uri: `recordsaas://operations/${operation}`,
          mimeType: 'application/json',
          text: JSON.stringify(describeOperation(String(operation))),
        },
      ],
    }),
  )

  server.registerTool(
    'editor_state',
    {
      title: 'Inspect the RecordSaaS editor',
      description: 'Read editor status or one domain of the active project; lists are paginated.',
      inputSchema: MCP_TOOL_SCHEMAS.state.shape,
    },
    async (input) => {
      try {
        const parsed = MCP_TOOL_SCHEMAS.state.parse(input)
        if (parsed.section === 'jobs') {
          const jobs = listMcpJobs()
          return toToolResult({
            section: 'jobs',
            jobs: jobs.slice(parsed.offset, parsed.offset + parsed.limit),
            page: {
              offset: parsed.offset,
              limit: parsed.limit,
              total: jobs.length,
              nextOffset: parsed.offset + parsed.limit < jobs.length ? parsed.offset + parsed.limit : null,
            },
          })
        }
        if ((!appState.editorWin || appState.editorWin.isDestroyed()) && parsed.section === 'summary') {
          return toToolResult({
            contextId: 'main',
            context: { kind: 'main' },
            section: 'summary',
            data: null,
            summary: { projectOpen: false },
            server: getMcpServerStatus(),
          })
        }
        const response = await requestEditor('state', parsed)
        return toToolResult(response.result)
      } catch (error) {
        return toToolResult({ error: (error as Error).message }, true)
      }
    },
  )

  server.registerTool(
    'editor_command',
    {
      title: 'Control the RecordSaaS editor',
      description: 'Validate and execute one documented editor operation in the specified active context.',
      inputSchema: MCP_TOOL_SCHEMAS.command.shape,
    },
    async (input) => {
      try {
        const command = MCP_TOOL_SCHEMAS.command.parse(input)
        if (command.operation === 'job.cancel') {
          const { jobId } = MCP_OPERATIONS['job.cancel'].schema.parse(command.args) as { jobId: string }
          return toToolResult(await cancelMcpJob(jobId))
        }
        const definition = MCP_OPERATIONS[command.operation]
        if (!definition)
          throw new Error(
            `Unknown editor operation "${command.operation}". Call editor_help to list supported operations.`,
          )
        const args = definition.schema.parse(command.args)
        const requestInput = { operation: command.operation, contextId: command.contextId, args }
        if (command.operation === 'project.list') {
          const result = await handleListSavedProjects()
          if (!result.success) throw new Error(result.error || 'Could not list saved projects.')
          const { offset, limit } = args as { offset: number; limit: number }
          const projects = result.projects || []
          return toToolResult({
            ...result,
            projects: projects.slice(offset, offset + limit),
            page: {
              offset,
              limit,
              total: projects.length,
              nextOffset: offset + limit < projects.length ? offset + limit : null,
            },
          })
        }
        const execute = async () => {
          if (
            (!appState.editorWin || appState.editorWin.isDestroyed()) &&
            ['project.open', 'project.openVideo'].includes(command.operation)
          ) {
            if (command.contextId !== 'main') throw new Error('Opening a project requires contextId "main".')
            const { path } = args as { path: string }
            return command.operation === 'project.open'
              ? importMcpProjectIntoEditor(path)
              : importMcpVideoIntoEditor(path)
          }
          return (await requestEditor('command', requestInput)).result
        }
        if (!definition.longRunning) {
          return toToolResult(await serializeCommand(execute))
        }
        const id = randomUUID()
        const now = new Date().toISOString()
        const job: McpJob = {
          id,
          operation: command.operation,
          status: 'running',
          createdAt: now,
          updatedAt: now,
          cancellable: command.operation === 'export.start',
        }
        jobs.set(id, job)
        if (job.cancellable)
          job.cancel = async () => {
            await requestEditor(
              'command',
              { operation: 'export.cancel', contextId: command.contextId, args: {} },
              10_000,
            )
          }
        if (command.operation === 'export.start') Object.assign(requestInput, { jobId: id })
        void serializeCommand(execute)
          .then((result) => {
            if (command.operation === 'export.start') return
            if (job.status === 'cancelled') return
            job.result = result
            job.status = 'completed'
            job.updatedAt = new Date().toISOString()
          })
          .catch((error: unknown) => {
            if (job.status === 'cancelled') return
            job.error = error instanceof Error ? error.message : String(error)
            job.status = 'failed'
            job.updatedAt = new Date().toISOString()
          })
        return toToolResult({ jobId: id, status: job.status, operation: job.operation })
      } catch (error) {
        return toToolResult({ error: (error as Error).message }, true)
      }
    },
  )

  server.registerTool(
    'editor_preview',
    {
      title: 'Capture the editor preview',
      description: 'Seek the active timeline and return the rendered composition image.',
      inputSchema: MCP_TOOL_SCHEMAS.preview.shape,
    },
    async (input) => {
      try {
        const parsed = MCP_TOOL_SCHEMAS.preview.parse(input)
        const response = await serializeCommand(async () => {
          const contents = appState.editorWin?.webContents
          if (!contents || contents.isDestroyed())
            throw new Error('Open a project in the editor before requesting a preview.')
          const throttling = contents.getBackgroundThrottling()
          contents.setBackgroundThrottling(false)
          try {
            return await requestEditor('preview', parsed, 20_000)
          } finally {
            if (!contents.isDestroyed()) contents.setBackgroundThrottling(throttling)
          }
        })
        if (!response.image) throw new Error('The editor did not return a preview image.')
        return {
          content: [
            { type: 'image', data: response.image, mimeType: response.mimeType || 'image/png' },
            { type: 'text', text: JSON.stringify({ time: response.time, contextId: response.result }) },
          ],
        }
      } catch (error) {
        return toToolResult({ error: (error as Error).message }, true)
      }
    },
  )

  return server
}

const handleHttpRequest = async (request: http.IncomingMessage, response: http.ServerResponse) => {
  if (request.url !== '/mcp' || request.method !== 'POST') {
    response
      .writeHead(404, { 'content-type': 'application/json' })
      .end(JSON.stringify({ error: 'MCP endpoint is POST /mcp.' }))
    return
  }
  try {
    const server = createServer()
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    await server.connect(transport)
    try {
      await transport.handleRequest(request, response)
    } finally {
      await transport.close()
      await server.close()
    }
  } catch (error) {
    log.error('[MCP] Request failed:', error)
    if (!response.headersSent) response.writeHead(500, { 'content-type': 'application/json' })
    if (!response.writableEnded)
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
  }
}

async function stopServer() {
  const current = httpServer
  httpServer = null
  if (current) {
    await new Promise<void>((resolve) => {
      current.close(() => resolve())
      current.closeAllConnections()
    })
  }
  serverStatus = { ...getMcpSettings(), running: false, endpoint: null }
}

async function startServer() {
  if (httpServer) await stopServer()
  const settings = getMcpSettings()
  if (!settings.enabled) {
    serverStatus = { ...settings, running: false, endpoint: null }
    publishStatus()
    return getMcpServerStatus()
  }
  if (!Number.isInteger(settings.port) || settings.port < MIN_PORT || settings.port > MAX_PORT) {
    serverStatus = {
      ...settings,
      running: false,
      endpoint: null,
      error: `Port must be an integer from ${MIN_PORT} to ${MAX_PORT}.`,
    }
    publishStatus()
    return getMcpServerStatus()
  }
  await new Promise<void>((resolve, reject) => {
    const next = http.createServer((request, response) => {
      void handleHttpRequest(request, response)
    })
    next.once('error', reject)
    next.listen(settings.port, '127.0.0.1', () => {
      next.removeListener('error', reject)
      httpServer = next
      resolve()
    })
  }).catch((error: NodeJS.ErrnoException) => {
    serverStatus = {
      ...settings,
      running: false,
      endpoint: null,
      error: error.code === 'EADDRINUSE' ? `Port ${settings.port} is already in use.` : error.message,
    }
  })
  if (httpServer) serverStatus = { ...settings, running: true, endpoint: `http://127.0.0.1:${settings.port}/mcp` }
  publishStatus()
  return getMcpServerStatus()
}

export async function configureMcpSettings(update: Partial<McpSettings>) {
  const next = settingsQueue.then(async () => {
    if (update.enabled !== undefined) store.set('mcp.enabled', update.enabled === true)
    if (update.port !== undefined) store.set('mcp.port', update.port)
    return startServer()
  })
  settingsQueue = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}

export async function initializeMcpServer() {
  serverStatus = { ...getMcpSettings(), running: false, endpoint: null }
  return startServer()
}

export async function stopMcpServer() {
  await stopServer()
  publishStatus()
}

export function registerMcpServerExit() {
  app.once('before-quit', () => {
    void stopMcpServer()
  })
}

export function handleMcpJobUpdate(
  event: IpcMainEvent,
  update: { jobId: string; progress?: number; result?: unknown; error?: string },
) {
  if (!update || typeof update.jobId !== 'string' || event.sender !== appState.editorWin?.webContents) return
  const job = jobs.get(update.jobId)
  if (!job || job.operation !== 'export.start' || job.status !== 'running') return
  job.updatedAt = new Date().toISOString()
  if (update.result !== undefined) {
    job.result = update.result
    job.status = 'completed'
  } else if (update.error) {
    job.error = update.error
    job.status = update.error === 'Export cancelled.' ? 'cancelled' : 'failed'
  } else if (update.progress !== undefined) {
    job.progress = Math.max(0, Math.min(100, update.progress))
  }
}

export function handleMcpJobCancellation(event: IpcMainEvent, jobId: string) {
  if (event.sender !== appState.editorWin?.webContents || typeof jobId !== 'string') return
  const job = jobs.get(jobId)
  if (!job || job.operation !== 'export.start' || job.status !== 'running') return
  void cancelMcpJob(jobId).catch((error) => log.warn('[MCP] Could not cancel export job:', error))
}
