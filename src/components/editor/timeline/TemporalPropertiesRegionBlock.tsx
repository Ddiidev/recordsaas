import React from 'react'
import type { TemporalPropertiesRegion } from '../../../types'
import { cn } from '../../../lib/utils'
import { Clock } from '@icons'
import { RegionResizeHandles } from './RegionResizeHandles'

interface TemporalPropertiesRegionBlockProps {
  region: TemporalPropertiesRegion
  isSelected: boolean
  isBeingDragged?: boolean
  onMouseDown: (
    event: React.MouseEvent<HTMLDivElement>,
    region: TemporalPropertiesRegion,
    type: 'move' | 'resize-left' | 'resize-right',
  ) => void
  setRef?: (element: HTMLDivElement | null) => void
}

export const TemporalPropertiesRegionBlock = React.memo(function TemporalPropertiesRegionBlock({
  region,
  isSelected,
  isBeingDragged,
  onMouseDown,
  setRef,
}: TemporalPropertiesRegionBlockProps) {
  const targetLabel = region.target === 'webcam' ? 'Webcam' : 'Screen'

  return (
    <div
      ref={setRef}
      data-region-id={region.id}
      className={cn(
        'group/region absolute top-0 h-12 w-full cursor-grab rounded-xl border-2 backdrop-blur-sm',
        !isBeingDragged && 'transition-all duration-200 ease-out',
        isSelected
          ? 'border-cyan-500 bg-card/90 -translate-y-[2px] shadow-sm shadow-cyan-500/20'
          : 'border-cyan-500/60 bg-card/70 hover:border-cyan-500 hover:bg-card/80 hover:shadow-md hover:shadow-cyan-500/10',
      )}
      style={{ willChange: 'transform, width' }}
      onMouseDown={(event) => onMouseDown(event, region, 'move')}
    >
      <RegionResizeHandles
        isSelected={isSelected}
        indicatorClassName="bg-cyan-500/60 group-hover/resize-handle:bg-cyan-500"
        onMouseDown={(event, side) => {
          event.stopPropagation()
          onMouseDown(event, region, side)
        }}
      />
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-3">
        <div className="flex items-center gap-2 overflow-hidden text-cyan-500">
          <Clock className={cn('h-4 w-4 shrink-0', !isSelected && 'opacity-70')} />
          <span
            className={cn('select-none whitespace-nowrap text-sm font-bold tracking-wide', !isSelected && 'opacity-70')}
          >
            TEMPORAL ({targetLabel})
          </span>
        </div>
      </div>
    </div>
  )
})
