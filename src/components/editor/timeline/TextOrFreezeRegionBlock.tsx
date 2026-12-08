import type { MouseEvent } from 'react'
import { PlayerPause, TextIcon } from '@icons'
import type { FreezeFrameRegion, TextRegion } from '../../../types'
import { cn } from '../../../lib/utils'
import { RegionResizeHandles } from './RegionResizeHandles'

type Region = TextRegion | FreezeFrameRegion

export function TextOrFreezeRegionBlock({
  region,
  isSelected,
  onMouseDown,
  setRef,
}: {
  region: Region
  isSelected: boolean
  onMouseDown: (event: MouseEvent<HTMLDivElement>, region: Region, type: 'move' | 'resize-left' | 'resize-right') => void
  setRef?: (element: HTMLDivElement | null) => void
}) {
  const Icon = region.type === 'text' ? TextIcon : PlayerPause
  const label = region.type === 'text' ? region.text || 'Text' : 'Freeze frame'
  return (
    <div
      ref={setRef}
      data-region-id={region.id}
      title={label}
      className={cn(
        'group/region absolute inset-0 flex cursor-grab items-center justify-center gap-2 rounded-xl border-2 bg-card/85 px-2 text-xs font-semibold',
        isSelected ? 'border-primary text-primary shadow-sm' : 'border-border/60 text-muted-foreground hover:border-primary',
      )}
      onMouseDown={(event) => onMouseDown(event, region, 'move')}
    >
      <RegionResizeHandles
        isSelected={isSelected}
        indicatorClassName="bg-primary/60 group-hover/resize-handle:bg-primary"
        onMouseDown={(event, side) => {
          event.stopPropagation()
          onMouseDown(event, region, side)
        }}
      />
      <Icon className="h-4 w-4 shrink-0" />
      <span className="truncate">{label}</span>
    </div>
  )
}
