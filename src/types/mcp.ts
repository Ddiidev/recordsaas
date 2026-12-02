export type McpSettings = {
  enabled: boolean
  port: number
}

export type McpServerStatus = McpSettings & {
  running: boolean
  endpoint: string | null
  error?: string
}

export type McpAction = 'help' | 'state' | 'command' | 'preview'

export type McpEditorRequest = {
  id: string
  action: McpAction
  input: unknown
}

export type McpEditorResponse = {
  id: string
  result?: unknown
  image?: string
  mimeType?: string
  time?: number
  error?: string
}

export type McpImportedAsset = {
  kind: 'audio' | 'image' | 'video'
  path: string
  name: string
  duration?: number
  hasAudioTrack?: boolean
  isSeekableProxy?: boolean
  originalPath?: string
}

export type McpAudioSilenceDetectionRequest = {
  filePath: string
  thresholdDb: number
  minimumSilenceSeconds: number
}

export type McpAudioSilenceRange = {
  startSeconds: number
  endSeconds: number
}

export type McpAudioSilenceDetectionResult = {
  durationSeconds: number | null
  silences: McpAudioSilenceRange[]
}
