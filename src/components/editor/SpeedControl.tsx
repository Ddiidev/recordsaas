import { useEffect, useState } from 'react'
import { Slider } from '../ui/slider'

const MIN_SPEED = 0
const MAX_SPEED = 32
const SPEED_STEP = 0.1
const INTEGER_SPEEDS = Array.from({ length: MAX_SPEED - MIN_SPEED + 1 }, (_, index) => MIN_SPEED + index)

interface SpeedControlProps {
  speed: number
  onChange: (speed: number) => void
  compact?: boolean
}

function normalizeSpeed(value: number) {
  return Number(Math.min(Math.max(value, MIN_SPEED), MAX_SPEED).toFixed(1))
}

export function SpeedControl({ speed, onChange, compact = false }: SpeedControlProps) {
  const [speedText, setSpeedText] = useState(String(speed))
  const normalizedSpeed = normalizeSpeed(speed)

  useEffect(() => {
    setSpeedText(String(normalizedSpeed))
  }, [normalizedSpeed])

  const commitSpeedText = () => {
    if (!speedText.trim()) {
      setSpeedText(String(normalizedSpeed))
      return
    }

    const parsedSpeed = Number(speedText.replace(',', '.'))

    if (Number.isNaN(parsedSpeed)) {
      setSpeedText(String(normalizedSpeed))
      return
    }

    const nextSpeed = normalizeSpeed(parsedSpeed)
    setSpeedText(String(nextSpeed))
    onChange(nextSpeed)
  }

  const adjustSpeed = (step: number, deltaY: number) => {
    onChange(normalizeSpeed(speed + (deltaY < 0 ? step : -step)))
  }

  return (
    <div className={compact ? 'px-3 py-2 space-y-2' : 'flex items-center gap-3'}>
      <div
        className="flex-1"
        onWheel={(event) => {
          event.preventDefault()
          adjustSpeed(1, event.deltaY)
        }}
      >
        <Slider
          min={MIN_SPEED}
          max={MAX_SPEED}
          step={SPEED_STEP}
          value={normalizedSpeed}
          onChange={(value) => onChange(normalizeSpeed(value))}
          snapPoints={INTEGER_SPEEDS}
          snapThreshold={0.15}
        />
      </div>
      <div className="flex h-9 w-24 items-center rounded-md border border-border bg-background/50 px-2 transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/50">
        <input
          aria-label="Playback speed"
          type="number"
          lang="pt-BR"
          inputMode="decimal"
          min={MIN_SPEED}
          max={MAX_SPEED}
          step={SPEED_STEP}
          value={speedText}
          onChange={(event) => setSpeedText(event.target.value)}
          onBlur={commitSpeedText}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
          onWheel={(event) => {
            event.preventDefault()
            adjustSpeed(SPEED_STEP, event.deltaY)
          }}
          className="min-w-0 flex-1 bg-transparent text-right text-sm font-medium tabular-nums text-foreground outline-none"
        />
        <span className="ml-2 text-sm text-muted-foreground">x</span>
      </div>
    </div>
  )
}
