'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth';
import { api } from '@/lib/api';
import {
  BarChart3,
  Eye,
  Heart,
  MessageCircle,
  Repeat2,
  Bookmark,
  TrendingUp,
  Users,
  Loader2,
  Sparkles,
  ArrowUpRight,
} from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';

export default function CreatorAnalyticsPage() {
  const { user } = useAuthStore();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['creator-analytics'],
    queryFn: async () => {
      const res = await api.get('/api/feed/analytics/creator/');
      return res.data;
    },
    enabled: !!user,
  });

  if (!user) {
    return (
      <div className="p-6">
        <EmptyState
          icon={BarChart3}
          title="Sign in to view Creator Analytics"
          description="Track your post impressions, engagement rate, follower growth, and top-performing content."
          actionLabel="Sign in"
          onAction={() => (window.location.href = '/login')}
        />
      </div>
    );
  }

  const summary = data?.summary || {};
  const topPosts = data?.top_posts || [];

  const statCards = [
    {
      label: 'Total Impressions',
      value: summary.total_impressions ?? 0,
      icon: Eye,
      color: 'text-blue-500',
      bg: 'bg-blue-500/10',
    },
    {
      label: 'Engagement Rate',
      value: `${summary.engagement_rate_pct ?? 0}%`,
      icon: TrendingUp,
      color: 'text-emerald-500',
      bg: 'bg-emerald-500/10',
    },
    {
      label: 'Followers',
      value: summary.followers_count ?? 0,
      sub: `+${summary.new_followers_7d ?? 0} in 7d`,
      icon: Users,
      color: 'text-purple-500',
      bg: 'bg-purple-500/10',
    },
    {
      label: 'Total Likes',
      value: summary.total_likes ?? 0,
      icon: Heart,
      color: 'text-rose-500',
      bg: 'bg-rose-500/10',
    },
    {
      label: 'Reposts',
      value: summary.total_reposts ?? 0,
      icon: Repeat2,
      color: 'text-green-500',
      bg: 'bg-green-500/10',
    },
    {
      label: 'Bookmarks',
      value: summary.total_bookmarks ?? 0,
      icon: Bookmark,
      color: 'text-amber-500',
      bg: 'bg-amber-500/10',
    },
  ];

  return (
    <div className="pb-16 min-h-screen">
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-primary" />
          <h1 className="text-lg font-bold tracking-tight text-foreground">Creator Analytics</h1>
        </div>
        <span className="text-xs text-muted-foreground font-medium">@{user.username}</span>
      </header>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-7 h-7 animate-spin text-primary" />
        </div>
      ) : isError ? (
        <div className="p-6 text-center text-sm text-muted-foreground">
          Unable to load creator analytics right now.
        </div>
      ) : (
        <div className="p-4 space-y-6">
          {/* KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {statCards.map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.label}
                  className="p-4 rounded-2xl border border-border bg-card/50 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
                    <div className={`p-1.5 rounded-lg ${card.bg}`}>
                      <Icon className={`w-4 h-4 ${card.color}`} />
                    </div>
                  </div>
                  <p className="text-2xl font-bold tracking-tight text-foreground">{card.value}</p>
                  {card.sub && (
                    <p className="text-[11px] font-medium text-emerald-500">{card.sub}</p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Top Performing Posts */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              <h2 className="text-sm font-bold text-foreground">Best-Performing Posts</h2>
            </div>

            {topPosts.length === 0 ? (
              <div className="p-6 rounded-2xl border border-border bg-secondary/20 text-center text-xs text-muted-foreground">
                Publish posts to see per-post impressions and engagement breakdowns here.
              </div>
            ) : (
              <div className="space-y-2.5">
                {topPosts.map((post: any) => (
                  <Link
                    key={post.id}
                    href={`/post/${post.id}`}
                    className="block p-4 rounded-2xl border border-border bg-card/40 hover:bg-secondary/30 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm text-foreground line-clamp-2">{post.content}</p>
                      <ArrowUpRight className="w-4 h-4 text-muted-foreground shrink-0" />
                    </div>
                    <div className="flex flex-wrap items-center gap-4 mt-3 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Eye className="w-3.5 h-3.5 text-blue-500" />
                        {post.impressions} impressions
                      </span>
                      <span className="flex items-center gap-1">
                        <Heart className="w-3.5 h-3.5 text-rose-500" />
                        {post.likes}
                      </span>
                      <span className="flex items-center gap-1">
                        <MessageCircle className="w-3.5 h-3.5 text-primary" />
                        {post.replies}
                      </span>
                      <span className="flex items-center gap-1">
                        <Repeat2 className="w-3.5 h-3.5 text-green-500" />
                        {post.reposts}
                      </span>
                      <span className="ml-auto font-semibold text-emerald-500">
                        {post.engagement_rate_pct}% ER
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
