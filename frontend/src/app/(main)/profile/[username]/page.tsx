'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import {
  Calendar, MapPin, Link as LinkIcon, Edit3, ArrowLeft, Loader2, Mail, Lock, BadgeCheck
} from 'lucide-react';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { UserAvatar } from '@/components/user/UserAvatar';
import { FollowButton } from '@/components/user/FollowButton';
import { PostCard } from '@/components/post/PostCard';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/EmptyState';

const PROFILE_TABS = ['posts', 'replies', 'highlights', 'media', 'likes'] as const;
type ProfileTab = (typeof PROFILE_TABS)[number];

export default function ProfilePage() {
  const router = useRouter();
  const { username } = useParams() as { username: string };
  const { user: currentUser } = useAuthStore();
  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');
  const [isMessaging, setIsMessaging] = useState(false);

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

  const userPosts = (postsPages?.pages || []).flatMap((page: any) =>
    Array.isArray(page) ? page : page?.results || []
  );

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
  const joinDate = profile.created_at ? format(new Date(profile.created_at), 'MMMM yyyy') : '';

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
      <div className="h-36 sm:h-48 bg-gradient-to-r from-violet-600/30 via-indigo-600/20 to-purple-600/30 relative">
        {profile.banner_image && (
          <img src={profile.banner_image} alt="Banner" className="w-full h-full object-cover" />
        )}
      </div>

      {/* Profile Details */}
      <div className="px-4 pb-4 border-b border-border space-y-3.5">
        <div className="flex justify-between items-end -mt-12 sm:-mt-14 mb-2">
          <div className="rounded-full ring-4 ring-background overflow-hidden">
            <UserAvatar user={profile} size="2xl" className="w-24 h-24 sm:w-28 sm:h-28 text-3xl" />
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
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-xs text-muted-foreground">@{profile.username}</span>
            {presence && !presence.privacy_masked && (
              <>
                <span className="text-muted-foreground text-xs">•</span>
                <div className="flex items-center gap-1.5 text-xs">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      presence.is_online
                        ? 'bg-emerald-500 shadow-xs shadow-emerald-500/50'
                        : presence.last_seen
                        ? 'bg-amber-500/80'
                        : 'bg-muted-foreground'
                    }`}
                  />
                  <span
                    className={
                      presence.is_online
                        ? 'text-emerald-500 font-semibold'
                        : 'text-muted-foreground'
                    }
                  >
                    {presence.is_online
                      ? 'Active Now'
                      : presence.last_seen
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
          {joinDate && (
            <div className="flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              <span>Joined {joinDate}</span>
            </div>
          )}
        </div>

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
          {/* Tabs */}
          <div className="flex border-b border-border text-center text-xs font-semibold overflow-x-auto">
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
                <div className="p-4 flex justify-center border-t border-border/60">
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
