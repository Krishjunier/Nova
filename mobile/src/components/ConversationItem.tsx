import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { formatDistanceToNowStrict } from 'date-fns';
import { UserAvatar } from './UserAvatar';
import type { Conversation } from '@/types';
import { useAuthStore } from '@/store/auth';

interface ConversationItemProps {
  conversation: Conversation;
}

export function ConversationItem({ conversation }: ConversationItemProps) {
  const router = useRouter();
  const currentUser = useAuthStore((s) => s.user);

  const other = conversation.participants.find((p) => p.id !== currentUser?.id);
  if (!other) return null;

  const timeAgo = conversation.last_message
    ? formatDistanceToNowStrict(new Date(conversation.last_message.created_at), {
        addSuffix: false,
      })
    : '';

  return (
    <TouchableOpacity
      onPress={() =>
        router.push({ pathname: '/messages/[id]', params: { id: String(conversation.id) } })
      }
      className="flex-row items-center gap-3 px-4 py-3 border-b border-dark-border bg-dark-surface"
    >
      <View className="relative">
        <UserAvatar uri={other.avatar} displayName={other.display_name} size={50} />
        {conversation.unread_count > 0 && (
          <View className="absolute -top-1 -right-1 bg-nexus rounded-full min-w-5 h-5 items-center justify-center px-1">
            <Text className="text-white text-xs font-bold">
              {conversation.unread_count > 99 ? '99+' : conversation.unread_count}
            </Text>
          </View>
        )}
      </View>

      <View className="flex-1">
        <View className="flex-row items-center justify-between mb-0.5">
          <Text className="font-semibold text-dark-text">{other.display_name}</Text>
          <Text className="text-dark-subtext text-xs">{timeAgo}</Text>
        </View>
        <Text
          className={`text-sm ${
            conversation.unread_count > 0 ? 'text-dark-text font-medium' : 'text-dark-subtext'
          }`}
          numberOfLines={1}
        >
          {conversation.last_message?.content ?? 'No messages yet'}
        </Text>
      </View>
    </TouchableOpacity>
  );
}
