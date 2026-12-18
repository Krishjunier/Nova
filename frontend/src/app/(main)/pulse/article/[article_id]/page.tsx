'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Flag,
  Heart,
  Languages,
  Loader2,
  MessageSquare,
  Minus,
  Newspaper,
  Plus,
  Repeat2,
  Send,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Eye,
  BarChart3,
} from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/components/ui/button';
import { NovaNewsImage } from '@/components/pulse/NovaNewsImage';
import { useI18n } from '@/lib/i18n';

interface ArticleDetail {
  id: string;
  headline: string;
  nova_summary: string;
  original_headline?: string;
  original_summary?: string;
  original_language?: string;
  display_language?: string;
  is_translated?: boolean;
  translation_status?: 'original' | 'completed' | 'pending';
  source_name: string;
  source_url: string;
  image_url?: string;
  has_genuine_image?: boolean;
  visual_type?: 'publisher' | 'nova_placeholder';
  video_url?: string;
  video_embed_url?: string;
  video_provider?: string;
  video_type?: string;
  has_video?: boolean;
  country: string;
  country_name: string;
  country_flag: string;
  region: string;
  category: string;
  subcategory: string;
  topic: string;
  labels: string[];
  hashtags?: string[];
  also_reported_by: string[];
  corroboration_count: number;
  published_at: string;
  updated_at?: string;
  is_bookmarked: boolean;
  like_count?: number;
  repost_count?: number;
  comment_count?: number;
  is_liked?: boolean;
  is_reposted?: boolean;
}

interface CommentAuthor {
  id: string;
  username: string;
  display_name: string;
  avatar: string | null;
  is_verified: boolean;
}

interface NewsComment {
  id: string;
  article_id: string;
  parent_id: string | null;
  content: string;
  author: CommentAuthor;
  like_count: number;
  reply_count: number;
  is_liked: boolean;
  is_owner: boolean;
  created_at: string;
  updated_at: string;
  replies: NewsComment[];
}

function withNovaUtm(rawUrl: string): string {
  if (!rawUrl) return '#';
  try {
    const u = new URL(rawUrl);
    if (!u.searchParams.has('utm_source')) u.searchParams.set('utm_source', 'nova');
    return u.toString();
  } catch {
    return rawUrl.includes('?') ? `${rawUrl}&utm_source=nova` : `${rawUrl}?utm_source=nova`;
  }
}

function PublisherBadge({ sourceName }: { sourceName: string }) {
  const name = (sourceName || 'Wire').trim();
  const lower = name.toLowerCase();
  let abbr = name.slice(0, 2).toUpperCase();
  let tone = 'bg-primary/15 text-primary border-primary/30';
  if (lower.includes('bbc')) {
    abbr = 'BBC';
    tone = 'bg-red-500/15 text-red-400 border-red-500/30';
  } else if (lower.includes('al jazeera')) {
    abbr = 'AJ';
    tone = 'bg-amber-500/15 text-amber-400 border-amber-500/30';
  } else if (lower.includes('dw') || lower.includes('deutsche welle')) {
    abbr = 'DW';
    tone = 'bg-sky-500/15 text-sky-400 border-sky-500/30';
  } else if (lower.includes('npr')) {
    abbr = 'NPR';
    tone = 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30';
  } else if (lower.includes('guardian')) {
    abbr = 'TG';
    tone = 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
  }
  return (
    <span
      className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[10px] font-extrabold tracking-tight border shrink-0 ${tone}`}
    >
      {abbr}
    </span>
  );
}

function renderWithMentions(text: string) {
  const parts = (text || '').split(/(@[A-Za-z0-9_.-]{2,32})/g);
  return parts.map((part, idx) => {
    if (/^@[A-Za-z0-9_.-]{2,32}$/.test(part)) {
      const uname = part.slice(1);
      return (
        <Link
          key={idx}
          href={`/profile/${uname}`}
          className="text-primary font-semibold hover:underline"
        >
          {part}
        </Link>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function AuthorAvatar({ author }: { author: CommentAuthor }) {
  const initials = (author.display_name || author.username || 'U').slice(0, 2).toUpperCase();
  if (author.avatar) {
    return (
      <img
        src={author.avatar}
        alt={author.display_name}
        className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
      />
    );
  }
  return (
    <div className="w-8 h-8 rounded-full bg-primary/15 border border-primary/30 text-primary text-xs font-bold flex items-center justify-center shrink-0">
      {initials}
    </div>
  );
}

export default function PulseArticleDetailPage() {
  const params = useParams<{ article_id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const { lang, dir, t, tCategory } = useI18n();
  const articleId = params?.article_id || '';

  const [displayLang, setDisplayLang] = useState<string>(lang || 'en');
  const [showOriginal, setShowOriginal] = useState(false);

  // Ask NOVA AI state (collapsed by default)
  const [askOpen, setAskOpen] = useState(false);
  const [askQuestion, setAskQuestion] = useState('');
  const [qaThread, setQaThread] = useState<
    Array<{
      id: string;
      question: string;
      answer: string;
      intent?: string;
      sourceName?: string;
      sourceUrl?: string;
      relatedSourcesUsed?: string[];
      supportingSources?: Array<{
        name: string;
        url: string;
        source_type: string;
        excerpt: string;
      }>;
    }>
  >([]);
  const [expandedRefsId, setExpandedRefsId] = useState<string | null>(null);
  const [copiedAnswerId, setCopiedAnswerId] = useState<string | null>(null);
  const [askError, setAskError] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const askInputRef = useRef<HTMLInputElement>(null);

  // Audio Listen state
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleListen = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      toast.error('Speech playback is not supported in this browser.');
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    if (!article) return;
    const headlineText =
      showOriginal && article.original_headline ? article.original_headline : article.headline;
    const summaryText =
      showOriginal && article.original_summary ? article.original_summary : article.nova_summary;
    const speechLangMap: Record<string, string> = {
      en: 'en-US',
      ta: 'ta-IN',
      ru: 'ru-RU',
      hi: 'hi-IN',
      ar: 'ar-SA',
      ml: 'ml-IN',
    };
    const activeLang = showOriginal
      ? article.original_language || 'en'
      : article.display_language || displayLang;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(`${headlineText}. ${summaryText}`);
    utter.lang = speechLangMap[activeLang] || activeLang || 'en-US';
    utter.onend = () => setIsSpeaking(false);
    utter.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  // Comment & reply state
  const commentInputRef = useRef<HTMLTextAreaElement>(null);
  const [commentText, setCommentText] = useState('');
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('spam');
  const [commentSort, setCommentSort] = useState<'latest' | 'top' | 'most_liked' | 'following' | 'replies'>('latest');
  const [wsLive, setWsLive] = useState(false);

  // Real-time WebSocket connection for live comments, likes, reposts, deletions
  useEffect(() => {
    if (!articleId || typeof window === 'undefined') return;
    const apiBase = api.defaults.baseURL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
    const wsBase = apiBase.replace(/^http/i, 'ws').replace(/\/$/, '');
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(`${wsBase}/ws/pulse/article/${articleId}/`);
      ws.onopen = () => setWsLive(true);
      ws.onclose = () => setWsLive(false);
      ws.onerror = () => setWsLive(false);
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'article_like_updated') {
            queryClient.setQueryData(['nexus-article-detail', articleId, displayLang], (old: any) =>
              old ? { ...old, interactions: { ...old.interactions, like_count: msg.like_count } } : old
            );
          } else if (msg.type === 'article_repost_updated') {
            queryClient.setQueryData(['nexus-article-detail', articleId, displayLang], (old: any) =>
              old ? { ...old, interactions: { ...old.interactions, repost_count: msg.repost_count } } : old
            );
          } else if (
            msg.type === 'comment_created' ||
            msg.type === 'comment_updated' ||
            msg.type === 'comment_deleted' ||
            msg.type === 'comment_like_updated'
          ) {
            queryClient.invalidateQueries({ queryKey: ['nexus-article-comments', articleId] });
            queryClient.invalidateQueries({ queryKey: ['nexus-article-discussion-summary', articleId] });
            if (typeof msg.comment_count === 'number') {
              queryClient.setQueryData(['nexus-article-detail', articleId, displayLang], (old: any) =>
                old ? { ...old, interactions: { ...old.interactions, comment_count: msg.comment_count } } : old
              );
            }
          }
        } catch {
          // ignore malformed frames
        }
      };
    } catch {
      setWsLive(false);
    }
    return () => {
      if (ws && ws.readyState < 2) ws.close();
    };
  }, [articleId, displayLang, queryClient]);

  useEffect(() => {
    setDisplayLang(lang);
  }, [lang]);

  const {
    data: detailData,
    isLoading: detailLoading,
    isError: detailError,
    refetch: refetchDetail,
  } = useQuery({
    queryKey: ['nexus-article-detail', articleId, displayLang],
    queryFn: async () =>
      (await api.get(`/api/nexus/news/${articleId}/`, { params: { lang: displayLang } })).data,
    enabled: Boolean(articleId),
    retry: false,
  });

  const {
    data: commentsPages,
    isLoading: commentsLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    refetch: refetchComments,
  } = useInfiniteQuery({
    queryKey: ['nexus-article-comments', articleId, commentSort],
    queryFn: async ({ pageParam = '' }) =>
      (
        await api.get(`/api/nexus/news/${articleId}/comments/`, {
          params: { limit: 20, sort: commentSort, ...(pageParam ? { cursor: pageParam } : {}) },
        })
      ).data,
    initialPageParam: '',
    getNextPageParam: (lastPage: any) =>
      lastPage?.pagination?.has_next ? lastPage.pagination.next_cursor : undefined,
    enabled: Boolean(articleId),
    retry: false,
  });

  const { data: discussionSummary } = useQuery({
    queryKey: ['nexus-article-discussion-summary', articleId],
    queryFn: async () => (await api.get(`/api/nexus/news/${articleId}/discussion-summary/`)).data,
    enabled: Boolean(articleId),
    retry: false,
  });

  const article: ArticleDetail | undefined = detailData?.article;
  const interactions = detailData?.interactions || {};
  const intelligence = detailData?.intelligence;
  const suggestedQuestions: string[] = Array.isArray(detailData?.suggested_questions)
    ? detailData.suggested_questions
    : [];

  const comments: NewsComment[] = [];
  const seenCommentIds = new Set<string>();
  (commentsPages?.pages || []).forEach((p: any) => {
    (p?.results || []).forEach((c: NewsComment) => {
      if (!seenCommentIds.has(c.id)) {
        seenCommentIds.add(c.id);
        comments.push(c);
      }
    });
  });
  const totalComments =
    commentsPages?.pages?.[0]?.total_comments ?? interactions?.comment_count ?? comments.length;

  const handleLike = async () => {
    if (!user) {
      toast.error('Please sign in to like articles.');
      return;
    }
    const prev = { is_liked: Boolean(interactions.is_liked), like_count: interactions.like_count ?? 0 };
    queryClient.setQueryData(['nexus-article-detail', articleId, displayLang], (old: any) =>
      old
        ? {
            ...old,
            interactions: {
              ...old.interactions,
              is_liked: !prev.is_liked,
              like_count: Math.max(0, prev.like_count + (prev.is_liked ? -1 : 1)),
            },
          }
        : old
    );
    try {
      const res = await api.post(`/api/nexus/news/${articleId}/like/`);
      queryClient.setQueryData(['nexus-article-detail', articleId, displayLang], (old: any) =>
        old ? { ...old, interactions: { ...old.interactions, ...res.data } } : old
      );
      queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
    } catch {
      queryClient.setQueryData(['nexus-article-detail', articleId, displayLang], (old: any) =>
        old ? { ...old, interactions: { ...old.interactions, ...prev } } : old
      );
      toast.error('Could not update like.');
    }
  };

  const handleRepost = async () => {
    if (!user) {
      toast.error('Please sign in to repost articles.');
      return;
    }
    const prev = { is_reposted: Boolean(interactions.is_reposted), repost_count: interactions.repost_count ?? 0 };
    queryClient.setQueryData(['nexus-article-detail', articleId, displayLang], (old: any) =>
      old
        ? {
            ...old,
            interactions: {
              ...old.interactions,
              is_reposted: !prev.is_reposted,
              repost_count: Math.max(0, prev.repost_count + (prev.is_reposted ? -1 : 1)),
            },
          }
        : old
    );
    try {
      const res = await api.post(`/api/nexus/news/${articleId}/repost/`);
      queryClient.setQueryData(['nexus-article-detail', articleId, displayLang], (old: any) =>
        old ? { ...old, interactions: { ...old.interactions, ...res.data } } : old
      );
      queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
      toast.success(res.data?.reposted ? 'Reposted with publisher attribution' : 'Removed repost');
    } catch {
      queryClient.setQueryData(['nexus-article-detail', articleId, displayLang], (old: any) =>
        old ? { ...old, interactions: { ...old.interactions, ...prev } } : old
      );
      toast.error('Could not update repost.');
    }
  };

  const handleBookmark = async () => {
    if (!user) {
      toast.error('Please sign in to bookmark stories.');
      return;
    }
    try {
      const res = await api.post(`/api/nexus/news/${articleId}/bookmark/`);
      queryClient.setQueryData(['nexus-article-detail', articleId, displayLang], (old: any) =>
        old
          ? {
              ...old,
              interactions: { ...old.interactions, is_bookmarked: Boolean(res.data?.bookmarked) },
            }
          : old
      );
      queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
      toast.success(res.data?.bookmarked ? 'Saved to your stories' : 'Removed from saved stories');
    } catch {
      toast.error('Could not update bookmark.');
    }
  };

  const handleShare = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : `/pulse/article/${articleId}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: article?.headline || 'NOVA AI Pulse', url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.success('NOVA article link copied!');
    } catch {
      toast.info(url);
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      toast.error('Please sign in to comment.');
      return;
    }
    if (!commentText.trim() || isPostingComment) return;
    setIsPostingComment(true);
    try {
      await api.post(`/api/nexus/news/${articleId}/comments/`, { content: commentText.trim() });
      setCommentText('');
      toast.success('Comment posted');
      refetchComments();
      refetchDetail();
      queryClient.invalidateQueries({ queryKey: ['nexus-article-discussion-summary', articleId] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not post comment.');
    } finally {
      setIsPostingComment(false);
    }
  };

  const handlePostReply = async (parentId: string) => {
    if (!user || !replyText.trim()) return;
    try {
      await api.post(`/api/nexus/news/comments/${parentId}/reply/`, { content: replyText.trim() });
      setReplyingToId(null);
      setReplyText('');
      toast.success('Reply posted');
      refetchComments();
      refetchDetail();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not post reply.');
    }
  };

  const handleLikeComment = async (commentId: string) => {
    if (!user) {
      toast.error('Please sign in to like comments.');
      return;
    }
    try {
      await api.post(`/api/nexus/news/comments/${commentId}/like/`);
      refetchComments();
    } catch {
      toast.error('Could not update comment like.');
    }
  };

  const handleSaveEdit = async (commentId: string) => {
    if (!editText.trim()) return;
    try {
      await api.patch(`/api/nexus/news/comments/${commentId}/`, { content: editText.trim() });
      setEditingId(null);
      setEditText('');
      toast.success('Comment updated');
      refetchComments();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not update comment.');
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await api.delete(`/api/nexus/news/comments/${commentId}/`);
      toast.success('Comment deleted');
      refetchComments();
      refetchDetail();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not delete comment.');
    }
  };

  const handleReportComment = async (commentId: string) => {
    try {
      await api.post(`/api/nexus/news/comments/${commentId}/report/`, { reason: reportReason });
      setReportingId(null);
      toast.success('Comment reported to moderation team.');
    } catch {
      toast.error('Could not submit report.');
    }
  };

  const handleAskAI = async () => {
    const q = askQuestion.trim();
    if (!q || isAsking) return;
    setIsAsking(true);
    setAskError('');
    try {
      const res = await api.post(`/api/nexus/news/${articleId}/ask/`, {
        question: q,
        lang: displayLang,
        history: qaThread.slice(-4).map((item) => ({ question: item.question, answer: item.answer })),
      });
      const answerText = res.data?.answer || '';
      if (answerText) {
        setQaThread((prev) => [
          ...prev,
          {
            id: `${Date.now()}-${prev.length}`,
            question: q,
            answer: answerText,
            intent: res.data?.intent,
            sourceName: res.data?.source_name || article?.source_name,
            sourceUrl: res.data?.source_url || article?.source_url,
            relatedSourcesUsed: Array.isArray(res.data?.related_sources_used) ? res.data.related_sources_used : [],
            supportingSources: Array.isArray(res.data?.supporting_sources) ? res.data.supporting_sources : [],
          },
        ]);
        setAskQuestion('');
      }
    } catch {
      setAskError('NOVA AI could not answer right now. Please try again.');
      toast.error('NOVA AI could not answer right now.');
    } finally {
      setIsAsking(false);
    }
  };

  const handleCopyAnswer = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAnswerId(id);
      setTimeout(() => setCopiedAnswerId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      toast.error('Could not copy answer.');
    }
  };

  const renderComment = (c: NewsComment, isReply = false) => (
    <div
      key={c.id}
      className={`${isReply ? 'ml-8 pl-3 border-l border-border/70 pt-2' : 'p-4 border-b border-border/60'} space-y-2`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <AuthorAvatar author={c.author} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap text-xs">
              <span className="font-bold text-foreground truncate">{c.author.display_name}</span>
              {c.author.is_verified && <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0" />}
              <span className="text-muted-foreground truncate">@{c.author.username}</span>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground">
                {formatDistanceToNowStrict(new Date(c.created_at), { addSuffix: true })}
              </span>
            </div>
          </div>
        </div>
      </div>

      {editingId === c.id ? (
        <div className="space-y-2 pl-10">
          <textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            rows={2}
            maxLength={1000}
            className="w-full p-2.5 rounded-xl bg-secondary border border-border text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => handleSaveEdit(c.id)} className="rounded-full h-7 px-3 text-xs">
              Save
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setEditingId(null)}
              className="rounded-full h-7 px-3 text-xs"
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-foreground/95 pl-10 whitespace-pre-wrap break-words leading-relaxed">
          {renderWithMentions(c.content)}
        </p>
      )}

      <div className="flex items-center gap-3 pl-10 flex-wrap text-xs">
        <button
          type="button"
          onClick={() => handleLikeComment(c.id)}
          className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
            c.is_liked ? 'text-rose-400 font-semibold' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Heart className={`w-3.5 h-3.5 ${c.is_liked ? 'fill-current' : ''}`} />
          <span>{c.like_count}</span>
        </button>

        {!isReply && (
          <button
            type="button"
            onClick={() => {
              setReplyingToId(replyingToId === c.id ? null : c.id);
              setReplyText('');
            }}
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Reply{c.reply_count > 0 ? ` (${c.reply_count})` : ''}</span>
          </button>
        )}

        {c.is_owner ? (
          <>
            <button
              type="button"
              onClick={() => {
                setEditingId(c.id);
                setEditText(c.content);
              }}
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-primary cursor-pointer"
            >
              <Edit3 className="w-3 h-3" />
              Edit
            </button>
            <button
              type="button"
              onClick={() => handleDeleteComment(c.id)}
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-destructive cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Delete
            </button>
          </>
        ) : user ? (
          <button
            type="button"
            onClick={() => setReportingId(reportingId === c.id ? null : c.id)}
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-amber-400 cursor-pointer"
          >
            <Flag className="w-3 h-3" />
            Report
          </button>
        ) : null}
      </div>

      {reportingId === c.id && (
        <div className="ml-10 p-2.5 rounded-xl bg-secondary/40 border border-border flex items-center gap-2 flex-wrap">
          <select
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            aria-label="Report reason"
            className="h-7 px-2 rounded-lg bg-background border border-border text-xs text-foreground"
          >
            <option value="spam">Spam</option>
            <option value="harassment">Harassment</option>
            <option value="hate_speech">Hate Speech</option>
            <option value="misinformation">Misinformation</option>
            <option value="other">Other</option>
          </select>
          <Button size="sm" onClick={() => handleReportComment(c.id)} className="h-7 px-3 rounded-full text-xs">
            Submit Report
          </Button>
          <button
            type="button"
            onClick={() => setReportingId(null)}
            className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {replyingToId === c.id && (
        <div className="ml-10 flex items-center gap-2 pt-1">
          <input
            type="text"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handlePostReply(c.id);
            }}
            placeholder={`Reply to @${c.author.username}...`}
            className="flex-1 h-8 px-3 rounded-full bg-secondary border border-border text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
          <Button
            size="sm"
            disabled={!replyText.trim()}
            onClick={() => handlePostReply(c.id)}
            className="rounded-full h-8 px-3 text-xs"
          >
            Reply
          </Button>
        </div>
      )}

      {(c.replies || []).map((rep) => renderComment(rep, true))}
    </div>
  );

  return (
    <div className="min-h-screen bg-background pb-16">
      {/* Sticky Top Bar */}
      <header className="sticky top-0 z-20 bg-background/90 backdrop-blur-md border-b border-border/70">
        <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && window.history.length > 1) {
                  router.back();
                } else {
                  router.push('/pulse');
                }
              }}
              className="w-8 h-8 rounded-full bg-secondary/80 hover:bg-secondary flex items-center justify-center text-foreground cursor-pointer shrink-0 transition-colors"
              aria-label={t('pulse.back_to_pulse')}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <Link href="/pulse" className="text-sm font-semibold text-foreground hover:text-primary transition-colors truncate">
              {t('pulse.back_to_pulse')}
            </Link>
          </div>
        </div>
      </header>

      {detailLoading ? (
        <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-6 space-y-6 animate-pulse">
          <div className="h-4 w-48 bg-secondary rounded" />
          <div className="h-8 w-3/4 bg-secondary rounded" />
          <div className="w-full aspect-video rounded-xl bg-secondary" />
          <div className="h-28 w-full bg-secondary/70 rounded-xl" />
        </div>
      ) : detailError || !article ? (
        <div className="max-w-[960px] mx-auto py-16 px-4 sm:px-6 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-destructive mx-auto" />
          <p className="text-sm font-bold text-foreground">Could not load this news article</p>
          <div className="flex items-center justify-center gap-2">
            <Button size="sm" variant="outline" onClick={() => refetchDetail()} className="rounded-full">
              {t('common.retry')}
            </Button>
            <Button size="sm" onClick={() => router.push('/pulse')} className="rounded-full">
              {t('pulse.back_to_pulse')}
            </Button>
          </div>
        </div>
      ) : (
        <main dir={dir} className="max-w-[960px] mx-auto px-4 sm:px-6 py-6 space-y-6">
          {/* Article Section */}
          <article className="space-y-6">
            {/* Article Header: Country · Category · Subcategory + Published Time -> Headline -> Badges */}
            <header className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                <div className="flex items-center gap-2 font-semibold text-primary uppercase tracking-wide">
                  <span>
                    {article.country_flag} {article.country_name}
                  </span>
                  <span className="text-muted-foreground">·</span>
                  <span>
                    {tCategory(article.category, article.topic || article.category)}
                    {article.subcategory ? ` · ${article.subcategory}` : ''}
                  </span>
                </div>
                <span className="text-muted-foreground text-xs">
                  Published {formatDistanceToNowStrict(new Date(article.published_at), { addSuffix: true })}
                </span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground leading-tight tracking-tight">
                {showOriginal && article.original_headline ? article.original_headline : article.headline}
              </h1>

              {((article.labels && article.labels.length > 0) || article.is_translated) && (
                <div className="flex items-center gap-2 flex-wrap">
                  {(article.labels || []).map((lbl) => (
                    <span
                      key={lbl}
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                        lbl === 'Breaking'
                          ? 'bg-red-500/15 text-red-400 border-red-500/30'
                          : lbl === 'Verified Sources'
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          : 'bg-secondary text-muted-foreground border-border/60'
                      }`}
                    >
                      {lbl}
                    </span>
                  ))}
                  {article.is_translated && (
                    <button
                      type="button"
                      onClick={() => setShowOriginal((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-primary/10 text-primary border border-primary/20 cursor-pointer"
                    >
                      <Languages className="w-3 h-3" />
                      {showOriginal ? 'View Translated' : 'View Original'}
                    </button>
                  )}
                </div>
              )}
            </header>

            {/* Featured 16:9 Visual or Sandboxed Video Player */}
            {article.video_embed_url ? (
              <div className="w-full aspect-video overflow-hidden rounded-xl border border-border/60 bg-black">
                <iframe
                  src={article.video_embed_url}
                  title={article.headline}
                  className="w-full h-full"
                  sandbox="allow-scripts allow-same-origin allow-presentation"
                  allow="encrypted-media; picture-in-picture"
                  allowFullScreen
                />
              </div>
            ) : (
              <div className="w-full aspect-video overflow-hidden rounded-xl border border-border/60 bg-secondary/40">
                <NovaNewsImage article={article} lazy={false} />
              </div>
            )}

            {/* Publisher & AI Summary */}
            <div className="p-4 sm:p-5 rounded-xl bg-secondary/35 border border-border/60 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <PublisherBadge sourceName={article.source_name} />
                  <span>{article.source_name}</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 text-[10px] font-semibold">
                  {t('pulse.ai_summary_by_nova')}
                </span>
              </div>
              <p className="text-[15px] sm:text-base text-foreground/95 leading-[1.65]">
                {(showOriginal && article.original_summary ? article.original_summary : article.nova_summary) ||
                  'Summary unavailable · Read original article for full details.'}
              </p>
              <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
                <a
                  href={withNovaUtm(article.source_url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {t('pulse.read_original')}
                </a>
                <button
                  type="button"
                  onClick={handleListen}
                  title={isSpeaking ? 'Stop listening' : 'Listen to article'}
                  aria-label={isSpeaking ? 'Stop listening' : 'Listen to article'}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    isSpeaking
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary/80 hover:bg-secondary text-muted-foreground hover:text-foreground border border-border/60'
                  }`}
                >
                  {isSpeaking ? <Square className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  <span>{isSpeaking ? 'Stop' : 'Listen'}</span>
                </button>
              </div>
            </div>

            {/* Article Hashtags */}
            {article.hashtags && article.hashtags.length > 0 && (
              <div className="flex flex-wrap items-center gap-2" aria-label="Article hashtags">
                {article.hashtags.map((tag) => {
                  const normalizedTag = tag.startsWith('#') ? tag : `#${tag}`;
                  return (
                    <Link
                      key={normalizedTag}
                      href={`/pulse?hashtag=${encodeURIComponent(normalizedTag)}`}
                      className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 transition-colors"
                    >
                      {normalizedTag}
                    </Link>
                  );
                })}
              </div>
            )}

            {/* Social Interaction Toolbar */}
            <div className="flex items-center justify-between gap-3 py-3 border-y border-border/70 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleLike}
                  aria-label="Like article"
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    interactions.is_liked
                      ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                      : 'bg-secondary/80 hover:bg-secondary text-foreground'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${interactions.is_liked ? 'fill-current' : ''}`} />
                  <span>{interactions.like_count ?? 0}</span>
                </button>

                <button
                  type="button"
                  onClick={() => commentInputRef.current?.focus()}
                  aria-label="Jump to comments"
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-secondary/80 hover:bg-secondary text-xs font-semibold text-foreground cursor-pointer transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{totalComments}</span>
                </button>

                <button
                  type="button"
                  onClick={handleRepost}
                  aria-label="Repost article"
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    interactions.is_reposted
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'bg-secondary/80 hover:bg-secondary text-foreground'
                  }`}
                >
                  <Repeat2 className="w-3.5 h-3.5" />
                  <span>{interactions.repost_count ?? 0}</span>
                </button>

                <button
                  type="button"
                  onClick={handleBookmark}
                  aria-label="Bookmark article"
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    interactions.is_bookmarked
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary/80 hover:bg-secondary text-foreground'
                  }`}
                >
                  <Bookmark className={`w-3.5 h-3.5 ${interactions.is_bookmarked ? 'fill-current' : ''}`} />
                  <span>{interactions.is_bookmarked ? 'Saved' : 'Bookmark'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleShare}
                  aria-label="Share article"
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-secondary/80 hover:bg-secondary text-xs font-semibold text-foreground cursor-pointer transition-colors"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share</span>
                </button>
              </div>

              <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Eye className="w-3.5 h-3.5" />
                {interactions.view_count ?? 0} views
                <span className="mx-0.5">·</span>
                <BarChart3 className="w-3.5 h-3.5 text-primary" />
                {interactions.engagement_rate_pct ?? 0}% eng.
              </span>
            </div>

            {/* Collapsible Context-Aware Ask NOVA AI */}
            <div className="rounded-xl bg-card border border-border/70 overflow-hidden">
              <button
                type="button"
                onClick={() => setAskOpen((v) => !v)}
                aria-expanded={askOpen}
                className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-secondary/30 transition-colors cursor-pointer"
              >
                <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  {t('pulse.ask_nova_title')}
                </span>
                <span className="w-6 h-6 rounded-full bg-secondary/80 flex items-center justify-center text-muted-foreground">
                  {askOpen ? <Minus className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                </span>
              </button>
              {askOpen && (
                <div className="px-4 pb-4 pt-3 space-y-3 border-t border-border/40">
                  {suggestedQuestions.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {t('pulse.suggested_questions')}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {suggestedQuestions.map((sq, idx) => (
                          <button
                            key={`${idx}-${sq}`}
                            type="button"
                            onClick={() => {
                              setAskQuestion(sq);
                              askInputRef.current?.focus();
                            }}
                            className="text-left px-3 py-1.5 rounded-xl bg-secondary/70 hover:bg-primary/15 border border-border/70 hover:border-primary/40 text-xs text-foreground/90 hover:text-foreground transition-colors cursor-pointer"
                          >
                            {sq}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      ref={askInputRef}
                      type="text"
                      value={askQuestion}
                      onChange={(e) => setAskQuestion(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAskAI();
                      }}
                      placeholder={t('pulse.ask_placeholder')}
                      className="flex-1 h-9 px-3.5 rounded-full bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                    />
                    <Button
                      size="sm"
                      disabled={isAsking || !askQuestion.trim()}
                      onClick={handleAskAI}
                      className="rounded-full h-9 px-4 text-xs gap-1.5 shrink-0"
                    >
                      {isAsking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      {t('pulse.ask_button')}
                    </Button>
                  </div>

                  {askError && (
                    <p className="text-xs text-destructive bg-destructive/10 border border-destructive/30 p-2.5 rounded-lg">
                      {askError}
                    </p>
                  )}

                  {qaThread.length > 0 && (
                    <div className="space-y-3 pt-1">
                      {qaThread.map((item) => (
                        <div key={item.id} className="space-y-2">
                          <div className="flex justify-end">
                            <p className="max-w-[85%] px-3 py-1.5 rounded-2xl bg-primary/15 border border-primary/25 text-xs text-foreground">
                              {item.question}
                            </p>
                          </div>
                          <div className="p-3 rounded-xl bg-secondary/40 border border-border/60 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-primary">
                                <Sparkles className="w-3 h-3" />
                                NOVA AI
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyAnswer(item.id, item.answer)}
                                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                              >
                                {copiedAnswerId === item.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-400" />
                                    <span className="text-emerald-400">{t('pulse.copied')}</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>{t('pulse.copy_answer')}</span>
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="text-xs text-foreground/95 leading-relaxed whitespace-pre-line">
                              {item.answer}
                            </p>
                            {item.supportingSources && item.supportingSources.length > 0 && (
                              <div className="pt-1.5 border-t border-border/40 space-y-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedRefsId((cur) => (cur === item.id ? null : item.id))
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                                >
                                  {expandedRefsId === item.id ? (
                                    <ChevronUp className="w-3 h-3" />
                                  ) : (
                                    <ChevronDown className="w-3 h-3" />
                                  )}
                                  <span>
                                    Supporting References ({item.supportingSources.length})
                                  </span>
                                </button>
                                {expandedRefsId === item.id && (
                                  <div className="space-y-1.5 pt-1">
                                    {item.supportingSources.map((ref, rIdx) => (
                                      <div
                                        key={`${item.id}-ref-${rIdx}`}
                                        className="p-2 rounded-lg bg-background/60 border border-border/50 space-y-1 text-[11px]"
                                      >
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                          <a
                                            href={ref.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="font-semibold text-primary hover:underline inline-flex items-center gap-1"
                                          >
                                            <ExternalLink className="w-2.5 h-2.5" />
                                            {ref.name}
                                          </a>
                                          <span className="px-1.5 py-0.5 rounded-full bg-secondary text-[10px] text-muted-foreground">
                                            {ref.source_type}
                                          </span>
                                        </div>
                                        <p className="text-muted-foreground leading-snug">{ref.excerpt}</p>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                            {item.sourceName && (
                              <div className="pt-1 border-t border-border/40 flex items-center justify-between gap-2 flex-wrap text-[11px] text-muted-foreground">
                                <span>
                                  {t('pulse.source_ref')}: <strong className="text-foreground/90">{item.sourceName}</strong>
                                  {item.relatedSourcesUsed && item.relatedSourcesUsed.length > 0
                                    ? ` · + ${item.relatedSourcesUsed.join(', ')}`
                                    : ''}
                                </span>
                                {item.sourceUrl && (
                                  <a
                                    href={withNovaUtm(item.sourceUrl)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-primary hover:underline inline-flex items-center gap-1"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    {t('pulse.read_original')}
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Related Coverage & Source Comparison (only when >= 2 distinct publishers and non-duplicate related articles exist) */}
            {(() => {
              const allSources: ArticleDetail[] = intelligence?.sources || [];
              const seenIds = new Set<string>();
              const relatedSources = allSources.filter((src: ArticleDetail) => {
                if (!src?.id || src.id === article.id || seenIds.has(src.id)) return false;
                seenIds.add(src.id);
                return true;
              });
              const distinctPublishers = new Set(
                allSources.map((s: ArticleDetail) => (s?.source_name || '').trim().toLowerCase()).filter(Boolean)
              );
              if (relatedSources.length === 0 || distinctPublishers.size < 2) {
                return null;
              }
              const earliestTimestamp = allSources.reduce((minTs, s) => {
                const ts = new Date(s.published_at).getTime();
                return Number.isFinite(ts) && ts < minTs ? ts : minTs;
              }, Infinity);

              return (
                <div className="p-4 rounded-xl bg-card border border-border/70 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h2 className="text-xs font-bold text-primary uppercase tracking-wide flex items-center gap-1.5">
                      <Newspaper className="w-3.5 h-3.5" />
                      Related Coverage
                    </h2>
                    <span className="text-[11px] text-muted-foreground">
                      {distinctPublishers.size} publishers
                    </span>
                  </div>

                  {intelligence?.event_summary && (
                    <p className="text-xs text-foreground/90 bg-secondary/40 p-2.5 rounded-lg leading-relaxed">
                      {intelligence.event_summary}
                    </p>
                  )}

                  {intelligence?.has_conflicts && (intelligence.conflicts || []).length > 0 && (
                    <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1">
                      <p className="text-[11px] font-bold text-amber-400">Conflicting Details Detected</p>
                      {intelligence.conflicts.map((cf: any, idx: number) => (
                        <p key={idx} className="text-[11px] text-foreground/90">
                          {cf.detail}
                        </p>
                      ))}
                    </div>
                  )}

                  {intelligence?.has_corrections && (intelligence.corrections || []).length > 0 && (
                    <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/30 space-y-1">
                      <p className="text-[11px] font-bold text-sky-400">Correction / Update Notice</p>
                      {intelligence.corrections.map((cr: any, idx: number) => (
                        <p key={idx} className="text-[11px] text-foreground/90">
                          {cr.source_name} ({cr.marker}): {cr.headline}
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    {relatedSources.map((src: ArticleDetail) => {
                      const srcTs = new Date(src.published_at).getTime();
                      const isEarliest = Number.isFinite(srcTs) && srcTs === earliestTimestamp;
                      return (
                        <Link
                          key={src.id}
                          href={`/pulse/article/${src.id}`}
                          className="p-2.5 rounded-lg bg-secondary/30 hover:bg-secondary/50 border border-border/60 flex items-start gap-3 transition-colors group"
                        >
                          <div className="w-24 aspect-video rounded-md overflow-hidden border border-border/50 bg-secondary/50 shrink-0">
                            <NovaNewsImage article={src} compact />
                          </div>
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                              <PublisherBadge sourceName={src.source_name} />
                              <span className="font-semibold text-foreground">{src.source_name}</span>
                              <span className="text-muted-foreground">·</span>
                              <span className="text-muted-foreground">
                                {formatDistanceToNowStrict(new Date(src.published_at), { addSuffix: true })}
                              </span>
                              <span
                                className={`ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-medium ${
                                  isEarliest
                                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                    : 'bg-secondary text-muted-foreground'
                                }`}
                              >
                                {isEarliest ? 'Original reporting' : 'Additional coverage'}
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors leading-snug">
                              {src.headline}
                            </p>
                            {src.hashtags && src.hashtags.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {src.hashtags.slice(0, 3).map((tag) => {
                                  const normalizedTag = tag.startsWith('#') ? tag : `#${tag}`;
                                  return (
                                    <span
                                      key={normalizedTag}
                                      className="text-[10px] font-medium text-primary/90"
                                    >
                                      {normalizedTag}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </article>

          {/* Comments & Discussion Section */}
          <section id="comments" className="pt-6 border-t border-border/70 divide-y divide-border/70">
            <div className="pb-4 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-sm font-extrabold text-foreground flex items-center gap-2">
                  <span>Discussion ({totalComments})</span>
                  {wsLive && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      Live
                    </span>
                  )}
                </h2>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { id: 'latest', label: 'Latest' },
                    { id: 'top', label: 'Top' },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setCommentSort(s.id as any)}
                      className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                        commentSort === s.id
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-secondary/70 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                  <div className="relative flex items-center">
                    <select
                      aria-label="More discussion sort options"
                      value={['most_liked', 'following', 'replies'].includes(commentSort) ? commentSort : ''}
                      onChange={(e) => {
                        if (e.target.value) setCommentSort(e.target.value as any);
                      }}
                      className={`h-6.5 pl-2.5 pr-6 rounded-full text-[11px] font-medium border cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/50 ${
                        ['most_liked', 'following', 'replies'].includes(commentSort)
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-secondary/70 text-muted-foreground border-border/60 hover:text-foreground'
                      }`}
                    >
                      <option value="" disabled>
                        More
                      </option>
                      <option value="most_liked">Most Liked</option>
                      <option value="following">Following</option>
                      <option value="replies">Replies</option>
                    </select>
                  </div>
                </div>
              </div>

              {discussionSummary && discussionSummary.comment_sample_size > 0 && (
                <div className="p-3 rounded-xl bg-primary/5 border border-primary/25 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-primary flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      AI Discussion Summary
                    </p>
                    <span className="text-[10px] text-muted-foreground">
                      {discussionSummary.participant_count} participant
                      {discussionSummary.participant_count === 1 ? '' : 's'} ·{' '}
                      {discussionSummary.comment_sample_size} comment
                      {discussionSummary.comment_sample_size === 1 ? '' : 's'}
                    </span>
                  </div>
                  <p className="text-xs text-foreground/90 leading-relaxed">{discussionSummary.summary}</p>
                  <p className="text-[10px] text-muted-foreground italic">{discussionSummary.disclaimer}</p>
                </div>
              )}

              {user ? (
                <form onSubmit={handlePostComment} className="space-y-2">
                  <textarea
                    ref={commentInputRef}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Share your perspective on this story..."
                    rows={3}
                    maxLength={1000}
                    className="w-full p-3 rounded-xl bg-secondary/70 border border-border/70 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground">{commentText.length}/1000</span>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!commentText.trim() || isPostingComment}
                      className="rounded-full px-4 gap-1.5"
                    >
                      {isPostingComment ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      Post Comment
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="p-3 rounded-xl bg-secondary/40 border border-border text-xs text-muted-foreground">
                  Sign in to like, repost, bookmark, or join the discussion.
                </div>
              )}
            </div>

            {commentsLoading ? (
              <div className="p-4 space-y-3 animate-pulse">
                <div className="h-4 w-1/3 bg-secondary rounded" />
                <div className="h-4 w-3/4 bg-secondary/70 rounded" />
              </div>
            ) : comments.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-muted-foreground">
                No comments yet. Be the first to start the discussion!
              </div>
            ) : (
              <div>
                {comments.map((c) => renderComment(c))}
                {hasNextPage && (
                  <div className="p-4 text-center">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => fetchNextPage()}
                      disabled={isFetchingNextPage}
                      className="rounded-full"
                    >
                      {isFetchingNextPage ? 'Loading...' : 'Load more comments'}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </section>
        </main>
      )}
    </div>
  );
}
