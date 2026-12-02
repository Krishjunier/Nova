'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatDistanceToNowStrict } from 'date-fns';
import {
  Heart,
  UserPlus,
  MessageCircle,
  Repeat2,
  AtSign,
  Mail,
  ShieldAlert,
  Smile,
  Reply,
} from 'lucide-react';
import { UserAvatar } from '@/components/user/UserAvatar';

export const NotificationItem: React.FC<{
  notification: any;
  onMarkRead?: (id: string) => void;
}> = ({ notification, onMarkRead }) => {
  const router = useRouter();
  const type = notification.type || notification.notification_type;

  const getIcon = () => {
    switch (type) {
      case 'new_message':
        return <Mail className="w-4 h-4 text-emerald-500" />;
      case 'message_request':
        return <ShieldAlert className="w-4 h-4 text-amber-500" />;
      case 'reaction':
        return (
          <span className="text-base leading-none">
            {notification.metadata?.emoji || '❤️'}
          </span>
        );
      case 'reply':
        return <Reply className="w-4 h-4 text-indigo-500" />;
      case 'like':
        return <Heart className="w-4 h-4 fill-rose-500 text-rose-500" />;
      case 'follow':
        return <UserPlus className="w-4 h-4 text-primary" />;
      case 'repost':
        return <Repeat2 className="w-4 h-4 text-green-500" />;
      default:
        return <AtSign className="w-4 h-4 text-purple-500" />;
    }
  };

  const getActionText = () => {
    switch (type) {
      case 'new_message':
        return 'sent you a message';
      case 'message_request':
        return 'sent you a message request';
      case 'reaction':
        return `reacted ${notification.metadata?.emoji || ''} to your message`;
      case 'reply':
        return 'replied to your message';
      case 'like':
        return 'liked your post';
      case 'follow':
        return 'started following you';
      case 'repost':
        return 'reposted your post';
      default:
        return 'mentioned you';
    }
  };

  const handleClick = () => {
    if (onMarkRead && !notification.is_read) {
      onMarkRead(notification.id);
    }
    if (notification.link) {
      router.push(notification.link);
    } else if (notification.post_id) {
      router.push(`/post/${notification.post_id}`);
    }
  };

  const timeAgo = notification.created_at
    ? formatDistanceToNowStrict(new Date(notification.created_at), { addSuffix: true })
    : '';

  const snippet = notification.content || notification.post_content;

  return (
    <div
      onClick={handleClick}
      className={`p-4 border-b border-border/70 flex gap-3.5 items-start transition-colors cursor-pointer ${
        notification.is_read ? 'bg-transparent hover:bg-card/40' : 'bg-primary/5 hover:bg-primary/10'
      }`}
    >
      <div className="mt-1 shrink-0 flex items-center justify-center w-5 h-5">
        {getIcon()}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <Link
            href={`/profile/${notification.sender?.username}`}
            className="shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <UserAvatar user={notification.sender} size="sm" />
          </Link>
          <div className="text-xs">
            <Link
              href={`/profile/${notification.sender?.username}`}
              className="font-semibold text-foreground hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {notification.sender?.display_name || notification.sender?.username}
            </Link>{' '}
            <span className="text-muted-foreground">{getActionText()}</span>
          </div>
        </div>

        {snippet && (
          <div className="text-xs text-muted-foreground bg-muted/30 p-2 rounded-lg mt-1 line-clamp-2 hover:bg-muted/50">
            "{snippet}"
          </div>
        )}

        <div className="flex items-center gap-2 mt-1.5">
          <span className="text-[11px] text-muted-foreground">{timeAgo}</span>
          {!notification.is_read && (
            <span className="w-1.5 h-1.5 rounded-full bg-primary" />
          )}
        </div>
      </div>
    </div>
  );
};
