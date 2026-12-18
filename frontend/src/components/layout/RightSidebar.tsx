'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { TrendingUp, Sparkles, Bot, Zap, Loader2, Globe, BadgeCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { FollowButton } from '@/components/user/FollowButton';
import { UserAvatar } from '@/components/user/UserAvatar';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export const RightSidebar: React.FC = () => {
  const pathname = usePathname();
  const isPulseRoute = pathname?.startsWith('/pulse');
  const queryClient = useQueryClient();
  const { t, lang } = useI18n();
  const [isGenerating, setIsGenerating] = useState(false);
  const [pulseMessage, setPulseMessage] = useState<string | null>(null);

  // Social sidebar queries (disabled on /pulse)
  const { data: botStatus } = useQuery({
    queryKey: ['bot-status'],
    queryFn: async () => {
      const res = await api.get('/api/feed/bot/status/');
      return res.data;
    },
    enabled: !isPulseRoute,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const { data: trending } = useQuery({
    queryKey: ['trending-hashtags'],
    queryFn: async () => {
      const res = await api.get('/api/feed/trending/');
      return res.data;
    },
    enabled: !isPulseRoute,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const { data: suggested } = useQuery({
    queryKey: ['suggested-users'],
    queryFn: async () => {
      const res = await api.get('/api/feed/creators/recommended/?limit=5');
      return Array.isArray(res.data) ? res.data : [];
    },
    enabled: !isPulseRoute,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  // Pulse News Intelligence sidebar queries (enabled only on /pulse)
  const { data: pulseOverview } = useQuery({
    queryKey: ['nexus-news-overview-sidebar', lang],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/overview/', {
        params: { lang },
      });
      return res.data;
    },
    enabled: !!isPulseRoute,
    staleTime: 2 * 60 * 1000,
  });

  const { data: pulseBreaking } = useQuery({
    queryKey: ['nexus-news-breaking-sidebar', lang],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/', {
        params: { tab: 'breaking', limit: 4, lang },
      });
      return res.data;
    },
    enabled: !!isPulseRoute,
    staleTime: 60 * 1000,
  });

  const handleTriggerPulse = async () => {
    setIsGenerating(true);
    setPulseMessage(null);
    try {
      const res = await api.post('/api/feed/bot/generate/', { count: 2 });
      setPulseMessage(`Broadcasted ${res.data?.count || 2} new viral stories!`);
      queryClient.invalidateQueries({ queryKey: ['home-feed'] });
      queryClient.invalidateQueries({ queryKey: ['discovery-feed'] });
      queryClient.invalidateQueries({ queryKey: ['trending-hashtags'] });
      queryClient.invalidateQueries({ queryKey: ['bot-status'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
      setTimeout(() => setPulseMessage(null), 4000);
    } catch (err) {
      console.error(err);
    } finally {
      setIsGenerating(false);
    }
  };

  if (isPulseRoute) {
    const trendingTopics = (pulseOverview?.trending_hashtags || []).slice(0, 5);

    return (
      <aside className="sticky top-0 h-screen w-72 xl:w-80 p-3.5 space-y-4 hidden lg:block shrink-0 border-l border-border overflow-y-auto">
        {/* Trending News Topics */}
        <section className="p-3.5 rounded-2xl bg-card border border-border/80 space-y-2.5">
          <div className="flex items-center gap-2 font-semibold text-foreground text-xs uppercase tracking-wide">
            <TrendingUp className="w-3.5 h-3.5 text-primary shrink-0" />
            <span>Trending News Topics</span>
          </div>
          {trendingTopics.length > 0 ? (
            <div className="divide-y divide-border/50">
              {trendingTopics.map((topic: any) => (
                <Link
                  key={topic.hashtag}
                  href={`/pulse?hashtag=${encodeURIComponent(topic.hashtag)}`}
                  className="block py-2 hover:bg-secondary/50 rounded-lg px-2 -mx-2 transition-colors"
                >
                  <p className="font-semibold text-xs text-foreground truncate">
                    {topic.hashtag}
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {topic.article_count} stories · {topic.category}
                  </p>
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground py-1">
              No trending news topics available yet.
            </p>
          )}
        </section>
      </aside>
    );
  }

  return (
    <aside className="sticky top-0 h-screen w-80 p-4 space-y-6 hidden lg:block shrink-0 border-l border-border overflow-y-auto">
      {/* NEXUS AI News Pulse (Gemini Bot) */}
      <div className="p-4 rounded-2xl bg-gradient-to-br from-primary/10 via-card to-card border border-primary/20 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full bg-primary/20 text-primary flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <p className="font-bold text-xs text-foreground flex items-center gap-1">
                <span>NEXUS AI Pulse</span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              </p>
              <p className="text-[10px] text-muted-foreground">Gemini 3.5 World News Bot</p>
            </div>
          </div>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
            {botStatus?.total_posts ?? 0} Stories
          </span>
        </div>

        <p className="text-[11px] text-muted-foreground leading-snug">
          Continuously aggregating viral videos, audio briefings, and frontier news from around the world.
        </p>

        {pulseMessage && (
          <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[11px] font-medium text-center">
            {pulseMessage}
          </div>
        )}

        <Button
          onClick={handleTriggerPulse}
          disabled={isGenerating}
          size="sm"
          className="w-full rounded-xl h-8 text-xs font-semibold gap-1.5 shadow-sm shadow-primary/20"
        >
          {isGenerating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Broadcasting World News...</span>
            </>
          ) : (
            <span>
              <Zap className="w-3.5 h-3.5 text-amber-300 fill-amber-300 inline mr-1" />
              <span>Pulse Viral News Now</span>
            </span>
          )}
        </Button>

        <Link
          href="/pulse"
          className="block text-center text-[11px] font-semibold text-primary hover:underline pt-0.5"
        >
          Open Global News Hub →
        </Link>
      </div>

      {/* Trending Section */}
      <div className="p-4 rounded-2xl bg-card border border-border/80 shadow-sm space-y-3">
        <div className="flex items-center gap-2 font-semibold text-foreground text-sm">
          <TrendingUp className="w-4 h-4 text-primary" />
          <span>{t('right.trending')}</span>
        </div>
        <div className="divide-y divide-border/60">
          {trending && trending.length > 0 ? (
            trending.slice(0, 5).map((tag: any) => (
              <Link
                key={tag.name}
                href={`/hashtag/${tag.name}`}
                className="block py-2.5 hover:bg-accent/50 rounded-lg px-2 -mx-2 transition-colors"
              >
                <p className="font-semibold text-sm text-foreground">#{tag.name}</p>
                <p className="text-xs text-muted-foreground">{tag.post_count} posts</p>
              </Link>
            ))
          ) : (
            <p className="text-xs text-muted-foreground py-2">No trending topics yet</p>
          )}
        </div>
      </div>

      {/* Suggested Users (Instagram-style "Suggested for you") */}
      <div className="p-4 rounded-2xl bg-card border border-border/80 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-foreground text-sm">
            <Sparkles className="w-4 h-4 text-primary" />
            <span>{t('right.who_to_follow')}</span>
          </div>
          <Link href="/discover" className="text-[11px] font-semibold text-primary hover:underline">
            See all
          </Link>
        </div>
        <div className="space-y-3">
          {suggested && suggested.length > 0 ? (
            suggested.slice(0, 5).map((user: any) => (
              <div key={user.id} className="flex items-center justify-between gap-2">
                <Link
                  href={`/profile/${user.username}`}
                  className="flex items-center gap-2.5 min-w-0 hover:opacity-85"
                >
                  <UserAvatar user={user} size="sm" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <p className="text-xs font-semibold truncate leading-tight">
                        {user.display_name || user.username}
                      </p>
                      {user.is_verified && <BadgeCheck className="w-3 h-3 text-primary shrink-0" />}
                    </div>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {user.reason || `@${user.username}`}
                    </p>
                  </div>
                </Link>
                <FollowButton
                  username={user.username}
                  initialIsFollowing={user.is_following || false}
                  className="h-7 text-xs px-2.5 rounded-full shrink-0"
                />
              </div>
            ))
          ) : (
            <p className="text-xs text-muted-foreground py-2">No suggestions available</p>
          )}
        </div>
      </div>
    </aside>
  );
};
