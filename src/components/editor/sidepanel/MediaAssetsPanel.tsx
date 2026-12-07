import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  FileImport,
  Music,
  AdjustmentsHorizontal,
  type IconComponent,
  IconShell,
  IconSwitch,
  MusicNoteSolid,
  Photo,
  Video,
  Upload,
  Trash,
  GripVertical,
} from '@icons'
import { useEditorStore } from '../../../store/editorStore'
import { cn, formatTime } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { CHANGE_SOUND_DRAG_TYPE, MEDIA_AUDIO_DRAG_TYPE } from '../../../lib/media-assets'
import { resolveMonitorForAssetTimeline } from '../../../lib/floating-monitor'

type MediaCategory = 'audio' | 'image' | 'video'

const categoryConfig: Array<{
  id: MediaCategory
  label: string
  icon: IconComponent
  solid?: IconComponent
}> = [
  { id: 'audio', label: 'Audio', icon: Music, solid: MusicNoteSolid },
  { id: 'image', label: 'Image', icon: Photo },
  { id: 'video', label: 'Video', icon: Video },
]

export function MediaAssetsPanel() {
  const [activeCategory, setActiveCategory] = useState<MediaCategory>('audio')
  const [isImporting, setIsImporting] = useState(false)
  const [isImportingVideo, setIsImportingVideo] = useState(false)
  const [isImportingImage, setIsImportingImage] = useState(false)
  const [takePreparation, setTakePreparation] = useState<{ requestId: string; progress: number; stage: string } | null>(
    null,
  )

  useEffect(
    () =>
      window.electronAPI.onPrepareTakeVideoProgress((payload) => {
        setTakePreparation((current) => (current?.requestId === payload.requestId ? payload : current))
      }),
    [],
  )

  const {
    currentTime,
    mediaAudioClip,
    mediaAudioRegions,
    setMediaAudioClip,
    addMediaAudioRegion,
    addChangeSoundRegion,
    clearMediaAudioClip,
    floatingMonitors,
    floatingMonitorRegions,
    selectedRegionId,
    assetTimelineEditing,
    takes,
    takeModeEnabled,
    appendImportedTake,
    addFloatingMonitor,
    updateFloatingMonitor,
    removeFloatingMonitor,
    addFloatingMonitorRegion,
    beginAssetTimelineEdit,
  } = useEditorStore(
    useShallow((state) => ({
      currentTime: state.currentTime,
      mediaAudioClip: state.mediaAudioClip,
      mediaAudioRegions: state.mediaAudioRegions,
      setMediaAudioClip: state.setMediaAudioClip,
      addMediaAudioRegion: state.addMediaAudioRegion,
      addChangeSoundRegion: state.addChangeSoundRegion,
      clearMediaAudioClip: state.clearMediaAudioClip,
      floatingMonitors: state.floatingMonitors,
      floatingMonitorRegions: state.floatingMonitorRegions,
      selectedRegionId: state.selectedRegionId,
      assetTimelineEditing: state.assetTimelineEditing,
      takes: state.assetTimelineEditing?.mainProject.takes ?? state.takes,
      takeModeEnabled: state.takeModeEnabled,
      appendImportedTake: state.appendImportedTake,
      addFloatingMonitor: state.addFloatingMonitor,
      updateFloatingMonitor: state.updateFloatingMonitor,
      removeFloatingMonitor: state.removeFloatingMonitor,
      addFloatingMonitorRegion: state.addFloatingMonitorRegion,
      beginAssetTimelineEdit: state.beginAssetTimelineEdit,
    })),
  )

  const mediaDurationLabel = useMemo(() => {
    if (!mediaAudioClip) return '--:--'
    if (mediaAudioClip.duration <= 0) return 'Loading...'
    return formatTime(mediaAudioClip.duration, true)
  }, [mediaAudioClip])
  const selectedMonitorId = useMemo(() => {
    const selectedMonitorId = selectedRegionId ? floatingMonitorRegions[selectedRegionId]?.monitorId : null
    if (!selectedMonitorId || !assetTimelineEditing) return selectedMonitorId
    return resolveMonitorForAssetTimeline(floatingMonitors, selectedMonitorId)?.id || selectedMonitorId
  }, [assetTimelineEditing, floatingMonitorRegions, floatingMonitors, selectedRegionId])

  const handleImportAudio = async () => {
    try {
      setIsImporting(true)
      const result = await window.electronAPI.importMediaAudioAsset()
      if (result.canceled || !result.asset) return

      setMediaAudioClip({
        path: result.asset.path,
        name: result.asset.name,
        startTime: 0,
        duration: 0,
      })
      addMediaAudioRegion({ startTime: 0 })
    } catch (error) {
      console.error('Failed to import media audio asset:', error)
    } finally {
      setIsImporting(false)
    }
  }

  const handleDragStart = (event: React.DragEvent<HTMLDivElement>) => {
    if (!mediaAudioClip) return
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(MEDIA_AUDIO_DRAG_TYPE, mediaAudioClip.id)
  }

  const handlePlaceAtPlayhead = () => {
    if (!mediaAudioClip) return
    addMediaAudioRegion({ startTime: currentTime })
  }

  const handleChangeSoundDragStart = (event: React.DragEvent<HTMLDivElement>) => {
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(CHANGE_SOUND_DRAG_TYPE, 'change-sound')
  }

  const handleImportVideo = async () => {
    try {
      setIsImportingVideo(true)
      const result = await window.electronAPI.importMediaVideoAsset()
      if (!result.asset) return
      const requestId = `take-video-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      setTakePreparation({ requestId, progress: 0, stage: 'Reading metadata' })
      const prepared = await window.electronAPI.prepareTakeVideo(result.asset.path, requestId)
      if (prepared.asset) addFloatingMonitor(prepared.asset)
    } catch (error) {
      console.error('Failed to import media video asset:', error)
    } finally {
      setIsImportingVideo(false)
      setTakePreparation(null)
    }
  }

  const handleImportImage = async () => {
    try {
      setIsImportingImage(true)
      const result = await window.electronAPI.importMediaImageAsset()
      if (result.asset) addFloatingMonitor({ ...result.asset, kind: 'image' })
    } catch (error) {
      console.error('Failed to import media image asset:', error)
    } finally {
      setIsImportingImage(false)
    }
  }

  const handlePlaceChangeSoundAtPlayhead = () => {
    addChangeSoundRegion({ startTime: currentTime })
  }

  const renderCategoryContent = () => {
    if (activeCategory === 'video' || activeCategory === 'image') {
      const isVideo = activeCategory === 'video'
      const visualAssets = Object.values(floatingMonitors).filter(
        (monitor) => (monitor.kind || 'video') === activeCategory,
      )
      return (
        <div className="space-y-3">
          <Button
            onClick={isVideo ? handleImportVideo : handleImportImage}
            disabled={isVideo ? isImportingVideo : isImportingImage}
            className="icon-hover w-full justify-center gap-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Upload className={cn('h-4 w-4', (isVideo ? isImportingVideo : isImportingImage) && 'animate-pulse')} />
            {isVideo
              ? isImportingVideo
                ? takePreparation
                  ? `${takePreparation.stage} ${Math.round(takePreparation.progress)}%`
                  : 'Importing...'
                : 'Import Video'
              : isImportingImage
                ? 'Importing...'
                : 'Import Image'}
          </Button>
          {isVideo && takePreparation && (
            <Button
              variant="outline"
              className="w-full"
              onClick={() => window.electronAPI.cancelPrepareTakeVideo(takePreparation.requestId)}
            >
              Cancel preparation
            </Button>
          )}

          {visualAssets.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-6 text-center">
              <p className="text-sm font-medium text-foreground">No {isVideo ? 'video' : 'image'} assets</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Import {isVideo ? 'a video and edit its timeline' : 'an image'}, then add it as a monitor.
              </p>
            </div>
          ) : (
            visualAssets.map((monitor) => {
              const isTimelineSelected = monitor.id === selectedMonitorId
              return (
                <div
                  key={monitor.id}
                  className={cn(
                    'rounded-lg border bg-violet-500/5 p-3 transition-colors',
                    isTimelineSelected
                      ? 'border-violet-500 bg-violet-500/10 ring-2 ring-violet-500/35'
                      : 'border-violet-500/30',
                  )}
                >
                  <div className="flex items-start gap-2">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-violet-500/30 bg-violet-500/10 text-violet-500 dark:text-violet-300">
                      <Video className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">{monitor.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {monitor.duration > 0 ? formatTime(monitor.duration, true) : 'Loading duration...'}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeFloatingMonitor(monitor.id)}
                      disabled={takes.some((take) => take.source.kind === 'imported-video' && take.source.assetId === monitor.id)}
                      className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                      aria-label={`Remove ${monitor.name}`}
                    >
                      <Trash className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="relative mt-3">
                    {isVideo ? (
                      <video
                        src={monitor.url}
                        muted
                        preload="metadata"
                        onLoadedMetadata={(event) => {
                          const duration = event.currentTarget.duration
                          if (Number.isFinite(duration) && duration > 0 && duration !== monitor.duration) {
                            updateFloatingMonitor(monitor.id, {
                              duration,
                              timelineDuration: monitor.timelineDuration > 0 ? monitor.timelineDuration : duration,
                            })
                          }
                        }}
                        className="aspect-video w-full rounded-md bg-black object-cover"
                      />
                    ) : (
                      <img src={monitor.url} alt="" className="aspect-video w-full rounded-md bg-black object-cover" />
                    )}
                    <span className="absolute left-1 top-1 max-w-[calc(100%_-_5rem)] truncate rounded-sm border border-border/70 bg-card/95 px-2 py-0.5 text-[10px] font-semibold text-foreground shadow-sm">
                      {monitor.originalName || monitor.name}
                    </span>
                    {monitor.isEditedCopy && (
                      <span className="absolute right-1 top-1 rounded-sm bg-emerald-500 px-2 py-0.5 font-mono text-sm font-bold leading-none text-white shadow-sm">
                        Edit
                      </span>
                    )}
                  </div>
                  <Button
                    variant="outline"
                    onClick={() => beginAssetTimelineEdit(monitor.id)}
                    className="mt-3 w-full gap-2"
                  >
                    <Video className="h-4 w-4 text-primary" />
                    Edit copy in timeline
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => addFloatingMonitorRegion(monitor.id, { startTime: currentTime })}
                    disabled={monitor.timelineDuration <= 0}
                    className="mt-2 w-full gap-2"
                  >
                    Add monitor to main timeline
                  </Button>
                  {isVideo && monitor.isSeekableProxy && !assetTimelineEditing && (
                    <Button variant="outline" className="mt-2 w-full gap-2" disabled={!takeModeEnabled || monitor.duration < 0.1}
                      title={takeModeEnabled ? 'Append after the last take' : 'Enable Take Mode to append video'}
                      onClick={() => appendImportedTake(monitor.id)}>
                      <Video className="h-4 w-4 text-primary" /> Append as take
                    </Button>
                  )}
                </div>
              )
            })
          )}
        </div>
      )
    }

    return (
      <div className="space-y-4">
        <div
          draggable
          onDragStart={handleChangeSoundDragStart}
          onDoubleClick={handlePlaceChangeSoundAtPlayhead}
          className="group cursor-grab rounded-lg border border-sky-500/30 bg-sky-500/5 px-3 py-3 active:cursor-grabbing"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <GripVertical className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">Change Sound</p>
                <p className="text-xs text-muted-foreground">Controls microphone audio by region.</p>
              </div>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-500">
              <AdjustmentsHorizontal className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Drag to a timeline lane to add a change-sound region. Double-click to add at current playhead.
          </p>
        </div>

        <Button
          onClick={handleImportAudio}
          disabled={isImporting}
          className="icon-hover w-full justify-center gap-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"
        >
          <Upload className={cn('h-4 w-4', isImporting && 'animate-pulse')} />
          {isImporting ? 'Importing...' : 'Import Audio'}
        </Button>

        {!mediaAudioClip ? (
          <div className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-6 text-center">
            <p className="text-sm font-medium text-foreground">No media audio clip</p>
            <p className="mt-1 text-xs text-muted-foreground">Import one and drag it to the timeline.</p>
          </div>
        ) : (
          <div
            draggable
            onDragStart={handleDragStart}
            onDoubleClick={handlePlaceAtPlayhead}
            className="group cursor-grab rounded-lg border border-primary/30 bg-primary/5 px-3 py-3 active:cursor-grabbing"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <GripVertical className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{mediaAudioClip.name}</p>
                  <p className="text-xs text-muted-foreground">Duration: {mediaDurationLabel}</p>
                  <p className="text-xs text-muted-foreground">
                    Clips on timeline: {Object.keys(mediaAudioRegions).length}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  clearMediaAudioClip()
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                aria-label="Remove imported audio"
              >
                <Trash className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Drag to a timeline lane to add a clip. Double-click to add at current playhead.
            </p>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col">
      <div className="p-6 border-b border-sidebar-border flex-shrink-0">
        <div className="flex items-center gap-3">
          <IconShell active className="h-10 w-10">
            <FileImport className="h-5 w-5" />
          </IconShell>
          <div>
            <h2 className="text-lg font-semibold text-sidebar-foreground">Media Assets</h2>
            <p className="text-sm text-muted-foreground">Import and place media on the timeline</p>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto stable-scrollbar p-6">
        <div className="mb-4 grid grid-cols-3 gap-2 rounded-lg border border-border bg-muted/10 p-1">
          {categoryConfig.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => setActiveCategory(category.id)}
              className={cn(
                'icon-hover flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-semibold transition-all duration-150',
                activeCategory === category.id
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              <span className="flex h-7 w-7 items-center justify-center">
                <IconSwitch
                  regular={category.icon}
                  solid={category.solid}
                  active={activeCategory === category.id}
                  className="h-4 w-4"
                />
              </span>
              <span>{category.label}</span>
            </button>
          ))}
        </div>

        {renderCategoryContent()}
      </div>
    </div>
  )
}
