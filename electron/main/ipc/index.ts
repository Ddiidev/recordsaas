import { ipcMain, type IpcMainInvokeEvent, type IpcMainEvent } from 'electron'
import * as appHandlers from './handlers/app'
import * as audioWaveformHandlers from './handlers/audio-waveform'
import * as desktopHandlers from './handlers/desktop'
import * as exportHandlers from './handlers/export'
import * as fsHandlers from './handlers/file-system'
import * as mediaHandlers from './handlers/media'
import * as recordingHandlers from './handlers/recording'
import * as settingsHandlers from './handlers/settings'
import * as shellHandlers from './handlers/shell'
import { appState } from '../state'
import { configureMcpSettings, getMcpServerStatus, handleMcpEditorResponse, handleMcpJobUpdate, handleMcpProjectLoadResponse, importMcpProjectIntoEditor, importMcpVideoIntoEditor } from '../features/mcp-manager'
import { importMcpMediaAsset } from './handlers/media'

const isApplicationWindow = (event: IpcMainEvent | IpcMainInvokeEvent) =>
  event.sender === appState.editorWin?.webContents || event.sender === appState.recorderWin?.webContents

export function registerIpcHandlers() {
  ipcMain.handle('mcp:get-status', (event) => {
    if (!isApplicationWindow(event)) throw new Error('MCP status is only available to RecordSaaS windows.')
    return getMcpServerStatus()
  })
  ipcMain.handle('mcp:set-settings', (event, settings: { enabled?: boolean; port?: number }) => {
    if (!isApplicationWindow(event)) throw new Error('MCP settings are only available to RecordSaaS windows.')
    if (settings?.enabled !== undefined && typeof settings.enabled !== 'boolean') throw new Error('enabled must be a boolean.')
    if (settings?.port !== undefined && (!Number.isInteger(settings.port) || settings.port < 1024 || settings.port > 65535)) {
      throw new Error('Port must be an integer from 1024 to 65535.')
    }
    return configureMcpSettings(settings || {})
  })
  ipcMain.handle('mcp:import-media', async (event, input: { kind?: string; filePath?: string; prepareForTake?: boolean }) => {
    if (event.sender !== appState.editorWin?.webContents) throw new Error('Media import requires the active editor window.')
    if (input?.kind !== 'audio' && input?.kind !== 'image' && input?.kind !== 'video') throw new Error('kind must be audio, image or video.')
    if (typeof input.filePath !== 'string' || !input.filePath.trim()) throw new Error('filePath is required.')
    return importMcpMediaAsset(input.kind, input.filePath, input.kind === 'video' && input.prepareForTake === true)
  })
  ipcMain.handle('mcp:detect-audio-silences', (event, input: unknown) => {
    if (event.sender !== appState.editorWin?.webContents) throw new Error('Audio silence detection requires the active editor window.')
    return audioWaveformHandlers.handleDetectAudioSilences(event, input)
  })
  ipcMain.handle('mcp:import-project', (event, filePath: string) => {
    if (event.sender !== appState.editorWin?.webContents) throw new Error('Project import requires the active editor window.')
    if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('filePath is required.')
    return importMcpProjectIntoEditor(filePath)
  })
  ipcMain.handle('mcp:import-video', (event, filePath: string) => {
    if (event.sender !== appState.editorWin?.webContents) throw new Error('Video import requires the active editor window.')
    if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('filePath is required.')
    return importMcpVideoIntoEditor(filePath)
  })
  ipcMain.on('mcp:renderer-response', handleMcpEditorResponse)
  ipcMain.on('mcp:job-update', handleMcpJobUpdate)
  ipcMain.on('mcp:project-load-complete', handleMcpProjectLoadResponse)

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

  // Desktop
  ipcMain.handle('desktop:get-displays', desktopHandlers.getDisplays)
  ipcMain.handle('desktop:get-dshow-devices', desktopHandlers.getDshowDevices)
  ipcMain.handle('desktop:start-dshow-preview', desktopHandlers.startDshowPreview)
  ipcMain.handle('desktop:stop-dshow-preview', desktopHandlers.stopDshowPreview)
  ipcMain.handle('desktop:get-windows-audio-devices', desktopHandlers.getWindowsAudioDevices)
  ipcMain.handle('desktop:get-cursor-scale', desktopHandlers.handleGetCursorScale)
  ipcMain.handle('desktop:get-font-families', async (event) => {
    if (event.sender !== appState.editorWin?.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Font enumeration requires the active editor window.')
    }
    try {
      // This request originates when the user opens the font picker.
      return (await event.sender.executeJavaScript(`
        (async () => {
          if (typeof window.queryLocalFonts !== 'function') return []
          const fonts = await window.queryLocalFonts()
          return [...new Set(fonts.map((font) => font.family.trim()).filter(Boolean))]
            .sort((left, right) => left.localeCompare(right, undefined, { sensitivity: 'base' }))
        })()
      `, true)) as string[]
    } catch {
      return []
    }
  })
  ipcMain.on('desktop:set-cursor-scale', desktopHandlers.handleSetCursorScale)
  ipcMain.handle('dialog:showSaveDialog', desktopHandlers.showSaveDialog)
  ipcMain.handle('dialog:showOpenDialog', desktopHandlers.showOpenDialog)
  ipcMain.handle('video:get-frame', desktopHandlers.getVideoFrame)
  ipcMain.handle('audio:build-waveform', audioWaveformHandlers.handleBuildAudioWaveform)
  ipcMain.handle('audio:process-voice-cleanup', (event, input) => {
    if (event.sender !== appState.editorWin?.webContents) throw new Error('Voice cleanup requires the active editor window.')
    return audioWaveformHandlers.handleProcessVoiceCleanup(event, input)
  })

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
