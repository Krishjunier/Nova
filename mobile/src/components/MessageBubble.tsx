import React from 'react';
import { View, Text } from 'react-native';
import { formatDistanceToNowStrict } from 'date-fns';
import type { Message } from '@/types';

interface MessageBubbleProps {
  message: Message;
  isOwn: boolean;
}

export function MessageBubble({ message, isOwn }: MessageBubbleProps) {
  const timeAgo = formatDistanceToNowStrict(new Date(message.created_at), {
    addSuffix: false,
  });

  return (
    <View
      className={`flex-row mb-2 ${isOwn ? 'justify-end' : 'justify-start'} px-4`}
    >
      <View style={{ maxWidth: '75%' }}>
        <View
          className={`rounded-2xl px-4 py-2.5 ${
            isOwn
              ? 'bg-nexus rounded-tr-sm'
              : 'bg-dark-muted rounded-tl-sm'
          }`}
        >
          <Text
            className={`text-sm leading-5 ${
              isOwn ? 'text-white' : 'text-dark-text'
            }`}
          >
            {message.content}
          </Text>
        </View>
        <Text
          className={`text-xs text-dark-subtext mt-0.5 ${
            isOwn ? 'text-right' : 'text-left'
          }`}
        >
          {timeAgo}
          {isOwn && (
            <Text className="text-dark-subtext">
              {' '}
              {message.is_read ? '· Read' : '· Sent'}
            </Text>
          )}
        </Text>
      </View>
    </View>
  );
}
