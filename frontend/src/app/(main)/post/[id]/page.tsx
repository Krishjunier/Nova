'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { PostCard } from '@/components/post/PostCard';
import { PostComposer } from '@/components/post/PostComposer';
import { ReplyThread } from '@/components/post/ReplyThread';
import { EmptyState } from '@/components/common/EmptyState';

export default function PostDetailPage() {
  const { id } = useParams() as { id: string };

  const { data: post, isLoading, refetch } = useQuery({
    queryKey: ['post', id],
    queryFn: async () => {
      const res = await api.get(`/api/posts/${id}/`);
      return res.data;
    },
  });

  const { data: replies, refetch: refetchReplies } = useQuery({
    queryKey: ['post-replies', id],
    queryFn: async () => {
      const res = await api.get(`/api/posts/${id}/replies/`);
      return res.data?.results || res.data || [];
    },
    enabled: !!post,
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!post) {
    return (
      <EmptyState
        title="Post not found"
        description="This post may have been deleted by its author or does not exist."
      />
    );
  }

  return (
    <div>
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-3 flex items-center gap-3">
        <Link href="/home" className="p-1 rounded-full hover:bg-accent text-muted-foreground">
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <h1 className="text-base font-bold text-foreground">Post</h1>
      </header>

      {/* Main Post Card */}
      <PostCard post={post} />

      {/* Reply Composer */}
      <div className="border-b border-border">
        <PostComposer
          isReply
          parentId={post.id}
          placeholder="Post your reply..."
          onPostCreated={() => {
            refetchReplies();
            refetch();
          }}
        />
      </div>

      {/* Replies Thread */}
      <ReplyThread replies={replies || []} />
    </div>
  );
}
