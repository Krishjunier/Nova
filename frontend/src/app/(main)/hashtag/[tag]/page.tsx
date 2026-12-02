'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Hash, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { PostCard } from '@/components/post/PostCard';
import { EmptyState } from '@/components/common/EmptyState';

export default function HashtagPage() {
  const { tag } = useParams() as { tag: string };
  const cleanTag = tag.replace(/^#/, '');

  const { data: posts, isLoading } = useQuery({
    queryKey: ['hashtag-posts', cleanTag],
    queryFn: async () => {
      const res = await api.get(`/api/posts/hashtag/${cleanTag}/`);
      return res.data?.results || res.data || [];
    },
  });

  return (
    <div>
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-3 flex items-center gap-3">
        <Link href="/discover" className="p-1 rounded-full hover:bg-accent text-muted-foreground">
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="text-base font-bold text-foreground flex items-center gap-1">
            <Hash className="w-4 h-4 text-primary" />
            <span>{cleanTag}</span>
          </h1>
          <p className="text-xs text-muted-foreground">{posts?.length || 0} posts</p>
        </div>
      </header>

      {isLoading ? (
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
          icon={Hash}
          title={`No posts found for #${cleanTag}`}
          description="Be the first to post with this hashtag!"
        />
      )}
    </div>
  );
}
