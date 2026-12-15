import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { app, ipcMain } from 'electron'
import Store from 'electron-store'
import { createRecorderWindow } from '../electron/main/windows/recorder-window.ts'
import { createDefaultTimelineLane } from '../src/lib/timeline-lanes.ts'

async function measureRecorder(appState, waitFor) {
  if (process.platform !== 'win32') return null
  let outputsStarted
  let outputsFinished
  const store = new Store()
  ipcMain.removeHandler('desktop:get-dshow-devices')
  ipcMain.handle('desktop:get-dshow-devices', async () => {
    await delay(160)
    return { video: [], audio: [] }
  })
  ipcMain.removeHandler('recording:get-computer-audio-support')
  ipcMain.handle('recording:get-computer-audio-support', async () => {
    await delay(1800)
    return { supported: true }
  })
  ipcMain.removeHandler('desktop:get-windows-audio-devices')
  ipcMain.handle('desktop:get-windows-audio-devices', async () => {
    outputsStarted = performance.now()
    await delay(2500)
    outputsFinished = performance.now()
    return [{ id: 'test-output', name: 'Test Output', isDefault: true }]
  })

  createRecorderWindow()
  const recorder = appState.recorderWin
  const recordReady = () => recorder.webContents.executeJavaScript(
    'Boolean(document.querySelector(\'button[aria-label="Record Screen"]:enabled\'))',
  )
  try {
    await waitFor(() => outputsStarted !== undefined, 'The recorder did not request Windows audio outputs')
    await waitFor(recordReady, 'The Record button never became available')
    const readyAt = performance.now()
    const outputsPendingAtReady = outputsFinished === undefined
    await waitFor(() => outputsFinished !== undefined, 'The Windows output probe did not finish')
    return {
      recordReadyMsAfterProbeStart: Math.round(readyAt - outputsStarted),
      outputsPendingAtReady,
      outputsProbeMs: Math.round(outputsFinished - outputsStarted),
    }
  } finally {
    recorder.destroy()
    // Keep editor window dimensions deterministic across performance runs.
    store.set('windowBounds', { width: 1280, height: 800 })
  }
}

export async function verifyUiPerformance({ sandbox, appState, fixture, longCommand, command, renderer, waitFor }) {
  const baseline = process.env.RECORDSAAS_PERF_BASELINE === '1'
  const devices = await measureRecorder(appState, waitFor)

  const directory = path.join(sandbox, 'performance-fixture')
  await fs.mkdir(directory)
  const video = path.join(directory, 'source.mp4')
  const project = path.join(directory, 'timeline.rsproj')
  fixture(['-f', 'lavfi', '-i', 'color=c=0x303030:s=320x180:r=30:d=12', '-c:v', 'libx264', video])
  const lane = createDefaultTimelineLane()
  const zoomRegions = Object.fromEntries(Array.from({ length: 240 }, (_, index) => {
    const id = `perf-zoom-${index}`
    return [id, {
      id, type: 'zoom', laneId: lane.id, mode: 'fixed', zIndex: 0,
      startTime: 0.15 + index * 0.047, duration: 0.045, transitionDuration: 0.02,
      zoomLevel: 1.5, easing: 'Balanced', targetX: 0, targetY: 0,
    }]
  }))
  await fs.writeFile(project, JSON.stringify({ videoPath: video, duration: 12, timelineLanes: [lane], zoomRegions }))

  const observedWindows = new Map()
  const trackEditorWindow = (_event, window) => {
    const createdAt = performance.now()
    const times = {}
    observedWindows.set(window.id, times)
    const mark = (key) => { times[key] ??= Math.round(performance.now() - createdAt) }
    const markVisible = () => { if (window.isVisible()) mark('visibleMs') }
    markVisible()
    window.on('show', markVisible)
    window.on('maximize', markVisible)
    window.webContents.once('did-start-loading', markVisible)
    window.once('ready-to-show', () => mark('readyToShowMs'))
    window.webContents.once('did-finish-load', () => mark('loadedMs'))
    const markEditorReady = ({ sender }) => {
      if (sender === window.webContents) mark('editorReadyMs')
    }
    ipcMain.on('editor:ready-for-project', markEditorReady)
    window.once('closed', () => ipcMain.removeListener('editor:ready-for-project', markEditorReady))
  }
  app.on('browser-window-created', trackEditorWindow)
  let windowTimes
  try {
    await longCommand('project.open', { path: project })
    windowTimes = observedWindows.get(appState.editorWin.id)
    assert.ok(windowTimes?.visibleMs !== undefined && windowTimes.loadedMs !== undefined,
      `Editor window events were not observed: ${JSON.stringify(windowTimes)}`)
  } finally {
    app.removeListener('browser-window-created', trackEditorWindow)
  }
  await command('timeline.fit')
  await waitFor(() => renderer('document.querySelectorAll("[data-zoom-region]").length === 240 && window.reactCommits > 0'),
    'The 240-region timeline or React commit counter never initialized')

  const coordinates = await renderer(`(() => {
    const rect = document.querySelector('[data-region-id="perf-zoom-24"]').getBoundingClientRect()
    const end = document.querySelector('[data-region-id="perf-zoom-115"]').getBoundingClientRect()
    const startX = Math.round(rect.left)
    const startY = Math.round(rect.top - 3)
    return { startX, startY, endX: Math.round(end.right), endY: Math.round(rect.top + rect.height / 2) }
  })()`)
  const input = appState.editorWin.webContents.debugger
  let dragCommits
  input.attach('1.3')
  try {
    const pointer = (type, x, y, buttons) =>
      input.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 })
    const { startX, startY, endX, endY } = coordinates
    await pointer('mousePressed', startX, startY, 1)
    await delay(100)
    const before = await renderer('window.reactCommits')
    for (let step = 1; step <= 60; step++) {
      const x = Math.round(startX + (endX - startX) * step / 60)
      const y = Math.round(startY + (endY - startY) * step / 60)
      await pointer('mouseMoved', x, y, 1)
      await delay(14)
    }
    await waitFor(() => renderer('Boolean(document.querySelector("[data-zoom-marquee]:not([hidden])"))'),
      'The zoom selection outline never showed')
    dragCommits = await renderer('window.reactCommits') - before
    await pointer('mouseReleased', endX, endY, 0)
  } finally {
    input.detach()
  }
  await waitFor(() => renderer('Boolean(document.getElementById("selected-zoom-origin"))'), 'Zoom selection did not open the inspector')

  const result = { editorWindow: windowTimes, devices, timeline: { regions: 240, pointerMoves: 60, reactCommits: dragCommits } }
  console.log(`[verify-mcp] UI performance ${baseline ? 'before' : 'after'}: ${JSON.stringify(result)}`)
  if (!baseline) {
    const firstReady = Math.min(windowTimes.readyToShowMs ?? Infinity, windowTimes.editorReadyMs ?? Infinity)
    assert.ok(windowTimes.visibleMs >= firstReady, 'The editor became visible before its first frame or renderer handshake')
    if (devices) assert.equal(devices.outputsPendingAtReady, true, 'Slow Windows audio outputs blocked Record')
    assert.ok(dragCommits <= 2, `Unexpected React commits during drag: ${dragCommits}`)
  }
}
