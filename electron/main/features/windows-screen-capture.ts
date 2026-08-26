import log from 'electron-log/main'
import { spawnSync } from 'node:child_process'
import { screen, type Display, type Rectangle } from 'electron'
import { getFFmpegPath } from '../lib/utils'
import { detectVendor, type HardwareScreenEncoderVendor } from './screen-encoder'

export type WindowsScreenCaptureBackend = 'gfxcapture' | 'gdigrab'

export type PhysicalCaptureRect = {
  x: number
  y: number
  width: number
  height: number
}

export type WindowsScreenCaptureCandidate = {
  backend: WindowsScreenCaptureBackend
  inputArgs: string[]
  needsHwDownload: boolean
  probeArgs: string[]
  monitorHandle?: string
  /**
   * GPU vendor actually driving this monitor's output (from EnumDisplayDevices), not the
   * system's "preferred" hardware encoder vendor. On hybrid-GPU laptops these can differ -
   * e.g. an external monitor wired straight into a discrete NVIDIA GPU while the built-in
   * panel is driven by the Intel iGPU. null means detection failed and the vendor is unknown.
   */
  adapterVendor?: HardwareScreenEncoderVendor | null
}

export type WindowsScreenCaptureFrameTransfer = {
  filters: string[]
  mode: 'direct-d3d11' | 'd3d11-to-qsv' | 'download' | 'software'
}

const FFMPEG_PATH = getFFmpegPath()
const GFXCAPTURE_PROBE_TIMEOUT_MS = 5000
let hasGfxCaptureFilterCache: boolean | null = null
const monitorInfoCache = new Map<string, WindowsMonitorInfo>()
const gfxCaptureViableCache = new Set<string>()
const gfxEncoderTransferCache = new Map<string, WindowsScreenCaptureFrameTransfer>()

/** Maps a hardware screen encoder to the GPU vendor whose ASIC actually performs the encode. */
const ENCODER_VENDOR: Partial<Record<string, HardwareScreenEncoderVendor>> = {
  h264_nvenc: 'nvidia',
  h264_amf: 'amd',
  h264_qsv: 'intel',
}

const DOWNLOAD_TRANSFER: WindowsScreenCaptureFrameTransfer = {
  filters: ['hwdownload', 'format=bgra'],
  mode: 'download',
}
const SOFTWARE_TRANSFER: WindowsScreenCaptureFrameTransfer = {
  filters: [],
  mode: 'software',
}

const toEvenDimension = (value: number): number => Math.max(2, Math.floor(value / 2) * 2)

const normalizePhysicalRect = (rect: Rectangle): PhysicalCaptureRect => ({
  x: Math.round(rect.x),
  y: Math.round(rect.y),
  width: toEvenDimension(rect.width),
  height: toEvenDimension(rect.height),
})

export function getWindowsPhysicalDisplayRect(display: Display): PhysicalCaptureRect {
  return normalizePhysicalRect(screen.dipToScreenRect(null, display.bounds))
}

export function getWindowsPhysicalAreaRect(logicalArea: Rectangle, containingDisplay: Display): PhysicalCaptureRect {
  const displayRect = getWindowsPhysicalDisplayRect(containingDisplay)
  const convertedArea = normalizePhysicalRect(screen.dipToScreenRect(null, logicalArea))
  const left = Math.max(displayRect.x, convertedArea.x)
  const top = Math.max(displayRect.y, convertedArea.y)
  const right = Math.min(displayRect.x + displayRect.width, convertedArea.x + convertedArea.width)
  const bottom = Math.min(displayRect.y + displayRect.height, convertedArea.y + convertedArea.height)

  return {
    x: left,
    y: top,
    width: toEvenDimension(Math.max(2, right - left)),
    height: toEvenDimension(Math.max(2, bottom - top)),
  }
}

function hasGfxCaptureFilter(): boolean {
  if (hasGfxCaptureFilterCache !== null) return hasGfxCaptureFilterCache

  const result = spawnSync(FFMPEG_PATH, ['-hide_banner', '-h', 'filter=gfxcapture'], {
    encoding: 'utf-8',
    timeout: 4000,
    windowsHide: true,
  })
  const output = `${result.stdout || ''}\n${result.stderr || ''}`
  hasGfxCaptureFilterCache =
    !result.error && result.status === 0 && output.includes('Filter gfxcapture') && !output.includes('Unknown filter')
  log.info(`[WindowsCapture] gfxcapture filter available=${hasGfxCaptureFilterCache}`)
  return hasGfxCaptureFilterCache
}

type WindowsMonitorInfo = {
  handle: string | null
  adapterVendor: HardwareScreenEncoderVendor | null
  adapterName: string | null
}

const EMPTY_MONITOR_INFO: WindowsMonitorInfo = { handle: null, adapterVendor: null, adapterName: null }

function resolveWindowsMonitorInfo(displayRect: PhysicalCaptureRect): WindowsMonitorInfo {
  const cacheKey = displayRect.x + ',' + displayRect.y + ',' + displayRect.width + ',' + displayRect.height
  const cached = monitorInfoCache.get(cacheKey)
  if (cached) return cached
  const resolved = resolveWindowsMonitorInfoUncached(displayRect)
  monitorInfoCache.set(cacheKey, resolved)
  return resolved
}

/**
 * Resolves the HMONITOR for a display rect, then walks GetMonitorInfo -> EnumDisplayDevices to
 * find which physical GPU adapter drives that specific monitor output. This is what lets the
 * capture pipeline tell a monitor wired straight into a discrete GPU apart from one driven by
 * an integrated GPU on the same hybrid-GPU laptop, instead of assuming every monitor sits on
 * whichever adapter the app picked as its preferred hardware encoder.
 */
function resolveWindowsMonitorInfoUncached(displayRect: PhysicalCaptureRect): WindowsMonitorInfo {
  const centerX = Math.round(displayRect.x + displayRect.width / 2)
  const centerY = Math.round(displayRect.y + displayRect.height / 2)
  const command = `
$source = @'
using System;
using System.Runtime.InteropServices;
public static class RecordSaaSMonitorResolver {
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT {
    public int X;
    public int Y;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct MONITORINFOEX {
    public uint cbSize;
    public RECT rcMonitor;
    public RECT rcWork;
    public uint dwFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
    public string szDevice;
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DISPLAY_DEVICE {
    public uint cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
    public string DeviceName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
    public string DeviceString;
    public uint StateFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
    public string DeviceID;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
    public string DeviceKey;
  }

  [DllImport("user32.dll")]
  public static extern IntPtr MonitorFromPoint(POINT point, uint flags);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFOEX lpmi);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern bool EnumDisplayDevices(string lpDevice, uint iDevNum, ref DISPLAY_DEVICE lpDisplayDevice, uint dwFlags);
}
'@
Add-Type -TypeDefinition $source

$point = New-Object RecordSaaSMonitorResolver+POINT
$point.X = ${centerX}
$point.Y = ${centerY}
$handle = [RecordSaaSMonitorResolver]::MonitorFromPoint($point, 2)

$adapter = $null
if ($handle -ne [IntPtr]::Zero) {
  $mi = New-Object RecordSaaSMonitorResolver+MONITORINFOEX
  $mi.cbSize = [System.Runtime.InteropServices.Marshal]::SizeOf([type][RecordSaaSMonitorResolver+MONITORINFOEX])
  if ([RecordSaaSMonitorResolver]::GetMonitorInfo($handle, [ref]$mi)) {
    $dd = New-Object RecordSaaSMonitorResolver+DISPLAY_DEVICE
    $dd.cb = [System.Runtime.InteropServices.Marshal]::SizeOf([type][RecordSaaSMonitorResolver+DISPLAY_DEVICE])
    if ([RecordSaaSMonitorResolver]::EnumDisplayDevices($mi.szDevice, 0, [ref]$dd, 0)) {
      $adapter = $dd.DeviceString
    }
  }
}

[PSCustomObject]@{ Handle = $handle.ToInt64(); Adapter = $adapter } | ConvertTo-Json -Compress
`.trim()

  const result = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf-8',
    timeout: 4000,
    windowsHide: true,
  })

  if (result.error || result.status !== 0) {
    log.warn(
      `[WindowsCapture] Failed to resolve HMONITOR for rect ${JSON.stringify(displayRect)}: ${
        result.error?.message || result.stderr || `exit ${result.status}`
      }`,
    )
    return EMPTY_MONITOR_INFO
  }

  try {
    const parsed = JSON.parse((result.stdout || '').trim()) as { Handle?: number; Adapter?: string | null }
    const handle = parsed.Handle && String(parsed.Handle) !== '0' ? String(parsed.Handle) : null
    const adapterName = parsed.Adapter || null
    const adapterVendor = adapterName ? detectVendor(adapterName) : null
    log.info(
      `[WindowsCapture] HMONITOR resolution rect=${JSON.stringify(displayRect)} handle=${handle || 'unavailable'} adapter=${adapterName || 'unknown'} vendor=${adapterVendor || 'unknown'}`,
    )
    return { handle, adapterVendor, adapterName }
  } catch (error) {
    log.warn(
      `[WindowsCapture] Failed to parse HMONITOR resolution for rect ${JSON.stringify(displayRect)}: ${(error as Error).message}`,
    )
    return EMPTY_MONITOR_INFO
  }
}

function buildGfxCaptureInput(
  monitorHandle: string,
  fps: number,
  displayRect: PhysicalCaptureRect,
  captureRect: PhysicalCaptureRect,
): string {
  const cropLeft = Math.max(0, captureRect.x - displayRect.x)
  const cropTop = Math.max(0, captureRect.y - displayRect.y)
  const cropRight = Math.max(0, displayRect.width - cropLeft - captureRect.width)
  const cropBottom = Math.max(0, displayRect.height - cropTop - captureRect.height)

  return [
    `gfxcapture=hmonitor=${monitorHandle}`,
    'capture_cursor=0',
    'capture_border=0',
    'display_border=0',
    `max_framerate=${fps}`,
    `crop_left=${cropLeft}`,
    `crop_top=${cropTop}`,
    `crop_right=${cropRight}`,
    `crop_bottom=${cropBottom}`,
  ].join(':')
}

function buildGdigrabInputArgs(fps: number, captureRect: PhysicalCaptureRect): string[] {
  return [
    '-f',
    'gdigrab',
    '-framerate',
    String(fps),
    '-draw_mouse',
    '0',
    '-offset_x',
    String(captureRect.x),
    '-offset_y',
    String(captureRect.y),
    '-video_size',
    `${captureRect.width}x${captureRect.height}`,
    '-i',
    'desktop',
  ]
}

export function getWindowsScreenCaptureCandidates(
  display: Display,
  captureRect: PhysicalCaptureRect,
  fps: number,
): WindowsScreenCaptureCandidate[] {
  const displayRect = getWindowsPhysicalDisplayRect(display)
  const candidates: WindowsScreenCaptureCandidate[] = []

  if (hasGfxCaptureFilter()) {
    const monitorInfo = resolveWindowsMonitorInfo(displayRect)
    if (monitorInfo.handle) {
      const gfxInput = buildGfxCaptureInput(monitorInfo.handle, fps, displayRect, captureRect)
      candidates.push({
        backend: 'gfxcapture',
        monitorHandle: monitorInfo.handle,
        adapterVendor: monitorInfo.adapterVendor,
        inputArgs: ['-f', 'lavfi', '-i', gfxInput],
        needsHwDownload: true,
        probeArgs: [
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          gfxInput,
          '-frames:v',
          '1',
          '-vf',
          'hwdownload,format=bgra',
          '-f',
          'null',
          '-',
        ],
      })
    }
  }

  const gdigrabInputArgs = buildGdigrabInputArgs(fps, captureRect)
  candidates.push({
    backend: 'gdigrab',
    inputArgs: gdigrabInputArgs,
    needsHwDownload: false,
    probeArgs: ['-hide_banner', '-loglevel', 'error', ...gdigrabInputArgs, '-frames:v', '1', '-f', 'null', '-'],
  })

  log.info(
    `[WindowsCapture] Candidates display=${display.id} captureRect=${JSON.stringify(captureRect)} fps=${fps} routes=${candidates
      .map((candidate) => `${candidate.backend}:hwdownload=${candidate.needsHwDownload}`)
      .join(',')}`,
  )
  return candidates
}

export function selectWindowsScreenCaptureCandidate(
  display: Display,
  captureRect: PhysicalCaptureRect,
  fps: number,
): WindowsScreenCaptureCandidate {
  const candidates = getWindowsScreenCaptureCandidates(display, captureRect, fps)

  for (const candidate of candidates) {
    if (candidate.backend === 'gdigrab') {
      log.warn(
        `[WindowsCapture] Selected gdigrab software fallback display=${display.id} captureRect=${JSON.stringify(captureRect)} fps=${fps}`,
      )
      return candidate
    }
    if (candidate.monitorHandle && gfxCaptureViableCache.has(candidate.monitorHandle)) {
      log.info(`[WindowsCapture] Selected cached gfxcapture route handle=${candidate.monitorHandle}`)
      return candidate
    }

    const probe = spawnSync(FFMPEG_PATH, candidate.probeArgs, {
      encoding: 'utf-8',
      timeout: GFXCAPTURE_PROBE_TIMEOUT_MS,
      windowsHide: true,
    })
    if (!probe.error && probe.status === 0) {
      if (candidate.monitorHandle) gfxCaptureViableCache.add(candidate.monitorHandle)
      log.info(`[WindowsCapture] Selected gfxcapture after successful frame probe handle=${candidate.monitorHandle}`)
      return candidate
    }

    log.warn(
      `[WindowsCapture] ${candidate.backend} probe failed; falling back to gdigrab. ${
        probe.error?.message || probe.stderr || `exit ${probe.status}`
      }`,
    )
  }

  return candidates[candidates.length - 1]
}

/**
 * gfxcapture exposes D3D11 frames. NVENC and AMF can receive those frames
 * directly; QSV requires an explicit direct D3D11-to-QSV mapping. The exact
 * capture/encoder route is probed before use and falls back to system memory.
 * gdigrab already emits software frames and must never receive hwdownload.
 */
export function resolveWindowsScreenCaptureFrameTransfer(
  candidate: WindowsScreenCaptureCandidate,
  encoder: string | undefined,
  prefixArgs: string[],
  codecArgs: string[],
  allowDirect: boolean,
): WindowsScreenCaptureFrameTransfer {
  if (!candidate.needsHwDownload) {
    const transfer = { ...SOFTWARE_TRANSFER, filters: [...SOFTWARE_TRANSFER.filters] }
    log.info(
      `[WindowsCapture] Frame transfer backend=${candidate.backend} encoder=${encoder || 'unknown'} mode=${transfer.mode} filters=none reason=software-input`,
    )
    return transfer
  }

  if (!allowDirect || candidate.backend !== 'gfxcapture' || !candidate.monitorHandle) {
    const transfer = { ...DOWNLOAD_TRANSFER, filters: [...DOWNLOAD_TRANSFER.filters] }
    log.info(
      `[WindowsCapture] Frame transfer backend=${candidate.backend} encoder=${encoder || 'unknown'} mode=${transfer.mode} filters=${transfer.filters.join(',')} reason=${!allowDirect ? 'scaled-output' : 'direct-route-unavailable'}`,
    )
    return transfer
  }

  // A monitor's frames live on whichever GPU adapter drives that output (see
  // resolveWindowsMonitorInfoUncached). On hybrid-GPU laptops that adapter can differ from the
  // one running the hardware encoder - e.g. an external monitor wired straight into a discrete
  // NVIDIA GPU while nvenc is the chosen encoder but the built-in panel (and thus the "default"
  // adapter) is Intel. Handing that monitor's D3D11 texture straight to nvenc without a copy
  // fails during real encoding (filter reinit + "Could not open encoder"), even though a cheap
  // single-frame probe on the same route can pass. Route those combinations through the system
  // memory copy instead; only skip the copy when the adapter is confirmed to match the encoder.
  const encoderVendor = encoder ? ENCODER_VENDOR[encoder] : undefined
  const adapterMismatch = Boolean(encoderVendor && candidate.adapterVendor && candidate.adapterVendor !== encoderVendor)

  const directTransfer: WindowsScreenCaptureFrameTransfer | null = adapterMismatch
    ? null
    : encoder === 'h264_nvenc' || encoder === 'h264_amf'
      ? { filters: [], mode: 'direct-d3d11' }
      : encoder === 'h264_qsv'
        ? { filters: ['hwmap=derive_device=qsv:mode=read+write+direct'], mode: 'd3d11-to-qsv' }
        : null

  if (!directTransfer) {
    const transfer = { ...DOWNLOAD_TRANSFER, filters: [...DOWNLOAD_TRANSFER.filters] }
    const reason = adapterMismatch
      ? `adapter-mismatch(monitor=${candidate.adapterVendor},encoder=${encoderVendor})`
      : 'encoder-requires-system-memory'
    log.info(
      `[WindowsCapture] Frame transfer backend=${candidate.backend} encoder=${encoder || 'unknown'} mode=${transfer.mode} filters=${transfer.filters.join(',')} reason=${reason}`,
    )
    return transfer
  }

  const cacheKey = `${candidate.monitorHandle}:${encoder}:${directTransfer.mode}`
  const cached = gfxEncoderTransferCache.get(cacheKey)
  if (cached) {
    log.info(
      `[WindowsCapture] Frame transfer cache hit backend=${candidate.backend} encoder=${encoder || 'unknown'} mode=${cached.mode} filters=${cached.filters.join(',') || 'none'}`,
    )
    return { ...cached, filters: [...cached.filters] }
  }

  const probe = spawnSync(
    FFMPEG_PATH,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      ...prefixArgs,
      ...candidate.inputArgs,
      '-frames:v',
      '1',
      ...(directTransfer.filters.length > 0 ? ['-vf', directTransfer.filters.join(',')] : []),
      ...codecArgs,
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf-8', timeout: GFXCAPTURE_PROBE_TIMEOUT_MS, windowsHide: true },
  )

  if (!probe.error && probe.status === 0) {
    gfxEncoderTransferCache.set(cacheKey, directTransfer)
    log.info(
      `[WindowsCapture] Frame transfer probe passed backend=gfxcapture encoder=${encoder} mode=${directTransfer.mode} filters=${directTransfer.filters.join(',') || 'none'}`,
    )
    return { ...directTransfer, filters: [...directTransfer.filters] }
  }

  const fallback = { ...DOWNLOAD_TRANSFER, filters: [...DOWNLOAD_TRANSFER.filters] }
  gfxEncoderTransferCache.set(cacheKey, fallback)
  log.warn(
    `[WindowsCapture] ${encoder} direct gfxcapture route failed; using download fallback. ${
      probe.error?.message || probe.stderr || `exit ${probe.status}`
    }`,
  )
  return fallback
}
