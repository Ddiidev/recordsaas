import type { EditorState, FreezeFrameLayer, FreezeFrameRegion, TakeClip } from '../types'
import { getTakeScopedZoomRegions, mapCompositionTimeToTake } from './takes'
import { getTopActiveRegionAtTime, isRegionActiveAtTime } from './timeline-lanes'
import { findLastMetadataIndex } from './transform'
import { getTemporalPropertiesProgress } from './temporal-properties'
import { getVisibleZoomRegions } from './typing-zoom'

type FreezeFrameState = Pick<
  EditorState,
  'freezeFrameRegions' | 'timelineLanes' | 'duration' | 'takeModeEnabled' | 'takes' | 'takeTransitions' |
    'videoPath' | 'webcamVideoPath' | 'floatingMonitors'
>

export interface FreezeFrameSource {
  path: string
  sourceTime: number
  frameTime: number
  take?: TakeClip
}

export const FREEZE_FRAME_LAYERS = {
  screen: 'Main screen',
  webcam: 'Webcam',
  zoom: 'Zoom',
  blur: 'Blur',
  cursor: 'Cursor',
  text: 'Text',
  monitors: 'Floating monitors',
  swap: 'Camera swaps',
  properties: 'Temporal properties',
} satisfies Record<FreezeFrameLayer, string>

export function getFreezeFrameRegion(state: FreezeFrameState, timelineTime: number) {
  return getTopActiveRegionAtTime(Object.values(state.freezeFrameRegions ?? {}), timelineTime, state.timelineLanes)
}

export function getFreezeFrameTime(region: FreezeFrameRegion, duration: number) {
  return Math.min(region.frameTime, Math.max(0, duration - 0.001))
}

export function getFreezeFrameLayerPresence(state: EditorState, region: FreezeFrameRegion): Record<FreezeFrameLayer, boolean> {
  const time = getFreezeFrameTime(region, state.duration)
  const mapping = state.takeModeEnabled ? mapCompositionTimeToTake(time, state.takes, state.takeTransitions) : null
  const takes = [mapping?.primary, mapping?.secondary].filter((source) => source != null)
    .filter(({ weight }) => weight > 0)
  const hasScreen = takes.length ? takes.some(({ take }) => take.source.kind === 'recording-screen') : Boolean(state.videoPath)
  const atFrame = (item: { startTime: number; duration: number }) => isRegionActiveAtTime(item, time)
  const properties = Object.values(state.temporalPropertiesRegions)
  const cameraProperties = getTopActiveRegionAtTime(
    properties.filter((item) => item.target === 'webcam'), time, state.timelineLanes,
  )
  const cameraProgress = cameraProperties ? getTemporalPropertiesProgress(cameraProperties, time) : 0
  const webcamVisible = state.isWebcamVisible
    ? !(cameraProperties?.webcam.isVisible === false && cameraProgress >= 1)
    : cameraProperties?.webcam.isVisible === true && cameraProgress > 0
  const zoomsInTake = (take?: TakeClip) => getVisibleZoomRegions(
    take ? getTakeScopedZoomRegions(state.zoomRegions, take.id) : state.zoomRegions, state.typingZoomEnabled,
  ).some(atFrame)
  const cursorTimes = takes.length
    ? takes.filter(({ take }) => take.source.kind === 'recording-screen').map((source) => source.sourceTime)
    : [time]
  const { cursorStyles, metadata } = state
  const cursorVisibleAt = (sourceTime: number) => {
    const lastIndex = findLastMetadataIndex(metadata, sourceTime)
    if (lastIndex < 0) return false
    if (cursorStyles.showCursor && sourceTime - metadata[lastIndex].timestamp < 0.1) return true
    const clickDuration = Math.max(
      cursorStyles.clickRippleEffect ? cursorStyles.clickRippleDuration : 0,
      cursorStyles.showCursor && cursorStyles.clickScaleEffect ? cursorStyles.clickScaleDuration : 0,
    )
    const firstIndex = findLastMetadataIndex(metadata, sourceTime - clickDuration)
    return metadata.slice(firstIndex + 1, lastIndex + 1).some((item) => item.type === 'click' && item.pressed)
  }
  return {
    screen: hasScreen || takes.some(({ take }) => take.source.kind === 'imported-video'),
    webcam: Boolean(state.webcamVideoPath) &&
      ((hasScreen && webcamVisible) || takes.some(({ take }) => take.source.kind === 'recording-webcam')),
    zoom: takes.length ? takes.some(({ take }) => zoomsInTake(take)) : zoomsInTake(),
    blur: Object.values(state.blurRegions).some(atFrame),
    cursor: hasScreen && Boolean(state.recordingGeometry) && cursorTimes.some(cursorVisibleAt),
    text: Object.values(state.textRegions).some((item) => atFrame(item) && Boolean(item.text.trim())),
    monitors: Object.values(state.floatingMonitorRegions).some((item) => atFrame(item) && Boolean(state.floatingMonitors[item.monitorId])),
    swap: Object.values(state.swapRegions).some(atFrame),
    properties: hasScreen && properties.some(atFrame),
  }
}

type SceneLayers = Pick<EditorState,
  'zoomRegions' | 'blurRegions' | 'textRegions' | 'floatingMonitorRegions' |
  'cursorStyles' | 'swapRegions' | 'temporalPropertiesRegions'
>

export function applyFreezeFrameLayers<T extends SceneLayers>(state: T, layers: FreezeFrameRegion['hiddenLayers']): T {
  if (!layers) return state
  return {
    ...state,
    zoomRegions: layers.zoom ? {} : state.zoomRegions,
    blurRegions: layers.blur ? {} : state.blurRegions,
    textRegions: layers.text ? {} : state.textRegions,
    floatingMonitorRegions: layers.monitors ? {} : state.floatingMonitorRegions,
    swapRegions: layers.swap ? {} : state.swapRegions,
    temporalPropertiesRegions: layers.properties ? {} : state.temporalPropertiesRegions,
    cursorStyles: layers.cursor
      ? { ...state.cursorStyles, showCursor: false, clickRippleEffect: false, clickScaleEffect: false }
      : state.cursorStyles,
  }
}

export function getFreezeFrameSource(
  state: FreezeFrameState,
  region: FreezeFrameRegion | null | undefined,
  toRecordingSourceTime: (time: number, source: 'screen' | 'webcam') => number,
): FreezeFrameSource | null {
  if (!region || region.target === 'timeline-segment') return null
  const frameTime = getFreezeFrameTime(region, state.duration)
  const mapping = state.takeModeEnabled
    ? mapCompositionTimeToTake(frameTime, state.takes, state.takeTransitions)
    : null
  const source = mapping?.secondary && mapping.secondary.weight > mapping.primary.weight
    ? mapping.secondary
    : mapping?.primary
  const take = source?.take
  const media = take?.source
  const targetTime = source?.sourceTime ?? frameTime

  if (media?.kind === 'imported-video') {
    const path = state.floatingMonitors[media.assetId]?.path
    return path ? { path, sourceTime: targetTime, frameTime, take } : null
  }
  const isWebcam = media?.kind === 'recording-webcam'
  const path = isWebcam ? state.webcamVideoPath : state.videoPath
  return path ? {
    path,
    sourceTime: toRecordingSourceTime(targetTime, isWebcam ? 'webcam' : 'screen'),
    frameTime,
    take,
  } : null
}
