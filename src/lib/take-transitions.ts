export const TAKE_TRANSITIONS = {
  dissolve: 'Dissolve', 'dip-black': 'Fade to Black', 'dip-white': 'Fade to White',
  'slide-left': 'Slide Left', 'slide-right': 'Slide Right', 'slide-up': 'Slide Up', 'slide-down': 'Slide Down',
  zoom: 'Zoom', 'wipe-left': 'Wipe Left', 'wipe-right': 'Wipe Right',
  'wipe-up': 'Wipe Up', 'wipe-down': 'Wipe Down', iris: 'Iris Open',
} as const

export type TakeTransitionType = keyof typeof TAKE_TRANSITIONS
export const TAKE_TRANSITION_TYPES = Object.keys(TAKE_TRANSITIONS) as TakeTransitionType[]

export const TAKE_TRANSITION_CURVES = ['linear', 'ease-in', 'ease-out', 'ease-in-out'] as const
export interface TakeTransitionStyle {
  curve?: typeof TAKE_TRANSITION_CURVES[number]
  zoomStart?: number
  slideMode?: 'push' | 'cover'
  wipeSoftness?: number
  irisX?: number
  irisY?: number
  dipColor?: string
}

const clamp = (value: number | undefined, fallback: number, min = 0, max = 1) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

export function normalizeTakeTransitionStyle(style: TakeTransitionStyle): TakeTransitionStyle {
  const normalized = {
    curve: style.curve && TAKE_TRANSITION_CURVES.includes(style.curve) ? style.curve : undefined,
    zoomStart: style.zoomStart === undefined ? undefined : clamp(style.zoomStart, 0.85, 0.25, 2),
    slideMode: style.slideMode === 'cover' ? 'cover' : undefined,
    wipeSoftness: style.wipeSoftness === undefined ? undefined : clamp(style.wipeSoftness, 0, 0, 0.35),
    irisX: style.irisX === undefined ? undefined : clamp(style.irisX, 0.5),
    irisY: style.irisY === undefined ? undefined : clamp(style.irisY, 0.5),
    dipColor: typeof style.dipColor === 'string' && /^#[0-9a-f]{6}$/i.test(style.dipColor) ? style.dipColor : undefined,
  }
  return Object.fromEntries(Object.entries(normalized).filter(([, value]) => value !== undefined))
}

const curves = {
  linear: (p: number) => p,
  'ease-in': (p: number) => p * p,
  'ease-out': (p: number) => 1 - (1 - p) ** 2,
  'ease-in-out': (p: number) => p * p * (3 - 2 * p),
}

const slides = {
  'slide-left': [-1, 0], 'slide-right': [1, 0], 'slide-up': [0, -1], 'slide-down': [0, 1],
} as const

const wipes = {
  'wipe-left': (p: number, w: number, h: number) => [(1 - p) * w, 0, p * w, h] as const,
  'wipe-right': (p: number, w: number, h: number) => [0, 0, p * w, h] as const,
  'wipe-up': (p: number, w: number, h: number) => [0, (1 - p) * h, w, p * h] as const,
  'wipe-down': (p: number, w: number, h: number) => [0, 0, w, p * h] as const,
}

export function drawTakeTransition(
  ctx: CanvasRenderingContext2D, from: HTMLCanvasElement, to: HTMLCanvasElement,
  transition: TakeTransitionStyle & { type: TakeTransitionType }, progress: number,
) {
  const { width, height } = ctx.canvas
  const { type } = transition
  const p = curves[transition.curve ?? 'linear'](Math.max(0, Math.min(1, progress)))
  ctx.save()
  if (type === 'dip-black' || type === 'dip-white') {
    ctx.drawImage(p < 0.5 ? from : to, 0, 0)
    ctx.globalAlpha = 1 - Math.abs(2 * p - 1)
    ctx.fillStyle = transition.dipColor ?? (type === 'dip-black' ? '#000000' : '#ffffff')
    ctx.fillRect(0, 0, width, height)
  } else if (Object.prototype.hasOwnProperty.call(slides, type)) {
    const [x, y] = slides[type as keyof typeof slides]
    const movement = transition.slideMode === 'cover' ? 0 : p
    ctx.drawImage(from, x * movement * width, y * movement * height)
    ctx.drawImage(to, x * (p - 1) * width, y * (p - 1) * height)
  } else {
    ctx.drawImage(from, 0, 0)
    if (Object.prototype.hasOwnProperty.call(wipes, type)) {
      const wipe = wipes[type as keyof typeof wipes]
      const softness = transition.wipeSoftness ?? 0
      const steps = softness ? 8 : 1
      for (let step = 0; step < steps; step++) {
        const edge = Math.min(1, Math.max(0, p + (0.5 - step / steps) * softness * 4 * p * (1 - p)))
        const [x, y, clipWidth, clipHeight] = wipe(edge, width, height)
        ctx.save()
        ctx.beginPath()
        ctx.rect(x, y, clipWidth, clipHeight)
        ctx.clip()
        ctx.globalAlpha = 1 / (steps - step)
        ctx.drawImage(to, 0, 0)
        ctx.restore()
      }
    } else if (type === 'iris') {
      const x = (transition.irisX ?? 0.5) * width
      const y = (transition.irisY ?? 0.5) * height
      const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y))
      ctx.beginPath()
      ctx.arc(x, y, radius * p, 0, 2 * Math.PI)
      ctx.clip()
      ctx.drawImage(to, 0, 0)
    } else {
      ctx.globalAlpha = p
      const start = transition.zoomStart ?? 0.85
      const scale = type === 'zoom' ? start + p * (1 - start) : 1
      ctx.drawImage(to, width * (1 - scale) / 2, height * (1 - scale) / 2, width * scale, height * scale)
    }
  }
  ctx.restore()
}
