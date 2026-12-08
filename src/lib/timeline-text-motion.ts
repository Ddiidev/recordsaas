import type { TextRegionAppearance } from '../types'

const edges = {
  none: () => ({ opacity: 1, offset: 0, scale: 1, reveal: 1 }),
  fade: (progress: number) => ({ opacity: progress, offset: 0, scale: 1, reveal: 1 }),
  slide: (progress: number) => ({ opacity: progress, offset: 1 - progress, scale: 1, reveal: 1 }),
  pop: (progress: number) => ({ opacity: progress, offset: 0, scale: 0.65 + 0.35 * progress, reveal: 1 }),
  typewriter: (progress: number) => ({ opacity: 1, offset: 0, scale: 1, reveal: progress }),
}

function edgeProgress(elapsed: number, length: number) {
  return length > 0 ? Math.max(0, Math.min(1, elapsed / length)) : 1
}

export function getTextMotion(style: Required<TextRegionAppearance>, elapsed: number, duration: number, fontSize: number) {
  const enterLength = style.enterAnimation === 'none' ? 0 : style.enterDuration
  const exitLength = style.exitAnimation === 'none' ? 0 : style.exitDuration
  const fit = Math.min(1, duration / (enterLength + exitLength))
  const enter = edges[style.enterAnimation](edgeProgress(elapsed, enterLength * fit))
  const exit = edges[style.exitAnimation](edgeProgress(duration - elapsed, exitLength * fit))
  const cycle = (1 - Math.cos(2 * Math.PI * elapsed / style.loopDuration)) / 2
  return {
    opacity: enter.opacity * exit.opacity,
    offsetY: fontSize * (enter.offset - exit.offset - (style.loopAnimation === 'float' ? 0.4 * cycle : 0)),
    scale: enter.scale * exit.scale * (style.loopAnimation === 'pulse' ? 1 + 0.08 * cycle : 1),
    reveal: enter.reveal,
  }
}
