'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import {
  Calendar, Cake, History, MapPin, Link as LinkIcon, Edit3, ArrowLeft, Loader2, Mail, Lock, BadgeCheck
} from 'lucide-react';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { UserAvatar } from '@/components/user/UserAvatar';
import { FollowButton } from '@/components/user/FollowButton';
import { PostCard } from '@/components/post/PostCard';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/EmptyState';

const Avatar3DCanvas = dynamic(
  () => import('@/components/user/Avatar3DCanvas').then((m) => m.Avatar3DCanvas),
  { ssr: false }
);

const PROFILE_TABS = ['posts', 'replies', 'highlights', 'media', 'likes'] as const;
type ProfileTab = (typeof PROFILE_TABS)[number];

export default function ProfilePage() {
  const router = useRouter();
  const { username } = useParams() as { username: string };
  const { user: currentUser } = useAuthStore();
  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');
  const [isMessaging, setIsMessaging] = useState(false);
  const [showNameHistory, setShowNameHistory] = useState(false);
  const [bannerError, setBannerError] = useState(false);
  const [avatar3dError, setAvatar3dError] = useState(false);
  const [avatarFlipped, setAvatarFlipped] = useState(false);
  const avatarSwipeStartX = useRef<number | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  const { data: presence } = useQuery({
    queryKey: ['presence', username],
    queryFn: async () => {
      const res = await api.get(`/api/messaging/presence/${username}/`);
      return res.data;
    },
    enabled: !!username,
    refetchInterval: 15000,
  });

  const { data: profile, isLoading, refetch } = useQuery({
    queryKey: ['profile', username],
    queryFn: async () => {
      const res = await api.get(`/api/accounts/profile/${username}/`);
      return res.data;
    },
  });

  const {
    data: postsPages,
    isLoading: postsLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['user-posts', username, activeTab],
    queryFn: async ({ pageParam = 1 }) => {
      const res = await api.get('/api/posts/', {
        params: { author: username, tab: activeTab, page: pageParam },
      });
      return res.data;
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage: any) => {
      if (!lastPage || Array.isArray(lastPage) || !lastPage.next) return undefined;
      try {
        const url = new URL(lastPage.next, 'http://localhost');
        const nextPage = url.searchParams.get('page');
        return nextPage ? Number(nextPage) : undefined;
      } catch {
        return undefined;
      }
    },
    enabled: !!profile,
  });

  const userPosts = useMemo(() => {
    const raw = (postsPages?.pages || []).flatMap((page: any) =>
      Array.isArray(page) ? page : page?.results || []
    );
    const seen = new Set<string>();
    return raw.filter((p: any) => {
      const id = String(p?.id || '');
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [postsPages]);

  const has3DAvatar = Boolean(
    profile?.avatar_image || (profile?.avatar_config && Object.keys(profile.avatar_config).length > 0)
  );

  useEffect(() => {
    setBannerError(false);
    setAvatar3dError(false);
  }, [profile?.banner_image, profile?.avatar_image]);

  // One-time auto-peek 3D flip on first profile visit
  useEffect(() => {
    if (!has3DAvatar || !profile?.username || typeof window === 'undefined') return;
    const key = `nova_avatar_peek_${profile.username}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch {
      return;
    }
    const t1 = setTimeout(() => setAvatarFlipped(true), 450);
    const t2 = setTimeout(() => setAvatarFlipped(false), 2300);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [has3DAvatar, profile?.username]);

  useEffect(() => {
    const el = loadMoreSentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) {
          fetchNextPage();
        }
      },
      { rootMargin: '300px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, activeTab, username]);

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!profile) {
    return (
      <EmptyState
        title="Profile not found"
        description="The account you are looking for does not exist."
      />
    );
  }

  const isSelf = profile.is_self || currentUser?.username === profile.username;
  const presenceStatus = presence?.status || (presence?.is_online ? 'online' : 'offline');
  const isOnline = presenceStatus === 'online';
  const isActiveRecently = presenceStatus === 'active_recently';
  const joinDate = profile.created_at ? format(new Date(profile.created_at), 'MMMM yyyy') : '';
  const birthDateLabel = profile.date_of_birth
    ? (() => {
        try {
          return format(new Date(`${profile.date_of_birth}T00:00:00`), 'MMMM d, yyyy');
        } catch {
          return profile.date_of_birth;
        }
      })()
    : '';
  const nameChangeCount = Number(profile.name_change_count || 0);
  const formerNames: Array<{ display_name?: string; username?: string; changed_at?: string }> =
    Array.isArray(profile.former_names) ? profile.former_names : [];

  const handleStartMessage = async () => {
    if (!profile?.username) return;
    setIsMessaging(true);
    try {
      const res = await api.post('/api/messaging/conversations/', {
        recipient_username: profile.username,
      });
      router.push(`/messages/${res.data.id}`);
    } catch (err) {
      console.error('Failed to start conversation:', err);
      router.push('/messages');
    } finally {
      setIsMessaging(false);
    }
  };

  return (
    <div>
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-2.5 flex items-center gap-4">
        <Link href="/home" className="p-1 rounded-full hover:bg-accent text-muted-foreground">
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <div className="flex items-center gap-1.5">
            <h1 className="text-base font-bold text-foreground leading-tight">{profile.display_name || profile.username}</h1>
            {profile.is_verified && (
              <BadgeCheck className="w-4 h-4 text-primary shrink-0" />
            )}
          </div>
          <p className="text-xs text-muted-foreground">{profile.post_count || 0} posts</p>
        </div>
      </header>

      {/* Banner */}
      <div className="h-36 sm:h-48 bg-gradient-to-r from-violet-600/30 via-indigo-600/20 to-purple-600/30 relative overflow-hidden">
        {profile.banner_image && !bannerError && (
          <img
            src={profile.banner_image}
            alt={`${profile.display_name || profile.username}'s banner`}
            className="w-full h-full object-cover object-center"
            onError={() => setBannerError(true)}
          />
        )}
      </div>

      {/* Profile Details */}
      <div className="px-4 pb-4 border-b border-border space-y-3.5">
        <div className="flex justify-between items-end -mt-12 sm:-mt-14 mb-2">
          {/* Instagram-style Swipe / Tap 3D Flip Avatar (only interactive when 3D avatar exists) */}
          <div
            className={`relative w-24 h-24 sm:w-28 sm:h-28 select-none group [perspective:900px] ${
              has3DAvatar ? 'cursor-pointer' : ''
            }`}
            title={has3DAvatar ? 'Swipe or tap to flip to 3D Avatar' : undefined}
            onClick={() => {
              if (has3DAvatar) setAvatarFlipped((v) => !v);
            }}
            onTouchStart={(e) => {
              if (has3DAvatar) avatarSwipeStartX.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              if (!has3DAvatar) return;
              const startX = avatarSwipeStartX.current;
              const endX = e.changedTouches[0]?.clientX ?? null;
              avatarSwipeStartX.current = null;
              if (startX !== null && endX !== null && Math.abs(endX - startX) >= 20) {
                setAvatarFlipped((v) => !v);
              }
            }}
            onPointerDown={(e) => {
              if (has3DAvatar && e.pointerType === 'mouse') {
                avatarSwipeStartX.current = e.clientX;
              }
            }}
            onPointerUp={(e) => {
              if (has3DAvatar && e.pointerType === 'mouse' && avatarSwipeStartX.current !== null) {
                if (Math.abs(e.clientX - avatarSwipeStartX.current) >= 20) {
                  setAvatarFlipped((v) => !v);
                }
                avatarSwipeStartX.current = null;
              }
            }}
          >
            <div
              className={`relative w-full h-full rounded-full transition-transform duration-500 [transform-style:preserve-3d] ${
                avatarFlipped && has3DAvatar ? '[transform:rotateY(180deg)]' : ''
              }`}
            >
              {/* Front: Real Profile Picture */}
              <div className="absolute inset-0 rounded-full ring-4 ring-background overflow-hidden [backface-visibility:hidden]">
                <UserAvatar user={profile} size="2xl" className="w-24 h-24 sm:w-28 sm:h-28 text-3xl" />
              </div>

              {/* Back: Crisp AI/3D Rendered Avatar Image with float animation, or Avatar3DCanvas fallback */}
              {has3DAvatar && (
                <div className="absolute inset-0 rounded-full ring-4 ring-background overflow-hidden bg-gradient-to-br from-violet-600 via-primary to-indigo-700 [backface-visibility:hidden] [transform:rotateY(180deg)]">
                  {profile.avatar_image && !avatar3dError ? (
                    <img
                      src={profile.avatar_image}
                      alt={`${profile.display_name || profile.username}'s 3D Avatar`}
                      className="w-full h-full object-cover transition-transform duration-700 hover:scale-105"
                      onError={() => setAvatar3dError(true)}
                    />
                  ) : avatarFlipped && profile.avatar_config && Object.keys(profile.avatar_config).length > 0 ? (
                    <Avatar3DCanvas config={profile.avatar_config} mode="wave" />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-white">
                      <span className="nova-wave-hand text-3xl">👋</span>
                      <span className="text-xs font-bold mt-1">Hi!</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {avatarFlipped && has3DAvatar && (
              <div className="absolute -top-3 -right-2 px-2 py-0.5 rounded-full bg-primary text-white text-[10px] font-bold shadow-md animate-bounce pointer-events-none">
                Hi! 👋
              </div>
            )}
          </div>
          <div>
            {isSelf ? (
              <Link href="/profile/edit">
                <Button variant="outline" size="sm" className="rounded-full gap-1.5 h-8 font-semibold text-xs">
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Profile
                </Button>
              </Link>
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleStartMessage}
                  disabled={isMessaging}
                  className="rounded-full w-9 h-9 p-0 flex items-center justify-center border-border hover:border-primary/60 hover:bg-secondary/40 text-foreground transition-colors shadow-xs"
                  title={`Message @${profile.username}`}
                >
                  {isMessaging ? (
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  ) : (
                    <Mail className="w-4 h-4" />
                  )}
                </Button>
                <FollowButton
                  username={profile.username}
                  initialIsFollowing={profile.is_following}
                  initialHasRequested={profile.has_requested_follow}
                  onToggle={() => refetch()}
                />
              </div>
            )}
          </div>
        </div>

        {/* Names */}
        <div>
          <div className="flex items-center gap-1.5">
            <h2 className="text-lg font-extrabold text-foreground leading-tight">
              {profile.display_name || profile.username}
            </h2>
            {profile.is_verified && (
              <BadgeCheck className="w-4 h-4 text-primary shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            <span className="text-xs text-muted-foreground">@{profile.username}</span>
            {(isSelf || (presence && !presence.privacy_masked)) && (
              <>
                <span className="text-muted-foreground text-xs">•</span>
                <div className="flex items-center gap-1.5 text-xs">
                  <span
                    className={`w-2 h-2 rounded-full transition-colors ${
                      isOnline
                        ? 'bg-emerald-500 shadow-xs shadow-emerald-500/50'
                        : isActiveRecently
                        ? 'bg-amber-500'
                        : 'bg-muted-foreground'
                    }`}
                  />
                  <span
                    className={
                      isOnline
                        ? 'text-emerald-500 font-semibold'
                        : isActiveRecently
                        ? 'text-amber-500 font-medium'
                        : 'text-muted-foreground'
                    }
                  >
                    {isOnline
                      ? 'Online'
                      : isActiveRecently
                      ? 'Active recently'
                      : presence?.last_seen
                      ? `Last seen ${formatDistanceToNowStrict(new Date(presence.last_seen), { addSuffix: true })}`
                      : 'Offline'}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Bio */}
        {profile.bio && (
          <p className="text-sm text-foreground/90 whitespace-pre-line leading-relaxed">
            {profile.bio}
          </p>
        )}

        {/* Meta details */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          {profile.location && (
            <div className="flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" />
              <span>{profile.location}</span>
            </div>
          )}
          {profile.website && (
            <div className="flex items-center gap-1">
              <LinkIcon className="w-3.5 h-3.5" />
              <a href={profile.website} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                {profile.website.replace(/^https?:\/\//, '')}
              </a>
            </div>
          )}
          {birthDateLabel && (
            <div className="flex items-center gap-1 transition-all duration-200">
              <Cake className="w-3.5 h-3.5" />
              <span>Born {birthDateLabel}</span>
            </div>
          )}
          {joinDate && (
            <div className="flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              <span>Joined {joinDate}</span>
            </div>
          )}
          {(nameChangeCount > 0 || isSelf) && (
            <button
              type="button"
              onClick={() => setShowNameHistory((v) => !v)}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              <span>
                Name changed {nameChangeCount} {nameChangeCount === 1 ? 'time' : 'times'}
              </span>
            </button>
          )}
        </div>

        {/* Instagram-style Former Names History */}
        {showNameHistory && (
          <div className="rounded-xl border border-border/80 bg-card/60 p-3 text-xs space-y-2 transition-all duration-200">
            <p className="font-semibold text-foreground">
              About this account · Name changes ({nameChangeCount})
            </p>
            {formerNames.length > 0 ? (
              <ul className="space-y-1.5 text-muted-foreground">
                {formerNames.map((entry, idx) => (
                  <li key={idx} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      {entry.display_name || entry.username} (@{entry.username})
                    </span>
                    {entry.changed_at && (
                      <span className="shrink-0 text-[11px]">
                        {format(new Date(entry.changed_at), 'MMM d, yyyy')}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No previous name changes recorded yet.</p>
            )}
          </div>
        )}

        {/* Follow counts */}
        <div className="flex items-center gap-4 text-xs">
          <Link href={`/profile/${username}/following`} className="hover:underline">
            <span className="font-bold text-foreground">{profile.following_count || 0}</span>{' '}
            <span className="text-muted-foreground">Following</span>
          </Link>
          <Link href={`/profile/${username}/followers`} className="hover:underline">
            <span className="font-bold text-foreground">{profile.follower_count || 0}</span>{' '}
            <span className="text-muted-foreground">Followers</span>
          </Link>
        </div>
      </div>

      {/* Private Account Lock Banner (Like Instagram / X) */}
      {profile.is_private && !profile.can_view_posts && !isSelf ? (
        <div className="py-20 px-4 text-center space-y-3.5 bg-card/20 border-b border-border">
          <div className="w-16 h-16 rounded-full bg-secondary/80 border border-border flex items-center justify-center mx-auto text-primary shadow-sm">
            <Lock className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-foreground">This Account is Private</h3>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              Follow @{profile.username} to see their photos, videos, and posts.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Sticky Tabs */}
          <div className="sticky top-[57px] z-20 bg-background/90 backdrop-blur-md flex border-b border-border text-center text-xs font-semibold overflow-x-auto">
            {PROFILE_TABS.map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`flex-1 min-w-[76px] py-3 border-b-2 capitalize transition-colors cursor-pointer ${
                  activeTab === tab
                    ? 'border-primary text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/30'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {/* Posts Stream */}
          {postsLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : userPosts && userPosts.length > 0 ? (
            <>
              <div className="divide-y divide-border/60">
                {userPosts.map((post: any) => (
                  <PostCard key={post.id} post={post} />
                ))}
              </div>
              {hasNextPage && (
                <div ref={loadMoreSentinelRef} className="p-4 flex justify-center border-t border-border/60">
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
                        Loading...
                      </>
                    ) : (
                      'Load more'
                    )}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <EmptyState
              title={`No ${activeTab} yet`}
              description={`@${username} hasn't published any ${activeTab}.`}
            />
          )}
        </>
      )}
    </div>
  );
}
