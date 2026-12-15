import { useCallback, useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import {
  AdjustmentsHorizontal, ArrowBackUp, ArrowForwardUp, Clock, Copy, DotsVertical, FlipScissorsIcon, FullscreenIcon,
  PlayerSkipBack, PlayerSkipForward, PlayerTrackNext, PlayerPause, Refresh, Scissors, Search, TextIcon, Trash, ZoomIn,
} from '@icons'
import { beginEditorHistoryBatch, finishEditorHistoryBatch, fitEditorTimeline, useEditorStore } from '../../store/editorStore'
import { findEditPoint } from '../../lib/timeline-edits'
import { findTakeToSplit } from '../../lib/takes'
import { cn, formatTime } from '../../lib/utils'
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts'
import { ToolbarButton } from './ToolbarButton'
import { Input } from '../ui/input'
import { Slider } from '../ui/slider'
import { ContextMenu, ContextMenuDivider, ContextMenuItem, ContextMenuLabel } from '../ui/context-menu'
import { TIMELINE } from '../../lib/constants'

export function PreviewControls({ onSplit, shortcutsEnabled }: { onSplit: () => void; shortcutsEnabled: boolean }) {
  const state = useEditorStore()
  const { currentTime, selectedRegionId, selectedTakeId, timelineZoom, setTimelineZoom, duration } = state
  const { undo, redo, canUndo, canRedo } = useStore(useEditorStore.temporal, useShallow(({ undo, redo, pastStates, futureStates }) => ({
    undo, redo, canUndo: pastStates.length > 0, canRedo: futureStates.length > 0,
  })))
  const { rangeStart, rangeEnd, setRangeMarks } = state
  const [rangeError, setRangeError] = useState('')
  const menuButton = useRef<HTMLButtonElement>(null)
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number; anchorX: number } | null>(null)
  const closeMenu = useCallback(() => {
    setMenuPosition(null)
    menuButton.current?.focus()
  }, [])

  useEffect(() => {
    setRangeMarks({ rangeStart: null, rangeEnd: null })
    setRangeError('')
  }, [state.videoPath, state.assetTimelineEditing?.monitorId, setRangeMarks])

  const canSplitTake = state.takeModeEnabled && !state.assetTimelineEditing && (selectedTakeId || !selectedRegionId)
    && Boolean(findTakeToSplit(state.takes, state.takeTransitions, currentTime, selectedTakeId))
  const splitRegion = selectedRegionId
    ? state.floatingMonitorRegions[selectedRegionId] ?? state.mediaAudioRegions[selectedRegionId] ??
      state.changeSoundRegions[selectedRegionId] ?? state.textRegions[selectedRegionId] ?? state.freezeFrameRegions[selectedRegionId]
    : undefined
  const splitStart = splitRegion?.startTime
  const splitEnd = (splitRegion ? splitRegion.startTime + splitRegion.duration : undefined)
  const canSplit = canSplitTake || (splitStart !== undefined && splitEnd !== undefined && currentTime - splitStart > 0.1 && splitEnd - currentTime > 0.1)
  const canCutRange = rangeStart !== null && rangeEnd !== null && rangeEnd > rangeStart && rangeEnd <= duration

  const markIn = () => {
    setRangeMarks({ rangeStart: useEditorStore.getState().currentTime })
    setRangeError('')
  }
  const markOut = () => {
    setRangeMarks({ rangeEnd: useEditorStore.getState().currentTime })
    setRangeError('')
  }

  const applyRange = () => {
    if (rangeStart === null || rangeEnd === null || !canCutRange) return
    beginEditorHistoryBatch()
    try {
      const cuts = state.cutRanges([{ start: rangeStart, end: rangeEnd }])
      if (!cuts.length) {
        setRangeError('Choose at least 0.1 seconds that are not already cut.')
        return
      }
      setRangeMarks({ rangeStart: null, rangeEnd: null })
      setRangeError('')
    } catch (error) {
      setRangeError(error instanceof Error ? error.message : String(error))
    } finally {
      finishEditorHistoryBatch()
    }
  }

  const jump = (direction: 'previous' | 'next') => {
    const current = useEditorStore.getState()
    const point = findEditPoint(current, direction)
    if (point !== undefined) current.setCurrentTime(point)
  }

  useKeyboardShortcuts(shortcutsEnabled && duration > 0 ? {
    i: markIn, o: markOut, 'shift+z': fitEditorTimeline, arrowup: () => jump('previous'), arrowdown: () => jump('next'),
  } : {})

  const actions = [
    { name: 'Zoom video', icon: ZoomIn, run: state.addZoomRegion },
    { name: 'Speed', icon: PlayerTrackNext, run: state.addSpeedRegion },
    { name: 'Blur', icon: Search, run: state.addBlurRegion },
    { name: 'Swap camera', icon: Refresh, run: state.addSwapRegion },
    { name: 'Temporal properties', icon: Clock, run: state.addTemporalPropertiesRegion, disabled: !!state.assetTimelineEditing },
    { name: 'Change sound', icon: AdjustmentsHorizontal, run: () => state.addChangeSoundRegion({ startTime: currentTime }) },
    { name: 'Text', icon: TextIcon, run: () => state.addTextRegion() },
    { name: 'Freeze frame', icon: PlayerPause, run: () => state.addFreezeFrameRegion(), disabled: !!state.assetTimelineEditing },
    { name: 'Duplicate region', icon: Copy, run: () => selectedRegionId && state.duplicateRegion(selectedRegionId), disabled: !selectedRegionId },
    { name: 'Delete region', icon: Trash, run: () => selectedRegionId && state.deleteRegion(selectedRegionId), disabled: !selectedRegionId },
  ]

  return (
    <section aria-label="Timeline tools" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/60 bg-card/95 px-3 py-2">
      <div className="flex items-center gap-1.5">
        <ToolbarButton tooltip="Add cut region" onClick={() => state.addCutRegion()} disabled={duration <= 0}>
          <Scissors className="h-4 w-4" /> Cut
        </ToolbarButton>
        <ToolbarButton tooltip="Split at playhead (S)" onClick={onSplit} disabled={!canSplit}>
          <FlipScissorsIcon className="h-4 w-4" /> Split
        </ToolbarButton>
        <ToolbarButton variant="icon" tooltip="Undo (Ctrl/Cmd+Z)" onClick={() => undo()} disabled={!canUndo}>
          <ArrowBackUp className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton variant="icon" tooltip="Redo (Ctrl/Cmd+Shift+Z)" onClick={() => redo()} disabled={!canRedo}>
          <ArrowForwardUp className="h-4 w-4" />
        </ToolbarButton>
      </div>
      <div className="flex items-center gap-1.5 border-l border-border/60 pl-3">
        <ToolbarButton tooltip="Mark range start (I)" onClick={markIn} disabled={duration <= 0} aria-pressed={rangeStart !== null}>
          In
        </ToolbarButton>
        <ToolbarButton tooltip="Mark range end (O)" onClick={markOut} disabled={duration <= 0} aria-pressed={rangeEnd !== null}>
          Out
        </ToolbarButton>
        <ToolbarButton onClick={applyRange} disabled={!canCutRange}>Cut range</ToolbarButton>
        <ToolbarButton
          ref={menuButton}
          variant="icon"
          tooltip="More timeline actions"
          aria-expanded={menuPosition !== null}
          aria-controls={menuPosition ? 'timeline-actions' : undefined}
          onClick={(event) => {
            const { left, top, width } = event.currentTarget.getBoundingClientRect()
            setMenuPosition({ x: left, y: top - 4, anchorX: left + width / 2 })
          }}
        >
          <DotsVertical className="h-4 w-4" />
        </ToolbarButton>
      </div>
      {menuPosition && (
        <ContextMenu isOpen onClose={closeMenu} position={menuPosition} alignAbove className="max-h-[80vh] overflow-y-auto">
          <div id="timeline-actions" role="group" aria-label="Timeline actions">
            <ContextMenuLabel>Navigation</ContextMenuLabel>
            <ContextMenuItem autoFocus onClick={() => { jump('previous'); closeMenu() }}>
              <PlayerSkipBack className="h-4 w-4" /> Previous edit point
            </ContextMenuItem>
            <ContextMenuItem onClick={() => { jump('next'); closeMenu() }}>
              <PlayerSkipForward className="h-4 w-4" /> Next edit point
            </ContextMenuItem>
            <ContextMenuDivider />
            <ContextMenuLabel>Editing</ContextMenuLabel>
            {actions.map(({ name, icon: Icon, run, disabled }) => (
              <ContextMenuItem
                key={name}
                disabled={disabled || duration <= 0}
                onClick={() => { run(); closeMenu() }}
              >
                <Icon className="h-4 w-4" /> {name}
              </ContextMenuItem>
            ))}
          </div>
        </ContextMenu>
      )}
      <div className="ml-auto flex items-center gap-2">
        <ToolbarButton variant="icon" tooltip="Fit timeline (Shift+Z)" onClick={fitEditorTimeline}>
          <FullscreenIcon className="h-4 w-4" />
        </ToolbarButton>
        <ZoomIn className="h-4 w-4 text-muted-foreground" />
        <Slider
          aria-label="Timeline zoom slider"
          className="w-24"
          min={TIMELINE.VIEW_ZOOM.MIN}
          max={TIMELINE.VIEW_ZOOM.MAX}
          step={TIMELINE.VIEW_ZOOM.STEP}
          value={timelineZoom}
          onChange={setTimelineZoom}
        />
        <Input
          aria-label="Timeline zoom"
          className="h-8 w-[4.5rem] px-2 text-xs"
          min={TIMELINE.VIEW_ZOOM.MIN}
          max={TIMELINE.VIEW_ZOOM.MAX}
          step={TIMELINE.VIEW_ZOOM.STEP}
          suffix="x"
          type="number"
          value={timelineZoom}
          onChange={(event) => {
            const value = event.target.valueAsNumber
            if (value >= TIMELINE.VIEW_ZOOM.MIN && value <= TIMELINE.VIEW_ZOOM.MAX) setTimelineZoom(value)
          }}
        />
      </div>
      {(rangeStart !== null || rangeEnd !== null) && (
        <p className={cn('basis-full text-xs tabular-nums', rangeError ? 'text-destructive' : 'text-muted-foreground')} role="status">
          {rangeError || `Range: ${rangeStart === null ? 'set In' : formatTime(rangeStart, true)} → ${rangeEnd === null ? 'set Out' : formatTime(rangeEnd, true)}`}
        </p>
      )}
    </section>
  )
}
