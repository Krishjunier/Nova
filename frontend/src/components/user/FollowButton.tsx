'use client';

// ──────────────────────────────────────────────
// NEXUS — FollowButton component
// ──────────────────────────────────────────────
import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { userApi } from '@/lib/api';
import { requireAuth } from '@/store/authPrompt';

export interface FollowButtonProps {
  userId?: string;
  username: string;
  initialFollowing?: boolean;
  initialIsFollowing?: boolean;
  initialHasRequested?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  onToggle?: () => void;
}

export function FollowButton({
  userId,
  username,
  initialFollowing = false,
  initialIsFollowing,
  initialHasRequested = false,
  size = 'md',
  className,
  onToggle,
}: FollowButtonProps) {
  const queryClient = useQueryClient();
  const [isFollowing, setIsFollowing] = useState(initialIsFollowing ?? initialFollowing);
  const [isRequested, setIsRequested] = useState(initialHasRequested);
  const [isHoveringUnfollow, setIsHoveringUnfollow] = useState(false);

  useEffect(() => {
    setIsFollowing(initialIsFollowing ?? initialFollowing);
  }, [initialIsFollowing, initialFollowing]);

  useEffect(() => {
    setIsRequested(initialHasRequested);
  }, [initialHasRequested]);

  const { mutate: toggleFollow, isPending } = useMutation({
    mutationFn: async () => {
      const { api } = await import('@/lib/api');
      const res = await api.post(`/api/accounts/profile/${username}/follow/`);
      return res.data;
    },
    onSuccess: (data) => {
      if (data?.requested) {
        setIsRequested(true);
        setIsFollowing(false);
        toast.info(`Follow request sent to @${username}`);
      } else if (data?.following) {
        setIsFollowing(true);
        setIsRequested(false);
      } else {
        setIsFollowing(false);
        setIsRequested(false);
      }
      onToggle?.();
      queryClient.invalidateQueries({ queryKey: ['profile', username] });
      queryClient.invalidateQueries({ queryKey: ['followers', username] });
      queryClient.invalidateQueries({ queryKey: ['following', username] });
      queryClient.invalidateQueries({ queryKey: ['followers'] });
      queryClient.invalidateQueries({ queryKey: ['following'] });
      queryClient.invalidateQueries({ queryKey: ['suggestions'] });
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || err.message || 'Failed to update follow status');
    },
  });

  const sizeClasses =
    size === 'sm'
      ? 'px-3 py-1 text-xs h-7 min-w-[72px]'
      : 'px-4 py-1.5 text-sm h-9 min-w-[90px]';

  const baseClasses = cn(
    'inline-flex items-center justify-center rounded-full font-semibold transition-all duration-150',
    'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C47FF] focus-visible:ring-offset-2',
    'disabled:cursor-not-allowed disabled:opacity-60',
    sizeClasses,
    className,
  );

  const handleFollowAction = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!requireAuth({ type: 'follow', username })) return;
    toggleFollow();
  };

  if (isRequested) {
    return (
      <button
        type="button"
        onClick={handleFollowAction}
        onMouseEnter={() => setIsHoveringUnfollow(true)}
        onMouseLeave={() => setIsHoveringUnfollow(false)}
        disabled={isPending}
        aria-label={`Cancel follow request to @${username}`}
        className={cn(
          baseClasses,
          'border',
          isHoveringUnfollow
            ? 'border-red-500 bg-red-500/10 text-red-500'
            : 'border-border bg-secondary/60 text-muted-foreground hover:text-foreground',
        )}
      >
        {isPending ? '...' : isHoveringUnfollow ? 'Cancel' : 'Requested'}
      </button>
    );
  }

  if (isFollowing) {
    return (
      <button
        type="button"
        onClick={handleFollowAction}
        onMouseEnter={() => setIsHoveringUnfollow(true)}
        onMouseLeave={() => setIsHoveringUnfollow(false)}
        disabled={isPending}
        aria-label={`Unfollow @${username}`}
        className={cn(
          baseClasses,
          'border',
          isHoveringUnfollow
            ? 'border-red-500 bg-red-500/10 text-red-500'
            : 'border-[#2A2A3A] bg-transparent text-foreground',
        )}
      >
        {isPending ? '...' : isHoveringUnfollow ? 'Unfollow' : 'Following'}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleFollowAction}
      disabled={isPending}
      aria-label={`Follow @${username}`}
      className={cn(
        baseClasses,
        'bg-[#6C47FF] text-white hover:bg-[#5835e8] active:bg-[#4a2bd4]',
      )}
    >
      {isPending ? '...' : 'Follow'}
    </button>
  );
}
