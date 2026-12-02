import * as React from 'react'
import * as TabsPrimitive from '@radix-ui/react-tabs'
import { cn } from '@/lib/utils'

const Tabs = TabsPrimitive.Root

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List> & {
    variant?: 'default' | 'underline' | 'pills'
  }
>(({ className, variant = 'default', ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      'inline-flex items-center',
      variant === 'default' && [
        'h-9 rounded-lg bg-muted dark:bg-[#12121A] p-1 text-muted-foreground',
        'dark:border dark:border-[#2A2A3A]',
      ],
      variant === 'underline' && [
        'border-b border-[#E0E0EE] dark:border-[#2A2A3A] w-full gap-1',
      ],
      variant === 'pills' && [
        'gap-1 p-0',
      ],
      className,
    )}
    data-variant={variant}
    {...props}
  />
))
TabsList.displayName = TabsPrimitive.List.displayName

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium',
      'ring-offset-background transition-all duration-200',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C47FF] focus-visible:ring-offset-2',
      'disabled:pointer-events-none disabled:opacity-50',
      // default (inside TabsList default)
      'data-[state=active]:bg-background data-[state=active]:text-[#6C47FF] data-[state=active]:shadow-sm',
      'data-[state=inactive]:text-muted-foreground data-[state=inactive]:hover:text-foreground',
      // underline variant handled by parent data-variant
      '[data-variant=underline_>_&]:rounded-none [data-variant=underline_>_&]:border-b-2 [data-variant=underline_>_&]:border-transparent',
      '[data-variant=underline_>_&[data-state=active]]:border-[#6C47FF] [data-variant=underline_>_&[data-state=active]]:text-[#6C47FF]',
      // pills
      '[data-variant=pills_>_&[data-state=active]]:bg-[#6C47FF] [data-variant=pills_>_&[data-state=active]]:text-white',
      '[data-variant=pills_>_&]:hover:bg-muted',
      className,
    )}
    {...props}
  />
))
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      'mt-2 ring-offset-background',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C47FF] focus-visible:ring-offset-2',
      className,
    )}
    {...props}
  />
))
TabsContent.displayName = TabsPrimitive.Content.displayName

export { Tabs, TabsList, TabsTrigger, TabsContent }
