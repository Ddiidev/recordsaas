import { useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { TextRegion } from '../../../types'
import { beginEditorHistoryBatch, finishEditorHistoryBatch, useEditorStore } from '../../../store/editorStore'
import { getTimelineTextLayout } from '../../../lib/timeline-text'

function keepInFrame(value: number) {
  return Math.max(0, Math.min(1, value))
}

export function TextOverlayEditor({
  region,
  canvasRef,
}: {
  region: TextRegion
  canvasRef: RefObject<HTMLCanvasElement>
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointer: number; offsetX: number; offsetY: number } | null>(null)
  const [bounds, setBounds] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const updateRegion = useEditorStore((state) => state.updateRegion)

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !container || !context) return
    const position = () => {
      const view = canvas.getBoundingClientRect()
      const origin = container.getBoundingClientRect()
      const box = getTimelineTextLayout(context, region, canvas.width, canvas.height)
      const rasterScaleX = view.width / canvas.width
      const rasterScaleY = view.height / canvas.height
      setBounds({
        left: view.left - origin.left + box.centerX * rasterScaleX,
        top: view.top - origin.top + box.centerY * rasterScaleY,
        width: Math.max(24, box.boxWidth * rasterScaleX),
        height: Math.max(24, box.boxHeight * rasterScaleY),
      })
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(canvas)
    observer.observe(container)
    return () => observer.disconnect()
  }, [canvasRef, region])

  useLayoutEffect(() => () => {
    if (drag.current) finishEditorHistoryBatch()
  }, [])

  return (
    <div ref={containerRef} className="pointer-events-none absolute inset-0 z-10">
      {bounds && (
        <button
          type="button"
          aria-label="Move text overlay"
          className="pointer-events-auto absolute touch-none -translate-x-1/2 -translate-y-1/2 cursor-move rounded-md border border-primary bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={bounds}
          onPointerDown={(event) => {
            const rect = canvasRef.current?.getBoundingClientRect()
            if (!rect || event.button !== 0 || drag.current) return
            drag.current = {
              pointer: event.pointerId,
              offsetX: (event.clientX - rect.left) / rect.width - region.x,
              offsetY: (event.clientY - rect.top) / rect.height - region.y,
            }
            beginEditorHistoryBatch()
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            const rect = canvasRef.current?.getBoundingClientRect()
            if (!rect || drag.current?.pointer !== event.pointerId) return
            updateRegion(region.id, {
              x: keepInFrame((event.clientX - rect.left) / rect.width - drag.current.offsetX),
              y: keepInFrame((event.clientY - rect.top) / rect.height - drag.current.offsetY),
            })
          }}
          onLostPointerCapture={() => {
            if (!drag.current) return
            drag.current = null
            finishEditorHistoryBatch()
          }}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 0.05 : 0.01
            const [dx, dy] = ({
              ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
            } as Record<string, [number, number]>)[event.key] ?? [0, 0]
            if (!dx && !dy) return
            event.preventDefault()
            event.stopPropagation()
            updateRegion(region.id, { x: keepInFrame(region.x + dx), y: keepInFrame(region.y + dy) })
          }}
        />
      )}
    </div>
  )
}
