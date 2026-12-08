import { useState, useEffect, useCallback } from 'react'
import { useEditorStore } from '../store/editorStore'
import { ExportSettings } from '../components/editor/ExportModal'

/**
 * Custom hook to manage the entire video export process.
 * It encapsulates state management, IPC listeners, and handler functions
 * related to exporting, cleaning up the EditorPage component.
 */
export const useExportProcess = () => {
  const [isModalOpen, setModalOpen] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<{
    success: boolean
    outputPath?: string
    error?: string
    duration?: number
  } | null>(null)

  const extractErrorMessage = (error: unknown): string => {
    if (error instanceof Error) return error.message
    if (typeof error === 'string') return error
    return 'Unknown export error'
  }

  // Effect to set up and tear down IPC listeners for export progress and completion
  useEffect(() => {
    const cleanProgressListener = window.electronAPI.onExportProgress(({ progress }) => {
      setProgress((currentProgress) => {
        const safeProgress = Number.isFinite(progress) ? progress : currentProgress
        if (Math.floor(safeProgress) === Math.floor(currentProgress)) {
          return currentProgress
        }
        return safeProgress
      })
    })

    const cleanCompleteListener = window.electronAPI.onExportComplete(({ success, outputPath, error, duration }) => {
      useEditorStore.getState().setPlaybackBlocked('export', false)
      setIsExporting(false)
      setProgress(100)
      setResult({ success, outputPath, error, duration })
    })

    return () => {
      cleanProgressListener()
      cleanCompleteListener()
      useEditorStore.getState().setPlaybackBlocked('export', false)
    }
  }, [])

  // Handler to initiate the export process
  const handleStartExport = useCallback(async (settings: ExportSettings, outputPath: string) => {
    const fullState = useEditorStore.getState()
    fullState.setPlaybackBlocked('export', true)
    const plainState = {
      platform: fullState.platform,
      videoPath: fullState.videoPath,
      metadata: fullState.metadata,
      videoDimensions: fullState.videoDimensions,
      duration: fullState.duration,
      frameStyles: fullState.frameStyles,
      aspectRatio: fullState.aspectRatio,
      zoomRegions: fullState.zoomRegions,
      typingZoomEnabled: fullState.typingZoomEnabled,
      typingZoomFollowStyle: fullState.typingZoomFollowStyle,
      cutRegions: fullState.cutRegions,
      speedRegions: fullState.speedRegions,
      blurRegions: fullState.blurRegions,
      textRegions: fullState.textRegions,
      freezeFrameRegions: fullState.freezeFrameRegions,
      swapRegions: fullState.swapRegions,
      temporalPropertiesRegions: fullState.temporalPropertiesRegions,
      timelineLanes: fullState.timelineLanes,
      webcamVideoPath: fullState.webcamVideoPath,
      webcamLayout: fullState.webcamLayout,
      webcamPosition: fullState.webcamPosition,
      webcamStyles: fullState.webcamStyles,
      isWebcamVisible: fullState.isWebcamVisible,
      recordingGeometry: fullState.recordingGeometry,
      cursorImages: fullState.cursorImages,
      cursorTheme: fullState.cursorTheme,
      cursorStyles: fullState.cursorStyles,
      syncOffset: fullState.syncOffset,
      audioPath: fullState.audioPath,
      audioUrl: fullState.audioUrl,
      volume: fullState.volume,
      isMuted: fullState.isMuted,
      voiceCleanupPreset: fullState.voiceCleanupPreset,
      voiceCleanupRumbleReduction: fullState.voiceCleanupRumbleReduction,
      systemAudioPath: fullState.systemAudioPath,
      systemAudioVolume: fullState.systemAudioVolume,
      systemAudioMuted: fullState.systemAudioMuted,
      recordingSyncOffsetMs: fullState.recordingSyncOffsetMs,
      systemAudioSyncOffsetMs: fullState.systemAudioSyncOffsetMs,
      webcamSyncOffsetMs: fullState.webcamSyncOffsetMs,
      captureSourceOffsetsMs: fullState.captureSourceOffsetsMs,
      mediaAudioClip: fullState.mediaAudioClip,
      mediaAudioRegions: fullState.mediaAudioRegions,
      changeSoundRegions: fullState.changeSoundRegions,
      takeModeEnabled: fullState.takeModeEnabled,
      sourceDuration: fullState.sourceDuration,
      takes: fullState.takes,
      takeTransitions: fullState.takeTransitions,
      floatingMonitors: fullState.floatingMonitors,
      floatingMonitorRegions: fullState.floatingMonitorRegions,
    }

    setResult(null)
    setIsExporting(true)
    setProgress(0)

    try {
      await window.electronAPI.startExport({
        projectState: plainState,
        exportSettings: settings,
        outputPath: outputPath,
      })
    } catch (e) {
      fullState.setPlaybackBlocked('export', false)
      console.error('Export invocation failed', e)
      const message = extractErrorMessage(e)
      setResult({
        success: false,
        error: `An error occurred while starting the export: ${message}`,
      })
      setIsExporting(false)
    }
  }, [])

  // Handler to cancel an ongoing export
  const handleCancelExport = () => {
    window.electronAPI.cancelExport()
  }

  // Handler to close the modal and reset its state
  const handleCloseModal = () => {
    if (result) {
      setResult(null)
    }
    setModalOpen(false)
  }

  return {
    isModalOpen,
    isExporting,
    progress,
    result,
    openExportModal: () => setModalOpen(true),
    closeExportModal: handleCloseModal,
    startExport: handleStartExport,
    cancelExport: handleCancelExport,
  }
}
