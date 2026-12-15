import { TAKE_TRANSITION_CURVES, TAKE_TRANSITION_TYPES } from '../take-transitions'
import { z } from 'zod'
import type { EditorState, FreezeFrameLayer, TimelineRegion, ZoomOrigin } from '../../types'
import { positionTakes } from '../takes'
import { BLUR_REGION, DEFAULTS, SWAP_REGION, TIMELINE, ZOOM } from '../constants'
import { EASING_MAP } from '../easing'
import { FREEZE_FRAME_LAYERS } from '../freeze-frame'
import { TYPING_ZOOM_FOLLOW_STYLES, TYPING_ZOOM_MERGE_GAPS, type TypingZoomFollowStyle } from '../typing-zoom'
import { getZoomOrigin, zoomOriginLabels } from '../zoom-origin'
import {
  DEFAULT_TIMELINE_TEXT, TEXT_APPEARANCE_DEFAULTS, TEXT_EFFECT_MAX, TEXT_EFFECT_MIN, TEXT_ENTRANCES, TEXT_EXITS,
  TEXT_LOOPS, TEXT_OUTLINE_MAX, TEXT_RADIUS_MAX, TEXT_SIZE_MAX, TEXT_SIZE_MIN, TEXT_WEIGHTS,
} from '../timeline-text-style'

const nonNegative = z.number().finite().min(0)
const positive = z.number().finite().positive()
const unitFraction = z.number().finite().min(0).max(1)
const cropFraction = z.number().finite().min(0).max(0.45)
const zoomTarget = z.number().finite().min(-0.5).max(0.5)
const zoomLevel = z.number().finite().min(1).max(3)
const id = z.string().min(1)
const easing = z.enum(Object.keys(EASING_MAP) as [keyof typeof EASING_MAP, ...(keyof typeof EASING_MAP)[]])
const zoomOrigin = z.enum(Object.keys(zoomOriginLabels) as ZoomOrigin[])
const typingZoomFollowStyle = z.enum(Object.keys(TYPING_ZOOM_FOLLOW_STYLES) as TypingZoomFollowStyle[])

const crop = z.strictObject({ top: cropFraction, right: cropFraction, bottom: cropFraction, left: cropFraction })
const swapParticipant = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('main-screen') }),
  z.strictObject({ kind: z.literal('webcam') }),
  z.strictObject({ kind: z.literal('floating-monitor-region'), regionId: id }),
])

const webcamLayout = z.strictObject({
  mode: z.enum(['overlay', 'side-by-side', 'vertical']).optional(),
  side: z.enum(['left', 'right']).optional(),
  webcamWidthPercent: z.number().finite().min(20).max(50).optional(),
})
const webcamPosition = z.strictObject({
  pos: z
    .enum([
      'top-left',
      'top-center',
      'top-right',
      'bottom-left',
      'bottom-center',
      'bottom-right',
      'left-center',
      'right-center',
      'center-center',
    ])
    .optional(),
})
const webcamStyles = z.strictObject({
  shape: z.enum(['circle', 'square', 'rectangle', 'phone']).optional(),
  borderRadius: nonNegative.optional(),
  size: z.number().finite().min(10).max(100).optional(),
  sizeOnZoom: z.number().finite().min(10).max(80).optional(),
  shadowBlur: nonNegative.optional(),
  shadowOffsetX: z.number().finite().optional(),
  shadowOffsetY: z.number().finite().optional(),
  shadowColor: z.string().optional(),
  isFlipped: z.boolean().optional(),
  scaleOnZoom: z.boolean().optional(),
  smartPosition: z.boolean().optional(),
  border: z.boolean().optional(),
  borderWidth: z.number().finite().min(1).max(20).optional(),
  borderColor: z.string().optional(),
  crop: crop.optional(),
  backgroundRemovalMode: z.enum(['off', 'chroma-key', 'person']).optional(),
  chromaKeyColor: z.string().optional(),
  chromaKeyTolerance: z.number().finite().min(0).max(1).optional(),
  chromaKeySoftness: z.number().finite().min(0).max(1).optional(),
})

const temporalWebcam = z.strictObject({
  isVisible: z.boolean(),
  layout: webcamLayout,
  position: webcamPosition,
  styles: webcamStyles,
})
const temporalMainScreen = z.strictObject({
  padding: nonNegative.max(DEFAULTS.FRAME.PADDING.max),
  borderRadius: nonNegative,
  shadowBlur: nonNegative,
  shadowOffsetX: z.number().finite(),
  shadowOffsetY: z.number().finite(),
  shadowColor: z.string(),
  borderWidth: nonNegative,
  borderColor: z.string(),
  portraitScreenZoom: z.number().finite().min(1).max(3).optional(),
  portraitScreenPanX: zoomTarget.optional(),
  portraitScreenPanY: zoomTarget.optional(),
  background: z
    .strictObject({
      type: z.enum(['color', 'gradient', 'image', 'wallpaper']).optional(),
      color: z.string().optional(),
      gradientStart: z.string().optional(),
      gradientEnd: z.string().optional(),
      gradientDirection: z.string().optional(),
      imagePath: z.string().optional(),
      imageUrl: z.string().optional(),
      thumbnailUrl: z.string().optional(),
    })
    .optional(),
})

const regionPropertySchemas: Record<string, z.ZodType> = {
  zoom: z
    .strictObject({
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      zoomLevel: zoomLevel.optional(),
      easing: easing.optional(),
      transitionDuration: nonNegative.optional(),
      targetX: zoomTarget.optional(),
      targetY: zoomTarget.optional(),
      mode: z.enum(['auto', 'fixed']).optional(),
    })
    .strict(),
  cut: z
    .strictObject({
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      trimType: z.enum(['start', 'end']).nullable().optional(),
    })
    .strict(),
  speed: z
    .strictObject({
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      speed: positive.optional(),
    })
    .strict(),
  blur: z
    .strictObject({
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      style: z.enum(['blur', 'pixelated']).optional(),
      intensity: z.number().finite().min(BLUR_REGION.INTENSITY.min).max(BLUR_REGION.INTENSITY.max).optional(),
      x: unitFraction.optional(),
      y: unitFraction.optional(),
      width: z.number().finite().min(BLUR_REGION.WIDTH.min).max(BLUR_REGION.WIDTH.max).optional(),
      height: z.number().finite().min(BLUR_REGION.HEIGHT.min).max(BLUR_REGION.HEIGHT.max).optional(),
    })
    .strict(),
  swap: z
    .strictObject({
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      origin: swapParticipant.optional(),
      target: swapParticipant.optional(),
      hideOrigin: z.boolean().optional(),
      transition: z.enum(['none', 'fade', 'slide', 'scale']).optional(),
      transitionDuration: nonNegative.optional(),
    })
    .strict(),
  'temporal-properties': z
    .strictObject({
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      target: z.enum(['webcam', 'main-screen']).optional(),
      webcam: temporalWebcam.partial().optional(),
      mainScreen: temporalMainScreen.partial().optional(),
      transition: z.enum(['none', 'fade', 'slide', 'scale']).optional(),
      transitionDuration: nonNegative.optional(),
    })
    .strict(),
  'media-audio': z
    .strictObject({
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      sourceStart: nonNegative.optional(),
      isMuted: z.boolean().optional(),
      volume: nonNegative.max(1).optional(),
      fadeInDuration: nonNegative.optional(),
      fadeOutDuration: nonNegative.optional(),
    })
    .strict(),
  'change-sound': z
    .strictObject({
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      sourceKey: z.enum(['recording-mic', 'system-audio']).optional(),
      isMuted: z.boolean().optional(),
      volume: nonNegative.max(1).optional(),
      fadeInDuration: nonNegative.optional(),
      fadeOutDuration: nonNegative.optional(),
    })
    .strict(),
  'floating-monitor': z
    .strictObject({
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      monitorId: id.optional(),
      sourceStart: nonNegative.optional(),
      x: unitFraction.optional(),
      y: unitFraction.optional(),
      width: z.number().finite().min(0.1).max(1).optional(),
      height: z.number().finite().min(0.1).max(1).optional(),
      crop: crop.optional(),
      borderRadius: nonNegative.optional(),
      isFlipped: z.boolean().optional(),
      border: z.boolean().optional(),
      borderWidth: nonNegative.optional(),
      borderColor: z.string().optional(),
      shadowBlur: nonNegative.optional(),
      shadowOffsetX: z.number().finite().optional(),
      shadowOffsetY: z.number().finite().optional(),
      shadowColor: z.string().optional(),
    })
    .strict(),
  text: z
    .strictObject({
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      text: z.string().max(2000).optional(),
      style: z.enum(['text', 'callout']).optional(),
      x: unitFraction.optional(),
      y: unitFraction.optional(),
      fontSize: z.number().finite().min(TEXT_SIZE_MIN).max(TEXT_SIZE_MAX).optional(),
      // Accept built-ins and installed OS font family names. Rendering quotes the name safely.
      fontFamily: z.string().trim().min(1).max(200).optional(),
      fontWeight: z.enum(Object.keys(TEXT_WEIGHTS) as [keyof typeof TEXT_WEIGHTS]).optional(),
      italic: z.boolean().optional(),
      alignment: z.enum(['left', 'center', 'right']).optional(),
      opacity: unitFraction.optional(),
      outlineColor: z.string().optional(),
      outlineWidth: nonNegative.max(TEXT_OUTLINE_MAX).optional(),
      outlineOpacity: unitFraction.optional(),
      color: z.string().optional(),
      backgroundColor: z.string().optional(),
      backgroundOpacity: unitFraction.optional(),
      cornerRadius: nonNegative.max(TEXT_RADIUS_MAX).optional(),
      showLeader: z.boolean().optional(),
      enterAnimation: z.enum(TEXT_ENTRANCES).optional(),
      exitAnimation: z.enum(TEXT_EXITS).optional(),
      loopAnimation: z.enum(TEXT_LOOPS).optional(),
      enterDuration: z.number().min(TEXT_EFFECT_MIN).max(TEXT_EFFECT_MAX).optional(),
      exitDuration: z.number().min(TEXT_EFFECT_MIN).max(TEXT_EFFECT_MAX).optional(),
      loopDuration: z.number().min(TEXT_EFFECT_MIN).max(TEXT_EFFECT_MAX).optional(),
    })
    .strict(),
  'freeze-frame': z
    .strictObject({
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      frameTime: nonNegative.optional(),
      target: z.enum(['main-screen', 'timeline-segment']).optional(),
      hiddenLayers: z.partialRecord(z.enum(Object.keys(FREEZE_FRAME_LAYERS) as FreezeFrameLayer[]), z.boolean()).optional(),
    })
    .strict(),
}

const fieldMeaning: Record<string, string> = {
  contextId: 'Required active editor context identifier returned by editor_state (main or monitor:<id>).',
  time: 'Seconds in the active timeline coordinate system; source seconds outside Take Mode, composition seconds in Take Mode or a monitor edit.',
  startTime:
    'Seconds in the active timeline coordinate system; region source/composition position, not output position.',
  duration: 'Seconds in the active timeline/source coordinate system.',
  sourceStart: 'Seconds offset into the underlying media source.',
  sourceDuration: 'Duration of the referenced media source in seconds.',
  offset: 'Take-local source seconds for split; signed source seconds for trim.',
  delta:
    'Signed source seconds: positive start delta shortens the take; positive end delta extends it. Negative values reverse those effects.',
  offsetMs: 'Milliseconds. Recording/computer positive values delay; webcam positive values advance.',
  transitionDuration: 'Seconds for zoom/swap animation timing.',
  fadeInDuration: 'Seconds of audio fade-in, clamped to region duration.',
  fadeOutDuration: 'Seconds of audio fade-out, clamped to region duration.',
  volume: 'Linear gain: global recording/computer 0–1.5; media and region audio 0–1.',
  factor: 'Absolute visible timeline scale, from 1× to 100× in 0.5× increments.',
  zoomLevel: 'Rendered image magnification from 1× to 3×.',
  targetX: 'Centered normalized pan offset from -0.5 to +0.5; 0 is frame center.',
  targetY: 'Centered normalized pan offset from -0.5 to +0.5; 0 is frame center.',
  crop: 'Fraction removed from each source edge (0–0.45); native normalization preserves at least 10% visible width/height.',
  x: 'Normalized canvas/source coordinate from 0 to 1 for monitor or blur placement.',
  y: 'Normalized canvas/source coordinate from 0 to 1 for monitor or blur placement.',
  width: 'Normalized fraction of canvas/source width for monitor and blur geometry.',
  height: 'Normalized fraction of canvas/source height for monitor and blur geometry.',
  padding: 'Percent inset around the main screen, 0–30; this is not a pixel distance.',
  portraitScreenZoom: 'Portrait-only main-screen scale, from 1× to 3×.',
  portraitScreenPanX: 'Portrait-only centered main-screen pan offset from -0.5 to +0.5.',
  portraitScreenPanY: 'Portrait-only centered main-screen pan offset from -0.5 to +0.5.',
  thresholdDb: 'Silence threshold in dBFS; lower values detect only quieter sections.',
  minimumSilenceSeconds: 'Minimum continuous duration for a silence candidate.',
  paddingSeconds: 'Seconds of audio retained on each side of a detected silence.',
  intensity: 'Blur/pixelation strength, 1–40.',
  speed: 'Playback multiplier; output duration of an interval is its timeline duration divided by speed.',
  mode: 'Zoom mode auto follows recorded cursor events; fixed uses the authored targetX/targetY.',
  audioMode:
    'Take session uses sessionAudioStart in recorded session audio; source uses take media audio; none silences it. Transition cut switches audio; crossfade overlaps it.',
  sessionAudioStart: 'Seconds in original recorded session audio, independent of the take video source.',
  laneId: 'Existing active timeline lane ID; Content Root owns cuts and change-sound exclusively.',
  monitorId: 'Monitor asset ID, distinct from the ID of each timeline region instance.',
  kind: 'Media/source discriminator; imported-video take sources require a prepared seekable monitor asset.',
  prepareForTake: 'Prepare a seekable video proxy for take source replacement; defaults false.',
  webcamWidthPercent: 'Percent of output width; 20–50.',
  size: 'Webcam placement size in percent; 10–100.',
  sizeOnZoom: 'Webcam size while screen zoom is active, in percent; 10–80.',
  borderRadius: 'Pixels.',
  borderWidth: 'Pixels.',
  shadowBlur: 'Pixels.',
  shadowOffsetX: 'Pixels; may be negative.',
  shadowOffsetY: 'Pixels; may be negative.',
  imagePath: 'Absolute local file path; the app copies the image into its managed media storage.',
  outputPath: 'Absolute local file path for the rendered output.',
  path: 'Absolute local path to the project or media file.',
}

const documentField = (name: string, value: unknown, required: boolean): Record<string, unknown> => {
  const schema = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    schema,
    ...(fieldMeaning[name] ? { meaning: fieldMeaning[name] } : {}),
    required,
    ...(schema.default !== undefined
      ? { default: schema.default }
      : required
        ? {}
        : { default: 'Omitted update fields keep current values; creation defaults are documented separately.' }),
    ...(schema.properties && typeof schema.properties === 'object'
      ? {
          fields: Object.fromEntries(
            Object.entries(schema.properties).map(([child, childSchema]) => [
              child,
              documentField(child, childSchema, Array.isArray(schema.required) && schema.required.includes(child)),
            ]),
          ),
        }
      : {}),
  }
}

const regionCreationDefaults = {
  zoom: {
    duration: ZOOM.DEFAULT_DURATION,
    zoomLevel: ZOOM.DEFAULT_LEVEL,
    easing: ZOOM.DEFAULT_EASING,
    transitionDuration: ZOOM.SPEED_OPTIONS.Mellow,
    mode: 'auto',
    target: 'Last cursor position at startTime, or center (0,0).',
  },
  cut: {
    duration: '10% of timeline duration, bounded by the next Content Root region and timeline end.',
    lane: 'Content Root',
    trimType: null,
  },
  speed: { duration: 3, speed: 1.5 },
  blur: {
    duration: BLUR_REGION.DEFAULT_DURATION,
    style: BLUR_REGION.STYLE.DEFAULT,
    intensity: BLUR_REGION.INTENSITY.defaultValue,
    x: BLUR_REGION.X.defaultValue,
    y: BLUR_REGION.Y.defaultValue,
    width: BLUR_REGION.WIDTH.defaultValue,
    height: BLUR_REGION.HEIGHT.defaultValue,
    precedence: 'Local monitor defaults, then active preset defaults, then these values.',
  },
  swap: {
    duration: SWAP_REGION.DEFAULT_DURATION,
    origin: { kind: 'main-screen' },
    target: { kind: 'webcam' },
    hideOrigin: false,
    transition: SWAP_REGION.TRANSITION.DEFAULT,
    transitionDuration: SWAP_REGION.TRANSITION_DURATION.defaultValue,
    precedence: 'Local monitor defaults, then active preset defaults, then these values.',
  },
  'temporal-properties': {
    duration: SWAP_REGION.DEFAULT_DURATION,
    target: 'webcam',
    webcam: 'Snapshot of current camera properties.',
    mainScreen: 'Snapshot of current frame properties.',
    transition: SWAP_REGION.TRANSITION.DEFAULT,
    transitionDuration: SWAP_REGION.TRANSITION_DURATION.defaultValue,
  },
  'media-audio': {
    sourceStart: 0,
    duration: 'Remaining source audio, bounded by timeline end.',
    volume: 1,
    isMuted: false,
    fadeInDuration: 0,
    fadeOutDuration: 0,
  },
  'change-sound': {
    duration: '10% of timeline duration, bounded by the next Content Root region.',
    sourceKey: 'recording-mic',
    volume: 1,
    isMuted: false,
    fadeInDuration: 0,
    fadeOutDuration: 0,
    lane: 'Content Root',
  },
  'floating-monitor': {
    duration: 'Monitor timelineDuration, bounded by remaining active timeline.',
    sourceStart: 0,
    geometry: 'Copied from monitor asset.',
    crop: { top: 0, right: 0, bottom: 0, left: 0 },
  },
  text: {
    duration: 4,
    text: DEFAULT_TIMELINE_TEXT,
    style: 'text',
    x: 0.5,
    y: 0.75,
    fontSize: 32,
    color: '#ffffff',
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
    ...TEXT_APPEARANCE_DEFAULTS,
  },
  'freeze-frame': {
    duration: 2,
    frameTime: 'Current timeline time at creation.',
    target: 'timeline-segment',
  },
}

const regionUpdateSchema = z.strictObject({ id, updates: z.record(z.string(), z.unknown()) })
const takeSource = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('recording-screen') }),
  z.strictObject({ kind: z.literal('recording-webcam') }),
  z.strictObject({ kind: z.literal('imported-video'), assetId: id }),
])

const exportSettings = z.strictObject({
  format: z.enum(['mp4', 'gif']).default('mp4'),
  resolution: z.enum(['480p', '576p', '720p', '1080p', '2k']).default('720p'),
  fps: z.union([z.literal(30), z.literal(60)]).default(30),
  quality: z.enum(['low', 'medium', 'high', 'ultra high']).default('medium'),
  adaptiveRender: z.boolean().default(true),
})

export const MCP_TOPICS: Record<string, string> = {
  overview: 'Editor state, time coordinates, contexts, identity and safe command order.',
  project: 'Saved projects, opening .rsproj files, saving, media ownership and project metadata.',
  playback: 'Composition seek, frame navigation, playback, preview, undo and redo.',
  timeline: 'Lane geometry, Content Root, timeline viewport zoom and region lifecycle.',
  takes: 'Take Mode EDL, source/composition/output time, trims, ripple reordering and transitions.',
  regions: 'Zoom and pan, cuts, speed, blur, swap, temporal properties, audio and monitor instances.',
  frame: 'Output canvas, frame styles, backgrounds, aspect ratio, camera, cursor and presets.',
  audio: 'Recording microphone, computer audio and imported media audio, including time offsets.',
  monitors: 'Imported video/image assets, instances and nested editable timelines.',
  export: 'Project save, render options, progress and cancellation.',
}

export type McpTopic = keyof typeof MCP_TOPICS

type Operation = {
  topic: McpTopic
  description: string
  schema: z.ZodType
  example: Record<string, unknown>
  effects?: string
  longRunning?: boolean
}

const regionType = z.enum([
  'zoom',
  'cut',
  'speed',
  'blur',
  'swap',
  'temporal-properties',
  'media-audio',
  'change-sound',
  'floating-monitor',
  'text',
  'freeze-frame',
])

export const MCP_OPERATIONS: Record<string, Operation> = {
  'job.cancel': {
    topic: 'export',
    description: 'Cancel a running MCP operation when that operation supports safe cancellation.',
    schema: z.strictObject({ jobId: id }),
    example: { jobId: 'job-123' },
  },
  'project.list': {
    topic: 'project',
    description: 'List saved RecordSaaS projects with pagination; projectFilePath opens the .rsproj.',
    schema: z.strictObject({
      offset: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(100).default(25),
    }),
    example: {},
  },
  'project.open': {
    topic: 'project',
    description:
      'Open a saved .rsproj, creating the editor window when needed. Relative media paths resolve from its project folder.',
    schema: z.strictObject({ path: z.string().min(1) }),
    example: { path: 'C:/Projects/Example/project.rsproj' },
    longRunning: true,
    effects: 'Replaces the current editor project after all referenced media is staged into app-owned session storage.',
  },
  'project.openVideo': {
    topic: 'project',
    description: 'Start an editable project from a local video file copied into RecordSaaS session storage.',
    schema: z.strictObject({ path: z.string().min(1) }),
    example: { path: 'C:/Media/source.mp4' },
    longRunning: true,
    effects:
      'Creates the minimal metadata required by the editor and replaces the active project after the video is prepared.',
  },
  'project.save': {
    topic: 'project',
    description: 'Save the active project, media, nested monitor timelines and preview thumbnail.',
    schema: z.strictObject({ name: z.string().min(1).optional() }),
    example: { name: 'Tutorial Edit' },
    longRunning: true,
    effects:
      'First save creates the folder under the configured RecordSaaS project root; later saves update the active project.',
  },
  'playback.seek': {
    topic: 'playback',
    description:
      'Seek in the active timeline coordinate system: source seconds outside Take Mode; composition seconds in Take Mode or a monitor timeline.',
    schema: z.strictObject({ time: nonNegative }),
    example: { time: 12.5 },
    effects: 'Updates the editor playhead and seeks preview media.',
  },
  'playback.play': {
    topic: 'playback',
    description: 'Start preview playback.',
    schema: z.strictObject({}),
    example: {},
  },
  'playback.pause': {
    topic: 'playback',
    description: 'Pause preview playback.',
    schema: z.strictObject({}),
    example: {},
  },
  'playback.frame': {
    topic: 'playback',
    description: 'Move one decoded frame from the current playhead.',
    schema: z.strictObject({ direction: z.enum(['previous', 'next']) }),
    example: { direction: 'next' },
  },
  'playback.editPoint': {
    topic: 'playback',
    description: 'Jump to the next or previous cut or take boundary in the active timeline.',
    schema: z.strictObject({ direction: z.enum(['previous', 'next']) }),
    example: { direction: 'next' },
  },
  'history.undo': {
    topic: 'playback',
    description: 'Undo one editor history entry.',
    schema: z.strictObject({}),
    example: {},
  },
  'history.redo': {
    topic: 'playback',
    description: 'Redo one editor history entry.',
    schema: z.strictObject({}),
    example: {},
  },
  'timeline.zoom': {
    topic: 'timeline',
    description: 'Change only the visible timeline scale; it does not zoom the rendered video.',
    schema: z.strictObject({
      factor: z
        .number()
        .finite()
        .min(TIMELINE.VIEW_ZOOM.MIN)
        .max(TIMELINE.VIEW_ZOOM.MAX)
        .multipleOf(TIMELINE.VIEW_ZOOM.STEP),
    }),
    example: { factor: 2 },
    effects: 'Absolute viewport scale from 1× to 100× in 0.5× steps; this never changes video zoom.',
  },
  'timeline.fit': {
    topic: 'timeline',
    description: 'Fit the active timeline to the viewport and scroll to the beginning.',
    schema: z.strictObject({}),
    example: {},
  },
  'timeline.cutRange': {
    topic: 'timeline',
    description: 'Remove a range in active timeline seconds. Existing cuts are skipped and other regions are preserved.',
    schema: z.strictObject({ start: nonNegative, end: nonNegative }),
    example: { start: 2, end: 4.5 },
    effects: 'Creates native cut regions in one undo step. Use composition seconds in Take Mode.',
  },
  'timeline.cutRanges': {
    topic: 'timeline',
    description: 'Apply multiple reviewed ranges as one undoable cut operation.',
    schema: z.strictObject({ ranges: z.array(z.strictObject({ start: nonNegative, end: nonNegative })).min(1).max(500) }),
    example: { ranges: [{ start: 2, end: 4.5 }, { start: 8, end: 9 }] },
  },
  'timeline.lane.add': {
    topic: 'timeline',
    description: 'Add a regular editable lane.',
    schema: z.strictObject({}),
    example: {},
  },
  'timeline.lane.update': {
    topic: 'timeline',
    description: 'Rename a lane.',
    schema: z.strictObject({ laneId: id, name: z.string().min(1) }),
    example: { laneId: 'lane-1', name: 'Overlays' },
  },
  'timeline.lane.move': {
    topic: 'timeline',
    description: 'Move a lane by one vertical step.',
    schema: z.strictObject({ laneId: id, direction: z.enum(['up', 'down']) }),
    example: { laneId: 'lane-1', direction: 'up' },
  },
  'timeline.lane.remove': {
    topic: 'timeline',
    description: 'Remove an empty regular lane.',
    schema: z.strictObject({ laneId: id }),
    example: { laneId: 'lane-2' },
  },
  'region.add': {
    topic: 'regions',
    description: 'Create a region through its native store action, then apply requested editable properties.',
    schema: z.strictObject({
      regionType,
      startTime: nonNegative.optional(),
      duration: positive.optional(),
      laneId: id.optional(),
      properties: z.strictObject({}).passthrough().default({}),
    }),
    example: {
      regionType: 'zoom',
      startTime: 4,
      duration: 2,
      properties: { mode: 'fixed', zoomLevel: 2, targetX: 0.2, targetY: -0.1 },
    },
    effects: 'cut/change-sound always belong to Content Root. Add returns the actual generated region ID.',
  },
  'region.select': {
    topic: 'timeline',
    description: 'Select a region by ID or clear the region selection.',
    schema: z.strictObject({ id: id.nullable() }),
    example: { id: 'zoom-123' },
  },
  'region.selectZooms': {
    topic: 'regions',
    description: 'Replace the current zoom selection by IDs or by overlap with a timeline range. Pass an empty ids array to clear the selection.',
    schema: z.xor([
      z.strictObject({ ids: z.array(id), origin: zoomOrigin.optional() }),
      z.strictObject({
        range: z.strictObject({ start: nonNegative, end: nonNegative }).refine(
          ({ start, end }) => end > start, { message: 'Range end must be after its start.' },
        ),
        origin: zoomOrigin.optional(),
      }),
    ]),
    example: { range: { start: 2, end: 8 }, origin: 'mouse' },
    effects: 'Updates the timeline and inspector selection. With no origin filter, selects all matching zooms.',
  },
  'region.update': {
    topic: 'regions',
    description:
      'Update one existing region; editable keys depend on its type. Query help for the type-specific JSON Schema.',
    schema: regionUpdateSchema,
    example: { id: 'zoom-123', updates: { targetX: 0.2, zoomLevel: 2.5 } },
  },
  'region.duplicate': {
    topic: 'regions',
    description: 'Duplicate a region via the editor action.',
    schema: z.strictObject({ id }),
    example: { id: 'blur-123' },
  },
  'region.delete': {
    topic: 'regions',
    description: 'Delete a region without deleting any source media.',
    schema: z.strictObject({ id }),
    example: { id: 'cut-123' },
  },
  'region.split': {
    topic: 'regions',
    description: 'Split media-audio, monitor-instance or change-sound regions at an interior composition time.',
    schema: z.strictObject({ id, time: nonNegative }),
    example: { id: 'floating-monitor-123', time: 6 },
    effects: 'Unsupported for other region types. Source offsets and durations follow native split behavior.',
  },
  'region.adaptAudioToCuts': {
    topic: 'regions',
    description: 'Reposition/split the selected media-audio region to follow visible source sections after cuts.',
    schema: z.strictObject({ id }),
    example: { id: 'media-audio-123' },
  },
  'region.applySpeedToAll': {
    topic: 'regions',
    description: 'Apply a multiplier to all speed regions.',
    schema: z.strictObject({ speed: positive }),
    example: { speed: 1.5 },
  },
  'region.applyAnimationToAll': {
    topic: 'regions',
    description: 'Apply shared zoom transition settings to all zoom regions.',
    schema: z.strictObject({ transitionDuration: nonNegative, easing, zoomLevel }),
    example: { transitionDuration: 0.35, easing: 'Balanced', zoomLevel: 2 },
  },
  'region.applyAnimationToSelected': {
    topic: 'regions',
    description: 'Apply animation changes to selected zooms, optionally restricted to one origin.',
    schema: z.strictObject({
      origin: zoomOrigin.optional(),
      transitionDuration: nonNegative.optional(),
      easing: easing.optional(),
      zoomLevel: zoomLevel.optional(),
    }).refine(
      ({ transitionDuration, easing, zoomLevel }) =>
        transitionDuration !== undefined || easing !== undefined || zoomLevel !== undefined,
      { message: 'Provide an animation property to apply.' },
    ),
    example: { origin: 'keyboard', zoomLevel: 1.8 },
    effects: 'Omitted fields keep their values. Without an origin filter, the update covers the entire selection. Undo reverts the whole batch.',
  },
  'typingZoom.configure': {
    topic: 'regions',
    description: 'Configure automatic typing zoom for the main project.',
    schema: z.strictObject({
      enabled: z.boolean().optional(),
      mergeGapSeconds: z.literal(TYPING_ZOOM_MERGE_GAPS).optional(),
      followStyle: typingZoomFollowStyle.optional(),
    }),
    example: { enabled: true, mergeGapSeconds: 3, followStyle: 'smooth' },
    effects: 'Omitted settings keep their values. Editing the merge gap rebuilds automatic typing zooms from recorded caret events.',
  },
  'take.mode': {
    topic: 'takes',
    description: 'Enable/disable Take Mode for the main project.',
    schema: z.strictObject({ enabled: z.boolean() }),
    example: { enabled: true },
  },
  'take.initialize': {
    topic: 'takes',
    description: 'Initialize/reset takes from captured source boundaries.',
    schema: z.strictObject({ boundaries: z.array(nonNegative).optional() }),
    example: { boundaries: [8.2, 19.6] },
  },
  'take.select': {
    topic: 'takes',
    description: 'Select a take ID or clear selection.',
    schema: z.strictObject({ id: id.nullable() }),
    example: { id: 'take-123' },
  },
  'take.split': {
    topic: 'takes',
    description: 'Split a take at its offset within that take; input seconds are take-local.',
    schema: z.strictObject({ id, offset: positive }),
    example: { id: 'take-123', offset: 3.5 },
  },
  'take.trim': {
    topic: 'takes',
    description:
      'Move a take source boundary by signed seconds. Positive start delta shortens; positive end delta extends.',
    schema: z.strictObject({ id, edge: z.enum(['start', 'end']), delta: z.number().finite() }),
    example: { id: 'take-123', edge: 'start', delta: 0.4 },
  },
  'take.move': {
    topic: 'takes',
    description: 'Ripple a take one position earlier or later; composition positions are recalculated.',
    schema: z.strictObject({ id, direction: z.enum(['left', 'right']) }),
    example: { id: 'take-123', direction: 'left' },
  },
  'take.duplicate': {
    topic: 'takes',
    description: 'Duplicate a take into the adjacent position.',
    schema: z.strictObject({ id }),
    example: { id: 'take-123' },
  },
  'take.replaceSource': {
    topic: 'takes',
    description: 'Change take media source while retaining the EDL take identity.',
    schema: z.strictObject({
      id,
      source: takeSource,
      sourceDuration: positive,
      audioMode: z.enum(['session', 'source', 'none']).optional(),
    }),
    example: { id: 'take-123', source: { kind: 'recording-screen' }, sourceDuration: 24, audioMode: 'session' },
  },
  'take.append': {
    topic: 'takes',
    description: 'Append a prepared video asset at the end of the main Take Mode timeline.',
    schema: z.strictObject({ assetId: id, audioMode: z.enum(['source', 'none']).optional() }),
    example: { assetId: 'monitor-video', audioMode: 'source' },
    effects: 'Import the video with monitor.import and prepareForTake first. Selects the new take without changing previous take timing.',
  },
  'take.rename': {
    topic: 'takes',
    description: 'Rename a take.',
    schema: z.strictObject({ id, name: z.string() }),
    example: { id: 'take-123', name: 'Introduction' },
  },
  'take.delete': {
    topic: 'takes',
    description: 'Remove a take and ripple following composition positions.',
    schema: z.strictObject({ id }),
    example: { id: 'take-123' },
  },
  'take.update': {
    topic: 'takes',
    description: 'Update editable take properties. Query help for exact keys and audio semantics.',
    schema: z.strictObject({
      id,
      updates: z.strictObject({
        name: z.string().optional(),
        sourceStart: nonNegative.optional(),
        duration: positive.optional(),
        audioMode: z.enum(['session', 'source', 'none']).optional(),
        sessionAudioStart: nonNegative.optional(),
        volume: unitFraction.optional(),
        isMuted: z.boolean().optional(),
      }),
    }),
    example: { id: 'take-123', updates: { volume: 0.8, isMuted: false } },
  },
  'take.transition': {
    topic: 'takes',
    description: 'Set or remove a transition on an adjacent take boundary.',
    schema: z.strictObject({
      transition: z
        .strictObject({
          fromTakeId: id,
          toTakeId: id,
          type: z.enum(TAKE_TRANSITION_TYPES),
          curve: z.enum(TAKE_TRANSITION_CURVES).optional(),
          zoomStart: z.number().min(0.25).max(2).optional(),
          slideMode: z.enum(['push', 'cover']).optional(),
          wipeSoftness: z.number().min(0).max(0.35).optional(),
          irisX: unitFraction.optional(),
          irisY: unitFraction.optional(),
          dipColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
          duration: positive,
          audioMode: z.enum(['cut', 'crossfade']),
        })
        .nullable(),
      boundary: z.strictObject({ fromTakeId: id, toTakeId: id }).optional(),
    }),
    example: {
      transition: { fromTakeId: 'take-a', toTakeId: 'take-b', type: 'dissolve', duration: 0.3, audioMode: 'crossfade' },
    },
  },
  'frame.update': {
    topic: 'frame',
    description: 'Update output frame style and portrait-only main-screen scale/pan.',
    schema: z.strictObject({
      padding: nonNegative.max(DEFAULTS.FRAME.PADDING.max).optional(),
      borderRadius: nonNegative.max(DEFAULTS.FRAME.RADIUS.max).optional(),
      shadowBlur: nonNegative.max(DEFAULTS.FRAME.SHADOW.BLUR.max).optional(),
      shadowOffsetX: z
        .number()
        .finite()
        .min(DEFAULTS.FRAME.SHADOW.OFFSET_X.min)
        .max(DEFAULTS.FRAME.SHADOW.OFFSET_X.max)
        .optional(),
      shadowOffsetY: z
        .number()
        .finite()
        .min(DEFAULTS.FRAME.SHADOW.OFFSET_Y.min)
        .max(DEFAULTS.FRAME.SHADOW.OFFSET_Y.max)
        .optional(),
      shadowColor: z.string().optional(),
      borderWidth: nonNegative.max(DEFAULTS.FRAME.BORDER.WIDTH.max).optional(),
      borderColor: z.string().optional(),
      portraitScreenZoom: z.number().finite().min(1).max(3).optional(),
      portraitScreenPanX: zoomTarget.optional(),
      portraitScreenPanY: zoomTarget.optional(),
    }),
    example: { padding: 20, borderRadius: 20 },
  },
  'frame.background': {
    topic: 'frame',
    description: 'Configure the output canvas background.',
    schema: z.strictObject({
      type: z.enum(['color', 'gradient', 'image', 'wallpaper']),
      color: z.string().optional(),
      gradientStart: z.string().optional(),
      gradientEnd: z.string().optional(),
      gradientDirection: z.string().optional(),
      imagePath: z.string().optional(),
      imageUrl: z.string().optional(),
    }),
    example: { type: 'color', color: '#101010' },
  },
  'frame.aspectRatio': {
    topic: 'frame',
    description: 'Set output canvas aspect ratio.',
    schema: z.strictObject({ ratio: z.enum(['16:9', '9:16']) }),
    example: { ratio: '9:16' },
  },
  'camera.visibility': {
    topic: 'frame',
    description: 'Show or hide the recorded webcam.',
    schema: z.strictObject({ visible: z.boolean() }),
    example: { visible: true },
  },
  'camera.layout': {
    topic: 'frame',
    description: 'Set webcam overlay, side-by-side, or portrait vertical placement and crop/layout.',
    schema: z.strictObject({ layout: webcamLayout }),
    example: { layout: { mode: 'side-by-side', side: 'right', webcamWidthPercent: 30 } },
  },
  'camera.position': {
    topic: 'frame',
    description: 'Set webcam overlay anchor.',
    schema: z.strictObject({ position: webcamPosition }),
    example: { position: { pos: 'bottom-right' } },
  },
  'camera.style': {
    topic: 'frame',
    description: 'Set webcam crop, shape, size, border, mirror, smart position and shadow.',
    schema: z.strictObject({ styles: webcamStyles }),
    example: { styles: { shape: 'circle', isFlipped: true } },
  },
  'cursor.style': {
    topic: 'frame',
    description: 'Set cursor visibility, shadow, click ripple and click scaling.',
    schema: z.strictObject({
      styles: z.strictObject({
        showCursor: z.boolean().optional(),
        shadowBlur: nonNegative.optional(),
        shadowOffsetX: z.number().finite().optional(),
        shadowOffsetY: z.number().finite().optional(),
        shadowColor: z.string().optional(),
        clickRippleEffect: z.boolean().optional(),
        clickRippleColor: z.string().optional(),
        clickRippleSize: positive.optional(),
        clickRippleDuration: positive.optional(),
        clickScaleEffect: z.boolean().optional(),
        clickScaleAmount: nonNegative.optional(),
        clickScaleDuration: positive.optional(),
        clickScaleEasing: z.string().optional(),
      }),
    }),
    example: { styles: { clickRippleEffect: true, clickRippleDuration: 0.4 } },
  },
  'cursor.configure': {
    topic: 'frame',
    description:
      'List available cursor themes or set theme/post-processing scale. Customization requires Windows or macOS; omitted fields retain current values.',
    schema: z.strictObject({
      theme: id.optional(),
      scale: z.union([z.literal(1), z.literal(1.5), z.literal(2), z.literal(3)]).optional(),
    }),
    example: { scale: 2 },
    effects:
      'Rebuilds native cursor bitmaps and persists theme/scale in app settings; does not change the source recording.',
  },
  'audio.microphone': {
    topic: 'audio',
    description:
      'Set recorded microphone gain or mute. Gain is linear 0–150%; values above 100% engage the app soft limiter.',
    schema: z.strictObject({ volume: nonNegative.max(1.5).optional(), muted: z.boolean().optional() }),
    example: { volume: 1.1, muted: false },
  },
  'audio.voiceCleanup': {
    topic: 'audio',
    description: 'Apply an offline microphone cleanup preset and optional low-rumble reduction.',
    schema: z.strictObject({
      preset: z.enum(['off', 'light', 'medium']).default('off'),
      reduceRumble: z.boolean().default(false),
    }),
    example: { preset: 'light', reduceRumble: true },
    effects: 'Updates the microphone cleanup settings used by the preview and export. The original source remains available.',
  },
  'audio.system': {
    topic: 'audio',
    description: 'Set computer-audio gain or mute independently of microphone.',
    schema: z.strictObject({ volume: nonNegative.max(1.5).optional(), muted: z.boolean().optional() }),
    example: { volume: 0.85, muted: false },
  },
  'audio.offset': {
    topic: 'audio',
    description:
      'Set source sync offset in milliseconds. Recording/computer positive delays; webcam positive advances.',
    schema: z.strictObject({
      source: z.enum(['recording', 'systemAudio', 'webcam']),
      offsetMs: z.number().finite().min(-10000).max(10000),
    }),
    example: { source: 'webcam', offsetMs: 120 },
  },
  'audio.previewSilence': {
    topic: 'audio',
    description: 'Analyze recorded audio and return proposed cut ranges without changing the timeline.',
    schema: z.strictObject({
      source: z.enum(['recording', 'systemAudio']).default('recording'),
      thresholdDb: z.number().finite().min(-80).max(-10).default(-35),
      minimumSilenceSeconds: z.number().finite().min(0.1).max(30).default(0.5),
      paddingSeconds: z.number().finite().min(0).max(1).default(0.12),
    }),
    example: { source: 'recording', thresholdDb: -35, minimumSilenceSeconds: 0.5, paddingSeconds: 0.12 },
    longRunning: true,
  },
  'audio.removeSilence': {
    topic: 'audio',
    description:
      'Detect quiet sections in recorded microphone or computer audio and create native Content Root cut regions.',
    schema: z.strictObject({
      source: z.enum(['recording', 'systemAudio']).default('recording'),
      thresholdDb: z.number().finite().min(-80).max(-10).default(-35),
      minimumSilenceSeconds: z.number().finite().min(0.1).max(30).default(0.5),
      paddingSeconds: z.number().finite().min(0).max(1).default(0.12),
    }),
    example: { source: 'recording', thresholdDb: -35, minimumSilenceSeconds: 0.5, paddingSeconds: 0.12 },
    effects:
      'Maps source silence to composition time using capture offsets and Take Mode sessionAudioStart, keeps the requested padding, avoids existing cuts, and groups new cuts into one undo step.',
    longRunning: true,
  },
  'audio.import': {
    topic: 'audio',
    description: 'Copy an audio file into application-owned media storage and set it as the project media-audio asset.',
    schema: z.strictObject({ path: z.string().min(1) }),
    example: { path: 'C:/Media/music.wav' },
    longRunning: true,
  },
  'audio.clear': {
    topic: 'audio',
    description: 'Clear the single media-audio asset.',
    schema: z.strictObject({}),
    example: {},
  },
  'monitor.import': {
    topic: 'monitors',
    description:
      'Import/copy an image or video into app media storage as a monitor asset; optionally prepare video for take seeking.',
    schema: z.strictObject({
      path: z.string().min(1),
      kind: z.enum(['image', 'video']),
      prepareForTake: z.boolean().default(false),
    }),
    example: { path: 'C:/Media/demo.mp4', kind: 'video', prepareForTake: true },
    longRunning: true,
  },
  'monitor.addInstance': {
    topic: 'monitors',
    description:
      'Place one monitor asset on the active timeline; its placement is an instance separate from its media asset.',
    schema: z.strictObject({ monitorId: id, startTime: nonNegative.optional(), laneId: id.optional() }),
    example: { monitorId: 'floating-monitor-123', startTime: 9 },
  },
  'monitor.update': {
    topic: 'monitors',
    description:
      'Update an asset definition; x/y/width/height are normalized canvas fractions (0–1), times are seconds.',
    schema: z.strictObject({
      id,
      updates: z.strictObject({
        name: z.string().optional(),
        x: unitFraction.optional(),
        y: unitFraction.optional(),
        width: z.number().finite().min(0.1).max(1).optional(),
        height: z.number().finite().min(0.1).max(1).optional(),
        duration: positive.optional(),
        timelineStart: nonNegative.optional(),
        timelineDuration: nonNegative.optional(),
      }),
    }),
    example: { id: 'floating-monitor-123', updates: { width: 0.5, height: 0.3, x: 0.25, y: 0.2 } },
  },
  'monitor.remove': {
    topic: 'monitors',
    description: 'Remove a monitor asset and its references from the project.',
    schema: z.strictObject({ id }),
    example: { id: 'floating-monitor-123' },
  },
  'monitor.edit.begin': {
    topic: 'monitors',
    description: 'Switch the active working timeline to an editable monitor copy.',
    schema: z.strictObject({ id }),
    example: { id: 'floating-monitor-123' },
    effects:
      'First edit clones the original as <name> Edit and retargets existing instances. Re-edit reuses that copy.',
  },
  'monitor.edit.finish': {
    topic: 'monitors',
    description: 'Save the active nested monitor timeline into its copy and restore the main project context.',
    schema: z.strictObject({}),
    example: {},
  },
  'preset.list': {
    topic: 'frame',
    description: 'List named presets and the active preset ID.',
    schema: z.strictObject({}),
    example: {},
  },
  'preset.apply': {
    topic: 'frame',
    description: 'Apply a saved preset; regions on existing timeline remain independent.',
    schema: z.strictObject({ id }),
    example: { id: 'preset-123' },
  },
  'preset.save': {
    topic: 'frame',
    description: 'Save current output frame and camera style as a new named preset.',
    schema: z.strictObject({ name: z.string().min(1) }),
    example: { name: 'Portrait tutorial' },
  },
  'preset.rename': {
    topic: 'frame',
    description: 'Rename a preset.',
    schema: z.strictObject({ id, name: z.string().min(1) }),
    example: { id: 'preset-123', name: 'Dark portrait' },
  },
  'preset.reset': {
    topic: 'frame',
    description: 'Reset a preset to its built-in defaults.',
    schema: z.strictObject({ id }),
    example: { id: 'preset-123' },
  },
  'preset.delete': {
    topic: 'frame',
    description: 'Delete a preset.',
    schema: z.strictObject({ id }),
    example: { id: 'preset-123' },
  },
  'export.start': {
    topic: 'export',
    description:
      'Render active project locally with provided settings and explicit output path.',
    schema: z.strictObject({ settings: exportSettings, outputPath: z.string().min(1) }),
    example: {
      settings: { format: 'mp4', resolution: '1080p', fps: 30, quality: 'high', adaptiveRender: true },
      outputPath: 'C:/Projects/Tutorial.mp4',
    },
    longRunning: true,
  },
  'export.cancel': {
    topic: 'export',
    description: 'Cancel the current video export.',
    schema: z.strictObject({}),
    example: {},
  },
}

export const MCP_STATE_SECTIONS = [
  'summary',
  'project',
  'takes',
  'timeline',
  'regions',
  'media',
  'monitors',
  'appearance',
  'audio',
  'jobs',
] as const

export const MCP_TOOL_SCHEMAS = {
  help: z.strictObject({ topic: z.string().optional(), operation: z.string().optional() }),
  state: z.strictObject({
    section: z.enum(MCP_STATE_SECTIONS).default('summary'),
    id: z.string().optional(),
    offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(100).default(25),
  }),
  command: z.strictObject({
    operation: id,
    contextId: id.optional(),
    args: z.strictObject({}).passthrough().default({}),
  }),
  preview: z.strictObject({ contextId: id.optional(), time: nonNegative.optional() }),
}

export function describeOperation(operation: string): Record<string, unknown> {
  const definition = MCP_OPERATIONS[operation]
  if (!definition)
    throw new Error(`Unknown editor operation "${operation}". Call editor_help to list supported operations.`)
  const inputSchema = z.toJSONSchema(definition.schema) as Record<string, unknown>
  const properties =
    inputSchema.properties && typeof inputSchema.properties === 'object'
      ? (inputSchema.properties as Record<string, unknown>)
      : {}
  const requiredFields = new Set(Array.isArray(inputSchema.required) ? (inputSchema.required as string[]) : [])
  return {
    operation,
    topic: definition.topic,
    description: definition.description,
    preconditions: [
      'A project must be open except for project.list, project.open, project.openVideo and job.cancel.',
      'Editing commands require the exact contextId currently returned by editor_state.',
      ...(operation.startsWith('take.')
        ? [
            'Use the main project timeline; enable Take Mode before take edits. take.mode and take.initialize may run while it is disabled.',
            'Native minimum take length is 0.1 seconds. Source windows clamp to real media duration; transitions clamp to half the shorter adjacent take.',
          ]
        : []),
      ...(operation.startsWith('region.') && operation !== 'region.selectZooms' && operation !== 'region.applyAnimationToSelected'
        ? [
            'Existing-region edits need a valid region ID. Native lane, duration, and source constraints apply; minimum region duration is 0.1 seconds.',
            'Temporal-properties and change-sound regions are only available in the main project; nested monitor timelines do not support them.',
          ]
        : []),
      ...(operation === 'region.applyAnimationToSelected'
        ? ['Select zoom regions in the active timeline before applying changes.']
        : []),
      ...(operation === 'typingZoom.configure' ? ['Main project context is active.'] : []),
      ...(operation === 'monitor.edit.begin'
        ? ['The monitor asset exists; finish the currently active monitor edit before opening another.']
        : []),
      ...(operation === 'monitor.edit.finish' ? ['A monitor timeline is currently active.'] : []),
      ...(operation === 'export.start'
        ? [
            'Main project context is active and outputPath is writable.',
          ]
        : []),
    ],
    fields: Object.fromEntries(
      Object.entries(properties).map(([name, value]) => [name, documentField(name, value, requiredFields.has(name))]),
    ),
    inputSchema,
    ...(operation === 'region.add' || operation === 'region.update'
      ? {
          regionPropertiesByType: Object.fromEntries(
            Object.entries(regionPropertySchemas).map(([type, schema]) => [type, z.toJSONSchema(schema)]),
          ),
          regionFieldGuideByType: Object.fromEntries(
            Object.entries(regionPropertySchemas).map(([type, schema]) => {
              const json = z.toJSONSchema(schema) as { properties?: Record<string, unknown> }
              return [
                type,
                Object.fromEntries(
                  Object.entries(json.properties || {}).map(([key, value]) => [key, documentField(key, value, false)]),
                ),
              ]
            }),
          ),
          ...(operation === 'region.add'
            ? {
                creationDefaults: regionCreationDefaults,
                placementDefaults:
                  'Omitted startTime uses the current playhead. Regular regions use the selected regular lane or fallback lane; the native action may create a lane to avoid overlaps. Durations clamp to the timeline/source bounds.',
              }
            : {}),
        }
      : {}),
    example: definition.example,
    effects:
      definition.effects ||
      'Applies the matching native editor action. The result contains effective values after editor normalization.',
    errors: [
      'Invalid arguments include a field path and expected schema.',
      'Missing IDs, incompatible active context, invalid source media, editor constraints, and failed imports/saves/exports are returned as errors; they never return success.',
    ],
    ...(['playback', 'timeline', 'takes', 'regions', 'audio', 'monitors'].includes(definition.topic)
      ? {
          timeCoordinates:
            'Source time, composition time and output time differ; consult the overview before combining values.',
        }
      : {}),
    longRunning: definition.longRunning || false,
  }
}

export function getMcpHelp(topic?: string, operation?: string): Record<string, unknown> {
  if (operation) return describeOperation(operation)
  if (topic && !(topic in MCP_TOPICS))
    throw new Error(`Unknown help topic "${topic}". Topics: ${Object.keys(MCP_TOPICS).join(', ')}.`)
  const topics = topic ? [topic] : Object.keys(MCP_TOPICS)
  return {
    workflow:
      'Call editor_state → editor_help({operation}) → editor_command → editor_state. Call editor_preview when visual confirmation helps.',
    overview:
      'Every edit targets the active context returned by editor_state. Context IDs are "main" or "monitor:<id>"; include the exact ID with commands. Monitor timelines are isolated and nested; use monitor.edit.begin/finish to switch. Read the operation schema and effects before editing.',
    concepts: [
      'Three clocks: source seconds are raw recording/media; composition seconds are the ordered Take Mode timeline; output seconds are post-cut and post-speed render time. Positions after takes are derived; do not send destination starts.',
      'A cut suppresses its source/composition interval during playback and export. Zoom, speed and overlay regions remain authored in state but have no visible/output frames in the cut. Trim changes a take boundary/source window. Deleting a take ripples the EDL.',
      'timeline.zoom sets viewport scale from 1× to 100× by 0.5. A zoom region changes the rendered video; zoomLevel is 1–3×, targetX/targetY are centered normalized offsets from -0.5 to +0.5 (0,0 is frame center).',
      'A monitor asset owns source media and its optional editable nested timeline. A monitor region is a timeline instance with placement, sourceStart, crop and effects. First edit creates/reuses an <name> Edit copy and moves instances to that copy.',
      'Lane order defines stacking/precedence (upper lane wins). The locked Content Root lane owns cuts and change-sound only. Native create/update actions preserve these rules.',
      'Recording and computer-audio volume use linear gain 0–150%; 100–150% invokes the soft limiter. Media audio and per-region volume use 0–100%. Recording and computer positive offsets delay audio; positive webcam offset advances webcam; range ±10,000 ms.',
      'Monitor nested edits are saved on monitor.edit.finish. Media imports are copied into application-owned storage. Updating a background image path requires a copied/imported media URL.',
    ],
    topics: Object.fromEntries(
      topics.map((key) => [
        key,
        {
          description: MCP_TOPICS[key],
          operations: Object.entries(MCP_OPERATIONS)
            .filter(([, value]) => value.topic === key)
            .map(([name, value]) => ({ name, description: value.description })),
          ...(topic
            ? {
                details: Object.fromEntries(
                  Object.entries(MCP_OPERATIONS)
                    .filter(([, value]) => value.topic === key)
                    .map(([name]) => [name, describeOperation(name)]),
                ),
              }
            : {}),
        },
      ]),
    ),
  }
}

export const describeMcpRegion = (region: TimelineRegion) =>
  region.type === 'zoom' ? { ...region, origin: getZoomOrigin(region) } : region

export const getTypingZoomSettings = (state: EditorState) => ({
  enabled: state.typingZoomEnabled,
  mergeGapSeconds: state.typingZoomMergeGapSeconds,
  followStyle: state.typingZoomFollowStyle,
})

export function selectEditorState(
  state: EditorState,
  input: z.infer<typeof MCP_TOOL_SCHEMAS.state>,
  selectedZoomRegionIds: readonly string[] = [],
) {
  const { section, id: requestedId, offset, limit } = input
  const contextId = state.assetTimelineEditing ? `monitor:${state.assetTimelineEditing.monitorId}` : 'main'
  const regionMap = Object.fromEntries([
    ...Object.entries(state.zoomRegions).map(([id, region]) => [id, describeMcpRegion(region)]),
    ...Object.entries(state.cutRegions),
    ...Object.entries(state.speedRegions),
    ...Object.entries(state.blurRegions),
    ...Object.entries(state.swapRegions),
    ...Object.entries(state.temporalPropertiesRegions),
    ...Object.entries(state.mediaAudioRegions),
    ...Object.entries(state.changeSoundRegions),
    ...Object.entries(state.floatingMonitorRegions),
    ...Object.entries(state.textRegions),
    ...Object.entries(state.freezeFrameRegions),
  ]) as Record<string, TimelineRegion>
  const source = (() => {
    switch (section) {
      case 'project':
        return {
          videoPath: state.videoPath,
          originalProjectPath: state.originalProjectPath,
          duration: state.duration,
          sourceDuration: state.sourceDuration,
          takeModeEnabled: state.takeModeEnabled,
          videoDimensions: state.videoDimensions,
          aspectRatio: state.aspectRatio,
        }
      case 'takes':
        return positionTakes(state.takes, state.takeTransitions).map(
          ({ take, start, end, transitionIn, transitionInDuration }) => ({
            ...take,
            compositionStart: start,
            compositionEnd: end,
            transitionIn: transitionIn ?? null,
            transitionInDuration,
          }),
        )
      case 'timeline':
        return {
          time: state.currentTime,
          duration: state.duration,
          timelineZoom: state.timelineZoom,
          lanes: state.timelineLanes,
          selectedTakeId: state.selectedTakeId,
          selectedRegionId: state.selectedRegionId,
          selectedZoomRegionIds,
        }
      case 'regions':
        return regionMap
      case 'media':
        return {
          audio: state.mediaAudioClip,
          microphone: { path: state.audioPath, volume: state.volume, muted: state.isMuted },
          systemAudio: { path: state.systemAudioPath, volume: state.systemAudioVolume, muted: state.systemAudioMuted },
          webcamPath: state.webcamVideoPath,
        }
      case 'monitors':
        return Object.fromEntries(
          Object.entries(state.floatingMonitors).map(([monitorId, monitor]) => [
            monitorId,
            state.assetTimelineEditing?.monitorId === monitorId
              ? {
                  ...monitor,
                  timeline: {
                    duration: state.duration,
                    videoDimensions: state.videoDimensions,
                    frameStyles: state.frameStyles,
                    aspectRatio: state.aspectRatio,
                    timelineLanes: state.timelineLanes,
                    zoomRegions: state.zoomRegions,
                    cutRegions: state.cutRegions,
                    speedRegions: state.speedRegions,
                    blurRegions: state.blurRegions,
                    swapRegions: state.swapRegions,
                    temporalPropertiesRegions: state.temporalPropertiesRegions,
                    floatingMonitorRegions: state.floatingMonitorRegions,
                    mediaAudioClip: state.mediaAudioClip,
                    mediaAudioRegions: state.mediaAudioRegions,
                    blurDefaults: state.assetTimelineEditing.blurDefaults,
                    swapDefaults: state.assetTimelineEditing.swapDefaults,
                    cursorStyles: state.cursorStyles,
                    selectedRegionId: state.selectedRegionId,
                  },
                }
              : monitor,
          ]),
        )
      case 'appearance':
        return {
          frameStyles: state.frameStyles,
          aspectRatio: state.aspectRatio,
          camera: {
            visible: state.isWebcamVisible,
            layout: state.webcamLayout,
            position: state.webcamPosition,
            styles: state.webcamStyles,
          },
          cursor: state.cursorStyles,
          typingZoom: getTypingZoomSettings(state),
          presets: { activeId: state.activePresetId, items: state.presets },
        }
      case 'audio':
        return {
          microphone: {
            volume: state.volume,
            muted: state.isMuted,
            offsetMs: state.recordingSyncOffsetMs,
            cleanup: { preset: state.voiceCleanupPreset, reduceRumble: state.voiceCleanupRumbleReduction },
          },
          systemAudio: {
            path: state.systemAudioPath,
            volume: state.systemAudioVolume,
            muted: state.systemAudioMuted,
            offsetMs: state.systemAudioSyncOffsetMs,
          },
          webcamOffsetMs: state.webcamSyncOffsetMs,
          captureSourceOffsetsMs: state.captureSourceOffsetsMs,
          media: state.mediaAudioClip,
          regions: { media: state.mediaAudioRegions, changeSound: state.changeSoundRegions },
        }
      case 'summary':
      case 'jobs':
        return null
    }
  })()
  const current = requestedId
    ? Array.isArray(source)
      ? (source.find((item) => item && typeof item === 'object' && 'id' in item && item.id === requestedId) ?? null)
      : source && typeof source === 'object'
        ? ((source as Record<string, unknown>)[requestedId] ?? null)
        : null
    : null
  const collection = Array.isArray(source)
    ? source
    : source && typeof source === 'object' && ['regions', 'monitors'].includes(section)
      ? Object.entries(source).map(([key, value]) => ({ id: key, ...(value as object) }))
      : null
  const page = collection ? collection.slice(offset, offset + limit) : source
  return {
    contextId,
    context: state.assetTimelineEditing
      ? { kind: 'monitor', id: state.assetTimelineEditing.monitorId }
      : { kind: 'main' },
    section,
    data: requestedId ? current : page,
    ...(section === 'takes'
      ? {
          timeline: {
            takeModeEnabled: state.takeModeEnabled,
            sourceDurationSeconds: state.sourceDuration,
            compositionDurationSeconds: state.duration,
            transitions: state.takeTransitions,
          },
        }
      : {}),
    ...(collection
      ? {
          page: {
            offset,
            limit,
            total: collection.length,
            nextOffset: offset + limit < collection.length ? offset + limit : null,
          },
        }
      : {}),
    ...(section === 'summary'
      ? {
          summary: {
            projectOpen: Boolean(state.videoPath),
            durationSeconds: state.duration,
            sourceDurationSeconds: state.sourceDuration,
            takeModeEnabled: state.takeModeEnabled,
            takeCount: state.takes.length,
            laneCount: state.timelineLanes.length,
            regionCounts: {
              zoom: Object.keys(state.zoomRegions).length,
              cut: Object.keys(state.cutRegions).length,
              speed: Object.keys(state.speedRegions).length,
              blur: Object.keys(state.blurRegions).length,
              swap: Object.keys(state.swapRegions).length,
              temporalProperties: Object.keys(state.temporalPropertiesRegions).length,
              mediaAudio: Object.keys(state.mediaAudioRegions).length,
              changeSound: Object.keys(state.changeSoundRegions).length,
              monitors: Object.keys(state.floatingMonitorRegions).length,
            },
            monitorAssetCount: Object.keys(state.floatingMonitors).length,
            currentTime: state.currentTime,
            isPlaying: state.isPlaying,
            assetTimelineEditing: state.assetTimelineEditing
              ? { monitorId: state.assetTimelineEditing.monitorId }
              : null,
          },
        }
      : {}),
  }
}

export function parseRegionUpdates(type: string, value: unknown): Record<string, unknown> {
  const schema = regionPropertySchemas[type]
  if (!schema) throw new Error(`Unsupported region type "${type}".`)
  return schema.parse(value) as Record<string, unknown>
}

export function parseOperationArgs(operation: string, value: unknown): Record<string, unknown> {
  const definition = MCP_OPERATIONS[operation]
  if (!definition)
    throw new Error(`Unknown editor operation "${operation}". Call editor_help to list supported operations.`)
  return definition.schema.parse(value) as Record<string, unknown>
}
