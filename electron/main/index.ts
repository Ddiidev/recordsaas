// Entry point of the Electron application.

import { app, BrowserWindow, protocol, Menu, screen, dialog } from 'electron'
import log from 'electron-log/main'
import fsSync from 'node:fs'
import Store from 'electron-store'
import { VITE_PUBLIC } from './lib/constants'
import { prepareExportExperimentLog } from './lib/export-experiment-log'
import { logRuntimeDiagnostics, setupLogging } from './lib/logging'
import { resolveMediaRequestPath } from './lib/media-url'
import { createMediaFileResponse } from './lib/media-response'
import { registerIpcHandlers } from './ipc'
import { createRecorderWindow } from './windows/recorder-window'
import { onAppQuit, startRecording, loadVideoFromFile } from './features/recording-manager'
import { initializeMouseTrackerDependencies } from './features/mouse-tracker'
import { appState } from './state'
import { initializeMcpServer, registerMcpServerExit } from './features/mcp-manager'

// --- Initialization ---
setupLogging()
app.setName('RecordSaaS')
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])

// Enable WebCodecs and the Wayland global-shortcut portal before app readiness.
const enabledFeatures = ['WebCodecs', 'WebCodecsExperimental']
if (process.platform === 'linux') enabledFeatures.push('GlobalShortcutsPortal')
app.commandLine.appendSwitch('enable-features', enabledFeatures.join(','))
app.commandLine.appendSwitch('enable-blink-features', 'WebCodecs,WebCodecsExperimental')

const store = new Store()
if (store.get('general.forceHighPerformanceGpu', false)) {
  app.commandLine.appendSwitch('force_high_performance_gpu', 'true')
}

const loggedMediaRequestPaths = new Set<string>()

const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {

    if (appState.recorderWin && !appState.recorderWin.isDestroyed()) {
      if (appState.recorderWin.isMinimized()) {
        appState.recorderWin.restore()
      }
      if (!appState.recorderWin.isVisible()) {
        appState.recorderWin.show()
      }
      appState.recorderWin.focus()
    } else {
      createRecorderWindow()
    }
  })
}

// --- App Lifecycle Events ---
app.on('window-all-closed', () => {
  log.info('[App] All windows closed. Quitting.')
  app.quit()
})

app.on('before-quit', onAppQuit)

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createRecorderWindow()
  }
})

app.whenReady().then(() => {
  log.info('[App] Ready. Initializing...')
  void logRuntimeDiagnostics()
  const exportExperimentLogPath = prepareExportExperimentLog()
  if (exportExperimentLogPath) {
    log.info(`[ExportExperiment] Fresh diagnostics log: ${exportExperimentLogPath}`)
  } else {
    log.warn('[ExportExperiment] Could not prepare diagnostics log.')
  }
  // Set Dock Menu on macOS
  if (process.platform === 'darwin') {
    const dockMenu = Menu.buildFromTemplate([
      {
        label: 'New Default Recording',
        click: () => {
          if (appState.editorWin && !appState.editorWin.isDestroyed()) {
            dialog.showErrorBox(
              'Action Not Allowed',
              'Please close the current editor session to start a new recording.',
            )
            appState.editorWin.focus()
            return
          }
          if (appState.currentRecordingSession) {
            dialog.showErrorBox('Recording in Progress', 'A recording is already in progress.')
            return
          }

          if (!appState.recorderWin || appState.recorderWin.isDestroyed()) {
            createRecorderWindow()
          }
          appState.recorderWin?.show()

          const primaryDisplay = screen.getPrimaryDisplay()
          startRecording({
            source: 'fullscreen',
            displayId: primaryDisplay.id,
            mic: undefined,
            webcam: undefined,
          })
        },
      },
      {
        label: 'Import Video File...',
        click: () => {
          if (appState.editorWin && !appState.editorWin.isDestroyed()) {
            dialog.showErrorBox('Action Not Allowed', 'Please close the current editor session to import a new video.')
            appState.editorWin.focus()
            return
          }
          if (appState.currentRecordingSession) {
            dialog.showErrorBox('Recording in Progress', 'A recording is already in progress.')
            return
          }

          if (!appState.recorderWin || appState.recorderWin.isDestroyed()) {
            createRecorderWindow()
          }
          appState.recorderWin?.show()
          loadVideoFromFile()
        },
      },
    ])
    if (app.dock) {
      app.dock.setMenu(dockMenu)
    }
  }

  // Initialize platform-specific dependencies asynchronously
  initializeMouseTrackerDependencies()

  // Register custom protocol for media files
  protocol.handle('media', async (request) => {
    const resourcePath = resolveMediaRequestPath(request.url, VITE_PUBLIC)
    if (resourcePath && fsSync.existsSync(resourcePath)) {
      if (!loggedMediaRequestPaths.has(resourcePath)) {
        loggedMediaRequestPaths.add(resourcePath)
        log.info(
          `[Protocol] Serving media file: ${request.url} -> ${resourcePath} range=${request.headers.get('range') || 'none'}`,
        )
      }
      return createMediaFileResponse(request, resourcePath)
    }

    log.error(`[Protocol] Could not find file for media request: ${request.url}`)
    return new Response('Media file not found.', { status: 404 })
  })

  registerIpcHandlers()
  registerMcpServerExit()
  createRecorderWindow()
  void initializeMcpServer().catch((error) => log.error('[MCP] Startup failed:', error))
})
