import { useEffect, useState } from 'react'
import { beginEditorHistoryBatch, finishEditorHistoryBatch, useEditorStore } from '../../../store/editorStore'
import { Route, Wand, Check } from '@icons'
import { ZOOM, DEFAULTS } from '../../../lib/constants'
import { EASING_MAP } from '../../../lib/easing'
import {
  parseTypingZoomFollowStyle,
  parseTypingZoomMergeGap,
  TYPING_ZOOM_FOLLOW_STYLES,
  TYPING_ZOOM_MERGE_GAPS,
} from '../../../lib/typing-zoom'
import { getZoomOrigin, zoomOriginLabels } from '../../../lib/zoom-origin'
import type { ZoomAnimationSettings, ZoomOrigin, ZoomRegion } from '../../../types'
import { cn } from '../../../lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { Slider } from '../../ui/slider'
import { Button } from '../../ui/button'
import { Collapse } from '../../ui/collapse'
import { Switch } from '../../ui/switch'

const speedOptions = Object.keys(ZOOM.SPEED_OPTIONS) as (keyof typeof ZOOM.SPEED_OPTIONS)[]
const easingOptions = Object.keys(EASING_MAP)
const defaultAnimation = {
  transitionDuration: ZOOM.SPEED_OPTIONS[DEFAULTS.ANIMATION.SPEED.defaultValue as keyof typeof ZOOM.SPEED_OPTIONS],
  easing: DEFAULTS.ANIMATION.EASING.defaultValue,
  zoomLevel: DEFAULTS.ANIMATION.ZOOM_LEVEL.defaultValue,
}

function commonSetting<K extends keyof ZoomAnimationSettings>(regions: ZoomRegion[], key: K) {
  const first = regions[0]?.[key]
  return regions.every((region) => region[key] === first) ? first : undefined
}

export function AnimationSettingsPanel({ selectedZoomIds }: { selectedZoomIds?: readonly string[] } = {}) {
  const {
    applyAnimationSettingsToAll, applyAnimationSettingsToSelection,
    setTypingZoomEnabled, setTypingZoomFollowStyle, setTypingZoomMergeGap,
  } = useEditorStore.getState()
  const zoomRegions = useEditorStore((state) => state.zoomRegions)
  const typingZoomEnabled = useEditorStore((state) => state.typingZoomEnabled)
  const typingZoomFollowStyle = useEditorStore((state) => state.typingZoomFollowStyle)
  const typingZoomMergeGap = useEditorStore((state) => state.typingZoomMergeGapSeconds)
  const showTypingZoom = useEditorStore((state) =>
    !state.assetTimelineEditing && state.textCaretEvents.some((event) => 'activity' in event && event.activity),
  )
  const [origin, setOrigin] = useState<ZoomOrigin | 'all'>('all')
  const [draft, setDraft] = useState<Partial<ZoomAnimationSettings>>({})
  const [applyStatus, setApplyStatus] = useState<'idle' | 'applied'>('idle')

  const isSelection = selectedZoomIds !== undefined
  const selectedRegions = selectedZoomIds?.flatMap((id) => zoomRegions[id] ? [zoomRegions[id]] : []) ?? []
  const availableOrigins = new Set(selectedRegions.map(getZoomOrigin))
  const scope = origin === 'all' || !availableOrigins.has(origin) ? 'all' : origin
  const targets = scope === 'all' ? selectedRegions : selectedRegions.filter((region) => getZoomOrigin(region) === scope)
  const globallySavedLevel = isSelection ? undefined : commonSetting(Object.values(zoomRegions), 'zoomLevel')

  useEffect(() => {
    if (isSelection) return
    setDraft((previous) => ({ ...previous, zoomLevel: undefined }))
  }, [globallySavedLevel, isSelection])

  useEffect(() => {
    if (applyStatus !== 'applied') return
    const timeout = window.setTimeout(() => setApplyStatus('idle'), 2000)
    return () => window.clearTimeout(timeout)
  }, [applyStatus])

  const initialSettings = isSelection
    ? {
        transitionDuration: commonSetting(targets, 'transitionDuration'),
        easing: commonSetting(targets, 'easing'),
        zoomLevel: commonSetting(targets, 'zoomLevel'),
      }
    : { ...defaultAnimation, zoomLevel: globallySavedLevel ?? defaultAnimation.zoomLevel }
  const duration = draft.transitionDuration ?? initialSettings.transitionDuration
  const easing = draft.easing ?? initialSettings.easing
  const zoomLevel = draft.zoomLevel ?? initialSettings.zoomLevel
  const speed = speedOptions.find((option) => ZOOM.SPEED_OPTIONS[option] === duration)

  const changeDraft = (settings: Partial<ZoomAnimationSettings>) => {
    setDraft((previous) => ({ ...previous, ...settings }))
    setApplyStatus('idle')
  }

  const handleApply = () => {
    if (applyStatus !== 'idle') return

    if (isSelection) {
      beginEditorHistoryBatch()
      try {
        applyAnimationSettingsToSelection(targets.map(({ id }) => id), draft)
      } finally {
        finishEditorHistoryBatch()
      }
      setDraft({})
    } else {
      applyAnimationSettingsToAll({
        transitionDuration: duration ?? defaultAnimation.transitionDuration,
        easing: easing ?? defaultAnimation.easing,
        zoomLevel: zoomLevel ?? defaultAnimation.zoomLevel,
      })
    }
    setApplyStatus('applied')
  }

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="p-6 border-b border-sidebar-border flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
            <Route className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-sidebar-foreground">
              {isSelection ? 'Selected Zoom Regions' : 'Global Animation'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isSelection ? `${selectedRegions.length} selected` : 'Set default animation for all zoom regions'}
            </p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto stable-scrollbar p-6 space-y-6">
        {isSelection && (
          <div className="space-y-2">
            <label htmlFor="selected-zoom-origin" className="text-sm font-medium text-sidebar-foreground">Apply to origin</label>
            <Select value={scope} onValueChange={(value) => {
              setOrigin(value as ZoomOrigin | 'all')
              setApplyStatus('idle')
            }}>
              <SelectTrigger id="selected-zoom-origin" className="h-10 bg-background/50">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Selected</SelectItem>
                {(Object.keys(zoomOriginLabels) as ZoomOrigin[]).filter((type) => availableOrigins.has(type)).map((type) => (
                  <SelectItem key={type} value={type}>{zoomOriginLabels[type]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {!isSelection && showTypingZoom && (
          <div className="space-y-3 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-sidebar-foreground">Zoom while typing</p>
                <p className="text-xs text-muted-foreground">Follow the text caret during recorded typing.</p>
              </div>
              <Switch aria-label="Zoom while typing" checked={typingZoomEnabled} onCheckedChange={setTypingZoomEnabled} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="typing-zoom-follow-style" className="text-sm text-sidebar-foreground">Follow style</label>
              <Select
                value={typingZoomFollowStyle}
                onValueChange={(value) => setTypingZoomFollowStyle(parseTypingZoomFollowStyle(value))}
              >
                <SelectTrigger id="typing-zoom-follow-style" className="h-8 w-32 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(TYPING_ZOOM_FOLLOW_STYLES).map(([style, { label }]) => (
                    <SelectItem key={style} value={style}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="typing-zoom-merge-gap" className="text-sm text-sidebar-foreground">Merge typing pauses up to</label>
              <Select
                value={String(typingZoomMergeGap)}
                onValueChange={(value) => setTypingZoomMergeGap(parseTypingZoomMergeGap(Number(value)))}
              >
                <SelectTrigger id="typing-zoom-merge-gap" className="h-8 w-20 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPING_ZOOM_MERGE_GAPS.map((seconds) => (
                    <SelectItem key={seconds} value={String(seconds)}>{seconds} s</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
        {/* Animation Settings Collapse */}
        <Collapse
          title="Animation Settings"
          description={isSelection ? 'Speed, easing, and zoom level' : 'These settings will be applied to all zoom regions.'}
          icon={<Route />}
          defaultOpen={true}
          onReset={() => changeDraft(defaultAnimation)}
        >
          <div className="space-y-6 pt-2">
            {/* Speed Selector */}
            <div className="space-y-3">
              <label className="text-sm font-medium text-sidebar-foreground">Speed</label>
              <div className="grid grid-cols-4 gap-1 p-1 bg-muted/10 border border-border rounded-lg">
                {speedOptions.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={speed === option}
                    onClick={() => changeDraft({ transitionDuration: ZOOM.SPEED_OPTIONS[option] })}
                    className={cn(
                      'py-2 text-sm font-medium rounded-md transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      speed === option
                        ? 'bg-primary shadow-sm text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
                    )}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>

            {/* Easing Selector */}
            <div className="space-y-3">
              <label className="text-sm font-medium text-sidebar-foreground">Style (Easing)</label>
              <Select value={easing ?? ''} onValueChange={(value) => changeDraft({ easing: value })}>
                <SelectTrigger aria-label="Style (Easing)" className="h-10 bg-background/50">
                  <SelectValue placeholder="Mixed" />
                </SelectTrigger>
                <SelectContent>
                  {easingOptions.map((e) => (
                    <SelectItem key={e} value={e}>
                      {e}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Zoom Level */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium text-sidebar-foreground">Zoom Level</label>
                <span className="text-xs font-semibold text-primary tabular-nums">
                  {zoomLevel === undefined ? 'Mixed' : `${zoomLevel.toFixed(1)}x`}
                </span>
              </div>
              <Slider
                min={DEFAULTS.ANIMATION.ZOOM_LEVEL.min}
                max={DEFAULTS.ANIMATION.ZOOM_LEVEL.max}
                step={DEFAULTS.ANIMATION.ZOOM_LEVEL.step}
                value={zoomLevel ?? targets[0]?.zoomLevel ?? defaultAnimation.zoomLevel}
                onChange={(value) => changeDraft({ zoomLevel: value })}
              />
            </div>

            {/* Apply Collapse */}
            <div className="space-y-3">
              <Button
                onClick={handleApply}
                disabled={applyStatus !== 'idle' || (isSelection && (!targets.length || !Object.keys(draft).length))}
                className={cn(
                  'w-full h-11 font-semibold transition-all duration-300',
                  applyStatus === 'applied' && 'bg-green-500 hover:bg-green-500/90',
                )}
              >
                {applyStatus === 'idle' ? (
                  <>
                    <Wand className="w-4 h-4 mr-2" />
                    {isSelection ? `Apply to ${targets.length} Selected` : 'Apply to All Zoom Regions'}
                  </>
                ) : (
                  <>
                    <Check className="w-5 h-5 mr-2" />
                    Applied!
                  </>
                )}
              </Button>
            </div>
          </div>
        </Collapse>
      </div>
    </div>
  )
}
