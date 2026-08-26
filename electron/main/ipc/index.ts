import { ipcMain } from 'electron'
import * as appHandlers from './handlers/app'
import * as audioWaveformHandlers from './handlers/audio-waveform'
import * as authHandlers from './handlers/auth'
import * as desktopHandlers from './handlers/desktop'
import * as exportHandlers from './handlers/export'
import * as fsHandlers from './handlers/file-system'
import * as mediaHandlers from './handlers/media'
import * as recordingHandlers from './handlers/recording'
import * as settingsHandlers from './handlers/settings'
import * as shellHandlers from './handlers/shell'

export function registerIpcHandlers() {
  // App & Window
  ipcMain.handle('app:getPath', appHandlers.handleGetPath)
  ipcMain.handle('app:getVersion', appHandlers.handleGetVersion)
  ipcMain.handle('app:getPlatform', appHandlers.handleGetPlatform)
  ipcMain.handle('app:getSystemMemoryInfo', appHandlers.handleGetSystemMemoryInfo)
  ipcMain.on('window:minimize', appHandlers.minimizeWindow)
  ipcMain.on('window:maximize', appHandlers.maximizeWindow)
  ipcMain.on('window:close', appHandlers.closeWindow)
  ipcMain.on('window:open-recorder', appHandlers.openRecorderWindow)
  ipcMain.handle('window:isMaximized', appHandlers.handleIsMaximized)
  ipcMain.on('window:update-title-bar-overlay', appHandlers.updateTitleBarOverlay)
  ipcMain.on('export-progress:set-collapsed', appHandlers.setExportProgressCollapsed)
  ipcMain.handle('export-progress:get-state', appHandlers.handleGetExportProgressState)

  // Auth
  ipcMain.handle('auth:get-session', authHandlers.handleAuthGetSession)
  ipcMain.handle('auth:start-login', authHandlers.handleAuthStartLogin)
  ipcMain.handle('auth:logout', authHandlers.handleAuthLogout)

  // Desktop
  ipcMain.handle('desktop:get-displays', desktopHandlers.getDisplays)
  ipcMain.handle('desktop:get-dshow-devices', desktopHandlers.getDshowDevices)
  ipcMain.handle('desktop:start-dshow-preview', desktopHandlers.startDshowPreview)
  ipcMain.handle('desktop:stop-dshow-preview', desktopHandlers.stopDshowPreview)
  ipcMain.handle('desktop:get-windows-audio-devices', desktopHandlers.getWindowsAudioDevices)
  ipcMain.handle('desktop:get-cursor-scale', desktopHandlers.handleGetCursorScale)
  ipcMain.on('desktop:set-cursor-scale', desktopHandlers.handleSetCursorScale)
  ipcMain.handle('dialog:showSaveDialog', desktopHandlers.showSaveDialog)
  ipcMain.handle('dialog:showOpenDialog', desktopHandlers.showOpenDialog)
  ipcMain.handle('video:get-frame', desktopHandlers.getVideoFrame)
  ipcMain.handle('audio:build-waveform', audioWaveformHandlers.handleBuildAudioWaveform)

  ipcMain.handle('desktop:get-cursor-themes', desktopHandlers.getCursorThemes)
  ipcMain.handle('desktop:load-cursor-theme', desktopHandlers.loadCursorTheme)
  ipcMain.handle('desktop:map-cursor-name-to-idc', desktopHandlers.handleMapCursorNameToIDC)

  // Recording
  ipcMain.handle('recording:start', recordingHandlers.handleStartRecording)
  ipcMain.handle('recording:analyze-capability', recordingHandlers.handleAnalyzeRecordingCapability)
  ipcMain.handle('recording:get-computer-audio-support', recordingHandlers.handleGetComputerAudioSupport)
  ipcMain.handle('recording:get-screen-encoder-status', recordingHandlers.handleGetScreenEncoderStatus)
  ipcMain.handle('recording:select-area', recordingHandlers.handleSelectArea)
  ipcMain.on('recording:stop', recordingHandlers.handleStopRecording)
  ipcMain.on('recording:toggle-timer', recordingHandlers.handleToggleRecordingTimer)
  ipcMain.handle('recording:load-from-file', recordingHandlers.handleLoadVideoFromFile)
  ipcMain.handle('recording:import-project', recordingHandlers.handleImportProject)
  ipcMain.handle('recording:import-project-file', recordingHandlers.handleImportProjectFile)
  ipcMain.handle('recording:list-recording-drafts', recordingHandlers.handleListRecordingDrafts)
  ipcMain.handle('recording:open-recording-draft', recordingHandlers.handleOpenRecordingDraft)
  ipcMain.handle('media:import-audio', mediaHandlers.handleImportMediaAudio)
  ipcMain.handle('media:import-video', mediaHandlers.handleImportMediaVideo)
  ipcMain.handle('media:prepare-take-video', mediaHandlers.handlePrepareTakeVideo)
  ipcMain.on('media:cancel-prepare-take-video', mediaHandlers.handleCancelPrepareTakeVideo)
  ipcMain.handle('media:import-image', mediaHandlers.handleImportMediaImage)

  // Export
  ipcMain.handle('export:start', exportHandlers.handleStartExport)
  ipcMain.handle('export:probe-source-video-info', exportHandlers.handleProbeSourceVideoInfo)

  // File System
  ipcMain.handle('fs:readFile', fsHandlers.handleReadFile)
  ipcMain.handle('fs:readFileBuffer', fsHandlers.handleReadFileBuffer)
  ipcMain.handle('fs:statFile', fsHandlers.handleStatFile)
  ipcMain.handle('fs:readFileChunk', fsHandlers.handleReadFileChunk)
  ipcMain.handle('fs:getRecordSaaSRootPath', fsHandlers.handleGetRecordSaaSRootPath)
  ipcMain.handle('fs:getDefaultRecordSaaSRootPath', fsHandlers.handleGetDefaultRecordSaaSRootPath)
  ipcMain.handle('fs:listSavedProjects', fsHandlers.handleListSavedProjects)
  ipcMain.handle('fs:validateProjectFolderName', fsHandlers.handleValidateProjectFolderName)
  ipcMain.handle('fs:resolveProjectFolder', fsHandlers.handleResolveProjectFolder)
  ipcMain.handle('fs:resolveExportOutputPath', fsHandlers.handleResolveExportOutputPath)
  ipcMain.handle('fs:saveProject', fsHandlers.handleSaveProject)

  // Settings & Presets
  ipcMain.handle('presets:load', settingsHandlers.loadPresets)
  ipcMain.handle('presets:save', settingsHandlers.savePresets)
  ipcMain.handle('settings:get', settingsHandlers.getSetting)
  ipcMain.on('settings:set', settingsHandlers.setSetting)

  // Shell
  ipcMain.on('shell:showItemInFolder', shellHandlers.showItemInFolder)
  ipcMain.on('shell:openExternal', shellHandlers.openExternal)
}
