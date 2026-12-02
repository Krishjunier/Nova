import * as React from 'react'
import * as AvatarPrimitive from '@radix-ui/react-avatar'
import { cn } from '@/lib/utils'

const Avatar = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Root>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Root
    ref={ref}
    className={cn(
      'relative flex h-10 w-10 shrink-0 overflow-hidden rounded-full',
      className,
    )}
    {...props}
  />
))
Avatar.displayName = AvatarPrimitive.Root.displayName

const AvatarImage = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Image>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Image>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Image
    ref={ref}
    className={cn('aspect-square h-full w-full object-cover', className)}
    {...props}
  />
))
AvatarImage.displayName = AvatarPrimitive.Image.displayName

const AvatarFallback = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Fallback>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Fallback>
>(({ className, children, ...props }, ref) => (
  <AvatarPrimitive.Fallback
    ref={ref}
    className={cn(
      'flex h-full w-full items-center justify-center rounded-full',
      'bg-gradient-to-br from-[#6C47FF] to-[#9B6DFF]',
      'text-white font-semibold text-sm select-none',
      className,
    )}
    {...props}
  >
    {children}
  </AvatarPrimitive.Fallback>
))
AvatarFallback.displayName = AvatarPrimitive.Fallback.displayName

// Convenience size variants
type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl'

const avatarSizeMap: Record<AvatarSize, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-16 w-16 text-lg',
  '2xl': 'h-20 w-20 text-xl',
}

interface NexusAvatarProps {
  src?: string | null
  alt?: string
  fallback?: string
  size?: AvatarSize
  className?: string
  online?: boolean
}

function NexusAvatar({
  src,
  alt,
  fallback,
  size = 'md',
  className,
  online,
}: NexusAvatarProps) {
  return (
    <div className="relative inline-flex shrink-0">
      <Avatar className={cn(avatarSizeMap[size], className)}>
        {src && <AvatarImage src={src} alt={alt ?? fallback ?? 'avatar'} />}
        <AvatarFallback>{fallback ?? '??'}</AvatarFallback>
      </Avatar>
      {online !== undefined && (
        <span
          aria-label={online ? 'Online' : 'Offline'}
          className={cn(
            'absolute bottom-0 right-0 block rounded-full ring-2 ring-background',
            size === 'xs' || size === 'sm' ? 'h-2 w-2' : 'h-2.5 w-2.5',
            online ? 'bg-green-500' : 'bg-gray-400',
          )}
        />
      )}
    </div>
  )
}

export { Avatar, AvatarImage, AvatarFallback, NexusAvatar, avatarSizeMap }
export type { AvatarSize, NexusAvatarProps }
