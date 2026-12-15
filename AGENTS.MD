# RecordSaaS Desktop Agent Guide (Canonical)

Single source of truth for LLM-driven maintenance of the RecordSaaS desktop app (Electron + React + TypeScript, fork of ScreenArc).

## 0. Nao pode faltar ao compactar contexto

When compressing this file for a new AI session, these items are mandatory:
1. Read order: this file first (Section 8 workflow, Section 3 code map), then only domain-specific sections required by the task.
2. Section 2: Main/Preload/Renderer boundaries, IPC wiring, project flow, media URL invariant.
3. Section 4: store state fields, `.rsproj` compatibility defaults, sync offsets, export non-obvious invariants.
4. Section 5: UI token names (values in `src/index.css`), icon system, timeline geometry constants.
5. Section 8: H5/H4 file list, ring-based retrieval, workflow checkpoints.
6. Section 9: intent -> minimum files -> risk -> validation.
7. Section 10: renderer/main boundary, `.rsproj` compat, undo/redo, media ownership, lane precedence, scope.
8. Known defects (Section 11): confirmed by date — prevent regression.

## 1. Product Mission and Scope

Electron desktop app: screen recording, timeline editing, export. Fork of ScreenArc.
- Record full screen/window/area. Camera overlay + cursor effects. Layouts: `overlay`, `side-by-side`, and portrait-only `vertical`.
- Export video; persist/reload via `.rsproj`. Media audio import + lane control.
- Optional Windows/Linux computer-audio capture: Windows = bundled WASAPI loopback helper (AAC ADTS); Linux = FFmpeg `pulse` monitor.
- Scope boundaries: desktop-first; no multi-track media audio authoring; computer audio is simple `systemAudioPath` asset; macOS disabled in recorder UI.

## 2. Runtime Architecture

Layers:
- Main: `electron/main/` — file system, native dialogs, recording/export orchestration, session files.
- Preload: `electron/preload.ts` — strict contract glue. Any renderer-to-main capability must be mirrored in `ipc/index.ts` + `preload.ts`.
- Renderer: `src/` — UI state, timeline, preview, export payload assembly.

IPC: registration `electron/main/ipc/index.ts`, handlers `electron/main/ipc/handlers/*.ts`, renderer surface `window.electronAPI`.

Critical rules:
- Electron 41+ preloads must be CommonJS `.cjs`; use `build.rollupOptions.input` + CommonJS `output.format` in `vite.config.ts`, not top-level `entry`.
- Renderer uses `window.electronAPI` only; never raw `window.ipcRenderer`.
- Timer chip: content-protected window; starts visible only after internal `did-finish-load`, stays visible across workspaces/full screen, and uses a 44px green right-edge arrow tab. Arrow or `F2` expands leftward to show elapsed time, F2, marked-take count after the first mark, and explicit clickable Stop Recording; it still exposes only `recording:toggle-timer` through preload.
- Active recording hides the recorder window instead of minimizing it, so it does not create a Windows taskbar entry; stop/cancel restores the recorder window.
- During active recording, the system tray menu includes `Open Window`; it restores, shows, and focuses the recorder window.
- Session assets go in `~/.recordsaas/recording-YYYY-MM-DD_HH-mm-ss-*`, never loose in root.
- Windows recordings start `recordsaas-text-caret.exe` when screen capture is ready. `text-caret-tracker.ts` maps physical desktop points into recording geometry and timestamps them on the same monotonic clock as video. The helper uses accessibility edit notifications and caret geometry. Recording continues if the helper cannot provide data.
- Recorder-to-editor handoff: `project:open` only after editor emits `editor:ready-for-project`; do not rely on `did-finish-load` alone.
- The editor stays hidden until its first frame is ready or the editor renderer signals that it has mounted. Maximize only when showing the window. The recorder loads Windows output devices concurrently with DirectShow inputs and waits for output validation only when opening with computer audio enabled on a specific saved output.

Media URL invariant:
- Renderer media elements use `media://file?path=<encoded absolute path>`.
- `media` scheme registered with streaming privileges before `app.ready`, served via `protocol.handle` with HTTP `Range`/`206` support.
- Backward compatible with legacy `media://...` paths; never serialize `media://file?path=...` as real project path.

Local MCP editor bridge:
- Optional MCP server lives in Main and binds only `127.0.0.1`; default off, port `32123`, no credentials. Settings are persisted at `mcp.enabled` and `mcp.port` in `electron-store`; the Settings → MCP tab applies changes immediately and reports bind failures.
- Endpoint: `http://127.0.0.1:<port>/mcp`. Uses the official TypeScript MCP SDK with stateless Streamable HTTP and JSON responses. Do not bind to `0.0.0.0` or add authentication unless the product scope changes.
- Four concise tools: `editor_help` (topic/operation schemas), `editor_state` (summary by default; filtered/paginated project, take, timeline, region, media, monitor and appearance details), `editor_command` (catalog-validated native action), and `editor_preview` (rendered canvas image + effective timestamp). Matching help resources: `recordsaas://help/{topic}` and `recordsaas://operations/{operation}`.
- Agent workflow: `editor_state` → `editor_help({operation})` → `editor_command` → `editor_state`; request `editor_preview` for visual verification. Every edit supplies the current `contextId` (`main` or `monitor:<id>`). Main-only actions reject nested monitor context; nested edits remain isolated until `monitor.edit.finish`.
- `src/lib/mcp/catalog.ts` is the shared operation/schema/help registry; `src/lib/mcp/dispatcher.ts` serializes renderer edits and calls Zustand/Zundo and existing editor flows. Main ↔ renderer requests use typed IPC in `electron/main/features/mcp-manager.ts`, `electron/main/ipc/index.ts` and `electron/preload.ts`.
- Long operations return `jobId`; inspect `editor_state({section:"jobs"})`, use `job.cancel` only when cancellable. Export runs locally without login, remote authorization, or credit billing.
- The MCP regions section reports the same legacy zoom origins as the timeline. `region.selectZooms` shares the editor's transient selection. `region.applyAnimationToSelected` changes only the supplied properties, with an optional origin filter, in one undo entry. `typingZoom.configure` edits the main project settings exposed in the appearance section. The audio section reports automatic capture offsets in milliseconds separately from the editable manual offsets.
- MCP media imports require explicit absolute paths and copy media into app-owned storage. `project.open` loads `.rsproj`; `project.openVideo` creates an editable project from a local video; project loading is acknowledged only after renderer state is ready. Recording controls are outside MCP scope.
- Each MCP command forms one complete Zundo entry; pending native history is flushed before execution and cleared on project load. Imported assets must remain available to undo history and other monitor timelines. Preview temporarily disables background throttling so a minimized/occluded editor can still render its requested frame.
- Validation: `npm run build` then `npm run verify:mcp` runs the actual Electron Main/preload/renderer with isolated settings, local media and an SDK client. Successful MP4 rendering and cancellation require no account or server.
- Time contract: source seconds describe original media, Take Mode composition seconds follow ordered EDL and transitions, and output seconds follow cuts/speed. Take positions are derived; never pass destination positions. A cut hides visual/audio/effect output across that interval while authored overlapping regions remain in state. Trim changes a source window; deleting a take ripples the EDL.
- Timeline and MCP share the same range cut action. `timeline.cutRanges` applies reviewed ranges in one undo entry, `timeline.fit` restores the viewport, and `playback.editPoint` navigates cut and take boundaries. `take.append` adds a prepared video asset at the end of the main take sequence and keeps its asset available while referenced.
- `audio.previewSilence` reports intervals without editing. The Audio panel can review and deselect ranges before applying. `audio.removeSilence` remains a direct apply command. Both use the same analysis and reject overlapping Take Mode transitions.
- `text` and `freeze-frame` are native timeline regions exposed by `region.add` and `region.update`. Text uses normalized canvas-center coordinates and is composed after take transitions. Freeze is main-timeline only. `frameTime` is an active-timeline timestamp mapped to the underlying source at render time. The Timeline Segment target renders all visual layers at that timestamp and applies its own visibility overrides. Main screen freezes the screen and its cursor. Both targets leave the timeline duration and audio timebase intact.
- `timeline.zoom` changes viewport scale (1×–100×); zoom regions change the rendered image. Zoom pan coordinates are centered fractions `[-0.5,0.5]`. Monitor asset identity differs from each floating-monitor region instance; first nested edit creates/reuses the `<name> Edit` copy. Only `Content Root` may hold cuts/change-sound; lane order defines overlay precedence. Global recording/system gain is linear 0–1.5; media/per-region gain is 0–1. Recording/system positive sync offsets delay, webcam positive offset advances; offsets are milliseconds.

## 3. Code Map (Where to Read First)

Entry/app flow: `src/App.tsx`, `src/pages/RecorderPage.tsx`, `src/components/recorder/ImportProjectModal.tsx`, `src/lib/recorder-window.ts`, `src/pages/EditorPage.tsx`, `src/pages/RendererPage.tsx`

Store: root `src/store/editorStore.ts` (Zustand + Immer + Zundo). Slices in `src/store/slices/`: `projectSlice`, `timelineSlice`, `playbackSlice`, `frameSlice`, `audioSlice`, `uiSlice`, `presetSlice`, `webcamSlice`.

Timeline/media UI: `src/components/editor/Timeline.tsx`, `src/lib/takes.ts`, `src/components/editor/timeline/TakeTrack.tsx`, `src/components/editor/sidepanel/TakeSettings.tsx`, `src/components/editor/RegionSettingsPanel.tsx`, `src/components/editor/sidepanel/MediaAssetsPanel.tsx`, `src/components/editor/SidePanel.tsx`, `src/components/editor/timeline/*.tsx`

Preview/export: `src/components/editor/Preview.tsx`, `src/components/editor/PreviewControls.tsx`, `src/components/editor/ExportModal.tsx`, `src/hooks/useExportProcess.ts`, `src/pages/RendererPage.tsx`, `electron/main/features/export-manager.ts`

IPC/integration: `electron/main/ipc/index.ts`, handlers `media.ts`/`recording.ts`/`export.ts`/`file-system.ts`/`audio-waveform.ts`, `electron/main/features/recording-manager.ts`, `electron/preload.ts`, `electron/main/features/screen-encoder.ts`, `electron/main/features/windows-screen-capture.ts`, native helper `native/RecordSaaS.SystemAudio/Program.cs`

Types: `src/types/index.ts`, `src/types/screen-encoder.ts`, `src/types/mcp.ts`
MCP: `electron/main/features/mcp-manager.ts`, `src/lib/mcp/catalog.ts`, `src/lib/mcp/dispatcher.ts`, `src/components/settings/McpTab.tsx`
Release: `.github/workflows/release.yml`, `.releaserc.json`

## 4. State and Contract Baseline

Store: Zustand + Immer + Zundo. Undo/redo partialized to visual/timeline state only; operational state must not pollute history.

Media-audio contract state fields:
- `systemAudioPath`, `systemAudioUrl`, `systemAudioVolume`, `systemAudioMuted`
- `recordingSyncOffsetMs`, `systemAudioSyncOffsetMs` (per-source constant offset, ms; persisted in `.rsproj`; default `0`, clamp `[-10000,10000]`; positive delays, negative advances; preview: `targetTime = sourceTime + offsetSec`; export: `adelay`/`atrim`+`apad` via `applyAudioSyncOffset` in `export-manager.ts`)
- `webcamSyncOffsetMs` (manual residual webcam offset, ms; persisted in `.rsproj`; default `0`, clamp `[-10000,10000]`; positive advances webcam, negative delays; copied from a custom Recording Profile into new recording metadata; applies only to the recorded webcam in Preview, scrub, Take Mode and Renderer/export; never to imported/temporal media)
- `mediaAudioClip`, `mediaAudioRegions`, `changeSoundRegions`
- `floatingMonitors`, `floatingMonitorRegions`
- `FrameStyles.portraitScreenZoom` and `portraitScreenPanX`/`portraitScreenPanY` are optional for legacy `.rsproj` compatibility; absent values mean zoom `1` and centered pan `0`. They affect the main screen only in 9:16 and are included in temporal main-screen properties.
- `webcamLayout.mode = vertical` is valid only for 9:16; switching the base composition to landscape returns that layout to overlay, and temporal vertical data renders as overlay in landscape. The camera spans the composition width, uses a 16:9 band capped at 38% of available canvas height, and supports `top-center`, `center-center`, and `bottom-center` anchors. Existing camera crop, border radius, and effects remain active.
- MCP `audio.removeSilence` analyzes the selected captured audio with FFmpeg and adds native Content Root cut regions. Source capture offsets and sync offsets are mapped to composition time; Take Mode maps each audible session-audio take and rejects overlapping transitions. Existing cuts are subtracted before region creation.

Take-mode contract: `takeModeEnabled` optional (defaults legacy); `sourceDuration` = physical length, `duration` = EDL length; `takes` order canonical, positions via `positionTakes`, never serialize destination starts; `takeTransitions` only adjacent, missing = hard cut; `currentTime` = composition time; lower timeline regions stay at absolute composition seconds; imported take video → app-owned storage + CFR GOP-2s proxy via `media:prepare-take-video`.

`.rsproj` compatibility defaults (when fields absent):

- `textCaretEvents` defaults to an empty array and stores only position, activity and timing. Capture and saved project JSON use milliseconds. The editor converts to seconds and generates zoom regions with a relative caret path shared by preview, Take Mode and export. `typingZoomMergeGapSeconds` accepts integers from 1 to 6, defaults to 2 for older projects, and joins typing that resumes within the selected gap. `typingZoomEnabled` defaults to true and keeps stored regions available for re-enabling.
- Zoom regions store optional `origin: 'manual' | 'mouse' | 'keyboard'`. For older regions, use the caret path and generated IDs to infer origin. Origin is independent of Auto/Fixed tracking. Drag in an empty track area (or Shift-drag over a region) to select zooms. The inspector applies the changed animation settings to All Selected or to one origin in the selection, in one undo entry.
- `mediaAudioClip = null`, `mediaAudioRegions = {}`, `changeSoundRegions = {}`
- `textRegions = {}` and `freezeFrameRegions = {}` when absent. Keep region changes in project persistence, unsaved-change tracking and history. Text regions belong to their respective main or monitor timeline. Text font families can use the built-in keys or installed family names. Missing `outlineOpacity` defaults to 1, separately from the overall overlay opacity.
- `voiceCleanupPreset = 'off'` and `voiceCleanupRumbleReduction = false` when absent. Voice cleanup works on the recorded microphone source. Use the same local FFmpeg filters for preview and export before the per-region microphone mix. `change-sound` controls microphone volume independently for a chosen interval.
- `webcamStyles.backgroundRemovalMode = 'off'` when absent. Camera modes are `off`, `chroma-key`, and `person`. `camera.style` shares the persisted style. The preview comparison switch is transient. The person model and pinned WASM ship with the app and load only when selected. Export prepares the person segmenter before drawing and propagates errors.
- `webcamLayout = { mode: 'overlay', side: 'right', webcamWidthPercent: 30 }`, `swapRegions = {}`, `temporalPropertiesRegions = {}`; Swap `hideOrigin` defaults to `false`.
- `webcamSyncOffsetMs = 0`; native Recording Profile always stays at `0`, while custom profiles may provide a new-recording default.
- Imported `.rsproj` is source of truth for editor-authored state; canonical metadata only for capture-native data. Active preset is fallback for `webcamLayout`/`webcamPosition`/`webcamStyles`/`isWebcamVisible`; project-authored takes precedence.

Preset persistence: `Preset` stores `styles`, `aspectRatio`, `webcamLayout`, `webcamPosition`, `webcamStyles`, `isWebcamVisible`, `blurDefaults`, `swapDefaults`. Defaults control only new region insertion; editing existing region updates defaults but does not serialize regions into preset.

Webcam layout: `mode: overlay | side-by-side`; `side: left | right`; `webcamWidthPercent: int` (default 30); `shape: circle | square | rectangle | phone`; `borderRadius` in pixels (circle ignores it); `crop: {top,right,bottom,left}` (default 0). `isFlipped` mirrors source pixels only and must not alter placement. `side-by-side` with padding 0 = no gap, camera not stretched. `swap` exchanges slots while Origin is visible; when `hideOrigin=true`, Target alone uses the main frame/padding with Target crop/flip. In this one-sided mode, fade dissolves Origin, slide brings the main frame from Target's side, and scale zooms Target between its normal slot and the main frame. New recordings inherit from active preset before app defaults. Do not reintroduce playback-rate nudging or border snapping (rolled back during flicker investigation).

`temporal-properties` snapshots target-specific values when inserted and never mutates base settings. Targets are `webcam` (visibility, layout `overlay|side-by-side`, split/side, placement, size/zoom behavior, shape/radius, flip, crop, border, shadow) and `main-screen` (background, padding, radius, border, shadow). Outside the region, base values return automatically. Numeric/color values interpolate; discrete values switch at midpoint. `none|fade|slide|scale` reuse Swap transition timing; slide/scale transform one rendered layer only to avoid duplicate shadows. Asset-timeline insertion is disabled. Preview and export share resolution in `renderer.ts`.

FloatingMonitor: imported visual asset with temporary editing timeline. First edit clones original as `<name> Edit` (`isEditedCopy=true`, green badge); re-edits reuse clone. On first edit, move instances pointing to original to clone before snapshot. `Show Cursor=false` on new asset edit. Image regions start at 5s. Asset editing snapshots/restores full mutable context; Media Audio belongs to local asset timeline; camera/recording audio isolated. Save canonicalizes nested drafts. Monitor regions never own swap. `CameraSwapRegion` swaps `origin`/`target` (`main-screen`/`webcam`/`floating-monitor-region` instance); equal/invalid = no render. Nested render reuses canvas by instance path; never allocate per frame. After composition replaces raw source, render with composition canvas dimensions. Legacy timelines may omit `cursorStyles`; inherit from parent context. On import, keep `timelineDuration` even if metadata is 0; constrain regions by it, not by `state.duration` until main metadata is positive.

Core audio rules: media audio follows `mediaAudioRegions` (independent from mic); `change-sound` affects only selected source; lane precedence = upper wins; region mute/volume/fade per track; computer audio follows main timeline + targetable by `change-sound`; final mix = recording + optional computer audio + media. Global Microphone/Computer Audio volume is linear through 100%; the 100-150% boost zone maps to 0..+24 dB. While boosted, preview routes active sources through one soft-knee master compressor plus an oversampled soft peak guard at -1.5 dB. Export uses lossless FLAC intermediates, applies a parallel soft-knee compressor before the lookahead limiter, keeps 5 dB of pre-AAC limiter headroom on processed tracks/final mix, and final `amix` must use `normalize=0` so mixing does not cancel the requested gain.

Media-audio cut adaptation ("Adaptar aos cortes"): `adaptMediaAudioToCuts(regionId)` in timelineSlice; algorithm in `src/lib/media-audio-cuts.ts`. Idempotency is geometric only (no serialized flag). Regions may extend past `state.duration` (no destructive clamp; export/preview clip tail). Button in `MediaAudioSettings`, disabled when `hasPendingCutAdaptation` false.

Export non-obvious invariants:
- Progress window, tray cancel, `powerSaveBlocker`, and priority boost initialized before audio/worker/FFmpeg.
- Library root: `storage.recordsaasRootPath` (default Documents/RecordSaaS). New project: no folder picker, validate name, save to `<root>/<name>/`. Existing name: replacement confirmation.
- Project saves stage media and metadata beside the destination. Updating a project commits metadata after media; replacing a project keeps the prior directory until the staged project is in place.
- FFmpeg writes to a unique temporary file in the destination directory. Publish it only after successful export; cancel and failure clean up the temporary file.
- Chunked MP4 via `fs:statFile`/`fs:readFileChunk` into MP4Box/WebCodecs (files >2GiB). Respect `MP4Box.appendBuffer` next offset; call `MP4Box.seek(0, true)` after extraction. Release samples after decode.
- RAM budget: `export.memoryLimitPercent`; `100%` < 70% physical RAM. Pause under pressure, fail with clear error.
- Clear stale `render:ready` before registering one-shot worker; `render:start` once per export.
- Progress: `export:render-progress` from renderer loop (VideoEncoder batches output). Throttle diagnostics. `exportSessionId` for correlation.
- Adaptive mode (default): preserve source dimensions + measured FPS. If FPS implausible but FFmpeg `tbr` sane, use nominal. Max 60fps export. Probe via FFmpeg metadata, not full-file parse. Webcam timing stays on source timeline (no rescale by duration ratio).
- WebCodecs: prefer hardware accel (decode/encode). H.264 Baseline preferred for throughput.
- Audio: no cuts/edits = reuse original file. Temp tracks = cancellable async FFmpeg (not `spawnSync`). Muxing copies AAC inputs (`.aac`/`.m4a`/`.mp4`); fallback encode for unknown codecs.
- Fade filters: never use `t` in FFmpeg `volume` expression without `:eval=frame` (default `once` evaluates at init with `t` undefined → `NaN` → aborts). `buildFadeVolumeFilter` in `export-manager.ts` uses `isnan` guard + `eval=frame`.
- Canvas: non-alpha, desynchronized 2D context. Cache keyed by output dims + source timestamp + visual state. `Object.values` caching by identity; never mutate in place. Cursor ripple = single backward metadata scan per frame.
- Progress window: poll `export-progress:get-state` fallback; main keeps direct DOM sync.
- Diagnostics: `npm run analyze:export-benchmark -- [logPath]`; `npm run verify:video-chunked-reader -- <path>` (>2GiB); `npm run verify:webcodecs-decode -- <path>` (missing frames). Log metrics inline as JSON strings.

IPC contracts:
- `media:import-audio` → `{canceled:true}` | `{canceled:false, asset:{path,name}}`. Media copied to runtime storage; original path never becomes session ownership.
- `fs:listSavedProjects` → `{success, rootPath, projects: SavedProjectListItem[]}` (fields: name, folderPath, projectFilePath, thumbnailPath?, thumbnailUrl?, recordedAt, sizeBytes, isLegacy).
- `recording:import-project-file` (from library modal) = same shape as `recording:import-project` (manual picker, compat path).
- `mcp:get-status` / `mcp:set-settings` read and immediately apply the local server settings; `mcp:renderer-request` / `mcp:renderer-response` bridge tool calls; `mcp:job-update` reports job progress/result; `mcp:project-load-complete` acknowledges project readiness.
- `mcp:import-media`, `mcp:import-project`, and `mcp:import-video` accept explicit paths only from the active editor renderer; imported assets are copied/prepared by Main and renderer project loading must complete before the import resolves.
- `mcp:detect-audio-silences` accepts only the active editor renderer, validates the source path and detection range, and returns FFmpeg silence intervals; `audio.removeSilence` maps them to native Content Root cuts in the renderer timeline.

## 5. UI and Styling Baseline

Token source: `src/index.css`. Theme: `[data-theme='ocean-blue']` (light + `.dark`). Tokens: `--background`, `--foreground`, `--card`, `--primary`, `--primary-foreground`, `--muted`, `--accent`, `--border`, `--input`, `--ring`, `--sidebar`, `--sidebar-border`, `--timeline-tick`, `--speed-accent`. Dark inputs use `color-scheme: dark` + `--foreground` + matching caret. Use semantic classes (`text-foreground`, `bg-card`, `border-border`), never hard-code hex.

Fonts: `--font-sans: Inter`, `--font-heading: Outfit`. Radius: `--radius: 0.24rem` (mapped: sm/md/lg/xl). Prefer `rounded-md`/`rounded-lg`; `rounded-xl`/`full` only for avatars/handles/indicators.

Icons: `src/components/ui/icons.tsx` via `@icons`. Family: Iconoir (no mixing). `IconShell` for frames, `IconSwitch` for state transitions. Hover motion in `src/index.css` with `prefers-reduced-motion` fallback. Never import icon packages directly in feature files.

Component defaults (see source files for exact values):
- Buttons: `src/components/ui/button-variants.ts` — variants `default`/`secondary`/`outline`/`ghost`/`toolbar`; sizes `default h-9`/`sm h-8`/`lg h-10`/`icon h-9`.
- Timeline actions use `ToolbarButton`, built on the shared `toolbar` variant with 32px controls. Use the shared context menu for overflow actions and keep the aspect selector with the preview controls.
- Input: `h-11 rounded-lg`. Select default `h-11`; minimal `h-9 border-border/40`.
- Slider track `h-2`; handle `w-[18px] h-[18px]`. Switch root `h-6 w-11`; thumb `h-4 w-4`.
- Collapse: `rounded-lg border bg-card`, trigger hover `bg-accent`. Context menu: translucent dark (`bg-zinc-900/60`); lane menu: themed `bg-card/95`. Tooltip: `rounded-md px-3 py-1.5`. Motion: 100-300ms color/opacity/transform.

Timeline geometry (`src/components/editor/Timeline.tsx`):
- `LANE_HEIGHT_PX=72`, `LANE_GAP_PX=8`, `RULER_HEIGHT_PX=48`, `LANE_ACTION_STRIP_WIDTH_PX=28`
- `TIMELINE_MIN_VISIBLE_LANES=2`, `TIMELINE_MAX_VISIBLE_LANES=3`
- Take mode: sticky ruler + sticky 64px EDL track. Region blocks `h-12`. Viewport buffer `+14px`.
- Resize handles centered on boundary, may extend outside; never both inside width (<40px). Visible only on select/hover. Cut blocks stay draggable after selection.
- Playhead: drag from full control line, `ew-resize`. Scrub: continuous from mousedown through window mousemove, clamp to duration, preserve playback state. `currentTime` = operational (never undo/redo); playhead subscription must not re-render full timeline.
- Scrub: coalesce with rAF, one decoder seek in flight, last target only, pause audio without timestamp changes. Final `seeked` listener before final seek, release scrub next frame. Fallback cap 1.5s. Preview must not subscribe full tree to `currentTime` during scrub (image-asset editing = exception, no video `seeked`).
- Preview: one pending frame callback max. Ordinary playback follows decoded screen frames. `canvasDimensions` = canonical export geometry; preview uses capped backing raster.
- Audio/monitor seek: single-flight queue per `HTMLMediaElement`, last target only. Never write `currentTime` from every `timeupdate`. `play()` serialized; `AbortError` expected, retry once. Monitor `seeked` after main = schedule one redraw.
- Ruler/playhead listeners installed at `mousedown` (not post-render effect); fast click must not lose `mouseup`.

Content Root lane (`CONTENT_ROOT_LANE_ID='lane-content-root'`, locked, top): only holds `cut` + `change-sound`; nothing else. Shown only with content. `addCutRegion`/`addChangeSoundRegion` fix to it. Legacy `isCutLane`/`isChangeSoundLane` removed on load, remapped. Regular lanes never accept cut/change-sound. `getFallbackLaneId` excludes it. Height 30px, `inset-y-0` blocks, neutral fill, label `z-0`. New regions ~10% video duration, clamped to next neighbor/video end. `normalizeTimelineLanes` preserves flags on import. Viewport fits Content Root + 2-3 regular lanes. Horizontal buffer `max(TIMELINE_END_BUFFER_SECONDS, maxRegionEnd - duration)`.

Zoom: `w-24` slider + numeric, 1x-100x in 0.5x steps. Preserves playhead viewport coord by scaling `scrollLeft`. Recorder windows: toolbar 1220x200, preview 1220x420, settings 1380x820. Toolbar parity: Linux/macOS match Windows order. Click-through limited to win32/darwin; Linux stays interactive. Dropdowns temporarily disable click-through. Never leave click-through while pointer over toolbar.

Animation → Zoom while typing appears for recordings with text edit activity. Merge typing pauses up to controls the per-project gap. Follow style persists as `typingZoomFollowStyle` with `responsive`, `balanced` (default), or `smooth` and affects the caret pan in preview and export. Timeline, preview and export show one automatic zoom when a typing region overlaps a click at the same lane priority and within the same take.

Recorder startup: Settings and Import Project are available during device discovery. Record waits for devices and saved preferences. Run the 60fps analysis from Settings → Recording → Analyze. Native Adaptive uses 30fps until a valid analysis recommends 60fps.

Non-negotiable: token-driven colors; reuse `src/components/ui/*`; light/dark parity; keep `h-8/h-9/h-10/h-11` density; side panel tabs stable (`general, camera, audio, media, animation, cursor`); product identity `RecordSaaS`; icons via `@icons` only.

## 6. Feature Baseline: v2.4.2 Media Audio

- Media tab: `Audio`, `Image`, `Video`. Audio: import, timeline, preview, export. Windows WASAPI helper writes AAC ADTS directly (no PCM pipe to FFmpeg). Linux = FFmpeg Pulse/PipeWire. One media-audio clip per project. `change-sound` = recording-track control. Out of scope: multi-source mixing, multi-track authoring, advanced trim, full image/video render/export.

## 7. Desktop/API Integration

Desktop export and recording do not depend on `recordsaas-api`; login, remote entitlement checks, and credit billing have been removed from the desktop app. Website account and checkout flows remain owned by `recordsaas-api`.

Release CI: `.github/workflows/release.yml`. Windows = `windows-2022` (node-gyp@10 VS2022) and installs the .NET 11 preview SDK explicitly for the Windows system-audio helper. Semantic-release creates tag first, build matrix uploads to that release. `ensure-binaries.mjs`: direct GitHub download (API fallback). Never `dotnet publish` native helper. Public assets: `RecordSaaSSetup-{mac,linux,windows}-v<version>.{zip,zip,exe}`.

## 8. Heatmap + Workflow

### Heatmap
- H5 (critical): `types/index.ts`, `projectSlice.ts`, `timelineSlice.ts`, `presetSlice.ts`, `preload.ts`, `ipc/index.ts`, `handlers/export.ts`, `handlers/file-system.ts`
- H4 (high): `Timeline.tsx`, `Preview.tsx`, `RegionSettingsPanel.tsx`, `MediaAssetsPanel.tsx`, `useTimelineInteraction.ts`, `useExportProcess.ts`
- H3 (feature): `SidePanel.tsx`, `EditorPage.tsx`, `RecorderPage.tsx`, `ExportModal.tsx`
- H2 (style): `index.css`, `sidepanel/*.tsx` (visual-only)
- H1 (docs): non-runtime text

### Workflow: Search → Analysis → Refinement → Coding → Validation
1. Classify domain; read minimum Section 3 files for it.
2. Confirm behavior from types + slice + UI/IPC; identify invariants.
3. Narrow to smallest safe edit; define contracts touched; pre-plan validation.
4. Apply minimal coherent edits across boundaries; keep type/store/UI/IPC synced; no opportunistic refactors.
5. Run targeted checks; verify compat defaults + regression flows; confirm no contract drift. For recorder toolbar: validate dropdown direction, label truncation, switching without background focus, click-through recovery after pointer leaves.

### Retrieval rings
Ring 1: entry + contract file. Ring 2: slice/handler + UI. Ring 3: related hook/handlers. Escalate to neighboring modules, then global grep only if contract ownership unknown.

## 9. Task Routing Matrix

| Intent | First files | Risk | Validation |
| --- | --- | --- | --- |
| UI tweak (tokens/panel) | `index.css`, `SidePanel.tsx`, `sidepanel/*.tsx` | Med | Light/dark visual + tab flow |
| Media-audio region bug | `types/index.ts`, `timelineSlice.ts`, `MediaAudioRegionBlock.tsx`, `MediaAssetsPanel.tsx` | High | Region create/move + playback sync |
| IPC media import | `ipc/index.ts`, `handlers/media.ts`, `preload.ts`, `MediaAssetsPanel.tsx` | High | Dialog path + runtime copy + response |
| Export mix regression | `useExportProcess.ts`, `projectSlice.ts`, `handlers/export.ts`, `ExportModal.tsx` | Crit | `verify:export-startup`; progress before heavy work; cancel works; mix + effects |
| `.rsproj` compat | `projectSlice.ts`, `presetSlice.ts`, `handlers/file-system.ts`, `types/index.ts` | Crit | Load legacy missing fields; safe defaults + preset precedence |
| Recorder toolbar/window | `RecorderPage.tsx`, `recorder-window.ts`, `electron/main/windows/recorder-window.ts` | High | Dropdown direction; label truncation; no background focus; click-through recovery |
| Screen capture/encoder | `windows-screen-capture.ts`, `screen-encoder.ts`, `recording-manager.ts`, `PerformanceTab.tsx`, `RecorderPage.tsx` | Crit | Probe encoder; Auto/manual/Generic warnings; mixed DPI; cursor once; hw vs CPU |
| Recorder-to-editor handoff | `RecorderPage.tsx`, `handlers/recording.ts`, `EditorPage.tsx` | High | Open/import starts editor with correct payload |
| Take recording/editor/export | `takes.ts`, `recording-manager.ts`, `TakeTrack.tsx`, `Preview.tsx`, `RendererPage.tsx`, `export-manager.ts` | Crit | EDL tests + global shortcut + boundary scrub + decode/probe export |
| Release CI | `release.yml`, `.releaserc.json`, `package.json` | High | Tag/version handoff + asset names + upload |

Simulation: UI tweak → H2/H3 first. Media-audio → H4/H5 first. IPC/export → H5 first.

## 10. Safe-Change Rules

1. Renderer/main strict: renderer never bypasses preload; new IPC = sync `ipc/index.ts` + handler + preload + renderer.
2. `.rsproj` compat: missing fields → safe defaults; never assume new fields in legacy.
3. Undo/redo: only visual/timeline state in history; no operational state.
4. Media ownership: runtime uses copied assets in app-owned path; original user files are not session-managed.
5. Lane precedence: upper wins; region edits keep valid bounds.
6. Scope discipline: request-specific only; no unrelated refactors in behavioral fixes.
7. MCP scope: keep the listener loopback-only and opt-in; validate every operation against the shared catalog, serialize editor mutations, enforce active timeline context, and return an error when the editor does not apply a requested operation.
8. New MCP audio analysis crosses Main through a typed preload method and editor-only IPC. Keep silence ranges in source-time units until the dispatcher maps capture/sync offsets, Take Mode positions, and Content Root bounds.

## 11. Known Defects and Confirmed Regression Knowledge

- **2026-08-12 Audio boost cancellation**: `amix` defaults to normalization, so a two-track mix attenuates each input by 6 dB and can cancel a +6 dB boost exactly. Mix all tracks once with `normalize=0`, protect peaks with the shared limiter, and keep the Microphone `volume`/`isMuted` payload aligned with Computer Audio.
- **2026-08-06 GOP seekability**: NVIDIA low-latency screen path can produce CFR MP4 with only initial IDR (no explicit GOP). 588s/60fps artifact: seek at 563s took ~82s (decode from t=0). Fix: enforce bounded GOP ≤2s for screen+webcam outputs. Validate keyframe spacing + near-end seek. Sequential decode + nominal FPS do not prove seekability. Existing files need reencode; remux doesn't create keyframes.
- **2026-08-06 Persistent-seek amplifier**: Timeline 1.5s logical fallback clears in-flight flag while `video.seeking=true`; new target restarts decode from sole IDR; repeated jumps = indefinite hang. UI release ≠ physical decoder completion; latest-target queue must not treat timeout as `seeked`.
- **2026-08-25 Capture-origin sync**: webcam records in a separate FFmpeg process (`buildWin32SplitWebcamFfmpegSpecs`). `captureSourceOffsetsMs` automatically maps each recorded source to timeline zero; `webcamSyncOffsetMs` adds a reversible device-chain residual (for example scrcpy + OBS), defaulting to `0` for native webcams. Raw AAC/ADTS and MP3 header duration may be a bitrate estimate; capture-origin measurement must use the final packet timestamp from FFmpeg progress, not the `Duration:` header.
- **2026-06-22 WASAPI downmix**: devices like SteelSeries Sonar (8ch/7.1) lose ~10dB with standard FFmpeg downmix. Fix: `-af pan=stereo|c0=FL|c1=FR,aresample=async=1` (strict FL/FR capture, no matrix). Also: C# gap-filling changed from `Stopwatch` 40ms tolerance to `totalBytesWritten` tracking with 250ms tolerance (old 40ms injected micro-silence into valid samples). Preview decoupled: mic `volume`/`isMuted` must not apply to `systemAudio`/`mediaAudio` elements (they have own `systemAudioVolume`/`systemAudioMuted`).
- **Preview pipeline**: `systemAudioMuted=true` does not prevent decode. Muted raw ADTS can reach corrupt packet → Chromium `PIPELINE_ERROR_DECODE`. Muted + corrupt audio must be isolated from playback.
- **Composed preview**: schedule ordinary playback by new screen frames with `requestVideoFrameCallback`. Polling `getVideoPlaybackQuality().totalVideoFrames` can leave the preview behind while the media clock advances. Keep animation-frame scheduling for Take Mode, held frames, and independent video layers.

## Maintenance Rule

Update this file in same PR/commit when: architecture boundaries, IPC channels/preload API, store contracts, timeline region types, media-audio rules, compatibility defaults, UI token defaults, task routing, or heatmap change. Feature/fix incomplete if this file is stale.
