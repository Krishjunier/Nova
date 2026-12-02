import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNowStrict } from 'date-fns';
import { UserAvatar } from './UserAvatar';
import type { Notification } from '@/types';

const NOTIFICATION_LABELS: Record<string, string> = {
  like: 'liked your post',
  reply: 'replied to your post',
  repost: 'reposted your post',
  quote: 'quoted your post',
  follow: 'followed you',
  mention: 'mentioned you',
  bookmark: 'bookmarked your post',
};

const NOTIFICATION_ICONS: Record<string, { name: string; color: string }> = {
  like: { name: 'heart', color: '#ef4444' },
  reply: { name: 'chatbubble', color: '#6C47FF' },
  repost: { name: 'repeat', color: '#22c55e' },
  quote: { name: 'quote', color: '#6C47FF' },
  follow: { name: 'person-add', color: '#6C47FF' },
  mention: { name: 'at', color: '#6C47FF' },
  bookmark: { name: 'bookmark', color: '#6C47FF' },
};

interface NotificationItemProps {
  notification: Notification;
}

export function NotificationItem({ notification }: NotificationItemProps) {
  const router = useRouter();
  const icon = NOTIFICATION_ICONS[notification.notification_type] ?? {
    name: 'notifications',
    color: '#6C47FF',
  };
  const label = NOTIFICATION_LABELS[notification.notification_type] ?? 'interacted with you';
  const timeAgo = formatDistanceToNowStrict(new Date(notification.created_at), {
    addSuffix: false,
  });

  const handlePress = () => {
    if (notification.post) {
      router.push({
        pathname: '/post/[id]',
        params: { id: String(notification.post.id) },
      });
    } else {
      router.push({
        pathname: '/profile/[username]',
        params: { username: notification.actor.username },
      });
    }
  };

  return (
    <TouchableOpacity
      onPress={handlePress}
      className={`flex-row items-start gap-3 px-4 py-3 border-b border-dark-border ${
        !notification.is_read ? 'bg-nexus-900/30' : 'bg-dark-surface'
      }`}
    >
      {/* Icon badge */}
      <View className="relative">
        <UserAvatar
          uri={notification.actor.avatar}
          displayName={notification.actor.display_name}
          size={42}
        />
        <View
          className="absolute -bottom-1 -right-1 rounded-full p-0.5"
          style={{ backgroundColor: '#12121A' }}
        >
          <Ionicons name={icon.name as never} size={14} color={icon.color} />
        </View>
      </View>

      <View className="flex-1">
        <View className="flex-row flex-wrap gap-1">
          <Text className="font-bold text-dark-text text-sm">
            {notification.actor.display_name}
          </Text>
          <Text className="text-dark-subtext text-sm">{label}</Text>
          <Text className="text-dark-subtext text-sm">· {timeAgo}</Text>
        </View>
        {notification.post && (
          <Text className="text-dark-subtext text-sm mt-0.5" numberOfLines={2}>
            {notification.post.content}
          </Text>
        )}
      </View>

      {!notification.is_read && (
        <View className="w-2 h-2 rounded-full bg-nexus mt-1.5" />
      )}
    </TouchableOpacity>
  );
}
