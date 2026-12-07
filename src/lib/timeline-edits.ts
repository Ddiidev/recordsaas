import { TIMELINE } from './constants'
import { positionTakes } from './takes'
import type { EditorState } from '../types'

export type EditRange = { start: number; end: number }
export type EditDirection = 'previous' | 'next'

export const roundMilliseconds = (value: number) => Math.round(value * 1000) / 1000

export function getUncutRanges(ranges: EditRange[], state: Pick<EditorState, 'duration' | 'cutRegions'>) {
  const ordered = ranges
    .filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end))
    .map(({ start, end }) => ({ start: Math.max(0, roundMilliseconds(start)), end: Math.min(state.duration, roundMilliseconds(end)) }))
    .filter(({ start, end }) => end > start)
    .sort((a, b) => a.start - b.start)
  const merged: EditRange[] = []
  for (const range of ordered) {
    const previous = merged[merged.length - 1]
    if (previous && range.start <= previous.end) previous.end = Math.max(range.end, previous.end)
    else merged.push(range)
  }
  const remaining = Object.values(state.cutRegions).reduce((fragments, { startTime, duration }) => {
    const cutEnd = startTime + duration
    return fragments.flatMap((range) => {
      if (cutEnd <= range.start || startTime >= range.end) return [range]
      return [
        { start: range.start, end: Math.min(range.end, startTime) },
        { start: Math.max(range.start, cutEnd), end: range.end },
      ]
    })
  }, merged)
  return remaining.filter(({ start, end }) => roundMilliseconds(end - start) >= TIMELINE.MINIMUM_REGION_DURATION)
}

export function findEditPoint(state: EditorState, direction: EditDirection): number | undefined {
  const cuts = Object.values(state.cutRegions).flatMap(({ startTime, duration }) => [startTime, startTime + duration])
  const takes = state.takeModeEnabled && !state.assetTimelineEditing
    ? positionTakes(state.takes, state.takeTransitions).flatMap(({ start, end }) => [start, end])
    : []
  const points = [0, ...takes, ...cuts, state.duration].sort((a, b) => a - b)
  return direction === 'next'
    ? points.find((time) => time > state.currentTime + 0.001)
    : points.reverse().find((time) => time < state.currentTime - 0.001)
}
