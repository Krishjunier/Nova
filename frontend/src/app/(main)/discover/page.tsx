'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useFeed } from '@/hooks/useFeed';
import { PostCard } from '@/components/post/PostCard';
import { PostSkeleton } from '@/components/post/PostSkeleton';
import { InfiniteScroll } from '@/components/common/InfiniteScroll';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { UserAvatar } from '@/components/user/UserAvatar';
import { FollowButton } from '@/components/user/FollowButton';
import { Compass, Flame, TrendingUp, Sparkles, BadgeCheck, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function DiscoverPage() {
  const { t } = useI18n();
  const { posts, isLoading, isError, hasMore, loadMore, refetch } = useFeed('discover');
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>({});

  // Instagram-style Suggested for you creators
  const { data: suggestedCreators = [] } = useQuery({
    queryKey: ['discover-suggested-creators'],
    queryFn: async () => {
      try {
        const res = await api.get('/api/feed/creators/recommended/?limit=10');
        return Array.isArray(res.data) ? res.data : [];
      } catch {
        return [];
      }
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const visibleCreators = suggestedCreators.filter((c: any) => !dismissedIds[c.id]);

  // Fetch trending topics for horizontal discovery chips
  const { data: trending = [] } = useQuery({
    queryKey: ['trending-topics'],
    queryFn: async () => {
      try {
        const res = await api.get('/api/search/trending/');
        return Array.isArray(res.data) ? res.data : [];
      } catch {
        return [];
      }
    },
  });

  return (
    <div>
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-3.5 flex items-center justify-between">
        <h1 className="text-lg font-bold tracking-tight text-foreground">{t('discover.title')}</h1>
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
          <Compass className="w-3.5 h-3.5 text-primary" />
          <span>{t('right.trending')}</span>
        </div>
      </header>

      {/* Trending Topics Chip Bar */}
      {trending.length > 0 && (
        <div className="border-b border-border p-3 bg-secondary/20">
          <div className="flex items-center gap-1.5 mb-2 px-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            <Flame className="w-3.5 h-3.5 text-orange-500" />
            <span>Trending Topics</span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {trending.map((topic: any) => (
              <Link
                key={topic.name}
                href={`/search?q=${encodeURIComponent(topic.hashtag)}&type=top`}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-secondary/80 hover:bg-primary/10 hover:text-primary text-xs font-medium whitespace-nowrap transition-colors border border-border/60 shrink-0"
              >
                <TrendingUp className="w-3 h-3 text-muted-foreground" />
                <span className="font-semibold">{topic.hashtag}</span>
                <span className="text-[10px] text-muted-foreground">({topic.posts_count_formatted})</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Instagram-style Suggested for You Horizontal Card Strip */}
      {visibleCreators.length > 0 && (
        <div className="border-b border-border p-4 bg-card/30">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              <h2 className="text-xs font-bold text-foreground uppercase tracking-wider">Suggested for you</h2>
            </div>
            <span className="text-[11px] text-muted-foreground">{visibleCreators.length} creators</span>
          </div>
          <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
            {visibleCreators.map((creator: any) => (
              <div
                key={creator.id}
                className="relative w-44 shrink-0 rounded-2xl border border-border/80 bg-card p-3.5 flex flex-col items-center text-center gap-2 shadow-xs"
              >
                <button
                  type="button"
                  onClick={() => setDismissedIds((prev) => ({ ...prev, [creator.id]: true }))}
                  className="absolute top-2 right-2 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary/70"
                  aria-label={`Dismiss ${creator.username}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                <Link href={`/profile/${creator.username}`} className="flex flex-col items-center gap-2 min-w-0 w-full mt-1">
                  <UserAvatar user={creator} size="lg" />
                  <div className="min-w-0 w-full">
                    <div className="flex items-center justify-center gap-1">
                      <p className="text-xs font-bold text-foreground truncate hover:underline">
                        {creator.display_name || creator.username}
                      </p>
                      {creator.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-primary shrink-0" />}
                    </div>
                    <p className="text-[11px] text-muted-foreground truncate">@{creator.username}</p>
                  </div>
                </Link>
                <p className="text-[11px] text-muted-foreground/90 line-clamp-2 min-h-[28px]">
                  {creator.reason || 'Suggested for you'}
                </p>
                <FollowButton
                  username={creator.username}
                  initialIsFollowing={false}
                  size="sm"
                  className="w-full rounded-xl h-8 text-xs font-semibold mt-auto"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="divide-y divide-border/60">
          <PostSkeleton />
          <PostSkeleton />
          <PostSkeleton />
        </div>
      ) : isError ? (
        <ErrorState onRetry={() => refetch()} />
      ) : posts.length === 0 ? (
        <EmptyState
          title="No discovery posts found"
          description="Check back later or be the first to share trending content."
        />
      ) : (
        <InfiniteScroll onLoadMore={loadMore} hasMore={hasMore} isLoading={isLoading}>
          <div className="divide-y divide-border/60">
            {posts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        </InfiniteScroll>
      )}
    </div>
  );
}
