'use client';

import React, { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Search as SearchIcon,
  Loader2,
  X,
  Clock,
  TrendingUp,
  Flame,
  BadgeCheck,
  Image as ImageIcon,
  UserPlus,
  Hash,
} from 'lucide-react';
import { useSearch } from '@/hooks/useSearch';
import { PostCard } from '@/components/post/PostCard';
import { UserAvatar } from '@/components/user/UserAvatar';
import { FollowButton } from '@/components/user/FollowButton';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/common/EmptyState';
import { useI18n } from '@/lib/i18n';

function SearchContent() {
  const router = useRouter();
  const { t } = useI18n();
  const searchParams = useSearchParams();
  const initialQ = searchParams.get('q') || '';
  const initialType = searchParams.get('type') || 'top';

  const {
    query,
    setQuery,
    searchType,
    setSearchType,
    verifiedOnly,
    setVerifiedOnly,
    hasMediaOnly,
    setHasMediaOnly,
    data,
    isLoading,
    history,
    trending,
    suggestions,
    deleteHistoryItem,
    clearHistory,
  } = useSearch(initialQ, initialType);

  const tabs = [
    { id: 'top', label: t('search.top') },
    { id: 'latest', label: t('search.latest') },
    { id: 'people', label: t('search.people') },
    { id: 'media', label: t('search.media') },
    { id: 'hashtags', label: t('search.hashtags') },
  ];

  const handleSelectQuery = (text: string, type = 'top') => {
    setQuery(text);
    setSearchType(type);
  };

  const hasUsers = data?.users && data.users.length > 0;
  const hasPosts = data?.posts && data.posts.length > 0;
  const hasHashtags = data?.hashtags && data.hashtags.length > 0;
  const hasAnyResults = hasUsers || hasPosts || hasHashtags;

  return (
    <div className="pb-16 min-h-screen">
      {/* Search Header */}
      <div className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border p-3 space-y-3">
        <div className="relative flex items-center">
          <SearchIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('search.placeholder')}
            className="pl-10 pr-9 rounded-full bg-secondary/50 border-border text-sm"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Tabs */}
        <div className="flex border-b border-border/60 -mx-3 px-3">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setSearchType(tab.id)}
              className={`flex-1 py-2 text-xs font-semibold text-center border-b-2 transition-colors ${
                searchType === tab.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Filter Badges / Modifiers */}
        <div className="flex items-center gap-2 pt-1 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setVerifiedOnly(!verifiedOnly)}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors border ${
              verifiedOnly
                ? 'bg-primary/10 border-primary text-primary'
                : 'bg-secondary/40 border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            <BadgeCheck className="w-3.5 h-3.5" />
            <span>Verified only</span>
          </button>
          <button
            onClick={() => setHasMediaOnly(!hasMediaOnly)}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors border ${
              hasMediaOnly
                ? 'bg-primary/10 border-primary text-primary'
                : 'bg-secondary/40 border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Media only</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-7 h-7 animate-spin text-primary" />
        </div>
      ) : !query.trim() ? (
        <div className="divide-y divide-border/60">
          {/* Recent Searches */}
          {history.length > 0 && (
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-muted-foreground" />
                  <h2 className="text-sm font-bold text-foreground">Recent searches</h2>
                </div>
                <button
                  onClick={clearHistory}
                  className="text-xs text-primary hover:underline font-medium"
                >
                  Clear all
                </button>
              </div>
              <div className="space-y-1.5">
                {history.map((item: any) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl hover:bg-secondary/50 group transition-colors"
                  >
                    <button
                      onClick={() => handleSelectQuery(item.query)}
                      className="flex items-center gap-2.5 text-left flex-1 min-w-0"
                    >
                      <Clock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span className="text-sm text-foreground truncate">{item.query}</span>
                    </button>
                    <button
                      onClick={() => deleteHistoryItem(item.id)}
                      className="p-1 rounded-full opacity-60 group-hover:opacity-100 hover:bg-secondary text-muted-foreground hover:text-foreground transition-all"
                      aria-label="Remove search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Trending Topics */}
          {trending.length > 0 && (
            <div className="p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-orange-500" />
                <h2 className="text-sm font-bold text-foreground">Trends for you</h2>
              </div>
              <div className="space-y-2">
                {trending.map((topic: any) => (
                  <button
                    key={topic.name}
                    onClick={() => handleSelectQuery(topic.hashtag, 'top')}
                    className="w-full text-left p-3 rounded-xl hover:bg-secondary/40 transition-colors flex items-center justify-between group"
                  >
                    <div>
                      <p className="text-[11px] text-muted-foreground font-medium">{topic.category}</p>
                      <p className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                        {topic.hashtag}
                      </p>
                      <p className="text-xs text-muted-foreground">{topic.posts_count_formatted}</p>
                    </div>
                    <TrendingUp className="w-4 h-4 text-muted-foreground/50 group-hover:text-primary transition-colors" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Who to Follow Suggestions */}
          {suggestions.length > 0 && (
            <div className="p-4 space-y-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-primary" />
                <h2 className="text-sm font-bold text-foreground">Who to follow</h2>
              </div>
              <div className="space-y-3">
                {suggestions.map((u: any) => (
                  <div key={u.id} className="flex items-center justify-between p-2 rounded-xl hover:bg-secondary/30 transition-colors">
                    <Link href={`/profile/${u.username}`} className="flex items-center gap-3 min-w-0 flex-1 mr-3">
                      <UserAvatar user={u} size="md" showVerified={u.is_verified} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="font-semibold text-sm truncate hover:underline text-foreground">
                            {u.display_name || u.username}
                          </p>
                          {u.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-primary shrink-0" />}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">@{u.username}</p>
                        {u.bio && (
                          <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{u.bio}</p>
                        )}
                      </div>
                    </Link>
                    <FollowButton username={u.username} initialIsFollowing={u.is_following || false} size="sm" />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div>
          {/* People Section (shown if People tab active OR Top tab with user results) */}
          {(searchType === 'people' || searchType === 'top') && hasUsers && (
            <div className="p-4 border-b border-border space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">People</h2>
                {searchType === 'top' && (
                  <button
                    onClick={() => setSearchType('people')}
                    className="text-xs text-primary font-semibold hover:underline"
                  >
                    View all
                  </button>
                )}
              </div>
              <div className="space-y-3">
                {data.users.map((u: any) => (
                  <div key={u.id} className="flex items-center justify-between p-2 rounded-xl hover:bg-secondary/30 transition-colors">
                    <Link href={`/profile/${u.username}`} className="flex items-center gap-3 min-w-0 flex-1 mr-3">
                      <UserAvatar user={u} size="md" showVerified={u.is_verified} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="font-semibold text-sm truncate hover:underline text-foreground">
                            {u.display_name || u.username}
                          </p>
                          {u.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-primary shrink-0" />}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">@{u.username}</p>
                        {u.bio && (
                          <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{u.bio}</p>
                        )}
                      </div>
                    </Link>
                    <FollowButton username={u.username} initialIsFollowing={u.is_following || false} size="sm" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Hashtags Section (shown if Hashtags tab active OR Top tab with hashtag results) */}
          {(searchType === 'hashtags' || searchType === 'top') && hasHashtags && (
            <div className="p-4 border-b border-border space-y-2">
              <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Hashtags</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {data.hashtags.map((h: any) => (
                  <button
                    key={h.name}
                    onClick={() => handleSelectQuery(`#${h.name}`, 'top')}
                    className="text-left p-3 rounded-xl bg-secondary/30 hover:bg-secondary/60 transition-colors flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                        <Hash className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="font-semibold text-sm text-foreground">#{h.name}</p>
                        <p className="text-xs text-muted-foreground">{h.post_count} posts</p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Posts Section */}
          {hasPosts ? (
            <div className="divide-y divide-border/60">
              {data.posts.map((p: any) => (
                <PostCard key={p.id} post={p} />
              ))}
            </div>
          ) : (
            !hasAnyResults && (
              <EmptyState
                icon={SearchIcon}
                title="No results found"
                description={`We couldn't find anything matching "${query}". Try different keywords or check spelling.`}
              />
            )
          )}
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-16">
          <Loader2 className="w-7 h-7 animate-spin text-primary" />
        </div>
      }
    >
      <SearchContent />
    </Suspense>
  );
}
