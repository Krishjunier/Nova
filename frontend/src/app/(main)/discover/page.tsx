'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useFeed } from '@/hooks/useFeed';
import { PostCard } from '@/components/post/PostCard';
import { PostSkeleton } from '@/components/post/PostSkeleton';
import { InfiniteScroll } from '@/components/common/InfiniteScroll';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { Compass, Flame, TrendingUp } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function DiscoverPage() {
  const { t } = useI18n();
  const { posts, isLoading, isError, hasMore, loadMore, refetch } = useFeed('discover');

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
