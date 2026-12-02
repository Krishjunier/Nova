import * as React from 'react'
import { cn } from '@/lib/utils'

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean
  autoResize?: boolean
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, error, autoResize = false, onChange, ...props }, ref) => {
    const internalRef = React.useRef<HTMLTextAreaElement>(null)
    const resolvedRef = (ref as React.RefObject<HTMLTextAreaElement>) ?? internalRef

    const handleChange = React.useCallback(
      (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        if (autoResize && resolvedRef.current) {
          const el = resolvedRef.current
          el.style.height = 'auto'
          el.style.height = `${el.scrollHeight}px`
        }
        onChange?.(e)
      },
      [autoResize, resolvedRef, onChange],
    )

    return (
      <textarea
        className={cn(
          'flex min-h-[80px] w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground shadow-sm',
          'placeholder:text-muted-foreground',
          'transition-colors duration-200',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C47FF] focus-visible:ring-offset-0',
          'disabled:cursor-not-allowed disabled:opacity-50',
          'dark:bg-[#12121A]',
          autoResize ? 'resize-none overflow-hidden' : 'resize-y',
          error
            ? 'border-red-500 focus-visible:ring-red-500'
            : 'border-[#E0E0EE] dark:border-[#2A2A3A]',
          className,
        )}
        ref={resolvedRef}
        onChange={handleChange}
        {...props}
      />
    )
  },
)
Textarea.displayName = 'Textarea'

export { Textarea }
