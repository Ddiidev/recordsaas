import type { ExportSettings } from '../../components/editor/ExportModal'
import { beginEditorHistoryBatch, finishEditorHistoryBatch, useEditorStore } from '../../store/editorStore'
import type { EditorActions, EditorState, TimelineRegion } from '../../types'
import type { McpEditorRequest, McpEditorResponse } from '../../types/mcp'
import {
  getMcpHelp,
  MCP_OPERATIONS,
  MCP_TOOL_SCHEMAS,
  parseOperationArgs,
  parseRegionUpdates,
  selectEditorState,
} from './catalog'
import { CONTENT_ROOT_LANE_ID, buildTimelineSegments } from '../timeline-lanes'
import { positionTakes } from '../takes'
import { toMediaUrl } from '../media-url'

type EditorStateWithActions = ReturnType<typeof useEditorStore.getState>
type McpDispatchCallbacks = {
  saveProject: (name?: string) => Promise<{ success: boolean; filePath?: string; error?: string }>
  startExport: (settings: ExportSettings, outputPath: string, jobId: string) => Promise<void>
  cancelExport: () => void | Promise<void>
}

const callAction = async (name: keyof EditorActions, ...args: unknown[]): Promise<unknown> => {
  const action = (useEditorStore.getState() as unknown as Record<string, unknown>)[name]
  if (typeof action !== 'function') throw new Error(`Editor action "${name}" is not available.`)
  return Reflect.apply(action, undefined, args)
}

const getContextId = (state: Pick<EditorState, 'assetTimelineEditing'>) =>
  state.assetTimelineEditing ? `monitor:${state.assetTimelineEditing.monitorId}` : 'main'

const getRegions = (state: EditorState): TimelineRegion[] => [
  ...Object.values(state.zoomRegions),
  ...Object.values(state.cutRegions),
  ...Object.values(state.speedRegions),
  ...Object.values(state.blurRegions),
  ...Object.values(state.swapRegions),
  ...Object.values(state.temporalPropertiesRegions),
  ...Object.values(state.mediaAudioRegions),
  ...Object.values(state.changeSoundRegions),
  ...Object.values(state.floatingMonitorRegions),
]

const getRegion = (state: EditorState, id: string): TimelineRegion | undefined =>
  getRegions(state).find((region) => region.id === id)

const validateRegionLane = (state: EditorState, type: TimelineRegion['type'], laneId?: string) => {
  if (!laneId) return
  const contentRoot = type === 'cut' || type === 'change-sound'
  if (contentRoot) {
    if (laneId !== CONTENT_ROOT_LANE_ID) throw new Error(`${type} regions must remain in the locked Content Root lane.`)
    return
  }
  const lane = state.timelineLanes.find((candidate) => candidate.id === laneId)
  if (!lane) throw new Error(`Unknown timeline lane "${laneId}".`)
  if (lane.isContentRootLane || lane.isCutLane || lane.isChangeSoundLane || lane.id === CONTENT_ROOT_LANE_ID) {
    throw new Error(`The protected lane "${laneId}" does not accept ${type} regions.`)
  }
}

const validatePortraitWebcamLayout = (
  aspectRatio: EditorState['aspectRatio'],
  mode: string | undefined,
  position: string | undefined,
) => {
  if (mode === 'vertical' && aspectRatio !== '9:16') {
    throw new Error('The vertical webcam layout requires a 9:16 project.')
  }
  if (mode === 'vertical' && position !== undefined && !['top-center', 'center-center', 'bottom-center'].includes(position)) {
    throw new Error('The vertical webcam layout supports only top-center, center-center, or bottom-center placement.')
  }
  if (position === 'center-center' && mode !== 'vertical') {
    throw new Error('The center webcam anchor is available only in the vertical layout.')
  }
}

const prepareBackground = async (input: Record<string, unknown>) => {
  const background = { ...input }
  if (background.type === 'image' || (!background.type && background.imagePath)) {
    const path = typeof background.imagePath === 'string' ? background.imagePath : ''
    if (!path) throw new Error('Image backgrounds require imagePath pointing to a local image file.')
    const asset = await window.electronAPI.importMcpMediaAsset('image', path)
    background.imagePath = asset.path
    background.imageUrl = toMediaUrl(asset.path)
  }
  return background
}

const prepareRegionUpdates = async (type: TimelineRegion['type'], input: unknown) => {
  const updates = parseRegionUpdates(type, input)
  if (type === 'temporal-properties' && updates.mainScreen) {
    const mainScreen = updates.mainScreen as Record<string, unknown>
    if (mainScreen.background) {
      updates.mainScreen = {
        ...mainScreen,
        background: await prepareBackground(mainScreen.background as Record<string, unknown>),
      }
    }
  }
  return updates
}

const requireContext = (state: EditorState, operation: string, contextId?: string) => {
  const currentContextId = getContextId(state)
  if (operation !== 'project.list' && operation !== 'job.cancel' && contextId !== currentContextId) {
    throw new Error(
      `Context mismatch for "${operation}": active context is "${currentContextId}"; provide that exact contextId.`,
    )
  }
  if (
    state.assetTimelineEditing &&
    [
      'project.open',
      'project.openVideo',
      'export.start',
      'export.cancel',
      'take.mode',
      'take.initialize',
      'take.select',
      'take.split',
      'take.trim',
      'take.move',
      'take.duplicate',
      'take.replaceSource',
      'take.rename',
      'take.delete',
      'take.update',
      'take.transition',
      'camera.visibility',
      'camera.layout',
      'camera.position',
      'camera.style',
      'audio.microphone',
      'audio.system',
      'audio.offset',
      'monitor.remove',
      'monitor.edit.begin',
      'cursor.configure',
    ].includes(operation)
  ) {
    throw new Error(
      `Operation "${operation}" is only available in the main project context. Finish the monitor edit first.`,
    )
  }
  if (
    operation.startsWith('take.') &&
    !['take.mode', 'take.initialize'].includes(operation) &&
    !state.takeModeEnabled
  ) {
    throw new Error(`Operation "${operation}" requires Take Mode to be enabled.`)
  }
  if (operation === 'monitor.edit.begin' && state.assetTimelineEditing) {
    throw new Error('A monitor timeline is already active. Finish that edit before opening another monitor.')
  }
  if (operation === 'monitor.edit.finish' && !state.assetTimelineEditing) {
    throw new Error('No nested monitor timeline is active.')
  }
}

const getNewKey = (before: Record<string, unknown>, after: Record<string, unknown>, label: string): string => {
  const key = Object.keys(after).find((candidate) => !(candidate in before))
  if (!key) throw new Error(`${label} was not created. Check timeline duration, source media and lane constraints.`)
  return key
}

type TimeInterval = { start: number; end: number }

const mergeIntervals = (intervals: TimeInterval[]): TimeInterval[] =>
  intervals
    .filter((interval) => Number.isFinite(interval.start) && Number.isFinite(interval.end) && interval.end > interval.start)
    .sort((a, b) => a.start - b.start)
    .reduce((merged, interval) => {
      const previous = merged[merged.length - 1]
      if (previous && interval.start <= previous.end) previous.end = Math.max(previous.end, interval.end)
      else merged.push({ ...interval })
      return merged
    }, [] as TimeInterval[])

const subtractIntervals = (intervals: TimeInterval[], excluded: TimeInterval[]): TimeInterval[] => {
  let remaining = mergeIntervals(intervals)
  for (const cut of mergeIntervals(excluded)) {
    remaining = remaining.flatMap((interval) => {
      if (cut.end <= interval.start || cut.start >= interval.end) return [interval]
      const fragments: TimeInterval[] = []
      if (cut.start > interval.start) fragments.push({ start: interval.start, end: cut.start })
      if (cut.end < interval.end) fragments.push({ start: cut.end, end: interval.end })
      return fragments
    })
  }
  return remaining
}

const roundMilliseconds = (value: number): number => Math.round(value * 1000) / 1000

const getRegionCollection = (state: EditorState, type: TimelineRegion['type']): Record<string, TimelineRegion> => {
  switch (type) {
    case 'zoom':
      return state.zoomRegions
    case 'cut':
      return state.cutRegions
    case 'speed':
      return state.speedRegions
    case 'blur':
      return state.blurRegions
    case 'swap':
      return state.swapRegions
    case 'temporal-properties':
      return state.temporalPropertiesRegions
    case 'media-audio':
      return state.mediaAudioRegions
    case 'change-sound':
      return state.changeSoundRegions
    case 'floating-monitor':
      return state.floatingMonitorRegions
  }
}

const createRegion = async (args: Record<string, unknown>) => {
  const regionType = String(args.regionType) as TimelineRegion['type']
  const properties = await prepareRegionUpdates(regionType, args.properties || {})
  const stateBefore = useEditorStore.getState() as EditorStateWithActions
  const collectionBefore = getRegionCollection(stateBefore, regionType)
  const startTime = typeof args.startTime === 'number' ? args.startTime : stateBefore.currentTime
  const duration = typeof args.duration === 'number' ? args.duration : undefined
  const requestedLaneId = (args.laneId || properties.laneId) as string | undefined

  validateRegionLane(stateBefore, regionType, requestedLaneId)
  if (regionType === 'temporal-properties') {
    const webcam = properties.webcam as
      | { layout?: { mode?: string }; position?: { pos?: string } }
      | undefined
    validatePortraitWebcamLayout(stateBefore.aspectRatio, webcam?.layout?.mode, webcam?.position?.pos)
  }
  if (['change-sound', 'temporal-properties'].includes(regionType) && stateBefore.assetTimelineEditing) {
    throw new Error(`${regionType} regions are only supported in the main project timeline.`)
  }

  const common: Record<string, unknown> = { ...properties, startTime, ...(duration !== undefined ? { duration } : {}) }
  if (regionType === 'cut') {
    const cutProperties = { ...common, laneId: CONTENT_ROOT_LANE_ID } as Record<string, unknown>
    delete cutProperties.type
    delete cutProperties.id
    await callAction('addCutRegion', cutProperties)
  } else if (regionType === 'media-audio') {
    if (!stateBefore.mediaAudioClip) throw new Error('Import a media-audio asset before creating its timeline region.')
    await callAction('addMediaAudioRegion', { ...common, ...(requestedLaneId ? { laneId: requestedLaneId } : {}) })
  } else if (regionType === 'change-sound') {
    const changeSound = { ...common }
    delete changeSound.laneId
    delete changeSound.sourceKey
    delete changeSound.isMuted
    delete changeSound.volume
    delete changeSound.fadeInDuration
    delete changeSound.fadeOutDuration
    await callAction('addChangeSoundRegion', changeSound)
  } else if (regionType === 'floating-monitor') {
    const monitorId = String(properties.monitorId || '')
    if (!monitorId) throw new Error('Set properties.monitorId to an imported monitor asset ID.')
    if (!stateBefore.floatingMonitors[monitorId]) throw new Error(`Unknown monitor asset "${monitorId}".`)
    await callAction('addFloatingMonitorRegion', monitorId, {
      startTime,
      ...(requestedLaneId ? { laneId: requestedLaneId } : {}),
    })
  } else {
    const actionByType: Record<string, keyof EditorActions> = {
      zoom: 'addZoomRegion',
      speed: 'addSpeedRegion',
      blur: 'addBlurRegion',
      swap: 'addSwapRegion',
      'temporal-properties': 'addTemporalPropertiesRegion',
    }
    const action = actionByType[regionType]
    if (!action) throw new Error(`Unsupported region type "${regionType}".`)
    const previousTime = stateBefore.currentTime
    if (startTime !== previousTime) await callAction('setCurrentTime', startTime)
    try {
      await callAction(action)
    } finally {
      if (startTime !== previousTime) await callAction('setCurrentTime', previousTime)
    }
  }

  const stateAfter = useEditorStore.getState() as EditorStateWithActions
  const id = getNewKey(collectionBefore, getRegionCollection(stateAfter, regionType), `${regionType} region`)
  const updates: Record<string, unknown> = {
    ...properties,
    startTime,
    ...(duration !== undefined ? { duration } : {}),
    ...(requestedLaneId ? { laneId: requestedLaneId } : {}),
  }
  if (regionType === 'cut' || regionType === 'change-sound') updates.laneId = CONTENT_ROOT_LANE_ID
  delete updates.id
  delete updates.type
  if (regionType === 'floating-monitor') delete updates.monitorId
  if (Object.keys(updates).length) await callAction('updateRegion', id, updates)
  const result = getRegion(useEditorStore.getState() as EditorState, id)
  if (!result) throw new Error(`${regionType} region "${id}" disappeared after creation.`)
  return { id, region: result, contextId: getContextId(useEditorStore.getState()) }
}

const waitForPreviewPaint = async (video: HTMLVideoElement | null) => {
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  if (!video) return
  const deadline = performance.now() + 12_000
  const waitForDecodedFrame = async () => {
    let stable = 0
    while (stable < 3) {
      if (video.error) throw new Error(`Preview media failed to decode: ${video.error.message || video.error.code}`)
      if (performance.now() >= deadline) throw new Error('Preview media did not finish seeking within 12 seconds.')
      stable = !video.seeking && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ? stable + 1 : 0
      await new Promise<void>((resolve) => window.setTimeout(resolve, 25))
    }
  }
  await waitForDecodedFrame()
  if (!('requestVideoFrameCallback' in video)) return
  await new Promise<void>((resolve) => {
    const timeout = window.setTimeout(() => {
      video.cancelVideoFrameCallback(callbackId)
      resolve()
    }, 1800)
    const callbackId = video.requestVideoFrameCallback(() => {
      window.clearTimeout(timeout)
      resolve()
    })
  })
  await waitForDecodedFrame()
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
}

const capturePreview = async (input: unknown) => {
  const parsed = MCP_TOOL_SCHEMAS.preview.parse(input)
  const before = useEditorStore.getState() as EditorStateWithActions
  const currentContext = getContextId(before)
  if (parsed.contextId && parsed.contextId !== currentContext) {
    throw new Error(`Context mismatch: active timeline is "${currentContext}".`)
  }
  const requestedTime = Math.max(0, Math.min(Math.max(0, before.duration - 1 / 30), parsed.time ?? before.currentTime))
  const segments = buildTimelineSegments(before.duration, before.cutRegions, before.speedRegions, before.timelineLanes)
  let effectiveTime = requestedTime
  const containing = segments.find((segment) => requestedTime >= segment.start && requestedTime < segment.end)
  if (containing?.isCut) {
    const nextVisible = segments.find((segment) => !segment.isCut && segment.start >= containing.end)
    const previousVisible = [...segments].reverse().find((segment) => !segment.isCut && segment.end <= containing.start)
    if (nextVisible) effectiveTime = Math.min(nextVisible.end - 0.001, nextVisible.start + 0.001)
    else if (previousVisible) effectiveTime = Math.max(previousVisible.start, previousVisible.end - 0.001)
    else throw new Error('The active timeline contains no visible frame outside cut regions.')
  }

  if (before.isPlaying) await callAction('setPlaying', false)
  try {
    await callAction('setCurrentTime', Math.max(0, effectiveTime))
    const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-mcp-preview="true"]')
    if (!canvas) throw new Error('The rendered preview canvas is not available. Open a project in the editor first.')
    const video = document.querySelector<HTMLVideoElement>('#mcp-preview-source')
    await waitForPreviewPaint(video)
    let dataUrl: string
    try {
      dataUrl = canvas.toDataURL('image/png')
    } catch (error) {
      throw new Error(`Could not read the rendered preview: ${error instanceof Error ? error.message : String(error)}`)
    }
    const image = dataUrl.slice(dataUrl.indexOf(',') + 1)
    if (!image) throw new Error('The rendered preview canvas returned no image data.')
    return { image, mimeType: 'image/png', time: effectiveTime, contextId: currentContext }
  } finally {
    if (before.isPlaying) await callAction('setPlaying', true)
  }
}

const executeOperation = async (
  operation: string,
  contextId: string | undefined,
  inputArgs: unknown,
  jobId: string | undefined,
  callbacks: McpDispatchCallbacks,
) => {
  const args = parseOperationArgs(operation, inputArgs)
  const state = useEditorStore.getState() as EditorStateWithActions
  requireContext(state, operation, contextId)
  const get = () => useEditorStore.getState() as EditorStateWithActions
  const id = String(args.id ?? '')
  const ensureExists = (candidate: string) => {
    const current = get()
    const region = getRegion(current, candidate)
    const take = current.takes.find((item) => item.id === candidate)
    const monitor = current.floatingMonitors[candidate]
    if (!region && !take && !monitor && !(candidate in current.presets))
      throw new Error(`Unknown editor object ID "${candidate}".`)
    return { region, take, monitor }
  }

  switch (operation) {
    case 'project.list': {
      const result = await window.electronAPI.listSavedProjects()
      if (!result.success) throw new Error(result.error || 'Could not list saved projects.')
      return {
        success: true,
        rootPath: result.rootPath,
        projects: result.projects || [],
        contextId: getContextId(get()),
      }
    }
    case 'project.open': {
      const result = await window.electronAPI.importMcpProject(String(args.path))
      if (!result?.success) throw new Error('Could not open the .rsproj file.')
      return { ...result, contextId: getContextId(get()) }
    }
    case 'project.openVideo': {
      const result = await window.electronAPI.importMcpVideo(String(args.path))
      if (!result?.success) throw new Error('Could not start a project from the local video.')
      return { ...result, contextId: getContextId(get()) }
    }
    case 'project.save': {
      if (!get().videoPath) throw new Error('No video project is open to save.')
      const result = await callbacks.saveProject(typeof args.name === 'string' ? args.name : undefined)
      if (!result.success) throw new Error(result.error || 'Project save failed.')
      return { ...result, contextId: getContextId(get()) }
    }
    case 'playback.seek': {
      await callAction('setCurrentTime', Math.min(Number(args.time), get().duration))
      return { currentTime: get().currentTime, contextId: getContextId(get()) }
    }
    case 'playback.play':
      await callAction('setPlaying', true)
      return { isPlaying: get().isPlaying, currentTime: get().currentTime, contextId: getContextId(get()) }
    case 'playback.pause':
      await callAction('setPlaying', false)
      return { isPlaying: get().isPlaying, currentTime: get().currentTime, contextId: getContextId(get()) }
    case 'playback.frame':
      await callAction(args.direction === 'next' ? 'seekToNextFrame' : 'seekToPreviousFrame')
      return { currentTime: get().currentTime, contextId: getContextId(get()) }
    case 'history.undo': {
      const temporal = useEditorStore.temporal.getState()
      if (!temporal.pastStates.length) throw new Error('There is no editor history to undo.')
      temporal.undo()
      return { applied: true, contextId: getContextId(get()) }
    }
    case 'history.redo': {
      const temporal = useEditorStore.temporal.getState()
      if (!temporal.futureStates.length) throw new Error('There is no editor history to redo.')
      temporal.redo()
      return { applied: true, contextId: getContextId(get()) }
    }
    case 'timeline.zoom':
      await callAction('setTimelineZoom', Number(args.factor))
      return { timelineZoom: get().timelineZoom, contextId: getContextId(get()) }
    case 'timeline.lane.add': {
      const before = new Set(get().timelineLanes.map((lane) => lane.id))
      await callAction('addTimelineLane')
      const lane = get().timelineLanes.find((candidate) => !before.has(candidate.id))
      if (!lane) throw new Error('Timeline lane was not created.')
      return { lane, contextId: getContextId(get()) }
    }
    case 'timeline.lane.update':
    case 'timeline.lane.move':
    case 'timeline.lane.remove': {
      const laneId = String(args.laneId)
      const lane = get().timelineLanes.find((candidate) => candidate.id === laneId)
      if (!lane) throw new Error(`Unknown timeline lane "${laneId}".`)
      if (operation === 'timeline.lane.update') await callAction('renameTimelineLane', laneId, args.name)
      if (operation === 'timeline.lane.move') {
        const beforeOrder = get()
          .timelineLanes.map((item) => item.id)
          .join('\0')
        await callAction('moveTimelineLane', laneId, args.direction)
        if (
          get()
            .timelineLanes.map((item) => item.id)
            .join('\0') === beforeOrder
        )
          throw new Error(`Lane "${laneId}" cannot move ${args.direction}; it is already at that edge.`)
      }
      if (operation === 'timeline.lane.remove') {
        if (lane.isContentRootLane || lane.isCutLane || lane.isChangeSoundLane || lane.id === CONTENT_ROOT_LANE_ID)
          throw new Error('Protected system lanes cannot be removed.')
        if (getRegions(get()).some((region) => region.laneId === laneId))
          throw new Error('Move or delete every region in this lane before removing it.')
        await callAction('removeTimelineLane', laneId)
        if (get().timelineLanes.some((candidate) => candidate.id === laneId))
          throw new Error(`Lane "${laneId}" could not be removed.`)
        return { removedLaneId: laneId, contextId: getContextId(get()) }
      }
      return {
        lane: get().timelineLanes.find((candidate) => candidate.id === laneId) || null,
        contextId: getContextId(get()),
      }
    }
    case 'region.add':
      return createRegion(args)
    case 'region.select':
      if (args.id && !getRegion(get(), String(args.id))) throw new Error(`Unknown timeline region "${args.id}".`)
      await callAction('setSelectedRegionId', args.id)
      return { selectedRegionId: get().selectedRegionId, contextId: getContextId(get()) }
    case 'region.update': {
      const existing = getRegion(get(), id)
      if (!existing) throw new Error(`Unknown timeline region "${id}".`)
      const updates = await prepareRegionUpdates(existing.type, args.updates)
      if (existing.type === 'temporal-properties' && updates.webcam) {
        const webcamUpdate = updates.webcam as {
          layout?: { mode?: string }
          position?: { pos?: string }
        }
        const webcam = existing.webcam
        validatePortraitWebcamLayout(
          get().aspectRatio,
          webcamUpdate.layout?.mode ?? webcam.layout.mode,
          webcamUpdate.position?.pos ?? webcam.position.pos,
        )
      }
      validateRegionLane(get(), existing.type, updates.laneId as string | undefined)
      await callAction('updateRegion', id, updates)
      return { id, region: getRegion(get(), id), contextId: getContextId(get()) }
    }
    case 'region.duplicate': {
      const existing = getRegion(get(), id)
      if (!existing) throw new Error(`Unknown timeline region "${id}".`)
      const before = getRegionCollection(get(), existing.type)
      await callAction('duplicateRegion', id)
      const newId = getNewKey(before, getRegionCollection(get(), existing.type), 'Region duplicate')
      return { id: newId, region: getRegion(get(), newId), contextId: getContextId(get()) }
    }
    case 'region.delete': {
      const existing = getRegion(get(), id)
      if (!existing) throw new Error(`Unknown timeline region "${id}".`)
      await callAction('deleteRegion', id)
      if (getRegion(get(), id)) throw new Error(`Region "${id}" could not be deleted.`)
      return { deletedRegionId: id, affectedType: existing.type, contextId: getContextId(get()) }
    }
    case 'region.split': {
      const existing = getRegion(get(), id)
      if (!existing) throw new Error(`Unknown timeline region "${id}".`)
      const splitter: Record<string, keyof EditorActions> = {
        'media-audio': 'splitMediaAudioRegion',
        'change-sound': 'splitChangeSoundRegion',
        'floating-monitor': 'splitFloatingMonitorRegion',
      }
      const action = splitter[existing.type]
      if (!action) throw new Error(`Splitting region type "${existing.type}" is unsupported.`)
      if (Number(args.time) <= existing.startTime || Number(args.time) >= existing.startTime + existing.duration)
        throw new Error('Split time must be inside the region, leaving two non-empty segments.')
      const before = getRegionCollection(get(), existing.type)
      await callAction(action, id, Number(args.time))
      const newId = getNewKey(before, getRegionCollection(get(), existing.type), 'Region split')
      return { original: getRegion(get(), id), created: getRegion(get(), newId), contextId: getContextId(get()) }
    }
    case 'region.adaptAudioToCuts': {
      const region = getRegion(get(), id)
      if (region?.type !== 'media-audio') throw new Error(`Region "${id}" is not a media-audio region.`)
      const before = JSON.stringify(get().mediaAudioRegions)
      await callAction('adaptMediaAudioToCuts', id)
      if (before === JSON.stringify(get().mediaAudioRegions))
        throw new Error('Audio region could not be adapted to the current cuts.')
      return { regions: get().mediaAudioRegions, contextId: getContextId(get()) }
    }
    case 'region.applySpeedToAll':
      await callAction('applySpeedToAll', args.speed)
      return { speedRegions: get().speedRegions, contextId: getContextId(get()) }
    case 'region.applyAnimationToAll':
      await callAction('applyAnimationSettingsToAll', {
        transitionDuration: args.transitionDuration,
        easing: args.easing,
        zoomLevel: args.zoomLevel,
      })
      return { zoomRegions: get().zoomRegions, contextId: getContextId(get()) }
    case 'take.mode':
      await callAction('setTakeModeEnabled', args.enabled)
      if (get().takeModeEnabled !== args.enabled)
        throw new Error('Take Mode cannot be changed in the current editor state.')
      return {
        enabled: get().takeModeEnabled,
        duration: get().duration,
        takes: positionTakes(get().takes, get().takeTransitions),
        contextId: getContextId(get()),
      }
    case 'take.initialize':
      if (get().sourceDuration <= 0) throw new Error('Take Mode needs a project with a positive source duration.')
      await callAction('initializeTakes', args.boundaries)
      if (get().takes.length === 0) throw new Error('The editor could not initialize any takes from this source.')
      return {
        takes: positionTakes(get().takes, get().takeTransitions),
        duration: get().duration,
        contextId: getContextId(get()),
      }
    case 'take.select':
      if (args.id && !get().takes.some((take) => take.id === args.id)) throw new Error(`Unknown take "${args.id}".`)
      await callAction('selectTake', args.id)
      return { selectedTakeId: get().selectedTakeId, contextId: getContextId(get()) }
    case 'take.split': {
      const before = get().takes.map((take) => take.id)
      if (!get().takes.some((take) => take.id === id)) throw new Error(`Unknown take "${id}".`)
      await callAction('splitTake', id, args.offset)
      const created = get().takes.find((take) => !before.includes(take.id))
      if (!created)
        throw new Error(
          'Take split was rejected by the editor. Check the take-local split offset and minimum segment length.',
        )
      return {
        createdTakeId: created.id,
        takes: positionTakes(get().takes, get().takeTransitions),
        contextId: getContextId(get()),
      }
    }
    case 'take.trim': {
      const before = get().takes.find((take) => take.id === id)
      if (!before) throw new Error(`Unknown take "${id}".`)
      await callAction('trimTake', id, args.edge, args.delta)
      const take = get().takes.find((candidate) => candidate.id === id) || null
      if (JSON.stringify(take) === JSON.stringify(before) && args.delta !== 0)
        throw new Error('Take trim was rejected by source boundaries or minimum take length.')
      return { take, takes: positionTakes(get().takes, get().takeTransitions), contextId: getContextId(get()) }
    }
    case 'take.move': {
      if (!get().takes.some((take) => take.id === id)) throw new Error(`Unknown take "${id}".`)
      const beforeOrder = get()
        .takes.map((take) => take.id)
        .join('\0')
      await callAction('moveTake', id, args.direction)
      if (
        get()
          .takes.map((take) => take.id)
          .join('\0') === beforeOrder
      )
        throw new Error(`Take "${id}" cannot move ${args.direction}; it is already at that edge.`)
      return { takes: positionTakes(get().takes, get().takeTransitions), contextId: getContextId(get()) }
    }
    case 'take.duplicate': {
      const before = get().takes.map((take) => take.id)
      if (!before.includes(id)) throw new Error(`Unknown take "${id}".`)
      await callAction('duplicateTake', id)
      const created = get().takes.find((take) => !before.includes(take.id))
      if (!created) throw new Error('Take duplication was rejected by the editor.')
      return {
        createdTakeId: created.id,
        takes: positionTakes(get().takes, get().takeTransitions),
        contextId: getContextId(get()),
      }
    }
    case 'take.replaceSource': {
      if (!get().takes.some((take) => take.id === id)) throw new Error(`Unknown take "${id}".`)
      const source = args.source as { kind: string; assetId?: string }
      if (source.kind === 'imported-video') {
        const asset = get().floatingMonitors[source.assetId || '']
        if (!asset || asset.kind !== 'video' || !asset.isSeekableProxy)
          throw new Error('Imported take sources must reference a prepared seekable video monitor asset.')
      }
      const before = get().takes.find((take) => take.id === id)
      await callAction('replaceTake', id, source, args.sourceDuration, args.audioMode)
      const take = get().takes.find((candidate) => candidate.id === id)
      if (!take) throw new Error(`Take "${id}" could not change source.`)
      if (
        JSON.stringify(take.source) === JSON.stringify(before?.source) &&
        take.sourceStart === before?.sourceStart &&
        take.duration === before?.duration &&
        take.audioMode === before?.audioMode
      ) {
        throw new Error(
          `Take "${id}" source replacement was rejected. Check source duration and imported-video readiness.`,
        )
      }
      return {
        take,
        takes: positionTakes(get().takes, get().takeTransitions),
        duration: get().duration,
        contextId: getContextId(get()),
      }
    }
    case 'take.rename':
      if (!get().takes.some((take) => take.id === id)) throw new Error(`Unknown take "${id}".`)
      await callAction('renameTake', id, args.name)
      return { take: get().takes.find((take) => take.id === id), contextId: getContextId(get()) }
    case 'take.delete': {
      if (!get().takes.some((take) => take.id === id)) throw new Error(`Unknown take "${id}".`)
      const before = get().takes.length
      await callAction('deleteTake', id)
      if (get().takes.length === before)
        throw new Error('Take deletion was rejected. The editor keeps at least one take.')
      return {
        deletedTakeId: id,
        takes: positionTakes(get().takes, get().takeTransitions),
        duration: get().duration,
        contextId: getContextId(get()),
      }
    }
    case 'take.update':
      if (!get().takes.some((take) => take.id === id)) throw new Error(`Unknown take "${id}".`)
      await callAction('updateTake', id, args.updates)
      return {
        take: get().takes.find((take) => take.id === id) || null,
        takes: positionTakes(get().takes, get().takeTransitions),
        contextId: getContextId(get()),
      }
    case 'take.transition': {
      const transition = args.transition as { fromTakeId: string; toTakeId: string } | null
      const boundary = args.boundary as { fromTakeId: string; toTakeId: string } | undefined
      const target = transition || boundary
      if (!target) throw new Error('Provide a transition or the boundary to remove.')
      const positions = get().takes.map((take) => take.id)
      const fromIndex = positions.indexOf(target.fromTakeId)
      if (fromIndex < 0 || positions[fromIndex + 1] !== target.toTakeId)
        throw new Error('Take transitions are allowed only between adjacent takes in EDL order.')
      await callAction('setTakeTransition', transition, boundary)
      const applied = get().takeTransitions.some(
        (item) => item.fromTakeId === target.fromTakeId && item.toTakeId === target.toTakeId,
      )
      if (transition && !applied)
        throw new Error('The editor rejected the transition duration or type for this take boundary.')
      if (!transition && applied) throw new Error('The editor could not remove the transition at this boundary.')
      return {
        transitions: get().takeTransitions,
        takes: positionTakes(get().takes, get().takeTransitions),
        contextId: getContextId(get()),
      }
    }
    case 'frame.update':
      await callAction('updateFrameStyle', args)
      return { frameStyles: get().frameStyles, contextId: getContextId(get()) }
    case 'frame.background': {
      const background = await prepareBackground(args)
      await callAction('updateBackground', background)
      return { background: get().frameStyles.background, contextId: getContextId(get()) }
    }
    case 'frame.aspectRatio':
      await callAction('setAspectRatio', args.ratio)
      return {
        aspectRatio: get().aspectRatio,
        canvasDimensions: get().canvasDimensions,
        contextId: getContextId(get()),
      }
    case 'camera.visibility':
      await callAction('setWebcamVisibility', args.visible)
      return { visible: get().isWebcamVisible, contextId: getContextId(get()) }
    case 'camera.layout': {
      const layout = args.layout as { mode?: string }
      const mode = layout.mode || get().webcamLayout.mode
      validatePortraitWebcamLayout(get().aspectRatio, mode, undefined)
      await callAction('updateWebcamLayout', args.layout)
      return { layout: get().webcamLayout, contextId: getContextId(get()) }
    }
    case 'camera.position': {
      const position = args.position as { pos?: string }
      validatePortraitWebcamLayout(get().aspectRatio, get().webcamLayout.mode, position.pos)
      await callAction('setWebcamPosition', args.position)
      return { position: get().webcamPosition, contextId: getContextId(get()) }
    }
    case 'camera.style':
      await callAction('updateWebcamStyle', args.styles)
      return { styles: get().webcamStyles, contextId: getContextId(get()) }
    case 'cursor.configure': {
      const supported = get().platform === 'win32' || get().platform === 'darwin'
      const themes = supported ? await window.electronAPI.getCursorThemes() : []
      if (args.theme !== undefined || args.scale !== undefined) {
        if (!supported) throw new Error('Cursor theme and scale customization requires Windows or macOS.')
        if (typeof args.theme === 'string') {
          const theme = themes.find((name) => name.toLowerCase() === String(args.theme).toLowerCase())
          if (!theme) throw new Error(`Unknown cursor theme "${args.theme}". Available themes: ${themes.join(', ')}.`)
          await callAction('reloadCursorTheme', theme)
          if (!get().cursorTheme) throw new Error(`Cursor theme "${theme}" could not be loaded.`)
          await callAction('setCursorThemeName', theme)
        }
        if (typeof args.scale === 'number') {
          if (!get().cursorTheme) throw new Error('Load a cursor theme before changing its scale.')
          await callAction('setPostProcessingCursorScale', args.scale)
        }
      }
      return {
        supported,
        themes,
        theme: get().cursorThemeName,
        scale: (await window.electronAPI.getSetting<number>('recorder.cursorScale')) || 2,
        contextId: getContextId(get()),
      }
    }
    case 'cursor.style':
      await callAction('updateCursorStyle', args.styles)
      return { styles: get().cursorStyles, contextId: getContextId(get()) }
    case 'audio.microphone':
      if (typeof args.volume === 'number') await callAction('setVolume', args.volume)
      if (typeof args.muted === 'boolean') await callAction('setIsMuted', args.muted)
      return { volume: get().volume, muted: get().isMuted, contextId: getContextId(get()) }
    case 'audio.system':
      await callAction('updateSystemAudioSettings', {
        ...(typeof args.volume === 'number' ? { volume: args.volume } : {}),
        ...(typeof args.muted === 'boolean' ? { isMuted: args.muted } : {}),
      })
      return { volume: get().systemAudioVolume, muted: get().systemAudioMuted, contextId: getContextId(get()) }
    case 'audio.offset': {
      const actionBySource: Record<string, keyof EditorActions> = {
        recording: 'setRecordingSyncOffsetMs',
        systemAudio: 'setSystemAudioSyncOffsetMs',
        webcam: 'setWebcamSyncOffsetMs',
      }
      await callAction(actionBySource[String(args.source)], args.offsetMs)
      const current = get()
      const offsetMs =
        args.source === 'recording'
          ? current.recordingSyncOffsetMs
          : args.source === 'systemAudio'
            ? current.systemAudioSyncOffsetMs
            : current.webcamSyncOffsetMs
      return { source: args.source, offsetMs, contextId: getContextId(current) }
    }
    case 'audio.removeSilence': {
      const current = get()
      if (current.assetTimelineEditing) throw new Error('Silence removal is available only on the main project timeline.')

      const source = args.source as 'recording' | 'systemAudio'
      const filePath = source === 'recording' ? current.audioPath : current.systemAudioPath
      if (!filePath) throw new Error(`The project has no ${source === 'recording' ? 'recorded microphone' : 'computer-audio'} file.`)

      const thresholdDb = Number(args.thresholdDb)
      const minimumSilenceSeconds = Number(args.minimumSilenceSeconds)
      const paddingSeconds = Number(args.paddingSeconds)
      const detection = await window.electronAPI.detectMcpAudioSilences({
        filePath,
        thresholdDb,
        minimumSilenceSeconds,
      })
      const sourceOffsetSeconds =
        Math.max(0, current.captureSourceOffsetsMs?.[source] || 0) / 1000 +
        (source === 'recording' ? current.recordingSyncOffsetMs : current.systemAudioSyncOffsetMs) / 1000

      const candidates: TimeInterval[] = []
      if (current.takeModeEnabled) {
        if (current.takeTransitions.length > 0) {
          throw new Error('Remove silence only after clearing Take Mode transitions; overlapping audio sources cannot be cut safely.')
        }
        let hasSessionAudio = false
        for (const positioned of positionTakes(current.takes, current.takeTransitions)) {
          const take = positioned.take
          if (take.audioMode !== 'session' || take.isMuted || take.volume <= 0) continue
          hasSessionAudio = true
          const sessionAudioStart = take.sessionAudioStart ?? take.sourceStart
          for (const silence of detection.silences) {
            const start =
              positioned.start + silence.startSeconds + paddingSeconds - sourceOffsetSeconds - sessionAudioStart
            const end =
              positioned.start + silence.endSeconds - paddingSeconds - sourceOffsetSeconds - sessionAudioStart
            candidates.push({
              start: Math.max(positioned.start, 0, start),
              end: Math.min(positioned.end, current.duration, end),
            })
          }
        }
        if (!hasSessionAudio) throw new Error('Take Mode has no audible session-audio source to analyze.')
      } else {
        for (const silence of detection.silences) {
          candidates.push({
            start: Math.max(0, silence.startSeconds + paddingSeconds - sourceOffsetSeconds),
            end: Math.min(current.duration, silence.endSeconds - paddingSeconds - sourceOffsetSeconds),
          })
        }
      }

      const existingCuts = Object.values(current.cutRegions).map((region) => ({
        start: Math.max(0, region.startTime),
        end: Math.min(current.duration, region.startTime + region.duration),
      }))
      const requestedCuts = subtractIntervals(mergeIntervals(candidates), existingCuts).filter(
        (interval) => interval.end - interval.start >= 0.1,
      )
      if (requestedCuts.length === 0) {
        return {
          source,
          detectedSilenceCount: detection.silences.length,
          createdCuts: [],
          removedSeconds: 0,
          contextId: getContextId(current),
        }
      }

      const createdIds: string[] = []
      const createdCuts: Array<{ id: string; startTime: number; duration: number }> = []
      try {
        for (const interval of requestedCuts) {
          const startTime = roundMilliseconds(interval.start)
          const duration = roundMilliseconds(interval.end - interval.start)
          if (duration < 0.1) continue
          const before = get().cutRegions
          await callAction('addCutRegion', { startTime, duration, laneId: CONTENT_ROOT_LANE_ID })
          const id = getNewKey(before, get().cutRegions, 'Silence cut')
          createdIds.push(id)
          createdCuts.push({ id, startTime: get().cutRegions[id].startTime, duration: get().cutRegions[id].duration })
        }
      } catch (error) {
        for (const id of createdIds) await callAction('deleteRegion', id)
        throw error
      }

      return {
        source,
        detectedSilenceCount: detection.silences.length,
        createdCuts,
        removedSeconds: roundMilliseconds(createdCuts.reduce((total, cut) => total + cut.duration, 0)),
        contextId: getContextId(get()),
      }
    }
    case 'audio.import': {
      const asset = await window.electronAPI.importMcpMediaAsset('audio', String(args.path))
      await callAction('setMediaAudioClip', { path: asset.path, name: asset.name, duration: asset.duration })
      const clip = get().mediaAudioClip
      if (!clip) throw new Error('The audio asset was imported but could not be attached to the active timeline.')
      return { asset, mediaAudioClip: clip, contextId: getContextId(get()) }
    }
    case 'audio.clear':
      await callAction('clearMediaAudioClip')
      return { mediaAudioClip: get().mediaAudioClip, removedMediaAudioRegions: true, contextId: getContextId(get()) }
    case 'monitor.import': {
      const asset = await window.electronAPI.importMcpMediaAsset(
        String(args.kind) as 'image' | 'video',
        String(args.path),
        args.prepareForTake === true,
      )
      const before = new Set(Object.keys(get().floatingMonitors))
      await callAction('addFloatingMonitor', {
        path: asset.path,
        name: asset.name,
        kind: asset.kind as 'image' | 'video',
        duration: asset.duration,
        hasAudioTrack: asset.hasAudioTrack,
        isSeekableProxy: asset.isSeekableProxy,
        originalPath: asset.originalPath,
      })
      const monitorId = Object.keys(get().floatingMonitors).find((candidate) => !before.has(candidate))
      if (!monitorId) throw new Error('The imported asset could not be added to the monitor library.')
      return { asset, monitor: get().floatingMonitors[monitorId], contextId: getContextId(get()) }
    }
    case 'monitor.addInstance': {
      const monitorId = String(args.monitorId)
      if (!get().floatingMonitors[monitorId]) throw new Error(`Unknown monitor asset "${monitorId}".`)
      validateRegionLane(get(), 'floating-monitor', args.laneId as string | undefined)
      const before = { ...get().floatingMonitorRegions }
      await callAction('addFloatingMonitorRegion', monitorId, {
        ...(typeof args.startTime === 'number' ? { startTime: args.startTime } : {}),
        ...(typeof args.laneId === 'string' ? { laneId: args.laneId } : {}),
      })
      const instanceId = getNewKey(before, get().floatingMonitorRegions, 'Monitor instance')
      return { id: instanceId, instance: get().floatingMonitorRegions[instanceId], contextId: getContextId(get()) }
    }
    case 'monitor.update': {
      const monitor = get().floatingMonitors[id]
      if (!monitor) throw new Error(`Unknown monitor asset "${id}".`)
      await callAction('updateFloatingMonitor', id, args.updates)
      return { monitor: get().floatingMonitors[id], contextId: getContextId(get()) }
    }
    case 'monitor.remove': {
      const { monitor } = ensureExists(id)
      if (!monitor) throw new Error(`Unknown monitor asset "${id}".`)
      await callAction('removeFloatingMonitor', id)
      if (get().floatingMonitors[id]) throw new Error(`Monitor asset "${id}" could not be removed.`)
      return { removedMonitorId: id, removedInstancesAndDependentSwaps: true, contextId: getContextId(get()) }
    }
    case 'monitor.edit.begin': {
      const monitor = get().floatingMonitors[id]
      if (!monitor) throw new Error(`Unknown monitor asset "${id}".`)
      await callAction('beginAssetTimelineEdit', id)
      const after = get()
      if (!after.assetTimelineEditing) throw new Error(`Monitor "${id}" cannot be opened for editing.`)
      return {
        contextId: getContextId(after),
        monitorId: after.assetTimelineEditing.monitorId,
        editCopyId: after.assetTimelineEditing.monitorId,
        editCopyName: after.floatingMonitors[after.assetTimelineEditing.monitorId]?.name,
      }
    }
    case 'monitor.edit.finish': {
      const monitorId = get().assetTimelineEditing?.monitorId
      if (!monitorId) throw new Error('No nested monitor timeline is active.')
      await callAction('finishAssetTimelineEdit')
      return { finishedMonitorId: monitorId, contextId: getContextId(get()) }
    }
    case 'preset.list':
      return { activeId: get().activePresetId, presets: Object.values(get().presets), contextId: getContextId(get()) }
    case 'preset.apply':
    case 'preset.reset':
    case 'preset.rename':
    case 'preset.delete': {
      const presetId = String(args.id)
      if (!get().presets[presetId]) throw new Error(`Unknown preset "${presetId}".`)
      if (operation === 'preset.apply') await callAction('applyPreset', presetId)
      if (operation === 'preset.reset') await callAction('resetPreset', presetId)
      if (operation === 'preset.rename') await callAction('updatePresetName', presetId, args.name)
      if (operation === 'preset.delete') await callAction('deletePreset', presetId)
      return {
        activeId: get().activePresetId,
        preset: get().presets[presetId] || null,
        presets: Object.values(get().presets),
        contextId: getContextId(get()),
      }
    }
    case 'preset.save':
      await callAction('saveCurrentStyleAsPreset', args.name)
      return { activeId: get().activePresetId, presets: Object.values(get().presets), contextId: getContextId(get()) }
    case 'export.start': {
      if (!jobId) throw new Error('Export jobs require a job ID from the MCP server.')
      await callbacks.startExport(args.settings as ExportSettings, String(args.outputPath), jobId)
      return { jobId, status: 'running', outputPath: args.outputPath, contextId: getContextId(get()) }
    }
    case 'export.cancel':
      await callbacks.cancelExport()
      return { cancellationRequested: true, contextId: getContextId(get()) }
    case 'job.cancel':
      throw new Error('Cancel jobs through editor_command with operation "job.cancel" at the MCP server.')
    default:
      throw new Error(`Editor operation "${operation}" is not implemented.`)
  }
}

let commandQueue: Promise<unknown> = Promise.resolve()

const executeCommandQueued = (
  operation: string,
  contextId: string | undefined,
  args: unknown,
  jobId: string | undefined,
  callbacks: McpDispatchCallbacks,
) => {
  const next = commandQueue.then(async () => {
    beginEditorHistoryBatch()
    try {
      return await executeOperation(operation, contextId, args, jobId, callbacks)
    } finally {
      finishEditorHistoryBatch()
    }
  })
  commandQueue = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}

export async function dispatchMcpEditorRequest(
  request: McpEditorRequest,
  callbacks: McpDispatchCallbacks,
): Promise<Omit<McpEditorResponse, 'id'>> {
  if (!request || typeof request.id !== 'string') throw new Error('Invalid MCP renderer request.')
  if (request.action === 'help') {
    const input =
      request.input && typeof request.input === 'object'
        ? (request.input as { topic?: string; operation?: string })
        : {}
    return { result: getMcpHelp(input.topic, input.operation) }
  }
  if (request.action === 'state') {
    const input = MCP_TOOL_SCHEMAS.state.parse(request.input)
    const state = useEditorStore.getState() as EditorState
    if (!state.videoPath && input.section !== 'summary') throw new Error('No video project is open in the editor.')
    return { result: selectEditorState(state, input) }
  }
  if (request.action === 'preview') {
    const preview = await capturePreview(request.input)
    return { image: preview.image, mimeType: preview.mimeType, time: preview.time, result: preview.contextId }
  }
  const { jobId, ...commandInput } = request.input as { jobId?: string }
  const input = MCP_TOOL_SCHEMAS.command.parse(commandInput)
  if (!MCP_OPERATIONS[input.operation])
    throw new Error(`Unknown editor operation "${input.operation}". Call editor_help to list supported operations.`)
  const result = await executeCommandQueued(input.operation, input.contextId, input.args, jobId, callbacks)
  return { result }
}
