import { AdjustmentsHorizontal, IconShell } from '@icons'
import { useShallow } from 'zustand/react/shallow'
import { TAKE_TRANSITIONS, TAKE_TRANSITION_TYPES, TAKE_TRANSITION_CURVES } from '../../../lib/take-transitions'
import { TAKE_TRANSITION_DEFAULT_DURATION, getTransitionDuration, positionTakes } from '../../../lib/takes'
import { useEditorStore } from '../../../store/editorStore'
import type { TakeTransition, UIState } from '../../../types'
import { Button } from '../../ui/button'
import { ColorPicker } from '../../ui/color-picker'
import { Input } from '../../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { Slider } from '../../ui/slider'

function TransitionSelect<T extends string>({ label, value, choices, onChange }: {
  label: string
  value: T
  choices: readonly T[]
  onChange: (value: T) => void
}) {
  return (
    <label className="block space-y-2 text-sm font-medium">
      <span>{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-9" aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>
          {choices.map((choice) => (
            <SelectItem key={choice} value={choice}>
              {TAKE_TRANSITIONS[choice as keyof typeof TAKE_TRANSITIONS] ?? choice.replace(/-/g, ' ')}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  )
}

export function TakeTransitionSettings({ boundary }: { boundary: NonNullable<UIState['selectedTransition']> }) {
  const { takes, transitions, setTakeTransition, selectTransition } = useEditorStore(useShallow((state) => ({
    takes: state.takes, transitions: state.takeTransitions,
    setTakeTransition: state.setTakeTransition, selectTransition: state.selectTransition,
  })))
  const fromIndex = takes.findIndex((take) => take.id === boundary.fromTakeId)
  const from = takes[fromIndex]
  const to = takes[fromIndex + 1]
  if (!from || to?.id !== boundary.toTakeId) return null

  const transition = transitions.find((item) => item.fromTakeId === from.id && item.toTakeId === to.id)
  const update = (updates: Partial<TakeTransition>) => setTakeTransition({
    ...boundary,
    type: 'dissolve',
    duration: TAKE_TRANSITION_DEFAULT_DURATION,
    audioMode: from.audioMode === 'source' || to.audioMode === 'source' ? 'crossfade' : 'cut',
    ...transition,
    ...updates,
  })
  const durationLimit = transition ? getTransitionDuration({ ...transition, duration: Number.MAX_VALUE }, from, to) : 2
  const effect = transition?.type
  const previewMidpoint = () => {
    const state = useEditorStore.getState()
    const incoming = positionTakes(state.takes, state.takeTransitions).find(({ take }) => take.id === to.id)
    if (!incoming?.transitionIn) return
    state.setPlaying(false)
    state.setCurrentTime(incoming.start + incoming.transitionInDuration / 2)
  }

  return (
    <section className="flex h-full flex-col" aria-label="Transition properties">
      <div className="flex items-center gap-3 border-b border-sidebar-border p-6">
        <IconShell className="h-10 w-10"><AdjustmentsHorizontal className="h-5 w-5" /></IconShell>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Take transition</h2>
          <p className="truncate text-sm text-muted-foreground">{from.name} → {to.name}</p>
        </div>
        <Button className="ml-auto" size="sm" variant="ghost" onClick={() => selectTransition(null)}>Done</Button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-6">
        <TransitionSelect label="Transition" value={effect ?? 'none'} choices={['none', ...TAKE_TRANSITION_TYPES]}
          onChange={(type) => {
            if (type === 'none') setTakeTransition(null, boundary)
            else {
              update({ type })
              previewMidpoint()
            }
          }} />
        {transition && (
          <>
            <Input key={transition.duration} label="Duration" type="number" className="h-9" suffix="s"
              min={Math.min(0.1, durationLimit)} max={durationLimit} step="0.01" defaultValue={transition.duration}
              onBlur={(event) => {
                const input = event.currentTarget
                const duration = Number.isFinite(input.valueAsNumber)
                  ? Math.min(durationLimit, Math.max(Math.min(0.1, durationLimit), input.valueAsNumber))
                  : transition.duration
                input.value = String(duration)
                if (duration !== transition.duration) update({ duration })
              }}
              onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
            <TransitionSelect label="Audio" value={transition.audioMode} choices={['cut', 'crossfade']}
              onChange={(audioMode) => update({ audioMode })} />
            <TransitionSelect label={effect === 'dissolve' ? 'Blend curve' : 'Motion curve'}
              value={transition.curve ?? 'linear'} choices={TAKE_TRANSITION_CURVES} onChange={(curve) => update({ curve })} />
            {effect === 'zoom' && (
              <Slider label={`Starting scale · ${Math.round((transition.zoomStart ?? 0.85) * 100)}%`}
                min={25} max={200} value={(transition.zoomStart ?? 0.85) * 100}
                onChange={(value) => update({ zoomStart: value / 100 })} />
            )}
            {effect?.startsWith('slide-') && (
              <TransitionSelect label="Slide motion" value={transition.slideMode ?? 'push'} choices={['push', 'cover']}
                onChange={(slideMode) => update({ slideMode })} />
            )}
            {effect?.startsWith('wipe-') && (
              <Slider label={`Edge softness · ${Math.round((transition.wipeSoftness ?? 0) * 100)}%`}
                min={0} max={35} value={(transition.wipeSoftness ?? 0) * 100}
                onChange={(value) => update({ wipeSoftness: value / 100 })} />
            )}
            {effect === 'iris' && (
              <>
                <Slider label={`Horizontal center · ${Math.round((transition.irisX ?? 0.5) * 100)}%`}
                  value={(transition.irisX ?? 0.5) * 100} onChange={(value) => update({ irisX: value / 100 })} />
                <Slider label={`Vertical center · ${Math.round((transition.irisY ?? 0.5) * 100)}%`}
                  value={(transition.irisY ?? 0.5) * 100} onChange={(value) => update({ irisY: value / 100 })} />
              </>
            )}
            {(effect === 'dip-black' || effect === 'dip-white') && (
              <ColorPicker label="Fade color" value={transition.dipColor ?? (effect === 'dip-black' ? '#000000' : '#ffffff')}
                onChange={(dipColor) => update({ dipColor })} />
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="sm" onClick={previewMidpoint}>Preview midpoint</Button>
              <Button variant="outline" size="sm" onClick={() => setTakeTransition(null, boundary)}>Remove transition</Button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
