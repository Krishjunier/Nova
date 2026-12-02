import React, { useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { formatDistanceToNowStrict } from 'date-fns';
import { UserAvatar } from './UserAvatar';
import { usePostActions } from '@/hooks/useFeed';
import type { Post } from '@/types';

interface PostCardProps {
  post: Post;
  showParent?: boolean;
}

const blurhash = 'L6PZfSi_.AyE_3t7t7R**0o#DgR4';

function ActionButton({
  icon,
  count,
  active,
  activeColor,
  onPress,
}: {
  icon: string;
  count: number;
  active?: boolean;
  activeColor?: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      className="flex-row items-center gap-1 mr-5"
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <Ionicons
        name={icon as never}
        size={18}
        color={active ? (activeColor ?? '#6C47FF') : '#8888A8'}
      />
      {count > 0 && (
        <Text className="text-xs text-dark-subtext" style={{ color: active ? activeColor : '#8888A8' }}>
          {count >= 1000 ? `${(count / 1000).toFixed(1)}k` : count}
        </Text>
      )}
    </TouchableOpacity>
  );
}

export function PostCard({ post, showParent = true }: PostCardProps) {
  const router = useRouter();
  const { likeMutation, repostMutation, bookmarkMutation } = usePostActions();

  const displayPost = post.post_type === 'repost' && post.repost_of ? post.repost_of : post;

  const handleLike = useCallback(async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    likeMutation.mutate({ id: displayPost.id, isLiked: displayPost.is_liked });
  }, [displayPost, likeMutation]);

  const handleRepost = useCallback(async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    repostMutation.mutate({ id: displayPost.id, isReposted: displayPost.is_reposted });
  }, [displayPost, repostMutation]);

  const handleBookmark = useCallback(async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    bookmarkMutation.mutate({ id: displayPost.id, isBookmarked: displayPost.is_bookmarked });
  }, [displayPost, bookmarkMutation]);

  const handleReply = useCallback(() => {
    router.push({ pathname: '/post/[id]', params: { id: String(displayPost.id) } });
  }, [displayPost.id, router]);

  const navigateToProfile = useCallback(() => {
    router.push({ pathname: '/profile/[username]', params: { username: displayPost.author.username } });
  }, [displayPost.author.username, router]);

  const navigateToPost = useCallback(() => {
    router.push({ pathname: '/post/[id]', params: { id: String(displayPost.id) } });
  }, [displayPost.id, router]);

  const timeAgo = formatDistanceToNowStrict(new Date(displayPost.created_at), { addSuffix: false });

  return (
    <Pressable
      onPress={navigateToPost}
      className="bg-dark-surface dark:bg-dark-surface border-b border-dark-border px-4 py-3"
    >
      {/* Repost label */}
      {post.post_type === 'repost' && (
        <View className="flex-row items-center gap-1 mb-2 ml-10">
          <Ionicons name="repeat" size={13} color="#8888A8" />
          <Text className="text-xs text-dark-subtext">
            {post.author.display_name} reposted
          </Text>
        </View>
      )}

      <View className="flex-row gap-3">
        {/* Avatar */}
        <TouchableOpacity onPress={navigateToProfile}>
          <UserAvatar
            uri={displayPost.author.avatar}
            displayName={displayPost.author.display_name}
            size={44}
          />
        </TouchableOpacity>

        <View className="flex-1">
          {/* Header */}
          <View className="flex-row items-center gap-1 flex-wrap mb-1">
            <TouchableOpacity onPress={navigateToProfile}>
              <Text className="font-bold text-dark-text text-sm">
                {displayPost.author.display_name}
              </Text>
            </TouchableOpacity>
            {displayPost.author.is_verified && (
              <Ionicons name="checkmark-circle" size={14} color="#6C47FF" />
            )}
            <Text className="text-dark-subtext text-sm">
              @{displayPost.author.username}
            </Text>
            <Text className="text-dark-subtext text-sm">·</Text>
            <Text className="text-dark-subtext text-sm">{timeAgo}</Text>
          </View>

          {/* Reply label */}
          {displayPost.post_type === 'reply' && displayPost.parent_post && showParent && (
            <Text className="text-dark-subtext text-xs mb-1">
              Replying to{' '}
              <Text className="text-nexus">@{displayPost.parent_post.author.username}</Text>
            </Text>
          )}

          {/* Content */}
          {displayPost.content.length > 0 && (
            <Text className="text-dark-text text-sm leading-5 mb-2">
              {displayPost.content}
            </Text>
          )}

          {/* Media */}
          {displayPost.media.length > 0 && (
            <View className="rounded-xl overflow-hidden mb-2"
              style={{ maxHeight: 300 }}
            >
              {displayPost.media.slice(0, 4).map((m, idx) => (
                <Image
                  key={m.id}
                  source={{ uri: m.url }}
                  style={{
                    width: '100%',
                    aspectRatio: m.width && m.height ? m.width / m.height : 16 / 9,
                    marginBottom: idx < displayPost.media.length - 1 ? 2 : 0,
                  }}
                  placeholder={blurhash}
                  contentFit="cover"
                  transition={200}
                  accessibilityLabel={m.alt_text || 'Post image'}
                />
              ))}
            </View>
          )}

          {/* Quoted post */}
          {displayPost.quoted_post && (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/post/[id]',
                  params: { id: String(displayPost.quoted_post!.id) },
                })
              }
              className="border border-dark-border rounded-xl p-3 mb-2"
            >
              <View className="flex-row items-center gap-1 mb-1">
                <UserAvatar
                  uri={displayPost.quoted_post.author.avatar}
                  displayName={displayPost.quoted_post.author.display_name}
                  size={18}
                />
                <Text className="font-semibold text-dark-text text-xs">
                  {displayPost.quoted_post.author.display_name}
                </Text>
                <Text className="text-dark-subtext text-xs">
                  @{displayPost.quoted_post.author.username}
                </Text>
              </View>
              <Text className="text-dark-text text-xs" numberOfLines={3}>
                {displayPost.quoted_post.content}
              </Text>
            </Pressable>
          )}

          {/* Actions */}
          <View className="flex-row mt-1">
            <ActionButton
              icon="chatbubble-outline"
              count={displayPost.replies_count}
              onPress={handleReply}
            />
            <ActionButton
              icon={displayPost.is_reposted ? 'repeat' : 'repeat-outline'}
              count={displayPost.reposts_count}
              active={displayPost.is_reposted}
              activeColor="#22c55e"
              onPress={handleRepost}
            />
            <ActionButton
              icon={displayPost.is_liked ? 'heart' : 'heart-outline'}
              count={displayPost.likes_count}
              active={displayPost.is_liked}
              activeColor="#ef4444"
              onPress={handleLike}
            />
            <ActionButton
              icon={displayPost.is_bookmarked ? 'bookmark' : 'bookmark-outline'}
              count={displayPost.bookmarks_count}
              active={displayPost.is_bookmarked}
              activeColor="#6C47FF"
              onPress={handleBookmark}
            />
          </View>
        </View>
      </View>
    </Pressable>
  );
}
