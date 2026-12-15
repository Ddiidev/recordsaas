import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawnSync } from 'node:child_process'
import { app, BrowserWindow, clipboard, dialog, protocol } from 'electron'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const [sandbox, phase] = process.argv.slice(2)
assert.ok(sandbox && phase)
console.log(`[verify-mcp] Electron ${phase} starting.`)
app.setPath('userData', sandbox)
app.commandLine.appendSwitch('enable-features', 'WebCodecs,WebCodecsExperimental')
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
])
app.on('window-all-closed', () => {})

async function run() {
  await app.whenReady()
  console.log('[verify-mcp] Electron ready.')

  const manager = await import('../electron/main/features/mcp-manager.ts')
  const { appState } = await import('../electron/main/state.ts')
  const { registerIpcHandlers } = await import('../electron/main/ipc/index.ts')
  const { resolveMediaRequestPath } = await import('../electron/main/lib/media-url.ts')
  const { createMediaFileResponse } = await import('../electron/main/lib/media-response.ts')
  const { getFFmpegPath } = await import('../electron/main/lib/utils.ts')
  const { MCP_OPERATIONS, describeOperation } = await import('../src/lib/mcp/catalog.ts')
  const { default: Store } = await import('electron-store')
  const store = new Store()
  store.set('storage.recordsaasRootPath', path.join(sandbox, 'projects'))
  protocol.handle('media', (request) => {
    const file = resolveMediaRequestPath(request.url, process.env.VITE_PUBLIC)
    if (!file || !fsSync.existsSync(file)) return new Response('Not found', { status: 404 })
    return createMediaFileResponse(request, file)
  })
  registerIpcHandlers()
  const importedFiles = new Set()
  let client
  let blocker

  const connect = async (endpoint) => {
    const next = new Client({ name: 'recordsaas-verification', version: '1.0' })
    await next.connect(new StreamableHTTPClientTransport(new URL(endpoint)))
    return next
  }
  const tool = async (name, args = {}, expectedError = false) => {
    const result = await client.callTool({ name, arguments: args })
    const value = result.structuredContent ?? JSON.parse(result.content.find((item) => item.type === 'text').text)
    assert.equal(Boolean(result.isError), expectedError, `${name}: ${JSON.stringify(value)}`)
    return value
  }
  const state = (section = 'summary', extra = {}) => tool('editor_state', { section, ...extra })
  const command = (operation, args = {}, contextId = 'main', expectedError = false) =>
    tool('editor_command', { operation, args, contextId }, expectedError)
  const finishJob = async (jobId, expectedStatus = 'completed') => {
    const until = Date.now() + 60_000
    while (Date.now() < until) {
      const { jobs } = await state('jobs', { limit: 100 })
      const job = jobs.find((item) => item.id === jobId)
      assert.ok(job, `Missing job ${jobId}`)
      if (job.status !== 'running') {
        assert.equal(job.status, expectedStatus, JSON.stringify(job))
        return job
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new Error(`Job ${jobId} did not finish.`)
  }
  const longCommand = async (operation, args, contextId = 'main') =>
    (await finishJob((await command(operation, args, contextId)).jobId)).result
  const freePort = () =>
    new Promise((resolve, reject) => {
      const listener = http.createServer()
      listener.once('error', reject)
      listener.listen(0, '127.0.0.1', () => {
        const port = listener.address().port
        listener.close(() => resolve(port))
      })
    })
  const fixture = (args) => {
    const result = spawnSync(getFFmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
      windowsHide: true,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
  }

  const renderer = (code) => appState.editorWin.webContents.executeJavaScript(code, true)
  const waitFor = async (predicate, message) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await predicate()) return
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    assert.fail(message)
  }

  const previewImage = async (time) => {
    const result = await client.callTool({ name: 'editor_preview', arguments: { contextId: 'main', time } })
    assert.equal(Boolean(result.isError), false, JSON.stringify(result.content.filter((item) => item.type === 'text')))
    const image = result.content.find((item) => item.type === 'image')?.data
    assert.ok(image)
    return image
  }

  const verifyTextAppearance = async () => {
    const source = path.join(sandbox, 'text-appearance.mp4')
    fixture(['-f', 'lavfi', '-i', 'color=c=0x28303a:s=480x270:r=30:d=4', '-c:v', 'libx264', source])
    await longCommand('project.openVideo', { path: source })
    await command('frame.background', { type: 'color', color: '#28303a' })
    await command('frame.update', { padding: 0, shadowBlur: 0, borderWidth: 0 })

    const { id } = await command('region.add', {
      regionType: 'text', startTime: 0.2, duration: 1.6,
      properties: {
        text: 'Zoom Aa mm', fontSize: 140, outlineWidth: 12, outlineColor: '#ff0000',
        enterAnimation: 'fade', exitAnimation: 'fade', loopAnimation: 'float',
      },
    })
    await waitFor(() => renderer('Boolean(document.querySelector("input[aria-label=Font]"))'), 'Font search is missing')
    await renderer(`[...document.querySelectorAll('#editor-inspector .collapse-trigger')]
      .find(button => button.textContent.trim() === 'Animation').click()`)

    const layout = await renderer(`(() => {
      const input = label => [...document.querySelectorAll('#editor-inspector label')]
        .find(node => node.textContent.trim() === label)?.control
      const select = label => document.querySelector('#editor-inspector [aria-label="' + label + '"]')
      const coordinates = (first, second) => [first, second].map(control => {
        const rect = control.getBoundingClientRect()
        return { top: rect.top, height: rect.height }
      })
      const style = (element) => {
        const css = getComputedStyle(element)
        return [css.borderRadius, css.borderColor, css.backgroundColor, css.paddingInlineStart, css.fontWeight]
      }
      return {
        pairs: [
          coordinates(select('Font'), input('Font size')),
          coordinates(select('Entrance'), input('Entrance duration')),
          coordinates(select('Exit'), input('Exit duration')),
          coordinates(select('Loop'), input('Loop duration')),
        ],
        textStyle: style(document.querySelector('#editor-inspector textarea')),
        inputStyle: style(input('Font size')),
      }
    })()`)
    for (const [first, second] of layout.pairs) {
      assert.ok(first.height > 0 && Math.abs(first.height - second.height) <= 1 &&
        Math.abs(first.top - second.top) <= 1, `Text controls are misaligned: ${JSON.stringify([first, second])}`)
    }
    assert.deepEqual(layout.textStyle, layout.inputStyle, 'Textarea does not match the field styles')

    await command('region.update', { id, updates: { enterAnimation: 'none', exitAnimation: 'none', loopAnimation: 'none' } })
    const originalFont = await previewImage(1)
    await renderer('document.querySelector("input[aria-label=Font]").focus()')
    const fontOptions = () => renderer(`[...document.querySelectorAll('[aria-label=Fonts] [role=option]')]
      .map(option => option.textContent.trim())`)
    if (process.platform === 'win32') {
      await waitFor(async () => (await fontOptions()).length > 4, 'Windows font families did not load')
    }
    const builtIn = ['System', 'Arial', 'Georgia', 'Courier New']
    const installed = (await fontOptions()).filter(font => !builtIn.includes(font))
    const family = ['Times New Roman', 'Consolas', ...installed].find(font => installed.includes(font)) ?? 'Courier New'
    const fontFamily = family === 'Courier New' ? 'courier' : family
    await renderer(`(() => {
      const input = document.querySelector('input[aria-label=Font]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(family.toLowerCase())})
      input.dispatchEvent(new Event('input', {bubbles:true}))
    })()`)
    await waitFor(async () => (await fontOptions())[0] === family, 'Font options did not filter by the search')
    await renderer(`(() => {
      const input = document.querySelector('input[aria-label=Font]')
      input.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown', bubbles:true, cancelable:true}))
      input.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true, cancelable:true}))
    })()`)
    await waitFor(async () => (await state('regions', { id })).data.fontFamily === fontFamily, 'Font search did not select the family')
    await renderer('document.querySelector("input[aria-label=Font]").blur()')

    const fullOutline = await previewImage(1)
    assert.notEqual(fullOutline, originalFont, 'The selected font did not change the preview')
    const opacitySelector = '[aria-label="Outline opacity"]'
    assert.equal(await renderer(`document.querySelector(${JSON.stringify(opacitySelector)}).getAttribute('aria-valuenow')`), '100')
    await renderer(`document.querySelector(${JSON.stringify(opacitySelector)})
      .dispatchEvent(new KeyboardEvent('keydown', {key:'Home', bubbles:true, cancelable:true}))`)
    await waitFor(async () => (await state('regions', { id })).data.outlineOpacity === 0, 'Outline slider did not change the opacity')
    const noOutline = await previewImage(1)
    assert.notEqual(noOutline, fullOutline, 'Outline opacity did not affect the preview')

    const saved = await longCommand('project.save', { name: 'Text appearance verification' })
    await longCommand('project.open', { path: path.join(saved.filePath, 'project.rsproj') })
    const reopened = (await state('regions', { id })).data
    assert.equal(reopened.fontFamily, fontFamily)
    assert.equal(reopened.outlineOpacity, 0)

    await command('region.add', {
      regionType: 'text', startTime: 2, duration: 1.7,
      properties: { text: reopened.text, fontFamily, fontSize: 140, outlineWidth: 12, outlineColor: '#ff0000', outlineOpacity: 1 },
    })
    const outputPath = path.join(sandbox, 'outline-opacity.mp4')
    assert.equal((await longCommand('export.start', {
      settings: { format: 'mp4', resolution: '480p', fps: 30, quality: 'medium', adaptiveRender: false }, outputPath,
    })).success, true)
    const countPixels = (time) => {
      const result = spawnSync(getFFmpegPath(), [
        '-hide_banner', '-loglevel', 'error', '-ss', String(time), '-i', outputPath,
        '-vf', 'scale=480:270', '-frames:v', '1', '-pix_fmt', 'rgb24', '-threads', '1', '-f', 'rawvideo', '-',
      ], { windowsHide: true })
      assert.equal(result.status, 0, result.stderr?.toString())
      assert.ok(result.stdout.length > 0, 'MP4 did not decode')
      let red = 0
      let white = 0
      for (let i = 0; i < result.stdout.length; i += 3) {
        const r = result.stdout[i]
        const g = result.stdout[i + 1]
        const b = result.stdout[i + 2]
        if (r > 150 && r - Math.max(g, b) > 90) red++
        if (Math.min(r, g, b) > 210) white++
      }
      return { red, white }
    }
    const transparent = countPixels(1)
    const opaque = countPixels(2.8)
    assert.ok(opaque.red > 100 && transparent.red < opaque.red / 10,
      `MP4 did not apply the outline opacity: ${JSON.stringify({ transparent, opaque })}`)
    assert.ok(transparent.white > 100 && opaque.white > 100, 'Outline opacity affected the visibility of the text fill')
    console.log(`[verify-mcp] Text field alignment, searchable fonts (${installed.length} local), project save, preview and MP4 outline passed.`)
  }

  const verifyTypingZoom = async () => {
    const { generateTypingZoomRegions, parseTypingZoomFollowStyle, TYPING_ZOOM_MERGE_GAPS } =
      await import('../src/lib/typing-zoom.ts')
    const { calculateZoomTransform } = await import('../src/lib/transform.ts')
    const { createLanePrecedenceContext, createDefaultTimelineLane } = await import('../src/lib/timeline-lanes.ts')
    const caretFixture = path.join(sandbox, 'typing-zoom-fixture')
    await fs.mkdir(caretFixture)
    const caretVideo = path.join(caretFixture, 'typing-source.mp4')
    const caretMetadata = path.join(caretFixture, 'typing-source.json')
    const caretProject = path.join(caretFixture, 'typing-source.rsproj')
    const recordingGeometry = { x: 0, y: 0, width: 320, height: 180 }
    const lane = createDefaultTimelineLane()
    const laneContext = createLanePrecedenceContext([lane])
    const sweep = {
      id: 'typing-pan-sweep', type: 'zoom', laneId: lane.id, zIndex: 0, mode: 'auto',
      startTime: 0, duration: 4, transitionDuration: 0.25, easing: 'Balanced', zoomLevel: 2, targetX: 0, targetY: 0,
      textCaretPath: [[0.2, 92], [0.7, 92], [1.05, 200], [1.07, 200], [1.7, 200], [2.2, 92], [2.21, 92]]
        .map(([timestamp, x]) => ({ timestamp, x, y: 90 })),
    }
    const transformAt = (time, style) =>
      calculateZoomTransform(time, [sweep], laneContext, [], recordingGeometry, recordingGeometry, style)
    for (const [start, frames, direction] of [[0.65, 31, -1], [1.65, 37, 1]]) {
      const positions = Array.from({ length: frames }, (_, frame) => transformAt(start + frame / 30).translateX)
      const steps = positions.slice(1).map((position, index) => direction * (position - positions[index]))
      assert.ok(steps.every(step => step >= -0.001 && step < 16), 'The caret pan jumped or reversed during a lateral sweep')
      assert.ok(steps.filter(step => step > 0.5).length >= 8, 'The caret pan did not use intermediate frames')
      assert.ok(direction * (positions.at(-1) - positions[0]) > 90, 'The camera fell behind the caret')
    }
    transformAt(3.7)
    const sequential = transformAt(3.85)
    transformAt(0.8)
    assert.deepEqual(transformAt(3.85), sequential, 'Seeking changed the caret pan at the same video time')
    const responsivePan = transformAt(1.02, 'responsive').translateX
    const balancedPan = transformAt(1.02, 'balanced').translateX
    const smoothPan = transformAt(1.02, 'smooth').translateX
    assert.ok(responsivePan < balancedPan && balancedPan < smoothPan, 'Follow styles did not change responsiveness')
    assert.equal(transformAt(1.02).translateX, balancedPan, 'Balanced did not preserve the default pan')
    assert.equal(parseTypingZoomFollowStyle('constructor'), 'balanced', 'Invalid saved styles did not fall back')
    for (const gap of TYPING_ZOOM_MERGE_GAPS) {
      const regionsForPause = (pause, losesCaret) => Object.values(generateTypingZoomRegions([
        { timestamp: 1.101, x: 38, y: 48, activity: true },
        ...(losesCaret ? [{ timestamp: 1.2, available: false }] : []),
        { timestamp: 1.101 + pause, x: 282, y: 130, activity: true },
      ], recordingGeometry, 'lane-1', gap, 10))
      assert.equal(regionsForPause(gap, true).length, 1, `A pause of exactly ${gap}s was split`)
      const [first, second] = regionsForPause(gap + 0.01, false)
      assert.ok(second && first.startTime + first.duration <= second.startTime, `Regions overlapped after a pause above ${gap}s`)
    }
    fixture([
      '-f', 'lavfi', '-i', 'smptebars=size=320x180:rate=30', '-t', '6',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', caretVideo,
    ])
    const textCaretEvents = [
      ...[850, 1060, 1320, 1580, 1810].map((timestamp) => ({ timestamp, x: 38, y: 48, activity: true })),
      { timestamp: 2000, available: false },
      ...[3650, 3870, 4140, 4400, 4660].map((timestamp) => ({ timestamp, x: 282, y: 130, activity: true })),
    ]
    const mouseEvents = [
      { type: 'click', pressed: true, timestamp: 500, x: 160, y: 90 },
      { type: 'move', timestamp: 1800, x: 160, y: 90 },
    ]
    await fs.writeFile(caretMetadata, JSON.stringify({
      platform: 'win32', recordingGeometry, textCaretEvents, events: mouseEvents,
    }))
    await fs.writeFile(caretProject, JSON.stringify({ videoPath: caretVideo, metadataPath: caretMetadata, duration: 6 }))
    await longCommand('project.open', { path: caretProject })
    await renderer('document.querySelector(\'[aria-label="Animation"]\').click()')
    const typingSwitch = JSON.stringify('[role="switch"][aria-label="Zoom while typing"]')
    const typingZoomState = () =>
      renderer('document.querySelector(' + typingSwitch + ')?.getAttribute("aria-checked")')
    const toggleTypingZoom = () => renderer('document.querySelector(' + typingSwitch + ').click()')
    const selectValue = (id) => renderer(`document.getElementById(${JSON.stringify(id)})?.textContent.trim()`)
    const choose = async (id, label) => {
      await renderer(`document.getElementById(${JSON.stringify(id)})
        .dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true, cancelable:true}))`)
      await waitFor(() => renderer(`Boolean([...document.querySelectorAll('[role=option]')]
        .some(el => el.textContent.trim() === ${JSON.stringify(label)}))`), `Option ${label} did not open`)
      await renderer(`[...document.querySelectorAll('[role=option]')]
        .find(el => el.textContent.trim() === ${JSON.stringify(label)}).click()`)
      await waitFor(async () => (await selectValue(id)) === label, `Select did not change to ${label}`)
    }
    const gapSelect = 'typing-zoom-merge-gap'
    const styleSelect = 'typing-zoom-follow-style'
    const timelineZooms = () => renderer(`[...document.querySelectorAll('[data-region-id^="auto-zoom-"]')]
      .map(el => el.dataset.regionId)`)
    const samplePixels = (inputArgs, input) => {
      const result = spawnSync(getFFmpegPath(), [
        '-hide_banner', '-loglevel', 'error', ...inputArgs,
        '-vf', 'scale=32:18', '-frames:v', '1', '-pix_fmt', 'rgb24', '-threads', '1', '-f', 'rawvideo', '-',
      ], { windowsHide: true, input })
      assert.equal(result.status, 0, result.stderr?.toString())
      assert.equal(result.stdout.length, 32 * 18 * 3)
      return result.stdout
    }
    const previewPixels = async (time) =>
      samplePixels(['-i', 'pipe:0'], Buffer.from(await previewImage(time), 'base64'))
    const frameDistance = (first, second) =>
      first.reduce((difference, value, index) => difference + Math.abs(value - second[index]), 0) / first.length
    await waitFor(async () => (await typingZoomState()) === 'true', 'Typing zoom was not enabled for captured samples')
    assert.equal(await selectValue(gapSelect), '2 s', 'A project without a merge gap did not default to 2 s')
    assert.equal(await selectValue(styleSelect), 'Balanced', 'A project without a follow style did not default to Balanced')
    assert.deepEqual(await timelineZooms(), ['auto-zoom-typing-850'], 'Overlapping automatic click was shown with typing')
    const leftCaretFrame = await previewPixels(1.65)
    const rightCaretFrame = await previewPixels(4.4)
    const pausedCaretFrame = await previewPixels(5.85)
    const intermediatePreview = await previewPixels(3.56)
    assert.ok(frameDistance(leftCaretFrame, rightCaretFrame) > 10, 'Preview did not follow the changing caret position')
    assert.ok([leftCaretFrame, rightCaretFrame].every(frame => frameDistance(frame, intermediatePreview) > 5),
      'Preview did not draw an intermediate pan position')
    assert.ok(frameDistance(leftCaretFrame, await previewPixels(3.1)) < 3, 'Preview zoomed out inside the merged pause')
    await choose(gapSelect, '1 s')
    assert.deepEqual(await timelineZooms(), ['auto-zoom-typing-850', 'auto-zoom-typing-3650'], 'The shorter gap did not split typing')
    assert.ok(frameDistance(pausedCaretFrame, await previewPixels(3.1)) < 3, 'The split did not release the zoom')
    await command('history.undo')
    await waitFor(async () => (await selectValue(gapSelect)) === '2 s', 'Undo did not restore the gap')
    await choose(gapSelect, '3 s')
    await choose(styleSelect, 'Responsive')
    const responsiveFrame = await previewPixels(3.56)
    await choose(styleSelect, 'Smooth')
    const smoothFrame = await previewPixels(3.56)
    assert.ok(frameDistance(responsiveFrame, smoothFrame) > 5, 'Changing the follow style did not affect the preview')
    await command('history.undo')
    await waitFor(async () => (await selectValue(styleSelect)) === 'Responsive', 'Undo did not restore the follow style')
    await choose(styleSelect, 'Smooth')
    await toggleTypingZoom()
    await waitFor(async () => (await typingZoomState()) === 'false', 'Typing zoom switch did not turn off')
    assert.deepEqual(await timelineZooms(), ['auto-zoom-500-0'], 'Disabling typing did not restore the overlapping click')
    const disabledCaretFrame = await previewPixels(2.25)
    assert.ok(frameDistance(rightCaretFrame, disabledCaretFrame) > 10, 'Typing zoom was still applied when disabled')
    assert.ok(frameDistance(pausedCaretFrame, await previewPixels(5.85)) < 3, 'Preview retained its zoom after the typing pause')
    assert.ok(frameDistance(disabledCaretFrame, pausedCaretFrame) > 10, 'Disabling typing zoom also disabled mouse zoom')
    const savedCaretProject = await longCommand('project.save', { name: 'Typing zoom verification' })
    await longCommand('project.open', { path: path.join(savedCaretProject.filePath, 'project.rsproj') })
    await renderer('document.querySelector(\'[aria-label="Animation"]\').click()')
    await waitFor(async () => (await typingZoomState()) === 'false', 'Typing zoom switch did not survive reopening')
    assert.equal(await selectValue(gapSelect), '3 s', 'The merge gap did not survive reopening')
    assert.equal(await selectValue(styleSelect), 'Smooth', 'The follow style did not survive reopening')
    await toggleTypingZoom()
    await waitFor(async () => (await typingZoomState()) === 'true', 'Typing zoom switch did not turn back on')
    assert.ok(frameDistance(await previewPixels(4.4), rightCaretFrame) < 3, 'Re-enabling changed the generated zoom')
    const exportTypingZoom = async (file) => {
      const outputPath = path.join(sandbox, file)
      assert.equal((await longCommand('export.start', {
        settings: { format: 'mp4', resolution: '480p', fps: 30, quality: 'low', adaptiveRender: false },
        outputPath,
      })).success, true)
      return (time) => samplePixels(['-ss', String(time), '-i', outputPath])
    }
    const smoothExport = await exportTypingZoom('typing-zoom-smooth.mp4')
    const leftExport = smoothExport(2.8)
    const rightExport = smoothExport(4.4)
    const pausedExport = smoothExport(5.85)
    assert.ok(frameDistance(leftExport, rightExport) > 10, 'Export did not follow the moving caret')
    const exportPanDistances = [3.55, 3.6, 3.65, 3.7, 3.75].map(time => {
      const frame = smoothExport(time)
      return Math.min(frameDistance(leftExport, frame), frameDistance(rightExport, frame))
    })
    assert.ok(exportPanDistances.filter(distance => distance > 5).length >= 2,
      `MP4 did not contain an intermediate pan position: ${exportPanDistances}`)
    assert.ok(frameDistance(leftExport, smoothExport(3.1)) < 4, 'Export zoomed out inside the merged pause')
    assert.ok(frameDistance(rightExport, pausedExport) > 10, 'Export did not zoom back out during the pause')
    await choose(styleSelect, 'Responsive')
    const responsiveExport = await exportTypingZoom('typing-zoom-responsive.mp4')
    const styleDistances = [3.53, 3.6, 3.67].map(time => frameDistance(smoothExport(time), responsiveExport(time)))
    assert.ok(styleDistances.filter(distance => distance > 5).length >= 2,
      `MP4 did not apply the selected follow style: ${styleDistances}`)
    await command('take.mode', { enabled: true })
    assert.equal((await timelineZooms()).length, 1, 'Take Mode showed overlapping automatic zooms')
    const takeDuringPause = await previewPixels(3.1)
    const takeAfterTyping = await previewPixels(5.85)
    assert.ok(frameDistance(takeDuringPause, takeAfterTyping) > 10, 'Take Mode zoomed out inside the merged pause')
    console.log('[verify-mcp] Typing zoom merged pauses, resolved click overlap and preserved the follow style in preview, project save and MP4.')

    const selectionMetadata = path.join(caretFixture, 'selection-metadata.json')
    const selectionProject = path.join(caretFixture, 'selection.rsproj')
    await fs.writeFile(selectionMetadata, JSON.stringify({
      platform: 'win32', recordingGeometry, events: mouseEvents,
      textCaretEvents: textCaretEvents.filter(({ timestamp }) => timestamp >= 3650),
    }))
    const legacyZoom = {
      id: 'legacy-normal', type: 'zoom', laneId: lane.id, startTime: 2, duration: 1,
      transitionDuration: 0.4, easing: 'Balanced', zoomLevel: 3, targetX: 0, targetY: 0, mode: 'fixed', zIndex: 0,
    }
    await fs.writeFile(selectionProject, JSON.stringify({
      videoPath: caretVideo, metadataPath: selectionMetadata, duration: 6,
      zoomRegions: {
        [legacyZoom.id]: legacyZoom,
        outside: { ...legacyZoom, id: 'outside', startTime: 5.6, duration: 0.4 },
      },
    }))
    await longCommand('project.open', { path: selectionProject })
    await command('timeline.fit')
    const mouseId = 'auto-zoom-500-0'
    const keyboardId = 'auto-zoom-typing-3650'
    const ids = [mouseId, keyboardId, legacyZoom.id, 'outside']
    const zoomDetails = async () => Promise.all(ids.map(async (id) => (await state('regions', { id })).data))
    const badge = (id) => renderer(`document.querySelector('[data-region-id="' + ${JSON.stringify(id)} + '"]')?.title`)
    assert.deepEqual(await Promise.all(ids.map(badge)), ['Mouse Zoom', 'Keyboard Zoom', 'Normal Zoom', 'Normal Zoom'])
    await command('region.select', { id: legacyZoom.id })
    assert.ok(await renderer(`document.getElementById('editor-inspector').innerText.includes('Normal Zoom')`))
    if (process.platform === 'win32') {
      const captionGap = await renderer(`(() => {
        const { x, width } = navigator.windowControlsOverlay.getTitlebarAreaRect()
        const button = document.querySelector('[aria-label="Hide inspector"]').getBoundingClientRect()
        const captionStart = width > 0 ? x + width : innerWidth - 138
        return captionStart - button.right
      })()`)
      assert.ok(captionGap >= 12, `Inspector toggle is too close to Windows controls (${captionGap}px)`)
    }
    await renderer(`document.querySelector('[aria-label="Hide inspector"]').click()`)

    const { startX, endX, startY, endY, target } = await renderer(`(() => {
      const rect = id => document.querySelector('[data-region-id="' + id + '"]').getBoundingClientRect()
      const mouse = rect(${JSON.stringify(mouseId)})
      const keyboard = rect(${JSON.stringify(keyboardId)})
      const startX = Math.round(mouse.left + mouse.width / 4)
      const endX = Math.round(keyboard.left + keyboard.width / 3)
      const startY = Math.round(mouse.top - 4)
      const endY = Math.round(mouse.top + mouse.height / 2)
      const target = document.elementFromPoint(startX, startY)
      return { startX, endX, startY, endY, target: target?.closest('[data-region-id]')?.dataset.regionId ?? null }
    })()`)
    assert.equal(target, null, 'The drag must start in empty track space')
    const debuggerApi = appState.editorWin.webContents.debugger
    debuggerApi.attach('1.3')
    try {
      const pointer = (type, x, y, buttons) =>
        debuggerApi.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 })
      await pointer('mousePressed', startX, startY, 1)
      await pointer('mouseMoved', endX, endY, 1)
      await waitFor(
        () => renderer('Boolean(document.querySelector("[data-zoom-marquee]:not([hidden])"))'),
        'The area outline did not appear',
      )
      await pointer('mouseReleased', endX, endY, 0)
    } finally {
      debuggerApi.detach()
    }

    const originSelect = 'selected-zoom-origin'
    await waitFor(async () => (await selectValue(originSelect)) === 'All Selected', 'The inspector did not open on All Selected')
    const pressButton = (label) => renderer(`[...document.querySelectorAll('#editor-inspector button')]
      .find(button => button.offsetWidth > 0 && button.textContent.trim() === ${JSON.stringify(label)}).click()`)
    const before = await zoomDetails()
    await choose(originSelect, 'Mouse Zoom')
    await pressButton('Rapid')
    await pressButton('Apply to 1 Selected')
    assert.deepEqual(await zoomDetails(), [{ ...before[0], transitionDuration: 0.4 }, ...before.slice(1)])
    await command('history.undo')
    assert.deepEqual(await zoomDetails(), before, 'Undo did not restore the scoped animation change')

    await choose(originSelect, 'All Selected')
    await pressButton('Quick')
    await pressButton('Apply to 3 Selected')
    const allSelected = before.map((zoom, index) => index < 3 ? { ...zoom, transitionDuration: 0.7 } : zoom)
    assert.deepEqual(await zoomDetails(), allSelected, 'All Selected changed an excluded zoom or another property')
    await command('history.undo')
    assert.deepEqual(await zoomDetails(), before, 'Selected zooms did not share one undo entry')
    await command('history.redo')
    const savedSelection = await longCommand('project.save', { name: 'Zoom selection verification' })
    await longCommand('project.open', { path: path.join(savedSelection.filePath, 'project.rsproj') })
    assert.deepEqual((await zoomDetails()).map(({ origin, transitionDuration }) => [origin, transitionDuration]),
      allSelected.map(({ origin, transitionDuration }) => [origin, transitionDuration]))
    await renderer('document.querySelector(\'[aria-label="Animation"]\').click()')
    await pressButton('Rapid')
    await pressButton('Apply to All Zoom Regions')
    assert.deepEqual((await zoomDetails()).map(({ transitionDuration }) => transitionDuration), [0.4, 0.4, 0.4, 0.4])
    console.log('[verify-mcp] Zoom origin badges, legacy origin, area selection, scoped edits, undo, reopen and global edits passed.')
  }

  try {
    if (phase === 'restart') {
      const status = await manager.initializeMcpServer()
      assert.equal(status.enabled, true)
      assert.equal(status.running, true)
      client = await connect(status.endpoint)
      assert.equal((await client.listTools()).tools.length, 4)
      await client.close()
      await manager.configureMcpSettings({ enabled: false })
      assert.equal(manager.getMcpServerStatus().running, false)
      console.log('[verify-mcp] Restart persistence and disable passed.')
    } else if (['typing-zoom', 'text-appearance', 'ui-performance'].includes(phase)) {
      const status = await manager.configureMcpSettings({ enabled: true, port: await freePort() })
      client = await connect(status.endpoint)
      if (phase === 'typing-zoom') await verifyTypingZoom()
      else if (phase === 'ui-performance') {
        const { verifyUiPerformance } = await import('./verify-ui-performance.mjs')
        await verifyUiPerformance({ sandbox, appState, fixture, longCommand, command, renderer, waitFor })
      } else await verifyTextAppearance()
      await client.close()
    } else {
      assert.deepEqual(manager.getMcpSettings(), { enabled: false, port: 32123 })
      assert.equal((await manager.initializeMcpServer()).running, false)
      const port = await freePort()
      const status = await manager.configureMcpSettings({ enabled: true, port })
      assert.equal(status.running, true)
      client = await connect(status.endpoint)
      const tools = (await client.listTools()).tools
      assert.deepEqual(tools.map((item) => item.name).sort(), [
        'editor_command',
        'editor_help',
        'editor_preview',
        'editor_state',
      ])
      assert.ok(tools.every((item) => item.description.length < 160))
      assert.equal((await state()).summary.projectOpen, false)
      await command('project.list')
      assert.equal((await client.listResourceTemplates()).resourceTemplates.length, 2)
      assert.ok(
        (await client.readResource({ uri: 'recordsaas://operations/take.split' })).contents[0].text.includes('offset'),
      )
      for (const [name, definition] of Object.entries(MCP_OPERATIONS)) {
        definition.schema.parse(definition.example)
        assert.ok(describeOperation(name).inputSchema)
      }
      console.log(
        `[verify-mcp] No-credential connection, four tools, resources and ${Object.keys(MCP_OPERATIONS).length} operation schemas passed.`,
      )

      const video = path.join(sandbox, 'source.mp4')
      const audio = path.join(sandbox, 'music.wav')
      const silenceRecording = path.join(sandbox, 'recording-with-silence.wav')
      const image = path.join(sandbox, 'overlay.png')
      fixture([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x180:rate=30',
        '-t',
        '6',
        '-c:v',
        'libx264',
        '-g',
        '30',
        '-pix_fmt',
        'yuv420p',
        video,
      ])
      fixture(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', audio])
      fixture([
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3',
        '-f', 'lavfi', '-i', 'anullsrc=channel_layout=mono:sample_rate=48000:duration=1',
        '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=0.5',
        '-f', 'lavfi', '-i', 'anullsrc=channel_layout=mono:sample_rate=48000:duration=1',
        '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000:duration=0.5',
        '-filter_complex', '[0:a][1:a][2:a][3:a][4:a]concat=n=5:v=0:a=1[out]',
        '-map', '[out]', '-c:a', 'pcm_s16le', silenceRecording,
      ])
      fixture(['-f', 'lavfi', '-i', 'color=c=blue:s=80x80', '-frames:v', '1', image])
      await longCommand('project.openVideo', { path: video })
      assert.equal((await state()).summary.projectOpen, true)
      assert.ok((await state()).summary.durationSeconds > 5.9)
      const previewMedia = () => renderer(`[...document.querySelectorAll('video, audio')]
        .filter(element => element.currentSrc)
        .map(element => ({ paused: element.paused, seeking: element.seeking, time: element.currentTime }))`)
      const assertPreviewPaused = async () => {
        await waitFor(async () => {
          const media = await previewMedia()
          return media.length > 0 && media.every(element => element.paused && !element.seeking)
        }, 'Preview media continued playing')
        const pausedMedia = await previewMedia()
        await new Promise(resolve => setTimeout(resolve, 200))
        assert.deepEqual(await previewMedia(), pausedMedia, 'Paused preview media advanced')
      }
      assert.equal(await renderer('Boolean(document.querySelector(\'button[aria-label="Fit timeline (Shift+Z)"]\'))'), true)
      assert.equal(await renderer('Boolean(document.querySelector(\'[aria-label="Video aspect ratio"]\'))'), true)
      const layout = appState.editorWin.webContents.debugger
      layout.attach('1.3')
      try {
        for (const [width, height] of [[1280, 720], [1600, 900]]) {
          await layout.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
          assert.equal(await renderer(`(() => {
            const rail = document.querySelector('[aria-label="Timeline tools"]').getBoundingClientRect()
            return ['Fit timeline (Shift+Z)', 'Undo (Ctrl/Cmd+Z)', 'Redo (Ctrl/Cmd+Shift+Z)', 'Timeline zoom', 'Video aspect ratio'].every(label => {
              const bounds = document.querySelector('[aria-label="' + label + '"]').getBoundingClientRect()
              return bounds.width > 0 && bounds.right <= (label === 'Video aspect ratio' ? innerWidth : rail.right) && bounds.left >= 0
            })
          })()`), true, `Core timeline controls clipped at ${width}×${height}`)
        }
        const appearance = (dark) => renderer(`(async () => {
          document.documentElement.classList.toggle('dark', ${dark})
          const cut = document.querySelector('button[aria-label="Add cut region"]')
          const split = document.querySelector('button[aria-label="Split at playhead (S)"]')
          const more = document.querySelector('button[aria-label="More timeline actions"]')
          const toolbar = cut.closest('section')
          await new Promise(resolve => setTimeout(resolve, 200))
          return {
            heights: [cut, split, more].map(button => button.offsetHeight),
            background: getComputedStyle(toolbar).backgroundColor,
          }
        })()`)
        const wasDark = await renderer('document.documentElement.classList.contains("dark")')
        const light = await appearance(false)
        const dark = await appearance(true)
        await appearance(wasDark)
        assert.equal(new Set(light.heights).size, 1, JSON.stringify(light))
        assert.deepEqual(dark.heights, light.heights)
        assert.notEqual(dark.background, light.background, 'Timeline toolbar colors did not follow the theme')
      } finally {
        await layout.sendCommand('Emulation.clearDeviceMetricsOverride')
        layout.detach()
      }
      await renderer('document.querySelector(\'[aria-label="More timeline actions"]\').click()')
      await waitFor(
        () => renderer('document.activeElement?.textContent.trim() === "Previous edit point"'),
        'Timeline actions menu did not move focus to its first action',
      )
      assert.equal(await renderer('Boolean(document.getElementById("timeline-actions")?.textContent.includes("Zoom video"))'), true)
      await renderer('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))')
      assert.equal(await renderer('document.activeElement.getAttribute("aria-label")'), 'More timeline actions')
      assert.equal(await renderer(`(() => {
        const settings = document.querySelector('button[aria-label="Open Settings"]')
        settings.focus()
        return settings.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
      })()`), true, 'Playback intercepted Space on Settings')
      await renderer('window.dispatchEvent(new KeyboardEvent("keydown",{key:"s",ctrlKey:true,cancelable:true}))')
      await waitFor(() => renderer('Boolean(document.getElementById("project-export-name"))'), 'Ctrl+S did not open the project naming form')
      await renderer('window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",cancelable:true}))')
      await renderer('[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Cancel")?.click()')
      await renderer('document.querySelector(\'button[aria-label="Home"]\').click()')
      await waitFor(() => renderer('Boolean(document.querySelector("dialog[open]"))'), 'New recording could be left without a save prompt')
      await renderer('document.querySelector(\'dialog[open] button\').click()')
      appState.editorWin.close()
      await waitFor(() => renderer('Boolean(document.querySelector("dialog[open]"))'), 'Closing the editor did not offer to save the recording')
      await renderer('document.querySelector(\'dialog[open] button\').click()')
      await command('timeline.zoom', { factor: 2 })
      assert.equal((await command('timeline.fit')).timelineZoom, 1)
      const batchCuts = await command('timeline.cutRanges', { ranges: [{ start: 1, end: 1.4 }, { start: 2, end: 2.5 }] })
      assert.equal(batchCuts.createdCuts.length, 2)
      const repeated = await command('timeline.cutRange', { start: 1, end: 1.4 })
      assert.equal(repeated.createdCuts.length, 0)
      await command('playback.seek', { time: 0 })
      assert.equal((await command('playback.editPoint', { direction: 'next' })).currentTime, 1)
      await command('history.undo')
      for (const cut of batchCuts.createdCuts) assert.equal((await state('regions', { id: cut.id })).data, null)
      await command('playback.seek', { time: 0 })
      console.log('[verify-mcp] Save shortcut, close prompt, timeline fit, batch cuts, navigation and undo passed.')

      const originalTextFrame = await previewImage(2)
      const textOverlay = await command('region.add', {
        regionType: 'text', startTime: 1.5, duration: 1,
        properties: { text: 'Build concluído', style: 'callout', x: 0.6, y: 0.5, fontSize: 56 },
      })
      assert.equal(textOverlay.region.text, 'Build concluído')
      await waitFor(() => renderer('Boolean(document.querySelector(\'[aria-label="Font"]\'))'), 'Text typography settings missing')
      const styled = {
        fontFamily: 'georgia', fontSize: 72, fontWeight: 'bold', italic: true, alignment: 'left',
        opacity: 0.9, outlineWidth: 3, outlineColor: '#111111', backgroundColor: '#fa2ddd',
        backgroundOpacity: 1, cornerRadius: 0, showLeader: false,
        enterAnimation: 'bounce', enterDuration: 0.3, exitAnimation: 'spin', exitDuration: 0.3,
        loopAnimation: 'swing', loopDuration: 0.5,
      }
      await command('region.update', { id: textOverlay.id, updates: styled })
      const styledRegion = (await state('regions', { id: textOverlay.id })).data
      for (const [key, value] of Object.entries(styled)) assert.equal(styledRegion[key], value, key)
      await waitFor(() => renderer(`document.querySelector('[aria-label="Font"]')?.value === 'Georgia'`),
        'Font did not update in the inspector')
      await renderer(`(() => {
        const input = [...document.querySelectorAll('label')].find(label => label.textContent === 'Font size').control
        input.focus()
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '90')
        input.blur()
      })()`)
      assert.equal((await state('regions', { id: textOverlay.id })).data.fontSize, 90)
      const textPreview = await previewImage(2)
      if (textPreview === originalTextFrame) {
        const previewClock = await renderer(`(() => {
          const video = document.querySelector('#mcp-preview-source')
          const context = document.querySelector('[data-mcp-preview]').getContext('2d')
          return { currentTime: video?.currentTime, ready: video?.readyState, paused: video?.paused,
            opacity: context.globalAlpha, textHandle: Boolean(document.querySelector('[aria-label="Move text overlay"]')) }
        })()`)
        assert.fail(`Text region did not change the canvas: ${JSON.stringify({ region: textOverlay.region, previewClock })}`)
      }
      await command('region.delete', { id: textOverlay.id })
      assert.equal((await state('regions', { id: textOverlay.id })).data, null)
      const frameToHold = await previewImage(0.5)
      const frozen = await command('region.add', {
        regionType: 'freeze-frame', startTime: 1.5, duration: 1,
        properties: { frameTime: 0.5 },
      })
      assert.equal(frozen.region.frameTime, 0.5)
      assert.ok(await previewImage(2) === frameToHold, 'Freeze frame did not match the chosen source frame')
      assert.ok(await previewImage(2.7) !== frameToHold, 'Freeze frame continued after its right edge')
      await command('history.undo')
      assert.equal((await state('regions', { id: frozen.id })).data, null)
      console.log('[verify-mcp] Text and freeze frame changed only the selected intervals in the real preview.')

      const { PRELOAD_SCRIPT, RENDERER_DIST } = await import('../electron/main/lib/constants.ts')
      const recoveryBuild = path.join(sandbox, 'editor-recovery')
      await fs.cp(RENDERER_DIST, recoveryBuild, {
        recursive: true,
        filter: (source) => !path.relative(RENDERER_DIST, source).split(path.sep)[0].endsWith('-unpacked'),
      })
      const recoveryAssets = path.join(recoveryBuild, 'assets')
      const editorChunk = (await fs.readdir(recoveryAssets)).find((name) => /^EditorPage-.*\.js$/.test(name))
      assert.ok(editorChunk)
      const chunkPath = path.join(recoveryAssets, editorChunk)
      await fs.rename(chunkPath, `${chunkPath}.disabled`)
      const recoveryWindow = new BrowserWindow({ show: false, webPreferences: { preload: PRELOAD_SCRIPT } })
      try {
        const recoveryUi = (code) => recoveryWindow.webContents.executeJavaScript(code, true)
        await recoveryWindow.loadFile(path.join(recoveryBuild, 'index.html'), { hash: 'editor' })
        await waitFor(
          () => recoveryUi('document.querySelector(\'[role="alert"]\')?.textContent.includes("editor could not load")'),
          'Editor did not show a recovery action when its module was missing',
        )
        await fs.rename(`${chunkPath}.disabled`, chunkPath)
        await recoveryUi('Array.from(document.querySelectorAll("button")).find(b => b.textContent === "Reload Editor").click()')
        await waitFor(
          () => recoveryUi('Boolean(document.querySelector(\'button[aria-label="Open Settings"]\'))').catch(() => false),
          'Editor reload did not recover',
        )
      } finally {
        recoveryWindow.destroy()
      }
      console.log('[verify-mcp] Editor recovered after a failed module load.')

      const saveFolder = path.join(sandbox, 'projects', 'Safe save')
      const oldData = JSON.stringify({ name: 'Previous project' })
      const newData = JSON.stringify({ name: 'Updated project' })
      const save = (data, files, options = {}) => renderer(
        `window.electronAPI.saveProject(...${JSON.stringify([saveFolder, data, files, options])})`,
      )
      const savedMetadata = path.join(saveFolder, 'project.rsproj')
      const savedAudio = path.join(saveFolder, path.basename(audio))
      const missing = path.join(sandbox, 'missing.wav')
      assert.equal((await save(oldData, [audio])).success, true)
      assert.equal((await save(newData, [image, missing])).success, false)
      assert.equal(await fs.readFile(savedMetadata, 'utf8'), oldData)
      await assert.rejects(fs.access(path.join(saveFolder, path.basename(image))), { code: 'ENOENT' })
      const blockedMediaDestination = path.join(saveFolder, path.basename(image))
      const incoming = path.join(sandbox, 'incoming')
      await fs.mkdir(incoming)
      await fs.mkdir(blockedMediaDestination)
      const changedAudio = path.join(incoming, path.basename(audio))
      await fs.writeFile(changedAudio, 'replacement audio')
      assert.equal((await save(newData, [changedAudio, image])).success, false)
      assert.equal(await fs.readFile(savedMetadata, 'utf8'), oldData)
      assert.deepEqual(await fs.readFile(savedAudio), await fs.readFile(audio))
      await fs.rmdir(blockedMediaDestination)
      const originalDialog = dialog.showMessageBox
      try {
        dialog.showMessageBox = async () => ({ response: 1 })
        assert.equal((await save(newData, [missing], { confirmReplaceExisting: true })).success, false)
        assert.equal(await fs.readFile(savedMetadata, 'utf8'), oldData)
        assert.deepEqual(await fs.readFile(savedAudio), await fs.readFile(audio))
        assert.equal((await save(newData, [savedAudio, image])).success, true)
        assert.equal(await fs.readFile(savedMetadata, 'utf8'), newData)
        assert.equal((await save(oldData, [video], { confirmReplaceExisting: true })).success, true)
        assert.equal(await fs.readFile(savedMetadata, 'utf8'), oldData)
        await assert.rejects(fs.access(savedAudio), { code: 'ENOENT' })
      } finally {
        dialog.showMessageBox = originalDialog
      }
      console.log('[verify-mcp] Failed project saves preserved existing media and metadata; update and replacement succeeded.')

      await command('playback.seek', { time: 0 })
      assert.equal((await command('playback.play')).isPlaying, true)
      await waitFor(async () => (await previewMedia()).some(element => !element.paused), 'Preview did not start playing')
      await renderer(`document.querySelector('button[aria-label="Open Settings"]').click()`)
      assert.equal((await command('playback.play')).isPlaying, false)
      await assertPreviewPaused()
      await waitFor(
        () =>
          renderer(
            `Boolean([...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'MCP'))`,
          ),
        'MCP settings tab missing',
      )
      await renderer(
        `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'MCP').click()`,
      )
      await waitFor(
        () => renderer(`Boolean(document.querySelector('input[aria-label="Ativar servidor MCP local"]'))`),
        'MCP controls missing',
      )
      assert.ok(await renderer(`document.body.textContent.includes('Servidor em execução')`))
      const previousClipboard = clipboard.readText()
      try {
        await renderer(
          `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Copiar URL').click()`,
        )
        await waitFor(() => clipboard.readText() === status.endpoint, 'Copy URL did not copy the endpoint')
      } finally {
        clipboard.writeText(previousClipboard)
      }
      await client.close()
      await renderer(`document.querySelector('input[aria-label="Ativar servidor MCP local"]').click()`)
      await waitFor(() => !manager.getMcpServerStatus().running, 'UI disable did not stop MCP')
      await waitFor(
        () => renderer(`!document.querySelector('input[aria-label="Ativar servidor MCP local"]').disabled`),
        'UI disable stayed pending',
      )
      await renderer(`document.querySelector('input[aria-label="Ativar servidor MCP local"]').click()`)
      await waitFor(() => manager.getMcpServerStatus().running, 'UI enable did not restart MCP')
      client = await connect(manager.getMcpServerStatus().endpoint)
      assert.ok((await tool('editor_help', { topic: 'takes' })).topics.takes.details['take.trim'].inputSchema)
      await renderer(`[...document.querySelectorAll('h2')].find(heading => heading.textContent === 'Settings')
        .closest('[data-interactive]').parentElement.click()`)
      await assertPreviewPaused()
      console.log('[verify-mcp] Rendered settings enable/disable/status and actual clipboard URL passed.')
      await command('take.mode', { enabled: true })
      await command('playback.play')
      await renderer(`(() => {
        const slider = document.querySelector('[aria-label="Preview position"]')
        const { left, width } = slider.getBoundingClientRect()
        slider.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: left + width * 0.65 }))
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: left + width * 0.75 }))
        document.dispatchEvent(new MouseEvent('mouseup'))
      })()`)
      await new Promise(resolve => setTimeout(resolve, 250))
      const scrubbed = await command('playback.pause')
      assert.ok(scrubbed.currentTime >= 4.4, `Take playback reset the preview seek to ${scrubbed.currentTime}s`)
      await command('playback.seek', { time: 0.25 })
      await renderer(`document.querySelector('button[aria-label="Mark range start (I)"]').click()`)
      await waitFor(() => renderer(`document.querySelector('[aria-label="Timeline range"]')?.textContent === 'In'`),
        'The In marker did not appear')
      await command('playback.seek', { time: 0.75 })
      await renderer(`document.querySelector('button[aria-label="Mark range end (O)"]').click()`)
      await waitFor(() => renderer(`document.querySelector('[data-timeline-range]')?.getBoundingClientRect().width > 0`),
        'The In–Out range did not appear')
      await command('playback.seek', { time: 3 })
      const firstTake = (await state('takes')).data[0]
      await renderer(`document.querySelector('button[aria-label="Mark range end (O)"]')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true }))`)
      await waitFor(async () => (await state('takes')).page.total === 2, 'S did not split the take under the playhead')
      const split = { createdTakeId: (await state('takes')).data[1].id }
      await command('take.trim', { id: split.createdTakeId, edge: 'start', delta: 0.25 })
      await command('take.update', { id: firstTake.id, updates: { volume: 0.8, isMuted: false } })
      await command('take.transition', {
        transition: {
          fromTakeId: firstTake.id,
          toTakeId: split.createdTakeId,
          type: 'zoom',
          duration: 0.25,
          audioMode: 'crossfade',
          zoomStart: 0.65,
        },
      })
      await renderer(`document.querySelector('button[aria-label^="Transition from"]').click()`)
      await waitFor(() => renderer(`document.querySelector('#editor-inspector [aria-label="Transition properties"]')
        ?.textContent.includes('Starting scale · 65%')`), 'Zoom settings did not open on the right')
      await renderer(`(() => {
        const panel = document.querySelector('[aria-label="Transition properties"]')
        const input = panel.querySelector('input[type="number"]')
        input.focus()
        input.value = '0.4'
        input.blur()
      })()`)
      await renderer(`document.querySelector('[aria-label="Transition properties"] [role="slider"]')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`)
      const inspectedTransition = (await state('takes')).data.find(take => take.id === split.createdTakeId).transitionIn
      assert.equal(inspectedTransition.duration, 0.4)
      assert.equal(inspectedTransition.zoomStart, 0.66)
      await renderer(`[...document.querySelectorAll('[aria-label="Transition properties"] button')]
        .find(button => button.textContent === 'Preview midpoint').click()`)
      await waitFor(() => renderer(`(() => {
        const outgoing = document.querySelector('#mcp-preview-source')
        const incoming = document.querySelector('[data-transition-source="transition:screen"]')
        return incoming && !outgoing.seeking && !incoming.seeking && Math.abs(outgoing.currentTime - 2.8) < 0.08
          && Math.abs(incoming.currentTime - 3.45) < 0.08
      })()`), 'The preview did not decode separate source frames for the two takes')
      const transitionFrames = []
      for (const type of ['wipe-left', 'wipe-right']) {
        await command('take.transition', { transition: { ...inspectedTransition, type } })
        transitionFrames.push(await previewImage(2.8))
      }
      assert.notEqual(transitionFrames[0], transitionFrames[1], 'Opposite wipes rendered the same preview')
      await command('take.transition', { transition: inspectedTransition })
      console.log('[verify-mcp] Keyboard take split, In/Out markers, independent source frames and opposite wipes passed.')
      await command('timeline.zoom', { factor: 2 })
      const zoom = await command('region.add', {
        regionType: 'zoom',
        startTime: 1,
        duration: 2,
        properties: { mode: 'fixed', zoomLevel: 2, targetX: 0.1 },
      })
      const cut = await command('region.add', { regionType: 'cut', startTime: 1, duration: 1 })
      const preview = await client.callTool({ name: 'editor_preview', arguments: { contextId: 'main', time: 1.5 } })
      assert.ok(!preview.isError, JSON.stringify(preview))
      assert.ok(preview.content.some((item) => item.type === 'image' && item.data.length > 100))
      assert.ok(JSON.parse(preview.content.find((item) => item.type === 'text').text).time >= 2)
      assert.ok((await state('regions', { id: zoom.id })).data)
      await command('region.update', { id: cut.id, updates: { laneId: 'lane-1' } }, 'main', true)
      await command('region.update', { id: zoom.id, updates: { nonExistingProperty: 1 } }, 'main', true)
      await command('region.update', { id: zoom.id, updates: { laneId: 'missing-lane' } }, 'main', true)
      await command('region.add', { regionType: 'blur', laneId: cut.region.laneId }, 'main', true)
      const lane = (await command('timeline.lane.add')).lane
      await command('region.update', { id: zoom.id, updates: { laneId: lane.id } })
      await command('timeline.lane.move', { laneId: lane.id, direction: 'up' })
      const importedAudio = await longCommand('audio.import', { path: audio })
      importedFiles.add(importedAudio.asset.path)
      await longCommand('audio.import', { path: 'music.wav' }).then(
        () => assert.fail('Relative media path succeeded'),
        () => undefined,
      )
      const audioRegion = await command('region.add', {
        regionType: 'media-audio',
        startTime: 0,
        duration: 4,
        properties: { volume: 0.7, fadeInDuration: 0.5 },
      })
      await command('region.adaptAudioToCuts', { id: audioRegion.id })
      await command('audio.microphone', { volume: 1.2, muted: true })
      await command('audio.system', { volume: 0.8, muted: false })
      await command('audio.offset', { source: 'webcam', offsetMs: 120 })
      const monitor = await longCommand('monitor.import', { path: video, kind: 'video', prepareForTake: true })
      importedFiles.add(monitor.asset.path)
      const appended = await command('take.append', { assetId: monitor.monitor.id, audioMode: 'none' })
      assert.equal(appended.take.source.assetId, monitor.monitor.id)
      assert.equal((await state('takes')).page.total, 3)
      await command('monitor.remove', { id: monitor.monitor.id }, 'main', true)
      await command('history.undo')
      assert.equal((await state('takes')).page.total, 2)
      const duplicate = await command('take.duplicate', { id: firstTake.id })
      await command('take.move', { id: duplicate.createdTakeId, direction: 'right' })
      await command('take.replaceSource', {
        id: duplicate.createdTakeId,
        source: { kind: 'imported-video', assetId: monitor.monitor.id },
        sourceDuration: monitor.monitor.duration,
        audioMode: 'source',
      })
      assert.equal((await state('takes', { id: duplicate.createdTakeId })).data.source.assetId, monitor.monitor.id)
      await command('take.delete', { id: duplicate.createdTakeId })
      await command('monitor.addInstance', { monitorId: monitor.monitor.id, startTime: 0 })
      const nested = await command('monitor.edit.begin', { id: monitor.monitor.id })
      assert.ok(nested.contextId.startsWith('monitor:'))
      await command('frame.update', { padding: 15 }, 'main', true)
      await command('frame.update', { padding: 15 }, nested.contextId)
      const nestedAudio = await longCommand('audio.import', { path: audio }, nested.contextId)
      importedFiles.add(nestedAudio.asset.path)
      assert.ok(fsSync.existsSync(importedAudio.asset.path), 'Nested import deleted the main timeline audio asset')
      const overlay = await longCommand('monitor.import', { path: image, kind: 'image' }, nested.contextId)
      importedFiles.add(overlay.asset.path)
      await command('monitor.addInstance', { monitorId: overlay.monitor.id, startTime: 0 }, nested.contextId)
      const nestedPreview = await client.callTool({
        name: 'editor_preview',
        arguments: { contextId: nested.contextId, time: 0.5 },
      })
      assert.ok(!nestedPreview.isError, JSON.stringify(nestedPreview))
      await command('region.add', { regionType: 'temporal-properties' }, nested.contextId, true)
      await command('monitor.edit.finish', {}, nested.contextId)
      assert.equal((await state()).contextId, 'main')
      assert.equal((await state('audio')).data.media.path, importedAudio.asset.path)
      assert.equal((await state('monitors', { id: nested.editCopyId })).data.timeline.frameStyles.padding, 15)
      await command('frame.update', { padding: 24 })
      await command('history.undo')
      assert.notEqual((await state('appearance')).data.frameStyles.padding, 24)
      await command('history.redo')
      assert.equal((await state('appearance')).data.frameStyles.padding, 24)
      const extraRegion = await command('region.add', {
        regionType: 'blur',
        startTime: 3,
        duration: 1,
        properties: { width: 0.2 },
      })
      await command('history.undo')
      assert.equal((await state('regions', { id: extraRegion.id })).data, null)
      await command('history.redo')
      assert.ok((await state('regions', { id: extraRegion.id })).data)
      const temporal = await command('region.add', {
        regionType: 'temporal-properties',
        startTime: 3,
        duration: 1,
        properties: { target: 'main-screen', mainScreen: { background: { type: 'image', imagePath: image } } },
      })
      const copiedBackground = temporal.region.mainScreen.background.imagePath
      assert.notEqual(copiedBackground, image)
      assert.ok(fsSync.existsSync(copiedBackground))
      importedFiles.add(copiedBackground)
      await command('cursor.configure', { theme: 'missing-theme' }, 'main', true)
      const cursors = await command('cursor.configure')
      assert.ok(cursors.themes.length)
      await command('cursor.configure', { theme: 'Default', scale: 2 })
      const saved = await longCommand('project.save', { name: 'MCP verification' })
      assert.ok(saved.filePath)
      const savedProjectPath = path.join(saved.filePath, 'project.rsproj')
      const silenceProject = JSON.parse(await fs.readFile(savedProjectPath, 'utf8'))
      silenceProject.audioPath = silenceRecording
      silenceProject.recordingSyncOffsetMs = 0
      silenceProject.captureSourceOffsetsMs = { ...silenceProject.captureSourceOffsetsMs, recording: 0 }
      silenceProject.takeModeEnabled = false
      silenceProject.cutRegions = {}
      silenceProject.changeSoundRegions = {}
      await fs.writeFile(savedProjectPath, JSON.stringify(silenceProject, null, 2))
      await longCommand('project.open', { path: savedProjectPath })
      const microphoneCut = await command('region.add', {
        regionType: 'change-sound', startTime: 0.5, duration: 0.9,
        properties: { sourceKey: 'recording-mic', volume: 0.3 },
      })
      assert.equal(microphoneCut.region.volume, 0.3)
      assert.equal(microphoneCut.region.sourceKey, 'recording-mic')
      await command('history.undo')
      assert.equal((await state('regions', { id: microphoneCut.id })).data, null)
      const regionsBeforeAnalysis = (await state('regions')).page.total
      const reviewed = await longCommand('audio.previewSilence', { source: 'recording' })
      assert.equal(reviewed.ranges.length, 2)
      assert.equal((await state('regions')).page.total, regionsBeforeAnalysis)
      await renderer('document.querySelector(\'[aria-label="Audio"]\').click()')
      await waitFor(() => renderer('document.body.innerText.includes("Remove silence")'), 'Remove silence missing from the audio inspector')
      await renderer('[...document.querySelectorAll("button")].find(item => item.innerText.trim() === "Remove silence").click()')
      await renderer('[...document.querySelectorAll("button")].find(item => item.innerText.trim() === "Analyze silence").click()')
      await waitFor(() => renderer('document.body.innerText.includes("Apply 2 cuts")'), 'Silence preview did not list the two cuts')
      await renderer('[...document.querySelectorAll("button")].find(item => item.innerText.trim() === "Apply 2 cuts").click()')
      assert.equal((await state('regions')).page.total, regionsBeforeAnalysis + 2)
      await command('history.undo')
      const silenceResult = await longCommand('audio.removeSilence', {
        source: 'recording',
        thresholdDb: -35,
        minimumSilenceSeconds: 0.5,
        paddingSeconds: 0.12,
      })
      assert.equal(silenceResult.createdCuts.length, 2, JSON.stringify(silenceResult))
      assert.ok(
        silenceResult.createdCuts.every((cut) => cut.duration > 0.6 && cut.duration < 0.9),
        JSON.stringify(silenceResult),
      )
      await command('history.undo')
      for (const cut of silenceResult.createdCuts) {
        assert.equal((await state('regions', { id: cut.id })).data, null)
      }
      await command('history.redo')
      for (const cut of silenceResult.createdCuts) {
        assert.ok((await state('regions', { id: cut.id })).data)
      }
      console.log('[verify-mcp] Silence detection created two native cuts in one undo/redo command.')
      await longCommand('project.open', { path: savedProjectPath })
      assert.equal((await state('appearance')).data.frameStyles.padding, 24)
      assert.ok((await state()).summary.monitorAssetCount >= 2)

      const legacyPath = path.join(sandbox, 'legacy.rsproj')
      await fs.writeFile(
        legacyPath,
        JSON.stringify({
          videoPath: video,
          audioPath: silenceRecording,
          metadata: [],
          videoDimensions: { width: 320, height: 180 },
          recordingGeometry: { x: 0, y: 0, width: 320, height: 180 },
          duration: 6,
        }),
      )
      await longCommand('project.open', { path: legacyPath })
      assert.equal((await state()).summary.projectOpen, true)
      assert.equal((await state('audio')).data.microphone.muted, false)
      await longCommand('project.open', { path: path.join(sandbox, 'missing.rsproj') }).then(
        () => assert.fail('Missing project succeeded'),
        () => undefined,
      )
      console.log(
        '[verify-mcp] Real editor: video open, takes/transition, cut-over-zoom preview, lanes, audio, nested monitors, context restoration, undo/redo and current/legacy project roundtrip passed.',
      )

      const exportArgs = {
        settings: { format: 'mp4', resolution: '480p', fps: 30, quality: 'low', adaptiveRender: false },
        outputPath: path.join(sandbox, 'export.mp4'),
      }
      const exportTextStyle = { ...styled, opacity: 1, enterAnimation: 'fade', exitAnimation: 'fade' }
      const exportText = await command('region.add', {
        regionType: 'text', startTime: 3, duration: 1,
        properties: { text: 'Export overlay', style: 'callout', ...exportTextStyle },
      })
      const exportHold = await command('region.add', {
        regionType: 'freeze-frame', startTime: 1.5, duration: 1, properties: { frameTime: 0.5 },
      })
      await command('region.add', {
        regionType: 'change-sound', startTime: 0.5, duration: 0.9,
        properties: { sourceKey: 'recording-mic', volume: 0.25 },
      })
      const exportProject = await longCommand('project.save', { name: 'Editor effect verification' })
      await longCommand('project.open', { path: path.join(exportProject.filePath, 'project.rsproj') })
      const restoredText = (await state('regions', { id: exportText.id })).data
      assert.equal(restoredText.text, 'Export overlay')
      assert.equal(restoredText.startTime, 3)
      assert.equal(restoredText.duration, 1)
      for (const [key, value] of Object.entries(exportTextStyle)) assert.equal(restoredText[key], value, key)
      assert.equal((await state('regions', { id: exportHold.id })).data.frameTime, 0.5)
      assert.equal((await command('playback.play')).isPlaying, true)
      await waitFor(async () => (await previewMedia()).some(element => !element.paused), 'Preview did not start before opening Export')
      await renderer('[...document.querySelectorAll("button")].find(item => item.innerText.trim() === "Export").click()')
      await waitFor(() => renderer('Boolean(document.querySelector(\'[aria-label="Export output path"]\'))'), 'Video export dialog missing')
      assert.equal((await command('playback.play')).isPlaying, false)
      await assertPreviewPaused()
      const showSave = dialog.showSaveDialog
      try {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(sandbox, 'chosen-output.mp4') })
        await renderer('[...document.querySelectorAll("button")].find(item => item.innerText.trim() === "Choose file").click()')
        await waitFor(
          () => renderer('document.querySelector(\'[aria-label="Export output path"]\').value.endsWith("chosen-output.mp4")'),
          'Chosen output path did not reach the export form',
        )
      } finally {
        dialog.showSaveDialog = showSave
      }
      await renderer(`(() => {
        const exportDialog = document.querySelector('[aria-label="Export output path"]').closest('.modal-backdrop')
        const cancel = [...exportDialog.querySelectorAll('button')].find(button => button.textContent.trim() === 'Cancel')
        cancel.click()
      })()`)
      await waitFor(() => renderer(`!document.querySelector('[aria-label="Export output path"]')`), 'Video export dialog stayed open')
      await assertPreviewPaused()
      assert.equal((await command('playback.play')).isPlaying, true)
      await waitFor(async () => (await previewMedia()).some(element => !element.paused), 'Preview did not start before MCP export')
      const { jobId: exportJob } = await command('export.start', exportArgs)
      assert.equal((await command('playback.play')).isPlaying, false)
      await assertPreviewPaused()
      const exported = (await finishJob(exportJob)).result
      await assertPreviewPaused()
      assert.equal(exported.success, true)
      assert.ok((await fs.stat(exportArgs.outputPath)).size > 1000)
      const calloutPixels = (time) => {
        const frame = spawnSync(getFFmpegPath(), [
          '-hide_banner', '-loglevel', 'error', '-ss', String(time), '-i', exportArgs.outputPath,
          '-vf', 'crop=160:64:iw/2-80:ih*0.75-32', '-frames:v', '1',
          '-pix_fmt', 'rgb24', '-threads', '1', '-f', 'rawvideo', '-',
        ], { windowsHide: true })
        assert.equal(frame.status, 0, frame.stderr.toString())
        assert.equal(frame.stdout.length, 160 * 64 * 3)
        let matching = 0
        for (let index = 0; index < frame.stdout.length; index += 3) {
          const [red, green, blue] = frame.stdout.subarray(index, index + 3)
          if (red > 210 && green < 105 && blue > 170 && blue < 235) matching++
        }
        return matching
      }
      const fadedIn = calloutPixels(3.5)
      assert.ok(fadedIn > 400, `Styled callout background is missing from the exported video (${fadedIn} matching pixels)`)
      assert.ok(calloutPixels(3.03) < fadedIn / 3, 'Callout fade-in was not rendered')
      assert.ok(calloutPixels(3.94) < fadedIn / 3, 'Callout fade-out was not rendered')
      const microphoneLevelAt = (time) => {
        const measured = spawnSync(getFFmpegPath(), [
          '-hide_banner', '-ss', String(time), '-i', exportArgs.outputPath, '-t', '0.2',
          '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-',
        ], { encoding: 'utf8', windowsHide: true })
        assert.equal(measured.status, 0, measured.stderr)
        const level = measured.stderr.match(/mean_volume: (-?[0-9.]+) dB/)
        assert.ok(level, measured.stderr)
        return Number(level[1])
      }
      assert.ok(microphoneLevelAt(1.75) - microphoneLevelAt(0.75) >= 9, 'Microphone was not reduced in the exported interval')
      console.log('[verify-mcp] Text and freeze frame survived project reload. The exported microphone interval is attenuated.')
      const previousExport = await fs.readFile(exportArgs.outputPath)
      const cancelledJob = (await command('export.start', exportArgs)).jobId
      await command('job.cancel', { jobId: cancelledJob })
      await finishJob(cancelledJob, 'cancelled')
      assert.deepEqual(await fs.readFile(exportArgs.outputPath), previousExport)
      await waitFor(() => appState.exportProgressWin === null, 'Cancelled progress window did not close')
      const { jobId: closedJob } = await command('export.start', exportArgs)
      await waitFor(() => appState.exportProgressWin, 'Export progress window was not created')
      const progressWindow = appState.exportProgressWin
      const progressUi = (code) => progressWindow.webContents.executeJavaScript(code, true)
      await waitFor(() => progressUi('document.readyState === "complete" && Boolean(document.querySelector("#close-btn svg"))'),
        'Progress window controls did not load')
      const actions = await progressUi('[...document.querySelectorAll(".window-actions button")].map(button => button.id)')
      assert.deepEqual(actions, ['minimize-btn', 'collapse-btn', 'close-btn'])
      await progressUi('document.querySelector("#collapse-btn").click()')
      await waitFor(() => progressWindow.getBounds().width === 52, 'Progress window did not collapse')
      assert.equal(await progressUi('document.querySelector("#collapse-btn").getAttribute("aria-expanded")'), 'false')
      assert.ok(await progressUi('document.querySelector("#close-btn").getBoundingClientRect().width > 0'))
      await progressUi('document.querySelector("#close-btn").click()')
      await finishJob(closedJob, 'cancelled')
      await waitFor(() => progressWindow.isDestroyed() && appState.editorWin.isVisible(), 'Closing progress did not restore the editor')
      assert.deepEqual(await fs.readFile(exportArgs.outputPath), previousExport)
      assert.equal((await longCommand('export.start', exportArgs)).success, true)
      const blockedExportPath = path.join(sandbox, 'blocked-export.mp4')
      await fs.mkdir(blockedExportPath)
      const failedExport = await command('export.start', { ...exportArgs, outputPath: blockedExportPath })
      const failedJob = await finishJob(failedExport.jobId, 'failed')
      assert.match(failedJob.error, /Failed to save the exported file/)
      assert.equal((await fs.stat(blockedExportPath)).isDirectory(), true)
      await waitFor(
        async () => !(await fs.readdir(sandbox)).some((name) => name.startsWith('.recordsaas-export-')),
        'Temporary export was not removed after cancellation or failure',
      )
      console.log('[verify-mcp] Export cancellation, retry and destination failure preserved existing files.')


      await client.close()
      const nextPort = await freePort()
      await renderer(`document.querySelector('button[aria-label="Open Settings"]').click()`)
      await waitFor(
        () =>
          renderer(
            `Boolean([...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'MCP'))`,
          ),
        'MCP settings tab missing after project reload',
      )
      await renderer(
        `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'MCP').click()`,
      )
      await waitFor(
        () => renderer(`Boolean(document.querySelector('input[aria-label="Porta MCP"]'))`),
        'MCP port control missing',
      )
      const changePortInUi = (port) =>
        renderer(`(async () => {
      const input = document.querySelector('input[aria-label="Porta MCP"]')
      input.focus()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '${port}')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise(resolve => setTimeout(resolve, 50))
      input.blur()
    })()`)
      await changePortInUi(nextPort)
      await waitFor(
        () => manager.getMcpServerStatus().endpoint === `http://127.0.0.1:${nextPort}/mcp`,
        'UI port change did not rebind MCP',
      )
      const changed = manager.getMcpServerStatus()
      client = await connect(changed.endpoint)
      assert.equal((await client.listTools()).tools.length, 4)
      await assert.rejects(fetch(`http://127.0.0.1:${port}/mcp`))
      await client.close()
      blocker = http.createServer()
      await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve))
      await changePortInUi(blocker.address().port)
      await waitFor(() => Boolean(manager.getMcpServerStatus().error), 'UI occupied port did not return an error')
      const occupied = manager.getMcpServerStatus()
      assert.equal(occupied.running, false)
      assert.match(occupied.error, /already in use/)
      await waitFor(
        () => renderer(`Boolean(document.querySelector('[role="alert"]')?.textContent.includes('already in use'))`),
        'Occupied port error missing from settings UI',
      )
      await new Promise((resolve) => blocker.close(resolve))
      blocker = null
      await manager.configureMcpSettings({ port: nextPort })
      console.log('[verify-mcp] Port change, old listener closure and occupied-port error passed.')

      const recorder = new BrowserWindow({ show: false, width: 720, height: 440, webPreferences: { preload: PRELOAD_SCRIPT } })
      const projectFolder = path.join(sandbox, 'projects', 'Recorder search fixture')
      await fs.mkdir(projectFolder)
      await fs.writeFile(path.join(projectFolder, 'project.rsproj'), JSON.stringify({ name: 'Recorder search fixture' }))
      try {
        const recorderUi = (code) => recorder.webContents.executeJavaScript(code, true)
        await recorder.loadFile(path.join(RENDERER_DIST, 'index.html'), { hash: 'recorder' })
        await waitFor(
          () => recorderUi('Boolean(document.querySelector(\'[aria-label="Record Screen"]\')?.innerText.includes("Record"))'),
          'Recorder did not expose a labeled Record action',
        )
        await recorderUi('document.querySelector(\'[aria-label="Import Project"]\').click()')
        await waitFor(() => recorderUi('document.body.innerText.includes("Recorder search fixture")'), 'Project library did not load the fixture')
        await recorderUi(`(() => {
          const field = document.querySelector('[aria-label="Search projects"]')
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'not-a-project')
          field.dispatchEvent(new Event('input', { bubbles: true }))
        })()`)
        await waitFor(() => recorderUi('document.body.innerText.includes("No projects match your search.")'), 'Project search did not filter the list')
      } finally {
        recorder.destroy()
      }
      console.log('[verify-mcp] Recorder label and recent-project search passed.')

      client = await connect(manager.getMcpServerStatus().endpoint)
      await verifyTypingZoom()
      await verifyTextAppearance()
      await client.close()


    }
    await manager.stopMcpServer()
    appState.editorWin?.destroy()
    for (const file of importedFiles) await fs.rm(file, { force: true })
    app.exit(0)
  } catch (error) {
    console.error('[verify-mcp]', error)
    await manager.stopMcpServer()
    appState.editorWin?.destroy()
    for (const file of importedFiles) await fs.rm(file, { force: true })
    app.exit(1)
  }
}

void run().catch((error) => {
  console.error('[verify-mcp]', error)
  app.exit(1)
})
