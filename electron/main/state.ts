/* eslint-disable @typescript-eslint/no-explicit-any */
// Manages global application state in a centralized way.

import { BrowserWindow, Tray } from 'electron'
import { ChildProcessWithoutNullStreams } from 'node:child_process'
import type { IMouseTracker } from './features/mouse-tracker'

// ADDED: Define RecordingGeometry type here for better reusability
export interface RecordingGeometry {
  x: number
  y: number
  width: number
  height: number
}

export interface RecordingSession {
  screenVideoPath: string
  metadataPath: string
  webcamVideoPath?: string
  audioPath?: string
  systemAudioPath?: string
  systemAudioTempPath?: string
  mediaAudioPath?: string
  recordingGeometry: RecordingGeometry
  scaleFactor: number // Display scale factor (for Windows DPI scaling)
  screenCaptureBackend?: string
  requestedScreenFps?: number
  recordingAudioCodec?: 'aac' | 'mp3'
  recordingAudioBitrateKbps?: 128 | 192 | 320
  recordingAudioSampleRate?: 44100 | 48000
  /** Positive values advance the webcam relative to the project timeline. */
  webcamSyncOffsetMs?: number
  originalProjectPath?: string
  takeModeEnabled?: boolean
  takeBoundaries?: number[]
  takeLastPtsSeconds?: number
  takeLastPtsMonotonicMs?: number
  takeRecordingReadyMonotonicMs?: number
  /** Shared post-start marker. Each value maps project timeline zero to the local source timestamp. */
  captureOriginMonotonicMs?: number
  /** Monotonic instant at which each source's own stream clock was zero, measured while capturing. */
  captureSourceStartMonotonicMs?: {
    screen?: number
    webcam?: number
    recording?: number
    systemAudio?: number
  }
  captureSourceOffsetsMs?: {
    screen: number
    webcam: number
    recording: number
    systemAudio: number
  }
  takeShortcut?: string
}

interface AppState {
  // Windows
  recorderWin: BrowserWindow | null
  takeToastWin: BrowserWindow | null
  recordingTimerWin: BrowserWindow | null
  editorWin: BrowserWindow | null
  renderWorker: BrowserWindow | null
  savingWin: BrowserWindow | null
  selectionWin: BrowserWindow | null
  exportProgressWin: BrowserWindow | null
  currentExportProgress: { progress: number; stage: string; exportSessionId?: string } | null

  // System
  tray: Tray | null
  exportTray: Tray | null

  // Processes & Streams
  ffmpegProcess: ChildProcessWithoutNullStreams | null
  ffmpegProcesses: ChildProcessWithoutNullStreams[]
  systemAudioHelperProcess: ChildProcessWithoutNullStreams | null
  mouseTracker: IMouseTracker | null

  // In-memory recording data
  recordedMouseEvents: any[]
  runtimeCursorImageMap: Map<string, any>

  // Recording State
  recordingStartTime: number
  originalCursorScale: number | null
  currentRecordingSession: RecordingSession | null
  currentEditorSessionFiles: RecordingSession | null

  // Flags
  isCleanupInProgress: boolean
}

export const appState: AppState = {
  recorderWin: null,
  takeToastWin: null,
  recordingTimerWin: null,
  editorWin: null,
  renderWorker: null,
  savingWin: null,
  selectionWin: null,
  exportProgressWin: null,
  currentExportProgress: null,
  tray: null,
  exportTray: null,
  ffmpegProcess: null,
  ffmpegProcesses: [],
  systemAudioHelperProcess: null,
  mouseTracker: null,
  recordedMouseEvents: [],
  runtimeCursorImageMap: new Map(),
  recordingStartTime: 0,
  originalCursorScale: null,
  currentRecordingSession: null,
  currentEditorSessionFiles: null,
  isCleanupInProgress: false,
}
