'use client';

import React from 'react';
import Link from 'next/link';
import { formatDistanceToNowStrict } from 'date-fns';
import { UserAvatar } from '@/components/user/UserAvatar';
import { useAuthStore } from '@/store/auth';
import {
  Film,
  Mic,
  Image as ImageIcon,
  BarChart2,
  Calendar,
  MapPin,
  Sparkles,
  FileText,
} from 'lucide-react';

export const ConversationItem: React.FC<{ conversation: any; active?: boolean }> = ({
  conversation,
  active = false,
}) => {
  const { user: currentUser } = useAuthStore();

  const currentUsername = currentUser?.username || '';
  const otherParticipant =
    conversation.participants?.find(
      (p: any) => p.user?.username?.toLowerCase() !== currentUsername.toLowerCase()
    )?.user ||
    conversation.participants?.find(
      (p: any) => p.user?.id !== currentUser?.id
    )?.user ||
    conversation.participants?.[0]?.user;

  const lastMessage = conversation.last_message;
  const timeAgo = lastMessage?.created_at
    ? formatDistanceToNowStrict(new Date(lastMessage.created_at), { addSuffix: true })
    : '';

  const renderTypeIcon = (type?: string) => {
    switch (type) {
      case 'video':
        return <Film className="w-3.5 h-3.5 text-purple-500 inline mr-1 shrink-0" />;
      case 'audio':
        return <Mic className="w-3.5 h-3.5 text-amber-500 inline mr-1 shrink-0" />;
      case 'image':
      case 'gif':
        return <ImageIcon className="w-3.5 h-3.5 text-blue-500 inline mr-1 shrink-0" />;
      case 'poll':
        return <BarChart2 className="w-3.5 h-3.5 text-emerald-500 inline mr-1 shrink-0" />;
      case 'event':
        return <Calendar className="w-3.5 h-3.5 text-indigo-500 inline mr-1 shrink-0" />;
      case 'location':
        return <MapPin className="w-3.5 h-3.5 text-red-500 inline mr-1 shrink-0" />;
      case 'ai_image':
        return <Sparkles className="w-3.5 h-3.5 text-rose-500 inline mr-1 shrink-0" />;
      case 'document':
        return <FileText className="w-3.5 h-3.5 text-orange-500 inline mr-1 shrink-0" />;
      default:
        return null;
    }
  };

  const isOnline = Boolean(otherParticipant?.is_online);
  const lastSenderUsername = lastMessage?.sender?.username;
  const isLastFromSelf =
    !!lastSenderUsername &&
    !!currentUsername &&
    lastSenderUsername.toLowerCase() === currentUsername.toLowerCase();

  return (
    <Link
      href={`/messages/${conversation.id}`}
      className={`px-4 py-3.5 flex items-center gap-3 transition-colors relative ${
        active
          ? 'bg-primary/10 border-l-2 border-l-primary'
          : 'hover:bg-secondary/50'
      }`}
    >
      <div className="relative shrink-0">
        <UserAvatar user={{ ...otherParticipant, is_online: isOnline }} size="md" />
        {isOnline && (
          <span
            aria-label="Online"
            className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-background ring-1 ring-emerald-500/30"
          />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="font-semibold text-sm text-foreground truncate">
              {otherParticipant?.display_name || otherParticipant?.username || 'Chat Participant'}
            </p>
            {otherParticipant?.username && (
              <span className="text-xs text-muted-foreground truncate hidden sm:inline">
                @{otherParticipant.username}
              </span>
            )}
          </div>
          {timeAgo && (
            <span className="text-[11px] text-muted-foreground shrink-0">{timeAgo}</span>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 mt-0.5">
          <p
            className={`text-xs truncate flex items-center ${
              conversation.unread_count > 0
                ? 'text-foreground font-medium'
                : 'text-muted-foreground'
            }`}
          >
            {renderTypeIcon(lastMessage?.type)}
            <span className="truncate">
              {lastMessage
                ? `${isLastFromSelf ? 'You: ' : ''}${lastMessage.content || `[${lastMessage.type || 'Attachment'}]`}`
                : 'No messages yet'}
            </span>
          </p>
          {conversation.unread_count > 0 && (
            <span className="min-w-5 h-5 px-1.5 rounded-full bg-primary text-white text-[10px] font-bold flex items-center justify-center shrink-0">
              {conversation.unread_count}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
};
