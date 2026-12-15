import { Keyboard, Mouse, Search } from '@icons'
import type { ZoomOrigin } from '../../types'
import { zoomOriginLabels } from '../../lib/zoom-origin'

const originIcons = { manual: Search, mouse: Mouse, keyboard: Keyboard }

export function ZoomOriginBadge({ origin, compact = false }: { origin: ZoomOrigin; compact?: boolean }) {
  const Icon = originIcons[origin]
  const label = zoomOriginLabels[origin]
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary"
      title={compact ? label : undefined}
      aria-label={compact ? label : undefined}
      role={compact ? 'img' : undefined}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {!compact && label}
    </span>
  )
}
