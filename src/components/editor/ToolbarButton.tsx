import React from 'react'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { SimpleTooltip } from '../ui/tooltip'

interface ToolbarButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'icon'
  tooltip?: string
  children: React.ReactNode
}

export const ToolbarButton = React.forwardRef<HTMLButtonElement, ToolbarButtonProps>(
  ({ variant = 'default', className = '', disabled, tooltip, children, ...props }, ref) => {
    const button = (
      <Button
        ref={ref}
        type="button"
        aria-label={props['aria-label'] || tooltip}
        variant="toolbar"
        size={variant === 'icon' ? 'icon' : 'sm'}
        className={cn('icon-hover shrink-0 gap-2', variant === 'icon' && 'h-8 w-8', className)}
        disabled={disabled}
        {...props}
      >
        {children}
      </Button>
    )

    if (tooltip && !disabled) {
      return <SimpleTooltip content={tooltip}>{button}</SimpleTooltip>
    }

    return button
  },
)

ToolbarButton.displayName = 'ToolbarButton'
