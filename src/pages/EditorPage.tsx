import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react'
import { clearEditorHistory, useEditorStore } from '../store/editorStore'
import { Preview } from '../components/editor/Preview'
import { SidePanel } from '../components/editor/SidePanel'
import { Timeline } from '../components/editor/Timeline'
import { PreviewControls } from '../components/editor/PreviewControls'
import { UpdateNotification } from '../components/editor/UpdateNotification'
import { ExportButton } from '../components/editor/ExportButton'
import { ExportProjectButton } from '../components/editor/ExportProjectButton'
import { ExportModal } from '../components/editor/ExportModal'
import { WindowControls } from '../components/editor/WindowControls'
import { PresetModal } from '../components/editor/PresetModal'
import { SettingsModal } from '../components/settings/SettingsModal'
import { Stack3, Loader2, Check, Settings, Home, SplitView, Folder } from '@icons'
import { cn } from '../lib/utils'
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts'
import { getProjectEdits, useProjectLeave } from '../hooks/useProjectLeave'
import { useExportProcess } from '../hooks/useExportProcess'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { TooltipProvider, SimpleTooltip } from '../components/ui/tooltip'
import { useShallow } from 'zustand/react/shallow'
import { shallow } from 'zustand/shallow'
import { getMediaPathBasename, normalizeMediaPath } from '../lib/media-url'
import type { FloatingMonitor, FrameStyles } from '../types'
import { findTakeToSplit } from '../lib/takes'
import { dispatchMcpEditorRequest } from '../lib/mcp/dispatcher'
import type { McpEditorRequest } from '../types/mcp'

const generateDefaultProjectName = () => {
  const now = new Date()
  const timestamp = now.toISOString().replace(/[:.]/g, '-').replace('T', '-').slice(0, 16)
  return `RecordSaaS-${timestamp}`
}

const getProjectThumbnailTimeSeconds = (duration: number) => {
  if (!Number.isFinite(duration) || duration <= 0) return 0
  if (duration <= 2) return Math.max(0, duration / 2)
  return Math.min(1, duration - 0.1)
}

// Asset editing replaces the working timeline only in memory. Project files always
// serialize the main timeline plus the current asset draft.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const createCanonicalProjectSaveState = (storeState: any) => {
  const editing = storeState.assetTimelineEditing
  if (!editing) return { ...storeState }

  const monitor = storeState.floatingMonitors[editing.monitorId]
  const assetTimeline = {
    duration: storeState.duration,
    videoDimensions: storeState.videoDimensions,
    frameStyles: storeState.frameStyles,
    aspectRatio: storeState.aspectRatio,
    timelineLanes: storeState.timelineLanes,
    zoomRegions: storeState.zoomRegions,
    cutRegions: storeState.cutRegions,
    speedRegions: storeState.speedRegions,
    blurRegions: storeState.blurRegions,
    swapRegions: storeState.swapRegions,
    temporalPropertiesRegions: storeState.temporalPropertiesRegions,
    floatingMonitorRegions: storeState.floatingMonitorRegions,
    textRegions: storeState.textRegions,
    freezeFrameRegions: {},
    mediaAudioClip: storeState.mediaAudioClip,
    mediaAudioRegions: storeState.mediaAudioRegions,
    blurDefaults: editing.blurDefaults,
    swapDefaults: editing.swapDefaults,
    cursorStyles: storeState.cursorStyles,
    selectedRegionId: storeState.selectedRegionId,
  }

  return createCanonicalProjectSaveState({
    ...storeState,
    ...editing.mainProject,
    floatingMonitors: {
      ...storeState.floatingMonitors,
      ...(monitor
        ? {
            [editing.monitorId]: {
              ...monitor,
              duration: Math.max(monitor.duration, storeState.duration),
              timelineStart: 0,
              timelineDuration: storeState.duration,
              timeline: assetTimeline,
            },
          }
        : {}),
    },
    assetTimelineEditing: editing.mainProject.assetTimelineEditing,
    isPlaying: false,
  })
}

const serializeFrameStyles = (frameStyles: FrameStyles | undefined): FrameStyles | undefined => {
  const imagePath = frameStyles?.background?.imagePath
  if (!imagePath) return frameStyles

  const serializedImagePath = getMediaPathBasename(imagePath)
  return {
    ...frameStyles,
    background: {
      ...frameStyles.background,
      imagePath: serializedImagePath,
      imageUrl: serializedImagePath,
    },
  }
}

export function EditorPage() {
  const {
    loadProject,
    deleteRegion,
    initializePresets,
    initializeSettings,
    togglePlay,
    togglePreviewFullScreen,
    seekToNextFrame,
    seekToPreviousFrame,
    seekBackward,
    seekForward,
    finishAssetTimelineEdit,
  } = useEditorStore.getState()
  const { presetSaveStatus, duration, isPreviewFullScreen, assetTimelineEditing, editingAssetName } = useEditorStore(
    useShallow((state) => ({
      presetSaveStatus: state.presetSaveStatus,
      duration: state.duration,
      isPreviewFullScreen: state.isPreviewFullScreen,
      assetTimelineEditing: state.assetTimelineEditing,
      editingAssetName: state.assetTimelineEditing
        ? state.floatingMonitors[state.assetTimelineEditing.monitorId]?.name
        : null,
    })),
  )
  const { undo, redo } = useEditorStore.temporal.getState()
  const {
    isModalOpen: isExportModalOpen,
    isExporting,
    progress: exportProgress,
    result: exportResult,
    openExportModal,
    closeExportModal,
    startExport,
    cancelExport,
  } = useExportProcess()

  // Timeline lanes setup and management
  useEditorStore(
    useShallow((state) => ({
      lanes: state.timelineLanes,
      addLane: state.addTimelineLane,
      removeLane: state.removeTimelineLane,
      moveLane: state.moveTimelineLane,
    })),
  )

  const videoRef = useRef<HTMLVideoElement>(null)
  const readyForProjectSentRef = useRef(false)
  const lastProjectPayloadKeyRef = useRef<string | null>(null)
  const pendingProjectLoadRef = useRef<{ key: string; promise: Promise<void> } | null>(null)
  const activeMcpExportJobRef = useRef<string | null>(null)
  const [isPresetModalOpen, setPresetModalOpen] = useState(false)
  const [isSettingsModalOpen, setSettingsModalOpen] = useState(false)
  const [updateInfo, setUpdateInfo] = useState<{ version: string; url: string } | null>(null)
  const [platform, setPlatform] = useState<NodeJS.Platform | null>(null)
  const [isExportingProject, setIsExportingProject] = useState(false)
  const [isProjectNamePopupOpen, setProjectNamePopupOpen] = useState(false)
  const [projectExportName, setProjectExportName] = useState(generateDefaultProjectName)
  const [projectNameError, setProjectNameError] = useState<string | null>(null)
  const [isProjectNameValid, setProjectNameValid] = useState(true)
  const [isTimelineScrubbing, setIsTimelineScrubbing] = useState(false)
  const [sidebarVisible, setSidebarVisible] = useState(true)
  const [selectedZoomIds, setSelectedZoomIds] = useState<string[]>([])
  const selectedZoomIdsRef = useRef(selectedZoomIds)
  const handleZoomSelection = useCallback((ids: string[]) => {
    selectedZoomIdsRef.current = ids
    setSelectedZoomIds(ids)
    if (ids.length) setSidebarVisible(true)
  }, [])
  const clearZoomSelection = useCallback(() => {
    if (selectedZoomIdsRef.current.length) handleZoomSelection([])
  }, [handleZoomSelection])
  useEffect(() => useEditorStore.subscribe((state, previous) => {
    if (
      state.selectedRegionId !== previous.selectedRegionId ||
      state.selectedTakeId !== previous.selectedTakeId ||
      state.selectedTransition !== previous.selectedTransition ||
      state.metadata !== previous.metadata ||
      state.assetTimelineEditing !== previous.assetTimelineEditing ||
      state.takeModeEnabled !== previous.takeModeEnabled ||
      state.typingZoomEnabled !== previous.typingZoomEnabled
    ) {
      clearZoomSelection()
    } else if (state.zoomRegions !== previous.zoomRegions) {
      const ids = selectedZoomIdsRef.current
      const remaining = ids.filter((id) => Object.prototype.hasOwnProperty.call(state.zoomRegions, id))
      if (remaining.length !== ids.length) handleZoomSelection(remaining)
    }
  }), [clearZoomSelection, handleZoomSelection])
  const selectedTransition = useEditorStore((state) => state.selectedTransition)
  useEffect(() => { if (selectedTransition) setSidebarVisible(true) }, [selectedTransition])
  const {
    hasProject, originalProjectPath, hasUnsavedChanges, leaveAction, leaveDialog,
    requestHome, dismissLeave, discardAndLeave, saveAndLeave,
    resetSavedEdits, rememberSavedEdits, cancelPendingLeave,
  } = useProjectLeave()
  const isImportedProject = !!originalProjectPath
  const hasBlockingDialog = isSettingsModalOpen || isPresetModalOpen || isExportModalOpen ||
    isProjectNamePopupOpen || isExportingProject || Boolean(leaveAction)
  const blocksPlayback = hasBlockingDialog || isExporting

  useLayoutEffect(() => {
    useEditorStore.getState().setPlaybackBlocked('dialog', hasBlockingDialog)
  }, [hasBlockingDialog])

  useLayoutEffect(() => () => useEditorStore.getState().setPlaybackBlocked('dialog', false), [])

  useEffect(() => {
    if (!isProjectNamePopupOpen) return

    let cancelled = false
    const validateProjectName = async () => {
      const result = await window.electronAPI.validateProjectFolderName(projectExportName)
      if (cancelled) return
      setProjectNameValid(result.valid)
      setProjectNameError(result.valid ? null : result.error || 'Invalid project name.')
    }

    void validateProjectName()

    return () => {
      cancelled = true
    }
  }, [isProjectNamePopupOpen, projectExportName])

  const handleExportProject = useCallback(
    async (projectName?: string, silent = false): Promise<{ success: boolean; filePath?: string; error?: string }> => {
      try {
        setIsExportingProject(true)
        const storeState = useEditorStore.getState()
        const editsAtSave = getProjectEdits(storeState)
        const canonicalState = createCanonicalProjectSaveState(storeState)
        const {
          videoPath,
          metadataPath,
          audioPath,
          systemAudioPath,
          webcamVideoPath,
          mediaAudioClip,
          floatingMonitors,
          originalProjectPath,
          duration: projectDuration,
        } = canonicalState

        const mediaFiles = [
          videoPath,
          metadataPath,
          audioPath,
          systemAudioPath,
          webcamVideoPath,
          mediaAudioClip?.path,
          ...Object.values(floatingMonitors as Record<string, FloatingMonitor>).flatMap((monitor) => [
            monitor.path,
            monitor.timeline?.mediaAudioClip?.path,
            monitor.timeline?.frameStyles?.background?.imagePath,
          ]),
          canonicalState.frameStyles?.background?.imagePath,
        ]
          .map((filePath) => normalizeMediaPath(filePath))
          .filter((filePath): filePath is string => Boolean(filePath))

        let targetFolder = originalProjectPath
        const filesToExport = mediaFiles

        if (!targetFolder) {
          const resolvedProjectFolder = await window.electronAPI.resolveProjectFolder(projectName || projectExportName)
          if (!resolvedProjectFolder.success || !resolvedProjectFolder.targetFolder) {
            setProjectNameError(resolvedProjectFolder.error || 'Invalid project name.')
            setProjectNameValid(false)
            return { success: false, error: resolvedProjectFolder.error || 'Invalid project name.' }
          }

          targetFolder = resolvedProjectFolder.targetFolder
          setProjectExportName(resolvedProjectFolder.normalizedName || projectName || projectExportName)
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const stateToSave = { ...canonicalState } as any
        delete stateToSave.cursorBitmapsToRender
        delete stateToSave.assetTimelineEditing
        delete stateToSave.cameraCompareMode
        delete stateToSave.voiceCleanupPreview
        delete stateToSave.voiceCleanupPreviewStatus
        stateToSave.events = storeState.metadata
        stateToSave.textCaretEvents = storeState.textCaretEvents.map((event) => ({
          ...event,
          timestamp: event.timestamp * 1000,
        }))
        delete stateToSave.metadata

        if (stateToSave.videoPath) stateToSave.videoPath = getMediaPathBasename(stateToSave.videoPath)
        if (stateToSave.metadataPath) stateToSave.metadataPath = getMediaPathBasename(stateToSave.metadataPath)
        if (stateToSave.audioPath) stateToSave.audioPath = getMediaPathBasename(stateToSave.audioPath)
        if (stateToSave.systemAudioPath) {
          const serializedSystemAudioPath = getMediaPathBasename(stateToSave.systemAudioPath)
          stateToSave.systemAudioPath = serializedSystemAudioPath
          stateToSave.systemAudioUrl = `media://${serializedSystemAudioPath}`
        }
        if (stateToSave.webcamVideoPath) stateToSave.webcamVideoPath = getMediaPathBasename(stateToSave.webcamVideoPath)
        if (stateToSave.mediaAudioClip?.path) {
          const serializedMediaPath = getMediaPathBasename(stateToSave.mediaAudioClip.path)
          stateToSave.mediaAudioClip = {
            ...stateToSave.mediaAudioClip,
            path: serializedMediaPath,
            url: `media://${serializedMediaPath}`,
          }
        }
        stateToSave.frameStyles = serializeFrameStyles(stateToSave.frameStyles)
        stateToSave.floatingMonitors = Object.fromEntries(
          Object.entries((stateToSave.floatingMonitors as Record<string, FloatingMonitor> | undefined) || {}).map(
            ([monitorId, monitor]) => {
              const serializedPath = getMediaPathBasename(monitor.path)
              return [
                monitorId,
                {
                  ...monitor,
                  path: serializedPath,
                  url: `media://${serializedPath}`,
                  timeline: monitor.timeline
                    ? {
                        ...monitor.timeline,
                        frameStyles: serializeFrameStyles(monitor.timeline.frameStyles),
                        mediaAudioClip: monitor.timeline.mediaAudioClip
                          ? {
                              ...monitor.timeline.mediaAudioClip,
                              path: getMediaPathBasename(monitor.timeline.mediaAudioClip.path),
                              url: `media://${getMediaPathBasename(monitor.timeline.mediaAudioClip.path)}`,
                            }
                          : null,
                      }
                    : undefined,
                },
              ]
            },
          ),
        )

        const projectData = JSON.stringify(stateToSave, null, 2)

        const saveResult = await window.electronAPI.saveProject(targetFolder, projectData, filesToExport, {
          thumbnailSourcePath: normalizeMediaPath(videoPath) || null,
          thumbnailTimeSeconds: getProjectThumbnailTimeSeconds(projectDuration),
          confirmReplaceExisting: !originalProjectPath,
          allowPrompt: !silent,
        })

        if (saveResult.success) {
          if (useEditorStore.getState().videoPath !== videoPath) return { success: true, filePath: targetFolder }
          const unchangedDuringSave = shallow(editsAtSave, getProjectEdits(useEditorStore.getState()))
          if (!originalProjectPath) {
            useEditorStore.getState().setOriginalProjectPath(targetFolder)
            if (!silent) window.electronAPI.showItemInFolder(targetFolder)
          }
          if (storeState.assetTimelineEditing && unchangedDuringSave) {
            useEditorStore.getState().finishAssetTimelineEdit()
          }
          rememberSavedEdits(unchangedDuringSave ? getProjectEdits(useEditorStore.getState()) : editsAtSave, unchangedDuringSave)
          setProjectNamePopupOpen(false)
          return { success: true, filePath: targetFolder }
        } else if (saveResult.canceled) {
          cancelPendingLeave()
          if (!silent) setProjectNamePopupOpen(!originalProjectPath)
          return { success: false, error: 'Project save was cancelled.' }
        } else {
          cancelPendingLeave()
          const errorMessage = saveResult.error || 'Project save failed.'
          if (!silent) alert(`Failed to export project: ${errorMessage}`)
          return { success: false, error: errorMessage }
        }
      } catch (error: unknown) {
        console.error(error)
        cancelPendingLeave()
        const errorMessage = error instanceof Error ? error.message : 'Unknown error'
        if (!silent) alert(`Error: ${errorMessage}`)
        return { success: false, error: errorMessage }
      } finally {
        setIsExportingProject(false)
      }
    },
    [cancelPendingLeave, projectExportName, rememberSavedEdits],
  )

  const handleExportProjectButtonClick = useCallback(() => {
    if (!useEditorStore.getState().videoPath || isExportingProject) return
    const originalProjectPath = useEditorStore.getState().originalProjectPath
    if (originalProjectPath) {
      void handleExportProject()
      return
    }

    setProjectExportName(generateDefaultProjectName())
    setProjectNameError(null)
    setProjectNameValid(true)
    setProjectNamePopupOpen(true)
  }, [handleExportProject, isExportingProject])

  const handleConfirmProjectExport = useCallback(async () => {
    const validation = await window.electronAPI.validateProjectFolderName(projectExportName)
    if (!validation.valid) {
      setProjectNameValid(false)
      setProjectNameError(validation.error || 'Invalid project name.')
      return
    }

    await handleExportProject(validation.normalizedName || projectExportName)
  }, [handleExportProject, projectExportName])

  useEffect(() => {
    const cleanup = window.electronAPI.onMcpRequest((request: McpEditorRequest) => {
      void dispatchMcpEditorRequest(request, {
        getSelectedZoomIds: () => selectedZoomIdsRef.current,
        selectZooms: handleZoomSelection,
        saveProject: (name) => handleExportProject(name || generateDefaultProjectName(), true),
        startExport: async (settings, outputPath, jobId) => {
          if (isExporting || activeMcpExportJobRef.current) throw new Error('An export is already running.')
          activeMcpExportJobRef.current = jobId
          void startExport(settings, outputPath).catch((error: unknown) => {
            window.electronAPI.reportMcpJobUpdate({ jobId, error: error instanceof Error ? error.message : String(error) })
            activeMcpExportJobRef.current = null
          })
        },
        cancelExport: () => {
          if (!isExporting && !activeMcpExportJobRef.current) throw new Error('No export is running.')
          cancelExport()
        },
      }).then(
        (response) => window.electronAPI.sendMcpResponse({ id: request.id, ...response }),
        (error: unknown) => window.electronAPI.sendMcpResponse({
          id: request.id,
          error: error instanceof Error ? error.message : String(error),
        }),
      )
    })
    return cleanup
  }, [cancelExport, handleExportProject, handleZoomSelection, isExporting, startExport])

  useEffect(() => {
    const jobId = activeMcpExportJobRef.current
    if (!jobId) return
    if (isExporting) {
      window.electronAPI.reportMcpJobUpdate({ jobId, progress: exportProgress })
      return
    }
    if (!exportResult) return
    if (exportResult.success) {
      window.electronAPI.reportMcpJobUpdate({ jobId, result: exportResult })
    } else {
      window.electronAPI.reportMcpJobUpdate({ jobId, error: exportResult.error || 'Export failed.' })
    }
    activeMcpExportJobRef.current = null
  }, [exportProgress, exportResult, isExporting])

  const handleDeleteSelectedRegion = useCallback(() => {
    const state = useEditorStore.getState()
    if (state.selectedTakeId) {
      state.deleteTake(state.selectedTakeId)
      return
    }
    const currentSelectedId = state.selectedRegionId
    if (currentSelectedId) {
      deleteRegion(currentSelectedId)
    }
  }, [deleteRegion])

  const handleSplitAtPlayhead = useCallback(() => {
    const state = useEditorStore.getState()
    if (state.takeModeEnabled && !state.assetTimelineEditing && (state.selectedTakeId || !state.selectedRegionId)) {
      const target = findTakeToSplit(state.takes, state.takeTransitions, state.currentTime, state.selectedTakeId)
      if (target) state.splitTake(target.take.id, state.currentTime - target.start)
      return
    }
    const selectedId = state.selectedRegionId
    if (!selectedId) return
    const time = state.currentTime
    if (state.floatingMonitorRegions[selectedId]) {
      state.splitFloatingMonitorRegion(selectedId, time)
    } else if (state.mediaAudioRegions[selectedId]) {
      state.splitMediaAudioRegion(selectedId, time)
    } else if (state.changeSoundRegions[selectedId]) {
      state.splitChangeSoundRegion(selectedId, time)
    } else if (state.textRegions[selectedId] || state.freezeFrameRegions[selectedId]) {
      state.splitTextOrFreezeRegion(selectedId, time)
    }
  }, [])

  const handleSeekFrame = useCallback(
    (direction: 'next' | 'prev') => {
      if (direction === 'next') {
        seekToNextFrame()
      } else {
        seekToPreviousFrame()
      }
      if (videoRef.current && !useEditorStore.getState().takeModeEnabled) {
        const state = useEditorStore.getState()
        videoRef.current.currentTime = state.currentTime + Math.max(0, state.captureSourceOffsetsMs?.screen || 0) / 1000
      }
    },
    [seekToNextFrame, seekToPreviousFrame],
  )

  const handleSeekByTime = useCallback(
    (seconds: number) => {
      const state = useEditorStore.getState()
      const video = state.takeModeEnabled ? null : videoRef.current
      const screenOffset = Math.max(0, state.captureSourceOffsetsMs?.screen || 0) / 1000
      if (state.isPreviewFullScreen) {
        const time = video && state.isPlaying ? video.currentTime - screenOffset : state.currentTime
        state.setCurrentTime(Math.max(0, Math.min(state.duration, time + seconds)))
      } else if (seconds > 0) {
        seekForward(seconds)
      } else {
        seekBackward(Math.abs(seconds))
      }
      if (video) {
        video.currentTime = useEditorStore.getState().currentTime + screenOffset
      }
    },
    [seekForward, seekBackward],
  )

  useKeyboardShortcuts(
    blocksPlayback ? {} : {
      'ctrl+s': handleExportProjectButtonClick,
      delete: handleDeleteSelectedRegion,
      backspace: handleDeleteSelectedRegion,
      s: (e) => {
        e.preventDefault()
        handleSplitAtPlayhead()
      },
      ' ': (e) => {
        e.preventDefault()
        togglePlay()
      },
      j: () => handleSeekFrame('prev'),
      k: () => handleSeekFrame('next'),
      arrowleft: () => handleSeekByTime(-1),
      arrowright: () => handleSeekByTime(1),
      f: () => togglePreviewFullScreen(),
      'ctrl+z': (e) => {
        e.preventDefault()
        undo()
      },
      'ctrl+y': (e) => {
        e.preventDefault()
        redo()
      },
      'ctrl+shift+z': (e) => {
        e.preventDefault()
        redo()
      },
      'ctrl+d': () => {
        const state = useEditorStore.getState()
        if (state.selectedTakeId) state.duplicateTake(state.selectedTakeId)
      },
      'alt+arrowleft': () => {
        const state = useEditorStore.getState()
        if (state.selectedTakeId) state.moveTake(state.selectedTakeId, 'left')
      },
      'alt+arrowright': () => {
        const state = useEditorStore.getState()
        if (state.selectedTakeId) state.moveTake(state.selectedTakeId, 'right')
      },
      f2: () => {
        const state = useEditorStore.getState()
        const take = state.takes.find((candidate) => candidate.id === state.selectedTakeId)
        if (!take) return
        const name = window.prompt('Take name', take.name || '')
        if (name !== null) state.renameTake(take.id, name)
      },
    },
    [
      handleDeleteSelectedRegion,
      handleSplitAtPlayhead,
      undo,
      redo,
      togglePlay,
      handleSeekFrame,
      handleSeekByTime,
      togglePreviewFullScreen,
    ],
  )

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isPreviewFullScreen) {
        togglePreviewFullScreen()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isPreviewFullScreen, togglePreviewFullScreen])

  useEffect(() => {
    const cleanup = window.electronAPI.onUpdateAvailable((info: { version: string; url: string }) => {
      setUpdateInfo(info)
    })
    return () => cleanup()
  }, [])

  useEffect(() => {
    window.electronAPI.getPlatform().then(setPlatform)
    initializeSettings()
    const cleanup = window.electronAPI.onProjectOpen(async (payload) => {
      const payloadKey = [
        payload.videoPath,
        payload.metadataPath,
        payload.webcamVideoPath,
        payload.audioPath,
        payload.systemAudioPath,
        payload.originalProjectPath,
      ].join('\0')
      try {
        if (lastProjectPayloadKeyRef.current !== payloadKey) {
          if (pendingProjectLoadRef.current?.key !== payloadKey) {
            const previousLoad = pendingProjectLoadRef.current?.promise
            const promise = (async () => {
              if (previousLoad) await previousLoad.catch(() => undefined)
              console.info(`[EditorPage] Received project payload: ${payload.videoPath}`)
              await initializePresets()
              await loadProject(payload)
              if (payload.mcpRequestId) {
                await new Promise<void>((resolve, reject) => {
                  const ready = () => {
                    const state = useEditorStore.getState()
                    return state.videoPath === payload.videoPath && state.sourceDuration > 0 && state.videoDimensions.width > 0 && state.videoDimensions.height > 0
                  }
                  if (ready()) { resolve(); return }
                  const timeout = window.setTimeout(() => {
                    unsubscribe()
                    reject(new Error('The project media did not load within 30 seconds. Check that its video format is supported.'))
                  }, 30_000)
                  const unsubscribe = useEditorStore.subscribe(() => {
                    if (!ready()) return
                    window.clearTimeout(timeout)
                    unsubscribe()
                    resolve()
                  })
                })
              }
              clearEditorHistory()
              resetSavedEdits()
              lastProjectPayloadKeyRef.current = payloadKey
            })()
            pendingProjectLoadRef.current = { key: payloadKey, promise }
          }
          await pendingProjectLoadRef.current.promise
        }
        if (payload.mcpRequestId) window.electronAPI.reportMcpProjectLoad(payload.mcpRequestId)
      } catch (error) {
        if (payload.mcpRequestId) {
          window.electronAPI.reportMcpProjectLoad(payload.mcpRequestId, error instanceof Error ? error.message : String(error))
        }
        console.error('[EditorPage] Could not load project payload:', error)
      } finally {
        if (pendingProjectLoadRef.current?.key === payloadKey) pendingProjectLoadRef.current = null
      }
    })
    if (!readyForProjectSentRef.current) {
      readyForProjectSentRef.current = true
      window.electronAPI.editorReadyForProject()
    }
    return () => cleanup()
  }, [loadProject, initializePresets, initializeSettings, resetSavedEdits])

  const getPresetButtonContent = () => {
    switch (presetSaveStatus) {
      case 'saving':
        return (
          <>
            <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Saving...
          </>
        )
      case 'saved':
        return (
          <>
            <Check className="w-4 h-4 mr-2" /> Saved!
          </>
        )
      default:
        return (
          <>
            <Stack3 className="w-4 h-4 mr-2" /> Presets
          </>
        )
    }
  }

  const renderHeaderActions = () => {
    if (assetTimelineEditing) {
      return [
        <div
          key="asset-editor-label"
          className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-sm font-semibold text-violet-600"
        >
          Editando asset: {editingAssetName || 'Vídeo'}
        </div>,
        <Button
          key="finish-asset-edit"
          onClick={finishAssetTimelineEdit}
          className="bg-violet-600 text-white hover:bg-violet-500"
        >
          Concluir edição
        </Button>,
      ]
    }
    const actions = [
      <div key="export-project" className="relative z-[1100]">
        <ExportProjectButton
          isImportedProject={isImportedProject}
          isExporting={isExportingProject}
          onClick={handleExportProjectButtonClick}
          disabled={duration <= 0}
        />
        {isProjectNamePopupOpen && !isImportedProject && (
          <div className="absolute left-0 top-11 z-[1200] w-80 rounded-lg border border-border bg-background p-3 shadow-xl">
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground" htmlFor="project-export-name">
                  Project name
                </label>
                <Input
                  id="project-export-name"
                  value={projectExportName}
                  disabled={isExportingProject}
                  onChange={(event) => setProjectExportName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && isProjectNameValid && !isExportingProject) {
                      void handleConfirmProjectExport()
                    }
                    if (event.key === 'Escape' && !isExportingProject) {
                      cancelPendingLeave()
                      setProjectNamePopupOpen(false)
                    }
                  }}
                  autoFocus
                  className="mt-1 h-9"
                />
                {projectNameError && <p className="mt-1 text-xs text-red-500">{projectNameError}</p>}
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    cancelPendingLeave()
                    setProjectNamePopupOpen(false)
                  }}
                  disabled={isExportingProject}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={() => void handleConfirmProjectExport()}
                  disabled={!isProjectNameValid || isExportingProject}
                >
                  {isExportingProject ? (
                    <>
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Saving...
                    </>
                  ) : (
                    'Save Project'
                  )}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>,
      <ExportButton key="export" isExporting={isExporting} onClick={openExportModal} disabled={duration <= 0} />,
      <Button
        key="presets"
        variant="secondary"
        size="sm"
        onClick={() => setPresetModalOpen(true)}
        disabled={presetSaveStatus === 'saving'}
        className={cn(
          'transition-all duration-300 w-[110px] h-8 font-medium shadow-sm border border-dashed hover:border-green-500',
          presetSaveStatus === 'saved' ? 'bg-green-500/15 border-green-500/30' : 'border-green-500/50',
          'text-green-600 dark:text-green-400 shadow-green-500/10',
        )}
      >
        {getPresetButtonContent()}
      </Button>,
      <SimpleTooltip key="settings" content="Settings">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setSettingsModalOpen(true)}
          aria-label="Open Settings"
          className={cn(
            'h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-accent/50 rounded-lg border border-border shadow-sm',
          )}
        >
          <Settings className="w-4 h-4" />
        </Button>
      </SimpleTooltip>,
      <div key="separator" className="w-px h-6 bg-border mx-1" />,
      <SimpleTooltip key="home" content="Home">
        <Button
          variant="ghost"
          size="icon"
          onClick={requestHome}
          aria-label="Home"
          className={cn(
            'h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-accent/50 rounded-lg border border-border shadow-sm',
          )}
        >
          <Home className="w-4 h-4" />
        </Button>
      </SimpleTooltip>,
      updateInfo && <UpdateNotification key="update" info={updateInfo} />,
    ].filter(Boolean)

    return actions
  }

  const showCustomWindowControls = platform === 'linux' || platform === 'darwin'

  return (
    <TooltipProvider delayDuration={400}>
      <main className="h-screen w-screen bg-background flex flex-col overflow-hidden select-none">
        {/*
          Instead of conditionally rendering the entire layout, we now render it once
          and use CSS classes to hide/show elements and expand the preview for fullscreen.
          This prevents components like SidePanel from unmounting, preserving their internal state.
        */}
        <header
          className={cn(
            'relative z-[1000] h-12 flex-shrink-0 border-b border-border/50 bg-card/80 backdrop-blur-xl flex items-center justify-between px-3 shadow-xs',
            isPreviewFullScreen && 'hidden', // Hide header in fullscreen
          )}
          style={{ WebkitAppRegion: 'drag' }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2" style={{ WebkitAppRegion: 'no-drag' }}>
            {renderHeaderActions()}
          </div>

          {/* Centered Title */}
          <div className="pointer-events-none absolute left-1/2 top-1/2 max-w-[32%] -translate-x-1/2 -translate-y-1/2 text-center">
            <h1 className="truncate text-sm font-bold tracking-tight text-foreground">
              {originalProjectPath
                ? getMediaPathBasename(originalProjectPath)
                : hasProject ? 'Untitled project' : <>Record<span className="text-primary">SaaS</span></>}
            </h1>
            {hasProject && <p className="text-[11px] text-muted-foreground" role="status">{isExportingProject ? 'Saving…' : hasUnsavedChanges ? 'Unsaved changes' : 'Saved'}</p>}
          </div>

          <div className="flex flex-1 items-center justify-end gap-2">
            <SimpleTooltip content={sidebarVisible ? 'Hide inspector' : 'Show inspector'}>
              <Button
                variant="toolbar"
                size="icon"
                className="icon-hover h-8 w-8"
                aria-label={sidebarVisible ? 'Hide inspector' : 'Show inspector'}
                aria-controls="editor-inspector"
                aria-expanded={sidebarVisible}
                onClick={() => setSidebarVisible((visible) => !visible)}
                style={{ WebkitAppRegion: 'no-drag' }}
              >
                <SplitView className="h-4 w-4" />
              </Button>
            </SimpleTooltip>
            {showCustomWindowControls ? (
              <WindowControls />
            ) : platform === 'win32' ? (
              <div
                className="shrink-0"
                style={{ width: 'calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, calc(100vw - 138px)))' }}
                aria-hidden="true"
              />
            ) : null}
          </div>
        </header>

        <div className={cn('flex flex-row-reverse flex-1 overflow-hidden', isPreviewFullScreen && 'h-full w-full')}>
          <div id="editor-inspector"
            className={cn(
              'w-[28rem] flex-shrink-0 bg-sidebar border-l border-sidebar-border overflow-hidden',
              (isPreviewFullScreen || !sidebarVisible) && 'hidden',
            )}
          >
            <SidePanel selectedZoomIds={selectedZoomIds} onClearZoomSelection={clearZoomSelection} />
          </div>
          <div className="flex-1 flex flex-col overflow-hidden bg-background">
            <div
              className={cn(
                'flex-1 flex items-center justify-center p-6 overflow-hidden min-h-0',
                // Make the preview container expand to fill the screen in fullscreen mode
                isPreviewFullScreen && 'fixed inset-0 z-50 bg-black p-0',
              )}
            >
              <Preview videoRef={videoRef} onSeekFrame={handleSeekFrame} isTimelineScrubbing={isTimelineScrubbing}
                suspendRendering={isExporting} />
            </div>
            <div className={cn('flex-shrink-0', isPreviewFullScreen && 'hidden')}>
              <PreviewControls onSplit={handleSplitAtPlayhead}
                shortcutsEnabled={!blocksPlayback} />
            </div>
            <div
              className={cn(
                'flex-shrink-0 bg-card/60 border-t border-border/50 backdrop-blur-sm overflow-hidden',
                isPreviewFullScreen && 'hidden', // Hide Timeline in fullscreen
              )}
            >
              <Timeline
                videoRef={videoRef}
                onScrubStateChange={setIsTimelineScrubbing}
                selectedZoomIds={selectedZoomIds}
                onZoomSelectionChange={handleZoomSelection}
              />
            </div>
          </div>
        </div>

        <dialog
          ref={leaveDialog}
          aria-labelledby="leave-editor-title"
          className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md overflow-hidden rounded-xl border border-border bg-card p-0 text-card-foreground shadow-2xl backdrop:bg-black/30 backdrop:backdrop-blur-[2px]"
          onCancel={dismissLeave}
        >
          <div className="flex items-center gap-3 border-b border-border bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-6">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Folder className="h-5 w-5" />
            </span>
            <h2 id="leave-editor-title" className="text-lg font-semibold">Save changes before leaving?</h2>
          </div>
          <div className="flex flex-wrap justify-end gap-2 bg-muted/20 p-4">
            <Button variant="secondary" autoFocus onClick={dismissLeave}>Cancel</Button>
            <Button variant="outline" onClick={discardAndLeave}>Discard changes</Button>
            <Button onClick={() => {
              saveAndLeave()
              handleExportProjectButtonClick()
            }}>Save and leave</Button>
          </div>
        </dialog>
        <SettingsModal isOpen={isSettingsModalOpen} onClose={() => setSettingsModalOpen(false)} />
        <PresetModal isOpen={isPresetModalOpen} onClose={() => setPresetModalOpen(false)} />
        <ExportModal
          isOpen={isExportModalOpen}
          onClose={closeExportModal}
          onStartExport={startExport}
          onCancelExport={cancelExport}
          isExporting={isExporting}
          progress={exportProgress}
          result={exportResult}
        />
      </main>
    </TooltipProvider>
  )
}
