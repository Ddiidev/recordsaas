// Sets up the logging system.

import { app, screen } from 'electron'
import log from 'electron-log/main'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const DIAGNOSTIC_BUILD_ID = 'gpu-adapter-mismatch-2026-08-25-r1'

export function getLogsDirectory() {
  const executableDirectory = app.isPackaged ? path.dirname(process.execPath) : process.cwd()
  const logsDirectory = path.join(executableDirectory, 'logs')
  fs.mkdirSync(logsDirectory, { recursive: true })
  return logsDirectory
}

export function getMainLogFilePath() {
  return path.join(getLogsDirectory(), 'recordsaas-main.log')
}

export function setupLogging() {
  const logFilePath = getMainLogFilePath()

  log.transports.file.level = 'debug'
  log.transports.file.format = '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {text}'
  log.transports.file.maxSize = 5 * 1024 * 1024 // 5 MB
  log.transports.file.resolvePathFn = () => logFilePath

  log.transports.console.level = 'debug'
  // if (process.env.NODE_ENV !== 'development') {
  //   log.transports.console.level = false;
  // }

  process.on('uncaughtException', (error) => {
    log.error('Unhandled Exception:', error)
  })

  process.on('unhandledRejection', (reason, promise) => {
    log.error('Unhandled Rejection at:', promise, 'reason:', reason)
  })

  log.info(`[Logging] Logging initialized. File: ${logFilePath}`)
}

export async function logRuntimeDiagnostics() {
  const runtime = {
    diagnosticBuild: DIAGNOSTIC_BUILD_ID,
    appVersion: app.getVersion(),
    packaged: app.isPackaged,
    executable: process.execPath,
    workingDirectory: process.cwd(),
    logsDirectory: getLogsDirectory(),
    platform: process.platform,
    architecture: process.arch,
    osRelease: os.release(),
    osVersion: os.version(),
    totalMemoryBytes: os.totalmem(),
    cpu: os.cpus()[0]?.model || 'unknown',
    versions: process.versions,
    switches: {
      forceHighPerformanceGpu: app.commandLine.hasSwitch('force_high_performance_gpu'),
      disableGpuVsync: app.commandLine.hasSwitch('disable-gpu-vsync'),
    },
  }
  log.info(`[Diagnostics] Runtime: ${JSON.stringify(runtime)}`)

  try {
    const primaryDisplayId = screen.getPrimaryDisplay().id
    const displays = screen.getAllDisplays().map((display) => ({
      id: display.id,
      label: display.label,
      internal: display.internal,
      primary: display.id === primaryDisplayId,
      boundsDip: display.bounds,
      physicalBounds: process.platform === 'win32' ? screen.dipToScreenRect(null, display.bounds) : display.bounds,
      workAreaDip: display.workArea,
      scaleFactor: display.scaleFactor,
      displayFrequency: display.displayFrequency,
      rotation: display.rotation,
      colorDepth: display.colorDepth,
      colorSpace: display.colorSpace,
    }))
    log.info(`[Diagnostics] Displays: ${JSON.stringify(displays)}`)
  } catch (error) {
    log.error('[Diagnostics] Failed to inspect displays:', error)
  }

  try {
    const [gpuInfo, gpuFeatureStatus] = await Promise.all([app.getGPUInfo('complete'), app.getGPUFeatureStatus()])
    const gpuDetails = gpuInfo as unknown as {
      gpuDevice?: unknown
      auxAttributes?: unknown
      machineModelName?: string
      machineModelVersion?: string
    }
    log.info(
      `[Diagnostics] GPU: ${JSON.stringify({
        gpuDevice: gpuDetails.gpuDevice,
        auxAttributes: gpuDetails.auxAttributes,
        machineModelName: gpuDetails.machineModelName,
        machineModelVersion: gpuDetails.machineModelVersion,
        featureStatus: gpuFeatureStatus,
      })}`,
    )
  } catch (error) {
    log.error('[Diagnostics] Failed to inspect GPU:', error)
  }
}
