import type {
  CameraSwapTransition,
  FrameStyles,
  TemporalMainScreenProperties,
  TemporalPropertiesRegion,
  TemporalWebcamProperties,
  WebcamLayout,
  WebcamPosition,
  WebcamStyles,
} from '../types'

type TemporalRect = { x: number; y: number; width: number; height: number }

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value))
const lerp = (from: number, to: number, progress: number): number => from + (to - from) * progress

const discrete = <T>(from: T, to: T, progress: number): T => (progress < 0.5 ? from : to)

const parseRgba = (value: string): [number, number, number, number] | null => {
  const match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(value)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])]
}

const interpolateColor = (from: string, to: string, progress: number): string => {
  const fromRgba = parseRgba(from)
  const toRgba = parseRgba(to)
  if (!fromRgba || !toRgba) return discrete(from, to, progress)
  return `rgba(${Math.round(lerp(fromRgba[0], toRgba[0], progress))}, ${Math.round(
    lerp(fromRgba[1], toRgba[1], progress),
  )}, ${Math.round(lerp(fromRgba[2], toRgba[2], progress))}, ${lerp(fromRgba[3], toRgba[3], progress)})`
}

export const captureTemporalWebcamProperties = (
  isVisible: boolean,
  layout: WebcamLayout,
  position: WebcamPosition,
  styles: WebcamStyles,
): TemporalWebcamProperties => ({
  isVisible,
  layout: { ...layout },
  position: { ...position },
  styles: {
    shape: styles.shape,
    borderRadius: styles.borderRadius,
    size: styles.size,
    sizeOnZoom: styles.sizeOnZoom,
    shadowBlur: styles.shadowBlur,
    shadowOffsetX: styles.shadowOffsetX,
    shadowOffsetY: styles.shadowOffsetY,
    shadowColor: styles.shadowColor,
    isFlipped: styles.isFlipped,
    scaleOnZoom: styles.scaleOnZoom,
    smartPosition: styles.smartPosition,
    border: styles.border,
    borderWidth: styles.borderWidth,
    borderColor: styles.borderColor,
    crop: { ...styles.crop },
  },
})

export const captureTemporalMainScreenProperties = (styles: FrameStyles): TemporalMainScreenProperties => ({
  padding: styles.padding,
  background: { ...styles.background },
  borderRadius: styles.borderRadius,
  shadowBlur: styles.shadowBlur,
  shadowOffsetX: styles.shadowOffsetX,
  shadowOffsetY: styles.shadowOffsetY,
  shadowColor: styles.shadowColor,
  borderWidth: styles.borderWidth,
  borderColor: styles.borderColor,
  portraitScreenZoom: styles.portraitScreenZoom ?? 1,
  portraitScreenPanX: styles.portraitScreenPanX ?? 0,
  portraitScreenPanY: styles.portraitScreenPanY ?? 0,
})

export const getTemporalPropertiesProgress = (region: TemporalPropertiesRegion, currentTime: number): number => {
  if (region.transition === 'none') return 1
  const duration = Math.min(Math.max(0, region.transitionDuration ?? 0.3), region.duration / 2)
  if (duration <= 0) return 1
  const elapsed = currentTime - region.startTime
  const remaining = region.startTime + region.duration - currentTime
  return clamp01(Math.min(elapsed / duration, remaining / duration))
}

export const resolveTemporalFrameStyles = (
  base: FrameStyles,
  properties: TemporalMainScreenProperties,
  progress: number,
): FrameStyles => ({
  ...base,
  padding: lerp(base.padding, properties.padding, progress),
  background: discrete(base.background, properties.background ?? base.background, progress),
  borderRadius: lerp(base.borderRadius, properties.borderRadius, progress),
  shadowBlur: lerp(base.shadowBlur, properties.shadowBlur, progress),
  shadowOffsetX: lerp(base.shadowOffsetX, properties.shadowOffsetX, progress),
  shadowOffsetY: lerp(base.shadowOffsetY, properties.shadowOffsetY, progress),
  shadowColor: interpolateColor(base.shadowColor, properties.shadowColor, progress),
  borderWidth: lerp(base.borderWidth, properties.borderWidth, progress),
  borderColor: interpolateColor(base.borderColor, properties.borderColor, progress),
  portraitScreenZoom: lerp(base.portraitScreenZoom ?? 1, properties.portraitScreenZoom ?? 1, progress),
  portraitScreenPanX: lerp(base.portraitScreenPanX ?? 0, properties.portraitScreenPanX ?? 0, progress),
  portraitScreenPanY: lerp(base.portraitScreenPanY ?? 0, properties.portraitScreenPanY ?? 0, progress),
})

export const resolveTemporalWebcamProperties = (
  baseVisible: boolean,
  baseLayout: WebcamLayout,
  basePosition: WebcamPosition,
  baseStyles: WebcamStyles,
  properties: TemporalWebcamProperties,
  progress: number,
): { isVisible: boolean; alpha: number; layout: WebcamLayout; position: WebcamPosition; styles: WebcamStyles } => {
  const alpha = baseVisible === properties.isVisible ? Number(baseVisible) : baseVisible ? 1 - progress : progress
  const targetStyles = {
    ...baseStyles,
    ...properties.styles,
    crop: { ...baseStyles.crop, ...properties.styles.crop },
  }
  return {
    isVisible: alpha > 0,
    alpha,
    layout: discrete(baseLayout, properties.layout || baseLayout, progress),
    position: discrete(basePosition, properties.position, progress),
    styles: {
      ...baseStyles,
      shape: discrete(baseStyles.shape, targetStyles.shape, progress),
      borderRadius: lerp(baseStyles.borderRadius, targetStyles.borderRadius, progress),
      size: lerp(baseStyles.size, targetStyles.size, progress),
      sizeOnZoom: lerp(baseStyles.sizeOnZoom, targetStyles.sizeOnZoom, progress),
      shadowBlur: lerp(baseStyles.shadowBlur, targetStyles.shadowBlur, progress),
      shadowOffsetX: lerp(baseStyles.shadowOffsetX, targetStyles.shadowOffsetX, progress),
      shadowOffsetY: lerp(baseStyles.shadowOffsetY, targetStyles.shadowOffsetY, progress),
      shadowColor: interpolateColor(baseStyles.shadowColor, targetStyles.shadowColor, progress),
      isFlipped: discrete(baseStyles.isFlipped, targetStyles.isFlipped, progress),
      scaleOnZoom: discrete(baseStyles.scaleOnZoom, targetStyles.scaleOnZoom, progress),
      smartPosition: discrete(baseStyles.smartPosition, targetStyles.smartPosition, progress),
      border: discrete(baseStyles.border, targetStyles.border, progress),
      borderWidth: lerp(baseStyles.borderWidth, targetStyles.borderWidth, progress),
      borderColor: interpolateColor(baseStyles.borderColor, targetStyles.borderColor, progress),
      crop: {
        top: lerp(baseStyles.crop.top, targetStyles.crop.top, progress),
        right: lerp(baseStyles.crop.right, targetStyles.crop.right, progress),
        bottom: lerp(baseStyles.crop.bottom, targetStyles.crop.bottom, progress),
        left: lerp(baseStyles.crop.left, targetStyles.crop.left, progress),
      },
    },
  }
}

export const applyTemporalTransitionToRect = <T extends TemporalRect>(
  rect: T,
  transition: CameraSwapTransition,
  progress: number,
): T => {
  if (transition === 'none' || transition === 'fade' || progress <= 0 || progress >= 1) return rect
  const motion = Math.sin(Math.PI * progress)
  if (transition === 'slide') {
    return { ...rect, x: rect.x + rect.width * 0.12 * motion }
  }
  const scale = 1 - 0.12 * motion
  const width = rect.width * scale
  const height = rect.height * scale
  return {
    ...rect,
    x: rect.x + (rect.width - width) / 2,
    y: rect.y + (rect.height - height) / 2,
    width,
    height,
  }
}
