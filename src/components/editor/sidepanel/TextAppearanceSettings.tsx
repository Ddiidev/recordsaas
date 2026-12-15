import { useId } from 'react'
import type { TextRegion, TextRegionAppearance } from '../../../types'
import { useEditorStore } from '../../../store/editorStore'
import {
  getTextAppearance, TEXT_EFFECT_MAX, TEXT_EFFECT_MIN, TEXT_ENTRANCES, TEXT_EXITS, TEXT_LOOPS,
  TEXT_OUTLINE_MAX, TEXT_RADIUS_MAX, TEXT_SIZE_MAX, TEXT_SIZE_MIN,
} from '../../../lib/timeline-text-style'
import { Collapse } from '../../ui/collapse'
import { ColorPicker } from '../../ui/color-picker'
import { Input } from '../../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { Slider } from '../../ui/slider'
import { Switch } from '../../ui/switch'
import { TextFontPicker } from './TextFontPicker'

function TextOption<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: readonly T[]
  onChange: (value: T) => void
}) {
  const id = useId()
  return (
    <div className="min-w-0 space-y-2">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">{label}</label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} aria-label={label} className="h-9"><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {option[0].toUpperCase() + option.slice(1)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function TextNumber({ label, value, min, max, step, suffix, onChange }: {
  label: string
  value: number
  min: number
  max: number
  step: number
  suffix: string
  onChange: (value: number) => void
}) {
  return (
    <Input key={value} label={label} type="number" className="h-9" min={min} max={max} step={step}
      suffix={suffix} defaultValue={value}
      onBlur={(event) => {
        const input = event.currentTarget
        const number = input.valueAsNumber
        const next = Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : value
        input.value = String(next)
        if (next !== value) onChange(next)
      }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
    />
  )
}

function TextToggle({ label, checked, onChange }: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm font-medium">
      {label}
      <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
    </label>
  )
}

const ANIMATION_CONTROLS = [
  { label: 'Entrance', effect: 'enterAnimation', duration: 'enterDuration', options: TEXT_ENTRANCES },
  { label: 'Exit', effect: 'exitAnimation', duration: 'exitDuration', options: TEXT_EXITS },
  { label: 'Loop', effect: 'loopAnimation', duration: 'loopDuration', options: TEXT_LOOPS },
] as const

export function TextAppearanceSettings({ region }: { region: TextRegion }) {
  const updateRegion = useEditorStore((state) => state.updateRegion)
  const change = (properties: Partial<TextRegion>) => updateRegion(region.id, properties)
  const style = getTextAppearance(region)

  return (
    <>
      <Collapse title="Typography">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <TextFontPicker value={style.fontFamily} onChange={(fontFamily) => change({ fontFamily })} />
            <TextNumber label="Font size" value={style.fontSize} min={TEXT_SIZE_MIN} max={TEXT_SIZE_MAX} step={1}
              suffix="px" onChange={(fontSize) => change({ fontSize })} />
          </div>
          <Slider aria-label="Font size slider" min={TEXT_SIZE_MIN} max={TEXT_SIZE_MAX} value={style.fontSize}
            onChange={(fontSize) => change({ fontSize })} />
          <div className="grid grid-cols-2 gap-3">
            <TextOption label="Weight" value={style.fontWeight} options={['regular', 'semibold', 'bold']}
              onChange={(fontWeight) => change({ fontWeight })} />
            <TextOption label="Alignment" value={style.alignment} options={['left', 'center', 'right']}
              onChange={(alignment) => change({ alignment })} />
          </div>
          <TextToggle label="Italic" checked={style.italic} onChange={(italic) => change({ italic })} />
          <ColorPicker label="Text color" value={style.color} onChange={(color) => change({ color })} />
          <Slider label={`Overlay opacity · ${Math.round(style.opacity * 100)}%`} value={style.opacity * 100}
            onChange={(value) => change({ opacity: value / 100 })} />
          <Slider label={`Outline · ${style.outlineWidth} px`} min={0} max={TEXT_OUTLINE_MAX} value={style.outlineWidth}
            onChange={(outlineWidth) => change({ outlineWidth })} />
          {style.outlineWidth > 0 && (
            <>
              <ColorPicker label="Outline color" value={style.outlineColor} onChange={(outlineColor) => change({ outlineColor })} />
              <Slider label={`Outline opacity · ${Math.round(style.outlineOpacity * 100)}%`}
                aria-label="Outline opacity" value={style.outlineOpacity * 100}
                onChange={(value) => change({ outlineOpacity: value / 100 })} />
            </>
          )}
        </div>
      </Collapse>
      {region.style === 'callout' && (
        <Collapse title="Callout style" defaultOpen={false}>
          <div className="space-y-4">
            <ColorPicker label="Background color" value={style.backgroundColor}
              onChange={(backgroundColor) => change({ backgroundColor, backgroundOpacity: style.backgroundOpacity })} />
            <Slider label={`Background opacity · ${Math.round(style.backgroundOpacity * 100)}%`} value={style.backgroundOpacity * 100}
              onChange={(value) => change({ backgroundOpacity: value / 100 })} />
            <Slider label={`Corner rounding · ${style.cornerRadius}%`} min={0} max={TEXT_RADIUS_MAX} value={style.cornerRadius}
              onChange={(cornerRadius) => change({ cornerRadius })} />
            <TextToggle label="Leader line" checked={style.showLeader} onChange={(showLeader) => change({ showLeader })} />
          </div>
        </Collapse>
      )}
      <Collapse title="Animation" defaultOpen={false}>
        <div className="space-y-3">
          {ANIMATION_CONTROLS.map(({ label, effect, duration, options }) => (
            <div key={effect} className="grid grid-cols-2 gap-3">
              <TextOption label={label} value={style[effect]} options={options}
                onChange={(value) => change({ [effect]: value } as TextRegionAppearance)} />
              {style[effect] !== 'none' && (
                <TextNumber label={`${label} duration`} value={style[duration]} min={TEXT_EFFECT_MIN} max={TEXT_EFFECT_MAX}
                  step={0.1} suffix="s" onChange={(value) => change({ [duration]: value })} />
              )}
            </div>
          ))}
        </div>
      </Collapse>
    </>
  )
}
