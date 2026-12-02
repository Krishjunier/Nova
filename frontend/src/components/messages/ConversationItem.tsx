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
  
  // Find other participant (or first participant if none matched)
  const currentUsername = currentUser?.username || 'alice';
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
        return <Film className="w-3.5 h-3.5 text-purple-500 inline mr-1" />;
      case 'audio':
        return <Mic className="w-3.5 h-3.5 text-amber-500 inline mr-1" />;
      case 'image':
      case 'gif':
        return <ImageIcon className="w-3.5 h-3.5 text-blue-500 inline mr-1" />;
      case 'poll':
        return <BarChart2 className="w-3.5 h-3.5 text-emerald-500 inline mr-1" />;
      case 'event':
        return <Calendar className="w-3.5 h-3.5 text-indigo-500 inline mr-1" />;
      case 'location':
        return <MapPin className="w-3.5 h-3.5 text-red-500 inline mr-1" />;
      case 'ai_image':
        return <Sparkles className="w-3.5 h-3.5 text-rose-500 inline mr-1" />;
      case 'document':
        return <FileText className="w-3.5 h-3.5 text-orange-500 inline mr-1" />;
      default:
        return null;
    }
  };

  return (
    <Link
      href={`/messages/${conversation.id}`}
      className={`p-3.5 flex items-center gap-3 border-b border-border/70 transition-colors ${
        active ? 'bg-primary/10 border-l-4 border-l-primary' : 'hover:bg-card/40'
      }`}
    >
      <div className="relative">
        <UserAvatar user={{ ...otherParticipant, is_online: true }} size="md" />
        <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-background ring-1 ring-emerald-500/30" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-1">
          <p className="font-semibold text-sm truncate">
            {otherParticipant?.display_name || otherParticipant?.username || 'Chat Participant'}
          </p>
          <span className="text-[11px] text-muted-foreground shrink-0">{timeAgo}</span>
        </div>
        <div className="flex items-center justify-between gap-2 mt-0.5">
          <p className="text-xs text-muted-foreground truncate flex items-center">
            {renderTypeIcon(lastMessage?.type)}
            <span className="truncate">
              {lastMessage ? lastMessage.content : 'No messages yet'}
            </span>
          </p>
          {conversation.unread_count > 0 && (
            <span className="h-5 px-1.5 rounded-full bg-primary text-white text-[10px] font-bold flex items-center justify-center shrink-0">
              {conversation.unread_count}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
};
