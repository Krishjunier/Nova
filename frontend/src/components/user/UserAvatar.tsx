'use client';

// ──────────────────────────────────────────────
// NEXUS — UserAvatar component
// ──────────────────────────────────────────────
import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { CheckCircle } from 'lucide-react';
import { cn, avatarGradient, getInitials } from '@/lib/utils';
import type { User } from '@/types';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

export interface UserAvatarProps {
  user?: (Partial<User> & {
    is_online?: boolean;
  }) | null;
  size?: AvatarSize;
  showVerified?: boolean;
  showOnline?: boolean;
  clickable?: boolean;
  className?: string;
}

const SIZE_MAP: Record<AvatarSize, { px: number; cls: string; badge: string; dot: string }> = {
  xs: { px: 24, cls: 'h-6 w-6 text-[9px]',   badge: 'h-3 w-3 -right-0.5 -bottom-0.5', dot: 'h-2 w-2 right-0 bottom-0' },
  sm: { px: 32, cls: 'h-8 w-8 text-xs',       badge: 'h-4 w-4 -right-1 -bottom-1',     dot: 'h-2.5 w-2.5 right-0 bottom-0' },
  md: { px: 40, cls: 'h-10 w-10 text-sm',     badge: 'h-5 w-5 -right-1 -bottom-1',     dot: 'h-3 w-3 right-0 bottom-0' },
  lg: { px: 48, cls: 'h-12 w-12 text-base',   badge: 'h-5 w-5 -right-1 -bottom-1',     dot: 'h-3 w-3 right-0 bottom-0' },
  xl: { px: 80, cls: 'h-20 w-20 text-2xl',    badge: 'h-7 w-7 -right-1 -bottom-1',     dot: 'h-4 w-4 right-0.5 bottom-0.5' },
  '2xl': { px: 112, cls: 'h-28 w-28 text-3xl', badge: 'h-7 w-7 -right-1 -bottom-1',    dot: 'h-4 w-4 right-1 bottom-1' },
};

export function UserAvatar({
  user,
  size = 'md',
  showVerified = false,
  showOnline = false,
  clickable = false,
  className,
}: UserAvatarProps) {
  const { px, cls, badge, dot } = SIZE_MAP[size];
  const username = user?.username || '';
  const displayName = user?.display_name || user?.username || 'User';
  const gradient = avatarGradient(username.toLowerCase());
  const initials = getInitials(displayName);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [user?.avatar]);

  const avatarEl = (
    <div
      className={cn('relative inline-flex shrink-0 select-none', cls, className)}
      aria-label={`${displayName} avatar`}
    >
      {/* Avatar circle */}
      <div
        className="relative h-full w-full overflow-hidden rounded-full ring-2 ring-[#2A2A3A] dark:ring-[#2A2A3A] ring-offset-0"
      >
        {user?.avatar && !imgError ? (
          <Image
            src={user.avatar}
            alt={displayName}
            width={px}
            height={px}
            className="h-full w-full object-cover object-center"
            unoptimized
            onError={() => setImgError(true)}
          />
        ) : (
          <div
            className={cn(
              'flex h-full w-full items-center justify-center bg-gradient-to-br font-semibold text-white',
              gradient,
            )}
          >
            {initials}
          </div>
        )}
      </div>

      {/* Verified badge */}
      {showVerified && user?.is_verified && (
        <span
          className={cn(
            'absolute flex items-center justify-center rounded-full bg-[#6C47FF] text-white shadow',
            badge,
          )}
          aria-label="Verified account"
        >
          <CheckCircle className="h-full w-full p-0.5" />
        </span>
      )}

      {/* Online dot */}
      {showOnline && user?.is_online && (
        <span
          className={cn(
            'absolute rounded-full border-2 border-white bg-emerald-500 dark:border-[#12121A]',
            dot,
          )}
          aria-label="Online"
        />
      )}
    </div>
  );

  if (clickable && username) {
    return (
      <Link
        href={`/profile/${username}`}
        aria-label={`View ${displayName}'s profile`}
        className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C47FF]"
        onClick={(e) => e.stopPropagation()}
      >
        {avatarEl}
      </Link>
    );
  }

  return avatarEl;
}
