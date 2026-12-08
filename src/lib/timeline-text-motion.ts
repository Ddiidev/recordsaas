import type { TextRegionAppearance } from '../types'

type EdgeMotion = { opacity: number; offset: number; scale: number; reveal: number; rotation?: number }

const edges = {
  none: () => ({ opacity: 1, offset: 0, scale: 1, reveal: 1 }),
  fade: (progress: number) => ({ opacity: progress, offset: 0, scale: 1, reveal: 1 }),
  slide: (progress: number) => ({ opacity: progress, offset: 1 - progress, scale: 1, reveal: 1 }),
  pop: (progress: number) => ({ opacity: progress, offset: 0, scale: 0.65 + 0.35 * progress, reveal: 1 }),
  typewriter: (progress: number) => ({ opacity: 1, offset: 0, scale: 1, reveal: progress }),
  bounce: (p: number) => ({
    opacity: Math.min(1, p * 4), offset: -Math.abs(Math.cos(2.5 * Math.PI * p)) * (1 - p) * 2,
    scale: 1, reveal: 1,
  }),
  spin: (p: number) => ({ opacity: p, offset: 0, scale: 0.75 + 0.25 * p, reveal: 1, rotation: (1 - p) * Math.PI }),
  shrink: (p: number) => ({ opacity: p, offset: 0, scale: 0.25 + 0.75 * p, reveal: 1 }),
} satisfies Record<string, (p: number) => EdgeMotion>

function edgeProgress(elapsed: number, length: number) {
  return length > 0 ? Math.max(0, Math.min(1, elapsed / length)) : 1
}

export function getTextMotion(style: Required<TextRegionAppearance>, elapsed: number, duration: number, fontSize: number) {
  const enterLength = style.enterAnimation === 'none' ? 0 : style.enterDuration
  const exitLength = style.exitAnimation === 'none' ? 0 : style.exitDuration
  const fit = Math.min(1, duration / (enterLength + exitLength))
  const enter: EdgeMotion = edges[style.enterAnimation](edgeProgress(elapsed, enterLength * fit))
  const exit: EdgeMotion = edges[style.exitAnimation](edgeProgress(duration - elapsed, exitLength * fit))
  const phase = 2 * Math.PI * elapsed / style.loopDuration
  const cycle = (1 - Math.cos(phase)) / 2
  return {
    opacity: enter.opacity * exit.opacity,
    offsetY: fontSize * (enter.offset - exit.offset - (style.loopAnimation === 'float' ? 0.4 * cycle : 0)),
    scale: enter.scale * exit.scale * (style.loopAnimation === 'pulse' ? 1 + 0.08 * cycle : 1),
    reveal: enter.reveal,
    offsetX: style.loopAnimation === 'shake' ? fontSize * 0.18 * Math.sin(phase) : 0,
    rotation: (enter.rotation ?? 0) - (exit.rotation ?? 0) + (style.loopAnimation === 'swing' ? 0.12 * Math.sin(phase) : 0),
  }
}
