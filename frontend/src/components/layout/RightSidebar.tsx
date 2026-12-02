'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TrendingUp, Users, Sparkles, Bot, Zap, Loader2, Radio } from 'lucide-react';
import { api } from '@/lib/api';
import { FollowButton } from '@/components/user/FollowButton';
import { UserAvatar } from '@/components/user/UserAvatar';
import { Button } from '@/components/ui/button';

export const RightSidebar: React.FC = () => {
  const queryClient = useQueryClient();
  const [isGenerating, setIsGenerating] = useState(false);
  const [pulseMessage, setPulseMessage] = useState<string | null>(null);

  const { data: botStatus } = useQuery({
    queryKey: ['bot-status'],
    queryFn: async () => {
      const res = await api.get('/api/feed/bot/status/');
      return res.data;
    },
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
  const { data: trending } = useQuery({
    queryKey: ['trending-hashtags'],
    queryFn: async () => {
      const res = await api.get('/api/feed/trending/');
      return res.data;
    },
  });

  const { data: suggested } = useQuery({
    queryKey: ['suggested-users'],
    queryFn: async () => {
      const res = await api.get('/api/feed/suggested/');
      return res.data;
    },
  });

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
          <span>Trending Hashtags</span>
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

      {/* Suggested Users */}
      <div className="p-4 rounded-2xl bg-card border border-border/80 shadow-sm space-y-3">
        <div className="flex items-center gap-2 font-semibold text-foreground text-sm">
          <Sparkles className="w-4 h-4 text-primary" />
          <span>Who to follow</span>
        </div>
        <div className="space-y-3">
          {suggested && suggested.length > 0 ? (
            suggested.slice(0, 4).map((user: any) => (
              <div key={user.id} className="flex items-center justify-between gap-2">
                <Link
                  href={`/profile/${user.username}`}
                  className="flex items-center gap-2.5 min-w-0 hover:opacity-85"
                >
                  <UserAvatar user={user} size="sm" />
                  <div className="truncate">
                    <p className="text-xs font-semibold truncate leading-tight">
                      {user.display_name || user.username}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      @{user.username}
                    </p>
                  </div>
                </Link>
                <FollowButton
                  username={user.username}
                  initialIsFollowing={user.is_following || false}
                  className="h-7 text-xs px-2.5 rounded-full"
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
