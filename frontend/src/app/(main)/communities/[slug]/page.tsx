'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Users2, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/EmptyState';

export default function CommunityDetailPage() {
  const { slug } = useParams() as { slug: string };

  const { data: community, isLoading, refetch } = useQuery({
    queryKey: ['community', slug],
    queryFn: async () => {
      const res = await api.get(`/api/communities/${slug}/`);
      return res.data;
    },
  });

  const handleJoinToggle = async () => {
    try {
      await api.post(`/api/communities/${slug}/join/`);
      refetch();
    } catch (err) {
      console.error(err);
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!community) {
    return <EmptyState title="Community not found" description="This community does not exist." />;
  }

  return (
    <div>
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-3 flex items-center gap-3">
        <Link href="/communities" className="p-1 rounded-full hover:bg-accent text-muted-foreground">
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <h1 className="text-base font-bold text-foreground truncate">{community.name}</h1>
      </header>

      {/* Community Banner / Header */}
      <div className="h-32 bg-gradient-to-r from-violet-600/30 to-indigo-600/30" />
      <div className="p-4 border-b border-border space-y-3">
        <div className="flex justify-between items-start">
          <div>
            <h2 className="text-xl font-bold">{community.name}</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{community.member_count} members</p>
          </div>
          <Button
            size="sm"
            onClick={handleJoinToggle}
            variant={community.is_member ? 'outline' : 'default'}
            className="rounded-full px-5 h-8 text-xs font-semibold"
          >
            {community.is_member ? 'Joined' : 'Join'}
          </Button>
        </div>

        {community.description && (
          <p className="text-sm text-foreground/85 leading-relaxed">{community.description}</p>
        )}
      </div>

      <div className="p-8 text-center text-xs text-muted-foreground">
        Community feed and member discussions will appear here.
      </div>
    </div>
  );
}
