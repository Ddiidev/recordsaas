import type { EditorState, TakeClip } from '../types'
import { mapCompositionTimeToTake } from './takes'
import { getTopActiveRegionAtTime } from './timeline-lanes'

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

export function getFreezeFrameSource(
  state: FreezeFrameState,
  timelineTime: number,
  toRecordingSourceTime: (time: number, source: 'screen' | 'webcam') => number,
): FreezeFrameSource | null {
  const regions = state.freezeFrameRegions
  if (!regions) return null
  const region = getTopActiveRegionAtTime(Object.values(regions), timelineTime, state.timelineLanes)
  if (!region) return null
  const frameTime = Math.min(region.frameTime, Math.max(0, state.duration - 0.001))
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
