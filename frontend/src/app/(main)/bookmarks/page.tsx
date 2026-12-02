'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bookmark, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { PostCard } from '@/components/post/PostCard';
import { EmptyState } from '@/components/common/EmptyState';

export default function BookmarksPage() {
  const { user } = useAuthStore();
  const { data: bookmarks, isLoading } = useQuery({
    queryKey: ['bookmarks'],
    queryFn: async () => {
      const res = await api.get('/api/interactions/bookmarks/');
      return res.data?.results || res.data || [];
    },
    enabled: !!user,
  });

  return (
    <div>
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-3.5 flex items-center justify-between">
        <h1 className="text-lg font-bold tracking-tight text-foreground">Bookmarks</h1>
      </header>

      {!user ? (
        <EmptyState
          icon={Bookmark}
          title="Sign in to view bookmarks"
          description="Save interesting posts and discussions to revisit whenever you want."
          actionLabel="Sign In"
          onAction={() => (window.location.href = '/login')}
        />
      ) : isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      ) : bookmarks && bookmarks.length > 0 ? (
        <div className="divide-y divide-border/60">
          {bookmarks.map((bm: any) => (
            <PostCard key={bm.id} post={bm.post} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Bookmark}
          title="Save posts for later"
          description="Don't let the good stuff get away! Bookmark posts to easily find them again."
        />
      )}
    </div>
  );
}
