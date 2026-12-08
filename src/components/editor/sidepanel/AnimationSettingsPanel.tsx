import { useEffect, useState } from 'react'
import { useEditorStore } from '../../../store/editorStore'
import { Route, Wand, Check } from '@icons'
import { ZOOM, DEFAULTS } from '../../../lib/constants'
import { EASING_MAP } from '../../../lib/easing'
import {
  parseTypingZoomFollowStyle,
  parseTypingZoomMergeGap,
  TYPING_ZOOM_FOLLOW_STYLES,
  TYPING_ZOOM_MERGE_GAPS,
} from '../../../lib/typing-zoom'
import { cn } from '../../../lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { Slider } from '../../ui/slider'
import { Button } from '../../ui/button'
import { Collapse } from '../../ui/collapse'
import { Switch } from '../../ui/switch'

const speedOptions = Object.keys(ZOOM.SPEED_OPTIONS)
const easingOptions = Object.keys(EASING_MAP)

export function AnimationSettingsPanel() {
  const { applyAnimationSettingsToAll, setTypingZoomEnabled, setTypingZoomFollowStyle, setTypingZoomMergeGap } =
    useEditorStore.getState()
  const typingZoomEnabled = useEditorStore((state) => state.typingZoomEnabled)
  const typingZoomFollowStyle = useEditorStore((state) => state.typingZoomFollowStyle)
  const typingZoomMergeGap = useEditorStore((state) => state.typingZoomMergeGapSeconds)
  const showTypingZoom = useEditorStore((state) =>
    !state.assetTimelineEditing && state.textCaretEvents.some((event) => 'activity' in event && event.activity),
  )
  const savedZoomLevel = useEditorStore((state) => {
    const zoomLevels = Object.values(state.zoomRegions).map((region) => region.zoomLevel)
    if (zoomLevels.length === 0 || zoomLevels.some((zoomLevel) => zoomLevel !== zoomLevels[0])) {
      return DEFAULTS.ANIMATION.ZOOM_LEVEL.defaultValue
    }
    return zoomLevels[0]
  })

  // Local state
  const [speed, setSpeed] = useState(DEFAULTS.ANIMATION.SPEED.defaultValue)
  const [easing, setEasing] = useState(DEFAULTS.ANIMATION.EASING.defaultValue)
  const [zoomLevel, setZoomLevel] = useState(savedZoomLevel)
  const [applyStatus, setApplyStatus] = useState<'idle' | 'applied'>('idle')

  useEffect(() => {
    setZoomLevel(savedZoomLevel)
  }, [savedZoomLevel])

  const handleApplyToAll = () => {
    if (applyStatus !== 'idle') return

    const transitionDuration = ZOOM.SPEED_OPTIONS[speed as keyof typeof ZOOM.SPEED_OPTIONS]
    applyAnimationSettingsToAll({ transitionDuration, easing, zoomLevel })

    setApplyStatus('applied')
    setTimeout(() => setApplyStatus('idle'), 2000)
  }

  const handleResetAnimation = () => {
    setSpeed(DEFAULTS.ANIMATION.SPEED.defaultValue)
    setEasing(DEFAULTS.ANIMATION.EASING.defaultValue)
    setZoomLevel(DEFAULTS.ANIMATION.ZOOM_LEVEL.defaultValue)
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
            <h2 className="text-lg font-semibold text-sidebar-foreground">Global Animation</h2>
            <p className="text-sm text-muted-foreground">Set default animation for all zoom regions</p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto stable-scrollbar p-6 space-y-6">
        {showTypingZoom && (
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
          description="These settings will be applied to all zoom regions."
          icon={<Route />}
          defaultOpen={true}
          onReset={handleResetAnimation}
        >
          <div className="space-y-6 pt-2">
            {/* Speed Selector */}
            <div className="space-y-3">
              <label className="text-sm font-medium text-sidebar-foreground">Speed</label>
              <div className="grid grid-cols-4 gap-1 p-1 bg-muted/10 border border-border rounded-lg">
                {speedOptions.map((s) => (
                  <button
                    key={s}
                    onClick={() => setSpeed(s)}
                    className={cn(
                      'py-2 text-sm font-medium rounded-md transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      speed === s
                        ? 'bg-primary shadow-sm text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            {/* Easing Selector */}
            <div className="space-y-3">
              <label className="text-sm font-medium text-sidebar-foreground">Style (Easing)</label>
              <Select value={easing} onValueChange={setEasing}>
                <SelectTrigger className="h-10 bg-background/50">
                  <SelectValue />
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
                <span className="text-xs font-semibold text-primary tabular-nums">{zoomLevel.toFixed(1)}x</span>
              </div>
              <Slider
                min={DEFAULTS.ANIMATION.ZOOM_LEVEL.min}
                max={DEFAULTS.ANIMATION.ZOOM_LEVEL.max}
                step={DEFAULTS.ANIMATION.ZOOM_LEVEL.step}
                value={zoomLevel}
                onChange={setZoomLevel}
              />
            </div>

            {/* Apply Collapse */}
            <div className="space-y-3">
              <Button
                onClick={handleApplyToAll}
                disabled={applyStatus !== 'idle'}
                className={cn(
                  'w-full h-11 font-semibold transition-all duration-300',
                  applyStatus === 'applied' && 'bg-green-500 hover:bg-green-500/90',
                )}
              >
                {applyStatus === 'idle' ? (
                  <>
                    <Wand className="w-4 h-4 mr-2" />
                    Apply to All Zoom Regions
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
