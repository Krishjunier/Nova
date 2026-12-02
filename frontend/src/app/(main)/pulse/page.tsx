'use client';

import React, { useState, useEffect, useRef } from 'react';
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
} from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/EmptyState';

type PulseTab = 'global' | 'breaking' | 'trending' | 'briefing' | 'saved' | 'intelligence';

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
  country: string;
  country_name: string;
  country_flag: string;
  region: string;
  category: string;
  subcategory: string;
  topic: string;
  language: string;
  labels: string[];
  also_reported_by: string[];
  corroboration_count: number;
  is_breaking: boolean;
  is_trending: boolean;
  aggregated_by: string;
  published_at: string;
  is_bookmarked: boolean;
}

export default function NexusPulsePage() {
  const queryClient = useQueryClient();
  const { user, setUser } = useAuthStore();

  const [activeTab, setActiveTab] = useState<PulseTab>('global');
  const [displayLang, setDisplayLang] = useState<string>('en');
  const [viewOriginalIds, setViewOriginalIds] = useState<Record<string, boolean>>({});
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedCountry, setSelectedCountry] = useState('all');
  const [selectedRegion, setSelectedRegion] = useState('all');
  const [selectedLanguage, setSelectedLanguage] = useState('all');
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
      queryClient.invalidateQueries({ queryKey: ['nexus-news-briefing'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news-meta'] });
    } catch {
      toast.error('Failed to refresh global news providers.');
    } finally {
      setIsIngesting(false);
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
    try {
      await navigator.clipboard.writeText(article.source_url);
      toast.success('Original article link copied!');
    } catch {
      toast.info(article.source_url);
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
            <div className="relative flex items-center">
              <Languages className="w-3.5 h-3.5 text-primary absolute left-2.5 pointer-events-none" />
              <select
                aria-label="Preferred display language"
                value={displayLang}
                onChange={(e) => handleDisplayLanguageChange(e.target.value)}
                className="h-8 pl-8 pr-3 rounded-full bg-secondary/80 border border-border/70 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 cursor-pointer"
              >
                {(languages.length > 0 ? languages : [{ code: 'en', name: 'English' }]).map((l: any) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>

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
            { id: 'breaking', label: 'Breaking News', icon: Zap },
            { id: 'trending', label: 'Trending', icon: TrendingUp },
            { id: 'briefing', label: 'AI Daily Briefing', icon: Sparkles },
            { id: 'saved', label: 'Saved Stories', icon: Bookmark },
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

            <select
              aria-label="Filter by country"
              value={selectedCountry}
              onChange={(e) => setSelectedCountry(e.target.value)}
              className="h-9 px-3 rounded-full bg-secondary/70 border border-border/60 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            >
              <option value="all">All Countries</option>
              {countries.map((c: any) => (
                <option key={c.code} value={c.code}>
                  {c.flag} {c.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by language"
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value)}
              className="h-9 px-3 rounded-full bg-secondary/70 border border-border/60 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            >
              <option value="all">All Languages</option>
              {languages.map((l: any) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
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
                  { label: 'Countries Covered', value: healthData.countries_covered ?? 0 },
                  { label: 'Supported Languages', value: healthData.supported_languages_count ?? 12 },
                  { label: 'Translated Languages', value: healthData.languages_count ?? 0 },
                  { label: 'Breaking Stories', value: healthData.breaking_stories_detected ?? 0 },
                  { label: 'Duplicates Removed', value: healthData.duplicates_removed ?? 0 },
                  {
                    label: 'Avg News Freshness',
                    value: `${healthData.avg_freshness_minutes ?? 0} min`,
                  },
                  {
                    label: 'Translation Success Rate',
                    value: `${healthData.translation_metrics?.success_rate_pct ?? 100}%`,
                  },
                  {
                    label: 'Translation Failure Rate',
                    value: `${healthData.translation_metrics?.failure_rate_pct ?? 0}%`,
                  },
                  {
                    label: 'Avg Translation Latency',
                    value: `${healthData.translation_metrics?.avg_latency_ms ?? 0} ms`,
                  },
                  {
                    label: 'Daily Tokens / Cost',
                    value: `${healthData.translation_metrics?.daily_tokens ?? 0} ($${healthData.translation_metrics?.daily_cost_usd ?? 0})`,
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
            <EmptyState
              icon={Globe}
              title={activeTab === 'saved' ? 'No saved stories yet' : 'No matching stories'}
              description={
                activeTab === 'saved'
                  ? 'Bookmark any story from NEXUS AI Pulse to read it later.'
                  : 'Try clearing filters or refreshing the global wire.'
              }
            />
          ) : (
            <>
              <div className="divide-y divide-border/70">
                {articles.map((article) => (
                  <article key={article.id} className="p-4 hover:bg-secondary/20 transition-colors space-y-3">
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
                                onClick={() =>
                                  setViewOriginalIds((prev) => ({
                                    ...prev,
                                    [article.id]: !prev[article.id],
                                  }))
                                }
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
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            {displaySummary}
                          </p>
                        </div>
                      );
                    })()}

                    {/* Third-party Source Attribution */}
                    <div className="p-2.5 rounded-xl bg-secondary/40 border border-border/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="space-y-0.5">
                        <p className="text-foreground font-semibold">
                          Source:{' '}
                          <a
                            href={article.source_url}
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
                    <div className="flex items-center gap-2 flex-wrap pt-1">
                      <a
                        href={article.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-secondary hover:bg-secondary/80 text-xs font-medium text-foreground transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Read Original
                      </a>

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

                    {/* Inline Ask NOVA AI Q&A */}
                    {askArticleId === article.id && (
                      <div className="p-3 rounded-xl bg-card border border-primary/30 space-y-2.5 animate-in fade-in">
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
