'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { formatDistanceToNowStrict } from 'date-fns';
import { toast } from 'sonner';
import {
  Heart, MessageCircle, Repeat2, Bookmark, Share2, MoreHorizontal,
  Sparkles, EyeOff, ThumbsDown, Flag, BadgeCheck, Eye
} from 'lucide-react';
import { UserAvatar } from '@/components/user/UserAvatar';
import { MediaGrid } from './MediaGrid';
import { SharePostModal } from './SharePostModal';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { useAuthStore } from '@/store/auth';
import {
  requireAuth,
  readPendingActionFromStorage,
  savePendingActionToStorage,
  PendingAction,
} from '@/store/authPrompt';

export interface PostCardProps {
  post: any;
  compact?: boolean;
  showThreadLine?: boolean;
  onReplyClick?: (post: any) => void;
  onPostDeleted?: (id: string) => void;
  onPostHidden?: (id: string) => void;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  compact = false,
  showThreadLine = false,
  onReplyClick,
  onPostDeleted,
  onPostHidden,
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuthStore();
  const [liked, setLiked] = useState(post.is_liked || false);
  const [likeCount, setLikeCount] = useState(post.like_count || 0);
  const [bookmarked, setBookmarked] = useState(post.is_bookmarked || false);
  const [bookmarkCount, setBookmarkCount] = useState(post.bookmark_count || 0);
  const [reposted, setReposted] = useState(post.is_reposted || false);
  const [repostCount, setRepostCount] = useState(post.repost_count || 0);
  const [isLiking, setIsLiking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [isHidden, setIsHidden] = useState(false);

  const performLike = async () => {
    if (isLiking) return;
    const prevLiked = liked;
    const prevCount = likeCount;
    setLiked(!prevLiked);
    setLikeCount(prevLiked ? prevCount - 1 : prevCount + 1);
    setIsLiking(true);

    try {
      const res = await api.post(`/api/interactions/posts/${post.id}/like/`);
      setLiked(res.data.liked);
      setLikeCount(res.data.like_count);
    } catch {
      setLiked(prevLiked);
      setLikeCount(prevCount);
    } finally {
      setIsLiking(false);
    }
  };

  const handleLike = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!requireAuth({ type: 'like', postId: String(post.id), returnTo: pathname || '/home' })) return;
    await performLike();
  };

  const performBookmark = async () => {
    const prevBm = bookmarked;
    const prevCount = bookmarkCount;
    setBookmarked(!prevBm);
    setBookmarkCount(prevBm ? prevCount - 1 : prevCount + 1);

    try {
      const res = await api.post(`/api/interactions/posts/${post.id}/bookmark/`);
      setBookmarked(res.data.bookmarked);
      setBookmarkCount(res.data.bookmark_count);
    } catch {
      setBookmarked(prevBm);
      setBookmarkCount(prevCount);
    }
  };

  const handleBookmark = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!requireAuth({ type: 'bookmark', postId: String(post.id), returnTo: pathname || '/home' })) return;
    await performBookmark();
  };

  const performRepost = async () => {
    const prevRep = reposted;
    const prevCount = repostCount;
    setReposted(!prevRep);
    setRepostCount(prevRep ? prevCount - 1 : prevCount + 1);

    try {
      const res = await api.post(`/api/posts/${post.id}/repost/`);
      setReposted(res.data.reposted);
      setRepostCount(res.data.repost_count);
    } catch {
      setReposted(prevRep);
      setRepostCount(prevCount);
    }
  };

  const handleRepost = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!requireAuth({ type: 'repost', postId: String(post.id), returnTo: pathname || '/home' })) return;
    await performRepost();
  };

  const handleCommentClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!requireAuth({ type: 'comment', postId: String(post.id), returnTo: `/post/${post.id}` })) return;
    if (onReplyClick) {
      onReplyClick(post);
      return;
    }
    router.push(`/post/${post.id}`);
  };

  const handleShareClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!requireAuth({ type: 'share', postId: String(post.id), returnTo: pathname || '/home' })) return;
    setShareOpen(true);
  };

  useEffect(() => {
    if (!user) return;
    const runPending = (action: PendingAction | null) => {
      if (!action || action.postId !== String(post.id)) return;
      savePendingActionToStorage(null);
      if (action.type === 'like') void performLike();
      else if (action.type === 'bookmark') void performBookmark();
      else if (action.type === 'repost') void performRepost();
      else if (action.type === 'share') setShareOpen(true);
      else if (action.type === 'comment' && pathname !== `/post/${post.id}`) {
        router.push(`/post/${post.id}`);
      }
    };

    runPending(readPendingActionFromStorage());

    const onPending = (ev: Event) => {
      runPending((ev as CustomEvent<PendingAction>).detail);
    };
    window.addEventListener('nova:pending-action', onPending);
    return () => window.removeEventListener('nova:pending-action', onPending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, post.id]);

  const handleNotInterested = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(false);
    if (!requireAuth({ type: 'like', postId: String(post.id), returnTo: pathname || '/home' })) return;
    setIsHidden(true);
    toast.info("We'll tune your feed to show fewer posts like this");

    try {
      await api.post(`/api/feed/posts/${post.id}/not-interested/`);
      onPostHidden?.(post.id);
    } catch {
      // Non-critical background telemetry
    }
  };

  const handleHidePost = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(false);
    if (!requireAuth({ type: 'like', postId: String(post.id), returnTo: pathname || '/home' })) return;
    setIsHidden(true);
    toast.info('Post hidden from your feed');

    try {
      await api.post(`/api/feed/posts/${post.id}/hide/`);
      onPostHidden?.(post.id);
    } catch {
      // Non-critical background telemetry
    }
  };

  const handleReportPost = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(false);
    if (!requireAuth({ type: 'like', postId: String(post.id), returnTo: pathname || '/home' })) return;
    try {
      await api.post('/api/moderation/reports/', {
        post: post.id,
        reported_user: post.author?.id,
        reason: 'spam',
        details: 'Reported by user from feed menu',
      });
      toast.success('Report submitted. Thank you for helping keep NOVA safe.');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not submit report.');
    }
  };

  if (isHidden) {
    return (
      <div className="p-3 border-b border-border/60 bg-secondary/15 flex items-center justify-between text-xs text-muted-foreground transition-all">
        <span>Post hidden from your feed.</span>
        <button
          onClick={() => setIsHidden(false)}
          className="text-primary hover:underline font-medium"
        >
          Undo
        </button>
      </div>
    );
  }

  const formattedDate = post.created_at
    ? formatDistanceToNowStrict(new Date(post.created_at), { addSuffix: true })
    : '';

  // Highlight hashtags
  const renderContentWithTags = (content: string) => {
    if (!content) return null;
    const words = content.split(/(\s+)/);
    return words.map((word, i) => {
      if (word.startsWith('#') && word.length > 1) {
        const tag = word.slice(1).replace(/[^\w]/g, '');
        if (!tag) return word;
        return (
          <Link
            key={i}
            href={`/hashtag/${tag}`}
            onClick={(e) => e.stopPropagation()}
            className="text-primary hover:underline font-medium"
          >
            {word}
          </Link>
        );
      }
      if (word.startsWith('@') && word.length > 1) {
        const mention = word.slice(1).replace(/[^\w.-]/g, '');
        if (!mention) return word;
        return (
          <Link
            key={i}
            href={`/profile/${mention}`}
            onClick={(e) => e.stopPropagation()}
            className="text-primary hover:underline font-medium"
          >
            {word}
          </Link>
        );
      }
      return word;
    });
  };

  const recommendationReason = post.recommendation_reason || post.recommendationReason;

  return (
    <article
      className={`${
        compact ? 'px-4 py-3.5' : 'p-4'
      } border-b border-border/70 hover:bg-card/40 transition-colors relative group/card`}
    >
      {/* Repost Header if applicable */}
      {post.post_type === 'repost' && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2 pl-6">
          <Repeat2 className="w-3.5 h-3.5 text-primary" />
          <span>@{post.author.username} reposted</span>
        </div>
      )}

      {/* Recommendation Explainability Banner */}
      {recommendationReason && (
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground/90 mb-2 pl-3">
          <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
          <span>{recommendationReason}</span>
        </div>
      )}

      <div className="flex gap-3">
        {/* Author Avatar + optional vertical thread connector */}
        <div className="flex flex-col items-center shrink-0">
          <Link href={`/profile/${post.author?.username}`} className="shrink-0">
            <UserAvatar user={post.author} size="md" />
          </Link>
          {showThreadLine && (
            <div className="w-0.5 flex-1 bg-border/70 mt-1.5 rounded-full min-h-[16px]" />
          )}
        </div>

        {/* Post Body */}
        <div className="flex-1 min-w-0">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 relative">
            <div className="flex items-center gap-1.5 min-w-0">
              <Link
                href={`/profile/${post.author?.username}`}
                className="font-semibold text-sm hover:underline truncate"
              >
                {post.author?.display_name || post.author?.username}
              </Link>
              {post.author?.is_verified && (
                <BadgeCheck className="w-3.5 h-3.5 text-primary shrink-0" aria-label="Verified" />
              )}
              <span className="text-xs text-muted-foreground truncate">
                @{post.author?.username}
              </span>
              <span className="text-xs text-muted-foreground">·</span>
              <span className="text-xs text-muted-foreground shrink-0">{formattedDate}</span>
            </div>

            {/* Post Options Menu */}
            <div className="relative">
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(!menuOpen);
                }}
                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                aria-label="Post actions"
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>

              {menuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                    }}
                  />
                  <div className="absolute right-0 top-8 z-50 w-52 rounded-xl border border-border bg-popover p-1 shadow-lg text-xs space-y-0.5">
                    <button
                      onClick={handleNotInterested}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left rounded-lg hover:bg-secondary/70 text-foreground transition-colors"
                    >
                      <ThumbsDown className="w-3.5 h-3.5 text-muted-foreground" />
                      <span>Not interested in this</span>
                    </button>
                    <button
                      onClick={handleHidePost}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left rounded-lg hover:bg-secondary/70 text-foreground transition-colors"
                    >
                      <EyeOff className="w-3.5 h-3.5 text-muted-foreground" />
                      <span>Hide this post</span>
                    </button>
                    <button
                      onClick={handleReportPost}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left rounded-lg hover:bg-secondary/70 text-rose-500 transition-colors"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>Report post</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Text Content */}
          <div
            onClick={() => router.push(`/post/${post.id}`)}
            className="block mt-1 cursor-pointer"
            role="button"
            tabIndex={0}
          >
            <p className="text-sm whitespace-pre-line text-foreground/95 leading-relaxed">
              {renderContentWithTags(post.content)}
            </p>
          </div>

          {/* Media Attachments */}
          <MediaGrid media={post.media} />

          {/* Quoted Post if applicable */}
          {post.original_post && post.post_type === 'quote' && (
            <div className="mt-3 p-3 border border-border rounded-xl bg-card/60">
              <div className="flex items-center gap-2 mb-1">
                <UserAvatar user={post.original_post.author} size="sm" />
                <span className="text-xs font-semibold">{post.original_post.author?.display_name}</span>
                <span className="text-xs text-muted-foreground">@{post.original_post.author?.username}</span>
              </div>
              <p className="text-xs text-foreground/80">{post.original_post.content}</p>
            </div>
          )}

          {/* Interaction Bar */}
          <div className="flex items-center justify-between flex-wrap gap-y-1 max-w-lg mt-3 text-muted-foreground text-xs select-none">
            {/* Reply */}
            <button
              type="button"
              onClick={handleCommentClick}
              className="flex items-center gap-1.5 hover:text-primary transition-colors group"
              aria-label="Reply to post"
            >
              <div className="p-1.5 rounded-full group-hover:bg-primary/10">
                <MessageCircle className="w-4 h-4" />
              </div>
              <span>{post.reply_count || 0}</span>
            </button>

            {/* Repost */}
            <button
              onClick={handleRepost}
              className={`flex items-center gap-1.5 transition-colors group ${
                reposted ? 'text-green-500 font-semibold' : 'hover:text-green-500'
              }`}
            >
              <div className="p-1.5 rounded-full group-hover:bg-green-500/10">
                <Repeat2 className="w-4 h-4" />
              </div>
              <span>{repostCount}</span>
            </button>

            {/* Like */}
            <button
              onClick={handleLike}
              className={`flex items-center gap-1.5 transition-colors group ${
                liked ? 'text-rose-500 font-semibold' : 'hover:text-rose-500'
              }`}
            >
              <div className="p-1.5 rounded-full group-hover:bg-rose-500/10">
                <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
              </div>
              <span>{likeCount}</span>
            </button>

            {/* Bookmark */}
            <button
              onClick={handleBookmark}
              className={`flex items-center gap-1.5 transition-colors group ${
                bookmarked ? 'text-primary font-semibold' : 'hover:text-primary'
              }`}
            >
              <div className="p-1.5 rounded-full group-hover:bg-primary/10">
                <Bookmark className={`w-4 h-4 ${bookmarked ? 'fill-current' : ''}`} />
              </div>
              <span>{bookmarkCount}</span>
            </button>

            {/* View Count */}
            {typeof post.view_count === 'number' && (
              <span className="flex items-center gap-1 text-muted-foreground/80 px-1" title="Views">
                <Eye className="w-3.5 h-3.5" />
                <span>{post.view_count}</span>
              </span>
            )}

            {/* Share */}
            <button
              type="button"
              onClick={handleShareClick}
              className="flex items-center gap-1.5 hover:text-primary transition-colors group p-1.5 rounded-full group-hover:bg-primary/10"
              aria-label="Share post"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <SharePostModal open={shareOpen} onOpenChange={setShareOpen} post={post} />
    </article>
  );
};
