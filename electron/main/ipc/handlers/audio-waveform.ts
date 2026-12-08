import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import { getFFmpegPath } from '../../lib/utils'
import { normalizeMediaPath } from '../../lib/media-url'
import path from 'node:path'
import os from 'node:os'
import type { ChildProcess } from 'node:child_process'
import { app } from 'electron'
import { getVoiceCleanupAudioFilter, type VoiceCleanupPreset } from '../../lib/voice-cleanup'
import type {
  McpAudioSilenceDetectionRequest,
  McpAudioSilenceDetectionResult,
  McpAudioSilenceRange,
} from '../../../../src/types/mcp'

const WAVEFORM_SAMPLE_RATE = 1200
const SAMPLES_PER_PEAK = 100
const MAX_PEAKS = 36_000
const previewTempRoots: string[] = []
let activeVoiceCleanupProcess: ChildProcess | null = null

app.once('before-quit', () => {
  activeVoiceCleanupProcess?.kill()
  const roots = previewTempRoots.splice(0)
  void Promise.allSettled(roots.map((root) => fs.rm(root, { recursive: true, force: true })))
})

export type AudioWaveformResult = {
  peaks: number[]
  peaksPerSecond: number
}

export async function handleProcessVoiceCleanup(
  _event: unknown,
  input: { filePath?: string; preset?: string; reduceRumble?: boolean },
): Promise<{ filePath: string }> {
  const sourcePath = normalizeMediaPath(input?.filePath)
  if (!sourcePath) throw new Error('Audio source path is required.')
  const preset: VoiceCleanupPreset = input?.preset === 'light' || input?.preset === 'medium' ? input.preset : 'off'
  const filter = getVoiceCleanupAudioFilter(preset, input?.reduceRumble === true)
  if (!filter) return { filePath: sourcePath }
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'recordsaas-voice-preview-'))
  const outputPath = path.join(outputDir, 'microphone-clean.flac')
  try {
    await new Promise<void>((resolve, reject) => {
      activeVoiceCleanupProcess?.kill()
      const process = spawn(getFFmpegPath(), [
        '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', sourcePath, '-af', filter, '-c:a', 'flac', outputPath,
      ], { windowsHide: true })
      activeVoiceCleanupProcess = process
      let stderr = ''
      process.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-8000) })
      process.once('error', reject)
      process.once('close', (code) => {
        if (activeVoiceCleanupProcess === process) activeVoiceCleanupProcess = null
        if (code === 0) resolve()
        else reject(new Error(stderr || 'Voice cleanup failed.'))
      })
    })
  } catch (error) {
    await fs.rm(outputDir, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
  previewTempRoots.push(outputDir)
  const oldest = previewTempRoots.length > 3 ? previewTempRoots.shift() : undefined
  if (oldest) void fs.rm(oldest, { recursive: true, force: true }).catch(() => undefined)
  return { filePath: outputPath }
}

export async function handleBuildAudioWaveform(
  _event: unknown,
  filePath: string | null | undefined,
): Promise<AudioWaveformResult> {
  const normalizedPath = normalizeMediaPath(filePath)
  if (!normalizedPath) throw new Error('Audio source path is required.')

  const stats = await fs.stat(normalizedPath)
  if (!stats.isFile()) throw new Error('Audio source is not a file.')

  return new Promise((resolve, reject) => {
    const peaks: number[] = []
    let peak = 0
    let samplesInPeak = 0
    let trailing: Buffer<ArrayBufferLike> = Buffer.alloc(0)
    let stderr = ''
    const ffmpeg = spawn(
      getFFmpegPath(),
      [
        '-v',
        'error',
        '-i',
        normalizedPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        String(WAVEFORM_SAMPLE_RATE),
        '-f',
        'f32le',
        'pipe:1',
      ],
      { windowsHide: true },
    )

    const appendPeak = () => {
      if (samplesInPeak === 0 || peaks.length >= MAX_PEAKS) return
      peaks.push(Math.max(0, Math.min(1, peak)))
      peak = 0
      samplesInPeak = 0
    }

    ffmpeg.stdout.on('data', (chunk: Buffer) => {
      const data = trailing.length > 0 ? Buffer.concat([trailing, chunk]) : chunk
      const completeLength = data.length - (data.length % 4)
      for (let offset = 0; offset < completeLength && peaks.length < MAX_PEAKS; offset += 4) {
        peak = Math.max(peak, Math.abs(data.readFloatLE(offset)))
        samplesInPeak += 1
        if (samplesInPeak === SAMPLES_PER_PEAK) appendPeak()
      }
      trailing = completeLength === data.length ? Buffer.alloc(0) : data.subarray(completeLength)
    })
    ffmpeg.stderr.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString()}`.slice(-4_000)
    })
    ffmpeg.once('error', reject)
    ffmpeg.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `FFmpeg waveform extraction exited with code ${code ?? 'unknown'}.`))
        return
      }
      appendPeak()
      resolve({ peaks, peaksPerSecond: WAVEFORM_SAMPLE_RATE / SAMPLES_PER_PEAK })
    })
  })
}

export async function handleDetectAudioSilences(
  _event: unknown,
  input: unknown,
): Promise<McpAudioSilenceDetectionResult> {
  if (!input || typeof input !== 'object') throw new Error('Audio silence detection options are required.')
  const options = input as Partial<McpAudioSilenceDetectionRequest>
  const normalizedPath = normalizeMediaPath(options.filePath)
  if (!normalizedPath) throw new Error('Audio source path is required.')
  if (
    typeof options.thresholdDb !== 'number' ||
    !Number.isFinite(options.thresholdDb) ||
    options.thresholdDb < -80 ||
    options.thresholdDb > -10
  ) {
    throw new Error('thresholdDb must be between -80 and -10.')
  }
  if (
    typeof options.minimumSilenceSeconds !== 'number' ||
    !Number.isFinite(options.minimumSilenceSeconds) ||
    options.minimumSilenceSeconds < 0.1 ||
    options.minimumSilenceSeconds > 30
  ) {
    throw new Error('minimumSilenceSeconds must be between 0.1 and 30.')
  }

  const stats = await fs.stat(normalizedPath)
  if (!stats.isFile()) throw new Error('Audio source is not a file.')

  return new Promise((resolve, reject) => {
    const silences: McpAudioSilenceRange[] = []
    let pendingSilenceStart: number | null = null
    let durationSeconds: number | null = null
    let lineBuffer = ''
    let stderrTail = ''

    const processLine = (line: string) => {
      const durationMatch = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(line)
      if (durationMatch) {
        durationSeconds = Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
      }
      const startMatch = /silence_start:\s*(-?[\d.]+)/.exec(line)
      if (startMatch) pendingSilenceStart = Math.max(0, Number(startMatch[1]))
      const endMatch = /silence_end:\s*(-?[\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/.exec(line)
      if (endMatch && pendingSilenceStart !== null) {
        const endSeconds = Math.max(pendingSilenceStart, Number(endMatch[1]))
        silences.push({ startSeconds: pendingSilenceStart, endSeconds })
        pendingSilenceStart = null
      }
    }

    const ffmpeg = spawn(
      getFFmpegPath(),
      [
        '-hide_banner',
        '-nostats',
        '-i',
        normalizedPath,
        '-vn',
        '-af',
        `silencedetect=noise=${options.thresholdDb}dB:d=${options.minimumSilenceSeconds}`,
        '-f',
        'null',
        '-',
      ],
      { windowsHide: true },
    )

    ffmpeg.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stderrTail = `${stderrTail}${text}`.slice(-4_000)
      const lines = `${lineBuffer}${text}`.split(/\r?\n/)
      lineBuffer = lines.pop() || ''
      lines.forEach(processLine)
    })
    ffmpeg.once('error', reject)
    ffmpeg.once('close', (code) => {
      if (lineBuffer.trim()) processLine(lineBuffer)
      if (code !== 0) {
        reject(new Error(stderrTail.trim() || `FFmpeg silence detection exited with code ${code ?? 'unknown'}.`))
        return
      }
      if (pendingSilenceStart !== null && durationSeconds !== null && durationSeconds > pendingSilenceStart) {
        silences.push({ startSeconds: pendingSilenceStart, endSeconds: durationSeconds })
      }
      resolve({ durationSeconds, silences })
    })
  })
}
