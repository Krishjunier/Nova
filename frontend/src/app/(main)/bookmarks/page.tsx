'use client';

import React, { Suspense, useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { Bookmark, ExternalLink, Globe, Loader2, Newspaper, MessageSquare } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { useI18n } from '@/lib/i18n';
import { PostCard } from '@/components/post/PostCard';
import { EmptyState } from '@/components/common/EmptyState';
import { NovaNewsImage } from '@/components/pulse/NovaNewsImage';
import { Button } from '@/components/ui/button';

type SavedTab = 'posts' | 'news';

function withNovaUtm(rawUrl: string): string {
  if (!rawUrl) return '#';
  try {
    const u = new URL(rawUrl);
    if (!u.searchParams.has('utm_source')) {
      u.searchParams.set('utm_source', 'nova');
    }
    return u.toString();
  } catch {
    return rawUrl.includes('?') ? `${rawUrl}&utm_source=nova` : `${rawUrl}?utm_source=nova`;
  }
}

function BookmarksContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const { t, tCategory, lang, dir } = useI18n();

  const initialTab: SavedTab = searchParams.get('tab') === 'news' ? 'news' : 'posts';
  const [activeTab, setActiveTab] = useState<SavedTab>(initialTab);
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab === 'news' || paramTab === 'posts') {
      setActiveTab(paramTab);
    }
  }, [searchParams]);

  const handleTabChange = (tab: SavedTab) => {
    setActiveTab(tab);
    router.push(`/bookmarks?tab=${tab}`, { scroll: false });
  };

  // Independent Query 1: Saved Social Posts
  const {
    data: bookmarks,
    isLoading: postsLoading,
  } = useQuery({
    queryKey: ['bookmarks', 'posts', user?.id],
    queryFn: async () => {
      const res = await api.get('/api/interactions/bookmarks/');
      return res.data?.results || res.data || [];
    },
    enabled: !!user,
  });

  // Independent Query 2: Saved NEXUS AI PULSE News Articles (cursor-paginated)
  const {
    data: savedNewsData,
    isLoading: newsLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['bookmarks', 'news', user?.id, lang],
    initialPageParam: '',
    queryFn: async ({ pageParam }) => {
      const res = await api.get('/api/nexus/news/saved/', {
        params: {
          limit: 20,
          lang: lang || 'en',
          ...(pageParam ? { cursor: pageParam } : {}),
        },
      });
      return res.data;
    },
    getNextPageParam: (lastPage) => lastPage?.pagination?.next_cursor || undefined,
    enabled: !!user,
  });

  const savedArticles = savedNewsData?.pages?.flatMap((p) => p?.results || []) || [];

  const handleRemoveSavedNews = async (articleId: string) => {
    if (removingId === articleId) return;
    setRemovingId(articleId);
    try {
      const res = await api.post(`/api/nexus/news/${articleId}/bookmark/`);
      if (res.data?.bookmarked === false) {
        toast.success('Removed from saved news');
      } else {
        toast.success('Saved to your stories');
      }
      queryClient.invalidateQueries({ queryKey: ['bookmarks', 'news'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
    } catch {
      toast.error('Could not update saved article.');
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div dir={dir} className="min-h-screen bg-background pb-12">
      {/* Sticky Header + Two Independent Tabs */}
      <header className="sticky top-0 z-30 bg-background/90 backdrop-blur-md border-b border-border">
        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-foreground">
              {t('bookmarks.title')}
            </h1>
            {user?.username && (
              <p className="text-[11px] text-muted-foreground">@{user.username}</p>
            )}
          </div>
        </div>

        <nav aria-label="Saved Sections" className="grid grid-cols-2 border-t border-border/60 text-xs font-semibold">
          <button
            type="button"
            onClick={() => handleTabChange('posts')}
            className={`h-11 border-b-2 flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'posts'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/30'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>{t('bookmarks.tab_posts')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('news')}
            className={`h-11 border-b-2 flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'news'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/30'
            }`}
          >
            <Newspaper className="w-3.5 h-3.5 shrink-0" />
            <span>{t('bookmarks.tab_news')}</span>
          </button>
        </nav>
      </header>

      {!user ? (
        <EmptyState
          icon={Bookmark}
          title="Sign in to view saved items"
          description="Your saved posts and news articles are private to your NOVA account."
          actionLabel="Sign In"
          onAction={() => router.push('/login')}
        />
      ) : activeTab === 'posts' ? (
        postsLoading ? (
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
            title={t('bookmarks.posts_empty')}
            description="Bookmark social posts from your feed to revisit them here anytime."
            actionLabel={t('bookmarks.explore_posts')}
            onAction={() => router.push('/home')}
          />
        )
      ) : newsLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      ) : savedArticles.length > 0 ? (
        <div className="divide-y divide-border/70">
          {savedArticles.map((article: any) => (
            <article
              key={article.id}
              onClick={() => router.push(`/pulse/article/${article.id}`)}
              className="p-4 hover:bg-card/40 transition-colors cursor-pointer space-y-3"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold text-foreground truncate">
                    {article.source_name || 'Global Wire'}
                  </span>
                  {article.country_name && (
                    <span className="inline-flex items-center gap-1 truncate">
                      <span>{article.country_flag}</span>
                      <span>{article.country_name}</span>
                    </span>
                  )}
                  {article.category && (
                    <span className="px-2 py-0.5 rounded-full bg-secondary text-muted-foreground text-[10px] font-medium capitalize shrink-0">
                      {tCategory(article.category, article.category.replace(/_/g, ' '))}
                    </span>
                  )}
                </div>
                {article.published_at && (
                  <span className="shrink-0">
                    {formatDistanceToNowStrict(new Date(article.published_at), { addSuffix: true })}
                  </span>
                )}
              </div>

              <div className="flex gap-3.5 items-start">
                <div className="flex-1 min-w-0 space-y-1.5">
                  <h2 className="text-sm sm:text-base font-bold text-foreground leading-snug hover:text-primary transition-colors">
                    {article.headline}
                  </h2>
                  {article.nova_summary && (
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {article.nova_summary}
                    </p>
                  )}
                </div>

                <div className="w-24 h-20 sm:w-32 sm:h-24 rounded-xl overflow-hidden border border-border/60 bg-secondary/40 shrink-0">
                  <NovaNewsImage article={article} lazy />
                </div>
              </div>

              <div
                className="flex items-center justify-between gap-2 pt-1"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-2">
                  <Link
                    href={`/pulse/article/${article.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-secondary hover:bg-secondary/80 text-xs font-medium text-foreground transition-colors"
                  >
                    <Globe className="w-3.5 h-3.5 text-primary" />
                    <span>{t('bookmarks.open_story')}</span>
                  </Link>
                  {article.source_url && (
                    <a
                      href={withNovaUtm(article.source_url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-secondary hover:bg-secondary/80 text-xs font-medium text-foreground transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{t('pulse.read_original')}</span>
                    </a>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleRemoveSavedNews(article.id)}
                  disabled={removingId === article.id}
                  aria-label="Remove saved article"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <Bookmark className="w-3.5 h-3.5 fill-current" />
                  <span>{removingId === article.id ? '...' : t('bookmarks.saved_badge')}</span>
                </button>
              </div>
            </article>
          ))}

          {hasNextPage && (
            <div className="p-4 flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fetchNextPage()}
                disabled={isFetchingNextPage}
                className="rounded-full text-xs"
              >
                {isFetchingNextPage ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                    Loading...
                  </>
                ) : (
                  'Load More Saved News'
                )}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <EmptyState
          icon={Newspaper}
          title={t('bookmarks.news_empty')}
          description="Bookmark global news stories from NEXUS AI PULSE to read them here later."
          actionLabel={t('bookmarks.explore_pulse')}
          onAction={() => router.push('/pulse')}
        />
      )}
    </div>
  );
}

export default function BookmarksPage() {
  return (
    <Suspense fallback={<div className="p-8 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}>
      <BookmarksContent />
    </Suspense>
  );
}
