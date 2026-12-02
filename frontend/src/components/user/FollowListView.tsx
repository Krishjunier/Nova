'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BadgeCheck,
  Search,
  X,
  Lock,
  Users,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { UserAvatar } from '@/components/user/UserAvatar';
import { FollowButton } from '@/components/user/FollowButton';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';

export interface FollowUserSummary {
  id: string;
  username: string;
  display_name?: string;
  bio?: string;
  avatar?: string | null;
  is_verified?: boolean;
  is_private?: boolean;
  is_following?: boolean;
  follows_you?: boolean;
  has_requested_follow?: boolean;
  is_self?: boolean;
}

interface FollowRow {
  id: string;
  user: FollowUserSummary;
  created_at: string;
}

interface FollowListViewProps {
  username: string;
  tab: 'followers' | 'following';
}

export function FollowListView({ username, tab }: FollowListViewProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuthStore();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch target profile for header metadata & counts
  const {
    data: profile,
    isLoading: isProfileLoading,
    error: profileError,
  } = useQuery({
    queryKey: ['profile', username],
    queryFn: async () => {
      const res = await api.get(`/api/accounts/profile/${username}/`);
      return res.data;
    },
    retry: false,
  });

  // Fetch paginated followers/following list
  const {
    data,
    isLoading,
    isError,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: [tab, username, debouncedQuery],
    queryFn: async ({ pageParam = 1 }) => {
      const res = await api.get(`/api/accounts/profile/${username}/${tab}/`, {
        params: {
          page: pageParam,
          ...(debouncedQuery ? { q: debouncedQuery } : {}),
        },
      });
      return res.data;
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (!lastPage || Array.isArray(lastPage) || !lastPage.next) return undefined;
      try {
        const url = new URL(lastPage.next, 'http://localhost');
        const nextPage = url.searchParams.get('page');
        return nextPage ? Number(nextPage) : undefined;
      } catch {
        return undefined;
      }
    },
    retry: false,
  });

  const rows: FollowRow[] = (data?.pages || []).flatMap((page: any) =>
    Array.isArray(page) ? page : page?.results || []
  );

  const apiErrorStatus =
    (error as any)?.response?.status || (profileError as any)?.response?.status;
  const apiErrorMessage =
    (error as any)?.response?.data?.error ||
    (profileError as any)?.response?.data?.error;

  const isNotFound = apiErrorStatus === 404;
  const isForbidden = apiErrorStatus === 403;

  const handleFollowToggle = () => {
    queryClient.invalidateQueries({ queryKey: ['profile', username] });
    if (currentUser?.username) {
      queryClient.invalidateQueries({ queryKey: ['profile', currentUser.username] });
    }
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Sticky X-style Header */}
      <header className="sticky top-0 z-20 bg-background/85 backdrop-blur-md border-b border-border">
        <div className="px-4 py-2.5 flex items-center gap-4">
          <Link
            href={`/profile/${username}`}
            aria-label={`Back to @${username}'s profile`}
            className="p-2 -ml-2 rounded-full hover:bg-secondary text-foreground transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-base font-bold text-foreground truncate">
                {profile?.display_name || `@${username}`}
              </h1>
              {profile?.is_verified && (
                <BadgeCheck className="w-4 h-4 text-primary shrink-0" />
              )}
            </div>
            <p className="text-xs text-muted-foreground truncate">
              @{profile?.username || username}
              {profile && (
                <>
                  {' '}
                  ·{' '}
                  {tab === 'followers'
                    ? `${profile.follower_count ?? 0} Followers`
                    : `${profile.following_count ?? 0} Following`}
                </>
              )}
            </p>
          </div>
        </div>

        {/* Followers / Following Tabs */}
        <div className="flex border-t border-border/50 text-sm font-semibold">
          <Link
            href={`/profile/${username}/followers`}
            className={`flex-1 py-3 text-center border-b-2 transition-colors ${
              tab === 'followers'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/40'
            }`}
          >
            Followers
          </Link>
          <Link
            href={`/profile/${username}/following`}
            className={`flex-1 py-3 text-center border-b-2 transition-colors ${
              tab === 'following'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/40'
            }`}
          >
            Following
          </Link>
        </div>
      </header>

      {/* Search Bar */}
      {!isNotFound && !isForbidden && (
        <div className="px-4 py-3 border-b border-border/60 bg-background/60">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={`Search ${tab}...`}
              aria-label={`Search ${tab}`}
              className="w-full h-9 pl-10 pr-9 rounded-full bg-secondary/70 border border-border/60 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary transition-all"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Clear search"
                className="absolute right-2.5 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-background/60 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Content Area */}
      <div>
        {isNotFound ? (
          <div className="py-16 px-4 text-center space-y-3">
            <div className="w-14 h-14 rounded-full bg-secondary/80 border border-border flex items-center justify-center mx-auto text-muted-foreground">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-foreground">
              This account doesn&apos;t exist
            </h2>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              @{username} could not be found. Try searching for another account.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push('/explore')}
              className="rounded-full mt-2"
            >
              Explore NOVA
            </Button>
          </div>
        ) : isForbidden ? (
          <div className="py-16 px-4 text-center space-y-3">
            <div className="w-14 h-14 rounded-full bg-secondary/80 border border-border flex items-center justify-center mx-auto text-primary">
              <Lock className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-foreground">
              {apiErrorMessage === 'This account is private.'
                ? 'This Account is Private'
                : 'Unable to view list'}
            </h2>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              {apiErrorMessage === 'This account is private.'
                ? `Only approved followers can see @${username}'s ${tab}.`
                : apiErrorMessage || `You do not have permission to view @${username}'s ${tab}.`}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push(`/profile/${username}`)}
              className="rounded-full mt-2"
            >
              Back to profile
            </Button>
          </div>
        ) : isLoading || isProfileLoading ? (
          <div className="divide-y divide-border/60">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="px-4 py-3.5 flex items-start gap-3 animate-pulse"
              >
                <div className="w-10 h-10 rounded-full bg-secondary shrink-0" />
                <div className="flex-1 space-y-2 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="space-y-1.5">
                      <div className="h-3.5 w-32 bg-secondary rounded" />
                      <div className="h-3 w-20 bg-secondary/80 rounded" />
                    </div>
                    <div className="h-8 w-20 bg-secondary rounded-full" />
                  </div>
                  <div className="h-3 w-3/4 bg-secondary/60 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : isError ? (
          <div className="py-16 px-4 text-center space-y-3">
            <p className="text-sm font-semibold text-foreground">
              Failed to load {tab}
            </p>
            <p className="text-xs text-muted-foreground">
              {apiErrorMessage || 'Something went wrong while fetching this list.'}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              className="rounded-full"
            >
              Try again
            </Button>
          </div>
        ) : rows.length === 0 ? (
          debouncedQuery ? (
            <div className="py-14 px-4 text-center space-y-3">
              <EmptyState
                icon={Search}
                title={`No results for "${debouncedQuery}"`}
                description={`No ${tab} matched your search.`}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSearchInput('')}
                className="rounded-full"
              >
                Clear search
              </Button>
            </div>
          ) : (
            <EmptyState
              icon={Users}
              title={
                tab === 'followers'
                  ? `@${username} doesn't have any followers yet`
                  : `@${username} isn't following anyone yet`
              }
              description={
                tab === 'followers'
                  ? 'When someone follows this account, they will show up here.'
                  : 'Accounts followed by this user will show up here.'
              }
            />
          )
        ) : (
          <>
            <div className="divide-y divide-border/60">
              {rows.map((row) => {
                const account = row.user;
                if (!account) return null;
                const isSelf =
                  Boolean(account.is_self) ||
                  (!!currentUser?.username &&
                    currentUser.username.toLowerCase() ===
                      account.username.toLowerCase());

                return (
                  <div
                    key={row.id || account.id}
                    onClick={() => router.push(`/profile/${account.username}`)}
                    className="px-4 py-3.5 flex items-start gap-3 hover:bg-secondary/35 transition-colors cursor-pointer"
                  >
                    <Link
                      href={`/profile/${account.username}`}
                      onClick={(e) => e.stopPropagation()}
                      className="shrink-0"
                    >
                      <UserAvatar user={account} size="md" />
                    </Link>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <Link
                              href={`/profile/${account.username}`}
                              onClick={(e) => e.stopPropagation()}
                              className="text-sm font-bold text-foreground hover:underline truncate"
                            >
                              {account.display_name || account.username}
                            </Link>
                            {account.is_verified && (
                              <BadgeCheck className="w-4 h-4 text-primary shrink-0" />
                            )}
                          </div>
                          <div className="flex items-center flex-wrap gap-1.5 mt-0.5">
                            <span className="text-xs text-muted-foreground truncate">
                              @{account.username}
                            </span>
                            {account.follows_you && !isSelf && (
                              <span className="px-1.5 py-0.5 rounded bg-secondary text-muted-foreground text-[10px] font-medium leading-none">
                                Follows you
                              </span>
                            )}
                          </div>
                        </div>

                        {!isSelf && currentUser && (
                          <div
                            className="shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <FollowButton
                              userId={account.id}
                              username={account.username}
                              initialIsFollowing={Boolean(account.is_following)}
                              initialHasRequested={Boolean(
                                account.has_requested_follow
                              )}
                              size="sm"
                              onToggle={handleFollowToggle}
                            />
                          </div>
                        )}
                      </div>

                      {account.bio && (
                        <p className="text-xs text-foreground/85 mt-1.5 line-clamp-2 leading-relaxed">
                          {account.bio}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {hasNextPage && (
              <div className="p-4 flex justify-center border-t border-border/60">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fetchNextPage()}
                  disabled={isFetchingNextPage}
                  className="rounded-full px-6"
                >
                  {isFetchingNextPage ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />
                      Loading...
                    </>
                  ) : (
                    'Load more'
                  )}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
