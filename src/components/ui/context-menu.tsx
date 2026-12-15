import * as React from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/utils'

interface ContextMenuProps {
  isOpen: boolean
  onClose: () => void
  position: { x: number; y: number; anchorX?: number }
  alignAbove?: boolean
  children: React.ReactNode
  className?: string
}

export function ContextMenu({ isOpen, onClose, position, alignAbove = false, children, className }: ContextMenuProps) {
  const menuRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (!isOpen) return

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }

    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose()
      }
    }

    window.addEventListener('keydown', handleEscape)
    window.addEventListener('mousedown', handleClickOutside)

    return () => {
      window.removeEventListener('keydown', handleEscape)
      window.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen, onClose])

  // Place the menu before its entrance animation can paint.
  React.useLayoutEffect(() => {
    if (!isOpen || !menuRef.current) return

    const menu = menuRef.current
    const { offsetWidth: width, offsetHeight: height } = menu
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight

    let adjustedX = position.x
    let adjustedY = alignAbove ? position.y - height : position.y

    // Adjust horizontal position
    if (position.x + width > viewportWidth) {
      adjustedX = viewportWidth - width - 8
    }

    // Adjust vertical position
    if (adjustedY + height > viewportHeight) {
      adjustedY = viewportHeight - height - 8
    }

    if (adjustedX < 8) adjustedX = 8
    if (adjustedY < 8) adjustedY = 8

    menu.style.left = `${adjustedX}px`
    menu.style.top = `${adjustedY}px`
    if (alignAbove) {
      menu.style.transformOrigin = `${(position.anchorX ?? position.x) - adjustedX}px ${position.y - adjustedY}px`
    }
  }, [alignAbove, isOpen, position])

  if (!isOpen) return null

  return createPortal(
    <div
      className="fixed inset-0 z-[9999]"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div
        ref={menuRef}
        className={cn(
          'fixed min-w-[200px] rounded-lg overflow-hidden',
          'bg-popover/95 text-popover-foreground backdrop-blur-3xl backdrop-saturate-200',
          'border border-border shadow-2xl shadow-black/20 dark:shadow-black/40',
          alignAbove
            ? 'motion-safe:animate-[scaleIn_150ms_ease-out]'
            : 'animate-in fade-in-0 zoom-in-95 duration-100',
          'ring-1 ring-border/40 ring-inset',
          className,
        )}
        style={{
          left: position.x,
          top: position.y,
          willChange: 'transform, opacity',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="py-1">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

interface ContextMenuItemProps {
  inset?: boolean
}

export const ContextMenuItem = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & ContextMenuItemProps
>(({ className, inset, children, ...props }, ref) => (
  <button
    ref={ref}
    className={cn(
      'w-full px-3 py-1.5 text-left text-sm font-medium',
      'text-popover-foreground hover:text-popover-foreground',
      'hover:bg-accent active:bg-accent/80',
      'transition-colors duration-75',
      'flex items-center gap-2',
      'disabled:opacity-50 disabled:cursor-not-allowed',
      inset && 'pl-8',
      className,
    )}
    {...props}
  >
    {children}
  </button>
))
ContextMenuItem.displayName = 'ContextMenuItem'

export const ContextMenuDivider = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => <div ref={ref} className={cn('context-menu-divider', className)} {...props} />,
)
ContextMenuDivider.displayName = 'ContextMenuDivider'

export const ContextMenuLabel = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('px-3 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider', className)}
      {...props}
    />
  ),
)
ContextMenuLabel.displayName = 'ContextMenuLabel'
