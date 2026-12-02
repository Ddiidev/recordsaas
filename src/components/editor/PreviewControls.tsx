import {
  Scissors,
  ZoomIn,
  Trash,
  ArrowBackUp,
  ArrowForwardUp,
  PlayerTrackNext,
  Search,
  Refresh,
  AdjustmentsHorizontal,
  Clock,
  Copy,
} from '@icons'
import { useEditorStore } from '../../store/editorStore'
import type { AspectRatio } from '../../types'
import { useMemo } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Slider } from '../ui/slider'
import { Input } from '../ui/input'
import { ToolbarButton } from './ToolbarButton'
import { sortTimelineLanes } from '../../lib/timeline-lanes'
import { TIMELINE } from '../../lib/constants'

export function PreviewControls() {
  const {
    addZoomRegion,
    addCutRegion,
    addSpeedRegion,
    addBlurRegion,
    addSwapRegion,
    addTemporalPropertiesRegion,
    addChangeSoundRegion,
    currentTime,
    timelineLanes,
    timelineZoom,
    setTimelineZoom,
    selectedRegionId,
    duplicateRegion,
    deleteRegion,
    splitFloatingMonitorRegion,
    splitMediaAudioRegion,
    splitChangeSoundRegion,
    floatingMonitorRegions,
    mediaAudioRegions,
    changeSoundRegions,
    aspectRatio,
    assetTimelineEditing,
    setAspectRatio,
  } = useEditorStore()
  const fallbackLaneId = sortTimelineLanes(timelineLanes)[0]?.id ?? 'lane-1'

  const { undo, redo, pastStates, futureStates } = useEditorStore.temporal.getState()

  const handleDelete = () => {
    if (selectedRegionId) {
      deleteRegion(selectedRegionId)
    }
  }

  const handleDuplicate = () => {
    if (selectedRegionId) {
      duplicateRegion(selectedRegionId)
    }
  }

  const canSplitSelected = useMemo(() => {
    if (!selectedRegionId) return false
    const region =
      floatingMonitorRegions[selectedRegionId] ??
      mediaAudioRegions[selectedRegionId] ??
      changeSoundRegions[selectedRegionId]
    if (!region) return false
    const localOffset = currentTime - region.startTime
    return localOffset > 0.1 && localOffset < region.duration - 0.1
  }, [selectedRegionId, currentTime, floatingMonitorRegions, mediaAudioRegions, changeSoundRegions])

  const handleSplitAtPlayhead = () => {
    if (!selectedRegionId) return
    if (floatingMonitorRegions[selectedRegionId]) {
      splitFloatingMonitorRegion(selectedRegionId, currentTime)
    } else if (mediaAudioRegions[selectedRegionId]) {
      splitMediaAudioRegion(selectedRegionId, currentTime)
    } else if (changeSoundRegions[selectedRegionId]) {
      splitChangeSoundRegion(selectedRegionId, currentTime)
    }
  }

  return (
    <div className="h-18 bg-card/95 backdrop-blur-xl border-t border-border/60 flex items-center justify-between px-6 shadow-lg">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <ToolbarButton tooltip="Add Zoom Region" onClick={() => addZoomRegion()} disabled={!!selectedRegionId}>
            <ZoomIn className="w-4 h-4" />
            <span>Zoom</span>
          </ToolbarButton>
          <ToolbarButton tooltip="Add Cut Region" onClick={() => addCutRegion()} disabled={!!selectedRegionId}>
            <Scissors className="w-4 h-4" />
            <span>Trim</span>
          </ToolbarButton>
          <ToolbarButton tooltip="Add Speed Region" onClick={() => addSpeedRegion()} disabled={!!selectedRegionId}>
            <PlayerTrackNext className="w-4 h-4" />
            <span>Speed</span>
          </ToolbarButton>
          <ToolbarButton tooltip="Add Blur Region" onClick={() => addBlurRegion()}>
            <Search className="w-4 h-4" />
            <span>Blur</span>
          </ToolbarButton>
          <ToolbarButton tooltip="Add Camera Swap" onClick={() => addSwapRegion()} disabled={!!selectedRegionId}>
            <Refresh className="w-4 h-4" />
            <span>Swap</span>
          </ToolbarButton>
          <ToolbarButton
            tooltip="Add Temporal Properties"
            onClick={() => addTemporalPropertiesRegion()}
            disabled={!!selectedRegionId || !!assetTimelineEditing}
          >
            <Clock className="w-4 h-4" />
            <span>Temporal</span>
          </ToolbarButton>
          <ToolbarButton
            tooltip="Add Change Sound Region"
            onClick={() => addChangeSoundRegion({ startTime: currentTime, laneId: fallbackLaneId })}
            disabled={!!selectedRegionId}
          >
            <AdjustmentsHorizontal className="w-4 h-4" />
            <span>Change Sound</span>
          </ToolbarButton>
          <ToolbarButton
            variant="icon"
            tooltip="Split at playhead (S)"
            onClick={handleSplitAtPlayhead}
            disabled={!canSplitSelected}
          >
            <Scissors className="w-4 h-4" />
          </ToolbarButton>
          <ToolbarButton
            variant="icon"
            tooltip="Duplicate selected region"
            onClick={handleDuplicate}
            disabled={!selectedRegionId}
          >
            <Copy className="w-4 h-4" />
          </ToolbarButton>
          <ToolbarButton
            variant="icon"
            tooltip="Delete Selected Region"
            onClick={handleDelete}
            disabled={!selectedRegionId}
          >
            <Trash className="w-4 h-4" />
          </ToolbarButton>
        </div>

        <div className="h-8 w-px bg-border" />

        <div className="flex items-center gap-2">
          <ToolbarButton
            variant="icon"
            tooltip="Undo (Ctrl+Z)"
            onClick={() => undo()}
            disabled={pastStates.length === 0}
          >
            <ArrowBackUp className="w-4 h-4" />
          </ToolbarButton>
          <ToolbarButton
            variant="icon"
            tooltip="Redo (Ctrl+Y)"
            onClick={() => redo()}
            disabled={futureStates.length === 0}
          >
            <ArrowForwardUp className="w-4 h-4" />
          </ToolbarButton>
        </div>

        <div className="flex items-center gap-4 ml-2">
          <ZoomIn className="w-4 h-4 text-muted-foreground" />
          <div className="w-24">
            <Slider
              min={TIMELINE.VIEW_ZOOM.MIN}
              max={TIMELINE.VIEW_ZOOM.MAX}
              step={TIMELINE.VIEW_ZOOM.STEP}
              value={timelineZoom}
              onChange={setTimelineZoom}
            />
          </div>
          <Input
            aria-label="Timeline zoom"
            className="h-8 w-[4.5rem] px-2 text-center text-xs"
            max={TIMELINE.VIEW_ZOOM.MAX}
            min={TIMELINE.VIEW_ZOOM.MIN}
            step={TIMELINE.VIEW_ZOOM.STEP}
            suffix="x"
            type="number"
            value={timelineZoom}
            onChange={(event) => setTimelineZoom(Number(event.target.value))}
          />
        </div>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-3">
        <span className="text-sm font-semibold text-muted-foreground">Aspect:</span>
        <div className="w-40">
          <Select value={aspectRatio} onValueChange={(value) => setAspectRatio(value as AspectRatio)}>
            <SelectTrigger className="h-10 text-sm border-border bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="16:9">16:9 Landscape</SelectItem>
              <SelectItem value="9:16">9:16 Portrait</SelectItem>
              {aspectRatio !== '16:9' && aspectRatio !== '9:16' && (
                <SelectItem value={aspectRatio} disabled>
                  {aspectRatio} Legacy
                </SelectItem>
              )}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  )
}
