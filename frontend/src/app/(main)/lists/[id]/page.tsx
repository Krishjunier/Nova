'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { PostCard } from '@/components/post/PostCard';
import { EmptyState } from '@/components/common/EmptyState';

export default function ListDetailPage() {
  const { id } = useParams() as { id: string };

  const { data: list, isLoading: listLoading } = useQuery({
    queryKey: ['list', id],
    queryFn: async () => {
      const res = await api.get(`/api/lists/${id}/`);
      return res.data;
    },
  });

  const { data: posts, isLoading: postsLoading } = useQuery({
    queryKey: ['list-feed', id],
    queryFn: async () => {
      const res = await api.get(`/api/lists/${id}/feed/`);
      return res.data?.results || res.data || [];
    },
    enabled: !!list,
  });

  if (listLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!list) {
    return <EmptyState title="List not found" description="This list does not exist." />;
  }

  return (
    <div>
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-3 flex items-center gap-3">
        <Link href="/lists" className="p-1 rounded-full hover:bg-accent text-muted-foreground">
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="text-base font-bold text-foreground">{list.name}</h1>
          <p className="text-xs text-muted-foreground">{list.description || 'Custom curated feed'}</p>
        </div>
      </header>

      {postsLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      ) : posts && posts.length > 0 ? (
        <div className="divide-y divide-border/60">
          {posts.map((post: any) => (
            <PostCard key={post.id} post={post} />
          ))}
        </div>
      ) : (
        <EmptyState
          title="No posts in this list yet"
          description="Add creators to this list to start seeing their posts here."
        />
      )}
    </div>
  );
}
