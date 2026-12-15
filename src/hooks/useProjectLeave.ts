import { useCallback, useEffect, useRef, useState } from 'react'
import { shallow } from 'zustand/shallow'
import { useShallow } from 'zustand/react/shallow'
import { useEditorStore } from '../store/editorStore'
import type { EditorState } from '../types'

export const getProjectEdits = (state: EditorState) => [
  state.frameStyles, state.aspectRatio, state.webcamLayout, state.webcamPosition, state.webcamStyles,
  state.isWebcamVisible, state.timelineLanes, state.zoomRegions, state.typingZoomEnabled, state.typingZoomMergeGapSeconds,
  state.typingZoomFollowStyle,
  state.cutRegions, state.speedRegions,
  state.blurRegions, state.swapRegions, state.temporalPropertiesRegions, state.changeSoundRegions,
  state.textRegions, state.freezeFrameRegions,
  state.mediaAudioClip, state.mediaAudioRegions, state.floatingMonitors, state.floatingMonitorRegions,
  state.volume, state.isMuted, state.systemAudioVolume, state.systemAudioMuted, state.cursorStyles,
  state.voiceCleanupPreset, state.voiceCleanupRumbleReduction,
  state.recordingSyncOffsetMs, state.systemAudioSyncOffsetMs, state.webcamSyncOffsetMs,
  state.takeModeEnabled, state.takes, state.takeTransitions, state.assetTimelineEditing,
]

type LeaveAction = 'home' | 'close'
type ProjectEdits = ReturnType<typeof getProjectEdits>

export function useProjectLeave() {
  const originalProjectPath = useEditorStore((state) => state.originalProjectPath)
  const hasProject = useEditorStore((state) => !!state.videoPath)
  const projectEdits = useEditorStore(useShallow(getProjectEdits))
  const [savedEdits, setSavedEdits] = useState<ProjectEdits | null>(null)
  const hasUnsavedChanges = hasProject && (!originalProjectPath || (savedEdits !== null && !shallow(projectEdits, savedEdits)))
  const [leaveAction, setLeaveAction] = useState<LeaveAction | null>(null)
  const afterSave = useRef<LeaveAction | null>(null)
  const allowUnload = useRef(false)
  const leaveDialog = useRef<HTMLDialogElement>(null)

  const leaveEditor = useCallback((action: LeaveAction) => {
    allowUnload.current = true
    if (action === 'home') window.electronAPI.openRecorder()
    else window.electronAPI.closeWindow()
  }, [])

  useEffect(() => {
    const preventUnsavedClose = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges || allowUnload.current) return
      event.preventDefault()
      event.returnValue = ''
      setLeaveAction('close')
    }
    window.addEventListener('beforeunload', preventUnsavedClose)
    return () => window.removeEventListener('beforeunload', preventUnsavedClose)
  }, [hasUnsavedChanges])

  useEffect(() => {
    const dialog = leaveDialog.current
    if (leaveAction && !dialog?.open) dialog?.showModal()
    else if (!leaveAction && dialog?.open) dialog.close()
  }, [leaveAction])

  const resetSavedEdits = useCallback(() => {
    setSavedEdits(getProjectEdits(useEditorStore.getState()))
    afterSave.current = null
  }, [])

  const rememberSavedEdits = useCallback((edits: ProjectEdits, unchangedDuringSave: boolean) => {
    setSavedEdits(edits)
    const action = afterSave.current
    afterSave.current = null
    if (action && unchangedDuringSave) leaveEditor(action)
  }, [leaveEditor])

  const cancelPendingLeave = useCallback(() => { afterSave.current = null }, [])

  return {
    originalProjectPath, hasProject, hasUnsavedChanges, leaveAction, leaveDialog,
    resetSavedEdits, rememberSavedEdits, cancelPendingLeave,
    requestHome: () => hasUnsavedChanges ? setLeaveAction('home') : leaveEditor('home'),
    dismissLeave: () => setLeaveAction(null),
    discardAndLeave: () => { if (leaveAction) leaveEditor(leaveAction) },
    saveAndLeave: () => {
      afterSave.current = leaveAction
      setLeaveAction(null)
    },
  }
}
