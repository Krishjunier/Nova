'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Loader2, LogIn, MessageCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { PostCard } from '@/components/post/PostCard';
import { PostComposer } from '@/components/post/PostComposer';
import { ReplyThread } from '@/components/post/ReplyThread';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { useAuthStore } from '@/store/auth';
import { requireAuth } from '@/store/authPrompt';

interface PostDetailClientProps {
  id: string;
  initialPost?: any;
}

export const PostDetailClient: React.FC<PostDetailClientProps> = ({ id, initialPost }) => {
  const { user } = useAuthStore();

  const { data: post, isLoading, refetch } = useQuery({
    queryKey: ['post', id],
    queryFn: async () => {
      const res = await api.get(`/api/posts/${id}/`);
      return res.data;
    },
    initialData: initialPost ?? undefined,
  });

  const { data: replies, refetch: refetchReplies } = useQuery({
    queryKey: ['post-replies', id],
    queryFn: async () => {
      const res = await api.get(`/api/posts/${id}/replies/`);
      return res.data?.results || res.data || [];
    },
    enabled: !!post,
  });

  if (isLoading && !post) {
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

      {/* Reply Composer or Sign-in Prompt */}
      <div id="reply" className="border-b border-border">
        {user ? (
          <PostComposer
            isReply
            parentId={post.id}
            placeholder="Post your reply..."
            onPostCreated={() => {
              refetchReplies();
              refetch();
            }}
          />
        ) : (
          <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card/30">
            <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
              <MessageCircle className="w-4 h-4 text-primary shrink-0" />
              <span>Sign in to reply to @{post.author?.username || 'this post'}</span>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() =>
                requireAuth({
                  type: 'comment',
                  postId: String(post.id),
                  returnTo: `/post/${post.id}`,
                })
              }
              className="rounded-full h-8 px-4 text-xs font-semibold gap-1.5 shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in to reply</span>
            </Button>
          </div>
        )}
      </div>

      {/* Replies Thread */}
      <ReplyThread replies={replies || []} />
    </div>
  );
};
