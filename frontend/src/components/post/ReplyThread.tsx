'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { PostCard } from './PostCard';
import { PostComposer } from './PostComposer';

interface ReplyThreadProps {
  replies: any[];
  onReplyAdded?: (reply: any) => void;
  depth?: number;
}

const ReplyNode: React.FC<{ reply: any; depth: number }> = ({ reply, depth }) => {
  const [expanded, setExpanded] = useState(false);
  const [loadingChildren, setLoadingChildren] = useState(false);
  const [childReplies, setChildReplies] = useState<any[]>([]);
  const [inlineReplyOpen, setInlineReplyOpen] = useState(false);
  const [replyCount, setReplyCount] = useState<number>(Number(reply.reply_count || 0));

  const loadNestedReplies = async () => {
    setLoadingChildren(true);
    try {
      const res = await api.get(`/api/posts/${reply.id}/replies/`);
      const items = res.data?.results || res.data || [];
      setChildReplies(Array.isArray(items) ? items : []);
    } catch {
      setChildReplies([]);
    } finally {
      setLoadingChildren(false);
    }
  };

  const handleToggleThread = async () => {
    if (!expanded && childReplies.length === 0 && replyCount > 0) {
      await loadNestedReplies();
    }
    setExpanded((v) => !v);
  };

  return (
    <div>
      <PostCard
        post={{ ...reply, reply_count: replyCount }}
        compact
        showThreadLine={expanded && (childReplies.length > 0 || inlineReplyOpen)}
        onReplyClick={() => setInlineReplyOpen((v) => !v)}
      />

      {inlineReplyOpen && (
        <div className="pl-6 sm:pl-9 border-l border-border/60 ml-8 bg-card/10">
          <PostComposer
            isReply
            parentId={reply.id}
            placeholder={`Reply to @${reply.author?.username || 'user'}...`}
            onPostCreated={(newChild) => {
              setInlineReplyOpen(false);
              setReplyCount((c) => c + 1);
              setChildReplies((prev) => [newChild, ...prev]);
              setExpanded(true);
            }}
          />
        </div>
      )}

      {replyCount > 0 && depth < 2 && (
        <div className="px-4 py-1.5 border-b border-border/50 bg-background/40">
          <button
            type="button"
            onClick={handleToggleThread}
            className="ml-11 inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
          >
            {loadingChildren ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : expanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
            <span>
              {expanded
                ? 'Hide replies'
                : `View ${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}`}
            </span>
          </button>
        </div>
      )}

      {expanded && childReplies.length > 0 && (
        <div className="pl-4 sm:pl-6 border-l border-border/60 ml-7 sm:ml-8">
          <ReplyThread replies={childReplies} depth={depth + 1} />
        </div>
      )}
    </div>
  );
};

export const ReplyThread: React.FC<ReplyThreadProps> = ({ replies, depth = 0 }) => {
  if (!replies || replies.length === 0) {
    if (depth > 0) return null;
    return (
      <div className="text-center py-10 text-sm text-muted-foreground">
        No replies yet. Be the first to share your thoughts!
      </div>
    );
  }

  return (
    <div className="divide-y divide-border/60">
      {replies.map((reply) => (
        <ReplyNode key={reply.id} reply={reply} depth={depth} />
      ))}
    </div>
  );
};
