import type { ImageSegmenter } from '@mediapipe/tasks-vision'

type SegmentationState = {
  segmenter: ImageSegmenter | null
  initializing: Promise<void> | null
  lastFrameKey: string
  mask: HTMLCanvasElement | null
  input: HTMLCanvasElement | null
  error: Error | null
}

const PERSON_CATEGORY = 1
const EDGE_ALPHA_START = 0.35
const EDGE_ALPHA_END = 0.75

const state: SegmentationState = {
  segmenter: null,
  initializing: null,
  lastFrameKey: '',
  mask: null,
  input: null,
  error: null,
}

const initialize = () => {
  if (state.segmenter) return Promise.resolve()
  if (state.initializing) return state.initializing

  state.initializing = (async () => {
    const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision')
    const wasm = await FilesetResolver.forVisionTasks(new URL('mediapipe/wasm/', document.baseURI).toString())
    state.segmenter = await ImageSegmenter.createFromOptions(wasm, {
      baseOptions: {
        modelAssetPath: new URL('models/selfie_segmenter_landscape.tflite', document.baseURI).toString(),
        delegate: 'CPU',
      },
      runningMode: 'IMAGE',
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    })
    state.error = null
  })().catch((error: unknown) => {
    state.error = error instanceof Error ? error : new Error(String(error))
    throw state.error
  }).finally(() => {
    state.initializing = null
  })
  return state.initializing
}

const buildMask = (width: number, height: number, values: Float32Array) => {
  const canvas = state.mask ?? document.createElement('canvas')
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null

  const image = context.createImageData(width, height)
  for (let sourceIndex = 0, targetIndex = 0; sourceIndex < values.length; sourceIndex += 1, targetIndex += 4) {
    const confidence = (values[sourceIndex] - EDGE_ALPHA_START) / (EDGE_ALPHA_END - EDGE_ALPHA_START)
    const alpha = Math.round(Math.max(0, Math.min(1, confidence)) * 255)
    image.data[targetIndex] = 255
    image.data[targetIndex + 1] = 255
    image.data[targetIndex + 2] = 255
    image.data[targetIndex + 3] = alpha
  }
  context.putImageData(image, 0, 0)
  return canvas
}

export const getPersonMask = (source: CanvasImageSource, frameKey: string, width: number, height: number) => {
  if (!state.segmenter) return null
  if (frameKey === state.lastFrameKey) return state.mask

  try {
    const input = state.input ??= document.createElement('canvas')
    const scale = Math.min(1, 256 / Math.max(width, height))
    const inputWidth = Math.max(1, Math.round(width * scale))
    const inputHeight = Math.max(1, Math.round(height * scale))
    if (input.width !== inputWidth) input.width = inputWidth
    if (input.height !== inputHeight) input.height = inputHeight
    const context = input.getContext('2d')
    if (!context) throw new Error('Could not prepare the webcam frame for segmentation.')
    context.drawImage(source, 0, 0, inputWidth, inputHeight)
    const result = state.segmenter.segment(input)
    try {
      const masks = result.confidenceMasks
      const personMask = masks?.[PERSON_CATEGORY] ?? masks?.[0]
      state.mask = personMask ? buildMask(personMask.width, personMask.height, personMask.getAsFloat32Array()) : null
    } finally {
      result.close()
    }
    if (!state.mask) throw new Error('Person segmentation returned no background mask.')
    state.lastFrameKey = frameKey
    state.error = null
    return state.mask
  } catch (error: unknown) {
    state.error = error instanceof Error ? error : new Error(String(error))
    return null
  }
}

export const preparePersonSegmentation = () => initialize()
export const getPersonSegmentationError = () => state.error
