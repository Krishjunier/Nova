import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium',
    'ring-offset-background transition-all duration-200 focus-visible:outline-none',
    'focus-visible:ring-2 focus-visible:ring-[#6C47FF] focus-visible:ring-offset-2',
    'disabled:pointer-events-none disabled:opacity-50',
    '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
    'select-none',
  ].join(' '),
  {
    variants: {
      variant: {
        default: [
          'bg-[#6C47FF] text-white shadow',
          'hover:bg-[#5835E8] active:bg-[#4A28D4]',
        ].join(' '),
        destructive: [
          'bg-red-600 text-white shadow-sm',
          'hover:bg-red-700 active:bg-red-800',
        ].join(' '),
        outline: [
          'border border-[#2A2A3A] bg-transparent text-foreground shadow-sm',
          'hover:bg-[#6C47FF]/10 hover:border-[#6C47FF] hover:text-[#6C47FF]',
          'dark:border-[#2A2A3A] dark:hover:bg-[#6C47FF]/10',
        ].join(' '),
        secondary: [
          'bg-secondary text-secondary-foreground shadow-sm',
          'hover:bg-secondary/80',
        ].join(' '),
        ghost: [
          'bg-transparent text-foreground',
          'hover:bg-[#6C47FF]/10 hover:text-[#6C47FF]',
        ].join(' '),
        link: [
          'text-[#6C47FF] underline-offset-4',
          'hover:underline',
        ].join(' '),
        nexus: [
          'bg-gradient-to-r from-[#6C47FF] to-[#9B6DFF] text-white shadow',
          'hover:from-[#5835E8] hover:to-[#8A5AFF] active:from-[#4A28D4] active:to-[#7A47FF]',
        ].join(' '),
      },
      size: {
        sm: 'h-8 rounded-md px-3 text-xs',
        md: 'h-9 px-4 py-2',
        lg: 'h-11 rounded-lg px-8 text-base',
        xl: 'h-12 rounded-xl px-10 text-base font-semibold',
        icon: 'h-9 w-9 p-0',
        'icon-sm': 'h-7 w-7 p-0 rounded-md',
        'icon-lg': 'h-11 w-11 p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'md',
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  loading?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, loading = false, children, disabled, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled || loading}
        {...props}
      >
        {loading ? (
          <>
            <svg
              className="animate-spin h-4 w-4 shrink-0"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
              />
            </svg>
            {children}
          </>
        ) : (
          children
        )}
      </Comp>
    )
  },
)
Button.displayName = 'Button'

export { Button, buttonVariants }
