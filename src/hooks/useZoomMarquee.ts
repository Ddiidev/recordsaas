import { useRef, type PointerEvent } from 'react'

type Point = { x: number; y: number }
type Bounds = { left: number; top: number; width: number; height: number }

function pointInLanes(event: PointerEvent<HTMLDivElement>): Point {
  const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
  return {
    x: Math.max(0, Math.min(event.clientX - left, width)),
    y: Math.max(0, Math.min(event.clientY - top, height)),
  }
}

function selectionBounds(start: Point, end: Point): Bounds {
  return {
    left: Math.min(start.x, end.x),
    top: Math.min(start.y, end.y),
    width: Math.max(1, Math.abs(start.x - end.x)),
    height: Math.max(1, Math.abs(start.y - end.y)),
  }
}

export function useZoomMarquee(onSelectionChange: (ids: string[]) => void, clearActiveRegion: () => void) {
  const start = useRef<{ point: Point; pointerId: number } | null>(null)
  const marqueeRef = useRef<HTMLDivElement>(null)

  function setMarquee(bounds: Bounds | null) {
    const element = marqueeRef.current
    if (!element) return
    if (!bounds) {
      element.hidden = true
      return
    }
    element.hidden = false
    element.style.left = `${bounds.left}px`
    element.style.top = `${bounds.top}px`
    element.style.width = `${bounds.width}px`
    element.style.height = `${bounds.height}px`
  }

  function clearDrag() {
    start.current = null
    setMarquee(null)
  }

  return {
    marqueeRef,
    handlers: {
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        const target = event.target as Element
        if (!event.isPrimary || event.button !== 0 || target.closest('button, [data-playhead]')) return
        if (!event.shiftKey && target.closest('[data-region-id]')) return
        event.preventDefault()
        start.current = { point: pointInLanes(event), pointerId: event.pointerId }
        event.currentTarget.setPointerCapture(event.pointerId)
        clearActiveRegion()
      },
      onPointerMove(event: PointerEvent<HTMLDivElement>) {
        if (start.current?.pointerId !== event.pointerId) return
        setMarquee(selectionBounds(start.current.point, pointInLanes(event)))
      },
      onPointerUp(event: PointerEvent<HTMLDivElement>) {
        if (start.current?.pointerId !== event.pointerId) return
        const { point } = start.current
        const end = pointInLanes(event)
        clearDrag()
        if (Math.hypot(end.x - point.x, end.y - point.y) < 4) return

        const box = selectionBounds(point, end)
        const lanes = event.currentTarget.getBoundingClientRect()
        const blocks = event.currentTarget.querySelectorAll<HTMLElement>('[data-zoom-region]')
        const ids: string[] = []
        blocks.forEach((block) => {
          const rect = block.getBoundingClientRect()
          if (
            rect.right > lanes.left + box.left && rect.left < lanes.left + box.left + box.width &&
            rect.bottom > lanes.top + box.top && rect.top < lanes.top + box.top + box.height
          ) {
            ids.push(block.dataset.zoomRegion!)
          }
        })
        onSelectionChange(ids)
      },
      onLostPointerCapture: clearDrag,
    },
  }
}
