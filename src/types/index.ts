import type { TakeTransitionStyle, TakeTransitionType } from '../lib/take-transitions'
import type { TypingZoomFollowStyle, TypingZoomMergeGap } from '../lib/typing-zoom'
export type { TakeTransitionType } from '../lib/take-transitions'

// --- Types ---
export type {
  ScreenEncoderPreference,
  ScreenEncoderProbeResult,
  ScreenEncoderSelectionMode,
  ScreenEncoderStatus,
  ScreenEncoderVendor,
} from './screen-encoder'

export type BackgroundType = 'color' | 'gradient' | 'image' | 'wallpaper'
export type AspectRatio = '16:9' | '9:16' | '4:3' | '3:4' | '1:1'
export type SidePanelTab = 'general' | 'camera' | 'cursor' | 'audio' | 'media' | 'animation' | 'settings'
export type AppearanceMode = 'light' | 'dark' | 'auto'

export interface Background {
  type: BackgroundType
  color?: string
  gradientStart?: string
  gradientEnd?: string
  gradientDirection?: string
  imagePath?: string
  imageUrl?: string
  thumbnailUrl?: string
}

export interface FrameStyles {
  padding: number
  background: Background
  borderRadius: number
  shadowBlur: number
  shadowOffsetX: number
  shadowOffsetY: number
  shadowColor: string
  borderWidth: number
  borderColor: string
  /** Portrait-only scale for the main screen. Missing in legacy projects defaults to 1. */
  portraitScreenZoom?: number
  /** Portrait-only normalized screen offset from center, in the range -0.5 to 0.5. */
  portraitScreenPanX?: number
  /** Portrait-only normalized screen offset from center, in the range -0.5 to 0.5. */
  portraitScreenPanY?: number
}

export interface CursorStyles {
  showCursor: boolean
  shadowBlur: number
  shadowOffsetX: number
  shadowOffsetY: number
  shadowColor: string
  // Click Effects
  clickRippleEffect: boolean
  clickRippleColor: string
  clickRippleSize: number
  clickRippleDuration: number
  clickScaleEffect: boolean
  clickScaleAmount: number
  clickScaleDuration: number
  clickScaleEasing: string
}

export type BlurRegionStyle = 'blur' | 'pixelated'
export type CameraSwapTransition = 'none' | 'fade' | 'slide' | 'scale'
export type SwapParticipant =
  | { kind: 'main-screen' }
  | { kind: 'webcam' }
  | { kind: 'floating-monitor-region'; regionId: string }

export interface BlurPresetDefaults {
  duration: number
  style: BlurRegionStyle
  intensity: number
  x: number
  y: number
  width: number
  height: number
}

export interface SwapPresetDefaults {
  duration: number
  origin: SwapParticipant
  target: SwapParticipant
  hideOrigin: boolean
  transition: CameraSwapTransition
  transitionDuration: number
}

export interface Preset {
  id: string
  name: string
  styles: FrameStyles
  aspectRatio: AspectRatio
  isDefault?: boolean
  webcamStyles?: WebcamStyles
  webcamPosition?: WebcamPosition
  webcamLayout?: WebcamLayout
  isWebcamVisible?: boolean
  blurDefaults?: BlurPresetDefaults
  swapDefaults?: SwapPresetDefaults
}

export interface TimelineLane {
  id: string
  name: string
  order: number
  visible: boolean
  locked: boolean
  isContentRootLane?: boolean
  isCutLane?: boolean
  isChangeSoundLane?: boolean
}

export type ZoomOrigin = 'manual' | 'mouse' | 'keyboard'

export interface ZoomRegion {
  id: string
  type: 'zoom'
  laneId: string
  startTime: number
  duration: number
  zoomLevel: number
  easing: string // Changed from 'linear' | 'ease-in-out'
  transitionDuration: number // New property for speed
  targetX: number
  targetY: number
  mode: 'auto' | 'fixed'
  readonly origin?: ZoomOrigin
  zIndex: number
  /** Caret positions in recording coordinates and seconds from the original zoom region. */
  textCaretPath?: TextCaretPosition[]
  generatedTakeId?: string
  generatedEffectStartTime?: number
  generatedEffectDuration?: number
  generatedEffectTransitionDuration?: number
}

export type ZoomAnimationSettings = Pick<ZoomRegion, 'transitionDuration' | 'easing' | 'zoomLevel'>

export interface CutRegion {
  id: string
  type: 'cut'
  laneId: string
  startTime: number
  duration: number
  trimType?: 'start' | 'end'
  zIndex: number
}

export interface SpeedRegion {
  id: string
  type: 'speed'
  laneId: string
  startTime: number
  duration: number
  speed: number // e.g., 1.5 for 1.5x speed
  zIndex: number
}

export interface MediaAudioRegion {
  id: string
  type: 'media-audio'
  laneId: string
  startTime: number
  duration: number
  sourceStart: number
  isMuted: boolean
  volume: number
  fadeInDuration: number
  fadeOutDuration: number
  zIndex: number
}

export type ChangeSoundSourceKey = 'recording-mic' | 'system-audio'

export interface ChangeSoundRegion {
  id: string
  type: 'change-sound'
  laneId: string
  startTime: number
  duration: number
  sourceKey: ChangeSoundSourceKey
  isMuted: boolean
  volume: number
  fadeInDuration: number
  fadeOutDuration: number
  zIndex: number
}

export interface BlurRegion {
  id: string
  type: 'blur'
  laneId: string
  startTime: number
  duration: number
  style: BlurRegionStyle
  intensity: number
  x: number
  y: number
  width: number
  height: number
  zIndex: number
}

export interface CameraSwapRegion {
  id: string
  type: 'swap'
  laneId: string
  startTime: number
  duration: number
  origin: SwapParticipant
  target: SwapParticipant
  hideOrigin: boolean
  transition: CameraSwapTransition
  zIndex: number
  transitionDuration?: number
}

export type TemporalPropertiesTarget = 'webcam' | 'main-screen'

export type TemporalWebcamStyles = Pick<
  WebcamStyles,
  | 'shape'
  | 'borderRadius'
  | 'size'
  | 'sizeOnZoom'
  | 'shadowBlur'
  | 'shadowOffsetX'
  | 'shadowOffsetY'
  | 'shadowColor'
  | 'isFlipped'
  | 'scaleOnZoom'
  | 'smartPosition'
  | 'border'
  | 'borderWidth'
  | 'borderColor'
  | 'crop'
>

export interface TemporalWebcamProperties {
  isVisible: boolean
  layout: WebcamLayout
  position: WebcamPosition
  styles: TemporalWebcamStyles
}

export type TemporalMainScreenProperties = Pick<
  FrameStyles,
  | 'padding'
  | 'borderRadius'
  | 'shadowBlur'
  | 'shadowOffsetX'
  | 'shadowOffsetY'
  | 'shadowColor'
  | 'borderWidth'
  | 'borderColor'
> & {
  portraitScreenZoom?: number
  portraitScreenPanX?: number
  portraitScreenPanY?: number
  /** Optional only to preserve temporal regions saved before background support. */
  background?: Background
}

export interface TemporalPropertiesRegion {
  id: string
  type: 'temporal-properties'
  laneId: string
  startTime: number
  duration: number
  target: TemporalPropertiesTarget
  webcam: TemporalWebcamProperties
  mainScreen: TemporalMainScreenProperties
  transition: CameraSwapTransition
  transitionDuration?: number
  zIndex: number
}

export interface FloatingMonitorRegion {
  id: string
  type: 'floating-monitor'
  laneId: string
  monitorId: string
  startTime: number
  duration: number
  sourceStart: number
  x: number
  y: number
  width: number
  height: number
  crop: WebcamCrop
  borderRadius: number
  isFlipped: boolean
  border: boolean
  borderWidth: number
  borderColor: string
  shadowBlur: number
  shadowOffsetX: number
  shadowOffsetY: number
  shadowColor: string
  zIndex: number
}

export interface TextRegionAppearance {
  /** Built-in family key or an installed font family name. */
  fontFamily?: string
  fontWeight?: 'regular' | 'semibold' | 'bold'
  italic?: boolean
  alignment?: 'left' | 'center' | 'right'
  opacity?: number
  outlineColor?: string
  outlineWidth?: number
  outlineOpacity?: number
  backgroundOpacity?: number
  cornerRadius?: number
  showLeader?: boolean
  enterAnimation?: 'none' | 'fade' | 'slide' | 'pop' | 'typewriter' | 'bounce' | 'spin'
  exitAnimation?: 'none' | 'fade' | 'slide' | 'pop' | 'spin' | 'shrink'
  loopAnimation?: 'none' | 'pulse' | 'float' | 'shake' | 'swing'
  enterDuration?: number
  exitDuration?: number
  loopDuration?: number
}

export interface TextRegion extends TextRegionAppearance {
  id: string
  type: 'text'
  laneId: string
  startTime: number
  duration: number
  text: string
  style: 'text' | 'callout'
  x: number
  y: number
  fontSize: number
  color: string
  backgroundColor: string
  zIndex: number
}

export type FreezeFrameLayer = 'screen' | 'webcam' | 'zoom' | 'blur' | 'cursor' | 'text' | 'monitors' | 'swap' | 'properties'

export interface FreezeFrameRegion {
  id: string
  type: 'freeze-frame'
  laneId: string
  startTime: number
  duration: number
  frameTime: number
  target: 'main-screen' | 'timeline-segment'
  hiddenLayers?: Partial<Record<FreezeFrameLayer, boolean>>
  zIndex: number
}

export type TimelineRegion =
  | ZoomRegion
  | CutRegion
  | SpeedRegion
  | BlurRegion
  | CameraSwapRegion
  | TemporalPropertiesRegion
  | MediaAudioRegion
  | ChangeSoundRegion
  | FloatingMonitorRegion
  | TextRegion
  | FreezeFrameRegion

export interface MetaDataItem {
  timestamp: number
  x: number
  y: number
  type: 'click' | 'move' | 'scroll'
  button?: string
  pressed?: boolean
  cursorImageKey?: string
}

export interface TextCaretPosition {
  timestamp: number
  x: number
  y: number
}

export type TextCaretEvent = (TextCaretPosition & { activity: boolean }) | { timestamp: number; available: false }

export interface CursorFrame {
  width: number
  height: number
  xhot: number
  yhot: number
  delay: number
  rgba: Buffer
}

export interface CursorImageBase {
  width: number
  height: number
  xhot: number
  yhot: number
}

export interface CursorImage extends CursorImageBase {
  image: number[]
}

export interface CursorImageBitmap extends CursorImageBase {
  imageBitmap: ImageBitmap
}

export interface WebcamPosition {
  pos:
    | 'top-left'
    | 'top-center'
    | 'top-right'
    | 'bottom-left'
    | 'bottom-center'
    | 'bottom-right'
    | 'left-center'
    | 'right-center'
    | 'center-center'
}

export interface WebcamCrop {
  top: number
  right: number
  bottom: number
  left: number
}

export type WebcamShape = 'circle' | 'square' | 'rectangle' | 'phone'
export type WebcamLayoutMode = 'overlay' | 'side-by-side' | 'vertical'
export type WebcamLayoutSide = 'left' | 'right'

export interface WebcamLayout {
  mode: WebcamLayoutMode
  side: WebcamLayoutSide
  webcamWidthPercent: number
}

export interface WebcamStyles {
  shape: WebcamShape
  borderRadius: number
  size: number
  sizeOnZoom: number // нове поле для розміру під час zoom
  shadowBlur: number
  shadowOffsetX: number
  shadowOffsetY: number
  shadowColor: string
  isFlipped: boolean
  scaleOnZoom: boolean
  smartPosition: boolean
  border: boolean
  borderWidth: number
  borderColor: string
  crop: WebcamCrop
  /** Local webcam background treatment. Person segmentation runs with the bundled offline model. */
  backgroundRemovalMode?: 'off' | 'chroma-key' | 'person'
  chromaKeyColor?: string
  chromaKeyTolerance?: number
  chromaKeySoftness?: number
}

export type Dimensions = { width: number; height: number }
export type RecordingGeometry = { x: number; y: number; width: number; height: number }
export type VideoDimensions = Dimensions
export type ScreenSize = Dimensions
export type CursorTheme = Record<number, Record<string, CursorFrame[]>>

export interface MediaAudioClip {
  id: string
  path: string
  url: string
  name: string
  duration: number
  startTime: number
}

export type TakeSourceRef =
  | { kind: 'recording-screen' }
  | { kind: 'recording-webcam' }
  | { kind: 'imported-video'; assetId: string }

export type TakeAudioMode = 'session' | 'source' | 'none'

export interface TakeClip {
  id: string
  name?: string
  source: TakeSourceRef
  sourceStart: number
  duration: number
  audioMode: TakeAudioMode
  sessionAudioStart?: number
  volume: number
  isMuted: boolean
}


export interface TakeTransition extends TakeTransitionStyle {
  fromTakeId: string
  toTakeId: string
  type: TakeTransitionType
  duration: number
  audioMode: 'cut' | 'crossfade'
}

export interface FloatingMonitor {
  id: string
  kind: 'video' | 'image'
  path: string
  url: string
  name: string
  originalName: string
  isEditedCopy: boolean
  duration: number
  timelineStart: number
  timelineDuration: number
  x: number
  y: number
  width: number
  height: number
  timeline?: AssetTimelineState
  hasAudioTrack?: boolean
  isSeekableProxy?: boolean
  originalPath?: string
}

export interface AssetTimelineState {
  duration: number
  videoDimensions: VideoDimensions
  frameStyles: FrameStyles
  aspectRatio: AspectRatio
  timelineLanes: TimelineLane[]
  zoomRegions: Record<string, ZoomRegion>
  cutRegions: Record<string, CutRegion>
  speedRegions: Record<string, SpeedRegion>
  blurRegions: Record<string, BlurRegion>
  swapRegions: Record<string, CameraSwapRegion>
  temporalPropertiesRegions: Record<string, TemporalPropertiesRegion>
  floatingMonitorRegions: Record<string, FloatingMonitorRegion>
  textRegions: Record<string, TextRegion>
  freezeFrameRegions: Record<string, FreezeFrameRegion>
  mediaAudioClip: MediaAudioClip | null
  mediaAudioRegions: Record<string, MediaAudioRegion>
  blurDefaults: BlurPresetDefaults
  swapDefaults: SwapPresetDefaults
  cursorStyles?: CursorStyles
  selectedRegionId: string | null
}

export interface AssetTimelineEditing {
  monitorId: string
  blurDefaults: BlurPresetDefaults
  swapDefaults: SwapPresetDefaults
  mainProject: {
    videoPath: string | null
    videoUrl: string | null
    audioPath: string | null
    audioUrl: string | null
    systemAudioPath: string | null
    systemAudioUrl: string | null
    systemAudioVolume: number
    systemAudioMuted: boolean
    recordingSyncOffsetMs: number
    systemAudioSyncOffsetMs: number
    webcamSyncOffsetMs: number
    captureSourceOffsetsMs: CaptureSourceOffsetsMs
    audioWaveformVisibility: AudioWaveformVisibility
    volume: number
    isMuted: boolean
    voiceCleanupPreset: AudioState['voiceCleanupPreset']
    voiceCleanupRumbleReduction: boolean
    mediaAudioClip: MediaAudioClip | null
    mediaAudioRegions: Record<string, MediaAudioRegion>
    changeSoundRegions: Record<string, ChangeSoundRegion>
    webcamVideoPath: string | null
    webcamVideoUrl: string | null
    webcamLayout: WebcamLayout
    webcamPosition: WebcamPosition
    webcamStyles: WebcamStyles
    hasAudioTrack: boolean
    duration: number
    videoDimensions: VideoDimensions
    frameStyles: FrameStyles
    aspectRatio: AspectRatio
    timelineLanes: TimelineLane[]
    zoomRegions: Record<string, ZoomRegion>
    cutRegions: Record<string, CutRegion>
    speedRegions: Record<string, SpeedRegion>
    blurRegions: Record<string, BlurRegion>
    swapRegions: Record<string, CameraSwapRegion>
    temporalPropertiesRegions: Record<string, TemporalPropertiesRegion>
    floatingMonitorRegions: Record<string, FloatingMonitorRegion>
    textRegions: Record<string, TextRegion>
    freezeFrameRegions: Record<string, FreezeFrameRegion>
    cursorStyles: CursorStyles
    isWebcamVisible: boolean
    selectedRegionId: string | null
    currentTime: number
    isPlaying: boolean
    assetTimelineEditing: AssetTimelineEditing | null
    takeModeEnabled: boolean
    sourceDuration: number
    takes: TakeClip[]
    takeTransitions: TakeTransition[]
    selectedTakeId: string | null
  }
}

// --- Slice State & Actions Types ---

export interface CaptureSourceOffsetsMs {
  /** Source-local timestamp that corresponds to project timeline zero. */
  screen: number
  webcam: number
  recording: number
  systemAudio: number
}

export interface AudioWaveformVisibility {
  recording: boolean
  systemAudio: boolean
}

export interface ProjectState {
  videoPath: string | null
  metadataPath: string | null
  videoUrl: string | null
  audioPath: string | null
  audioUrl: string | null
  systemAudioPath: string | null
  systemAudioUrl: string | null
  systemAudioVolume: number
  systemAudioMuted: boolean
  recordingSyncOffsetMs: number
  systemAudioSyncOffsetMs: number
  /** Positive values advance the recorded webcam relative to the project timeline. */
  webcamSyncOffsetMs: number
  captureSourceOffsetsMs: CaptureSourceOffsetsMs
  audioWaveformVisibility: AudioWaveformVisibility
  mediaAudioClip: MediaAudioClip | null
  floatingMonitors: Record<string, FloatingMonitor>
  assetTimelineEditing: AssetTimelineEditing | null
  videoDimensions: VideoDimensions
  recordingGeometry: RecordingGeometry | null
  screenSize: ScreenSize | null
  canvasDimensions: Dimensions
  metadata: MetaDataItem[]
  textCaretEvents: TextCaretEvent[]
  typingZoomEnabled: boolean
  typingZoomMergeGapSeconds: TypingZoomMergeGap
  typingZoomFollowStyle: TypingZoomFollowStyle
  duration: number
  cursorImages: Record<string, CursorImage>
  cursorBitmapsToRender: Map<string, CursorImageBitmap>
  syncOffset: number
  platform: NodeJS.Platform | null
  cursorTheme: CursorTheme | null
  hasAudioTrack: boolean
  originalProjectPath?: string
  takeModeEnabled: boolean
  sourceDuration: number
  takes: TakeClip[]
  takeTransitions: TakeTransition[]
  selectedTakeId: string | null
}

export interface ProjectActions {
  loadProject: (paths: {
    videoPath: string
    metadataPath: string
    webcamVideoPath?: string
    audioPath?: string
    systemAudioPath?: string
    originalProjectPath?: string
  }) => Promise<void>
  setVideoDimensions: (dims: { width: number; height: number }) => void
  setDuration: (duration: number) => void
  resetProjectState: () => void
  setPostProcessingCursorScale: (scale: number) => Promise<void>
  reloadCursorTheme: (themeName: string) => Promise<void>
  setHasAudioTrack: (hasAudio: boolean) => void
  setTypingZoomEnabled: (enabled: boolean) => void
  setTypingZoomMergeGap: (seconds: TypingZoomMergeGap) => void
  setTypingZoomFollowStyle: (style: TypingZoomFollowStyle) => void
  updateSystemAudioSettings: (settings: { volume?: number; isMuted?: boolean }) => void
  setRecordingSyncOffsetMs: (offsetMs: number) => void
  setSystemAudioSyncOffsetMs: (offsetMs: number) => void
  setWebcamSyncOffsetMs: (offsetMs: number) => void
  setAudioWaveformVisible: (source: keyof AudioWaveformVisibility, visible: boolean) => void
  setMediaAudioClip: (clip: { path: string; name: string; startTime?: number; duration?: number }) => void
  setMediaAudioStartTime: (startTime: number) => void
  setMediaAudioDuration: (duration: number) => void
  clearMediaAudioClip: () => void
  addFloatingMonitor: (monitor: {
    path: string
    name: string
    kind?: 'video' | 'image'
    duration?: number
    hasAudioTrack?: boolean
    isSeekableProxy?: boolean
    originalPath?: string
  }) => void
  updateFloatingMonitor: (id: string, updates: Partial<Omit<FloatingMonitor, 'id' | 'path' | 'url'>>) => void
  removeFloatingMonitor: (id: string) => void
  beginAssetTimelineEdit: (id: string) => void
  finishAssetTimelineEdit: () => void
  setOriginalProjectPath: (path: string) => void
  setTakeModeEnabled: (enabled: boolean) => void
  initializeTakes: (boundaries?: number[]) => void
  selectTake: (id: string | null) => void
  splitTake: (id: string, offset: number) => void
  trimTake: (id: string, edge: 'start' | 'end', delta: number) => void
  moveTake: (id: string, direction: 'left' | 'right') => void
  duplicateTake: (id: string) => void
  appendImportedTake: (assetId: string, audioMode?: 'source' | 'none') => TakeClip
  replaceTake: (id: string, source: TakeSourceRef, sourceDuration: number, audioMode?: TakeAudioMode) => void
  renameTake: (id: string, name: string) => void
  deleteTake: (id: string) => void
  setTakeTransition: (transition: TakeTransition | null, boundary?: { fromTakeId: string; toTakeId: string }) => void
  updateTake: (id: string, updates: Partial<Omit<TakeClip, 'id'>>) => void
}

export interface PlaybackState {
  isPlaying: boolean
  isPlaybackBlocked: boolean
  currentTime: number
}
export interface PlaybackActions {
  setCurrentTime: (time: number) => void
  setCurrentTimeThrottled: (time: number) => void
  togglePlay: () => void
  setPlaying: (isPlaying: boolean) => void
  setPlaybackBlocked: (reason: 'dialog' | 'export', blocked: boolean) => void
  seekToPreviousFrame: () => void
  seekToNextFrame: () => void
  seekBackward: (seconds: number) => void
  seekForward: (seconds: number) => void
}

export interface FrameState {
  frameStyles: FrameStyles
  aspectRatio: AspectRatio
}
export interface FrameActions {
  updateFrameStyle: (style: Partial<Omit<FrameStyles, 'background'>>) => void
  updateBackground: (bg: Partial<Background>) => void
  setAspectRatio: (ratio: AspectRatio) => void
}

export interface TimelineState {
  timelineLanes: TimelineLane[]
  zoomRegions: Record<string, ZoomRegion>
  cutRegions: Record<string, CutRegion>
  speedRegions: Record<string, SpeedRegion>
  blurRegions: Record<string, BlurRegion>
  swapRegions: Record<string, CameraSwapRegion>
  temporalPropertiesRegions: Record<string, TemporalPropertiesRegion>
  mediaAudioRegions: Record<string, MediaAudioRegion>
  changeSoundRegions: Record<string, ChangeSoundRegion>
  floatingMonitorRegions: Record<string, FloatingMonitorRegion>
  textRegions: Record<string, TextRegion>
  freezeFrameRegions: Record<string, FreezeFrameRegion>
  previewCutRegion: CutRegion | null
  selectedRegionId: string | null
  activeZoomRegionId: string | null
  isCurrentlyCut: boolean
  timelineZoom: number
}
export interface TimelineActions {
  addTimelineLane: () => void
  removeTimelineLane: (laneId: string) => void
  moveTimelineLane: (laneId: string, direction: 'up' | 'down') => void
  renameTimelineLane: (laneId: string, name: string) => void
  moveRegionToLane: (regionId: string, laneId: string) => void
  addZoomRegion: () => void
  addCutRegion: (regionData?: Partial<CutRegion>) => void
  cutRanges: (ranges: { start: number; end: number }[]) => CutRegion[]
  addSpeedRegion: () => void
  addBlurRegion: () => void
  addSwapRegion: () => void
  addTemporalPropertiesRegion: () => void
  addMediaAudioRegion: (params?: {
    startTime?: number
    laneId?: string
    sourceStart?: number
    duration?: number
  }) => void
  addChangeSoundRegion: (params?: { startTime?: number; laneId?: string; duration?: number }) => void
  addFloatingMonitorRegion: (monitorId: string, params?: { startTime?: number; laneId?: string }) => void
  addTextRegion: (params?: Partial<TextRegion>) => void
  addFreezeFrameRegion: (params?: Partial<FreezeFrameRegion>) => void
  splitMediaAudioRegion: (regionId: string, splitTime: number) => void
  adaptMediaAudioToCuts: (regionId: string) => void
  splitChangeSoundRegion: (regionId: string, splitTime: number) => void
  splitFloatingMonitorRegion: (regionId: string, splitTime: number) => void
  splitTextOrFreezeRegion: (regionId: string, splitTime: number) => void
  duplicateRegion: (id: string) => void
  updateRegion: (id: string, updates: Partial<TimelineRegion>) => void
  deleteRegion: (id: string) => void
  setSelectedRegionId: (id: string | null) => void
  setPreviewCutRegion: (region: CutRegion | null) => void
  setTimelineZoom: (zoom: number) => void
  applyAnimationSettingsToAll: (settings: ZoomAnimationSettings) => void
  applyAnimationSettingsToSelection: (regionIds: readonly string[], settings: Partial<ZoomAnimationSettings>) => void
  applySpeedToAll: (speed: number) => void
}

export interface PresetState {
  presets: Record<string, Preset>
  activePresetId: string | null
  presetSaveStatus: 'idle' | 'saving' | 'saved'
}
export interface PresetActions {
  initializePresets: () => Promise<void>
  applyPreset: (id: string) => void
  resetPreset: (id: string) => void
  updatePresetName: (id: string, name: string) => void
  saveCurrentStyleAsPreset: (name: string) => void
  updateActivePreset: () => void
  deletePreset: (id: string) => void
  _ensureActivePresetIsWritable: () => void
  _updateActivePresetToolDefaults: (defaults: {
    blurDefaults?: BlurPresetDefaults
    swapDefaults?: SwapPresetDefaults
  }) => void
  _persistPresets: (presets: Record<string, Preset>) => Promise<void>
}

export interface WebcamState {
  webcamVideoPath: string | null
  webcamVideoUrl: string | null
  isWebcamVisible: boolean
  webcamLayout: WebcamLayout
  webcamPosition: WebcamPosition
  webcamStyles: WebcamStyles
}
export interface WebcamActions {
  updateWebcamLayout: (layout: Partial<WebcamLayout>) => void
  setWebcamPosition: (position: WebcamPosition) => void
  setWebcamVisibility: (isVisible: boolean) => void
  updateWebcamStyle: (style: Partial<WebcamStyles>) => void
}

export interface UIState {
  rangeStart: number | null
  rangeEnd: number | null
  selectedTransition: Pick<TakeTransition, 'fromTakeId' | 'toTakeId'> | null
  cameraCompareMode: 'original' | 'processed'
  mode: AppearanceMode
  isPreviewFullScreen: boolean
  cursorThemeName: string
  cursorStyles: CursorStyles
  activeSidePanelTab: SidePanelTab
}
export interface UIActions {
  setRangeMarks: (marks: Partial<Pick<UIState, 'rangeStart' | 'rangeEnd'>>) => void
  selectTransition: (boundary: UIState['selectedTransition']) => void
  setCameraCompareMode: (mode: UIState['cameraCompareMode']) => void
  setMode: (mode: AppearanceMode) => void
  initializeSettings: () => Promise<void>
  togglePreviewFullScreen: () => void
  setCursorThemeName: (themeName: string) => void
  updateCursorStyle: (style: Partial<CursorStyles>) => void
  setActiveSidePanelTab: (tab: SidePanelTab) => void
}

export interface AudioState {
  volume: number // 0 to 1.5
  isMuted: boolean
  /** Offline microphone cleanup preset. Legacy projects default to off. */
  voiceCleanupPreset: 'off' | 'light' | 'medium'
  voiceCleanupRumbleReduction: boolean
  voiceCleanupPreview: 'original' | 'processed'
  voiceCleanupPreviewStatus: 'idle' | 'processing' | 'ready' | 'failed'
}

export interface AudioActions {
  setVolume: (volume: number) => void
  toggleMute: () => void
  setIsMuted: (isMuted: boolean) => void
  setVoiceCleanupPreset: (preset: AudioState['voiceCleanupPreset']) => void
  setVoiceCleanupRumbleReduction: (enabled: boolean) => void
  setVoiceCleanupPreview: (mode: AudioState['voiceCleanupPreview']) => void
  setVoiceCleanupPreviewStatus: (status: AudioState['voiceCleanupPreviewStatus']) => void
}

export type RenderableState = Pick<
  EditorState,
  | 'platform'
  | 'frameStyles'
  | 'videoDimensions'
  | 'aspectRatio'
  | 'webcamLayout'
  | 'webcamPosition'
  | 'webcamStyles'
  | 'isWebcamVisible'
  | 'zoomRegions'
  | 'cutRegions'
  | 'speedRegions'
  | 'blurRegions'
  | 'swapRegions'
  | 'temporalPropertiesRegions'
  | 'floatingMonitorRegions'
  | 'textRegions'
  | 'freezeFrameRegions'
  | 'timelineLanes'
  | 'floatingMonitors'
  | 'metadata'
  | 'recordingGeometry'
  | 'cursorImages'
  | 'cursorBitmapsToRender'
  | 'syncOffset'
  | 'cursorTheme'
  | 'cursorStyles'
> & { typingZoomEnabled?: boolean; typingZoomFollowStyle?: TypingZoomFollowStyle }

// Combined state type for the editor store
export type EditorState = ProjectState &
  PlaybackState &
  FrameState &
  TimelineState &
  PresetState &
  WebcamState &
  UIState &
  AudioState

// Combined actions type for the editor store
export type EditorActions = ProjectActions &
  PlaybackActions &
  FrameActions &
  TimelineActions &
  PresetActions &
  WebcamActions &
  UIActions &
  AudioActions & {
    // Global reset action
    reset: () => void
  }

// A utility type to create actions for a slice
export type Slice<T extends object, A extends object> = (
  set: (fn: (draft: EditorState) => void) => void,
  get: () => EditorState & EditorActions,
) => T & A
