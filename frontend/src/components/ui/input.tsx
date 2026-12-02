import * as React from 'react'
import { cn } from '@/lib/utils'

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  startIcon?: React.ReactNode
  endIcon?: React.ReactNode
  error?: boolean
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, startIcon, endIcon, error, ...props }, ref) => {
    if (startIcon || endIcon) {
      return (
        <div className="relative flex items-center">
          {startIcon && (
            <span className="absolute left-3 flex items-center text-muted-foreground pointer-events-none [&_svg]:size-4">
              {startIcon}
            </span>
          )}
          <input
            type={type}
            className={cn(
              'flex h-9 w-full rounded-lg border bg-background text-sm text-foreground shadow-sm',
              'placeholder:text-muted-foreground',
              'transition-colors duration-200',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C47FF] focus-visible:ring-offset-0',
              'disabled:cursor-not-allowed disabled:opacity-50',
              'dark:border-[#2A2A3A] dark:bg-[#12121A]',
              'border-[#E0E0EE]',
              error
                ? 'border-red-500 focus-visible:ring-red-500'
                : 'border-[#E0E0EE] dark:border-[#2A2A3A]',
              startIcon ? 'pl-9' : 'px-3',
              endIcon ? 'pr-9' : 'px-3',
              className,
            )}
            ref={ref}
            {...props}
          />
          {endIcon && (
            <span className="absolute right-3 flex items-center text-muted-foreground [&_svg]:size-4">
              {endIcon}
            </span>
          )}
        </div>
      )
    }

    return (
      <input
        type={type}
        className={cn(
          'flex h-9 w-full rounded-lg border bg-background px-3 py-1 text-sm text-foreground shadow-sm',
          'placeholder:text-muted-foreground',
          'transition-colors duration-200',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C47FF] focus-visible:ring-offset-0',
          'disabled:cursor-not-allowed disabled:opacity-50',
          'dark:bg-[#12121A]',
          error
            ? 'border-red-500 focus-visible:ring-red-500'
            : 'border-[#E0E0EE] dark:border-[#2A2A3A]',
          className,
        )}
        ref={ref}
        {...props}
      />
    )
  },
)
Input.displayName = 'Input'

export { Input }
