import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  [
    'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5',
    'text-xs font-semibold transition-colors',
    'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
  ].join(' '),
  {
    variants: {
      variant: {
        default: [
          'border-transparent bg-[#6C47FF] text-white',
          'hover:bg-[#5835E8]',
        ].join(' '),
        secondary: [
          'border-transparent bg-secondary text-secondary-foreground',
          'hover:bg-secondary/80',
        ].join(' '),
        destructive: [
          'border-transparent bg-red-600 text-white',
          'hover:bg-red-700',
        ].join(' '),
        outline: [
          'border-[#2A2A3A] text-foreground bg-transparent',
        ].join(' '),
        nexus: [
          'border-transparent bg-gradient-to-r from-[#6C47FF] to-[#9B6DFF] text-white',
        ].join(' '),
        success: [
          'border-transparent bg-green-500/20 text-green-600 dark:text-green-400',
        ].join(' '),
        warning: [
          'border-transparent bg-yellow-500/20 text-yellow-700 dark:text-yellow-400',
        ].join(' '),
        info: [
          'border-transparent bg-blue-500/20 text-blue-700 dark:text-blue-400',
        ].join(' '),
        muted: [
          'border-transparent bg-muted text-muted-foreground',
        ].join(' '),
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  dot?: boolean
}

function Badge({ className, variant, dot, children, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props}>
      {dot && (
        <span className="h-1.5 w-1.5 rounded-full bg-current shrink-0" aria-hidden="true" />
      )}
      {children}
    </div>
  )
}

export { Badge, badgeVariants }
