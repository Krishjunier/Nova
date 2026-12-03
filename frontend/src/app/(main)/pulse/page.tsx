'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
} from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/EmptyState';
import { NovaNewsImage } from '@/components/pulse/NovaNewsImage';

type PulseTab =
  | 'global'
  | 'breaking'
  | 'trending'
  | 'sports'
  | 'football'
  | 'weather'
  | 'videos'
  | 'briefing'
  | 'saved'
  | 'intelligence';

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

export default function NexusPulsePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, setUser } = useAuthStore();

  const [activeTab, setActiveTab] = useState<PulseTab>('global');
  const [displayLang, setDisplayLang] = useState<string>('en');
  const [viewOriginalIds, setViewOriginalIds] = useState<Record<string, boolean>>({});
  const [expandedDescIds, setExpandedDescIds] = useState<Record<string, boolean>>({});
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedCountry, setSelectedCountry] = useState('all');
  const [selectedRegion, setSelectedRegion] = useState('all');
  const [selectedLanguage, setSelectedLanguage] = useState('all');
  const [selectedHashtag, setSelectedHashtag] = useState('');
  const [overviewExpanded, setOverviewExpanded] = useState(true);
  const [sportsSportFilter, setSportsSportFilter] = useState('all');
  const [footballCompFilter, setFootballCompFilter] = useState('eng.1');
  const [videoCatFilter, setVideoCatFilter] = useState('all');
  const [videoTypeFilter, setVideoTypeFilter] = useState('all');
  const [activeVideoEmbed, setActiveVideoEmbed] = useState<{ title: string; embed_url: string; channel_name?: string } | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [isIngesting, setIsIngesting] = useState(false);

  // Sync preferred display language from user's NOVA account settings
  useEffect(() => {
    if (user?.preferred_language) {
      setDisplayLang(user.preferred_language);
    }
  }, [user?.preferred_language]);

  // Ask NOVA AI state per article
  const [askArticleId, setAskArticleId] = useState<string | null>(null);
  const [askQuestion, setAskQuestion] = useState('');
  const [askAnswer, setAskAnswer] = useState<{ articleId: string; answer: string } | null>(null);
  const [isAsking, setIsAsking] = useState(false);

  // Audio briefing state (supports both Daily Briefing & individual "Listen in My Language")
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingArticleId, setSpeakingArticleId] = useState<string | null>(null);
  const [relatedArticleId, setRelatedArticleId] = useState<string | null>(null);
  const [relatedCache, setRelatedCache] = useState<Record<string, any>>({});
  const [isLoadingRelated, setIsLoadingRelated] = useState(false);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  const handleToggleRelatedCoverage = async (articleId: string) => {
    if (relatedArticleId === articleId) {
      setRelatedArticleId(null);
      return;
    }
    setRelatedArticleId(articleId);
    if (relatedCache[articleId]) return;
    setIsLoadingRelated(true);
    try {
      const res = await api.get(`/api/nexus/news/${articleId}/related/`, {
        params: { lang: displayLang },
      });
      setRelatedCache((prev) => ({ ...prev, [articleId]: res.data }));
    } catch {
      toast.error('Could not load related coverage');
    } finally {
      setIsLoadingRelated(false);
    }
  };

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

  const [selectedCountryDetail, setSelectedCountryDetail] = useState<any | null>(null);

  const { data: coverageData, isLoading: coverageLoading, refetch: refetchCoverage } = useQuery({
    queryKey: ['nexus-news-coverage'],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/coverage/');
      return res.data;
    },
    enabled: activeTab === 'intelligence',
  });

  const { data: healthData, isLoading: healthLoading, isError: healthForbidden, refetch: refetchHealth } = useQuery({
    queryKey: ['nexus-news-health'],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/health/');
      return res.data;
    },
    enabled: activeTab === 'briefing' || activeTab === 'intelligence',
    retry: false,
  });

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

  const { data: overviewData, isLoading: overviewLoading } = useQuery({
    queryKey: [
      'nexus-news-overview',
      displayLang,
      selectedCategory,
      selectedCountry,
      selectedLanguage,
    ],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/overview/', {
        params: {
          lang: displayLang,
          ...(selectedCategory !== 'all' ? { category: selectedCategory } : {}),
          ...(selectedCountry !== 'all' ? { country: selectedCountry } : {}),
          ...(selectedLanguage !== 'all' ? { language: selectedLanguage } : {}),
        },
      });
      return res.data;
    },
    enabled: activeTab === 'global',
    staleTime: 2 * 60 * 1000,
  });

  const { data: sportsData, isLoading: sportsLoading } = useQuery({
    queryKey: ['nexus-news-sports', activeTab, sportsSportFilter, footballCompFilter, debouncedQ],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/sports/', {
        params: {
          sport: activeTab === 'football' ? 'football' : sportsSportFilter,
          competition: activeTab === 'football' ? footballCompFilter : 'all',
          ...(debouncedQ ? { q: debouncedQ } : {}),
        },
      });
      return res.data;
    },
    enabled: activeTab === 'sports' || activeTab === 'football',
    staleTime: 60 * 1000,
  });

  const { data: weatherData, isLoading: weatherLoading } = useQuery({
    queryKey: ['nexus-news-weather', selectedRegion],
    queryFn: async () => {
      const res = await api.get('/api/nexus/news/weather/', {
        params: {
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
    retry: false,
  });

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
    try {
      const res = await api.post(`/api/nexus/news/${articleId}/bookmark/`);
      toast.success(res.data?.bookmarked ? 'Saved to your stories' : 'Removed from saved stories');
      queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
    } catch {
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

  const handleAskAI = async (articleId: string) => {
    if (!askQuestion.trim() || isAsking) return;
    setIsAsking(true);
    try {
      const res = await api.post(`/api/nexus/news/${articleId}/ask/`, {
        question: askQuestion.trim(),
        lang: displayLang,
      });
      setAskAnswer({ articleId, answer: res.data?.answer || '' });
    } catch {
      toast.error('NOVA AI could not answer right now.');
    } finally {
      setIsAsking(false);
    }
  };

  const handleDisplayLanguageChange = async (newLang: string) => {
    setDisplayLang(newLang);
    setViewOriginalIds({});
    if (user?.username) {
      try {
        const res = await api.patch(`/api/accounts/profile/${user.username}/`, {
          preferred_language: newLang,
          timezone: userTz,
        });
        setUser(res.data);
      } catch {}
    }
  };

  const handleToggleAudioBriefing = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      toast.error('Audio briefing is not supported in this browser.');
      return;
    }
    if (isSpeaking && !speakingArticleId) {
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
    setSpeakingArticleId(null);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const handleListenArticle = (article: NewsArticle, headlineText: string, summaryText: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      toast.error('Speech playback is not supported in this browser.');
      return;
    }
    if (isSpeaking && speakingArticleId === article.id) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      setSpeakingArticleId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(`${headlineText}. ${summaryText}`);
    const activeLang = viewOriginalIds[article.id]
      ? article.original_language || 'en'
      : article.display_language || displayLang;
    utter.lang = SPEECH_LANG_MAP[activeLang] || activeLang || 'en-US';
    utter.onend = () => {
      setIsSpeaking(false);
      setSpeakingArticleId(null);
    };
    utter.onerror = () => {
      setIsSpeaking(false);
      setSpeakingArticleId(null);
    };
    setSpeakingArticleId(article.id);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const categories = meta?.categories || [];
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

  const displayLanguageOptions: SearchableOption[] = languageList.map((l: any) => {
    const isOrig = originalArticleLangs.has(l.code);
    const isTrans = translatedLangs.has(l.code);
    return {
      value: l.code,
      label: l.name,
      searchText: `${l.name} ${l.code}`,
      badge: isTrans ? 'Translated' : isOrig ? 'Original' : 'On-demand AI',
      hasCoverage: isTrans || isOrig,
    };
  });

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
    <div className="min-h-screen bg-background pb-12">
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 bg-background/90 backdrop-blur-md border-b border-border">
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold text-foreground flex items-center gap-2 truncate">
                <span>NEXUS AI PULSE</span>
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              </h1>
              <p className="text-[11px] text-muted-foreground truncate">
                Common Global News Intelligence · Original Publisher Attribution
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <SearchableSelect
              ariaLabel="Preferred display language"
              value={displayLang}
              onChange={handleDisplayLanguageChange}
              options={displayLanguageOptions}
              searchPlaceholder="Search display language..."
              icon={<Languages className="w-3.5 h-3.5 text-primary shrink-0" />}
              align="right"
              className="w-40 sm:w-48"
            />

            <Button
              size="sm"
              variant="outline"
              onClick={handleIngestRefresh}
              disabled={isIngesting}
              className="rounded-full h-8 px-3.5 text-xs font-semibold gap-1.5 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isIngesting ? 'animate-spin' : ''}`} />
              <span>{isIngesting ? 'Refreshing...' : 'Refresh Wire'}</span>
            </Button>
          </div>
        </div>

        {/* Experience Tabs */}
        <div className="flex border-t border-border/60 text-xs font-semibold overflow-x-auto">
          {[
            { id: 'global', label: 'Global Overview', icon: Globe },
            { id: 'breaking', label: 'Breaking', icon: Zap },
            { id: 'trending', label: 'Trending', icon: TrendingUp },
            { id: 'sports', label: 'Sports', icon: Trophy },
            { id: 'football', label: 'Football', icon: Trophy },
            { id: 'weather', label: 'Weather', icon: CloudSun },
            { id: 'videos', label: 'Videos', icon: PlayCircle },
            { id: 'briefing', label: 'Briefing', icon: Sparkles },
            { id: 'saved', label: 'Saved', icon: Bookmark },
            { id: 'intelligence', label: 'Intelligence', icon: Activity },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as PulseTab)}
                className={`flex-1 min-w-[115px] py-2.5 px-2 border-b-2 flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'border-primary text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/30'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Filters (Global / Breaking / Trending) */}
      {(activeTab === 'global' || activeTab === 'breaking' || activeTab === 'trending') && (
        <div className="p-4 border-b border-border/70 space-y-3 bg-card/30">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search global headlines, publishers, topics..."
                className="w-full h-9 pl-9 pr-8 rounded-full bg-secondary/70 border border-border/60 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter by region"
              value={selectedRegion}
              onChange={(e) => setSelectedRegion(e.target.value)}
              className="h-9 px-3 rounded-full bg-secondary/70 border border-border/60 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            >
              <option value="all">All Regions</option>
              {regions.map((r: string) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            <SearchableSelect
              ariaLabel="Filter by country"
              value={selectedCountry}
              onChange={setSelectedCountry}
              options={countryOptions}
              defaultOption={{ value: 'all', label: 'All Countries' }}
              searchPlaceholder="Search 249 countries or ISO code..."
              icon={<Globe className="w-3.5 h-3.5 text-primary shrink-0" />}
              regions={regions.filter((r: string) => r !== 'Global')}
              className="w-full sm:w-52"
            />

            <SearchableSelect
              ariaLabel="Filter by language"
              value={selectedLanguage}
              onChange={setSelectedLanguage}
              options={languageFilterOptions}
              defaultOption={{ value: 'all', label: 'All Languages' }}
              searchPlaceholder="Search languages..."
              icon={<Languages className="w-3.5 h-3.5 text-primary shrink-0" />}
              className="w-full sm:w-48"
            />

            {selectedHashtag && (
              <button
                type="button"
                onClick={() => setSelectedHashtag('')}
                className="h-9 px-3 rounded-full bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Hash className="w-3.5 h-3.5" />
                {selectedHashtag.replace(/^#/, '')}
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="h-9 px-3 rounded-full bg-primary/15 text-primary hover:bg-primary/25 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                Clear filters
              </button>
            )}
          </div>

          {/* 20 Common Categories */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1 rounded-full text-xs font-medium shrink-0 transition-colors cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-secondary/70 text-muted-foreground hover:text-foreground'
              }`}
            >
              All
            </button>
            {categories.map((cat: any) => (
              <button
                key={cat.slug}
                type="button"
                onClick={() => setSelectedCategory(cat.slug)}
                className={`px-3 py-1 rounded-full text-xs font-medium shrink-0 transition-colors cursor-pointer ${
                  selectedCategory === cat.slug
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary/70 text-muted-foreground hover:text-foreground'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>
      )}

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

              {healthData && (
                <div className="p-3 rounded-xl bg-background/50 border border-border/50 text-[11px] flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                  <span>
                    Translation Success:{' '}
                    <strong className="text-emerald-400">
                      {healthData.translation_metrics?.success_rate_pct ?? 100}%
                    </strong>{' '}
                    · Cached: <strong className="text-foreground">{healthData.translation_metrics?.stored_translations ?? 0}</strong>{' '}
                    · Avg Latency: <strong className="text-foreground">{healthData.translation_metrics?.avg_latency_ms ?? 0} ms</strong>
                  </span>
                  <span>
                    Total Stories: <strong className="text-foreground">{healthData.total_articles ?? 0}</strong>
                  </span>
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}

      {/* Global News Intelligence Dashboard & Coverage Map */}
      {activeTab === 'intelligence' && (
        <div className="p-4 space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                <Activity className="w-4 h-4 text-primary" />
                Global Coverage &amp; Intelligence Dashboard
              </h2>
              <p className="text-xs text-muted-foreground">
                Geographic coverage map, language coverage, source diversity, category balance &amp; freshness
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                refetchCoverage();
                refetchHealth();
              }}
              className="rounded-full h-8 text-xs gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Metrics
            </Button>
          </div>

          {coverageLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : coverageData ? (
            <>
              {/* Interactive Global Coverage Map */}
              <div className="p-4 rounded-2xl bg-card border border-border/80 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wide flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-primary" />
                    Global Coverage Map ({coverageData.countries_covered_count ?? 0} Countries)
                  </h3>
                  <span className="text-[11px] text-muted-foreground">
                    Click any country marker to inspect stories, publishers &amp; freshness
                  </span>
                </div>

                {/* Stylized SVG World Map with clickable country pins */}
                <div className="relative w-full rounded-xl bg-background/80 border border-border/60 overflow-hidden p-2">
                  <svg viewBox="0 0 800 360" className="w-full h-auto max-h-[260px]" role="img" aria-label="Global news coverage map">
                    {/* Subtle continent silhouettes */}
                    <path d="M70,65 L210,55 L230,130 L175,175 L120,165 L85,120 Z" fill="rgba(108,71,255,0.08)" stroke="rgba(108,71,255,0.22)" strokeWidth="1" />
                    <path d="M185,190 L255,195 L275,270 L225,335 L195,295 L180,235 Z" fill="rgba(108,71,255,0.08)" stroke="rgba(108,71,255,0.22)" strokeWidth="1" />
                    <path d="M350,55 L465,50 L475,130 L355,135 L345,95 Z" fill="rgba(108,71,255,0.08)" stroke="rgba(108,71,255,0.22)" strokeWidth="1" />
                    <path d="M360,145 L455,145 L470,230 L420,305 L370,255 L350,195 Z" fill="rgba(108,71,255,0.08)" stroke="rgba(108,71,255,0.22)" strokeWidth="1" />
                    <path d="M475,55 L690,60 L710,175 L615,210 L510,185 L475,135 Z" fill="rgba(108,71,255,0.08)" stroke="rgba(108,71,255,0.22)" strokeWidth="1" />
                    <path d="M625,245 L725,240 L740,305 L645,315 Z" fill="rgba(108,71,255,0.08)" stroke="rgba(108,71,255,0.22)" strokeWidth="1" />

                    {(coverageData.countries || []).map((c: any) => {
                      const coords: Record<string, [number, number]> = {
                        US: [145, 115], CA: [150, 80], MX: [145, 150], BR: [240, 245], AR: [225, 305],
                        GB: [365, 85], DE: [405, 90], FR: [385, 102], IT: [410, 115], ES: [370, 115],
                        UA: [445, 92], CH: [398, 102], SE: [415, 68], NL: [392, 85], PL: [425, 88],
                        AE: [495, 155], SA: [475, 160], QA: [490, 155], IL: [458, 145], TR: [450, 122],
                        ZA: [425, 285], NG: [390, 195], KE: [450, 210], EG: [438, 155],
                        IN: [565, 162], CN: [625, 125], JP: [695, 120], KR: [670, 125], SG: [615, 200],
                        AU: [675, 275], NZ: [730, 300], GL: [400, 325],
                      };
                      const [cx, cy] = coords[c.code] || [400, 325];
                      const r = Math.min(14, 5 + Math.sqrt(c.story_count) * 2.2);
                      const isSel = selectedCountryDetail?.code === c.code;
                      return (
                        <g
                          key={c.code}
                          onClick={() => setSelectedCountryDetail(c)}
                          className="cursor-pointer"
                        >
                          <circle
                            cx={cx}
                            cy={cy}
                            r={r}
                            fill={isSel ? '#a855f7' : '#6C47FF'}
                            fillOpacity={isSel ? 0.95 : 0.75}
                            stroke="#ffffff"
                            strokeWidth={isSel ? 2 : 1}
                          />
                          <title>{`${c.flag} ${c.name}: ${c.story_count} stories`}</title>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Country selector pills */}
                <div className="flex flex-wrap gap-1.5">
                  {(coverageData.countries || []).map((c: any) => (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => setSelectedCountryDetail(c)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                        selectedCountryDetail?.code === c.code
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-secondary/60 text-foreground border-border/60 hover:bg-secondary'
                      }`}
                    >
                      {c.flag} {c.name} ({c.story_count})
                    </button>
                  ))}
                </div>

                {/* Selected Country Details */}
                {selectedCountryDetail && (
                  <div className="p-3.5 rounded-xl bg-secondary/40 border border-primary/30 space-y-2 text-xs animate-in fade-in">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-foreground">
                        {selectedCountryDetail.flag} {selectedCountryDetail.name} ({selectedCountryDetail.region})
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedCountryDetail(null)}
                        className="text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                      <div>
                        <span className="text-muted-foreground">Stories:</span>{' '}
                        <strong>{selectedCountryDetail.story_count}</strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Avg Freshness:</span>{' '}
                        <strong>{selectedCountryDetail.avg_freshness_minutes} min</strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Translation Coverage:</span>{' '}
                        <strong>{selectedCountryDetail.translation_coverage_pct}%</strong>
                      </div>
                    </div>
                    {selectedCountryDetail.latest_story && (
                      <p className="text-[11px] text-foreground">
                        <span className="text-muted-foreground">Latest:</span>{' '}
                        {selectedCountryDetail.latest_story.headline}{' '}
                        <span className="text-primary">({selectedCountryDetail.latest_story.source_name})</span>
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      Publishers: {(selectedCountryDetail.publishers || []).join(', ')} · Categories:{' '}
                      {(selectedCountryDetail.dominant_categories || []).join(', ')} · Languages:{' '}
                      {(selectedCountryDetail.original_languages || []).join(', ').toUpperCase()}
                    </p>
                  </div>
                )}
              </div>

              {/* Language Coverage, Source Diversity, Regional Freshness, Category Distribution */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-4 rounded-xl bg-card border border-border/70 space-y-2">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
                    Language Coverage
                  </h3>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Supported Languages</span>
                      <strong>{coverageData.language_coverage?.supported_languages_count ?? 12}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Languages with Translations</span>
                      <strong>{coverageData.language_coverage?.translated_languages_count ?? 0}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Translation Coverage</span>
                      <strong>{coverageData.language_coverage?.translation_coverage_pct ?? 0}%</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Original Source Languages</span>
                      <strong>
                        {(coverageData.language_coverage?.original_languages || ['en']).join(', ').toUpperCase()}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-card border border-border/70 space-y-2">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
                    Freshness by Region
                  </h3>
                  <div className="space-y-1.5 text-xs">
                    {(coverageData.region_freshness || []).map((r: any) => (
                      <div key={r.region} className="flex justify-between">
                        <span className="text-muted-foreground">
                          {r.region} ({r.story_count})
                        </span>
                        <strong>{r.avg_freshness_minutes} min avg</strong>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-card border border-border/70 space-y-2">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
                    Source Diversity ({coverageData.unique_publishers_count ?? 0} Publishers)
                  </h3>
                  <div className="space-y-1.5 text-xs">
                    {(coverageData.source_diversity || []).slice(0, 6).map((s: any) => (
                      <div key={s.source_name} className="flex justify-between">
                        <span className="text-foreground truncate">{s.source_name}</span>
                        <span className="text-muted-foreground">
                          {s.count} ({s.share_pct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-card border border-border/70 space-y-2">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
                    Category Distribution
                  </h3>
                  <div className="space-y-1.5 text-xs">
                    {(coverageData.category_distribution || []).slice(0, 6).map((c: any) => (
                      <div key={c.category} className="flex justify-between capitalize">
                        <span className="text-foreground">{c.category}</span>
                        <span className="text-muted-foreground">
                          {c.count} ({c.share_pct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {coverageData.visual_coverage && (
                  <div className="p-4 rounded-xl bg-card border border-border/70 space-y-2 sm:col-span-2">
                    <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
                      Visual Coverage
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      <div className="flex justify-between sm:block">
                        <span className="text-muted-foreground">Genuine Publisher Images</span>
                        <strong className="block text-foreground">
                          {coverageData.visual_coverage.genuine_image_count} / {coverageData.visual_coverage.total_articles} (
                          {coverageData.visual_coverage.genuine_image_coverage_pct}%)
                        </strong>
                      </div>
                      <div className="flex justify-between sm:block">
                        <span className="text-muted-foreground">NOVA Placeholders</span>
                        <strong className="block text-foreground">
                          {coverageData.visual_coverage.nova_placeholder_count}
                        </strong>
                      </div>
                      <div className="flex justify-between sm:block">
                        <span className="text-muted-foreground">Visual Coverage (incl. Fallback)</span>
                        <strong className="block text-emerald-400">
                          {coverageData.visual_coverage.visual_coverage_pct}%
                        </strong>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : null}

          {/* Admin-Only Operational Health Telemetry */}
          {healthLoading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
            </div>
          ) : healthForbidden ? (
            <div className="p-4 rounded-xl bg-card border border-border/70 text-xs text-muted-foreground text-center">
              Operational provider, quota, and Celery worker telemetry is restricted to NOVA administrators.
            </div>
          ) : healthData ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  { label: 'Total Articles Collected', value: healthData.total_articles ?? 0 },
                  { label: 'Published Last 24h', value: healthData.articles_today ?? 0 },
                  { label: 'Ingested Last Hour', value: healthData.articles_ingested_last_hour ?? 0 },
                  { label: 'Fresh (<= 15 min)', value: healthData.stories_within_15_min ?? 0 },
                  { label: 'Countries Covered', value: healthData.countries_covered ?? 0 },
                  { label: 'Supported Languages', value: healthData.supported_languages_count ?? 12 },
                  { label: 'Translated Languages', value: healthData.languages_count ?? 0 },
                  { label: 'Breaking Stories', value: healthData.breaking_stories_detected ?? 0 },
                  {
                    label: 'Duplicates Removed',
                    value: `${healthData.duplicates_removed ?? 0} (${healthData.duplicate_detection_rate_pct ?? 0}%)`,
                  },
                  {
                    label: 'Avg News Freshness',
                    value: `${healthData.avg_freshness_minutes ?? 0} min`,
                  },
                  {
                    label: 'Translation Success Rate',
                    value: `${healthData.translation_metrics?.success_rate_pct ?? 100}%`,
                  },
                  {
                    label: 'Translation Backlog',
                    value: healthData.translation_queue_backlog ?? 0,
                  },
                  {
                    label: 'Genuine Publisher Images',
                    value: `${healthData.genuine_image_count ?? 0} (${healthData.genuine_image_coverage_pct ?? 0}%)`,
                  },
                  {
                    label: 'NOVA Placeholders',
                    value: healthData.nova_placeholder_count ?? 0,
                  },
                  {
                    label: 'Visual Coverage',
                    value: `${healthData.visual_coverage_pct ?? 100}%`,
                  },
                  {
                    label: 'Broken Images Rejected',
                    value: healthData.broken_image_count ?? 0,
                  },
                  {
                    label: 'Image Extraction Rate',
                    value: `${healthData.image_extraction_success_rate_pct ?? 0}%`,
                  },
                  {
                    label: 'Pending Image Backfill',
                    value: healthData.pending_image_backfill_count ?? 0,
                  },
                  {
                    label: 'Valid Descriptions (35-75w)',
                    value: `${healthData.valid_descriptions_count ?? 0} (${healthData.description_coverage_pct ?? 0}%)`,
                  },
                  {
                    label: 'Valid Short Summaries',
                    value: `${healthData.valid_summaries_count ?? 0} (${healthData.summary_coverage_pct ?? 0}%)`,
                  },
                  {
                    label: 'Concise Publisher (<15w)',
                    value: healthData.concise_publisher_summaries_count ?? 0,
                  },
                  {
                    label: 'Unavailable Summaries',
                    value: healthData.unavailable_summaries_count ?? 0,
                  },
                  {
                    label: 'Usable Summary Coverage',
                    value: `${healthData.usable_summary_coverage_pct ?? healthData.summary_coverage_pct ?? 0}%`,
                  },
                  {
                    label: 'Avg Summary Length',
                    value: `${healthData.avg_summary_word_count ?? 0} words`,
                  },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="p-3 rounded-xl bg-card border border-border/70 space-y-1"
                  >
                    <p className="text-[11px] text-muted-foreground">{kpi.label}</p>
                    <p className="text-sm font-bold text-foreground">{kpi.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Provider Availability */}
                <div className="p-4 rounded-xl bg-card border border-border/70 space-y-2.5">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
                    Provider Availability
                  </h3>
                  <div className="space-y-1.5 text-xs">
                    {Object.entries(healthData.providers || {}).map(([name, info]: [string, any]) => (
                      <div key={name} className="flex items-center justify-between gap-2">
                        <span className="font-medium text-foreground capitalize">
                          {name.replace('_', ' ')}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            info.status === 'ok' || info.status === 'ready'
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                              : info.status === 'rate_limited'
                              ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                              : info.status === 'unconfigured'
                              ? 'bg-secondary text-muted-foreground border-border/60'
                              : 'bg-red-500/10 text-red-400 border-red-500/20'
                          }`}
                        >
                          {info.status || 'unknown'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Separated Celery Queues & Task Health */}
                <div className="p-4 rounded-xl bg-card border border-border/70 space-y-2.5">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
                    Celery Queues & Worker Health
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {(healthData.celery_queues || []).map((qName: string) => (
                      <span
                        key={qName}
                        className="px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 text-[11px] font-semibold"
                      >
                        {qName}
                      </span>
                    ))}
                  </div>
                  <div className="text-[11px] text-muted-foreground space-y-1 pt-1">
                    <p>
                      Celery Task Failures:{' '}
                      <strong className="text-foreground">{healthData.celery_task_failures ?? 0}</strong>
                    </p>
                    <p>
                      Quota Status:{' '}
                      <strong
                        className={
                          healthData.translation_metrics?.quota_status === 'cooldown'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }
                      >
                        {healthData.translation_metrics?.quota_status || 'ready'}
                      </strong>
                    </p>
                    <p>
                      Last Successful Ingestion:{' '}
                      <strong className="text-foreground">
                        {healthData.last_successful_ingestion
                          ? formatDistanceToNowStrict(new Date(healthData.last_successful_ingestion), {
                              addSuffix: true,
                            })
                          : 'On demand'}
                      </strong>
                    </p>
                  </div>
                </div>
              </div>
            </>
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

      {/* Global News Overview & Trending News Hashtags (Feature 1 & 2) */}
      {activeTab === 'global' && (
        <section className="p-4 border-b border-border/70 bg-gradient-to-b from-primary/5 via-card/40 to-background space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-extrabold text-foreground flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-primary" />
                  Global News Overview
                </h2>
                {overviewData?.ai_status && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary/15 text-primary border border-primary/25">
                    {overviewData.ai_status === 'gemini' ? 'AI Synthesis' : 'Grounded Summary'}
                  </span>
                )}
              </div>
              {overviewData?.generated_at && (
                <p className="text-[11px] text-muted-foreground">
                  Updated{' '}
                  {formatDistanceToNowStrict(new Date(overviewData.generated_at), { addSuffix: true })}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setOverviewExpanded((v) => !v)}
              className="px-3 py-1 rounded-full bg-secondary/80 hover:bg-secondary text-xs font-semibold text-foreground inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{overviewExpanded ? 'Collapse Overview' : 'Expand Overview'}</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${overviewExpanded ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {overviewLoading ? (
            <div className="space-y-2 animate-pulse">
              <div className="h-4 w-3/4 bg-secondary rounded" />
              <div className="h-16 w-full bg-secondary/70 rounded-xl" />
            </div>
          ) : overviewData ? (
            <>
              {/* News Statistics */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[
                  { label: 'Articles', value: overviewData.statistics?.total_articles ?? 0 },
                  { label: 'Last 24h', value: overviewData.statistics?.articles_today ?? 0 },
                  { label: 'Countries', value: overviewData.statistics?.countries_represented ?? 0 },
                  { label: 'Publishers', value: overviewData.statistics?.publishers_represented ?? 0 },
                  { label: 'Categories', value: overviewData.statistics?.categories_represented ?? 0 },
                  { label: 'Breaking', value: overviewData.statistics?.breaking_stories ?? 0 },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="p-2 rounded-xl bg-card/80 border border-border/60 text-center"
                  >
                    <p className="text-sm font-extrabold text-foreground">{stat.value}</p>
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wide">{stat.label}</p>
                  </div>
                ))}
              </div>

              {overviewExpanded && (
                <div className="space-y-4">
                  {/* Dailyhunt-style Today's Global News Digest & Breaking Overview */}
                  <div className="p-3.5 rounded-xl bg-card border border-primary/25 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-primary uppercase tracking-wide flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5" />
                        Today&apos;s Global News
                      </p>
                      <span className="text-[11px] text-muted-foreground">
                        {(overviewData.digest_items || []).length} quick highlights
                      </span>
                    </div>

                    {(overviewData.digest_items || []).length > 0 ? (
                      <ul className="space-y-2">
                        {(overviewData.digest_items || []).map((item: any) => (
                          <li key={item.article_id}>
                            <Link
                              href={`/pulse/article/${item.article_id}`}
                              className="flex items-start gap-2 p-2 rounded-lg hover:bg-secondary/50 transition-colors text-xs leading-snug group"
                            >
                              <span className="shrink-0 text-sm leading-none mt-0.5">{item.flag}</span>
                              <div className="min-w-0 flex-1">
                                <span className="font-bold text-foreground">{item.label}: </span>
                                <span className="text-foreground/90 group-hover:text-primary transition-colors">
                                  {item.highlight}
                                </span>
                                <span className="text-[10px] text-muted-foreground ml-1.5">
                                  — {item.source_name}
                                </span>
                              </div>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-muted-foreground">{overviewData.summary}</p>
                    )}

                    {overviewData.breaking_overview && (
                      <p className="text-[11px] text-red-400 bg-red-500/10 border border-red-500/20 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 shrink-0" />
                        <span>{overviewData.breaking_overview}</span>
                      </p>
                    )}
                  </div>

                  {/* Key Global Developments (5-10) */}
                  {(overviewData.key_developments || []).length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
                        Key Global Developments
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {(overviewData.key_developments || []).map((dev: any) => (
                          <Link
                            key={dev.cluster_id}
                            href={`/pulse/article/${dev.lead_article_id}`}
                            className="p-3 rounded-xl bg-card border border-border/70 hover:border-primary/40 transition-colors space-y-1.5 block"
                          >
                            <div className="flex items-center justify-between gap-2 text-[10px]">
                              <span className="font-bold text-primary uppercase">
                                {dev.category_name} · {(dev.regions || []).join(', ')}
                              </span>
                              <span className="text-muted-foreground shrink-0">
                                {dev.supporting_article_count} article{dev.supporting_article_count === 1 ? '' : 's'}
                              </span>
                            </div>
                            <p className="text-xs font-bold text-foreground line-clamp-2 leading-snug">
                              {dev.title}
                            </p>
                            <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                              {dev.explanation}
                            </p>
                            <p className="text-[10px] text-primary/90 truncate">
                              Sources: {(dev.publishers || []).map((p: any) => p.source_name).join(', ')}
                            </p>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Regional Highlights (strictly regions with real articles) */}
                  {(overviewData.regional_highlights || []).length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
                        Regional Highlights
                      </h3>
                      <div className="flex gap-2.5 overflow-x-auto pb-1">
                        {(overviewData.regional_highlights || []).map((rh: any) => (
                          <Link
                            key={rh.region}
                            href={`/pulse/article/${rh.lead_article_id}`}
                            className="min-w-[220px] max-w-[250px] p-2.5 rounded-xl bg-card border border-border/70 hover:border-primary/40 shrink-0 space-y-1 block"
                          >
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="font-bold text-primary uppercase">
                                {rh.country_flag} {rh.region}
                              </span>
                              <span className="text-muted-foreground">{rh.article_count} stories</span>
                            </div>
                            <p className="text-xs font-semibold text-foreground line-clamp-2 leading-snug">
                              {rh.headline}
                            </p>
                            <p className="text-[10px] text-muted-foreground truncate">{rh.source_name}</p>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Intelligent Trending News Hashtags */}
              {(overviewData.trending_hashtags || []).length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-foreground uppercase tracking-wide flex items-center gap-1.5">
                      <TrendingUp className="w-3.5 h-3.5 text-primary" />
                      Trending News Hashtags
                    </h3>
                    {selectedHashtag && (
                      <button
                        type="button"
                        onClick={() => setSelectedHashtag('')}
                        className="text-[11px] text-primary hover:underline cursor-pointer"
                      >
                        Clear hashtag
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(overviewData.trending_hashtags || []).map((tag: any) => {
                      const active = selectedHashtag === tag.hashtag;
                      return (
                        <button
                          key={tag.hashtag}
                          type="button"
                          onClick={() => setSelectedHashtag(active ? '' : tag.hashtag)}
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                            active
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-card hover:bg-secondary/80 text-foreground border-border/70'
                          }`}
                        >
                          <span>{tag.hashtag}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                              active ? 'bg-primary-foreground/20' : 'bg-secondary text-muted-foreground'
                            }`}
                          >
                            {tag.article_count} · {tag.category}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </section>
      )}

      {/* Dedicated Sports & Football Intelligence Panel */}
      {(activeTab === 'sports' || activeTab === 'football') && (
        <section className="p-4 space-y-5 border-b border-border/60">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Trophy className="w-4 h-4 text-primary" />
                {activeTab === 'football' ? 'NEXUS Football Intelligence' : 'NEXUS Sports Intelligence'}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Live scores, fixtures, results, league standings, transfers & verified sports news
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
                  <option value="all">All Sports</option>
                  <option value="football">Football</option>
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
                  Live Now ({(sportsData.live_matches || []).length})
                </h3>
                {(sportsData.live_matches || []).length === 0 ? (
                  <p className="text-xs text-muted-foreground p-3 rounded-xl bg-card border border-border/60">
                    No live matches at this moment. Showing upcoming fixtures, latest results, and verified sports news below.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(sportsData.live_matches || []).map((m: any) => (
                      <div key={m.id} className="p-3 rounded-xl bg-card border border-red-500/30 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] font-bold text-red-400 uppercase">
                          <span>{m.competition_name}</span>
                          <span>{m.status_detail || m.status}</span>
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
                    Upcoming Fixtures ({(sportsData.fixtures || []).length})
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
                    Latest Results ({(sportsData.results || []).length})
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
                    League Standings — {sportsData.standings[0]?.competition_name}
                  </h3>
                  <div className="overflow-x-auto rounded-xl border border-border/70 bg-card">
                    <table className="w-full text-xs">
                      <thead className="bg-secondary/60 text-[10px] uppercase text-muted-foreground">
                        <tr>
                          <th className="py-2 px-2.5 text-left">#</th>
                          <th className="py-2 px-2.5 text-left">Club</th>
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
                    Transfer Updates & Rumours
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(sportsData.transfer_news || []).map((t: any) => (
                      <Link
                        key={t.id}
                        href={`/pulse/article/${t.id}`}
                        className="p-3 rounded-xl bg-card border border-border/70 hover:border-primary/40 space-y-1.5 block"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span className="px-2 py-0.5 rounded-full bg-primary/15 text-primary font-bold">
                            {t.transfer_status}
                          </span>
                          <span className="text-muted-foreground">{t.source_name}</span>
                        </div>
                        <p className="text-xs font-bold text-foreground line-clamp-2">{t.headline}</p>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* Verified Sports News */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">
                  Latest Sports & Football News ({(sportsData.sports_news || []).length})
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
              Global Weather Intelligence
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Real-time meteorological observations, severe weather alerts & 5-day forecasts (Open-Meteo)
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
                NEXUS News & Sports Videos
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Verified publisher broadcasts, press conferences, highlights & science documentaries
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <select
                aria-label="Filter video category"
                value={videoCatFilter}
                onChange={(e) => setVideoCatFilter(e.target.value)}
                className="bg-card border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="all">All Categories</option>
                <option value="world">World News</option>
                <option value="sports">Sports & Football</option>
                <option value="science">Science & Space</option>
              </select>
              <select
                aria-label="Filter video type"
                value={videoTypeFilter}
                onChange={(e) => setVideoTypeFilter(e.target.value)}
                className="bg-card border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="all">All Types</option>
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
              <div className="flex items-center justify-between px-3 py-2 bg-card border-b border-border/60">
                <p className="text-xs font-bold text-foreground truncate">
                  {activeVideoEmbed.channel_name ? `${activeVideoEmbed.channel_name} · ` : ''}
                  {activeVideoEmbed.title}
                </p>
                <button
                  type="button"
                  onClick={() => setActiveVideoEmbed(null)}
                  className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Close
                </button>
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
                    className="p-4 hover:bg-secondary/20 transition-colors space-y-3 cursor-pointer"
                  >
                    {/* Article Visual (16:9 Genuine Publisher Image or NOVA Branded Fallback) */}
                    <div className="w-full aspect-video overflow-hidden rounded-xl border border-border/60 bg-secondary/40">
                      <NovaNewsImage article={article} />
                    </div>
                    {/* Country · Category · Timestamp */}
                    <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
                      <div className="flex items-center gap-2 font-semibold text-primary uppercase tracking-wide">
                        <span>
                          {article.country_flag} {article.country_name}
                        </span>
                        <span className="text-muted-foreground">·</span>
                        <span>
                          {article.topic || article.category} · {article.subcategory}
                        </span>
                      </div>
                      <span className="text-muted-foreground">
                        {formatDistanceToNowStrict(new Date(article.published_at), { addSuffix: true })}
                      </span>
                    </div>

                    {/* Labels */}
                    {article.labels && article.labels.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {article.labels.map((lbl) => (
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
                      </div>
                    )}

                    {/* Headline & NOVA AI Summary (with View Original toggle & translation status) */}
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
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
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
                                {showOriginal ? 'View Translated' : 'View Original'}
                              </button>
                            )}
                            {article.translation_status === 'pending' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">
                                Translation pending · Showing {article.original_language?.toUpperCase() || 'original'}
                              </span>
                            )}
                          </div>
                          <h2 className="text-[15px] font-bold text-foreground leading-snug">
                            {displayHeadline}
                          </h2>
                          <div className="space-y-1">
                            <p
                              className={`text-[13px] text-foreground/85 leading-relaxed ${
                                expandedDescIds[article.id] ? '' : 'line-clamp-4 sm:line-clamp-none'
                              }`}
                            >
                              {displaySummary || 'Summary unavailable · Read original article for full details.'}
                            </p>
                            {displaySummary && displaySummary.length > 220 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedDescIds((prev) => ({
                                    ...prev,
                                    [article.id]: !prev[article.id],
                                  }));
                                }}
                                className="sm:hidden text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                              >
                                {expandedDescIds[article.id] ? 'Show less' : 'Read more'}
                              </button>
                            )}
                          </div>
                          {article.hashtags && article.hashtags.length > 0 && (
                            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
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

                    {/* Third-party Source Attribution */}
                    <div className="p-2.5 rounded-xl bg-secondary/40 border border-border/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="space-y-0.5">
                        <p className="text-foreground font-semibold flex items-center gap-1.5 flex-wrap">
                          <PublisherBadge sourceName={article.source_name} />
                          <span>Source:</span>
                          <a
                            href={withNovaUtm(article.source_url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline"
                          >
                            {article.source_name}
                          </a>
                        </p>
                        {article.also_reported_by && article.also_reported_by.length > 0 && (
                          <p className="text-muted-foreground">
                            Also reported by: {article.also_reported_by.length} other publisher
                            {article.also_reported_by.length > 1 ? 's' : ''} (
                            {article.also_reported_by.slice(0, 3).join(', ')})
                          </p>
                        )}
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-medium text-[10px]">
                        AI Summary by NOVA
                      </span>
                    </div>

                    {/* Action Bar */}
                    <div
                      className="flex items-center gap-2 flex-wrap pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleLike(article)}
                        aria-label={`Like (${article.like_count ?? 0})`}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                          article.is_liked
                            ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                            : 'bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${article.is_liked ? 'fill-current' : ''}`} />
                        <span>{article.like_count ?? 0}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => router.push(`/pulse/article/${article.id}#comments`)}
                        aria-label={`Comments (${article.comment_count ?? 0})`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-secondary hover:bg-secondary/80 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{article.comment_count ?? 0}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleRepost(article)}
                        aria-label={`Repost (${article.repost_count ?? 0})`}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                          article.is_reposted
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <Repeat2 className="w-3.5 h-3.5" />
                        <span>{article.repost_count ?? 0}</span>
                      </button>

                      <a
                        href={withNovaUtm(article.source_url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-secondary hover:bg-secondary/80 text-xs font-medium text-foreground transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Read Original
                      </a>

                      <button
                        type="button"
                        onClick={() => handleToggleRelatedCoverage(article.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                          relatedArticleId === article.id
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-secondary hover:bg-secondary/80 text-foreground'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        Related Coverage
                        {article.corroboration_count > 1 && (
                          <span className="px-1.5 py-0.2 rounded-full bg-primary/20 text-[10px] font-bold">
                            {article.corroboration_count}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setAskArticleId(askArticleId === article.id ? null : article.id);
                          setAskQuestion('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/10 hover:bg-primary/20 text-xs font-medium text-primary transition-colors cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Ask NOVA AI
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleListenArticle(
                            article,
                            viewOriginalIds[article.id] && article.original_headline
                              ? article.original_headline
                              : article.headline,
                            viewOriginalIds[article.id] && article.original_summary
                              ? article.original_summary
                              : article.nova_summary
                          )
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                          isSpeaking && speakingArticleId === article.id
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-secondary hover:bg-secondary/80 text-foreground'
                        }`}
                      >
                        {isSpeaking && speakingArticleId === article.id ? (
                          <Square className="w-3.5 h-3.5" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                        {isSpeaking && speakingArticleId === article.id ? 'Stop' : 'Listen'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleBookmark(article.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                          article.is_bookmarked
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                        {article.is_bookmarked ? 'Saved' : 'Bookmark'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleShare(article)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-secondary hover:bg-secondary/80 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        Share
                      </button>
                    </div>

                    {/* Inline Related Coverage & Source Comparison */}
                    {relatedArticleId === article.id && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="p-3 rounded-xl bg-card border border-primary/30 space-y-2.5 animate-in fade-in"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                            <Newspaper className="w-3.5 h-3.5" />
                            Source Comparison &amp; AI Event Summary
                          </span>
                          <button
                            type="button"
                            onClick={() => setRelatedArticleId(null)}
                            className="text-muted-foreground hover:text-foreground cursor-pointer"
                            aria-label="Close related coverage"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {isLoadingRelated && !relatedCache[article.id] ? (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                            Comparing publisher coverage...
                          </div>
                        ) : relatedCache[article.id] ? (
                          <div className="space-y-2.5">
                            <p className="text-xs text-foreground/90 bg-secondary/40 p-2.5 rounded-lg leading-relaxed">
                              {relatedCache[article.id].event_summary}
                            </p>

                            {/* Conflicting Information Detection */}
                            {relatedCache[article.id].has_conflicts &&
                              (relatedCache[article.id].conflicts || []).length > 0 && (
                                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1">
                                  <p className="text-[11px] font-bold text-amber-400 flex items-center gap-1.5">
                                    <AlertCircle className="w-3.5 h-3.5" />
                                    Conflicting Details Detected Across Publishers
                                  </p>
                                  {(relatedCache[article.id].conflicts || []).map((cf: any, i: number) => (
                                    <p key={i} className="text-[11px] text-foreground/90">
                                      {cf.detail}
                                    </p>
                                  ))}
                                </div>
                              )}

                            {/* News Correction Tracking */}
                            {relatedCache[article.id].has_corrections &&
                              (relatedCache[article.id].corrections || []).length > 0 && (
                                <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/30 space-y-1">
                                  <p className="text-[11px] font-bold text-sky-400">
                                    Correction / Update Notice Tracked
                                  </p>
                                  {(relatedCache[article.id].corrections || []).map((cr: any, i: number) => (
                                    <p key={i} className="text-[11px] text-foreground/90">
                                      {cr.source_name} ({cr.marker}): {cr.headline}
                                    </p>
                                  ))}
                                </div>
                              )}

                            {/* Developing Story Timeline */}
                            {(relatedCache[article.id].timeline || []).length > 1 && (
                              <div className="p-2.5 rounded-lg bg-secondary/20 border border-border/60 space-y-1.5">
                                <p className="text-[11px] font-bold text-foreground uppercase tracking-wide flex items-center gap-1.5">
                                  <Clock className="w-3 h-3 text-primary" />
                                  Developing Story Timeline
                                </p>
                                <div className="space-y-1">
                                  {(relatedCache[article.id].timeline || []).map((step: any) => (
                                    <div
                                      key={`step-${step.article_id}`}
                                      className="flex items-start justify-between gap-2 text-[11px]"
                                    >
                                      <span className="text-foreground/90 truncate">
                                        {step.country_flag} <strong>{step.source_name}</strong>: {step.headline}
                                        {step.is_correction && (
                                          <span className="ml-1 text-sky-400 font-semibold">[Correction]</span>
                                        )}
                                      </span>
                                      <span className="text-muted-foreground shrink-0">
                                        {formatDistanceToNowStrict(new Date(step.published_at), { addSuffix: true })}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            <div className="space-y-2">
                              {(relatedCache[article.id].sources || []).map((src: NewsArticle) => (
                                <div
                                  key={src.id}
                                  className="p-2.5 rounded-lg bg-secondary/30 border border-border/60 flex items-start justify-between gap-3"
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
                                        {src.country_flag}{' '}
                                        {formatDistanceToNowStrict(new Date(src.published_at), { addSuffix: true })}
                                      </span>
                                    </div>
                                    <p className="text-xs font-semibold text-foreground leading-snug">
                                      {src.headline}
                                    </p>
                                  </div>
                                  <a
                                    href={withNovaUtm(src.source_url)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2.5 py-1 rounded-full bg-secondary hover:bg-secondary/80 text-[11px] font-medium text-primary shrink-0 inline-flex items-center gap-1"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    Read
                                  </a>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    )}

                    {/* Inline Ask NOVA AI Q&A */}
                    {askArticleId === article.id && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="p-3 rounded-xl bg-card border border-primary/30 space-y-2.5 animate-in fade-in"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={askQuestion}
                            onChange={(e) => setAskQuestion(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleAskAI(article.id);
                            }}
                            placeholder={`Ask NOVA AI about "${article.headline.slice(0, 40)}..."`}
                            className="flex-1 h-8 px-3 rounded-full bg-secondary border border-border text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                          />
                          <Button
                            size="sm"
                            disabled={isAsking || !askQuestion.trim()}
                            onClick={() => handleAskAI(article.id)}
                            className="rounded-full h-8 px-3 text-xs gap-1"
                          >
                            {isAsking ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5" />
                            )}
                            Ask
                          </Button>
                        </div>
                        {askAnswer && askAnswer.articleId === article.id && (
                          <p className="text-xs text-foreground/90 leading-relaxed bg-secondary/40 p-2.5 rounded-lg">
                            {askAnswer.answer}
                          </p>
                        )}
                      </div>
                    )}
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
