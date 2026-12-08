import { DEFAULTS } from '../../lib/constants'
import type { WebcamState, WebcamActions, WebcamLayout, WebcamPosition, WebcamStyles, Slice } from '../../types'
import { getDefaultWebcamCrop, normalizeWebcamCrop } from '../../lib/webcam'

const DEFAULT_WEBCAM_LAYOUT: WebcamLayout = {
  mode: DEFAULTS.CAMERA.LAYOUT.MODE.defaultValue,
  side: DEFAULTS.CAMERA.LAYOUT.SIDE.defaultValue,
  webcamWidthPercent: DEFAULTS.CAMERA.LAYOUT.WIDTH_PERCENT.defaultValue,
}

export const initialWebcamState: WebcamState = {
  webcamVideoPath: null,
  webcamVideoUrl: null,
  isWebcamVisible: false,
  webcamLayout: DEFAULT_WEBCAM_LAYOUT,
  webcamPosition: { pos: 'bottom-right' },
  webcamStyles: {
    shape: 'square',
    borderRadius: DEFAULTS.CAMERA.STYLE.RADIUS.defaultValue,
    size: 30,
    sizeOnZoom: DEFAULTS.CAMERA.PLACEMENT.SIZE_ON_ZOOM.defaultValue,
    shadowBlur: 20,
    shadowOffsetX: 0,
    shadowOffsetY: 10,
    shadowColor: 'rgba(0, 0, 0, 0.4)',
    isFlipped: false,
    scaleOnZoom: DEFAULTS.CAMERA.STYLE.SCALE_ON_ZOOM.defaultValue,
    smartPosition: DEFAULTS.CAMERA.SMART_POSITION.ENABLED.defaultValue,
    border: DEFAULTS.CAMERA.STYLE.BORDER.ENABLED.defaultValue,
    borderWidth: DEFAULTS.CAMERA.STYLE.BORDER.WIDTH.defaultValue,
    borderColor: DEFAULTS.CAMERA.STYLE.BORDER.DEFAULT_COLOR_RGBA,
    crop: getDefaultWebcamCrop(),
    backgroundRemovalMode: 'off',
    chromaKeyColor: '#00ff00',
    chromaKeyTolerance: 0.22,
    chromaKeySoftness: 0.08,
  },
}

export const createWebcamSlice: Slice<WebcamState, WebcamActions> = (set, get) => ({
  ...initialWebcamState,
  updateWebcamLayout: (layout) => {
    if (get().assetTimelineEditing) return
    set((state) => {
      state.webcamLayout = {
        ...state.webcamLayout,
        ...layout,
      }
      if (state.webcamLayout.mode === 'vertical') {
        if (!['top-center', 'center-center', 'bottom-center'].includes(state.webcamPosition.pos)) {
          state.webcamPosition = { pos: 'bottom-center' }
        }
      } else if (state.webcamPosition.pos === 'center-center') {
        state.webcamPosition = {
          pos: DEFAULTS.CAMERA.PLACEMENT.POSITION.defaultValue as WebcamPosition['pos'],
        }
      }
    })
    get()._ensureActivePresetIsWritable()
    get().updateActivePreset()
  },
  setWebcamPosition: (position: WebcamPosition) => {
    if (get().assetTimelineEditing) return
    set((state) => {
      state.webcamPosition = position
    })
    get()._ensureActivePresetIsWritable()
    get().updateActivePreset()
  },
  setWebcamVisibility: (isVisible: boolean) => {
    if (get().assetTimelineEditing) return
    set((state) => {
      state.isWebcamVisible = isVisible
    })
    get()._ensureActivePresetIsWritable()
    get().updateActivePreset()
  },
  updateWebcamStyle: (style: Partial<WebcamStyles>) => {
    if (get().assetTimelineEditing) return
    set((state) => {
      const nextStyle = { ...style }
      if (style.crop) {
        nextStyle.crop = normalizeWebcamCrop(style.crop, state.webcamStyles.crop)
      }
      Object.assign(state.webcamStyles, nextStyle)
    })
    get()._ensureActivePresetIsWritable()
    get().updateActivePreset()
  },
})
