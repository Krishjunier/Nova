import * as React from 'react'
import { cn } from '@/lib/utils'

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'circular' | 'text'
  width?: number | string
  height?: number | string
}

function Skeleton({ className, variant = 'default', width, height, style, ...props }: SkeletonProps) {
  return (
    <div
      className={cn(
        'animate-pulse bg-muted dark:bg-[#2A2A3A]/60',
        'relative overflow-hidden',
        'after:absolute after:inset-0 after:-translate-x-full',
        'after:bg-gradient-to-r after:from-transparent after:via-white/5 after:to-transparent',
        'after:animate-[shimmer_1.5s_infinite]',
        variant === 'circular' && 'rounded-full',
        variant === 'text' && 'rounded h-4',
        variant === 'default' && 'rounded-lg',
        className,
      )}
      style={{ width, height, ...style }}
      aria-hidden="true"
      {...props}
    />
  )
}

// Pre-built skeleton composites
function SkeletonAvatar({ size = 40 }: { size?: number }) {
  return <Skeleton variant="circular" width={size} height={size} />
}

function SkeletonText({ lines = 3, lastLineWidth = '60%' }: { lines?: number; lastLineWidth?: string }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton
          key={i}
          variant="text"
          style={{ width: i === lines - 1 ? lastLineWidth : '100%' }}
        />
      ))}
    </div>
  )
}

function SkeletonCard() {
  return (
    <div className="rounded-xl border border-[#E0E0EE] dark:border-[#2A2A3A] p-4 space-y-3">
      <div className="flex items-center gap-3">
        <SkeletonAvatar size={40} />
        <div className="flex-1 space-y-2">
          <Skeleton variant="text" width="40%" />
          <Skeleton variant="text" width="25%" className="h-3" />
        </div>
      </div>
      <SkeletonText lines={3} />
      <Skeleton height={180} className="w-full" />
    </div>
  )
}

export { Skeleton, SkeletonAvatar, SkeletonText, SkeletonCard }
