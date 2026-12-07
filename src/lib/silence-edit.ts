import { beginEditorHistoryBatch, finishEditorHistoryBatch, useEditorStore } from '../store/editorStore'
import { positionTakes } from './takes'
import { getUncutRanges, roundMilliseconds } from './timeline-edits'
import type { EditRange } from './timeline-edits'

export const defaultSilenceSettings = {
  source: 'recording' as 'recording' | 'systemAudio',
  thresholdDb: -35,
  minimumSilenceSeconds: 0.5,
  paddingSeconds: 0.12,
}

function getSilenceContext(source: 'recording' | 'systemAudio') {
  const state = useEditorStore.getState()
  return {
    project: state.videoPath,
    monitor: state.assetTimelineEditing?.monitorId,
    filePath: source === 'recording' ? state.audioPath : state.systemAudioPath,
    offset: (Math.max(0, state.captureSourceOffsetsMs?.[source] || 0)
      + (source === 'recording' ? state.recordingSyncOffsetMs : state.systemAudioSyncOffsetMs)) / 1000,
    duration: state.duration,
    takeMode: state.takeModeEnabled,
    takes: state.takes,
    transitions: state.takeTransitions,
    cutRegions: state.cutRegions,
  }
}

export async function analyzeSilence({ source, thresholdDb, minimumSilenceSeconds, paddingSeconds }: typeof defaultSilenceSettings) {
  const context = getSilenceContext(source)
  const { filePath, offset, takes, takeMode, transitions } = context
  if (context.monitor) throw new Error('Silence removal is available only on the main project timeline.')
  if (!filePath) throw new Error(`The project has no ${source === 'recording' ? 'recorded microphone' : 'computer-audio'} file.`)
  if (takeMode && transitions.length) {
    throw new Error('Remove silence only after clearing Take Mode transitions; overlapping audio sources cannot be cut safely.')
  }
  const audibleTakes = takeMode
    ? positionTakes(takes, transitions).filter(({ take }) => take.audioMode === 'session' && !take.isMuted && take.volume > 0)
    : []
  if (takeMode && !audibleTakes.length) throw new Error('Take Mode has no audible session-audio source to analyze.')

  const { silences } = await window.electronAPI.detectMcpAudioSilences({ filePath, thresholdDb, minimumSilenceSeconds })
  const candidates = silences.flatMap(({ startSeconds, endSeconds }) => {
    const start = startSeconds + paddingSeconds - offset
    const end = endSeconds - paddingSeconds - offset
    if (!takeMode) return [{ start, end }]
    return audibleTakes.map(({ start: takeStart, end: takeEnd, take }) => {
      const alignment = takeStart - (take.sessionAudioStart ?? take.sourceStart)
      return { start: Math.max(takeStart, start + alignment), end: Math.min(takeEnd, end + alignment) }
    })
  })
  const ranges = getUncutRanges(candidates, context)
  const apply = (selection: EditRange[] = ranges) => {
    const current = getSilenceContext(source)
    if (Object.keys(context).some((key) => {
      const field = key as keyof typeof context
      return context[field] !== current[field]
    })) throw new Error('The project changed after analysis. Analyze it again before applying cuts.')
    beginEditorHistoryBatch()
    try {
      return useEditorStore.getState().cutRanges(selection)
    } finally {
      finishEditorHistoryBatch()
    }
  }

  return {
    source,
    detectedSilenceCount: silences.length,
    ranges,
    removableSeconds: roundMilliseconds(ranges.reduce((total, range) => total + range.end - range.start, 0)),
    apply,
  }
}
