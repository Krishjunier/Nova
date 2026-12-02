'use client';

import React from 'react';
import { PostCard } from './PostCard';

interface ReplyThreadProps {
  replies: any[];
  onReplyAdded?: (reply: any) => void;
}

export const ReplyThread: React.FC<ReplyThreadProps> = ({ replies }) => {
  if (!replies || replies.length === 0) {
    return (
      <div className="text-center py-8 text-sm text-muted-foreground">
        No replies yet. Be the first to share your thoughts!
      </div>
    );
  }

  return (
    <div className="divide-y divide-border/60">
      {replies.map((reply) => (
        <PostCard key={reply.id} post={reply} />
      ))}
    </div>
  );
};
