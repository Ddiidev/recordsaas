import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import log from 'electron-log/main'
import { getBinaryPath } from '../lib/utils'
import type { RecordingGeometry } from '../state'
import type { PhysicalCaptureRect } from './windows-screen-capture'

/** Position in recording geometry coordinates. Timestamp uses Electron's monotonic clock. */
export type RecordedTextCaretEvent =
  | { timestamp: number; x: number; y: number; activity: boolean }
  | { timestamp: number; available: false }

export interface TextCaretTracker {
  stop(): RecordedTextCaretEvent[]
}

type CaretSample = { available: false } | { x: number; y: number; activity: boolean }

function parseCaretSample(line: string): CaretSample | null {
  try {
    const sample = JSON.parse(line)
    if (sample?.available === false) return { available: false }
    if (!Number.isFinite(sample?.x) || !Number.isFinite(sample?.y) || typeof sample?.activity !== 'boolean') {
      return null
    }
    return { x: sample.x, y: sample.y, activity: sample.activity }
  } catch {
    return null
  }
}

export function startTextCaretTracker(
  bounds: PhysicalCaptureRect,
  geometry: RecordingGeometry,
): TextCaretTracker {
  const events: RecordedTextCaretEvent[] = []
  const helper = spawn(getBinaryPath('recordsaas-text-caret.exe'), ['--parent-pid', String(process.pid)], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  })
  const lines = createInterface({ input: helper.stdout, crlfDelay: Infinity })
  let lastPosition: { x: number; y: number } | null = null
  let stopped = false

  function clearPosition(timestamp: number) {
    if (lastPosition) events.push({ timestamp, available: false })
    lastPosition = null
  }

  lines.on('line', (line) => {
    const sample = parseCaretSample(line)
    if (!sample) return

    // The recorder and FFmpeg offsets use Electron's monotonic clock.
    const timestamp = performance.now()
    if ('available' in sample) {
      clearPosition(timestamp)
      return
    }

    const relativeX = sample.x - bounds.x
    const relativeY = sample.y - bounds.y
    const inCapture = relativeX >= 0 && relativeX < bounds.width && relativeY >= 0 && relativeY < bounds.height
    if (!inCapture) {
      clearPosition(timestamp)
      return
    }

    // For full displays the existing editor geometry can use logical coordinates.
    const x = (relativeX / bounds.width) * geometry.width
    const y = (relativeY / bounds.height) * geometry.height
    if (!sample.activity && lastPosition?.x === x && lastPosition.y === y) return

    lastPosition = { x, y }
    events.push({ timestamp, x, y, activity: sample.activity })
  })

  helper.once('error', (error) => {
    if (!stopped) log.warn('[TextCaretTracker] Could not start the Windows caret helper:', error.message)
  })
  helper.once('close', (code) => {
    if (stopped) return
    clearPosition(performance.now())
    if (code !== 0) log.warn('[TextCaretTracker] Windows caret helper exited:', code)
  })

  return {
    stop() {
      stopped = true
      lines.close()
      helper.kill()
      return events
    },
  }
}
