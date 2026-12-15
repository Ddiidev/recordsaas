import { drawTakeTransition } from '../../lib/take-transitions'
import React, { useEffect, useLayoutEffect, useRef, memo, useState, useCallback, useMemo } from 'react'
import { useEditorStore } from '../../store/editorStore'
import {
  ExitFullscreenIcon,
  FullscreenIcon,
  IconShell,
  Movie,
  PlayerPlay,
  PlayerTrackPrev as RewindIcon,
  PlayerPause,
  PlayerSkipBack,
  PlayerSkipForward,
} from '@icons'
import { useShallow } from 'zustand/react/shallow'
import { formatTime } from '../../lib/utils'
import { audioVolumeSettingToGain } from '../../lib/audio-volume'
import { resumePreviewAudioContextFor, setPreviewAudioPlaybackBlocked, setPreviewAudioVolume } from '../../lib/preview-audio'
import { calcRealDuration } from '../../lib/real-duration'
import { Slider } from '../ui/slider'
import { Button } from '../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import type { AspectRatio } from '../../types'
import { SimpleTooltip } from '../ui/tooltip'
import { drawScene } from '../../lib/renderer'
import { drawTimelineText } from '../../lib/timeline-text'
import { applyFreezeFrameLayers, getFreezeFrameRegion, getFreezeFrameSource, getFreezeFrameTime } from '../../lib/freeze-frame'
import { PreviewFreezeFrames } from '../../lib/preview-freeze-frame'
import { preparePersonSegmentation } from '../../lib/webcam-segmentation'
import { cn } from '../../lib/utils'
import { toMediaUrl } from '../../lib/media-url'
import { getTopActiveRegionAtTime, getTopRegionByPredicate, isRegionActiveAtTime } from '../../lib/timeline-lanes'
import { BlurOverlayEditor } from './preview/BlurOverlayEditor'
import { FloatingMonitorOverlayEditor } from './preview/FloatingMonitorOverlayEditor'
import { TextOverlayEditor } from './preview/TextOverlayEditor'
import type { Background, ChangeSoundSourceKey, FloatingMonitor, FloatingMonitorRegion } from '../../types'
import {
  getTakeScopedZoomRegions,
  mapCompositionTimeToTake,
  mapTakeMetadataToComposition,
  positionTakes,
} from '../../lib/takes'

const PLAYBACK_UI_SYNC_INTERVAL_MS = 200
const WEBCAM_PLAYBACK_RESYNC_DRIFT_SECS = 0.12
const WEBCAM_SCRUB_RESYNC_DRIFT_SECS = 0.02
const AUDIO_PLAYBACK_RESYNC_DRIFT_SECS = 0.1
const AUDIO_START_RESYNC_DRIFT_SECS = 0.02
const AUDIO_PLAYBACK_DEADBAND_SECS = 0.008
const AUDIO_MAX_RATE_CORRECTION = 0.06
const AUDIO_CORRECTION_WINDOW_SECS = 0.5
const AUDIO_START_WAIT_MS = 160
const AUDIO_START_PROGRESS_SECS = 0.025

type ResolvedAudioPlayback = {
  isActive: boolean
  sourceTime: number
  volumeMultiplier: number
}

type FloatingMonitorSourceInstance = {
  sourceKey: string
  monitor: FloatingMonitor
  region: FloatingMonitorRegion
  sourceTime: number
}

type PendingMediaSeek = {
  targetTime: number
  maxDrift: number
}

function AspectRatioControl() {
  const aspectRatio = useEditorStore((state) => state.aspectRatio)
  const setAspectRatio = useEditorStore((state) => state.setAspectRatio)
  return (
    <div className="w-24 shrink-0">
      <Select value={aspectRatio} onValueChange={(value) => setAspectRatio(value as AspectRatio)}>
        <SelectTrigger aria-label="Video aspect ratio" variant="minimal">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="16:9">16:9</SelectItem>
          <SelectItem value="9:16">9:16</SelectItem>
          {aspectRatio !== '16:9' && aspectRatio !== '9:16' && <SelectItem value={aspectRatio} disabled>{aspectRatio}</SelectItem>}
        </SelectContent>
      </Select>
    </div>
  )
}

const pendingMediaSeekTargets = new WeakMap<HTMLMediaElement, PendingMediaSeek>()
const mediaSeekListenerAttached = new WeakSet<HTMLMediaElement>()

const queueMediaSeek = (element: HTMLMediaElement, targetTime: number, maxDrift: number) => {
  if (element.readyState === HTMLMediaElement.HAVE_NOTHING) return
  if (!pendingMediaSeekTargets.has(element) && Math.abs(element.currentTime - targetTime) <= maxDrift) {
    return
  }

  pendingMediaSeekTargets.set(element, { targetTime, maxDrift })
  if (mediaSeekListenerAttached.has(element)) return

  const drainMediaSeek = () => {
    const pendingSeek = pendingMediaSeekTargets.get(element)
    if (!pendingSeek) return
    if (!element.seeking && Math.abs(element.currentTime - pendingSeek.targetTime) <= pendingSeek.maxDrift) {
      pendingMediaSeekTargets.delete(element)
      return
    }

    let fallbackTimer: number | null = null
    const clearSeekListener = () => {
      element.removeEventListener('seeked', handleSeeked)
      element.removeEventListener('error', handleSeekFailure)
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer)
      mediaSeekListenerAttached.delete(element)
    }
    const handleSeeked = () => {
      clearSeekListener()
      drainMediaSeek()
    }
    const handleSeekFailure = () => {
      clearSeekListener()
      pendingMediaSeekTargets.delete(element)
    }
    mediaSeekListenerAttached.add(element)
    element.addEventListener('seeked', handleSeeked)
    element.addEventListener('error', handleSeekFailure, { once: true })
    fallbackTimer = window.setTimeout(handleSeekFailure, 1500)
    if (element.seeking) return

    try {
      pendingMediaSeekTargets.delete(element)
      element.currentTime = pendingSeek.targetTime
    } catch {
      handleSeekFailure()
    }
  }

  drainMediaSeek()
}

const collectFloatingMonitorSourceInstances = (
  regions: Record<string, FloatingMonitorRegion>,
  monitors: Record<string, FloatingMonitor>,
  playbackTime: number | null,
  ancestry = new Set<string>(),
  sourcePath = 'main',
): FloatingMonitorSourceInstance[] =>
  Object.values(regions).flatMap((region) => {
    const monitor = monitors[region.monitorId]
    if (!monitor || ancestry.has(monitor.id)) return []
    if (
      playbackTime !== null &&
      (playbackTime < region.startTime || playbackTime >= region.startTime + region.duration)
    ) {
      return []
    }
    const sourceKey = `${sourcePath}/${region.id}`
    const sourceTime = playbackTime === null ? 0 : Math.max(0, region.sourceStart + playbackTime - region.startTime)
    const nestedAncestry = new Set(ancestry)
    nestedAncestry.add(monitor.id)
    return [
      { sourceKey, monitor, region, sourceTime },
      ...(monitor.timeline
        ? collectFloatingMonitorSourceInstances(
            monitor.timeline.floatingMonitorRegions,
            monitors,
            playbackTime === null ? null : sourceTime,
            nestedAncestry,
            sourceKey,
          )
        : []),
    ]
  })

const syncResolvedAudioElement = (
  element: HTMLAudioElement | null,
  resolved: ResolvedAudioPlayback,
  nextVolume: number,
  playbackRate: number,
  shouldPlay: boolean,
  maxDrift: number,
  timeOffsetSec = 0,
  limitPeaks = false,
) => {
  if (!element) return

  const targetTime = resolved.sourceTime + timeOffsetSec
  if (!resolved.isActive || targetTime < 0) {
    requestMediaPlayback(element, false)
    queueMediaSeek(element, 0, 0.001)
    return
  }
  if (targetTime >= element.duration || (element.ended && targetTime >= element.currentTime)) {
    requestMediaPlayback(element, false)
    return
  }

  const drift = targetTime - element.currentTime
  const isRunning = shouldPlay && !element.paused
  const seekThreshold = isRunning ? maxDrift : Math.min(maxDrift, AUDIO_START_RESYNC_DRIFT_SECS)
  let targetRate = playbackRate
  if (Math.abs(drift) > seekThreshold) {
    queueMediaSeek(element, targetTime, seekThreshold)
  } else if (isRunning && !element.seeking && Math.abs(drift) > AUDIO_PLAYBACK_DEADBAND_SECS) {
    // Close small clock differences without interrupting the decoded audio.
    const adjustment = drift / (AUDIO_CORRECTION_WINDOW_SECS * playbackRate)
    targetRate *= 1 + Math.max(-AUDIO_MAX_RATE_CORRECTION, Math.min(AUDIO_MAX_RATE_CORRECTION, adjustment))
  }
  setPreviewAudioVolume(element, nextVolume, limitPeaks)
  if (element.playbackRate !== targetRate) element.playbackRate = targetRate

  requestMediaPlayback(element, shouldPlay)
}

const pendingMediaPlayRequests = new WeakSet<HTMLMediaElement>()
const requestedMediaPlayback = new WeakMap<HTMLMediaElement, boolean>()
const interruptedMediaPlayRetries = new WeakMap<HTMLMediaElement, number>()
const reportedMediaPlaybackFailures = new WeakMap<HTMLMediaElement, string>()

const isExpectedPlayInterruption = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'AbortError'

const reportMediaPlaybackFailure = (element: HTMLMediaElement, error: unknown) => {
  if (isExpectedPlayInterruption(error)) return

  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  if (reportedMediaPlaybackFailures.get(element) === detail) return
  reportedMediaPlaybackFailures.set(element, detail)
  console.error(`[Preview] Media playback failed: ${detail}`)
}

const requestMediaPlayback = (element: HTMLMediaElement | null, shouldPlay: boolean) => {
  if (!element) return

  const canPlay = shouldPlay && !useEditorStore.getState().isPlaybackBlocked
  requestedMediaPlayback.set(element, canPlay)
  if (!canPlay) {
    interruptedMediaPlayRetries.delete(element)
    element.pause()
    return
  }
  resumePreviewAudioContextFor(element)
  if (!element.paused || pendingMediaPlayRequests.has(element)) return

  pendingMediaPlayRequests.add(element)
  let wasInterrupted = false
  let didFailToPlay = false
  let playRequest: Promise<void>
  try {
    playRequest = element.play()
  } catch (error) {
    pendingMediaPlayRequests.delete(element)
    reportMediaPlaybackFailure(element, error)
    return
  }
  void playRequest
    .catch((error: unknown) => {
      wasInterrupted = isExpectedPlayInterruption(error)
      didFailToPlay = !wasInterrupted
      reportMediaPlaybackFailure(element, error)
    })
    .finally(() => {
      pendingMediaPlayRequests.delete(element)
      if (!wasInterrupted) {
        interruptedMediaPlayRetries.delete(element)
        if (!didFailToPlay) reportedMediaPlaybackFailures.delete(element)
        return
      }

      const retryCount = interruptedMediaPlayRetries.get(element) ?? 0
      if (requestedMediaPlayback.get(element) && element.paused && retryCount < 1) {
        interruptedMediaPlayRetries.set(element, retryCount + 1)
        window.requestAnimationFrame(() => requestMediaPlayback(element, requestedMediaPlayback.get(element) === true))
      }
    })
}

const describeMediaError = (element: HTMLMediaElement | null): string => {
  const error = element?.error
  if (!error) return 'code=unknown'
  return `code=${error.code} message=${error.message || 'unavailable'}`
}

export const Preview = memo(
  ({
    videoRef,
    onSeekFrame,
    isTimelineScrubbing,
    suspendRendering,
  }: {
    videoRef: React.RefObject<HTMLVideoElement>
    onSeekFrame: (direction: 'next' | 'prev') => void
    isTimelineScrubbing: boolean
    suspendRendering: boolean
  }) => {
    const {
      videoUrl,
      audioUrl,
      audioPath,
      systemAudioUrl,
      systemAudioVolume,
      systemAudioMuted,
      recordingSyncOffsetMs,
      systemAudioSyncOffsetMs,
      webcamSyncOffsetMs,
      captureSourceOffsetsMs,
      mediaAudioClip,
      mediaAudioRegions,
      floatingMonitors,
      floatingMonitorRegions,
      updateFloatingMonitor,
      assetTimelineEditing,
      changeSoundRegions,
      zoomRegions,
      typingZoomEnabled,
      typingZoomFollowStyle,
      cutRegions,
      speedRegions,
      blurRegions,
      textRegions,
      freezeFrameRegions,
      swapRegions,
      temporalPropertiesRegions,
      timelineLanes,
      selectedRegionId,
      webcamVideoUrl,
      duration,
      togglePlay,
      isPreviewFullScreen,
      togglePreviewFullScreen,
      frameStyles,
      isWebcamVisible,
      webcamLayout,
      webcamPosition,
      webcamStyles,
      cameraCompareMode,
      videoDimensions,
      canvasDimensions,
      volume,
      isMuted,
      voiceCleanupPreset,
      voiceCleanupRumbleReduction,
      voiceCleanupPreview,
      setVoiceCleanupPreviewStatus,
      setCurrentTime,
      setCurrentTimeThrottled,
      setSelectedRegionId,
      updateRegion,
      cursorStyles,
      cursorBitmapsToRender,
      takeModeEnabled,
      takes,
      takeTransitions,
      sourceDuration,
    } = useEditorStore(
      useShallow((state) => ({
        videoUrl: state.videoUrl,
        audioUrl: state.audioUrl,
        audioPath: state.audioPath,
        systemAudioUrl: state.systemAudioUrl,
        systemAudioVolume: state.systemAudioVolume,
        systemAudioMuted: state.systemAudioMuted,
        recordingSyncOffsetMs: state.recordingSyncOffsetMs,
        systemAudioSyncOffsetMs: state.systemAudioSyncOffsetMs,
        webcamSyncOffsetMs: state.webcamSyncOffsetMs,
        captureSourceOffsetsMs: state.captureSourceOffsetsMs,
        mediaAudioClip: state.mediaAudioClip,
        mediaAudioRegions: state.mediaAudioRegions,
        floatingMonitors: state.floatingMonitors,
        floatingMonitorRegions: state.floatingMonitorRegions,
        updateFloatingMonitor: state.updateFloatingMonitor,
        assetTimelineEditing: state.assetTimelineEditing,
        changeSoundRegions: state.changeSoundRegions,
        zoomRegions: state.zoomRegions,
        typingZoomEnabled: state.typingZoomEnabled,
        typingZoomFollowStyle: state.typingZoomFollowStyle,
        cutRegions: state.cutRegions,
        speedRegions: state.speedRegions,
        blurRegions: state.blurRegions,
        textRegions: state.textRegions,
        freezeFrameRegions: state.freezeFrameRegions,
        swapRegions: state.swapRegions,
        temporalPropertiesRegions: state.temporalPropertiesRegions,
        timelineLanes: state.timelineLanes,
        selectedRegionId: state.selectedRegionId,
        webcamVideoUrl: state.webcamVideoUrl,
        duration: state.duration,
        togglePlay: state.togglePlay,
        isPreviewFullScreen: state.isPreviewFullScreen,
        togglePreviewFullScreen: state.togglePreviewFullScreen,
        frameStyles: state.frameStyles,
        isWebcamVisible: state.isWebcamVisible,
        webcamLayout: state.webcamLayout,
        webcamPosition: state.webcamPosition,
        webcamStyles: state.webcamStyles,
        cameraCompareMode: state.cameraCompareMode,
        videoDimensions: state.videoDimensions,
        canvasDimensions: state.canvasDimensions,
        volume: state.volume,
        isMuted: state.isMuted,
        voiceCleanupPreset: state.voiceCleanupPreset,
        voiceCleanupRumbleReduction: state.voiceCleanupRumbleReduction,
        voiceCleanupPreview: state.voiceCleanupPreview,
        setVoiceCleanupPreviewStatus: state.setVoiceCleanupPreviewStatus,
        setCurrentTime: state.setCurrentTime,
        setCurrentTimeThrottled: state.setCurrentTimeThrottled,
        setSelectedRegionId: state.setSelectedRegionId,
        updateRegion: state.updateRegion,
        cursorStyles: state.cursorStyles,
        cursorBitmapsToRender: state.cursorBitmapsToRender,
        takeModeEnabled: state.takeModeEnabled,
        takes: state.takes,
        takeTransitions: state.takeTransitions,
        sourceDuration: state.sourceDuration,
      })),
    )

    const { setPlaying, setDuration, setVideoDimensions, setHasAudioTrack, setMediaAudioDuration } =
      useEditorStore.getState()
    const isPlaying = useEditorStore((state) => state.isPlaying)

    const realDuration = useMemo(
      () => calcRealDuration(duration, cutRegions, speedRegions),
      [duration, cutRegions, speedRegions],
    )
    const hasTakeSourceDuration = takeModeEnabled && sourceDuration > 0

    const captureSourceOffsetSeconds = useCallback(
      (source: 'screen' | 'webcam' | 'recording' | 'systemAudio') => {
        const value = captureSourceOffsetsMs?.[source]
        return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) / 1000 : 0
      },
      [captureSourceOffsetsMs],
    )
    const toScreenSourceTime = useCallback(
      (timelineTime: number) => Math.max(0, timelineTime + captureSourceOffsetSeconds('screen')),
      [captureSourceOffsetSeconds],
    )
    const toWebcamSourceTime = useCallback(
      (timelineTime: number) =>
        Math.max(0, timelineTime + captureSourceOffsetSeconds('webcam') + webcamSyncOffsetMs / 1000),
      [captureSourceOffsetSeconds, webcamSyncOffsetMs],
    )
    const toTimelineTime = useCallback(
      (screenSourceTime: number) => Math.max(0, screenSourceTime - captureSourceOffsetSeconds('screen')),
      [captureSourceOffsetSeconds],
    )

    const backgroundImageUrls = useMemo(() => {
      const backgrounds: Background[] = [
        frameStyles.background,
        ...Object.values(temporalPropertiesRegions).flatMap((region) =>
          region.target === 'main-screen' && region.mainScreen.background ? [region.mainScreen.background] : [],
        ),
      ]
      return [
        ...new Set(
          backgrounds.flatMap((background) =>
            (background.type === 'image' || background.type === 'wallpaper') && background.imageUrl
              ? [background.imageUrl]
              : [],
          ),
        ),
      ]
    }, [frameStyles.background, temporalPropertiesRegions])
    const [bgImages, setBgImages] = useState<Map<string, HTMLImageElement>>(() => new Map())
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const previewFreezeFrame = useMemo(() => new PreviewFreezeFrames(), [])
    const [freezeFrameFailed, setFreezeFrameFailed] = useState(false)
    const [personSegmentationFailed, setPersonSegmentationFailed] = useState(false)
    useEffect(() => () => previewFreezeFrame.clear(), [previewFreezeFrame])
    const previewStageRef = useRef<HTMLDivElement>(null)
    const transitionVideoRefs = useRef(new Map<string, HTMLVideoElement>())
    const webcamVideoRef = useRef<HTMLVideoElement>(null)
    const recordingAudioRef = useRef<HTMLAudioElement>(null)
    const [processedRecordingAudioUrl, setProcessedRecordingAudioUrl] = useState<string | null>(null)
    const systemAudioRef = useRef<HTMLAudioElement>(null)
    const mediaAudioRef = useRef<HTMLAudioElement>(null)
    const floatingMonitorVideoRefs = useRef(new Map<string, HTMLVideoElement>())
    const floatingMonitorImageRefs = useRef(new Map<string, HTMLImageElement>())
    const takeVideoRefs = useRef(new Map<string, HTMLVideoElement>())
    const takeCanvasARef = useRef<HTMLCanvasElement | null>(null)
    const takeCanvasBRef = useRef<HTMLCanvasElement | null>(null)
    const assetImageRef = useRef<HTMLImageElement>(null)
    const isEditingImageAsset = Boolean(
      assetTimelineEditing && floatingMonitors[assetTimelineEditing.monitorId]?.kind === 'image',
    )
    const currentTime = useEditorStore(
      (state) => state.currentTime,
      (previousTime, nextTime) => (isTimelineScrubbing && !isEditingImageAsset ? true : previousTime === nextTime),
    )
    const floatingMonitorSourceInstances = useMemo(
      () => collectFloatingMonitorSourceInstances(floatingMonitorRegions, floatingMonitors, null),
      [floatingMonitorRegions, floatingMonitors],
    )
    const importedTakeAssets = useMemo(
      () =>
        takes.flatMap((take) => {
          if (take.source.kind !== 'imported-video') return []
          const monitor = floatingMonitors[take.source.assetId]
          return monitor?.kind === 'video' ? [{ takeId: take.id, monitor }] : []
        }),
      [floatingMonitors, takes],
    )
    const cancelScheduledRenderRef = useRef<(() => void) | null>(null)
    const monitorRenderFrameRef = useRef<number | null>(null)
    const lastUiSyncAtRef = useRef(0)
    const takePlaybackFrameRef = useRef<number | null>(null)
    const [playbackUiTime, setPlaybackUiTime] = useState(0)
    const [previewStageSize, setPreviewStageSize] = useState({ width: 0, height: 0 })
    const hasSeparateAudioTracks = !!audioUrl || !!systemAudioUrl || !!mediaAudioClip?.url

    useEffect(() => {
      let cancelled = false
      if (!audioPath || (voiceCleanupPreset === 'off' && !voiceCleanupRumbleReduction)) {
        setProcessedRecordingAudioUrl(null)
        setVoiceCleanupPreviewStatus('idle')
        return
      }
      setProcessedRecordingAudioUrl(null)
      setVoiceCleanupPreviewStatus('processing')
      void window.electronAPI
        .processVoiceCleanup({ filePath: audioPath, preset: voiceCleanupPreset, reduceRumble: voiceCleanupRumbleReduction })
        .then(({ filePath }) => {
          if (cancelled) return
          setProcessedRecordingAudioUrl(toMediaUrl(filePath))
          setVoiceCleanupPreviewStatus('ready')
        })
        .catch((error) => {
          console.warn('[Preview] Failed to prepare voice cleanup preview:', error)
          if (!cancelled) setVoiceCleanupPreviewStatus('failed')
        })
      return () => {
        cancelled = true
      }
    }, [audioPath, voiceCleanupPreset, voiceCleanupRumbleReduction, setVoiceCleanupPreviewStatus])

    const shouldLimitPreviewAudio = (!isMuted && volume > 1) || (!systemAudioMuted && systemAudioVolume > 1)
    const previewRaster = useMemo(() => {
      const canonicalWidth = Math.max(1, canvasDimensions.width)
      const canonicalHeight = Math.max(1, canvasDimensions.height)
      const stageWidth = previewStageSize.width || canonicalWidth
      const stageHeight = previewStageSize.height || canonicalHeight
      const fitScale = Math.min(1, stageWidth / canonicalWidth, stageHeight / canonicalHeight)
      const cssWidth = Math.max(1, Math.floor(canonicalWidth * fitScale))
      const cssHeight = Math.max(1, Math.round((cssWidth * canonicalHeight) / canonicalWidth))
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5)

      return {
        cssWidth,
        cssHeight,
        width: Math.max(1, Math.min(canonicalWidth, Math.round(cssWidth * pixelRatio))),
        height: Math.max(1, Math.min(canonicalHeight, Math.round(cssHeight * pixelRatio))),
      }
    }, [canvasDimensions.height, canvasDimensions.width, previewStageSize.height, previewStageSize.width])

    const resolveChangeSoundForTime = useCallback(
      (sourceKey: ChangeSoundSourceKey, sourceAvailable: boolean, playbackTime: number) => {
        if (!sourceAvailable) {
          return { isActive: false, sourceTime: 0, volumeMultiplier: 0 }
        }

        const sourceRegions = Object.values(changeSoundRegions).filter((region) => region.sourceKey === sourceKey)
        const activeRegion = getTopActiveRegionAtTime(sourceRegions, playbackTime, timelineLanes)
        if (!activeRegion) {
          return { isActive: true, sourceTime: playbackTime, volumeMultiplier: 1 }
        }

        const localTime = Math.max(0, playbackTime - activeRegion.startTime)
        const safeDuration = Math.max(0.001, activeRegion.duration)
        const timeFromStart = Math.min(localTime, safeDuration)
        const timeToEnd = Math.max(0, safeDuration - timeFromStart)
        const fadeInGain =
          activeRegion.fadeInDuration > 0 ? Math.max(0, Math.min(1, timeFromStart / activeRegion.fadeInDuration)) : 1
        const fadeOutGain =
          activeRegion.fadeOutDuration > 0 ? Math.max(0, Math.min(1, timeToEnd / activeRegion.fadeOutDuration)) : 1
        const baseGain = activeRegion.isMuted ? 0 : Math.max(0, Math.min(1, activeRegion.volume))

        return {
          isActive: true,
          sourceTime: playbackTime,
          volumeMultiplier: Math.max(0, Math.min(1, baseGain * Math.min(fadeInGain, fadeOutGain))),
        }
      },
      [changeSoundRegions, timelineLanes],
    )

    const resolveRecordingForTime = useCallback(
      (playbackTime: number) => resolveChangeSoundForTime('recording-mic', Boolean(audioUrl), playbackTime),
      [audioUrl, resolveChangeSoundForTime],
    )

    const resolveSystemAudioForTime = useCallback(
      (playbackTime: number) => resolveChangeSoundForTime('system-audio', Boolean(systemAudioUrl), playbackTime),
      [resolveChangeSoundForTime, systemAudioUrl],
    )

    const resolveMediaForTime = useCallback(
      (playbackTime: number) => {
        if (!mediaAudioClip) {
          return { isActive: false, sourceTime: 0, volumeMultiplier: 0 }
        }
        const activeRegion = getTopActiveRegionAtTime(Object.values(mediaAudioRegions), playbackTime, timelineLanes)
        if (!activeRegion) {
          return { isActive: false, sourceTime: 0, volumeMultiplier: 0 }
        }

        const localTime = Math.max(0, playbackTime - activeRegion.startTime)
        const sourceTime = Math.max(0, activeRegion.sourceStart + localTime)
        const safeDuration = Math.max(0.001, activeRegion.duration)
        const timeFromStart = Math.min(localTime, safeDuration)
        const timeToEnd = Math.max(0, safeDuration - timeFromStart)
        const fadeInGain =
          activeRegion.fadeInDuration > 0 ? Math.max(0, Math.min(1, timeFromStart / activeRegion.fadeInDuration)) : 1
        const fadeOutGain =
          activeRegion.fadeOutDuration > 0 ? Math.max(0, Math.min(1, timeToEnd / activeRegion.fadeOutDuration)) : 1
        const baseGain = activeRegion.isMuted ? 0 : Math.max(0, Math.min(1, activeRegion.volume))

        return {
          isActive: true,
          sourceTime,
          volumeMultiplier: Math.max(0, Math.min(1, baseGain * Math.min(fadeInGain, fadeOutGain))),
        }
      },
      [mediaAudioClip, mediaAudioRegions, timelineLanes],
    )

    const syncPreviewAudioTracks = useCallback(
      (playbackTime: number, playbackRate: number, resumePlayback: boolean) => {
        const resolvedRecording = resolveRecordingForTime(playbackTime)
        syncResolvedAudioElement(
          recordingAudioRef.current,
          resolvedRecording,
          audioVolumeSettingToGain(volume) * resolvedRecording.volumeMultiplier,
          playbackRate,
          resumePlayback,
          AUDIO_PLAYBACK_RESYNC_DRIFT_SECS,
          captureSourceOffsetSeconds('recording') + recordingSyncOffsetMs / 1000,
          shouldLimitPreviewAudio,
        )
        const resolvedSystemAudio = resolveSystemAudioForTime(playbackTime)
        syncResolvedAudioElement(
          systemAudioRef.current,
          resolvedSystemAudio,
          audioVolumeSettingToGain(systemAudioVolume) * resolvedSystemAudio.volumeMultiplier,
          playbackRate,
          resumePlayback,
          AUDIO_PLAYBACK_RESYNC_DRIFT_SECS,
          captureSourceOffsetSeconds('systemAudio') + systemAudioSyncOffsetMs / 1000,
          shouldLimitPreviewAudio,
        )

        const resolvedMedia = resolveMediaForTime(playbackTime)
        syncResolvedAudioElement(
          mediaAudioRef.current,
          resolvedMedia,
          resolvedMedia.volumeMultiplier,
          playbackRate,
          resumePlayback,
          AUDIO_PLAYBACK_RESYNC_DRIFT_SECS,
          0,
          shouldLimitPreviewAudio,
        )
      },
      [
        captureSourceOffsetSeconds, recordingSyncOffsetMs, resolveMediaForTime, resolveRecordingForTime,
        resolveSystemAudioForTime, shouldLimitPreviewAudio, systemAudioSyncOffsetMs, systemAudioVolume, volume,
      ],
    )

    const syncPreviewWebcam = useCallback(
      (playbackTime: number, playbackRate: number, resumePlayback: boolean) => {
        const webcamVideo = webcamVideoRef.current
        if (!webcamVideo || isTimelineScrubbing) return
        if (!resumePlayback) requestMediaPlayback(webcamVideo, false)
        webcamVideo.playbackRate = playbackRate
        if (!webcamVideo.seeking) {
          const maxDrift = resumePlayback ? WEBCAM_PLAYBACK_RESYNC_DRIFT_SECS : WEBCAM_SCRUB_RESYNC_DRIFT_SECS
          queueMediaSeek(webcamVideo, toWebcamSourceTime(playbackTime), maxDrift)
        }
        if (resumePlayback) requestMediaPlayback(webcamVideo, true)
      },
      [isTimelineScrubbing, toWebcamSourceTime],
    )

    const syncMediaToVideoTime = useCallback(
      (playbackTime: number, resumePlayback: boolean) => {
        const video = videoRef.current
        const playbackRate = video?.playbackRate ?? 1
        syncPreviewWebcam(playbackTime, playbackRate, resumePlayback && !!video && !video.paused && !video.seeking)
        syncPreviewAudioTracks(playbackTime, playbackRate, resumePlayback)

        const webcamMaxDrift = resumePlayback ? WEBCAM_PLAYBACK_RESYNC_DRIFT_SECS : WEBCAM_SCRUB_RESYNC_DRIFT_SECS
        const activeInstances = collectFloatingMonitorSourceInstances(
          floatingMonitorRegions,
          floatingMonitors,
          playbackTime,
        )
        const activeInstanceKeys = new Set(activeInstances.map((instance) => instance.sourceKey))
        floatingMonitorVideoRefs.current.forEach((monitorVideo, sourceKey) => {
          if (!activeInstanceKeys.has(sourceKey)) requestMediaPlayback(monitorVideo, false)
        })
        activeInstances.forEach(({ sourceKey, monitor, sourceTime }) => {
          if (monitor.kind === 'image') return
          const monitorVideo = floatingMonitorVideoRefs.current.get(sourceKey)
          if (!monitorVideo) return
          queueMediaSeek(monitorVideo, sourceTime, webcamMaxDrift)
          monitorVideo.playbackRate = playbackRate
          requestMediaPlayback(monitorVideo, resumePlayback)
        })
      },
      [
        syncPreviewAudioTracks,
        syncPreviewWebcam,
        videoRef,
        floatingMonitors,
        floatingMonitorRegions,
      ],
    )

    const syncTakeCompositionMedia = useCallback(
      (compositionTime: number, resumePlayback: boolean) => {
        const mapping = mapCompositionTimeToTake(compositionTime, takes, takeTransitions)
        if (!mapping) return
        const mainVideo = videoRef.current
        const webcamVideo = webcamVideoRef.current
        const sourceElements = new Map<string, HTMLVideoElement>()
        if (mainVideo) sourceElements.set('screen', mainVideo)
        if (webcamVideo) sourceElements.set('webcam', webcamVideo)
        transitionVideoRefs.current.forEach((element, key) => sourceElements.set(key, element))
        takeVideoRefs.current.forEach((element, takeId) => sourceElements.set(`take:${takeId}`, element))
        const sourceKey = (take: typeof mapping.primary.take, secondary: boolean): string => {
          const prefix = secondary ? 'transition:' : ''
          if (take.source.kind === 'recording-screen') return prefix + 'screen'
          if (take.source.kind === 'recording-webcam') return prefix + 'webcam'
          return `take:${take.id}`
        }
        const active = [mapping.primary, ...(mapping.secondary ? [mapping.secondary] : [])]
        const activeKeys = new Set(active.map(({ take }, index) => sourceKey(take, index === 1)))
        if (isWebcamVisible) active.forEach(({ take }, index) => {
          if (take.source.kind === 'recording-screen') activeKeys.add(index ? 'transition:webcam' : 'webcam')
        })

        sourceElements.forEach((element, key) => {
          if (!activeKeys.has(key)) requestMediaPlayback(element, false)
          element.muted = true
        })
        active.forEach((source, index) => {
          const element = sourceElements.get(sourceKey(source.take, index === 1))
          if (!element) return
          const sourceTime =
            source.take.source.kind === 'recording-screen'
              ? toScreenSourceTime(source.sourceTime)
              : source.take.source.kind === 'recording-webcam'
                ? toWebcamSourceTime(source.sourceTime)
                : source.sourceTime
          queueMediaSeek(
            element,
            sourceTime,
            resumePlayback ? WEBCAM_PLAYBACK_RESYNC_DRIFT_SECS : WEBCAM_SCRUB_RESYNC_DRIFT_SECS,
          )
          element.playbackRate = 1
          const embeddedAudioActive =
            source.take.source.kind === 'imported-video' && source.take.audioMode === 'source' && !source.take.isMuted
          element.muted = !embeddedAudioActive
          if (source.take.source.kind === 'imported-video') {
            setPreviewAudioVolume(
              element,
              embeddedAudioActive ? source.take.volume * source.weight : 0,
              shouldLimitPreviewAudio,
            )
          }
          requestMediaPlayback(element, resumePlayback)
        })
        if (isWebcamVisible) active.forEach((source, index) => {
          if (source.take.source.kind !== 'recording-screen') return
          const camera = sourceElements.get(index ? 'transition:webcam' : 'webcam')
          if (!camera) return
          queueMediaSeek(camera, toWebcamSourceTime(source.sourceTime),
            resumePlayback ? WEBCAM_PLAYBACK_RESYNC_DRIFT_SECS : WEBCAM_SCRUB_RESYNC_DRIFT_SECS)
          camera.playbackRate = 1
          requestMediaPlayback(camera, resumePlayback)
        })

        const sessionSource =
          mapping.transition?.audioMode === 'crossfade' && mapping.secondary
            ? mapping.transitionProgress < 0.5
              ? mapping.primary
              : mapping.secondary
            : mapping.primary
        const sessionEnabled = sessionSource.take.audioMode === 'session' && !sessionSource.take.isMuted
        const sessionLocalTime = sessionSource.sourceTime - sessionSource.take.sourceStart
        const sessionAudioTime = Math.max(
          0,
          (sessionSource.take.sessionAudioStart ?? sessionSource.take.sourceStart) + sessionLocalTime,
        )
        const sessionGain = sessionEnabled ? sessionSource.take.volume : 0
        const resolvedRecording = resolveRecordingForTime(compositionTime)
        syncResolvedAudioElement(
          recordingAudioRef.current,
          {
            ...resolvedRecording,
            isActive: sessionEnabled && resolvedRecording.isActive,
            sourceTime: sessionAudioTime,
          },
          audioVolumeSettingToGain(volume) * resolvedRecording.volumeMultiplier * sessionGain,
          1,
          resumePlayback && sessionEnabled,
          AUDIO_PLAYBACK_RESYNC_DRIFT_SECS,
          captureSourceOffsetSeconds('recording') + recordingSyncOffsetMs / 1000,
          shouldLimitPreviewAudio,
        )
        const resolvedSystem = resolveSystemAudioForTime(compositionTime)
        syncResolvedAudioElement(
          systemAudioRef.current,
          { ...resolvedSystem, isActive: sessionEnabled && resolvedSystem.isActive, sourceTime: sessionAudioTime },
          audioVolumeSettingToGain(systemAudioVolume) * resolvedSystem.volumeMultiplier * sessionGain,
          1,
          resumePlayback && sessionEnabled,
          AUDIO_PLAYBACK_RESYNC_DRIFT_SECS,
          captureSourceOffsetSeconds('systemAudio') + systemAudioSyncOffsetMs / 1000,
          shouldLimitPreviewAudio,
        )
        const resolvedMedia = resolveMediaForTime(compositionTime)
        syncResolvedAudioElement(
          mediaAudioRef.current,
          resolvedMedia,
          resolvedMedia.volumeMultiplier,
          1,
          resumePlayback,
          AUDIO_PLAYBACK_RESYNC_DRIFT_SECS,
          0,
          shouldLimitPreviewAudio,
        )

        const activeInstances = collectFloatingMonitorSourceInstances(
          floatingMonitorRegions,
          floatingMonitors,
          compositionTime,
        )
        const activeInstanceKeys = new Set(activeInstances.map((instance) => instance.sourceKey))
        floatingMonitorVideoRefs.current.forEach((monitorVideo, key) => {
          if (!activeInstanceKeys.has(key)) requestMediaPlayback(monitorVideo, false)
        })
        activeInstances.forEach(({ sourceKey: key, monitor, sourceTime }) => {
          if (monitor.kind === 'image') return
          const monitorVideo = floatingMonitorVideoRefs.current.get(key)
          if (!monitorVideo) return
          queueMediaSeek(monitorVideo, sourceTime, WEBCAM_PLAYBACK_RESYNC_DRIFT_SECS)
          requestMediaPlayback(monitorVideo, resumePlayback)
        })
      },
      [
        floatingMonitorRegions,
        floatingMonitors,
        recordingSyncOffsetMs,
        captureSourceOffsetSeconds,
        resolveMediaForTime,
        resolveRecordingForTime,
        resolveSystemAudioForTime,
        shouldLimitPreviewAudio,
        systemAudioSyncOffsetMs,
        systemAudioVolume,
        toScreenSourceTime,
        toWebcamSourceTime,
        isWebcamVisible,
        takeTransitions,
        takes,
        videoRef,
        volume,
      ],
    )

    // --- Start of Changes for Fullscreen Controls ---
    const [isControlBarVisible, setIsControlBarVisible] = useState(false)
    const [isCursorHidden, setIsCursorHidden] = useState(false)
    const inactivityTimerRef = useRef<number | null>(null)
    const previewContainerRef = useRef<HTMLDivElement>(null)

    useLayoutEffect(() => {
      setPreviewAudioPlaybackBlocked(useEditorStore.getState().isPlaybackBlocked)
      return useEditorStore.subscribe((state, previous) => {
        if (state.isPlaybackBlocked === previous.isPlaybackBlocked) return
        setPreviewAudioPlaybackBlocked(state.isPlaybackBlocked)
        if (state.isPlaybackBlocked) {
          previewContainerRef.current?.querySelectorAll<HTMLMediaElement>('video, audio')
            .forEach((element) => requestMediaPlayback(element, false))
        }
      })
    }, [])

    // This effect handles the auto-hiding control bar in fullscreen mode.
    useEffect(() => {
      if (!isPreviewFullScreen) {
        if (inactivityTimerRef.current) {
          window.clearTimeout(inactivityTimerRef.current)
          inactivityTimerRef.current = null
        }
        setIsCursorHidden(false)
        return // Do nothing if not in fullscreen
      }

      // Start with controls hidden
      setIsControlBarVisible(false)

      // Hide cursor after 3 seconds of inactivity
      const initialHideTimeout = window.setTimeout(() => {
        setIsCursorHidden(true)
      }, 3000)

      const showControlsAndSetTimer = () => {
        setIsControlBarVisible(true)
        setIsCursorHidden(false)
        if (inactivityTimerRef.current) {
          window.clearTimeout(inactivityTimerRef.current)
        }
        inactivityTimerRef.current = window.setTimeout(() => {
          setIsControlBarVisible(false)
          setIsCursorHidden(true) // Ẩn con trỏ khi hết thời gian chờ
        }, 3000) // Hide after 3 seconds of inactivity
      }

      const container = previewContainerRef.current
      if (container) {
        container.addEventListener('mousemove', showControlsAndSetTimer)
      }

      // Cleanup function
      return () => {
        clearTimeout(initialHideTimeout)
        if (inactivityTimerRef.current) {
          window.clearTimeout(inactivityTimerRef.current)
        }
        if (container) {
          container.removeEventListener('mousemove', showControlsAndSetTimer)
        }
      }
    }, [isPreviewFullScreen])
    // --- End of Changes for Fullscreen Controls ---

    useEffect(() => {
      const stage = previewStageRef.current
      if (!stage) return

      const updatePreviewStageSize = (width: number, height: number) => {
        if (width <= 0 || height <= 0) return
        setPreviewStageSize((previous) => {
          if (Math.abs(previous.width - width) < 1 && Math.abs(previous.height - height) < 1) return previous
          return { width, height }
        })
      }
      const resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0]
        if (entry) updatePreviewStageSize(entry.contentRect.width, entry.contentRect.height)
      })

      updatePreviewStageSize(stage.clientWidth, stage.clientHeight)
      resizeObserver.observe(stage)
      return () => resizeObserver.disconnect()
    }, [])

    useEffect(() => {
      let cancelled = false

      const loadImages = async () => {
        const loadedEntries = await Promise.all(
          backgroundImageUrls.map(
            (imageUrl) =>
              new Promise<[string, HTMLImageElement] | null>((resolve) => {
                const image = new Image()
                image.crossOrigin = 'anonymous'
                image.onload = () => resolve([imageUrl, image])
                image.onerror = () => resolve(null)
                image.src = imageUrl.startsWith('blob:') ? imageUrl : toMediaUrl(imageUrl) || ''
              }),
          ),
        )
        if (!cancelled) {
          setBgImages(new Map(loadedEntries.filter((entry): entry is [string, HTMLImageElement] => entry !== null)))
        }
      }

      void loadImages()
      return () => {
        cancelled = true
      }
    }, [backgroundImageUrls])

    const syncCurrentTimeToStore = useCallback(
      (time: number, force: boolean = false) => {
        const playing = useEditorStore.getState().isPlaying

        if (force || !playing) {
          setCurrentTime(time)
        } else {
          setCurrentTimeThrottled(time)
        }
      },
      [setCurrentTime, setCurrentTimeThrottled],
    )

    const renderCanvas = useCallback(() => {
      if (suspendRendering) return
      const scheduleNextRender = (frameSource?: HTMLVideoElement) => {
        if (cancelScheduledRenderRef.current) return
        const renderNext = () => {
          cancelScheduledRenderRef.current = null
          renderCanvas()
        }
        if (frameSource?.requestVideoFrameCallback) {
          const id = frameSource.requestVideoFrameCallback(renderNext)
          cancelScheduledRenderRef.current = () => frameSource.cancelVideoFrameCallback(id)
        } else {
          const id = window.requestAnimationFrame(renderNext)
          cancelScheduledRenderRef.current = () => window.cancelAnimationFrame(id)
        }
      }
      const canvas = canvasRef.current
      const video = videoRef.current
      const webcamVideo = webcamVideoRef.current
      const assetImage = assetImageRef.current
      const state = useEditorStore.getState()
      const ctx = canvas?.getContext('2d')
      const appearanceState = state.cameraCompareMode === 'original'
        ? { ...state, webcamStyles: { ...state.webcamStyles, backgroundRemovalMode: 'off' as const } }
        : state
      const primarySource = isEditingImageAsset ? assetImage : video
      if (!canvas || !primarySource || !ctx || !state.videoDimensions.width) {
        if (state.isPlaying) scheduleNextRender()
        return
      }

      const sceneTime = state.takeModeEnabled || !video ? state.currentTime : toTimelineTime(video.currentTime)
      const freeze = state.assetTimelineEditing ? null : getFreezeFrameRegion(state, sceneTime)
      const frozenScene = freeze?.target === 'timeline-segment' ? freeze : null
      const renderTime = frozenScene ? getFreezeFrameTime(frozenScene, state.duration) : sceneTime
      const layers = frozenScene?.hiddenLayers
      const renderState = applyFreezeFrameLayers(appearanceState, layers)
      const toSourceTime = (time: number, source: 'screen' | 'webcam') =>
        source === 'screen' ? toScreenSourceTime(time) : toWebcamSourceTime(time)
      const hold = getFreezeFrameSource(
        state,
        freeze,
        toSourceTime,
      )
      previewFreezeFrame.setScope(freeze ? JSON.stringify([freeze.id, freeze.frameTime, freeze.target]) : null)
      const freezeStatus = new Set<string>()
      const readFrozenFrame = (path: string | null | undefined, time: number) => {
        const url = toMediaUrl(path)
        if (!url) return null
        const frame = previewFreezeFrame.show(url, time, scheduleNextRender)
        freezeStatus.add(frame.status)
        return frame.source
      }
      const frozenFramesReady = () => {
        const previouslyFailed = canvas.dataset.freezeFrameStatus === 'failed'
        const failed = freezeStatus.has('failed')
        const pending = freezeStatus.has('pending')
        if (freeze) canvas.dataset.freezeFrameStatus = failed ? 'failed' : pending ? 'pending' : 'ready'
        else delete canvas.dataset.freezeFrameStatus
        if (failed !== previouslyFailed) setFreezeFrameFailed(failed)
        if ((pending || failed) && state.isPlaying) scheduleNextRender()
        return !pending && (!failed || !frozenScene)
      }
      const heldScreen = hold ? readFrozenFrame(hold.path, hold.sourceTime) : null
      const cursorTime = hold && heldScreen ? hold.frameTime : renderTime
      const webcamNeedsContinuousRedraw = Boolean(
        state.isWebcamVisible && webcamVideo && webcamVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA,
      )

      const floatingMonitorSources = Object.fromEntries([
        ...Array.from(floatingMonitorVideoRefs.current.entries())
          .filter(([, monitorVideo]) => monitorVideo.videoWidth > 0 && monitorVideo.videoHeight > 0)
          .map(([sourceKey, monitorVideo]) => [
            sourceKey,
            { source: monitorVideo, width: monitorVideo.videoWidth, height: monitorVideo.videoHeight },
          ]),
        ...Array.from(floatingMonitorImageRefs.current.entries())
          .filter(([, monitorImage]) => monitorImage.naturalWidth > 0 && monitorImage.naturalHeight > 0)
          .map(([sourceKey, monitorImage]) => [
            sourceKey,
            { source: monitorImage, width: monitorImage.naturalWidth, height: monitorImage.naturalHeight },
          ]),
      ])
      if (frozenScene) {
        for (const { sourceKey, monitor, sourceTime } of collectFloatingMonitorSourceInstances(
          renderState.floatingMonitorRegions, renderState.floatingMonitors, renderTime,
        )) {
          if (monitor.kind === 'image') continue
          const frame = readFrozenFrame(monitor.path, sourceTime)
          if (frame) floatingMonitorSources[sourceKey] = { source: frame, width: frame.videoWidth, height: frame.videoHeight }
        }
      }

      const previewRenderScale = Math.min(
        1,
        canvas.width / Math.max(1, state.canvasDimensions.width),
        canvas.height / Math.max(1, state.canvasDimensions.height),
      )

      if (isEditingImageAsset) {
        drawScene(
          ctx,
          state,
          primarySource,
          null,
          state.currentTime,
          canvas.width,
          canvas.height,
          bgImages,
          undefined,
          undefined,
          floatingMonitorSources,
          undefined,
          'main',
          previewRenderScale,
        )
        drawTimelineText(ctx, state.textRegions, state.timelineLanes, sceneTime, canvas.width, canvas.height)
        return
      }
      if (!video) return

      if (state.takeModeEnabled && state.takes.length > 0) {
        const mapping = mapCompositionTimeToTake(renderTime, state.takes, state.takeTransitions)
        if (!mapping) return
        const takePositions = new Map(
          positionTakes(state.takes, state.takeTransitions).map((item) => [item.take.id, item]),
        )

        const resolveSource = (take: typeof mapping.primary.take, secondary: boolean): HTMLVideoElement | null => {
          if (secondary && take.source.kind !== 'imported-video') {
            const key = take.source.kind === 'recording-screen' ? 'transition:screen' : 'transition:webcam'
            return transitionVideoRefs.current.get(key) ?? null
          }
          if (take.source.kind === 'recording-screen') return video
          if (take.source.kind === 'recording-webcam') return webcamVideo
          return takeVideoRefs.current.get(take.id) || null
        }
        const drawTake = (target: HTMLCanvasElement, sourceTime: typeof mapping.primary, secondary = false): boolean => {
          const { take, sourceTime: localTime } = sourceTime
          const isScreen = take.source.kind === 'recording-screen'
          const isCamera = take.source.kind === 'recording-webcam'
          const source = frozenScene
            ? readFrozenFrame(
              take.source.kind === 'imported-video'
                ? state.floatingMonitors[take.source.assetId]?.path
                : isScreen ? state.videoPath : state.webcamVideoPath,
              isScreen ? toScreenSourceTime(localTime) : isCamera ? toWebcamSourceTime(localTime) : localTime,
            )
            : heldScreen || resolveSource(take, secondary)
          const camera = frozenScene
            ? (isScreen && !layers?.webcam ? readFrozenFrame(state.webcamVideoPath, toWebcamSourceTime(localTime)) : null)
            : isScreen ? (secondary ? transitionVideoRefs.current.get('transition:webcam') ?? null : webcamVideo) : null
          const targetContext = target.getContext('2d')
          if (!source || !targetContext || source.readyState < 2) return false
          target.width = canvas.width
          target.height = canvas.height
          const cursorTake = heldScreen ? hold?.take : sourceTime.take
          const cursorPosition = cursorTake && takePositions.get(cursorTake.id)
          const takeEffects = {
            zoomRegions: getTakeScopedZoomRegions(renderState.zoomRegions, sourceTime.take.id),
            metadata: cursorTake?.source.kind === 'recording-screen' && cursorPosition
              ? mapTakeMetadataToComposition(state.metadata, cursorTake, cursorPosition.start)
              : [],
          }
          const sceneState = isScreen
            ? { ...renderState, ...takeEffects }
            : {
                ...renderState,
                ...takeEffects,
                isWebcamVisible: false,
                swapRegions: {},
                temporalPropertiesRegions: {},
                cursorStyles: {
                  ...state.cursorStyles,
                  showCursor: false,
                  clickRippleEffect: false,
                  clickScaleEffect: false,
                },
              }
          drawScene(
            targetContext,
            sceneState,
            source,
            camera,
            renderTime,
            target.width,
            target.height,
            bgImages,
            undefined,
            undefined,
            floatingMonitorSources,
            undefined,
            'main',
            previewRenderScale,
            cursorTime,
            !(isCamera ? layers?.webcam : layers?.screen),
          )
          return true
        }

        takeCanvasARef.current ||= document.createElement('canvas')
        takeCanvasBRef.current ||= document.createElement('canvas')
        const canvasA = takeCanvasARef.current
        const canvasB = takeCanvasBRef.current
        const hasPrimary = drawTake(canvasA, mapping.primary)
        const hasSecondary = mapping.secondary && mapping.transition && drawTake(canvasB, mapping.secondary, true)
        if (!frozenFramesReady() || !hasPrimary) {
          if (state.isPlaying) scheduleNextRender()
          return
        }

        ctx.clearRect(0, 0, canvas.width, canvas.height)
        if (!hasSecondary || !mapping.transition) {
          ctx.drawImage(canvasA, 0, 0)
        } else {
          drawTakeTransition(ctx, canvasA, canvasB, mapping.transition, mapping.transitionProgress)
        }
        drawTimelineText(ctx, renderState.textRegions, state.timelineLanes, renderTime, canvas.width, canvas.height)
        if (state.isPlaying) scheduleNextRender()
        return
      }

      if (webcamVideo && !isTimelineScrubbing) {
        webcamVideo.playbackRate = video.playbackRate
        const timelineTime = toTimelineTime(video.currentTime)
        const webcamSourceTime = toWebcamSourceTime(timelineTime)
        const drift = Math.abs(webcamVideo.currentTime - webcamSourceTime)
        if (state.isPlaying) {
          if (!video.paused && !video.seeking && webcamVideo.paused && webcamVideo.readyState >= 2) {
            requestMediaPlayback(webcamVideo, true)
          }
        } else if (webcamVideo.readyState >= 2 && !webcamVideo.seeking && drift > WEBCAM_SCRUB_RESYNC_DRIFT_SECS) {
          webcamVideo.currentTime = webcamSourceTime
        }
      }

      const screen = frozenScene ? readFrozenFrame(state.videoPath, toScreenSourceTime(renderTime)) : heldScreen || video
      const camera = frozenScene
        ? (!layers?.webcam ? readFrozenFrame(state.webcamVideoPath, toWebcamSourceTime(renderTime)) : null)
        : webcamVideo
      if (!frozenFramesReady() || !screen) return
      drawScene(
        ctx,
        renderState,
        screen,
        camera,
        renderTime,
        canvas.width,
        canvas.height,
        bgImages,
        undefined,
        undefined,
        floatingMonitorSources,
        undefined,
        'main',
        previewRenderScale,
        cursorTime,
        !layers?.screen,
      )
      drawTimelineText(ctx, renderState.textRegions, state.timelineLanes, renderTime, canvas.width, canvas.height)
      if (state.isPlaying) {
        // A held screen and independent video layers can change between screen frames.
        const followsScreenFrames = !isTimelineScrubbing && !heldScreen &&
          !webcamNeedsContinuousRedraw && floatingMonitorVideoRefs.current.size === 0
        scheduleNextRender(followsScreenFrames ? video : undefined)
      }
    }, [
      videoRef, bgImages, isTimelineScrubbing, isEditingImageAsset, suspendRendering,
      toTimelineTime, toScreenSourceTime, toWebcamSourceTime, previewFreezeFrame,
    ])

    useEffect(() => {
      if (!takeModeEnabled || isEditingImageAsset) return
      if (takePlaybackFrameRef.current !== null) {
        cancelAnimationFrame(takePlaybackFrameRef.current)
        takePlaybackFrameRef.current = null
      }

      if (!isPlaying) return

      let previousTick = performance.now()
      const tick = (now: number) => {
        const state = useEditorStore.getState()
        if (!state.isPlaying || !state.takeModeEnabled) return
        // Start from the shared playhead so a seek during playback survives the next frame.
        let playbackTime = state.currentTime
        const deltaSeconds = Math.min(0.1, Math.max(0, now - previousTick) / 1000)
        previousTick = now
        const activeCut = getTopActiveRegionAtTime(Object.values(state.cutRegions), playbackTime, state.timelineLanes)
        if (activeCut) playbackTime = activeCut.startTime + activeCut.duration
        const activeSpeed = getTopActiveRegionAtTime(
          Object.values(state.speedRegions),
          playbackTime,
          state.timelineLanes,
        )
        playbackTime = Math.min(state.duration, playbackTime + deltaSeconds * (activeSpeed?.speed || 1))
        state.setCurrentTime(playbackTime)
        setPlaybackUiTime(playbackTime)
        syncTakeCompositionMedia(playbackTime, true)
        if (playbackTime >= state.duration) {
          state.setPlaying(false)
          return
        }
        takePlaybackFrameRef.current = requestAnimationFrame(tick)
      }
      syncTakeCompositionMedia(useEditorStore.getState().currentTime, true)
      renderCanvas()
      takePlaybackFrameRef.current = requestAnimationFrame(tick)
      return () => {
        if (takePlaybackFrameRef.current !== null) cancelAnimationFrame(takePlaybackFrameRef.current)
        takePlaybackFrameRef.current = null
      }
    }, [isEditingImageAsset, isPlaying, renderCanvas, syncTakeCompositionMedia, takeModeEnabled])

    useEffect(() => {
      if (!takeModeEnabled || isPlaying || isEditingImageAsset) return
      syncTakeCompositionMedia(currentTime, false)
      renderCanvas()
    }, [currentTime, isEditingImageAsset, isPlaying, renderCanvas, syncTakeCompositionMedia, takeModeEnabled])

    const queueMonitorCanvasRender = useCallback(() => {
      if (useEditorStore.getState().isPlaying || monitorRenderFrameRef.current !== null) return
      monitorRenderFrameRef.current = window.requestAnimationFrame(() => {
        monitorRenderFrameRef.current = null
        renderCanvas()
      })
    }, [renderCanvas])

    useEffect(() => {
      setPersonSegmentationFailed(false)
      if (!webcamVideoUrl || webcamStyles.backgroundRemovalMode !== 'person' || cameraCompareMode === 'original') return
      let cancelled = false
      void preparePersonSegmentation().then(() => {
        if (!cancelled) renderCanvas()
      }).catch((error: unknown) => {
        if (cancelled) return
        console.warn('[Preview] Could not start webcam background removal:', error)
        setPersonSegmentationFailed(true)
      })
      return () => { cancelled = true }
    }, [webcamVideoUrl, webcamStyles.backgroundRemovalMode, cameraCompareMode, renderCanvas])

    useEffect(() => {
      renderCanvas()
      return () => {
        cancelScheduledRenderRef.current?.()
        cancelScheduledRenderRef.current = null
        if (monitorRenderFrameRef.current !== null) {
          cancelAnimationFrame(monitorRenderFrameRef.current)
          monitorRenderFrameRef.current = null
        }
      }
    }, [isPlaying, renderCanvas])

    useEffect(() => {
      if (isPlaying || (isTimelineScrubbing && !isEditingImageAsset)) return
      renderCanvas()
    }, [
      isPlaying,
      isTimelineScrubbing,
      isEditingImageAsset,
      currentTime,
      renderCanvas,
      previewRaster.height,
      previewRaster.width,
      frameStyles,
      zoomRegions,
      typingZoomEnabled,
      typingZoomFollowStyle,
      cutRegions,
      speedRegions,
      blurRegions,
      textRegions,
      freezeFrameRegions,
      swapRegions,
      temporalPropertiesRegions,
      timelineLanes,
      isWebcamVisible,
      webcamLayout,
      webcamPosition,
      webcamStyles,
      cameraCompareMode,
      videoDimensions,
      cursorStyles,
      cursorBitmapsToRender,
      floatingMonitors,
      floatingMonitorRegions,
    ])

    useEffect(() => {
      if (!isPlaying) {
        lastUiSyncAtRef.current = 0
        setPlaybackUiTime(currentTime)
      }
    }, [isPlaying, currentTime])

    useEffect(() => {
      const video = videoRef.current
      if (!video) return
      if (takeModeEnabled) return
      const webcamVideo = webcamVideoRef.current
      const recordingAudio = recordingAudioRef.current
      const systemAudio = systemAudioRef.current
      const mediaAudio = mediaAudioRef.current
      if (isTimelineScrubbing) {
        requestMediaPlayback(video, false)
        requestMediaPlayback(webcamVideo, false)
        syncMediaToVideoTime(toTimelineTime(video.currentTime), false)
        return
      }
      if (isPlaying) {
        const startVideo = () => {
          if (!useEditorStore.getState().isPlaying) return
          requestMediaPlayback(video, true)
          syncMediaToVideoTime(toTimelineTime(video.currentTime), !video.seeking)
        }
        if (!video.paused || video.seeking) {
          startVideo()
          return
        }

        // The audio element can unpause before its output clock starts advancing.
        syncPreviewAudioTracks(toTimelineTime(video.currentTime), video.playbackRate, true)
        const startingAudio = [recordingAudio, systemAudio, mediaAudio].flatMap((element) =>
          element && !element.paused && !element.muted && element.readyState >= HTMLMediaElement.HAVE_METADATA
            ? [{ element, startTime: element.currentTime }]
            : [],
        )
        if (startingAudio.length === 0) {
          startVideo()
          return
        }

        let frameId: number
        const begin = () => {
          window.clearTimeout(timerId)
          window.cancelAnimationFrame(frameId)
          startVideo()
        }
        const waitForAudio = () => {
          const minProgress = AUDIO_START_PROGRESS_SECS * video.playbackRate
          if (startingAudio.every(({ element, startTime }) => !element.seeking && element.currentTime - startTime >= minProgress)) {
            begin()
          } else {
            frameId = window.requestAnimationFrame(waitForAudio)
          }
        }
        const timerId = window.setTimeout(begin, AUDIO_START_WAIT_MS)
        frameId = window.requestAnimationFrame(waitForAudio)
        return () => {
          window.clearTimeout(timerId)
          window.cancelAnimationFrame(frameId)
        }
      } else {
        requestMediaPlayback(video, false)
        requestMediaPlayback(webcamVideo, false)
        syncMediaToVideoTime(toTimelineTime(video.currentTime), false)
        // When pausing, reset playbackRate to 1 so scrubbing is at normal speed
        video.playbackRate = 1
        if (webcamVideo) webcamVideo.playbackRate = 1
        if (recordingAudio) recordingAudio.playbackRate = 1
        if (systemAudio) systemAudio.playbackRate = 1
        if (mediaAudio) mediaAudio.playbackRate = 1
      }
    }, [isPlaying, isTimelineScrubbing, syncMediaToVideoTime, syncPreviewAudioTracks, takeModeEnabled, toTimelineTime, videoRef])

    useEffect(() => {
      const video = videoRef.current
      if (!video) return
      if (takeModeEnabled) return
      syncMediaToVideoTime(toTimelineTime(video.currentTime), isPlaying)
    }, [
      audioUrl,
      isPlaying,
      mediaAudioClip,
      syncMediaToVideoTime,
      systemAudioUrl,
      takeModeEnabled,
      toTimelineTime,
      videoRef,
    ])

    useEffect(() => {
      if (isTimelineScrubbing) return
      if (takeModeEnabled) return
      const video = videoRef.current
      if (!video) return
      syncMediaToVideoTime(toTimelineTime(video.currentTime), !video.paused)
      renderCanvas()
    }, [isTimelineScrubbing, renderCanvas, syncMediaToVideoTime, takeModeEnabled, toTimelineTime, videoRef])

    // Effect to handle volume and mute state
    useEffect(() => {
      const video = videoRef.current
      const recordingAudio = recordingAudioRef.current
      const systemAudio = systemAudioRef.current
      const mediaAudio = mediaAudioRef.current
      if (video) {
        // Video is always muted when we have a separate audio track
        if (hasSeparateAudioTracks) {
          video.muted = true
        } else {
          // No separate audio, use video's own audio
          setPreviewAudioVolume(video, audioVolumeSettingToGain(volume), shouldLimitPreviewAudio)
          video.muted = isMuted
        }
      }
      if (recordingAudio) {
        const playbackTime = takeModeEnabled ? currentTime : toTimelineTime(video?.currentTime ?? currentTime)
        const resolvedRecording = resolveRecordingForTime(playbackTime)
        setPreviewAudioVolume(
          recordingAudio,
          audioVolumeSettingToGain(volume) * resolvedRecording.volumeMultiplier,
          shouldLimitPreviewAudio,
        )
        recordingAudio.muted = isMuted
      }
      if (systemAudio) {
        const playbackTime = takeModeEnabled ? currentTime : toTimelineTime(video?.currentTime ?? currentTime)
        const resolvedSystemAudio = resolveSystemAudioForTime(playbackTime)
        setPreviewAudioVolume(
          systemAudio,
          audioVolumeSettingToGain(systemAudioVolume) * resolvedSystemAudio.volumeMultiplier,
          shouldLimitPreviewAudio,
        )
        systemAudio.muted = systemAudioMuted
      }
      if (mediaAudio) {
        const playbackTime = takeModeEnabled ? currentTime : toTimelineTime(video?.currentTime ?? currentTime)
        const resolvedMedia = resolveMediaForTime(playbackTime)
        setPreviewAudioVolume(mediaAudio, resolvedMedia.volumeMultiplier, shouldLimitPreviewAudio)
        mediaAudio.muted = false
      }
    }, [
      volume,
      isMuted,
      videoRef,
      hasSeparateAudioTracks,
      resolveRecordingForTime,
      resolveSystemAudioForTime,
      resolveMediaForTime,
      systemAudioVolume,
      systemAudioMuted,
      shouldLimitPreviewAudio,
      takeModeEnabled,
      currentTime,
      toTimelineTime,
    ])

    const handleTimeUpdate = () => {
      if (!videoRef.current) return
      if (takeModeEnabled) return
      const video = videoRef.current
      let playbackTime = toTimelineTime(video.currentTime)

      // Handle cut regions without depending on store currentTime updates during playback
      if (isPlaying) {
        const activeCutRegion = getTopActiveRegionAtTime(Object.values(cutRegions), playbackTime, timelineLanes)
        if (activeCutRegion) {
          playbackTime = activeCutRegion.startTime + activeCutRegion.duration
          video.currentTime = toScreenSourceTime(playbackTime)
          syncCurrentTimeToStore(playbackTime, true)
        }
      }

      // Handle speed regions
      const activeSpeedRegion = getTopActiveRegionAtTime(Object.values(speedRegions), playbackTime, timelineLanes)
      video.playbackRate = activeSpeedRegion ? activeSpeedRegion.speed : 1

      const endTrimRegion = getTopRegionByPredicate(
        Object.values(cutRegions),
        timelineLanes,
        (r) => r.trimType === 'end',
      )
      if (isPlaying && endTrimRegion && playbackTime >= endTrimRegion.startTime) {
        playbackTime = endTrimRegion.startTime
        video.currentTime = toScreenSourceTime(playbackTime)
        requestMediaPlayback(video, false)
        syncCurrentTimeToStore(playbackTime, true)
      }
      if (!isTimelineScrubbing) {
        const resumePlayback = isPlaying && !video.paused && !video.seeking
        syncPreviewWebcam(playbackTime, video.playbackRate, resumePlayback)
        syncPreviewAudioTracks(playbackTime, video.playbackRate, resumePlayback)
      }

      if (isPlaying) {
        const now = performance.now()
        if (now - lastUiSyncAtRef.current >= PLAYBACK_UI_SYNC_INTERVAL_MS) {
          lastUiSyncAtRef.current = now
          setPlaybackUiTime(playbackTime)
          syncCurrentTimeToStore(playbackTime)
        }
      } else {
        setPlaybackUiTime(playbackTime)
        syncCurrentTimeToStore(playbackTime)
      }
    }

    const handleMediaLoadError = useCallback((label: string, element: HTMLMediaElement | null) => {
      const src = element?.currentSrc || element?.src || '(empty)'
      console.error(`[Preview] ${label} failed to load: src=${src} ${describeMediaError(element)}`)
    }, [])

    const handleVideoError = useCallback(() => {
      handleMediaLoadError('Main video', videoRef.current)
    }, [handleMediaLoadError, videoRef])

    const handleWebcamVideoError = useCallback(() => {
      handleMediaLoadError('Webcam video', webcamVideoRef.current)
    }, [handleMediaLoadError])

    const handleRecordingAudioError = useCallback(() => {
      handleMediaLoadError('Recording audio', recordingAudioRef.current)
    }, [handleMediaLoadError])

    const handleSystemAudioError = useCallback(() => {
      handleMediaLoadError('Computer audio', systemAudioRef.current)
    }, [handleMediaLoadError])

    const handleMediaAudioError = useCallback(() => {
      handleMediaLoadError('Media audio', mediaAudioRef.current)
    }, [handleMediaLoadError])

    const handleLoadedMetadata = () => {
      const video = videoRef.current
      if (video) {
        console.info(
          `[Preview] Main video metadata loaded: duration=${video.duration} dimensions=${video.videoWidth}x${video.videoHeight} src=${video.currentSrc}`,
        )
        setDuration(Math.max(0, video.duration - captureSourceOffsetSeconds('screen')))
        setVideoDimensions({ width: video.videoWidth, height: video.videoHeight })

        // Only check video for audio tracks if we don't have a separate audio file
        const store = useEditorStore.getState()
        if (!store.audioUrl && !store.systemAudioUrl) {
          // Check for audio tracks using type-safe checks
          const hasAudioTracks = video.audioTracks && video.audioTracks.length > 0
          const hasMozAudio = 'mozHasAudio' in video && video.mozHasAudio === true
          const hasWebkitAudio = 'webkitHasAudio' in video && video.webkitHasAudio === true

          setHasAudioTrack(!!(hasAudioTracks || hasMozAudio || hasWebkitAudio))
        }

        const timeFromStore = useEditorStore.getState().currentTime

        // Restore the video's time from the store to prevent rewinding. The
        // persistent seeked handler redraws the canvas and syncs audio.
        const mapping = store.takeModeEnabled
          ? mapCompositionTimeToTake(timeFromStore, store.takes, store.takeTransitions)
          : null
        video.currentTime = toScreenSourceTime(
          mapping?.primary.take.source.kind === 'recording-screen' ? mapping.primary.sourceTime : timeFromStore,
        )
      }
    }

    const handleWebcamLoadedMetadata = useCallback(() => {
      const mainVideo = videoRef.current
      const webcamVideo = webcamVideoRef.current
      if (mainVideo && webcamVideo) {
        webcamVideo.currentTime = toWebcamSourceTime(toTimelineTime(mainVideo.currentTime))
        if (mainVideo.paused) {
          requestMediaPlayback(webcamVideo, false)
        } else {
          requestMediaPlayback(webcamVideo, true)
        }
        renderCanvas()
      }
    }, [renderCanvas, toTimelineTime, toWebcamSourceTime, videoRef])

    const handleRecordingAudioLoadedMetadata = useCallback(() => {
      const state = useEditorStore.getState()
      if (state.takeModeEnabled) {
        syncTakeCompositionMedia(state.currentTime, state.isPlaying)
        return
      }
      const video = videoRef.current
      const recordingAudio = recordingAudioRef.current
      if (video && recordingAudio) {
        console.info(
          `[Preview] Recording audio metadata loaded: duration=${recordingAudio.duration} src=${recordingAudio.currentSrc}`,
        )
        const resolvedRecording = resolveRecordingForTime(toTimelineTime(video.currentTime))
        syncResolvedAudioElement(
          recordingAudio,
          resolvedRecording,
          audioVolumeSettingToGain(volume) * resolvedRecording.volumeMultiplier,
          video.playbackRate,
          !video.paused,
          0,
          captureSourceOffsetSeconds('recording') + recordingSyncOffsetMs / 1000,
          shouldLimitPreviewAudio,
        )
      }
    }, [
      captureSourceOffsetSeconds,
      recordingSyncOffsetMs,
      resolveRecordingForTime,
      shouldLimitPreviewAudio,
      syncTakeCompositionMedia,
      toTimelineTime,
      videoRef,
      volume,
    ])

    const handleSystemAudioLoadedMetadata = useCallback(() => {
      const video = videoRef.current
      const systemAudio = systemAudioRef.current
      if (video && systemAudio) {
        console.info(
          `[Preview] Computer audio metadata loaded: duration=${systemAudio.duration} src=${systemAudio.currentSrc}`,
        )
        const resolvedSystemAudio = resolveSystemAudioForTime(toTimelineTime(video.currentTime))
        systemAudio.muted = systemAudioMuted
        syncResolvedAudioElement(
          systemAudio,
          resolvedSystemAudio,
          audioVolumeSettingToGain(systemAudioVolume) * resolvedSystemAudio.volumeMultiplier,
          video.playbackRate,
          !video.paused,
          0,
          captureSourceOffsetSeconds('systemAudio') + systemAudioSyncOffsetMs / 1000,
          shouldLimitPreviewAudio,
        )
      }
    }, [
      captureSourceOffsetSeconds,
      resolveSystemAudioForTime,
      toTimelineTime,
      videoRef,
      systemAudioVolume,
      systemAudioMuted,
      systemAudioSyncOffsetMs,
      shouldLimitPreviewAudio,
    ])

    const handleMediaAudioLoadedMetadata = useCallback(() => {
      const video = videoRef.current
      const mediaAudio = mediaAudioRef.current
      if (video && mediaAudio) {
        console.info(
          `[Preview] Media audio metadata loaded: duration=${mediaAudio.duration} src=${mediaAudio.currentSrc}`,
        )
        if (mediaAudioClip && Number.isFinite(mediaAudio.duration)) {
          setMediaAudioDuration(mediaAudio.duration)
        }
        const resolvedMedia = resolveMediaForTime(toTimelineTime(video.currentTime))
        syncResolvedAudioElement(
          mediaAudio,
          resolvedMedia,
          resolvedMedia.volumeMultiplier,
          video.playbackRate,
          !video.paused,
          0,
          0,
          shouldLimitPreviewAudio,
        )
      }
    }, [mediaAudioClip, resolveMediaForTime, setMediaAudioDuration, shouldLimitPreviewAudio, toTimelineTime, videoRef])

    const handleVideoPlay = useCallback(() => {
      if (takeModeEnabled) return
      if (isTimelineScrubbing || useEditorStore.getState().isPlaybackBlocked) {
        requestMediaPlayback(videoRef.current, false)
        return
      }
      setPlaying(true)
      const video = videoRef.current
      if (video) {
        setPlaybackUiTime(toTimelineTime(video.currentTime))
      }
    }, [isTimelineScrubbing, setPlaying, takeModeEnabled, toTimelineTime, videoRef])

    const handleVideoPause = useCallback(() => {
      if (takeModeEnabled) return
      setPlaying(false)
      const video = videoRef.current
      const webcamVideo = webcamVideoRef.current
      if (video) {
        const timelineTime = toTimelineTime(video.currentTime)
        setPlaybackUiTime(timelineTime)
        syncCurrentTimeToStore(timelineTime, true)
        if (
          !isTimelineScrubbing &&
          webcamVideo &&
          !webcamVideo.seeking &&
          Math.abs(webcamVideo.currentTime - toWebcamSourceTime(timelineTime)) > WEBCAM_SCRUB_RESYNC_DRIFT_SECS
        ) {
          webcamVideo.currentTime = toWebcamSourceTime(timelineTime)
        }
      }
    }, [
      isTimelineScrubbing,
      setPlaying,
      takeModeEnabled,
      toTimelineTime,
      toWebcamSourceTime,
      videoRef,
      syncCurrentTimeToStore,
    ])

    const handleVideoEnded = useCallback(() => {
      if (takeModeEnabled) return
      setPlaying(false)
      const video = videoRef.current
      const webcamVideo = webcamVideoRef.current
      if (video) {
        const timelineTime = toTimelineTime(video.currentTime)
        setPlaybackUiTime(timelineTime)
        syncCurrentTimeToStore(timelineTime, true)
        if (
          !isTimelineScrubbing &&
          webcamVideo &&
          !webcamVideo.seeking &&
          Math.abs(webcamVideo.currentTime - toWebcamSourceTime(timelineTime)) > WEBCAM_SCRUB_RESYNC_DRIFT_SECS
        ) {
          webcamVideo.currentTime = toWebcamSourceTime(timelineTime)
        }
      }
    }, [
      isTimelineScrubbing,
      setPlaying,
      takeModeEnabled,
      toTimelineTime,
      toWebcamSourceTime,
      videoRef,
      syncCurrentTimeToStore,
    ])

    const handleVideoSeeking = useCallback(() => {
      const video = videoRef.current
      if (!video) return
      if (takeModeEnabled) return

      if (isTimelineScrubbing) {
        requestMediaPlayback(webcamVideoRef.current, false)
        requestMediaPlayback(recordingAudioRef.current, false)
        requestMediaPlayback(systemAudioRef.current, false)
        requestMediaPlayback(mediaAudioRef.current, false)
        return
      }

      syncMediaToVideoTime(toTimelineTime(video.currentTime), false)
    }, [isTimelineScrubbing, syncMediaToVideoTime, takeModeEnabled, toTimelineTime, videoRef])

    const handleVideoSeeked = useCallback(() => {
      const video = videoRef.current
      if (!video) return
      if (takeModeEnabled) {
        if (!useEditorStore.getState().isPlaying) renderCanvas()
        return
      }

      const timelineTime = toTimelineTime(video.currentTime)
      setPlaybackUiTime(timelineTime)
      syncCurrentTimeToStore(timelineTime, true)
      renderCanvas()
      if (!isTimelineScrubbing) {
        syncMediaToVideoTime(timelineTime, !video.paused)
      }
    }, [
      isTimelineScrubbing,
      renderCanvas,
      syncCurrentTimeToStore,
      syncMediaToVideoTime,
      takeModeEnabled,
      toTimelineTime,
      videoRef,
    ])

    const handleScrub = (value: number) => {
      if (takeModeEnabled) {
        setPlaybackUiTime(value)
        syncCurrentTimeToStore(value, true)
        syncTakeCompositionMedia(value, false)
        renderCanvas()
        return
      }
      if (videoRef.current) {
        videoRef.current.currentTime = toScreenSourceTime(value)
        setPlaybackUiTime(value)
        syncCurrentTimeToStore(value, true)
      }
      syncMediaToVideoTime(value, !!videoRef.current && !videoRef.current.paused)
    }

    const handleRewind = () => {
      const startTrimRegion = getTopRegionByPredicate(
        Object.values(cutRegions),
        timelineLanes,
        (r) => r.trimType === 'start',
      )
      const rewindTime = startTrimRegion ? startTrimRegion.startTime + startTrimRegion.duration : 0
      setPlaybackUiTime(rewindTime)
      syncCurrentTimeToStore(rewindTime, true)
      if (takeModeEnabled) {
        syncTakeCompositionMedia(rewindTime, false)
        renderCanvas()
        return
      }
      if (videoRef.current) {
        videoRef.current.currentTime = toScreenSourceTime(rewindTime)
      }
      syncMediaToVideoTime(rewindTime, !!videoRef.current && !videoRef.current.paused)
    }

    const previewTime = isPlaying ? playbackUiTime : currentTime
    const activeText = selectedRegionId ? textRegions[selectedRegionId] : undefined

    return (
      <div
        ref={previewContainerRef}
        data-fullscreen-preview={isPreviewFullScreen ? '' : undefined}
        className={cn(
          'w-full h-full flex flex-col items-center justify-center relative',
          isPreviewFullScreen && isCursorHidden && 'cursor-none',
        )}
      >
        <div
          id="preview-container"
          ref={previewStageRef}
          className="transition-all duration-300 ease-out flex items-center justify-center w-full flex-1 min-h-0 relative"
        >
          {videoUrl ? (
            <canvas
              ref={canvasRef}
              data-mcp-preview="true"
              width={previewRaster.width}
              height={previewRaster.height}
              style={{
                maxWidth: '100%',
                maxHeight: '100%',
                width: previewRaster.cssWidth,
                height: previewRaster.cssHeight,
              }}
              className="rounded-lg shadow-2xl"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-4 rounded-lg border-2 border-dashed border-border/40 bg-gradient-to-br from-muted/30 to-muted/10 text-muted-foreground backdrop-blur-sm">
              <IconShell active className="h-20 w-20 shadow-md">
                <Movie className="h-10 w-10 text-primary/60" />
              </IconShell>
              <div className="text-center space-y-1">
                <p className="text-lg font-semibold text-foreground/80">No project loaded</p>
                <p className="text-sm text-muted-foreground/70">Load a project to begin editing</p>
              </div>
            </div>
          )}
          {videoUrl && (
            <BlurOverlayEditor
              canvasRef={canvasRef}
              blurRegions={blurRegions}
              currentTime={previewTime}
              timelineLanes={timelineLanes}
              frameStyles={frameStyles}
              videoDimensions={videoDimensions}
              selectedRegionId={selectedRegionId}
              onSelectRegion={setSelectedRegionId}
              onUpdateRegion={(id, updates) => updateRegion(id, updates)}
            />
          )}
          {freezeFrameFailed && (
            <p role="status" className="absolute bottom-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground">
              Could not load the frozen frame.
            </p>
          )}
          {personSegmentationFailed && (
            <p role="status" className="absolute bottom-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground">
              Webcam background removal could not start.
            </p>
          )}
          {videoUrl && !isPlaying && activeText && isRegionActiveAtTime(activeText, previewTime) && (
            <TextOverlayEditor region={activeText} canvasRef={canvasRef} />
          )}
          {videoUrl && (
            <FloatingMonitorOverlayEditor
              canvasRef={canvasRef}
              regions={floatingMonitorRegions}
              monitors={floatingMonitors}
              currentTime={previewTime}
              timelineLanes={timelineLanes}
              selectedRegionId={selectedRegionId}
              onSelectRegion={setSelectedRegionId}
              onUpdateRegion={(id, updates) => updateRegion(id, updates)}
            />
          )}
        </div>

        {isEditingImageAsset ? (
          <img
            ref={assetImageRef}
            crossOrigin="anonymous"
            src={videoUrl || undefined}
            alt=""
            onLoad={(event) =>
              setVideoDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
            }
            style={{ display: 'none' }}
          />
        ) : (
          <video
            ref={videoRef}
            id="mcp-preview-source"
            crossOrigin="anonymous"
            src={videoUrl || undefined}
            onTimeUpdate={handleTimeUpdate}
            onSeeking={handleVideoSeeking}
            onSeeked={handleVideoSeeked}
            onLoadedMetadata={handleLoadedMetadata}
            onError={handleVideoError}
            onPlay={handleVideoPlay}
            onPause={handleVideoPause}
            onEnded={handleVideoEnded}
            style={{ display: 'none' }}
          />
        )}
        {audioUrl && (
          <audio
            ref={recordingAudioRef}
            crossOrigin="anonymous"
            src={voiceCleanupPreview === 'processed' && processedRecordingAudioUrl ? processedRecordingAudioUrl : audioUrl}
            onLoadedMetadata={handleRecordingAudioLoadedMetadata}
            onError={handleRecordingAudioError}
            style={{ display: 'none' }}
          />
        )}
        {systemAudioUrl && (
          <audio
            ref={systemAudioRef}
            crossOrigin="anonymous"
            src={systemAudioUrl}
            onLoadedMetadata={handleSystemAudioLoadedMetadata}
            onError={handleSystemAudioError}
            style={{ display: 'none' }}
          />
        )}
        {mediaAudioClip?.url && (
          <audio
            ref={mediaAudioRef}
            crossOrigin="anonymous"
            src={mediaAudioClip.url}
            onLoadedMetadata={handleMediaAudioLoadedMetadata}
            onError={handleMediaAudioError}
            style={{ display: 'none' }}
          />
        )}
        {webcamVideoUrl && (
          <video
            ref={webcamVideoRef}
            crossOrigin="anonymous"
            src={webcamVideoUrl}
            muted
            playsInline
            onLoadedMetadata={handleWebcamLoadedMetadata}
            onSeeked={renderCanvas}
            onError={handleWebcamVideoError}
            style={{ display: 'none' }}
          />
        )}
        {takeModeEnabled && takeTransitions.length > 0 && [
          ['transition:screen', videoUrl], ['transition:webcam', webcamVideoUrl],
        ].map(([key, url]) => url && key && (
          <video key={key} data-transition-source={key} src={url} crossOrigin="anonymous" muted playsInline preload="auto"
            ref={(element) => {
              if (element) transitionVideoRefs.current.set(key, element)
              else transitionVideoRefs.current.delete(key)
            }}
            onLoadedMetadata={() => syncTakeCompositionMedia(useEditorStore.getState().currentTime, useEditorStore.getState().isPlaying)}
            onSeeked={renderCanvas} style={{ display: 'none' }} />
        ))}
        {importedTakeAssets.map(({ takeId, monitor }) => (
          <video
            key={`take-source-${takeId}`}
            ref={(element) => {
              if (element) takeVideoRefs.current.set(takeId, element)
              else takeVideoRefs.current.delete(takeId)
            }}
            crossOrigin="anonymous"
            src={monitor.url}
            muted
            playsInline
            preload="auto"
            onLoadedMetadata={(event) => {
              const importedDuration = event.currentTarget.duration
              if (Number.isFinite(importedDuration) && importedDuration > 0 && importedDuration !== monitor.duration) {
                updateFloatingMonitor(monitor.id, {
                  duration: importedDuration,
                  timelineDuration: monitor.timelineDuration > 0 ? monitor.timelineDuration : importedDuration,
                })
              }
              syncTakeCompositionMedia(useEditorStore.getState().currentTime, false)
              renderCanvas()
            }}
            onSeeked={renderCanvas}
            onError={(event) => handleMediaLoadError(`Take source ${monitor.name}`, event.currentTarget)}
            style={{ display: 'none' }}
          />
        ))}
        {floatingMonitorSourceInstances.map(({ sourceKey, monitor }) =>
          monitor.kind === 'image' ? (
            <img
              key={sourceKey}
              crossOrigin="anonymous"
              ref={(element) => {
                if (element) floatingMonitorImageRefs.current.set(sourceKey, element)
                else floatingMonitorImageRefs.current.delete(sourceKey)
              }}
              src={monitor.url}
              alt=""
              style={{ display: 'none' }}
            />
          ) : (
            <video
              key={sourceKey}
              crossOrigin="anonymous"
              ref={(element) => {
                if (element) floatingMonitorVideoRefs.current.set(sourceKey, element)
                else floatingMonitorVideoRefs.current.delete(sourceKey)
              }}
              src={monitor.url}
              muted
              playsInline
              preload="metadata"
              onSeeked={queueMonitorCanvasRender}
              onLoadedMetadata={(event) => {
                const duration = event.currentTarget.duration
                if (Number.isFinite(duration) && duration > 0 && duration !== monitor.duration) {
                  updateFloatingMonitor(monitor.id, {
                    duration,
                    timelineDuration: monitor.timelineDuration > 0 ? monitor.timelineDuration : duration,
                  })
                }
                syncMediaToVideoTime(videoRef.current?.currentTime ?? currentTime, isPlaying)
                queueMonitorCanvasRender()
              }}
              style={{ display: 'none' }}
            />
          ),
        )}

        {/* Control bar */}
        {videoUrl && !isEditingImageAsset && (
          <div
            className={cn(
              'w-full mt-3 transition-opacity duration-200',
              isPreviewFullScreen && 'absolute bottom-6 left-0 right-0 mx-auto px-4 z-10',
              isPreviewFullScreen && !isControlBarVisible && 'opacity-0 pointer-events-none',
            )}
            style={{ maxWidth: isPreviewFullScreen ? 'min(90%, 800px)' : '100%' }}
          >
            <div
              className="mx-auto flex max-w-full items-center gap-2 rounded-lg border border-border/40 bg-card/95 px-3 py-2 shadow-md backdrop-blur-xl"
              style={{
                width: isPreviewFullScreen ? 'auto' : '100%',
                minWidth: 0,
              }}
            >
              <Button
                variant="ghost"
                size="icon"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                title="Play/Pause (Space)"
                className="icon-hover h-10 w-10 flex-shrink-0 rounded-md text-foreground hover:bg-accent hover:text-foreground"
              >
                {isPlaying ? <PlayerPause className="w-4 h-4" /> : <PlayerPlay className="w-4 h-4 ml-0.5" />}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleRewind}
                title="Rewind to Start"
                className="icon-hover h-10 w-10 flex-shrink-0 rounded-md text-foreground hover:bg-accent hover:text-foreground"
              >
                <RewindIcon className="w-4 h-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onSeekFrame('prev')}
                title="Previous Frame (J)"
                className="icon-hover h-10 w-10 flex-shrink-0 rounded-md text-foreground hover:bg-accent hover:text-foreground"
              >
                <PlayerSkipBack className="w-4 h-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onSeekFrame('next')}
                title="Next Frame (K)"
                className="icon-hover h-10 w-10 flex-shrink-0 rounded-md text-foreground hover:bg-accent hover:text-foreground"
              >
                <PlayerSkipForward className="w-4 h-4" />
              </Button>

              <SimpleTooltip
                content={
                  hasTakeSourceDuration
                    ? `Original: ${formatTime(sourceDuration, true)} · pós-render: ${formatTime(realDuration, true)}`
                    : realDuration < duration
                      ? `Tempo real pós-render: ${formatTime(realDuration, true)}`
                      : 'Sem cortes aplicados'
                }
              >
                <div className="ml-2 mr-4 flex min-w-[130px] items-baseline gap-1.5 whitespace-nowrap text-xs font-mono tabular-nums text-muted-foreground cursor-help">
                  <span className="text-foreground font-semibold">{formatTime(previewTime, true)}</span>
                  <span className="text-muted-foreground/50">/</span>
                  <span
                    title={hasTakeSourceDuration ? 'Tempo original' : 'Tempo total'}
                    className="text-muted-foreground"
                  >
                    {formatTime(hasTakeSourceDuration ? sourceDuration : duration, true)}
                  </span>
                  {(hasTakeSourceDuration || realDuration < duration) && (
                    <>
                      <span className="text-muted-foreground/50">→</span>
                      <span title="Tempo real pós-render" className="text-primary/80">
                        {formatTime(realDuration, true)}
                      </span>
                    </>
                  )}
                </div>
              </SimpleTooltip>
              <Slider
                aria-label="Preview position"
                min={0}
                max={duration}
                step={0.01}
                value={previewTime}
                onChange={handleScrub}
                disabled={duration === 0}
                className="flex-1"
              />
              {!isPreviewFullScreen && <AspectRatioControl />}
              <Button
                variant="ghost"
                size="icon"
                onClick={togglePreviewFullScreen}
                aria-label={isPreviewFullScreen ? 'Exit full screen' : 'Full screen preview'}
                className="icon-hover h-10 w-10 flex-shrink-0 rounded-md text-foreground hover:bg-accent hover:text-foreground"
              >
                {isPreviewFullScreen ? (
                  <ExitFullscreenIcon className="w-4 h-4" />
                ) : (
                  <FullscreenIcon className="w-4 h-4" />
                )}
              </Button>
            </div>
          </div>
        )}
      </div>
    )
  },
)
Preview.displayName = 'Preview'
