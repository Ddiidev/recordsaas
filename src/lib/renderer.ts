import { calculateZoomTransform, findLastMetadataIndex, getActiveZoomRegion } from './transform'
import { EASING_MAP } from './easing'
import { DEFAULTS } from './constants'
import { getVisibleZoomRegions } from './typing-zoom'
import {
  createLanePrecedenceContext,
  getTopActiveRegionAtTime,
  isRegionActiveAtTime,
  sortRegionsByLanePrecedence,
} from './timeline-lanes'
import { getWebcamAspectRatio, getWebcamRadius } from './webcam'
import { getSwapSlideStartConfig, resolveSwapRenderPlan, sameSwapParticipant } from './swap'
import { drawTimelineText } from './timeline-text'
import { getPersonMask } from './webcam-segmentation'
import {
  applyTemporalTransitionToRect,
  getTemporalPropertiesProgress,
  resolveTemporalFrameStyles,
  resolveTemporalWebcamProperties,
} from './temporal-properties'
import type {
  CameraSwapRegion,
  EditorState,
  RenderableState,
  SwapParticipant,
  WebcamLayout,
  WebcamPosition,
  WebcamStyles,
} from '../types'

type Rect = { x: number; y: number; width: number; height: number }
type MediaRectConfig = Rect & {
  radius: number
  shadowBlur: number
  shadowOffsetX: number
  shadowOffsetY: number
  shadowColor: string
  borderWidth: number
  borderColor: string
  zIndex: number
}

type BackgroundImageSource = HTMLImageElement | ImageBitmap
type PreloadedBackgroundImages = BackgroundImageSource | Map<string, BackgroundImageSource> | null
export type FloatingMonitorRenderSource = {
  source: CanvasImageSource
  width: number
  height: number
}
type ResolvedLayout = {
  mode: WebcamLayout['mode']
  desktopConfig: MediaRectConfig
  cameraConfig: MediaRectConfig | null
  cameraFlip: boolean
}
type WindowWithScreenCache = Window & {
  __instanceRenderCanvasCache?: Map<string, InstanceRenderCanvasCache>
  __backgroundCacheCanvas?: HTMLCanvasElement
  __backgroundCacheCtx?: CanvasRenderingContext2D | null
  __backgroundCacheKey?: string
  __mediaLayerCacheCanvas?: HTMLCanvasElement
  __mediaLayerCacheCtx?: CanvasRenderingContext2D | null
  __mediaLayerCacheKey?: string
}

type CachedRenderCanvas = {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}

type InstanceRenderCanvasCache = {
  screen?: CachedRenderCanvas
  composition?: CachedRenderCanvas
}

let blurSampleCanvas: HTMLCanvasElement | null = null
let blurSampleCtx: CanvasRenderingContext2D | null = null
let blurPixelCanvas: HTMLCanvasElement | null = null
let blurPixelCtx: CanvasRenderingContext2D | null = null
const roundedRectPathCache = new Map<string, Path2D>()
const ROUNDED_RECT_PATH_CACHE_LIMIT = 128
const INSTANCE_RENDER_CANVAS_CACHE_LIMIT = 16
const objectValuesCache = new WeakMap<object, unknown[]>()

const getObjectValuesCached = <T>(source: Record<string, T> | null | undefined): T[] => {
  if (!source) return []
  const cached = objectValuesCache.get(source)
  if (cached) return cached as T[]
  const values = Object.values(source)
  objectValuesCache.set(source, values)
  return values
}

const getSourceFrameKey = (source: CanvasImageSource): string | null => {
  if (typeof VideoFrame !== 'undefined' && source instanceof VideoFrame) {
    return `vf:${source.timestamp ?? 'unknown'}:${source.displayWidth}x${source.displayHeight}`
  }
  return null
}

const getRoundedRectPath = (rect: Rect, radius: number): Path2D => {
  const key = [
    Math.round(rect.x * 100) / 100,
    Math.round(rect.y * 100) / 100,
    Math.round(rect.width * 100) / 100,
    Math.round(rect.height * 100) / 100,
    Math.round(radius * 100) / 100,
  ].join(':')
  const cached = roundedRectPathCache.get(key)
  if (cached) return cached

  const path = new Path2D()
  path.roundRect(rect.x, rect.y, rect.width, rect.height, radius)
  if (roundedRectPathCache.size >= ROUNDED_RECT_PATH_CACHE_LIMIT) {
    const firstKey = roundedRectPathCache.keys().next().value
    if (firstKey) roundedRectPathCache.delete(firstKey)
  }
  roundedRectPathCache.set(key, path)
  return path
}

const getOrCreateInstanceRenderCanvas = (
  kind: keyof InstanceRenderCanvasCache,
  instanceKey: string,
  width: number,
  height: number,
): CachedRenderCanvas | null => {
  const roundedWidth = Math.max(1, Math.round(width))
  const roundedHeight = Math.max(1, Math.round(height))
  const cacheWindow = window as WindowWithScreenCache
  const cache = cacheWindow.__instanceRenderCanvasCache || new Map<string, InstanceRenderCanvasCache>()
  cacheWindow.__instanceRenderCanvasCache = cache

  let entry = cache.get(instanceKey)
  if (!entry) {
    if (cache.size >= INSTANCE_RENDER_CANVAS_CACHE_LIMIT) {
      const oldestKey = cache.keys().next().value
      if (oldestKey) cache.delete(oldestKey)
    }
    entry = {}
  } else {
    cache.delete(instanceKey)
  }
  cache.set(instanceKey, entry)

  let cachedCanvas = entry[kind]
  if (!cachedCanvas) {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    cachedCanvas = { canvas, ctx }
    entry[kind] = cachedCanvas
  }

  if (cachedCanvas.canvas.width !== roundedWidth) cachedCanvas.canvas.width = roundedWidth
  if (cachedCanvas.canvas.height !== roundedHeight) cachedCanvas.canvas.height = roundedHeight
  return cachedCanvas
}

const getOrCreateCanvas = (
  kind: 'sample' | 'pixel' | 'background' | 'media-layer',
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null => {
  const roundedWidth = Math.max(1, Math.round(width))
  const roundedHeight = Math.max(1, Math.round(height))

  if (kind === 'sample') {
    if (!blurSampleCanvas) {
      blurSampleCanvas = document.createElement('canvas')
      blurSampleCtx = blurSampleCanvas.getContext('2d')
    }
    if (!blurSampleCanvas || !blurSampleCtx) return null
    if (blurSampleCanvas.width !== roundedWidth) blurSampleCanvas.width = roundedWidth
    if (blurSampleCanvas.height !== roundedHeight) blurSampleCanvas.height = roundedHeight
    return { canvas: blurSampleCanvas, ctx: blurSampleCtx }
  }

  if (kind === 'background') {
    const cacheWindow = window as WindowWithScreenCache
    if (!cacheWindow.__backgroundCacheCanvas) {
      cacheWindow.__backgroundCacheCanvas = document.createElement('canvas')
      cacheWindow.__backgroundCacheCtx = cacheWindow.__backgroundCacheCanvas.getContext('2d')
    }
    const canvas = cacheWindow.__backgroundCacheCanvas
    const ctx = cacheWindow.__backgroundCacheCtx
    if (!canvas || !ctx) return null
    if (canvas.width !== roundedWidth) canvas.width = roundedWidth
    if (canvas.height !== roundedHeight) canvas.height = roundedHeight
    return { canvas, ctx }
  }

  if (kind === 'media-layer') {
    const cacheWindow = window as WindowWithScreenCache
    if (!cacheWindow.__mediaLayerCacheCanvas) {
      cacheWindow.__mediaLayerCacheCanvas = document.createElement('canvas')
      cacheWindow.__mediaLayerCacheCtx = cacheWindow.__mediaLayerCacheCanvas.getContext('2d')
    }
    const canvas = cacheWindow.__mediaLayerCacheCanvas
    const ctx = cacheWindow.__mediaLayerCacheCtx
    if (!canvas || !ctx) return null
    if (canvas.width !== roundedWidth) canvas.width = roundedWidth
    if (canvas.height !== roundedHeight) canvas.height = roundedHeight
    return { canvas, ctx }
  }

  if (!blurPixelCanvas) {
    blurPixelCanvas = document.createElement('canvas')
    blurPixelCtx = blurPixelCanvas.getContext('2d')
  }
  if (!blurPixelCanvas || !blurPixelCtx) return null
  if (blurPixelCanvas.width !== roundedWidth) blurPixelCanvas.width = roundedWidth
  if (blurPixelCanvas.height !== roundedHeight) blurPixelCanvas.height = roundedHeight
  return { canvas: blurPixelCanvas, ctx: blurPixelCtx }
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))

const resolveBlurRect = (
  region: RenderableState['blurRegions'][string],
  frameX: number,
  frameY: number,
  frameWidth: number,
  frameHeight: number,
): Rect | null => {
  if (frameWidth <= 0 || frameHeight <= 0) return null

  const normalizedWidth = clamp(region.width, 0.01, 1)
  const normalizedHeight = clamp(region.height, 0.01, 1)
  const normalizedX = clamp(region.x, 0, 1 - normalizedWidth)
  const normalizedY = clamp(region.y, 0, 1 - normalizedHeight)

  const x = frameX + normalizedX * frameWidth
  const y = frameY + normalizedY * frameHeight
  const maxWidth = frameX + frameWidth - x
  const maxHeight = frameY + frameHeight - y
  const width = Math.max(1, Math.round(Math.min(normalizedWidth * frameWidth, maxWidth)))
  const height = Math.max(1, Math.round(Math.min(normalizedHeight * frameHeight, maxHeight)))

  if (width <= 0 || height <= 0) return null

  return {
    x: Math.round(x),
    y: Math.round(y),
    width,
    height,
  }
}

const applyBlurToRect = (ctx: CanvasRenderingContext2D, rect: Rect, intensity: number) => {
  const blurRadius = Math.max(0, intensity)
  if (blurRadius <= 0 || rect.width <= 0 || rect.height <= 0) return

  const sourceCanvas = ctx.canvas as CanvasImageSource
  const padding = Math.ceil(blurRadius * 2)
  const sampleX = Math.max(0, rect.x - padding)
  const sampleY = Math.max(0, rect.y - padding)
  const sampleWidth = Math.min(ctx.canvas.width - sampleX, rect.width + padding * 2)
  const sampleHeight = Math.min(ctx.canvas.height - sampleY, rect.height + padding * 2)
  if (sampleWidth <= 0 || sampleHeight <= 0) return

  const sample = getOrCreateCanvas('sample', sampleWidth, sampleHeight)
  if (!sample) return

  sample.ctx.clearRect(0, 0, sampleWidth, sampleHeight)
  sample.ctx.drawImage(sourceCanvas, sampleX, sampleY, sampleWidth, sampleHeight, 0, 0, sampleWidth, sampleHeight)

  ctx.save()
  ctx.beginPath()
  ctx.rect(rect.x, rect.y, rect.width, rect.height)
  ctx.clip()
  ctx.filter = `blur(${blurRadius}px)`
  ctx.drawImage(sample.canvas, sampleX, sampleY, sampleWidth, sampleHeight)
  ctx.restore()
}

const applyPixelationToRect = (ctx: CanvasRenderingContext2D, rect: Rect, intensity: number) => {
  const pixelSize = Math.max(1, Math.round(intensity))
  if (rect.width <= 0 || rect.height <= 0) return

  const sourceCanvas = ctx.canvas as CanvasImageSource
  const scaledWidth = Math.max(1, Math.floor(rect.width / pixelSize))
  const scaledHeight = Math.max(1, Math.floor(rect.height / pixelSize))
  const pixelCanvas = getOrCreateCanvas('pixel', scaledWidth, scaledHeight)
  if (!pixelCanvas) return

  pixelCanvas.ctx.imageSmoothingEnabled = true
  pixelCanvas.ctx.clearRect(0, 0, scaledWidth, scaledHeight)
  pixelCanvas.ctx.drawImage(sourceCanvas, rect.x, rect.y, rect.width, rect.height, 0, 0, scaledWidth, scaledHeight)

  ctx.save()
  ctx.beginPath()
  ctx.rect(rect.x, rect.y, rect.width, rect.height)
  ctx.clip()
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(pixelCanvas.canvas, 0, 0, scaledWidth, scaledHeight, rect.x, rect.y, rect.width, rect.height)
  ctx.restore()
}

function getWebcamRectForPosition(
  pos: WebcamPosition['pos'],
  width: number,
  height: number,
  outputWidth: number,
  outputHeight: number,
): Rect {
  const baseSize = Math.min(outputWidth, outputHeight)
  const edgePadding = baseSize * 0.02

  switch (pos) {
    case 'top-left':
      return { x: edgePadding, y: edgePadding, width, height }
    case 'top-center':
      return { x: (outputWidth - width) / 2, y: edgePadding, width, height }
    case 'top-right':
      return { x: outputWidth - width - edgePadding, y: edgePadding, width, height }
    case 'left-center':
      return { x: edgePadding, y: (outputHeight - height) / 2, width, height }
    case 'right-center':
      return { x: outputWidth - width - edgePadding, y: (outputHeight - height) / 2, width, height }
    case 'bottom-left':
      return { x: edgePadding, y: outputHeight - height - edgePadding, width, height }
    case 'bottom-center':
      return { x: (outputWidth - width) / 2, y: outputHeight - height - edgePadding, width, height }
    case 'center-center':
      return { x: (outputWidth - width) / 2, y: (outputHeight - height) / 2, width, height }
    default:
      return { x: outputWidth - width - edgePadding, y: outputHeight - height - edgePadding, width, height }
  }
}

function lerp(start: number, end: number, t: number): number {
  return start * (1 - t) + end * t
}

const insetRect = (rect: Rect, insetX: number, insetY: number): Rect => ({
  x: rect.x + insetX,
  y: rect.y + insetY,
  width: Math.max(1, rect.width - insetX * 2),
  height: Math.max(1, rect.height - insetY * 2),
})

const fitRectWithinBounds = (bounds: Rect, aspectRatio: number): Rect => {
  if (bounds.width <= 0 || bounds.height <= 0) return bounds

  const safeAspectRatio = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1
  let width = bounds.width
  let height = width / safeAspectRatio

  if (height > bounds.height) {
    height = bounds.height
    width = height * safeAspectRatio
  }

  return {
    x: bounds.x + (bounds.width - width) / 2,
    y: bounds.y + (bounds.height - height) / 2,
    width,
    height,
  }
}

const createFrameConfig = (
  rect: Rect,
  frameStyles: RenderableState['frameStyles'],
  zIndex: number,
  outputWidth: number,
  outputHeight: number,
  isPortrait: boolean,
): MediaRectConfig => {
  const zoom = isPortrait ? Math.max(1, Math.min(3, frameStyles.portraitScreenZoom ?? 1)) : 1
  const panX = isPortrait ? Math.max(-0.5, Math.min(0.5, frameStyles.portraitScreenPanX ?? 0)) : 0
  const panY = isPortrait ? Math.max(-0.5, Math.min(0.5, frameStyles.portraitScreenPanY ?? 0)) : 0
  const centerX = outputWidth / 2
  const centerY = outputHeight / 2
  const transformedRect = {
    x: centerX + (rect.x - centerX) * zoom + panX * outputWidth,
    y: centerY + (rect.y - centerY) * zoom + panY * outputHeight,
    width: rect.width * zoom,
    height: rect.height * zoom,
  }

  return {
    ...transformedRect,
    radius: frameStyles.borderRadius,
    shadowBlur: frameStyles.shadowBlur,
    shadowOffsetX: frameStyles.shadowOffsetX,
    shadowOffsetY: frameStyles.shadowOffsetY,
    shadowColor: frameStyles.shadowColor,
    borderWidth: frameStyles.borderWidth,
    borderColor: frameStyles.borderColor,
    zIndex,
  }
}

const createStyledCameraConfig = (rect: Rect, webcamStyles: WebcamStyles, zIndex: number): MediaRectConfig => ({
  ...rect,
  radius: getWebcamRadius(webcamStyles.shape, rect.width, rect.height, webcamStyles.borderRadius),
  shadowBlur: webcamStyles.shadowBlur,
  shadowOffsetX: webcamStyles.shadowOffsetX,
  shadowOffsetY: webcamStyles.shadowOffsetY,
  shadowColor: webcamStyles.shadowColor,
  borderWidth: webcamStyles.border ? webcamStyles.borderWidth : 0,
  borderColor: webcamStyles.borderColor || 'rgba(0,0,0,0)',
  zIndex,
})

const lerpConfig = (a: MediaRectConfig, b: MediaRectConfig, progress: number): MediaRectConfig => ({
  x: lerp(a.x, b.x, progress),
  y: lerp(a.y, b.y, progress),
  width: lerp(a.width, b.width, progress),
  height: lerp(a.height, b.height, progress),
  radius: lerp(a.radius, b.radius, progress),
  shadowBlur: lerp(a.shadowBlur, b.shadowBlur, progress),
  shadowOffsetX: lerp(a.shadowOffsetX, b.shadowOffsetX, progress),
  shadowOffsetY: lerp(a.shadowOffsetY, b.shadowOffsetY, progress),
  borderWidth: lerp(a.borderWidth, b.borderWidth, progress),
  shadowColor: progress > 0.5 ? b.shadowColor : a.shadowColor,
  borderColor: progress > 0.5 ? b.borderColor : a.borderColor,
  zIndex: progress > 0.5 ? b.zIndex : a.zIndex,
})

const buildOverlayCameraConfig = ({
  webcamPosition,
  webcamStyles,
  activeZoomRegion,
  currentTime,
  outputWidth,
  outputHeight,
}: {
  webcamPosition: WebcamPosition
  webcamStyles: WebcamStyles
  activeZoomRegion: RenderableState['zoomRegions'][string] | null
  currentTime: number
  outputWidth: number
  outputHeight: number
}): MediaRectConfig => {
  let finalWebcamScale = 1

  if (webcamStyles.scaleOnZoom && activeZoomRegion) {
    const { startTime, duration, transitionDuration } = activeZoomRegion
    const zoomInEndTime = startTime + transitionDuration
    const zoomOutStartTime = startTime + duration - transitionDuration
    const easingFn = EASING_MAP[activeZoomRegion.easing as keyof typeof EASING_MAP] || EASING_MAP.Balanced
    if (currentTime < zoomInEndTime) {
      finalWebcamScale = lerp(
        1,
        DEFAULTS.CAMERA.SCALE_ON_ZOOM_AMOUNT,
        easingFn((currentTime - startTime) / transitionDuration),
      )
    } else if (currentTime >= zoomOutStartTime) {
      finalWebcamScale = lerp(
        DEFAULTS.CAMERA.SCALE_ON_ZOOM_AMOUNT,
        1,
        easingFn((currentTime - zoomOutStartTime) / transitionDuration),
      )
    } else {
      finalWebcamScale = DEFAULTS.CAMERA.SCALE_ON_ZOOM_AMOUNT
    }
  }

  const baseSize = Math.min(outputWidth, outputHeight)
  const edgePadding = baseSize * 0.02
  const aspectRatio = getWebcamAspectRatio(webcamStyles.shape)
  let startSize = webcamStyles.size
  let targetSize = webcamStyles.sizeOnZoom
  let t = 0

  if (webcamStyles.scaleOnZoom && activeZoomRegion) {
    const { startTime, duration, transitionDuration } = activeZoomRegion
    const zoomInEndTime = startTime + transitionDuration
    const zoomOutStartTime = startTime + duration - transitionDuration
    const easingFn = EASING_MAP[activeZoomRegion.easing as keyof typeof EASING_MAP] || EASING_MAP.Balanced
    if (currentTime < zoomInEndTime) {
      t = easingFn((currentTime - startTime) / transitionDuration)
    } else if (currentTime >= zoomOutStartTime) {
      t = easingFn((currentTime - zoomOutStartTime) / transitionDuration)
      ;[startSize, targetSize] = [targetSize, startSize]
    } else {
      startSize = targetSize
      t = 1
    }
  }

  const desiredWebcamWidth = baseSize * (lerp(startSize, targetSize, t) / 100)
  const maxWebcamWidth = Math.min(outputWidth - edgePadding * 2, (outputHeight - edgePadding * 2) * aspectRatio)
  const webcamWidth = Math.min(desiredWebcamWidth, maxWebcamWidth / finalWebcamScale)
  const webcamHeight = webcamWidth / aspectRatio
  const webcamRect = getWebcamRectForPosition(webcamPosition.pos, webcamWidth, webcamHeight, outputWidth, outputHeight)
  const scaledWebcamWidth = webcamRect.width * finalWebcamScale
  const scaledWebcamHeight = webcamRect.height * finalWebcamScale

  return createStyledCameraConfig(
    {
      x: webcamRect.x,
      y: webcamRect.y,
      width: scaledWebcamWidth,
      height: scaledWebcamHeight,
    },
    webcamStyles,
    1,
  )
}

const resolveLayoutConfig = ({
  state,
  frameConfig,
  activeZoomRegion,
  currentTime,
  outputWidth,
  outputHeight,
  availableWidth,
  availableHeight,
}: {
  state: RenderableState
  frameConfig: MediaRectConfig
  activeZoomRegion: RenderableState['zoomRegions'][string] | null
  currentTime: number
  outputWidth: number
  outputHeight: number
  availableWidth: number
  availableHeight: number
}): ResolvedLayout => {
  const { webcamLayout, webcamPosition, webcamStyles } = state
  const effectiveLayout = webcamLayout.mode === 'vertical' && outputHeight <= outputWidth
    ? { ...webcamLayout, mode: 'overlay' as const }
    : webcamLayout
  const baseInset = Math.min(outputWidth, outputHeight) * 0.02
  const sidebarWidth = availableWidth * (effectiveLayout.webcamWidthPercent / 100)
  const hasFramePadding = state.frameStyles.padding > 0
  const gap = hasFramePadding ? baseInset : 0
  const sidebarOnLeft = effectiveLayout.side === 'left'
  const availableArea: Rect = {
    x: outputWidth * (state.frameStyles.padding / 100),
    y: outputHeight * (state.frameStyles.padding / 100),
    width: availableWidth,
    height: availableHeight,
  }

  if (effectiveLayout.mode === 'overlay') {
    return {
      mode: 'overlay',
      desktopConfig: frameConfig,
      cameraConfig: buildOverlayCameraConfig({
        webcamPosition,
        webcamStyles,
        activeZoomRegion,
        currentTime,
        outputWidth,
        outputHeight,
      }),
      cameraFlip: webcamStyles.isFlipped,
    }
  }

  if (effectiveLayout.mode === 'vertical') {
    const cameraWidth = availableArea.width
    const cameraHeight = Math.min(availableArea.height * 0.38, cameraWidth / (16 / 9))
    const position = webcamPosition.pos
    const cameraY =
      position === 'top-center' || position === 'top-left' || position === 'top-right'
        ? availableArea.y
        : position === 'center-center' || position === 'left-center' || position === 'right-center'
          ? availableArea.y + (availableArea.height - cameraHeight) / 2
          : availableArea.y + availableArea.height - cameraHeight
    const cameraStyles: WebcamStyles = { ...webcamStyles, shape: 'rectangle' }

    return {
      mode: 'vertical',
      desktopConfig: frameConfig,
      cameraConfig: createStyledCameraConfig(
        { x: availableArea.x, y: cameraY, width: cameraWidth, height: cameraHeight },
        cameraStyles,
        1,
      ),
      cameraFlip: webcamStyles.isFlipped,
    }
  }

  const desktopAreaWidth = Math.max(1, availableArea.width - sidebarWidth - gap)
  const sidebarArea: Rect = sidebarOnLeft
    ? {
        x: availableArea.x,
        y: availableArea.y,
        width: sidebarWidth,
        height: availableArea.height,
      }
    : {
        x: availableArea.x + desktopAreaWidth + gap,
        y: availableArea.y,
        width: sidebarWidth,
        height: availableArea.height,
      }
  const desktopArea: Rect = sidebarOnLeft
    ? {
        x: availableArea.x + sidebarWidth + gap,
        y: availableArea.y,
        width: desktopAreaWidth,
        height: availableArea.height,
      }
    : {
        x: availableArea.x,
        y: availableArea.y,
        width: desktopAreaWidth,
        height: availableArea.height,
      }

  const desktopRect = fitRectWithinBounds(desktopArea, state.videoDimensions.width / state.videoDimensions.height)

  if (effectiveLayout.mode === 'side-by-side') {
    const cameraBounds = hasFramePadding ? insetRect(sidebarArea, baseInset * 0.75, baseInset * 0.75) : sidebarArea
    const fittedCameraRect = fitRectWithinBounds(cameraBounds, getWebcamAspectRatio(webcamStyles.shape))
    const cameraRect: Rect = {
      ...fittedCameraRect,
      x: sidebarOnLeft ? cameraBounds.x + cameraBounds.width - fittedCameraRect.width : cameraBounds.x,
    }
    return {
      mode: 'side-by-side',
      desktopConfig: createFrameConfig(
        desktopRect,
        state.frameStyles,
        0,
        outputWidth,
        outputHeight,
        state.aspectRatio === '9:16',
      ),
      cameraConfig: createStyledCameraConfig(cameraRect, webcamStyles, 1),
      cameraFlip: webcamStyles.isFlipped,
    }
  }

  return {
    mode: 'overlay',
    desktopConfig: frameConfig,
    cameraConfig: null,
    cameraFlip: webcamStyles.isFlipped,
  }
}

/**
 * Draws the background with optimized rendering
 */
const drawBackground = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  backgroundState: EditorState['frameStyles']['background'],
  preloadedImage: BackgroundImageSource | null,
): void => {
  const imageReady = preloadedImage && ('complete' in preloadedImage ? preloadedImage.complete : true)
  const imageKey = preloadedImage && imageReady ? `${preloadedImage.width}x${preloadedImage.height}` : 'no-image'
  const cacheKey = JSON.stringify({
    width,
    height,
    backgroundState,
    imageKey,
  })
  const cacheWindow = window as WindowWithScreenCache
  const cachedBackground = getOrCreateCanvas('background', width, height)
  if (cachedBackground && cacheWindow.__backgroundCacheKey === cacheKey) {
    ctx.drawImage(cachedBackground.canvas, 0, 0)
    return
  }

  const targetCtx = cachedBackground?.ctx ?? ctx
  targetCtx.clearRect(0, 0, width, height)

  switch (backgroundState.type) {
    case 'color':
      targetCtx.fillStyle = backgroundState.color || '#000000'
      targetCtx.fillRect(0, 0, width, height)
      break
    case 'gradient': {
      const start = backgroundState.gradientStart || '#000000'
      const end = backgroundState.gradientEnd || '#ffffff'
      const direction = backgroundState.gradientDirection || 'to right'
      let gradient

      if (direction.startsWith('circle')) {
        gradient = targetCtx.createRadialGradient(
          width / 2,
          height / 2,
          0,
          width / 2,
          height / 2,
          Math.max(width, height) / 2,
        )
        if (direction === 'circle-in') {
          gradient.addColorStop(0, end)
          gradient.addColorStop(1, start)
        } else {
          gradient.addColorStop(0, start)
          gradient.addColorStop(1, end)
        }
      } else {
        const getCoords = (dir: string) => {
          switch (dir) {
            case 'to bottom':
              return [0, 0, 0, height]
            case 'to top':
              return [0, height, 0, 0]
            case 'to right':
              return [0, 0, width, 0]
            case 'to left':
              return [width, 0, 0, 0]
            case 'to bottom right':
              return [0, 0, width, height]
            case 'to bottom left':
              return [width, 0, 0, height]
            case 'to top right':
              return [0, height, width, 0]
            case 'to top left':
              return [width, height, 0, 0]
            default:
              return [0, 0, width, 0]
          }
        }
        const coords = getCoords(direction)
        gradient = targetCtx.createLinearGradient(coords[0], coords[1], coords[2], coords[3])
        gradient.addColorStop(0, start)
        gradient.addColorStop(1, end)
      }

      targetCtx.fillStyle = gradient
      targetCtx.fillRect(0, 0, width, height)
      break
    }
    case 'image':
    case 'wallpaper': {
      if (preloadedImage && imageReady) {
        const img = preloadedImage
        const imgRatio = img.width / img.height
        const canvasRatio = width / height
        let sx, sy, sWidth, sHeight

        if (imgRatio > canvasRatio) {
          sHeight = img.height
          sWidth = sHeight * canvasRatio
          sx = (img.width - sWidth) / 2
          sy = 0
        } else {
          sWidth = img.width
          sHeight = sWidth / canvasRatio
          sx = 0
          sy = (img.height - sHeight) / 2
        }
        targetCtx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, width, height)
      } else {
        targetCtx.fillStyle = 'oklch(0.2077 0.0398 265.7549)'
        targetCtx.fillRect(0, 0, width, height)
      }
      break
    }
    default:
      targetCtx.fillStyle = 'oklch(0.2077 0.0398 265.7549)'
      targetCtx.fillRect(0, 0, width, height)
  }

  if (cachedBackground) {
    cacheWindow.__backgroundCacheKey = cacheKey
    ctx.drawImage(cachedBackground.canvas, 0, 0)
  }
}

const resolvePreloadedBackgroundImage = (
  background: EditorState['frameStyles']['background'],
  preloadedImages: PreloadedBackgroundImages,
): BackgroundImageSource | null => {
  if (!preloadedImages || !(preloadedImages instanceof Map)) return preloadedImages
  return background.imageUrl ? (preloadedImages.get(background.imageUrl) ?? null) : null
}

/**
 * Main rendering function with enhanced visuals
 */
export const drawScene = (
  ctx: CanvasRenderingContext2D,
  state: RenderableState,
  videoElement: CanvasImageSource,
  webcamVideoElement: CanvasImageSource | null,
  currentTime: number,
  outputWidth: number,
  outputHeight: number,
  preloadedBgImage: PreloadedBackgroundImages,
  webcamDimensions?: { width: number; height: number },
  exportQuality?: string,
  floatingMonitorSources: Record<string, FloatingMonitorRenderSource> = {},
  monitorAncestry: ReadonlySet<string> = new Set(),
  monitorSourcePath = 'main',
  previewRenderScale = 1,
  cursorTime = currentTime,
  showMainScreen = true,
): void => {
  if (!state.videoDimensions.width || !state.videoDimensions.height) return

  const laneContext = createLanePrecedenceContext(state.timelineLanes)
  const swapRegions = getObjectValuesCached(state.swapRegions)
  const temporalPropertiesRegions = getObjectValuesCached(state.temporalPropertiesRegions)
  const zoomRegions = getVisibleZoomRegions(state.zoomRegions, state.typingZoomEnabled !== false)
  const blurRegions = getObjectValuesCached(state.blurRegions)
  const floatingMonitorRegions = getObjectValuesCached(state.floatingMonitorRegions)
  const activeBlurRegions =
    blurRegions.length > 0
      ? sortRegionsByLanePrecedence(
          blurRegions.filter((region) => isRegionActiveAtTime(region, currentTime)),
          laneContext,
        ).reverse()
      : []
  const activeMainScreenPropertiesRegion = getTopActiveRegionAtTime(
    temporalPropertiesRegions.filter(
      (region) => region.target === 'main-screen' && isRegionActiveAtTime(region, currentTime),
    ),
    currentTime,
    laneContext,
  )
  const activeWebcamPropertiesRegion = getTopActiveRegionAtTime(
    temporalPropertiesRegions.filter(
      (region) => region.target === 'webcam' && isRegionActiveAtTime(region, currentTime),
    ),
    currentTime,
    laneContext,
  )
  const mainScreenPropertiesProgress = activeMainScreenPropertiesRegion
    ? EASING_MAP.Balanced(getTemporalPropertiesProgress(activeMainScreenPropertiesRegion, currentTime))
    : 0
  const webcamPropertiesProgress = activeWebcamPropertiesRegion
    ? EASING_MAP.Balanced(getTemporalPropertiesProgress(activeWebcamPropertiesRegion, currentTime))
    : 0
  const frameStyles = activeMainScreenPropertiesRegion
    ? resolveTemporalFrameStyles(
        state.frameStyles,
        activeMainScreenPropertiesRegion.mainScreen,
        mainScreenPropertiesProgress,
      )
    : state.frameStyles
  const resolvedWebcam = activeWebcamPropertiesRegion
    ? resolveTemporalWebcamProperties(
        state.isWebcamVisible,
        state.webcamLayout,
        state.webcamPosition,
        state.webcamStyles,
        activeWebcamPropertiesRegion.webcam,
        webcamPropertiesProgress,
      )
    : {
        isVisible: state.isWebcamVisible,
        alpha: Number(state.isWebcamVisible),
        layout: state.webcamLayout,
        position: state.webcamPosition,
        styles: state.webcamStyles,
      }
  const effectiveState: RenderableState = {
    ...state,
    frameStyles,
    isWebcamVisible: resolvedWebcam.isVisible,
    webcamLayout: resolvedWebcam.layout,
    webcamPosition: resolvedWebcam.position,
    webcamStyles: resolvedWebcam.styles,
  }

  // Enable rendering - 'ultra high' uses bicubic interpolation, otherwise bilinear (faster)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = exportQuality === 'ultra high' ? 'high' : 'medium'

  // --- 1. Draw Background ---
  drawBackground(
    ctx,
    outputWidth,
    outputHeight,
    frameStyles.background,
    resolvePreloadedBackgroundImage(frameStyles.background, preloadedBgImage),
  )

  // --- 2. Calculate Frame and Content Dimensions ---
  const { videoDimensions } = state
  const paddingPercent = frameStyles.padding / 100
  const availableWidth = outputWidth * (1 - 2 * paddingPercent)
  const availableHeight = outputHeight * (1 - 2 * paddingPercent)
  const videoAspectRatio = videoDimensions.width / videoDimensions.height

  let frameContentWidth, frameContentHeight
  if (availableWidth / availableHeight > videoAspectRatio) {
    frameContentHeight = availableHeight
    frameContentWidth = frameContentHeight * videoAspectRatio
  } else {
    frameContentWidth = availableWidth
    frameContentHeight = frameContentWidth / videoAspectRatio
  }

  const frameX = (outputWidth - frameContentWidth) / 2
  const frameY = (outputHeight - frameContentHeight) / 2

  // --- 3. Determine Swap Region and Transitions ---
  const activeSwapRegion = getTopActiveRegionAtTime(swapRegions, currentTime, laneContext)
  const isSwapped = false
  let swapProgress = 0

  if (activeSwapRegion) {
    const TRANSITION_DURATION = activeSwapRegion.transitionDuration ?? 0.3
    swapProgress = 1
    if (activeSwapRegion.transition !== 'none') {
      const timeIn = currentTime - activeSwapRegion.startTime
      const timeOut = activeSwapRegion.startTime + activeSwapRegion.duration - currentTime
      if (timeIn < TRANSITION_DURATION) {
        swapProgress = timeIn / TRANSITION_DURATION
      } else if (timeOut < TRANSITION_DURATION) {
        swapProgress = timeOut / TRANSITION_DURATION
      }
    }
  }

  // --- 4. Prepare Screen Canvas (Video + Clicks + Cursor + Zoom) ---
  const screenCache = getOrCreateInstanceRenderCanvas(
    'screen',
    monitorSourcePath,
    frameContentWidth,
    frameContentHeight,
  )
  if (screenCache) {
    const sCtx = screenCache.ctx
    sCtx.imageSmoothingEnabled = true
    sCtx.imageSmoothingQuality = ctx.imageSmoothingQuality
    sCtx.clearRect(0, 0, frameContentWidth, frameContentHeight)

    sCtx.save()
    const { scale, translateX, translateY, transformOrigin } = calculateZoomTransform(
      currentTime,
      zoomRegions,
      laneContext,
      state.metadata,
      state.recordingGeometry || state.videoDimensions,
      { width: frameContentWidth, height: frameContentHeight },
      state.typingZoomFollowStyle,
    )
    const [originXStr, originYStr] = transformOrigin.split(' ')
    const originPxX = (parseFloat(originXStr) / 100) * frameContentWidth
    const originPxY = (parseFloat(originYStr) / 100) * frameContentHeight

    sCtx.translate(originPxX, originPxY)
    sCtx.scale(scale, scale)
    sCtx.translate(translateX, translateY)
    sCtx.translate(-originPxX, -originPxY)

    sCtx.drawImage(videoElement, 0, 0, frameContentWidth, frameContentHeight)

    const lastEventIndex = findLastMetadataIndex(state.metadata, cursorTime)
    let mostRecentClick = undefined
    const recentRippleClicks = []
    const maxClickEffectDuration = Math.max(
      state.cursorStyles.clickRippleEffect ? state.cursorStyles.clickRippleDuration : 0,
      state.cursorStyles.clickScaleEffect ? state.cursorStyles.clickScaleDuration : 0,
    )
    if (state.recordingGeometry && lastEventIndex > -1 && maxClickEffectDuration > 0) {
      for (let i = lastEventIndex; i >= 0; i--) {
        const event = state.metadata[i]
        const age = cursorTime - event.timestamp
        if (age >= maxClickEffectDuration) break
        if (event.type !== 'click' || !event.pressed || cursorTime < event.timestamp) continue
        if (!mostRecentClick && state.cursorStyles.clickScaleEffect && age < state.cursorStyles.clickScaleDuration) {
          mostRecentClick = event
        }
        if (state.cursorStyles.clickRippleEffect && age < state.cursorStyles.clickRippleDuration) {
          recentRippleClicks.push(event)
        }
      }
    }

    if (state.cursorStyles.clickRippleEffect && state.recordingGeometry && recentRippleClicks.length > 0) {
      const { clickRippleDuration, clickRippleSize, clickRippleColor } = state.cursorStyles
      for (const click of recentRippleClicks) {
        const progress = (cursorTime - click.timestamp) / clickRippleDuration
        const easedProgress = EASING_MAP.Balanced(progress)
        const currentRadius = easedProgress * clickRippleSize
        const currentOpacity = 1 - easedProgress

        const cursorX = (click.x / state.recordingGeometry.width) * frameContentWidth
        const cursorY = (click.y / state.recordingGeometry.height) * frameContentHeight
        const colorResult = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(clickRippleColor)
        if (colorResult) {
          const [r, g, b, baseAlpha] = colorResult.slice(1).map(Number)
          sCtx.fillStyle = `rgba(${r}, ${g}, ${b}, ${baseAlpha * currentOpacity})`
        }

        sCtx.beginPath()
        sCtx.arc(cursorX, cursorY, currentRadius, 0, 2 * Math.PI)
        sCtx.fill()
      }
    }

    if (state.cursorStyles.showCursor && lastEventIndex > -1 && state.recordingGeometry) {
      const event = state.metadata[lastEventIndex]
      if (event && cursorTime - event.timestamp < 0.1) {
        let cursorData = event.cursorImageKey ? state.cursorBitmapsToRender.get(event.cursorImageKey) : undefined
        if (!cursorData) {
          if (state.platform === 'win32') {
            cursorData = state.cursorBitmapsToRender.get('IDC_ARROW-0')
          } else if (state.platform === 'darwin') {
            cursorData = state.cursorBitmapsToRender.get('arrow-0')
          }
          if (!cursorData) {
            cursorData = state.cursorBitmapsToRender.values().next().value
          }
        }
        if (cursorData && cursorData.imageBitmap && cursorData.width > 0) {
          const cursorX = (event.x / state.recordingGeometry.width) * frameContentWidth
          const cursorY = (event.y / state.recordingGeometry.height) * frameContentHeight
          const drawX = Math.round(cursorX - cursorData.xhot)
          const drawY = Math.round(cursorY - cursorData.yhot)

          sCtx.save()
          let cursorScale = 1
          if (state.cursorStyles.clickScaleEffect) {
            const { clickScaleDuration, clickScaleAmount, clickScaleEasing } = state.cursorStyles
            if (mostRecentClick) {
              const progress = (cursorTime - mostRecentClick.timestamp) / clickScaleDuration
              const easingFn = EASING_MAP[clickScaleEasing as keyof typeof EASING_MAP] || EASING_MAP.Balanced
              cursorScale = 1 - (1 - clickScaleAmount) * Math.sin(easingFn(progress) * Math.PI)
            }
          }

          const { shadowBlur, shadowOffsetX, shadowOffsetY, shadowColor } = state.cursorStyles
          if (shadowBlur > 0 || shadowOffsetX !== 0 || shadowOffsetY !== 0) {
            sCtx.filter = `drop-shadow(${shadowOffsetX}px ${shadowOffsetY}px ${shadowBlur}px ${shadowColor})`
          }

          if (cursorScale !== 1) {
            const scaleCenterX = drawX + cursorData.xhot
            const scaleCenterY = drawY + cursorData.yhot
            sCtx.translate(scaleCenterX, scaleCenterY)
            sCtx.scale(cursorScale, cursorScale)
            sCtx.translate(-scaleCenterX, -scaleCenterY)
          }

          sCtx.drawImage(cursorData.imageBitmap, drawX, drawY)
          sCtx.restore()
        }
      }
    }
    sCtx.restore()

    for (const region of activeBlurRegions) {
      const rect = resolveBlurRect(region, 0, 0, frameContentWidth, frameContentHeight)
      if (!rect) continue
      if (region.style === 'pixelated') {
        applyPixelationToRect(sCtx, rect, region.intensity)
      } else {
        applyBlurToRect(sCtx, rect, region.intensity)
      }
    }
  }

  // --- 5. Resolve Layouts and Swapping ---
  const baseMainRectConfig = createFrameConfig(
    {
      x: frameX,
      y: frameY,
      width: frameContentWidth,
      height: frameContentHeight,
    },
    frameStyles,
    0,
    outputWidth,
    outputHeight,
    state.aspectRatio === '9:16',
  )
  const mainRectConfig = activeMainScreenPropertiesRegion
    ? applyTemporalTransitionToRect(
        baseMainRectConfig,
        activeMainScreenPropertiesRegion.transition,
        mainScreenPropertiesProgress,
      )
    : baseMainRectConfig

  const activeZoomRegion = getActiveZoomRegion(zoomRegions, currentTime, laneContext)
  const webcamDims = (() => {
    if (webcamDimensions) return webcamDimensions
    if (!webcamVideoElement) return null
    const anyWebcam = webcamVideoElement as unknown as Record<string, number>
    if (typeof anyWebcam.videoWidth === 'number' && typeof anyWebcam.videoHeight === 'number') {
      return { width: anyWebcam.videoWidth, height: anyWebcam.videoHeight }
    }
    if (typeof anyWebcam.displayWidth === 'number' && typeof anyWebcam.displayHeight === 'number') {
      return { width: anyWebcam.displayWidth, height: anyWebcam.displayHeight }
    }
    if (typeof anyWebcam.codedWidth === 'number' && typeof anyWebcam.codedHeight === 'number') {
      return { width: anyWebcam.codedWidth, height: anyWebcam.codedHeight }
    }
    return null
  })()

  const webcamSourceIsRenderable = Boolean(webcamVideoElement && webcamDims && webcamDims.width > 0)
  const webcamNeedsLayout = webcamSourceIsRenderable && (resolvedWebcam.isVisible || !!activeWebcamPropertiesRegion)
  const temporalTargetWebcamLayout = activeWebcamPropertiesRegion?.webcam.layout || state.webcamLayout
  const temporalTargetWebcamStyles = activeWebcamPropertiesRegion
    ? {
        ...state.webcamStyles,
        ...activeWebcamPropertiesRegion.webcam.styles,
        crop: { ...state.webcamStyles.crop, ...activeWebcamPropertiesRegion.webcam.styles.crop },
      }
    : state.webcamStyles
  const hasTemporalLayoutChange =
    !!activeWebcamPropertiesRegion &&
    (state.webcamLayout.mode !== temporalTargetWebcamLayout.mode ||
      state.webcamLayout.side !== temporalTargetWebcamLayout.side ||
      state.webcamLayout.webcamWidthPercent !== temporalTargetWebcamLayout.webcamWidthPercent)
  const baseResolvedLayout = webcamNeedsLayout
    ? resolveLayoutConfig({
        state: effectiveState,
        frameConfig: mainRectConfig,
        activeZoomRegion,
        currentTime,
        outputWidth,
        outputHeight,
        availableWidth,
        availableHeight,
      })
    : {
        mode: 'overlay' as const,
        desktopConfig: mainRectConfig,
        cameraConfig: null,
        cameraFlip: false,
      }
  let resolvedLayout = baseResolvedLayout
  if (activeWebcamPropertiesRegion && hasTemporalLayoutChange && webcamNeedsLayout) {
    const temporalBaseLayout = resolveLayoutConfig({
      state: {
        ...effectiveState,
        webcamLayout: state.webcamLayout,
        webcamPosition: state.webcamPosition,
        webcamStyles: state.webcamStyles,
      },
      frameConfig: mainRectConfig,
      activeZoomRegion,
      currentTime,
      outputWidth,
      outputHeight,
      availableWidth,
      availableHeight,
    })
    const temporalTargetLayout = resolveLayoutConfig({
      state: {
        ...effectiveState,
        webcamLayout: temporalTargetWebcamLayout,
        webcamPosition: activeWebcamPropertiesRegion.webcam.position,
        webcamStyles: temporalTargetWebcamStyles,
      },
      frameConfig: mainRectConfig,
      activeZoomRegion,
      currentTime,
      outputWidth,
      outputHeight,
      availableWidth,
      availableHeight,
    })

    resolvedLayout = {
      mode: webcamPropertiesProgress < 0.5 ? temporalBaseLayout.mode : temporalTargetLayout.mode,
      desktopConfig: lerpConfig(
        temporalBaseLayout.desktopConfig,
        temporalTargetLayout.desktopConfig,
        webcamPropertiesProgress,
      ),
      cameraConfig:
        temporalBaseLayout.cameraConfig && temporalTargetLayout.cameraConfig
          ? lerpConfig(temporalBaseLayout.cameraConfig, temporalTargetLayout.cameraConfig, webcamPropertiesProgress)
          : temporalTargetLayout.cameraConfig || temporalBaseLayout.cameraConfig,
      cameraFlip: webcamPropertiesProgress < 0.5 ? temporalBaseLayout.cameraFlip : temporalTargetLayout.cameraFlip,
    }
  }
  if (activeMainScreenPropertiesRegion && resolvedLayout.mode === 'side-by-side') {
    resolvedLayout = {
      ...resolvedLayout,
      desktopConfig: applyTemporalTransitionToRect(
        resolvedLayout.desktopConfig,
        activeMainScreenPropertiesRegion.transition,
        mainScreenPropertiesProgress,
      ),
    }
  }
  if (activeWebcamPropertiesRegion && resolvedLayout.cameraConfig) {
    resolvedLayout = {
      ...resolvedLayout,
      cameraConfig: applyTemporalTransitionToRect(
        resolvedLayout.cameraConfig,
        activeWebcamPropertiesRegion.transition,
        webcamPropertiesProgress,
      ),
    }
  }
  if (
    activeWebcamPropertiesRegion &&
    resolvedLayout.mode === 'side-by-side' &&
    state.isWebcamVisible !== activeWebcamPropertiesRegion.webcam.isVisible
  ) {
    const collapseProgress = state.isWebcamVisible ? webcamPropertiesProgress : 1 - webcamPropertiesProgress
    resolvedLayout = {
      ...resolvedLayout,
      desktopConfig: {
        ...lerpConfig(resolvedLayout.desktopConfig, mainRectConfig, collapseProgress),
        zIndex: resolvedLayout.desktopConfig.zIndex,
      },
    }
  }

  const effectiveShowDesktopOverlay = false
  const webcamBackgroundRemoval = state.webcamStyles.backgroundRemovalMode === 'chroma-key'
    ? {
        mode: 'chroma-key' as const,
        color: state.webcamStyles.chromaKeyColor || '#00ff00',
        tolerance: state.webcamStyles.chromaKeyTolerance ?? 0.22,
        softness: state.webcamStyles.chromaKeySoftness ?? 0.08,
      }
    : state.webcamStyles.backgroundRemovalMode === 'person'
      ? { mode: 'person' as const }
    : null

  // --- 6. Draw Media Helper and Transitions ---
  const drawMediaToConfig = (
    config: MediaRectConfig,
    source: CanvasImageSource,
    sW: number,
    sH: number,
    isFlipped: boolean = false,
    globalAlpha: number = 1,
    crop: RenderableState['webcamStyles']['crop'] | null = null,
  ) => {
    if (config.width <= 0 || config.height <= 0 || sW <= 0 || sH <= 0 || globalAlpha <= 0) return
    ctx.save()
    ctx.globalAlpha = globalAlpha

    const mediaLayerWidth = Math.ceil(config.width)
    const mediaLayerHeight = Math.ceil(config.height)
    const sourceFrameKey = getSourceFrameKey(source)
    const shouldApplyWebcamKey = source === webcamVideoElement && webcamBackgroundRemoval !== null
    const canUseMediaLayerCache =
      !shouldApplyWebcamKey && sourceFrameKey !== null && globalAlpha === 1 && mediaLayerWidth > 0 && mediaLayerHeight > 0
    const mediaLayerCacheKey = canUseMediaLayerCache
      ? JSON.stringify({
          sourceFrameKey,
          width: mediaLayerWidth,
          height: mediaLayerHeight,
          radius: config.radius,
          sW,
          sH,
          isFlipped,
          crop,
        })
      : null
    const cacheWindow = window as WindowWithScreenCache
    const hasCachedMediaLayer = Boolean(
      mediaLayerCacheKey &&
      cacheWindow.__mediaLayerCacheKey === mediaLayerCacheKey &&
      cacheWindow.__mediaLayerCacheCanvas,
    )

    if (config.shadowBlur > 0 && !shouldApplyWebcamKey) {
      ctx.save()
      ctx.shadowColor = config.shadowColor
      ctx.shadowBlur = config.shadowBlur
      ctx.shadowOffsetX = config.shadowOffsetX
      ctx.shadowOffsetY = config.shadowOffsetY
      // Use fill for shadow rendering to apply exactly behind the clip area
      ctx.fillStyle = 'black'
      ctx.fill(getRoundedRectPath(config, config.radius))
      ctx.restore()
    }

    if (hasCachedMediaLayer && cacheWindow.__mediaLayerCacheCanvas) {
      ctx.drawImage(cacheWindow.__mediaLayerCacheCanvas, config.x, config.y, config.width, config.height)
    } else {
      const targetLayer = shouldApplyWebcamKey
        ? getOrCreateInstanceRenderCanvas('composition', `${monitorSourcePath}/webcam-key`, mediaLayerWidth, mediaLayerHeight)
        : mediaLayerCacheKey ? getOrCreateCanvas('media-layer', mediaLayerWidth, mediaLayerHeight) : null
      const targetCtx = targetLayer?.ctx
      if (targetCtx) {
        targetCtx.clearRect(0, 0, mediaLayerWidth, mediaLayerHeight)
        targetCtx.save()
        targetCtx.imageSmoothingEnabled = ctx.imageSmoothingEnabled
        targetCtx.imageSmoothingQuality = ctx.imageSmoothingQuality
        targetCtx.clip(
          getRoundedRectPath({ x: 0, y: 0, width: mediaLayerWidth, height: mediaLayerHeight }, config.radius),
        )
      } else {
        ctx.save()
        ctx.clip(getRoundedRectPath(config, config.radius))
      }

      const targetAR = config.width / config.height
      const sourceX = crop ? sW * crop.left : 0
      const sourceY = crop ? sH * crop.top : 0
      const sourceWidth = crop ? sW * (1 - crop.left - crop.right) : sW
      const sourceHeight = crop ? sH * (1 - crop.top - crop.bottom) : sH
      if (sourceWidth <= 0 || sourceHeight <= 0) {
        if (targetCtx) {
          targetCtx.restore()
        } else {
          ctx.restore()
        }
        ctx.restore()
        return
      }

      const sourceAR = sourceWidth / sourceHeight
      let sx = sourceX,
        sy = sourceY,
        drawW = sourceWidth,
        drawH = sourceHeight

      if (sourceAR > targetAR) {
        drawW = sourceHeight * targetAR
        sx = sourceX + (sourceWidth - drawW) / 2
      } else {
        drawH = sourceWidth / targetAR
        sy = sourceY + (sourceHeight - drawH) / 2
      }

      if (isFlipped) {
        if (targetCtx) {
          targetCtx.translate(mediaLayerWidth, 0)
          targetCtx.scale(-1, 1)
        } else {
          ctx.translate(config.x * 2 + config.width, 0)
          ctx.scale(-1, 1)
        }
      }

      if (targetCtx) {
        targetCtx.drawImage(source, sx, sy, drawW, drawH, 0, 0, mediaLayerWidth, mediaLayerHeight)
        if (shouldApplyWebcamKey && webcamBackgroundRemoval?.mode === 'person') {
          const mask = getPersonMask(source, sourceFrameKey ?? String(currentTime), sW, sH)
          if (mask) {
            targetCtx.globalCompositeOperation = 'destination-in'
            targetCtx.drawImage(
              mask,
              (sx / sW) * mask.width,
              (sy / sH) * mask.height,
              (drawW / sW) * mask.width,
              (drawH / sH) * mask.height,
              0,
              0,
              mediaLayerWidth,
              mediaLayerHeight,
            )
            targetCtx.globalCompositeOperation = 'source-over'
          }
        } else if (shouldApplyWebcamKey && webcamBackgroundRemoval?.mode === 'chroma-key') {
          const pixels = targetCtx.getImageData(0, 0, mediaLayerWidth, mediaLayerHeight)
          const key = webcamBackgroundRemoval.color.replace('#', '')
          const keyR = Number.parseInt(key.slice(0, 2), 16)
          const keyG = Number.parseInt(key.slice(2, 4), 16)
          const keyB = Number.parseInt(key.slice(4, 6), 16)
          const tolerance = Math.max(0, Math.min(1, webcamBackgroundRemoval.tolerance))
          const softness = Math.max(0.001, Math.min(1, webcamBackgroundRemoval.softness))
          for (let index = 0; index < pixels.data.length; index += 4) {
            const distance = Math.sqrt(
              (pixels.data[index] - keyR) ** 2 +
                (pixels.data[index + 1] - keyG) ** 2 +
                (pixels.data[index + 2] - keyB) ** 2,
            ) / 441.67
            if (distance < tolerance) pixels.data[index + 3] = 0
            else if (distance < tolerance + softness) {
              pixels.data[index + 3] = Math.round((distance - tolerance) / softness * pixels.data[index + 3])
            }
          }
          targetCtx.putImageData(pixels, 0, 0)
        }
        targetCtx.restore()
        if (mediaLayerCacheKey) cacheWindow.__mediaLayerCacheKey = mediaLayerCacheKey
        if (targetLayer) {
          if (shouldApplyWebcamKey && config.shadowBlur > 0) {
            ctx.shadowColor = config.shadowColor
            ctx.shadowBlur = config.shadowBlur
            ctx.shadowOffsetX = config.shadowOffsetX
            ctx.shadowOffsetY = config.shadowOffsetY
          }
          ctx.drawImage(targetLayer.canvas, config.x, config.y, config.width, config.height)
        }
      } else {
        ctx.drawImage(source, sx, sy, drawW, drawH, config.x, config.y, config.width, config.height)
        ctx.restore()
      }
    }

    if (config.borderWidth > 0 && !shouldApplyWebcamKey) {
      ctx.save()
      ctx.strokeStyle = config.borderColor
      ctx.lineWidth = config.borderWidth * 2
      ctx.stroke(getRoundedRectPath(config, config.radius))
      ctx.restore()
    }
    ctx.restore()
  }

  // --- 7. Resolve Final Compositions ---
  const draws: { zIndex: number; draw: () => void; participant?: SwapParticipant }[] = []

  // Base states
  const desktopSource = showMainScreen ? screenCache?.canvas : undefined
  const desktopDims = { width: frameContentWidth, height: frameContentHeight }
  const desktopFlipped = false

  const cameraSource = webcamVideoElement
  const cameraDims = webcamDims
  const cameraCrop = webcamSourceIsRenderable ? resolvedWebcam.styles.crop : null
  const normalDesktopConfig = resolvedLayout.desktopConfig
  const normalCameraConfig = resolvedLayout.cameraConfig
  const canSwapCamera = false
  const transitionType = activeSwapRegion?.transition || 'none'
  const isAnimatedTransition = canSwapCamera && swapProgress > 0 && swapProgress < 1 && transitionType !== 'none'
  const progressAnim =
    transitionType === 'slide'
      ? EASING_MAP.Balanced(swapProgress)
      : transitionType === 'scale'
        ? EASING_MAP.Balanced(swapProgress)
        : swapProgress

  if (!isSwapped || !canSwapCamera) {
    if (desktopSource) {
      draws.push({
        zIndex: normalDesktopConfig.zIndex,
        participant: { kind: 'main-screen' },
        draw: () =>
          drawMediaToConfig(normalDesktopConfig, desktopSource, desktopDims.width, desktopDims.height, desktopFlipped),
      })
    }
    if (normalCameraConfig && cameraSource && cameraDims) {
      draws.push({
        zIndex: normalCameraConfig.zIndex,
        participant: { kind: 'webcam' },
        draw: () =>
          drawMediaToConfig(
            normalCameraConfig,
            cameraSource,
            cameraDims.width,
            cameraDims.height,
            resolvedLayout.cameraFlip,
            resolvedWebcam.alpha,
            cameraCrop,
          ),
      })
    }
  } else if (!isAnimatedTransition) {
    if (desktopSource && effectiveShowDesktopOverlay && normalCameraConfig) {
      draws.push({
        zIndex: normalCameraConfig.zIndex,
        draw: () =>
          drawMediaToConfig(normalCameraConfig, desktopSource, desktopDims.width, desktopDims.height, desktopFlipped),
      })
    }
    if (cameraSource && cameraDims) {
      draws.push({
        zIndex: mainRectConfig.zIndex,
        draw: () =>
          drawMediaToConfig(
            mainRectConfig,
            cameraSource,
            cameraDims.width,
            cameraDims.height,
            resolvedLayout.cameraFlip,
            resolvedWebcam.alpha,
            cameraCrop,
          ),
      })
    }
  } else if (normalCameraConfig && cameraSource && cameraDims) {
    if (resolvedLayout.mode !== 'overlay') {
      if (transitionType === 'fade') {
        const tSwapped = progressAnim
        const tNormal = 1 - progressAnim

        if (desktopSource) {
          draws.push({
            zIndex: normalDesktopConfig.zIndex - 0.1,
            draw: () =>
              drawMediaToConfig(
                normalDesktopConfig,
                desktopSource,
                desktopDims.width,
                desktopDims.height,
                desktopFlipped,
                tNormal,
              ),
          })
        }
        draws.push({
          zIndex: normalCameraConfig.zIndex - 0.1,
          draw: () =>
            drawMediaToConfig(
              normalCameraConfig,
              cameraSource,
              cameraDims.width,
              cameraDims.height,
              resolvedLayout.cameraFlip,
              tNormal * resolvedWebcam.alpha,
              cameraCrop,
            ),
        })
        draws.push({
          zIndex: mainRectConfig.zIndex + 0.1,
          draw: () =>
            drawMediaToConfig(
              mainRectConfig,
              cameraSource,
              cameraDims.width,
              cameraDims.height,
              resolvedLayout.cameraFlip,
              tSwapped * resolvedWebcam.alpha,
              cameraCrop,
            ),
        })
      } else {
        const currentCameraConfig = lerpConfig(normalCameraConfig, mainRectConfig, progressAnim)
        if (desktopSource) {
          draws.push({
            zIndex: normalDesktopConfig.zIndex,
            draw: () =>
              drawMediaToConfig(
                normalDesktopConfig,
                desktopSource,
                desktopDims.width,
                desktopDims.height,
                desktopFlipped,
                1 - progressAnim,
              ),
          })
        }
        draws.push({
          zIndex: currentCameraConfig.zIndex,
          draw: () =>
            drawMediaToConfig(
              currentCameraConfig,
              cameraSource,
              cameraDims.width,
              cameraDims.height,
              resolvedLayout.cameraFlip,
              resolvedWebcam.alpha,
              cameraCrop,
            ),
        })
      }
    } else if (transitionType === 'fade') {
      const tSwapped = progressAnim
      const tNormal = 1 - progressAnim

      if (desktopSource) {
        draws.push({
          zIndex: normalDesktopConfig.zIndex - 0.1,
          draw: () =>
            drawMediaToConfig(
              normalDesktopConfig,
              desktopSource,
              desktopDims.width,
              desktopDims.height,
              desktopFlipped,
              tNormal,
            ),
        })
      }
      draws.push({
        zIndex: normalCameraConfig.zIndex - 0.1,
        draw: () =>
          drawMediaToConfig(
            normalCameraConfig,
            cameraSource,
            cameraDims.width,
            cameraDims.height,
            resolvedLayout.cameraFlip,
            tNormal * resolvedWebcam.alpha,
            cameraCrop,
          ),
      })

      if (desktopSource && effectiveShowDesktopOverlay) {
        draws.push({
          zIndex: normalCameraConfig.zIndex + 0.1,
          draw: () =>
            drawMediaToConfig(
              normalCameraConfig,
              desktopSource,
              desktopDims.width,
              desktopDims.height,
              desktopFlipped,
              tSwapped,
            ),
        })
      }
      draws.push({
        zIndex: mainRectConfig.zIndex + 0.1,
        draw: () =>
          drawMediaToConfig(
            mainRectConfig,
            cameraSource,
            cameraDims.width,
            cameraDims.height,
            resolvedLayout.cameraFlip,
            tSwapped * resolvedWebcam.alpha,
            cameraCrop,
          ),
      })
    } else {
      let currentDesktopConfig = normalDesktopConfig
      let currentCameraConfig = normalCameraConfig

      if (swapProgress > 0) {
        currentDesktopConfig = lerpConfig(normalDesktopConfig, normalCameraConfig, progressAnim)
        currentCameraConfig = lerpConfig(normalCameraConfig, mainRectConfig, progressAnim)
      }

      if (desktopSource && (effectiveShowDesktopOverlay || progressAnim < 1)) {
        const alpha = !effectiveShowDesktopOverlay ? 1 - progressAnim : 1
        draws.push({
          zIndex: currentDesktopConfig.zIndex,
          draw: () =>
            drawMediaToConfig(
              currentDesktopConfig,
              desktopSource,
              desktopDims.width,
              desktopDims.height,
              desktopFlipped,
              alpha,
            ),
        })
      }
      draws.push({
        zIndex: currentCameraConfig.zIndex,
        draw: () =>
          drawMediaToConfig(
            currentCameraConfig,
            cameraSource,
            cameraDims.width,
            cameraDims.height,
            resolvedLayout.cameraFlip,
            resolvedWebcam.alpha,
            cameraCrop,
          ),
      })
    }
  }

  const activeFloatingMonitorRegions = sortRegionsByLanePrecedence(
    floatingMonitorRegions.filter((region) => isRegionActiveAtTime(region, currentTime)),
    laneContext,
  )
  const monitorSlots = new Map<
    string,
    {
      source: CanvasImageSource
      width: number
      height: number
      config: MediaRectConfig
      isFlipped: boolean
      crop: RenderableState['webcamStyles']['crop'] | null
      alpha: number
    }
  >()
  activeFloatingMonitorRegions.forEach((region) => {
    const monitor = state.floatingMonitors[region.monitorId]
    const sourceKey = `${monitorSourcePath}/${region.id}`
    const renderSource =
      floatingMonitorSources[sourceKey] || floatingMonitorSources[region.id] || floatingMonitorSources[region.monitorId]
    if (!monitor || !renderSource || renderSource.width <= 0 || renderSource.height <= 0) return

    let source: CanvasImageSource = renderSource.source
    let sourceWidth = renderSource.width
    let sourceHeight = renderSource.height
    if (monitor.timeline && typeof document !== 'undefined' && !monitorAncestry.has(monitor.id)) {
      const nestedOutputWidth = Math.max(1, Math.round(sourceWidth * previewRenderScale))
      const nestedOutputHeight = Math.max(1, Math.round(sourceHeight * previewRenderScale))
      const nestedComposition = getOrCreateInstanceRenderCanvas(
        'composition',
        sourceKey,
        nestedOutputWidth,
        nestedOutputHeight,
      )
      if (nestedComposition) {
        const nestedState: RenderableState = {
          ...state,
          ...monitor.timeline,
          videoDimensions:
            monitor.timeline.videoDimensions.width > 0 && monitor.timeline.videoDimensions.height > 0
              ? monitor.timeline.videoDimensions
              : { width: sourceWidth, height: sourceHeight },
          cursorStyles: monitor.timeline.cursorStyles || state.cursorStyles,
          isWebcamVisible: false,
          metadata: [],
          cursorImages: {},
          cursorBitmapsToRender: new Map(),
        }
        const assetTime = Math.max(0, region.sourceStart + currentTime - region.startTime)
        drawScene(
          nestedComposition.ctx,
          nestedState,
          source,
          null,
          assetTime,
          nestedOutputWidth,
          nestedOutputHeight,
          null,
          undefined,
          exportQuality,
          floatingMonitorSources,
          new Set([...monitorAncestry, monitor.id]),
          sourceKey,
          previewRenderScale,
        )
        source = nestedComposition.canvas
        sourceWidth = nestedComposition.canvas.width
        sourceHeight = nestedComposition.canvas.height
      }
    }

    const normalizedWidth = Number.isFinite(region.width) ? region.width : monitor.width
    const normalizedHeight = Number.isFinite(region.height) ? region.height : monitor.height
    const width = Math.max(1, Math.min(outputWidth, outputWidth * normalizedWidth))
    const height = Math.max(1, Math.min(outputHeight, outputHeight * normalizedHeight))
    const normalizedX = Number.isFinite(region.x) ? region.x : monitor.x
    const normalizedY = Number.isFinite(region.y) ? region.y : monitor.y
    const x = Math.max(0, Math.min(outputWidth - width, outputWidth * normalizedX))
    const y = Math.max(0, Math.min(outputHeight - height, outputHeight * normalizedY))
    const borderRadius = Number.isFinite(region.borderRadius)
      ? region.borderRadius
      : DEFAULTS.FLOATING_MONITOR.STYLE.RADIUS.defaultValue
    const config: MediaRectConfig = {
      x,
      y,
      width,
      height,
      radius: getWebcamRadius('rectangle', width, height, borderRadius),
      shadowBlur: Number.isFinite(region.shadowBlur)
        ? region.shadowBlur
        : DEFAULTS.FLOATING_MONITOR.EFFECTS.BLUR.defaultValue,
      shadowOffsetX: Number.isFinite(region.shadowOffsetX)
        ? region.shadowOffsetX
        : DEFAULTS.FLOATING_MONITOR.EFFECTS.OFFSET_X.defaultValue,
      shadowOffsetY: Number.isFinite(region.shadowOffsetY)
        ? region.shadowOffsetY
        : DEFAULTS.FLOATING_MONITOR.EFFECTS.OFFSET_Y.defaultValue,
      shadowColor: region.shadowColor || DEFAULTS.FLOATING_MONITOR.EFFECTS.DEFAULT_COLOR_RGBA,
      borderWidth: (
        typeof region.border === 'boolean' ? region.border : DEFAULTS.FLOATING_MONITOR.STYLE.BORDER.ENABLED.defaultValue
      )
        ? Number.isFinite(region.borderWidth)
          ? region.borderWidth
          : DEFAULTS.FLOATING_MONITOR.STYLE.BORDER.WIDTH.defaultValue
        : 0,
      borderColor: region.borderColor || DEFAULTS.FLOATING_MONITOR.STYLE.BORDER.DEFAULT_COLOR_RGBA,
      zIndex: 10_000 + region.zIndex,
    }
    monitorSlots.set(region.id, {
      source,
      width: sourceWidth,
      height: sourceHeight,
      config,
      isFlipped: region.isFlipped,
      crop: region.crop,
      alpha: 1,
    })
    draws.push({
      zIndex: config.zIndex,
      participant: { kind: 'floating-monitor-region', regionId: region.id },
      draw: () => drawMediaToConfig(config, source, sourceWidth, sourceHeight, region.isFlipped, 1, region.crop),
    })
  })

  if (activeSwapRegion) {
    const screenSlot = desktopSource
      ? {
          source: desktopSource,
          width: desktopDims.width,
          height: desktopDims.height,
          config: normalDesktopConfig,
          isFlipped: false,
          crop: null,
          alpha: 1,
        }
      : null
    const webcamSlot =
      cameraSource && cameraDims && normalCameraConfig && resolvedWebcam.alpha > 0
        ? {
            source: cameraSource,
            width: cameraDims.width,
            height: cameraDims.height,
            config: normalCameraConfig,
            isFlipped: resolvedLayout.cameraFlip,
            crop: cameraCrop,
            alpha: resolvedWebcam.alpha,
          }
        : null
    const getSwapSlot = (participant: CameraSwapRegion['origin']) => {
      if (participant.kind === 'main-screen') return screenSlot
      if (participant.kind === 'webcam') return webcamSlot
      return monitorSlots.get(participant.regionId) || null
    }
    const isSameParticipant = sameSwapParticipant(activeSwapRegion.origin, activeSwapRegion.target)
    const originSlot = getSwapSlot(activeSwapRegion.origin)
    const targetSlot = getSwapSlot(activeSwapRegion.target)

    if (!isSameParticipant && originSlot && targetSlot) {
      const removeParticipantDraws = (participant: SwapParticipant) => {
        for (let drawIndex = draws.length - 1; drawIndex >= 0; drawIndex -= 1) {
          const drawParticipant = draws[drawIndex].participant
          if (drawParticipant && sameSwapParticipant(drawParticipant, participant)) {
            draws.splice(drawIndex, 1)
          }
        }
      }
      const drawIntoDestination = (
        sourceSlot: NonNullable<typeof originSlot>,
        destinationSlot: NonNullable<typeof targetSlot>,
        config: MediaRectConfig,
        alpha = 1,
        destinationStyle = destinationSlot,
      ) =>
        drawMediaToConfig(
          config,
          sourceSlot.source,
          sourceSlot.width,
          sourceSlot.height,
          destinationStyle.isFlipped,
          alpha * sourceSlot.alpha,
          destinationStyle.crop,
        )

      const swapRenderPlan = resolveSwapRenderPlan(activeSwapRegion)
      if (swapRenderPlan.kind === 'target-only') {
        const targetFrameZIndex = Math.max(originSlot.config.zIndex, targetSlot.config.zIndex) + 0.1
        const drawTargetInConfig = (config: MediaRectConfig, alpha = 1) =>
          drawMediaToConfig(
            config,
            targetSlot.source,
            targetSlot.width,
            targetSlot.height,
            targetSlot.isFlipped,
            alpha * targetSlot.alpha,
            targetSlot.crop,
          )
        const drawOriginInConfig = (alpha: number) =>
          drawMediaToConfig(
            originSlot.config,
            originSlot.source,
            originSlot.width,
            originSlot.height,
            originSlot.isFlipped,
            alpha * originSlot.alpha,
            originSlot.crop,
          )

        const motionProgress = EASING_MAP.Balanced(swapProgress)
        const slideStartConfig = {
          ...getSwapSlideStartConfig(targetSlot.config, originSlot.config, mainRectConfig),
          shadowBlur: 0,
          shadowOffsetX: 0,
          shadowOffsetY: 0,
          borderWidth: 0,
        }
        const targetTransition = {
          none: { normalAlpha: 0, config: mainRectConfig, alpha: 1 },
          fade: { normalAlpha: 1 - swapProgress, config: mainRectConfig, alpha: swapProgress },
          slide: {
            normalAlpha: 1 - swapProgress,
            config: lerpConfig(slideStartConfig, mainRectConfig, motionProgress),
            alpha: 1,
          },
          scale: { normalAlpha: 0, config: lerpConfig(targetSlot.config, mainRectConfig, motionProgress), alpha: 1 },
        }[activeSwapRegion.transition]

        removeParticipantDraws(activeSwapRegion.origin)
        removeParticipantDraws(activeSwapRegion.target)
        draws.push({
          zIndex: originSlot.config.zIndex,
          draw: () => drawOriginInConfig(1 - swapProgress),
        })
        draws.push({
          zIndex: targetSlot.config.zIndex,
          draw: () => drawTargetInConfig(targetSlot.config, targetTransition.normalAlpha),
        })
        draws.push({
          zIndex: targetFrameZIndex,
          draw: () => drawTargetInConfig(targetTransition.config, targetTransition.alpha),
        })
      } else if (activeSwapRegion.transition === 'none' || swapProgress >= 0.999) {
        removeParticipantDraws(activeSwapRegion.origin)
        removeParticipantDraws(activeSwapRegion.target)
        draws.push({
          zIndex: targetSlot.config.zIndex,
          draw: () => drawIntoDestination(originSlot, targetSlot, targetSlot.config),
        })
        draws.push({
          zIndex: originSlot.config.zIndex,
          draw: () => drawIntoDestination(targetSlot, originSlot, originSlot.config),
        })
      } else if (activeSwapRegion.transition === 'fade') {
        draws.push({
          zIndex: targetSlot.config.zIndex + 0.1,
          draw: () => drawIntoDestination(originSlot, targetSlot, targetSlot.config, swapProgress),
        })
        draws.push({
          zIndex: originSlot.config.zIndex + 0.1,
          draw: () => drawIntoDestination(targetSlot, originSlot, originSlot.config, swapProgress),
        })
      } else {
        const progress = EASING_MAP.Balanced(swapProgress)
        draws.push({
          zIndex: targetSlot.config.zIndex + 0.1,
          draw: () =>
            drawIntoDestination(
              originSlot,
              targetSlot,
              lerpConfig(originSlot.config, targetSlot.config, progress),
              1,
              progress < 0.5 ? originSlot : targetSlot,
            ),
        })
        draws.push({
          zIndex: originSlot.config.zIndex + 0.1,
          draw: () =>
            drawIntoDestination(
              targetSlot,
              originSlot,
              lerpConfig(targetSlot.config, originSlot.config, progress),
              1,
              progress < 0.5 ? targetSlot : originSlot,
            ),
        })
      }
    }
  }

  // Draw layers sorted by zIndex
  draws.sort((a, b) => a.zIndex - b.zIndex).forEach((d) => d.draw())
  if (monitorSourcePath !== 'main') {
    drawTimelineText(ctx, state.textRegions, state.timelineLanes, currentTime, outputWidth, outputHeight)
  }
}
