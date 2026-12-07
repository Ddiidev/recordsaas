import React, { useState, useRef, useCallback } from 'react'

export interface SliderProps {
  min?: number
  max?: number
  step?: number
  value?: number
  defaultValue?: number
  onChange?: (value: number) => void
  disabled?: boolean
  label?: string
  'aria-label'?: string
  className?: string
  fillClassName?: string
  handleClassName?: string
  snapPoints?: number[]
  snapThreshold?: number
}

export const Slider: React.FC<SliderProps> = ({
  min = 0,
  max = 100,
  step = 1,
  value,
  defaultValue = 50,
  onChange,
  disabled = false,
  label,
  'aria-label': ariaLabel,
  className = '',
  fillClassName = 'bg-primary',
  handleClassName = '',
  snapPoints = [],
  snapThreshold = 0,
}) => {
  const [internalValue, setInternalValue] = useState(value ?? defaultValue)
  const [isDragging, setIsDragging] = useState(false)
  const sliderRef = useRef<HTMLDivElement>(null)

  const currentValue = value ?? internalValue
  const percentage = max > min ? ((currentValue - min) / (max - min)) * 100 : 0

  const handleChange = useCallback(
    (newValue: number) => {
      const clampedValue = Math.min(Math.max(newValue, min), max)
      const steppedValue = Math.round(clampedValue / step) * step
      const snappedValue = snapPoints.find((point) => Math.abs(point - steppedValue) <= snapThreshold) ?? steppedValue

      setInternalValue(snappedValue)
      onChange?.(snappedValue)
    },
    [min, max, step, onChange, snapPoints, snapThreshold],
  )

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (disabled) return
      setIsDragging(true)

      const updateValue = (clientX: number) => {
        if (!sliderRef.current) return

        const rect = sliderRef.current.getBoundingClientRect()
        const percentage = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1)
        const newValue = min + percentage * (max - min)
        handleChange(newValue)
      }

      updateValue(e.clientX)

      const handleMouseMove = (e: MouseEvent) => updateValue(e.clientX)
      const handleMouseUp = () => {
        setIsDragging(false)
        document.removeEventListener('mousemove', handleMouseMove)
        document.removeEventListener('mouseup', handleMouseUp)
      }

      document.addEventListener('mousemove', handleMouseMove)
      document.addEventListener('mouseup', handleMouseUp)
    },
    [disabled, min, max, handleChange],
  )

  return (
    <div className={`space-y-2 ${className}`}>
      {label && <label className="text-sm font-medium text-foreground">{label}</label>}
      <div className="relative flex items-center h-5">
        <div
          ref={sliderRef}
          role={label || ariaLabel ? 'slider' : undefined}
          tabIndex={label || ariaLabel ? (disabled ? -1 : 0) : undefined}
          aria-label={ariaLabel || label}
          aria-valuemin={label || ariaLabel ? min : undefined}
          aria-valuemax={label || ariaLabel ? max : undefined}
          aria-valuenow={label || ariaLabel ? currentValue : undefined}
          aria-disabled={label || ariaLabel ? disabled : undefined}
          className={`relative w-full h-2 bg-muted rounded-full cursor-pointer border border-border/50 dark:border-border group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            disabled ? 'opacity-50 cursor-not-allowed' : ''
          }`}
          onMouseDown={handleMouseDown}
          onKeyDown={(event) => {
            if (disabled) return
            const targets: Record<string, number> = {
              ArrowLeft: currentValue - step,
              ArrowDown: currentValue - step,
              ArrowRight: currentValue + step,
              ArrowUp: currentValue + step,
              Home: min,
              End: max,
            }
            if (!(event.key in targets)) return
            event.preventDefault()
            handleChange(targets[event.key])
          }}
        >
          {/* Track Fill */}
          <div
            className={`absolute top-0 left-0 h-full rounded-full ${fillClassName}`}
            style={{ width: `${percentage}%` }}
          />
          {/* Handle */}
          <div
            className={`absolute top-1/2 w-[18px] h-[18px] bg-card rounded-sm border border-primary/40 transform -translate-y-1/2 -translate-x-1/2 transition-transform duration-100 ease-out shadow-md flex items-center justify-center ${handleClassName}
              ${isDragging ? 'scale-110 ring-4 ring-primary/20' : 'group-hover:ring-4 group-hover:ring-primary/20'}
              ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}
            `}
            style={{ left: `${percentage}%` }}
          >
            <div className={`w-1.5 h-1.5 rounded-sm pointer-events-none ${fillClassName}`} />
          </div>
        </div>
      </div>
    </div>
  )
}
