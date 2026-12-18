'use client';

import React, { Suspense, useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import {
  Globe,
  Zap,
  TrendingUp,
  Sparkles,
  Bookmark,
  RefreshCw,
  Search,
  ExternalLink,
  Share2,
  MessageSquare,
  Volume2,
  Square,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Send,
  X,
  Languages,
  Clock,
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  Layers,
  Newspaper,
  Heart,
  Repeat2,
  Hash,
  Trophy,
  CloudSun,
  PlayCircle,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/EmptyState';
import { NovaNewsImage } from '@/components/pulse/NovaNewsImage';
import { useI18n } from '@/lib/i18n';

type PulseTab =
  | 'global'
  | 'breaking'
  | 'trending'
  | 'sports'
  | 'football'
  | 'weather'
  | 'videos'
  | 'briefing'
  | 'saved';

interface NewsArticle {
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
  country: string;
  country_name: string;
  country_flag: string;
  region: string;
  category: string;
  subcategory: string;
  topic: string;
  language: string;
  labels: string[];
  hashtags?: string[];
  also_reported_by: string[];
  corroboration_count: number;
  is_breaking: boolean;
  is_trending: boolean;
  aggregated_by: string;
  published_at: string;
  is_bookmarked: boolean;
  like_count?: number;
  repost_count?: number;
  comment_count?: number;
  is_liked?: boolean;
  is_reposted?: boolean;
}

interface SearchableOption {
  value: string;
  label: string;
  searchText?: string;
  group?: string;
  badge?: string;
  hasCoverage?: boolean;
}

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

function SearchableSelect({
  ariaLabel,
  value,
  onChange,
  options,
  defaultOption,
  searchPlaceholder = 'Search...',
  icon,
  regions,
  className = '',
  align = 'left',
}: {
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchableOption[];
  defaultOption?: { value: string; label: string };
  searchPlaceholder?: string;
  icon?: React.ReactNode;
  regions?: string[];
  className?: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [regionFilter, setRegionFilter] = useState('all');
  const [highlighted, setHighlighted] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setHighlighted(0);
      requestAnimationFrame(() => searchRef.current?.focus());
    }
  }, [open]);

  const allItems: SearchableOption[] = [
    ...(defaultOption ? [{ value: defaultOption.value, label: defaultOption.label }] : []),
    ...options,
  ];

  const qLower = query.trim().toLowerCase();
  const filtered = allItems.filter((opt) => {
    if (defaultOption && opt.value === defaultOption.value) {
      return !qLower || opt.label.toLowerCase().includes(qLower);
    }
    if (regionFilter !== 'all' && opt.group && opt.group !== regionFilter) {
      return false;
    }
    if (!qLower) return true;
    const hay = `${opt.label} ${opt.value} ${opt.group || ''} ${opt.searchText || ''}`.toLowerCase();
    return hay.includes(qLower);
  });

  const selectedObj = allItems.find((o) => o.value === value);
  const displayLabel = selectedObj?.label || defaultOption?.label || value;

  const handleSelect = (val: string) => {
    onChange(val);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlighted((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlighted((prev) => (filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[highlighted]) {
      e.preventDefault();
      handleSelect(filtered[highlighted].value);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="h-9 w-full px-3 rounded-full bg-secondary/80 border border-border/70 text-xs font-medium text-foreground flex items-center justify-between gap-2 hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-primary/50 cursor-pointer transition-colors"
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          {icon}
          <span className="truncate">{displayLabel}</span>
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          onKeyDown={handleKeyDown}
          className={`absolute z-40 mt-1.5 w-72 sm:w-80 rounded-xl bg-card border border-border shadow-xl overflow-hidden animate-in fade-in ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="p-2 border-b border-border/70 space-y-2 bg-secondary/30">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlighted(0);
                }}
                placeholder={searchPlaceholder}
                className="w-full h-8 pl-8 pr-7 rounded-lg bg-background border border-border/70 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setHighlighted(0);
                    searchRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {regions && regions.length > 0 && (
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setRegionFilter('all');
                    setHighlighted(0);
                  }}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 cursor-pointer transition-colors ${
                    regionFilter === 'all'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary text-muted-foreground hover:text-foreground'
                  }`}
                >
                  All
                </button>
                {regions.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setRegionFilter(r);
                      setHighlighted(0);
                    }}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 cursor-pointer transition-colors ${
                      regionFilter === r
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-secondary text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                No matches found
              </div>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlighted;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlighted(idx)}
                    onClick={() => handleSelect(opt.value)}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-primary/15 text-primary font-semibold'
                        : isHighlighted
                        ? 'bg-secondary/70 text-foreground'
                        : 'text-foreground hover:bg-secondary/50'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0 truncate">
                      {opt.hasCoverage !== undefined && (
                        <span
                          title={opt.hasCoverage ? 'Published stories available' : 'No published stories yet'}
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            opt.hasCoverage ? 'bg-emerald-500' : 'bg-muted-foreground/30'
                          }`}
                        />
                      )}
                      <span className="truncate">{opt.label}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {opt.badge && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">
                          {opt.badge}
                        </span>
                      )}
                      {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function NexusPulseContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const { lang, dir, t, tCategory, tMatchStatus, tTransferStatus } = useI18n();

  const [activeTab, setActiveTab] = useState<PulseTab>('global');
  const [displayLang, setDisplayLang] = useState<string>(lang || 'en');
  const [viewOriginalIds, setViewOriginalIds] = useState<Record<string, boolean>>({});
  const [expandedDescIds, setExpandedDescIds] = useState<Record<string, boolean>>({});
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedCountry, setSelectedCountry] = useState('all');
  const [selectedRegion, setSelectedRegion] = useState('all');
  const [selectedLanguage, setSelectedLanguage] = useState('all');
  const [selectedHashtag, setSelectedHashtag] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const categoryScrollRef = useRef<HTMLDivElement>(null);
  const [canScrollCatsLeft, setCanScrollCatsLeft] = useState(false);
  const [canScrollCatsRight, setCanScrollCatsRight] = useState(false);

  useEffect(() => {
    const paramHashtag = searchParams?.get('hashtag');
    if (paramHashtag) {
      setSelectedHashtag(paramHashtag);
      setActiveTab('global');
    }
  }, [searchParams]);
  const [sportsSportFilter, setSportsSportFilter] = useState('all');
  const [footballCompFilter, setFootballCompFilter] = useState('eng.1');
  const [videoCatFilter, setVideoCatFilter] = useState('all');
  const [videoTypeFilter, setVideoTypeFilter] = useState('all');
  const [activeVideoEmbed, setActiveVideoEmbed] = useState<{
    title: string;
    embed_url: string;
    channel_name?: string;
    video_url?: string;
    copyright_tag?: string;
  } | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [isIngesting, setIsIngesting] = useState(false);

  // Sync preferred display language from centralized i18n / user's NOVA account settings
  useEffect(() => {
    setDisplayLang(lang);
  }, [lang]);

  // Audio briefing state
  const [isSpeaking, setIsSpeaking] = useState(false);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  const SPEECH_LANG_MAP: Record<string, string> = {
    en: 'en-US',
    ta: 'ta-IN',
    hi: 'hi-IN',
    te: 'te-IN',
    ja: 'ja-JP',
    fr: 'fr-FR',
    de: 'de-DE',
    es: 'es-ES',
    ar: 'ar-SA',
    pt: 'pt-BR',
    ko: 'ko-KR',
    zh: 'zh-CN',
  };

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const { data: meta } = useQuery({
    queryKey: ['nexus-news-meta'],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/meta/');
      return res.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const rawBrowserTz =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : 'Asia/Kolkata';
  const browserTz = rawBrowserTz === 'Asia/Calcutta' ? 'Asia/Kolkata' : rawBrowserTz;
  const userTz =
    user?.timezone && user.timezone !== 'UTC'
      ? user.timezone === 'Asia/Calcutta'
        ? 'Asia/Kolkata'
        : user.timezone
      : browserTz && browserTz !== 'UTC'
      ? browserTz
      : 'Asia/Kolkata';



  const { data: briefing, isLoading: briefingLoading } = useQuery({
    queryKey: ['nexus-news-briefing', displayLang, userTz],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/briefing/', {
        params: { lang: displayLang, tz: userTz },
      });
      return res.data;
    },
    enabled: activeTab === 'briefing',
  });

  const { data: sportsData, isLoading: sportsLoading } = useQuery({
    queryKey: ['nexus-news-sports', activeTab, sportsSportFilter, footballCompFilter, debouncedQ, displayLang],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/sports/', {
        params: {
          sport: activeTab === 'football' ? 'football' : sportsSportFilter,
          competition: activeTab === 'football' ? footballCompFilter : 'all',
          lang: displayLang,
          ...(debouncedQ ? { q: debouncedQ } : {}),
        },
      });
      return res.data;
    },
    enabled: activeTab === 'sports' || activeTab === 'football',
    staleTime: 60 * 1000,
  });

  const { data: weatherData, isLoading: weatherLoading } = useQuery({
    queryKey: ['nexus-news-weather', selectedRegion, displayLang],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/weather/', {
        params: {
          lang: displayLang,
          ...(selectedRegion !== 'all' ? { region: selectedRegion } : {}),
        },
      });
      return res.data;
    },
    enabled: activeTab === 'weather',
    staleTime: 5 * 60 * 1000,
  });

  const { data: videosData, isLoading: videosLoading } = useQuery({
    queryKey: ['nexus-news-videos', videoCatFilter, videoTypeFilter, debouncedQ],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/videos/', {
        params: {
          ...(videoCatFilter !== 'all' ? { category: videoCatFilter } : {}),
          ...(videoTypeFilter !== 'all' ? { video_type: videoTypeFilter } : {}),
          ...(debouncedQ ? { q: debouncedQ } : {}),
          limit: 24,
        },
      });
      return res.data;
    },
    enabled: activeTab === 'videos',
    staleTime: 2 * 60 * 1000,
  });

  const isFeedTab = activeTab === 'global' || activeTab === 'breaking' || activeTab === 'trending' || activeTab === 'saved';

  const {
    data: pagesData,
    isLoading,
    isError,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: [
      'nexus-news',
      activeTab,
      displayLang,
      selectedCategory,
      selectedCountry,
      selectedRegion,
      selectedLanguage,
      selectedHashtag,
      debouncedQ,
    ],
    queryFn: async ({ pageParam = '' }) => {
      if (activeTab === 'saved') {
        const res = await api.get('/api/nexus/news/saved/', {
          params: { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) },
        });
        return res.data;
      }
      const res = await api.get('/api/nexus/news/', {
        timeout: displayLang !== 'en' ? 25000 : 15000,
        params: {
          limit: 20,
          lang: displayLang,
          ...(pageParam ? { cursor: pageParam } : {}),
          ...(selectedCategory !== 'all' ? { category: selectedCategory } : {}),
          ...(selectedCountry !== 'all' ? { country: selectedCountry } : {}),
          ...(selectedRegion !== 'all' ? { region: selectedRegion } : {}),
          ...(selectedLanguage !== 'all' ? { language: selectedLanguage } : {}),
          ...(selectedHashtag ? { hashtag: selectedHashtag } : {}),
          ...(activeTab === 'breaking' ? { breaking: 'true' } : {}),
          ...(activeTab === 'trending' ? { trending: 'true' } : {}),
          ...(debouncedQ ? { q: debouncedQ } : {}),
        },
      });
      return res.data;
    },
    initialPageParam: '',
    getNextPageParam: (lastPage: any) =>
      lastPage?.pagination?.has_next ? lastPage.pagination.next_cursor : undefined,
    enabled: isFeedTab && (activeTab !== 'saved' || !!user),
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
  });

  // Refresh feed automatically when returning to the tab after >= 30s away
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
      } else if (document.visibilityState === 'visible' && hiddenAt > 0 && Date.now() - hiddenAt >= 30_000) {
        queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [queryClient]);

  // Deduplicate stories across cursor pages by ID
  const articles: NewsArticle[] = [];
  const seenIds = new Set<string>();
  (pagesData?.pages || []).forEach((page: any) => {
    (page?.results || []).forEach((item: NewsArticle) => {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        articles.push(item);
      }
    });
  });

  // Infinite scroll observer
  useEffect(() => {
    const el = loadMoreSentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchNextPage();
        }
      },
      { rootMargin: '200px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const handleIngestRefresh = async () => {
    setIsIngesting(true);
    try {
      const res = await api.post('/api/nexus/news/ingest/');
      toast.success(
        `Refreshed global wire: ${res.data?.ingested ?? 0} new stories (${res.data?.total_articles ?? 0} total)`
      );
      queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news-overview'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news-briefing'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news-meta'] });
    } catch {
      toast.error('Failed to refresh global news providers.');
    } finally {
      setIsIngesting(false);
    }
  };

  const _patchFeedArticle = (articleId: string, updater: (a: NewsArticle) => NewsArticle) => {
    queryClient.setQueriesData({ queryKey: ['nexus-news'] }, (old: any) => {
      if (!old?.pages) return old;
      return {
        ...old,
        pages: old.pages.map((p: any) => ({
          ...p,
          results: (p.results || []).map((a: NewsArticle) => (a.id === articleId ? updater(a) : a)),
        })),
      };
    });
  };

  const handleToggleLike = async (article: NewsArticle) => {
    if (!user) {
      toast.error('Please sign in to like stories.');
      return;
    }
    const prevLiked = Boolean(article.is_liked);
    const prevCount = article.like_count ?? 0;
    _patchFeedArticle(article.id, (a) => ({
      ...a,
      is_liked: !prevLiked,
      like_count: Math.max(0, prevCount + (prevLiked ? -1 : 1)),
    }));
    try {
      const res = await api.post(`/api/nexus/news/${article.id}/like/`);
      _patchFeedArticle(article.id, (a) => ({
        ...a,
        is_liked: Boolean(res.data?.is_liked),
        like_count: res.data?.like_count ?? a.like_count,
      }));
    } catch {
      _patchFeedArticle(article.id, (a) => ({ ...a, is_liked: prevLiked, like_count: prevCount }));
      toast.error('Could not update like.');
    }
  };

  const handleToggleRepost = async (article: NewsArticle) => {
    if (!user) {
      toast.error('Please sign in to repost stories.');
      return;
    }
    const prevReposted = Boolean(article.is_reposted);
    const prevCount = article.repost_count ?? 0;
    _patchFeedArticle(article.id, (a) => ({
      ...a,
      is_reposted: !prevReposted,
      repost_count: Math.max(0, prevCount + (prevReposted ? -1 : 1)),
    }));
    try {
      const res = await api.post(`/api/nexus/news/${article.id}/repost/`);
      _patchFeedArticle(article.id, (a) => ({
        ...a,
        is_reposted: Boolean(res.data?.is_reposted),
        repost_count: res.data?.repost_count ?? a.repost_count,
      }));
      toast.success(res.data?.reposted ? 'Reposted with publisher attribution' : 'Removed repost');
    } catch {
      _patchFeedArticle(article.id, (a) => ({ ...a, is_reposted: prevReposted, repost_count: prevCount }));
      toast.error('Could not update repost.');
    }
  };

  const handleBookmark = async (articleId: string) => {
    if (!user) {
      toast.error('Please sign in to save stories.');
      return;
    }
    const current = articles.find((a) => a.id === articleId);
    const prevBookmarked = !!current?.is_bookmarked;
    _patchFeedArticle(articleId, (a) => ({ ...a, is_bookmarked: !prevBookmarked }));
    try {
      const res = await api.post(`/api/nexus/news/${articleId}/bookmark/`);
      const bookmarked = !!res.data?.bookmarked;
      _patchFeedArticle(articleId, (a) => ({ ...a, is_bookmarked: bookmarked }));
      toast.success(bookmarked ? 'Saved to your stories' : 'Removed from saved stories');
      queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
      queryClient.invalidateQueries({ queryKey: ['bookmarks', 'news'] });
    } catch {
      _patchFeedArticle(articleId, (a) => ({ ...a, is_bookmarked: prevBookmarked }));
      toast.error('Could not update bookmark.');
    }
  };

  const handleShare = async (article: NewsArticle) => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/pulse/article/${article.id}`
        : `/pulse/article/${article.id}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: article.headline, url: shareUrl });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      toast.success('NOVA article link copied!');
    } catch {
      toast.info(shareUrl);
    }
  };

  const handleToggleAudioBriefing = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      toast.error('Audio briefing is not supported in this browser.');
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    if (!briefing?.audio_script) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(briefing.audio_script);
    utter.lang = SPEECH_LANG_MAP[displayLang] || displayLang || 'en-US';
    utter.rate = 1.0;
    utter.onend = () => setIsSpeaking(false);
    utter.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const categories = meta?.categories || [];

  const updateCategoryScrollState = () => {
    const el = categoryScrollRef.current;
    if (!el) return;
    setCanScrollCatsLeft(el.scrollLeft > 4);
    setCanScrollCatsRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    const id = requestAnimationFrame(updateCategoryScrollState);
    window.addEventListener('resize', updateCategoryScrollState);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('resize', updateCategoryScrollState);
    };
  }, [categories.length, activeTab, lang]);
  const countries = meta?.countries || [];
  const regions = meta?.regions || [];
  const languages = meta?.languages || [];
  const coverageSummary = meta?.coverage_summary;
  const publishedCountries = new Set<string>(coverageSummary?.published_countries || []);
  const originalArticleLangs = new Set<string>(coverageSummary?.original_article_languages || []);
  const translatedLangs = new Set<string>(coverageSummary?.translated_languages || []);

  const countryOptions: SearchableOption[] = countries.map((c: any) => ({
    value: c.code,
    label: `${c.flag} ${c.name}`,
    searchText: `${c.name} ${c.code} ${c.region}`,
    group: c.region,
    badge: c.code === 'GL' ? 'Global (Custom)' : publishedCountries.has(c.code) ? 'Live' : c.region,
    hasCoverage: c.code === 'GL' ? true : publishedCountries.has(c.code),
  }));

  const languageList = languages.length > 0 ? languages : [{ code: 'en', name: 'English' }];

  const languageFilterOptions: SearchableOption[] = languageList.map((l: any) => {
    const isOrig = originalArticleLangs.has(l.code);
    const isTrans = translatedLangs.has(l.code);
    return {
      value: l.code,
      label: l.name,
      searchText: `${l.name} ${l.code}`,
      badge: isTrans ? 'Translated' : isOrig ? 'Original' : '0 stories',
      hasCoverage: isTrans || isOrig,
    };
  });

  const hasActiveFilters =
    selectedCategory !== 'all' ||
    selectedCountry !== 'all' ||
    selectedRegion !== 'all' ||
    selectedLanguage !== 'all' ||
    selectedHashtag !== '' ||
    debouncedQ.trim() !== '';

  const clearAllFilters = () => {
    setSelectedCategory('all');
    setSelectedCountry('all');
    setSelectedRegion('all');
    setSelectedLanguage('all');
    setSelectedHashtag('');
    setSearchInput('');
    setDebouncedQ('');
  };

  return (
    <div dir={dir} className="min-h-screen bg-background pb-12 overflow-x-clip">
      {/* Sticky Header: Primary Navigation Tabs */}
      <header className="sticky top-0 z-20 bg-background/90 backdrop-blur-md border-b border-border">
        <nav
          aria-label="Pulse Sections"
          className="grid grid-cols-4 sm:flex sm:items-center text-xs font-semibold"
        >
          {[
            { id: 'global', label: t('pulse.tab.global'), icon: Globe },
            { id: 'breaking', label: t('pulse.tab.breaking'), icon: Zap },
            { id: 'trending', label: t('pulse.tab.trending'), icon: TrendingUp },
            { id: 'sports', label: t('pulse.tab.sports'), icon: Trophy },
            { id: 'football', label: t('pulse.tab.football'), icon: Trophy },
            { id: 'weather', label: t('pulse.tab.weather'), icon: CloudSun },
            { id: 'videos', label: t('pulse.tab.videos'), icon: PlayCircle },
          ].map((tabItem) => {
            const Icon = tabItem.icon;
            const active = activeTab === tabItem.id;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => setActiveTab(tabItem.id as PulseTab)}
                className={`h-10 sm:flex-1 sm:min-w-fit px-1.5 sm:px-2 border-b-2 flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'border-primary text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/30'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tabItem.label}</span>
              </button>
            );
          })}
        </nav>

        {/* YouTube-Style Single-Row Horizontal Category Navigation */}
        {(activeTab === 'global' || activeTab === 'breaking' || activeTab === 'trending') && (
          <div className="px-3 sm:px-4 border-t border-border/60 bg-background/80">
            {selectedHashtag && (
              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedHashtag('')}
                  className="h-7 px-3 rounded-full bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Hash className="w-3.5 h-3.5" />
                  {selectedHashtag.replace(/^#/, '')}
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="relative flex items-center">
              {canScrollCatsLeft && (
                <div className="hidden sm:flex items-center absolute left-0 top-0 bottom-0 z-10 bg-gradient-to-r from-background via-background/95 to-transparent pr-4">
                  <button
                    type="button"
                    aria-label="Scroll categories left"
                    onClick={() => categoryScrollRef.current?.scrollBy({ left: -240, behavior: 'smooth' })}
                    className="h-7 w-7 rounded-full bg-secondary hover:bg-secondary/90 border border-border/70 text-foreground flex items-center justify-center shadow-sm cursor-pointer transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div
                ref={categoryScrollRef}
                onScroll={updateCategoryScrollState}
                role="region"
                aria-label="News Categories"
                className="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar scroll-smooth py-2 w-full"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    setSelectedCategory('all');
                    e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                  }}
                  className={`h-8 px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    selectedCategory === 'all'
                      ? 'bg-primary text-primary-foreground shadow-xs shadow-primary/20'
                      : 'bg-secondary/75 text-muted-foreground hover:text-foreground hover:bg-secondary'
                  }`}
                >
                  {t('common.all')}
                </button>
                {categories.map((cat: any) => (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={(e) => {
                      setSelectedCategory(cat.slug);
                      e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                    }}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      selectedCategory === cat.slug
                        ? 'bg-primary text-primary-foreground shadow-xs shadow-primary/20'
                        : 'bg-secondary/75 text-muted-foreground hover:text-foreground hover:bg-secondary'
                    }`}
                  >
                    {tCategory(cat.slug, cat.name)}
                  </button>
                ))}
              </div>

              {canScrollCatsRight && (
                <div className="hidden sm:flex items-center absolute right-0 top-0 bottom-0 z-10 bg-gradient-to-l from-background via-background/95 to-transparent pl-4">
                  <button
                    type="button"
                    aria-label="Scroll categories right"
                    onClick={() => categoryScrollRef.current?.scrollBy({ left: 240, behavior: 'smooth' })}
                    className="h-7 w-7 rounded-full bg-secondary hover:bg-secondary/90 border border-border/70 text-foreground flex items-center justify-center shadow-sm cursor-pointer transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* AI Daily Briefing & Audio Briefing */}
      {activeTab === 'briefing' && (
        <div className="p-4 space-y-4">
          {briefingLoading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="w-7 h-7 animate-spin text-primary" />
            </div>
          ) : briefing ? (
            <div className="p-5 rounded-2xl bg-gradient-to-br from-primary/15 via-card to-card border border-primary/25 space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-primary" />
                    NOVA AI Global Daily Briefing
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Top {briefing.story_count} corroborated & high-importance stories from the common global pool
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={handleToggleAudioBriefing}
                  className="rounded-full gap-1.5 text-xs font-semibold"
                >
                  {isSpeaking ? (
                    <>
                      <Square className="w-3.5 h-3.5" />
                      Stop Audio Briefing
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5" />
                      Play Audio Briefing
                    </>
                  )}
                </Button>
              </div>

              <ul className="space-y-2.5">
                {(briefing.highlights || []).map((line: string, i: number) => (
                  <li
                    key={i}
                    className="p-3 rounded-xl bg-background/60 border border-border/60 text-xs text-foreground leading-relaxed"
                  >
                    {line}
                  </li>
                ))}
              </ul>

              {briefing.schedule && (
                <div className="pt-3 border-t border-border/60 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-background/50 border border-border/50 space-y-1.5">
                    <p className="font-semibold text-foreground flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-primary" />
                      Scheduled Briefings ({briefing.schedule.user_timezone})
                    </p>
                    {(briefing.schedule.scheduled_briefings || []).map((b: any) => (
                      <div key={b.edition} className="flex justify-between text-[11px] text-muted-foreground">
                        <span>{b.label}</span>
                        <span className="text-foreground font-medium">{b.local_time}</span>
                      </div>
                    ))}
                  </div>
                  <div className="p-3 rounded-xl bg-background/50 border border-border/50 space-y-1.5">
                    <p className="font-semibold text-foreground flex items-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5 text-primary" />
                      Continuous Publishing Cadence
                    </p>
                    {(briefing.schedule.continuous_intervals || []).map((c: any) => (
                      <div key={c.interval} className="flex justify-between text-[11px] text-muted-foreground">
                        <span>{c.activity}</span>
                        <span className="text-primary font-medium">{c.interval}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}


            </div>
          ) : null}
        </div>
      )}

      {/* Saved Stories auth prompt */}
      {activeTab === 'saved' && !user && (
        <EmptyState
          icon={Bookmark}
          title="Sign in to view Saved Stories"
          description="Your bookmarked global news stories are private to your NOVA account."
        />
      )}

      {/* Dedicated Sports & Football Intelligence Panel */}
      {(activeTab === 'sports' || activeTab === 'football') && (
        <section className="p-4 space-y-5 border-b border-border/60">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Trophy className="w-4 h-4 text-primary" />
                {activeTab === 'football' ? t('pulse.football.title') : t('pulse.sports.title')}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                {t('pulse.sports.subtitle')}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {activeTab === 'sports' ? (
                <select
                  aria-label="Filter sport"
                  value={sportsSportFilter}
                  onChange={(e) => setSportsSportFilter(e.target.value)}
                  className="bg-card border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
                >
                  <option value="all">{t('pulse.sports.all_sports')}</option>
                  <option value="football">{t('pulse.tab.football')}</option>
                  <option value="cricket">Cricket</option>
                  <option value="basketball">Basketball</option>
                  <option value="tennis">Tennis</option>
                  <option value="motorsport">Formula 1 & Motorsport</option>
                </select>
              ) : (
                <select
                  aria-label="Filter football competition"
                  value={footballCompFilter}
                  onChange={(e) => setFootballCompFilter(e.target.value)}
                  className="bg-card border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
                >
                  {(sportsData?.competitions || [])
                    .filter((c: any) => c.sport === 'football')
                    .map((c: any) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                </select>
              )}
            </div>
          </div>

          {sportsLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
            </div>
          ) : sportsData ? (
            <div className="space-y-5">
              {/* Live Matches */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-foreground flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                  {t('pulse.sports.live_now')} ({(sportsData.live_matches || []).length})
                </h3>
                {(sportsData.live_matches || []).length === 0 ? (
                  <p className="text-xs text-muted-foreground p-3 rounded-xl bg-card border border-border/60">
                    {t('pulse.sports.no_live')}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(sportsData.live_matches || []).map((m: any) => (
                      <div key={m.id} className="p-3 rounded-xl bg-card border border-red-500/30 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] font-bold text-red-400 uppercase">
                          <span>{m.competition_name}</span>
                          <span>{tMatchStatus(m.status)}</span>
                        </div>
                        <div className="flex items-center justify-between text-xs font-bold text-foreground">
                          <span className="truncate">{m.home_team}</span>
                          <span className="px-2 text-primary">
                            {m.home_score} - {m.away_score}
                          </span>
                          <span className="truncate text-right">{m.away_team}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Fixtures & Latest Results */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">
                    {t('pulse.sports.upcoming_fixtures')} ({(sportsData.fixtures || []).length})
                  </h3>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {(sportsData.fixtures || []).slice(0, 8).map((m: any) => (
                      <div key={m.id} className="p-2.5 rounded-xl bg-card border border-border/60 space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                          <span className="font-semibold text-primary">{m.competition_name}</span>
                          <span>{new Date(m.kickoff_at).toLocaleString()}</span>
                        </div>
                        <p className="text-xs font-semibold text-foreground">
                          {m.home_team} vs {m.away_team}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">
                    {t('pulse.sports.latest_results')} ({(sportsData.results || []).length})
                  </h3>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {(sportsData.results || []).slice(0, 8).map((m: any) => (
                      <div key={m.id} className="p-2.5 rounded-xl bg-card border border-border/60 space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                          <span className="font-semibold text-primary">{m.competition_name}</span>
                          <span>{m.status_detail || 'Full-Time'}</span>
                        </div>
                        <p className="text-xs font-semibold text-foreground">
                          {m.home_team} <span className="text-primary font-bold">{m.home_score} - {m.away_score}</span> {m.away_team}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Standings Table */}
              {(sportsData.standings || []).length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">
                    {t('pulse.sports.standings')} — {sportsData.standings[0]?.competition_name}
                  </h3>
                  <div className="overflow-x-auto rounded-xl border border-border/70 bg-card">
                    <table className="w-full text-xs">
                      <thead className="bg-secondary/60 text-[10px] uppercase text-muted-foreground">
                        <tr>
                          <th className="py-2 px-2.5 text-left">#</th>
                          <th className="py-2 px-2.5 text-left">{t('pulse.sports.club')}</th>
                          <th className="py-2 px-2 text-center">P</th>
                          <th className="py-2 px-2 text-center">W</th>
                          <th className="py-2 px-2 text-center">D</th>
                          <th className="py-2 px-2 text-center">L</th>
                          <th className="py-2 px-2 text-center">GD</th>
                          <th className="py-2 px-2.5 text-right">Pts</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {(sportsData.standings || []).map((row: any) => (
                          <tr key={`${row.competition_code}-${row.team_name}`} className="hover:bg-secondary/30">
                            <td className="py-1.5 px-2.5 font-semibold text-muted-foreground">{row.position}</td>
                            <td className="py-1.5 px-2.5 font-semibold text-foreground">{row.team_name}</td>
                            <td className="py-1.5 px-2 text-center">{row.played}</td>
                            <td className="py-1.5 px-2 text-center">{row.won}</td>
                            <td className="py-1.5 px-2 text-center">{row.drawn}</td>
                            <td className="py-1.5 px-2 text-center">{row.lost}</td>
                            <td className="py-1.5 px-2 text-center">{row.goal_difference}</td>
                            <td className="py-1.5 px-2.5 text-right font-bold text-primary">{row.points}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Transfer News with explicit verification status labels */}
              {(sportsData.transfer_news || []).length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">
                    {t('pulse.sports.transfers')}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(sportsData.transfer_news || []).map((tr: any) => (
                      <Link
                        key={tr.id}
                        href={`/pulse/article/${tr.id}`}
                        className="p-3 rounded-xl bg-card border border-border/70 hover:border-primary/40 space-y-1.5 block"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span className="px-2 py-0.5 rounded-full bg-primary/15 text-primary font-bold">
                            {tTransferStatus(tr.transfer_status)}
                          </span>
                          <span className="text-muted-foreground">{tr.source_name}</span>
                        </div>
                        <p className="text-xs font-bold text-foreground line-clamp-2">{tr.headline}</p>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* Verified Sports News */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">
                  {t('pulse.sports.latest_news')} ({(sportsData.sports_news || []).length})
                </h3>
                {(sportsData.sports_news || []).length === 0 ? (
                  <p className="text-xs text-muted-foreground p-3 rounded-xl bg-card border border-border/60">
                    No matching sports news articles yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(sportsData.sports_news || []).map((art: NewsArticle) => (
                      <Link
                        key={art.id}
                        href={`/pulse/article/${art.id}`}
                        className="rounded-xl bg-card border border-border/70 hover:border-primary/40 overflow-hidden block"
                      >
                        <div className="w-full aspect-video bg-secondary/40">
                          <NovaNewsImage article={art} />
                        </div>
                        <div className="p-3 space-y-1">
                          <p className="text-[10px] font-bold text-primary uppercase">
                            {art.subcategory} · {art.source_name}
                          </p>
                          <p className="text-xs font-bold text-foreground line-clamp-2">{art.headline}</p>
                          <p className="text-[11px] text-muted-foreground line-clamp-2">{art.nova_summary}</p>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </section>
      )}

      {/* Dedicated Weather Intelligence Panel */}
      {activeTab === 'weather' && (
        <section className="p-4 space-y-5 border-b border-border/60">
          <div>
            <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
              <CloudSun className="w-4 h-4 text-primary" />
              {t('pulse.weather.title')}
            </h2>
            <p className="text-[11px] text-muted-foreground">
              {t('pulse.weather.subtitle')}
            </p>
          </div>

          {weatherLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
            </div>
          ) : weatherData ? (
            <div className="space-y-4">
              {(weatherData.severe_alerts || []).length > 0 && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 space-y-1.5">
                  <p className="text-xs font-bold text-red-400 uppercase">Severe Weather Alerts</p>
                  {(weatherData.severe_alerts || []).map((a: any) => (
                    <p key={a.city} className="text-xs text-foreground">
                      • <strong>{a.city}:</strong> {a.alert_summary}
                    </p>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(weatherData.observations || []).map((w: any) => (
                  <div key={w.city} className="p-3.5 rounded-xl bg-card border border-border/70 space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold text-foreground">
                          {w.city}, {w.country}
                        </p>
                        <p className="text-[10px] text-muted-foreground">{w.condition}</p>
                      </div>
                      <span className="text-lg font-extrabold text-primary">{w.temperature_c}°C</span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                      <span>Humidity: {w.humidity_pct}%</span>
                      <span>Wind: {w.wind_kph} km/h</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground/80">
                      Observed: {new Date(w.observed_at).toLocaleString()} · {w.provider}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      )}

      {/* Dedicated Videos Discovery Panel */}
      {activeTab === 'videos' && (
        <section className="p-4 space-y-5 border-b border-border/60">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                <PlayCircle className="w-4 h-4 text-primary" />
                {t('pulse.videos.title')}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                {t('pulse.videos.subtitle')}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <select
                aria-label="Filter video category"
                value={videoCatFilter}
                onChange={(e) => setVideoCatFilter(e.target.value)}
                className="bg-card border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="all">{t('pulse.all_categories')}</option>
                {(videosData?.categories || ['world', 'sports', 'science', 'technology', 'business', 'environment', 'education', 'gaming', 'automotive']).map((cat: string) => (
                  <option key={cat} value={cat}>
                    {tCategory(cat)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter video type"
                value={videoTypeFilter}
                onChange={(e) => setVideoTypeFilter(e.target.value)}
                className="bg-card border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="all">{t('pulse.videos.all_types')}</option>
                {(videosData?.video_types || []).map((vt: string) => (
                  <option key={vt} value={vt}>
                    {vt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {activeVideoEmbed && (
            <div className="rounded-xl overflow-hidden border border-primary/40 bg-black space-y-2">
              <div className="flex items-center justify-between px-3 py-2 bg-card border-b border-border/60 gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground truncate">
                    {activeVideoEmbed.channel_name ? `${activeVideoEmbed.channel_name} · ` : ''}
                    {activeVideoEmbed.title}
                  </p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {activeVideoEmbed.copyright_tag || `© ${activeVideoEmbed.channel_name || 'Official Publisher'} · All rights reserved`}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {activeVideoEmbed.video_url && (
                    <a
                      href={activeVideoEmbed.video_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-primary hover:underline flex items-center gap-1"
                    >
                      Source <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveVideoEmbed(null)}
                    className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
              <div className="w-full aspect-video">
                <iframe
                  src={activeVideoEmbed.embed_url}
                  title={activeVideoEmbed.title}
                  className="w-full h-full"
                  sandbox="allow-scripts allow-same-origin allow-presentation"
                  allow="encrypted-media; picture-in-picture"
                  allowFullScreen
                />
              </div>
            </div>
          )}

          {videosLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(videosData?.results || []).map((v: any) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setActiveVideoEmbed(v)}
                  className="text-left rounded-xl bg-card border border-border/70 hover:border-primary/40 overflow-hidden cursor-pointer group"
                >
                  <div className="relative w-full aspect-video bg-black">
                    <NovaNewsImage
                      article={{
                        id: v.id,
                        headline: v.title,
                        source_name: v.channel_name || 'NOVA Video',
                        category: v.category || 'world',
                        image_url: v.thumbnail_url,
                      }}
                    />
                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center group-hover:bg-black/15 transition-colors">
                      <div className="w-11 h-11 rounded-full bg-primary/90 text-primary-foreground flex items-center justify-center shadow-lg">
                        <Play className="w-5 h-5 ml-0.5" />
                      </div>
                    </div>
                  </div>
                  <div className="p-3 space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-primary font-bold uppercase">
                      <span>{v.channel_name} · {v.video_type}</span>
                      <span className="text-muted-foreground">
                        {formatDistanceToNowStrict(new Date(v.published_at), { addSuffix: true })}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-foreground line-clamp-2">{v.title}</p>
                    <p className="text-[10px] text-muted-foreground truncate pt-0.5">
                      {v.copyright_tag || `© ${v.channel_name || 'Official Source'} · Official Source`}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* News Feed Stream */}
      {isFeedTab && (activeTab !== 'saved' || !!user) && (
        <div>
          {isLoading ? (
            <div className="divide-y divide-border/60">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="p-4 space-y-3 animate-pulse">
                  <div className="h-3 w-48 bg-secondary rounded" />
                  <div className="h-4 w-5/6 bg-secondary rounded" />
                  <div className="h-3 w-full bg-secondary/70 rounded" />
                  <div className="h-3 w-2/3 bg-secondary/60 rounded" />
                </div>
              ))}
            </div>
          ) : isError ? (
            <div className="py-14 px-4 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-destructive mx-auto" />
              <p className="text-sm font-semibold">Failed to load global news</p>
              <p className="text-xs text-muted-foreground">
                {(error as any)?.message || 'Please try again.'}
              </p>
              <Button size="sm" variant="outline" onClick={() => refetch()} className="rounded-full">
                Retry
              </Button>
            </div>
          ) : articles.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-3">
              <EmptyState
                icon={Globe}
                title={activeTab === 'saved' ? 'No saved stories yet' : 'No matching stories'}
                description={
                  activeTab === 'saved'
                    ? 'Bookmark any story from NEXUS AI Pulse to read it later.'
                    : (() => {
                        const parts: string[] = [];
                        if (selectedCountry !== 'all') {
                          const cName = countries.find((c: any) => c.code === selectedCountry)?.name || selectedCountry;
                          parts.push(`No stories currently available for ${cName}.`);
                        }
                        if (selectedLanguage !== 'all') {
                          const lName = languageList.find((l: any) => l.code === selectedLanguage)?.name || selectedLanguage;
                          parts.push(`No original stories or completed translations available in ${lName}.`);
                        }
                        if (parts.length === 0 && hasActiveFilters) {
                          parts.push('No published stories currently match the active filters.');
                        }
                        if (coverageSummary?.last_successful_ingestion) {
                          parts.push(
                            `Last successful ingestion: ${formatDistanceToNowStrict(
                              new Date(coverageSummary.last_successful_ingestion),
                              { addSuffix: true }
                            )}.`
                          );
                        }
                        return parts.join(' ') || 'Try clearing filters or refreshing the global wire.';
                      })()
                }
              />
              {activeTab !== 'saved' && hasActiveFilters && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={clearAllFilters}
                  className="rounded-full gap-1.5"
                >
                  <X className="w-3.5 h-3.5" />
                  Clear all filters
                </Button>
              )}
            </div>
          ) : (
            <>
              {/* Global Breaking Timeline (Breaking tab) */}
              {activeTab === 'breaking' && articles.length > 0 && (
                <div className="p-4 border-b border-border/70 bg-red-500/5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-red-400 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5" />
                      Global Breaking Timeline
                    </h2>
                    <span className="text-[11px] text-muted-foreground">
                      {articles.length} chronological alert{articles.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="flex gap-2.5 overflow-x-auto pb-1">
                    {articles.slice(0, 8).map((b) => (
                      <a
                        key={`tl-${b.id}`}
                        href={`#pulse-article-${b.id}`}
                        className="min-w-[220px] max-w-[240px] p-2.5 rounded-xl bg-card border border-red-500/20 hover:border-red-500/40 transition-colors shrink-0 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
                          <span className="font-semibold text-foreground truncate">
                            {b.country_flag} {b.source_name}
                          </span>
                          <span className="shrink-0 text-red-400 font-medium">
                            {formatDistanceToNowStrict(new Date(b.published_at), { addSuffix: true })}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-foreground line-clamp-2 leading-snug">
                          {b.headline}
                        </p>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              <div className="divide-y divide-border/70">
                {articles.map((article) => (
                  <article
                    id={`pulse-article-${article.id}`}
                    key={article.id}
                    onClick={() => router.push(`/pulse/article/${article.id}`)}
                    className="px-3 py-4 sm:p-4 hover:bg-secondary/20 transition-colors cursor-pointer"
                  >
                    {/* 1. Article Visual (16:9 Genuine Publisher Image or NOVA Branded Fallback) */}
                    <div className="w-full aspect-video overflow-hidden rounded-xl border border-border/60 bg-secondary/40">
                      <NovaNewsImage article={article} />
                    </div>

                    {/* 2. Location and Category Metadata */}
                    <div className="mt-3 flex items-center gap-2 font-semibold text-primary uppercase tracking-wide text-[11px] flex-wrap">
                      <span>
                        {article.country_flag} {article.country_name}
                      </span>
                      <span className="text-muted-foreground">·</span>
                      <span>
                        {tCategory(article.category, article.topic || article.category)}
                        {article.subcategory ? ` · ${article.subcategory}` : ''}
                      </span>
                    </div>

                    {/* 3. Category & Trending/Breaking Badges */}
                    {((article.labels && article.labels.length > 0) || article.is_translated || article.translation_status === 'pending') && (
                      <div className="mt-2 flex items-center gap-2 flex-wrap">
                        {(article.labels || []).map((lbl) => (
                          <span
                            key={lbl}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              lbl === 'Breaking'
                                ? 'bg-red-500/15 text-red-400 border-red-500/30'
                                : lbl === 'Verified Sources'
                                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                : lbl === 'Trending'
                                ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                                : 'bg-secondary text-muted-foreground border-border/60'
                            }`}
                          >
                            {lbl === 'Verified Sources' && (
                              <CheckCircle2 className="w-2.5 h-2.5 inline mr-1 -mt-0.5" />
                            )}
                            {lbl}
                          </span>
                        ))}
                        {article.is_translated && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewOriginalIds((prev) => ({
                                ...prev,
                                [article.id]: !prev[article.id],
                              }));
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20 cursor-pointer"
                          >
                            <Languages className="w-2.5 h-2.5" />
                            {Boolean(viewOriginalIds[article.id]) ? t('pulse.view_translated') : t('pulse.view_original')}
                          </button>
                        )}
                        {article.translation_status === 'pending' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">
                            {t('pulse.translation_unavailable')} ({(article.original_language || 'en').toUpperCase()})
                          </span>
                        )}
                      </div>
                    )}

                    {/* 4. Headline, 5. Description, 6. Hashtags */}
                    {(() => {
                      const showOriginal = Boolean(viewOriginalIds[article.id]);
                      const displayHeadline =
                        showOriginal && article.original_headline
                          ? article.original_headline
                          : article.headline;
                      const displaySummary =
                        showOriginal && article.original_summary
                          ? article.original_summary
                          : article.nova_summary;
                      return (
                        <div className="mt-3">
                          <h2 className="text-[17px] sm:text-[19px] font-bold text-foreground leading-[1.35]">
                            {displayHeadline}
                          </h2>
                          <p className="mt-2 text-[14px] sm:text-[15px] text-foreground/85 leading-[1.6]">
                            {displaySummary || 'Summary unavailable · Read original article for full details.'}
                          </p>
                          {article.hashtags && article.hashtags.length > 0 && (
                            <div className="mt-2 flex items-center gap-2 flex-wrap">
                              {article.hashtags.map((tag) => (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedHashtag(tag);
                                  }}
                                  className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                                >
                                  {tag}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* 7. Publisher Attribution + Time (Left) & 8. NOVA AI Badge (Right) */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <div className="flex items-center gap-2 flex-wrap">
                        <a
                          href={withNovaUtm(article.source_url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 font-semibold text-foreground hover:text-primary hover:underline transition-colors"
                        >
                          <span>{article.source_name}</span>
                          <ExternalLink className="w-3 h-3 opacity-75" />
                        </a>
                        <span>·</span>
                        <span>
                          {formatDistanceToNowStrict(new Date(article.published_at), { addSuffix: true })}
                        </span>
                        {article.also_reported_by && article.also_reported_by.length > 0 && (
                          <>
                            <span>·</span>
                            <span>
                              +{article.also_reported_by.length} source{article.also_reported_by.length > 1 ? 's' : ''}
                            </span>
                          </>
                        )}
                      </div>
                      {Boolean(article.nova_summary?.trim()) && (
                        <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-medium text-[10px]">
                          {t('pulse.ai_summary_by_nova')}
                        </span>
                      )}
                    </div>

                    {/* 9. Action Bar */}
                    <div
                      className="mt-3 w-full grid grid-cols-5 gap-2 items-center pt-2.5 border-t border-border/40"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleLike(article)}
                        aria-label={`Like (${article.like_count ?? 0})`}
                        className={`justify-self-center inline-flex items-center justify-center gap-1 sm:gap-1.5 h-7 px-1.5 sm:px-2.5 max-w-full min-w-0 rounded-full text-[11px] sm:text-xs font-medium transition-colors cursor-pointer ${
                          article.is_liked
                            ? 'bg-primary/15 text-primary border border-primary/30'
                            : 'bg-secondary/80 hover:bg-secondary text-muted-foreground hover:text-foreground border border-transparent'
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 shrink-0 ${article.is_liked ? 'fill-current' : ''}`} />
                        <span>{article.like_count ?? 0}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => router.push(`/pulse/article/${article.id}#comments`)}
                        aria-label={`Comments (${article.comment_count ?? 0})`}
                        className="justify-self-center inline-flex items-center justify-center gap-1 sm:gap-1.5 h-7 px-1.5 sm:px-2.5 max-w-full min-w-0 rounded-full bg-secondary/80 hover:bg-secondary text-[11px] sm:text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer border border-transparent"
                      >
                        <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                        <span>{article.comment_count ?? 0}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleRepost(article)}
                        aria-label={`Repost (${article.repost_count ?? 0})`}
                        className={`justify-self-center inline-flex items-center justify-center gap-1 sm:gap-1.5 h-7 px-1.5 sm:px-2.5 max-w-full min-w-0 rounded-full text-[11px] sm:text-xs font-medium transition-colors cursor-pointer ${
                          article.is_reposted
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'bg-secondary/80 hover:bg-secondary text-muted-foreground hover:text-foreground border border-transparent'
                        }`}
                      >
                        <Repeat2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{article.repost_count ?? 0}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleBookmark(article.id)}
                        aria-label={article.is_bookmarked ? 'Saved' : 'Save'}
                        className={`justify-self-center inline-flex items-center justify-center gap-1 sm:gap-1.5 h-7 px-1.5 sm:px-2.5 max-w-full min-w-0 rounded-full text-[11px] sm:text-xs font-medium transition-colors cursor-pointer ${
                          article.is_bookmarked
                            ? 'bg-primary text-primary-foreground border border-primary'
                            : 'bg-secondary/80 hover:bg-secondary text-muted-foreground hover:text-foreground border border-transparent'
                        }`}
                      >
                        <Bookmark className={`w-3.5 h-3.5 shrink-0 ${article.is_bookmarked ? 'fill-current' : ''}`} />
                        <span className="truncate">{article.is_bookmarked ? 'Saved' : 'Save'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleShare(article)}
                        aria-label="Share"
                        className="justify-self-center inline-flex items-center justify-center gap-1 sm:gap-1.5 h-7 px-1.5 sm:px-2.5 max-w-full min-w-0 rounded-full bg-secondary/80 hover:bg-secondary text-[11px] sm:text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer border border-transparent"
                      >
                        <Share2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Share</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              {/* Infinite scroll sentinel & Load More */}
              <div ref={loadMoreSentinelRef} className="p-5 text-center border-t border-border/60">
                {hasNextPage ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => fetchNextPage()}
                    disabled={isFetchingNextPage}
                    className="rounded-full px-6"
                  >
                    {isFetchingNextPage ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />
                        Loading more stories...
                      </>
                    ) : (
                      'Load More'
                    )}
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    End of global feed · All stories attributed to original publishers
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function NexusPulsePage() {
  return (
    <Suspense fallback={<div className="p-8 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}>
      <NexusPulseContent />
    </Suspense>
  );
}
