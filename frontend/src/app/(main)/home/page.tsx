'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useFeed, FeedType } from '@/hooks/useFeed';
import { useImpressionTracker } from '@/hooks/useImpressionTracker';
import { useAuthStore } from '@/store/auth';
import { PostCard } from '@/components/post/PostCard';
import { PostComposer } from '@/components/post/PostComposer';
import { PostSkeleton } from '@/components/post/PostSkeleton';
import { InfiniteScroll } from '@/components/common/InfiniteScroll';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { UserAvatar } from '@/components/user/UserAvatar';
import { FollowButton } from '@/components/user/FollowButton';
import { Button } from '@/components/ui/button';
import { Sparkles, Users, LogIn, UserPlus, BadgeCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function HomePage() {
  const { user } = useAuthStore();
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<'for-you' | 'home'>('for-you');

  // Load feed based on active tab
  const { posts, isLoading, isError, hasMore, loadMore, refetch } = useFeed(activeTab as FeedType);

  // Impression Tracker for viewport telemetry
  const { observePost } = useImpressionTracker(activeTab);

  // Automatically record impressions for rendered posts when logged in
  useEffect(() => {
    if (user && posts.length > 0) {
      posts.forEach((p: any) => {
        if (p?.id) observePost(String(p.id));
      });
    }
  }, [posts, user, observePost]);

  // Fetch Recommended Creators for personalized discovery
  const { data: recommendedCreators = [] } = useQuery({
    queryKey: ['recommended-creators'],
    queryFn: async () => {
      try {
        const res = await api.get('/api/feed/creators/recommended/?limit=4');
        return Array.isArray(res.data) ? res.data : [];
      } catch {
        return [];
      }
    },
    enabled: !!user,
  });

  return (
    <div>
      {/* Top Header & Feed Tabs */}
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border">
        <div className="px-4 py-3 flex items-center justify-between border-b border-border/40">
          <h1 className="text-lg font-bold tracking-tight text-foreground">{t('home.title')}</h1>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            <span>{t('right.ai_pulse_title')}</span>
          </div>
        </div>

        {/* Tab Bar: For You vs Following */}
        <div className="flex">
          <button
            onClick={() => setActiveTab('for-you')}
            className={`flex-1 py-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-colors ${
              activeTab === 'for-you'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sparkles className={`w-3.5 h-3.5 ${activeTab === 'for-you' ? 'text-primary' : ''}`} />
            <span>{t('home.for_you')}</span>
          </button>
          <button
            onClick={() => setActiveTab('home')}
            className={`flex-1 py-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-colors ${
              activeTab === 'home'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Users className={`w-3.5 h-3.5 ${activeTab === 'home' ? 'text-primary' : ''}`} />
            <span>{t('home.following')}</span>
          </button>
        </div>
      </header>

      {/* Inline Post Composer for logged-in users, or Welcome card for guests */}
      {user ? (
        <PostComposer onPostCreated={() => refetch()} />
      ) : (
        <div className="p-4 border-b border-border bg-gradient-to-r from-primary/10 via-purple-500/5 to-transparent flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-foreground">Join the conversation on NOVA</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Sign in to share your thoughts, follow creators, and customize your feed.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button asChild size="sm" variant="outline" className="rounded-full h-8 text-xs gap-1.5 cursor-pointer">
              <Link href="/login">
                <LogIn className="w-3.5 h-3.5" />
                Sign in
              </Link>
            </Button>
            <Button asChild size="sm" className="rounded-full h-8 text-xs gap-1.5 font-semibold shadow-sm shadow-primary/20 cursor-pointer">
              <Link href="/register">
                <UserPlus className="w-3.5 h-3.5" />
                Register
              </Link>
            </Button>
          </div>
        </div>
      )}

      {/* Recommended Creators Discovery Spotlight (shown on For You feed when creators exist) */}
      {activeTab === 'for-you' && recommendedCreators.length > 0 && (
        <div className="p-4 border-b border-border bg-secondary/15">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">Creators you might like</h3>
            </div>
            <Link href="/discover" className="text-xs text-primary font-medium hover:underline">
              Explore more
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {recommendedCreators.map((creator: any) => (
              <div
                key={creator.id}
                className="flex items-center justify-between p-2.5 rounded-xl bg-background border border-border/80 shadow-xs"
              >
                <Link href={`/profile/${creator.username}`} className="flex items-center gap-2.5 min-w-0 flex-1 mr-2">
                  <UserAvatar user={creator} size="sm" showVerified={creator.is_verified} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <p className="text-xs font-bold text-foreground truncate hover:underline">
                        {creator.display_name || creator.username}
                      </p>
                      {creator.is_verified && <BadgeCheck className="w-3 h-3 text-primary shrink-0" />}
                    </div>
                    <p className="text-[11px] text-muted-foreground truncate">{creator.reason || `@${creator.username}`}</p>
                  </div>
                </Link>
                <FollowButton username={creator.username} initialIsFollowing={false} size="sm" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Feed Content */}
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
          title={activeTab === 'for-you' ? 'No recommendations yet' : 'Your following feed is empty'}
          description={
            activeTab === 'for-you'
              ? 'Like, save, and interact with posts to train your personalized feed.'
              : 'Follow creators or topics to see their posts right here.'
          }
          actionLabel="Discover Creators"
          onAction={() => (window.location.href = '/discover')}
        />
      ) : (
        <InfiniteScroll onLoadMore={loadMore} hasMore={hasMore} isLoading={isLoading}>
          <div className="divide-y divide-border/60">
            {posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                onPostHidden={() => refetch()}
              />
            ))}
          </div>
        </InfiniteScroll>
      )}
    </div>
  );
}
