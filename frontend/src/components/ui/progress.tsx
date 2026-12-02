import * as React from 'react'
import * as ProgressPrimitive from '@radix-ui/react-progress'
import { cn } from '@/lib/utils'

interface ProgressProps extends React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root> {
  showLabel?: boolean
  variant?: 'default' | 'nexus' | 'success' | 'warning' | 'destructive'
}

const progressIndicatorVariants: Record<NonNullable<ProgressProps['variant']>, string> = {
  default: 'bg-[#6C47FF]',
  nexus: 'bg-gradient-to-r from-[#6C47FF] to-[#9B6DFF]',
  success: 'bg-green-500',
  warning: 'bg-yellow-500',
  destructive: 'bg-red-600',
}

const Progress = React.forwardRef<
  React.ElementRef<typeof ProgressPrimitive.Root>,
  ProgressProps
>(({ className, value, showLabel, variant = 'nexus', ...props }, ref) => (
  <div className="space-y-1.5">
    {showLabel && (
      <div className="flex justify-end">
        <span className="text-xs text-muted-foreground font-medium">
          {Math.round(value ?? 0)}%
        </span>
      </div>
    )}
    <ProgressPrimitive.Root
      ref={ref}
      className={cn(
        'relative h-2 w-full overflow-hidden rounded-full',
        'bg-muted dark:bg-[#2A2A3A]',
        className,
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        className={cn(
          'h-full w-full flex-1 transition-all duration-500 ease-out rounded-full',
          progressIndicatorVariants[variant],
        )}
        style={{ transform: `translateX(-${100 - (value || 0)}%)` }}
      />
    </ProgressPrimitive.Root>
  </div>
))
Progress.displayName = ProgressPrimitive.Root.displayName

export { Progress }
