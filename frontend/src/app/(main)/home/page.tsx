'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useFeed, FeedType } from '@/hooks/useFeed';
import { useImpressionTracker } from '@/hooks/useImpressionTracker';
import { useAuthStore } from '@/store/auth';
import { PostCard } from '@/components/post/PostCard';
import { PostComposer } from '@/components/post/PostComposer';
import { PostSkeleton } from '@/components/post/PostSkeleton';
import { InfiniteScroll } from '@/components/common/InfiniteScroll';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { Button } from '@/components/ui/button';
import { Sparkles, Users, LogIn, UserPlus } from 'lucide-react';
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

  return (
    <div>
      {/* Top Header & Feed Tabs */}
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border">
        <div className="px-4 py-3 flex items-center justify-between border-b border-border/40">
          <h1 className="text-lg font-bold tracking-tight text-foreground">{t('home.title')}</h1>
          <Link
            href="/pulse"
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary font-medium transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            <span>{t('right.ai_pulse_title')}</span>
          </Link>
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
          title={activeTab === 'for-you' ? 'No posts in your feed yet' : 'Your following feed is empty'}
          description={
            activeTab === 'for-you'
              ? 'Follow creators or interact with posts to personalize your For You timeline.'
              : user
              ? 'Follow creators to see their latest posts here in reverse chronological order.'
              : 'Sign in and follow creators to see their posts in your Following timeline.'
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
