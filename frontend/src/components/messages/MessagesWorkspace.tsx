'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format, formatDistanceToNowStrict, isToday, isYesterday } from 'date-fns';
import {
  ArrowLeft,
  Send,
  Loader2,
  Paperclip,
  Sparkles,
  Smile,
  BarChart2,
  Reply,
  X,
  Mail,
  Search,
  SquarePen,
  MessageSquarePlus,
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { UserAvatar } from '@/components/user/UserAvatar';
import { useMessages } from '@/hooks/useMessages';
import { useAuthStore } from '@/store/auth';
import { useI18n } from '@/lib/i18n';
import { ConversationItem } from '@/components/messages/ConversationItem';
import { MessageBubble } from '@/components/messages/MessageBubble';
import { MessageInfoPanel } from '@/components/messages/MessageInfoPanel';
import { AttachmentPickerModal } from '@/components/messages/AttachmentPickerModal';
import { CreatePollModal } from '@/components/messages/CreatePollModal';
import { EmojiPicker } from '@/components/messages/EmojiPicker';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

interface MessagesWorkspaceProps {
  activeConversationId?: string;
}

function formatDateSeparator(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  if (isToday(d)) return 'Today';
  if (isYesterday(d)) return 'Yesterday';
  return format(d, 'MMM d, yyyy');
}

export function MessagesWorkspace({ activeConversationId }: MessagesWorkspaceProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, isLoading: authLoading } = useAuthStore();
  const { t } = useI18n();

  const [activeTab, setActiveTab] = useState<'inbox' | 'requests'>('inbox');
  const [searchQuery, setSearchQuery] = useState('');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<any[]>([]);
  const [isSearchingUsers, setIsSearchingUsers] = useState(false);
  const [initialMsg, setInitialMsg] = useState('');
  const [startError, setStartError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  const convId = activeConversationId || '';

  useEffect(() => {
    if (!newChatOpen) return;
    const q = userSearchQuery.trim();
    if (!q) {
      setUserSearchResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearchingUsers(true);
      try {
        const res = await api.get('/api/search/', { params: { q, type: 'users' } });
        const users = Array.isArray(res.data?.users) ? res.data.users : [];
        if (!cancelled) {
          setUserSearchResults(
            users.filter(
              (u: any) => u.username?.toLowerCase() !== user?.username?.toLowerCase()
            )
          );
        }
      } catch {
        if (!cancelled) setUserSearchResults([]);
      } finally {
        if (!cancelled) setIsSearchingUsers(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [newChatOpen, userSearchQuery, user?.username]);

  // Pending requests count badge
  const { data: countData } = useQuery({
    queryKey: ['message-requests-count'],
    queryFn: async () => {
      const res = await api.get('/api/messaging/requests/count/');
      return res.data;
    },
    enabled: Boolean(user),
    refetchInterval: 15000,
    retry: 1,
  });

  const pendingRequestsCount = countData?.count || 0;

  // Conversations list
  const {
    data: conversations,
    isLoading: convsLoading,
    isError: convsError,
    error: convsErrorObj,
    refetch: refetchConvs,
  } = useQuery({
    queryKey: ['conversations', activeTab],
    queryFn: async () => {
      const res = await api.get(`/api/messaging/conversations/?filter=${activeTab}`);
      return res.data;
    },
    enabled: Boolean(user),
    retry: 1,
  });

  const handleStartChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipient.trim()) return;
    setIsStarting(true);
    setStartError(null);
    try {
      const res = await api.post('/api/messaging/conversations/', {
        recipient_username: recipient.trim().replace(/^@/, ''),
        initial_message: initialMsg.trim() || undefined,
      });
      setNewChatOpen(false);
      setRecipient('');
      setInitialMsg('');
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      router.push(`/messages/${res.data.id}`);
    } catch (err: any) {
      setStartError(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          'Could not start conversation. Check the username and try again.'
      );
    } finally {
      setIsStarting(false);
    }
  };

  // Active conversation state (WebSocket + messages)
  const {
    messages,
    isLoading: messagesLoading,
    typingUsers,
    onlineUsers,
    lastSeenMap,
    sendTyping,
    markAsRead,
    sendMessage,
    updateMessage,
    editMessage,
    deleteMessage,
  } = useMessages(convId);

  const [input, setInput] = useState('');
  const [replyingTo, setReplyingTo] = useState<any | null>(null);
  const [infoMessageId, setInfoMessageId] = useState<string | null>(null);
  const [isAttachmentOpen, setIsAttachmentOpen] = useState(false);
  const [isPollModalOpen, setIsPollModalOpen] = useState(false);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [isActionPending, setIsActionPending] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const emojiToggleRef = useRef<HTMLButtonElement>(null);
  const composerInputRef = useRef<HTMLInputElement>(null);
  const prevConvIdRef = useRef<string>('');

  const infoMessage = infoMessageId
    ? messages.find((m) => m.id === infoMessageId) || null
    : null;

  useEffect(() => {
    setInfoMessageId(null);
    setReplyingTo(null);
    setIsEmojiPickerOpen(false);
  }, [convId]);

  // Fetch active conversation details
  const { data: convData, refetch: refetchConv } = useQuery({
    queryKey: ['conversation', convId],
    queryFn: async () => {
      const res = await api.get(`/api/messaging/conversations/${convId}/`);
      return res.data;
    },
    enabled: !!convId,
    retry: 1,
  });

  const filteredConversations = useMemo(() => {
    const baseList = Array.isArray(conversations) ? [...conversations] : [];

    // Synchronize active conversation detail & latest message preview into sidebar
    if (convData && convData.id) {
      const isPendingForMe =
        convData.status === 'pending_request' &&
        convData.requested_by?.toLowerCase() !== user?.username?.toLowerCase();
      const belongsInActiveTab =
        (activeTab === 'requests' && isPendingForMe) ||
        (activeTab === 'inbox' && !isPendingForMe);

      if (belongsInActiveTab) {
        const latestMsg = messages.length > 0 ? messages[messages.length - 1] : null;
        const syncedLastMsg = latestMsg
          ? {
              content: latestMsg.content || `[${latestMsg.type || 'Attachment'}]`,
              type: latestMsg.type || 'text',
              sender: latestMsg.sender ? { username: latestMsg.sender.username } : undefined,
              sender_username: latestMsg.sender?.username,
              created_at: latestMsg.created_at,
            }
          : convData.last_message;
        const syncedUpdatedAt = syncedLastMsg?.created_at || convData.updated_at;

        const idx = baseList.findIndex((c: any) => c.id === convData.id);
        if (idx >= 0) {
          baseList[idx] = {
            ...baseList[idx],
            ...convData,
            last_message: syncedLastMsg,
            updated_at: syncedUpdatedAt,
          };
        } else if (!convsLoading) {
          baseList.unshift({
            ...convData,
            last_message: syncedLastMsg,
            updated_at: syncedUpdatedAt,
          });
        }
      }
    }

    baseList.sort((a: any, b: any) => {
      const ta = new Date(a.last_message?.created_at || a.updated_at || a.created_at || 0).getTime();
      const tb = new Date(b.last_message?.created_at || b.updated_at || b.created_at || 0).getTime();
      return tb - ta;
    });

    const q = searchQuery.trim().toLowerCase();
    if (!q) return baseList;
    return baseList.filter((conv: any) => {
      const currentUsername = user?.username?.toLowerCase() || '';
      const other =
        conv.participants?.find(
          (p: any) => p.user?.username?.toLowerCase() !== currentUsername
        )?.user || conv.participants?.[0]?.user;
      const hay = `${other?.display_name || ''} ${other?.username || ''} ${
        conv.last_message?.content || ''
      }`.toLowerCase();
      return hay.includes(q);
    });
  }, [conversations, convData, messages, activeTab, convsLoading, searchQuery, user?.username]);

  const otherParticipant = convData?.participants?.find(
    (p: any) => p.user?.username?.toLowerCase() !== user?.username?.toLowerCase()
  )?.user;
  const otherUsername = otherParticipant?.username || '';
  const otherDisplayName = otherParticipant?.display_name || otherUsername || 'Direct Message';

  // Fetch target user presence respecting privacy settings
  const { data: presenceData } = useQuery({
    queryKey: ['presence', otherUsername],
    queryFn: async () => {
      const res = await api.get(`/api/messaging/presence/${otherUsername}/`);
      return res.data;
    },
    enabled: !!otherUsername,
    refetchInterval: 15000,
  });

  const isOtherUserOnline =
    (!!otherUsername &&
      onlineUsers.map((u) => u.toLowerCase()).includes(otherUsername.toLowerCase())) ||
    (presenceData?.is_online && !presenceData?.privacy_masked);

  const otherUserLastSeen =
    (otherUsername && lastSeenMap[otherUsername.toLowerCase()]) || presenceData?.last_seen;
  const isOtherUserTyping = !!otherUsername && !!typingUsers[otherUsername.toLowerCase()];

  // Smart auto-scroll: always scroll on conversation switch, otherwise only when near bottom
  useEffect(() => {
    if (!convId) return;
    const isNewConv = prevConvIdRef.current !== convId;
    prevConvIdRef.current = convId;

    const container = scrollContainerRef.current;
    if (!container) {
      bottomRef.current?.scrollIntoView({ behavior: isNewConv ? 'auto' : 'smooth' });
      return;
    }

    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    if (isNewConv || distanceFromBottom < 180) {
      bottomRef.current?.scrollIntoView({ behavior: isNewConv ? 'auto' : 'smooth' });
    }
  }, [messages, convId]);

  // Mark incoming messages as read when visible
  useEffect(() => {
    if (!convId || !user?.username || messages.length === 0) return;
    const myUsername = user.username.toLowerCase();
    const hasUnreadIncoming = messages.some(
      (m) =>
        m.sender?.username?.toLowerCase() !== myUsername &&
        !m.is_read &&
        m.status !== 'read'
    );
    if (!hasUnreadIncoming) return;

    const tryMarkRead = () => {
      if (document.visibilityState === 'visible') {
        markAsRead(user.username);
      }
    };

    tryMarkRead();
    window.addEventListener('focus', tryMarkRead);
    document.addEventListener('visibilitychange', tryMarkRead);
    return () => {
      window.removeEventListener('focus', tryMarkRead);
      document.removeEventListener('visibilitychange', tryMarkRead);
    };
  }, [convId, messages, user?.username, markAsRead]);

  const handleAcceptRequest = async () => {
    if (!convId) return;
    setIsActionPending(true);
    try {
      await api.post(`/api/messaging/conversations/${convId}/accept/`);
      await refetchConv();
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      queryClient.invalidateQueries({ queryKey: ['message-requests-count'] });
    } catch (err) {
      console.error('Failed to accept request:', err);
    } finally {
      setIsActionPending(false);
    }
  };

  const handleRejectRequest = async () => {
    if (!convId) return;
    setIsActionPending(true);
    try {
      await api.post(`/api/messaging/conversations/${convId}/reject/`);
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      queryClient.invalidateQueries({ queryKey: ['message-requests-count'] });
      router.push('/messages');
    } catch (err) {
      console.error('Failed to delete request:', err);
      setIsActionPending(false);
    }
  };

  const handleBlockRequest = async () => {
    if (!convId) return;
    setIsActionPending(true);
    try {
      await api.post(`/api/messaging/conversations/${convId}/block/`);
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      queryClient.invalidateQueries({ queryKey: ['message-requests-count'] });
      router.push('/messages');
    } catch (err) {
      console.error('Failed to block request:', err);
      setIsActionPending(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInput(val);

    if (user?.username && convId) {
      sendTyping(true, user.username);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        sendTyping(false, user.username);
      }, 1500);
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !user?.username || !convId) return;

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    sendTyping(false, user.username);

    sendMessage({
      content: input.trim(),
      type: 'text',
      username: user.username,
      reply_to: replyingTo ? { id: replyingTo.id } : undefined,
    });
    setInput('');
    setReplyingTo(null);
    setIsEmojiPickerOpen(false);
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
  };

  const handleSendAttachment = (payload: {
    type: string;
    content?: string;
    attachments?: any[];
    metadata?: any;
  }) => {
    if (!user?.username || !convId) return;
    sendMessage({
      ...payload,
      username: user.username,
      reply_to: replyingTo ? { id: replyingTo.id } : undefined,
    });
    setReplyingTo(null);
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
  };

  const handleSelectEmoji = (emoji: string) => {
    setInput((prev) => prev + emoji);
    setIsEmojiPickerOpen(false);
    setTimeout(() => composerInputRef.current?.focus(), 0);
  };

  return (
    <div className="flex h-[calc(100vh-4rem)] md:h-screen bg-background overflow-hidden">
      {/* LEFT PANEL: Conversation List */}
      <aside
        className={`${
          convId ? 'hidden md:flex' : 'flex'
        } w-full md:w-[340px] lg:w-[360px] md:border-r border-border flex-col shrink-0 bg-background`}
      >
        {/* Header */}
        <header className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 shrink-0">
          <h1 className="text-lg font-extrabold tracking-tight text-foreground">
            {t('messages.title')}
          </h1>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => {
              setStartError(null);
              setNewChatOpen(true);
            }}
            aria-label={t('messages.new_chat')}
            title={t('messages.new_chat')}
            className="rounded-full h-9 w-9 text-foreground hover:bg-secondary cursor-pointer"
          >
            <SquarePen className="w-4 h-4" />
          </Button>
        </header>

        {/* Search Conversations */}
        <div className="px-3 py-2.5 border-b border-border/60 shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Direct Messages"
              aria-label="Search Direct Messages"
              className="w-full h-9 pl-9 pr-8 rounded-full bg-secondary/70 border border-border/60 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Inbox / Message Requests Tabs */}
        <div className="flex border-b border-border text-xs font-semibold shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('inbox')}
            className={`flex-1 py-2.5 text-center transition-colors relative cursor-pointer ${
              activeTab === 'inbox'
                ? 'text-foreground font-bold'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary/30'
            }`}
          >
            <span>{t('messages.inbox')}</span>
            {activeTab === 'inbox' && (
              <div className="absolute bottom-0 left-6 right-6 h-0.5 bg-primary rounded-full" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('requests')}
            className={`flex-1 py-2.5 text-center transition-colors relative cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'requests'
                ? 'text-foreground font-bold'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary/30'
            }`}
          >
            <span>{t('messages.requests')}</span>
            {pendingRequestsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-primary text-primary-foreground leading-none">
                {pendingRequestsCount}
              </span>
            )}
            {activeTab === 'requests' && (
              <div className="absolute bottom-0 left-6 right-6 h-0.5 bg-primary rounded-full" />
            )}
          </button>
        </div>

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto divide-y divide-border/40">
          {authLoading || (Boolean(user) && convsLoading) ? (
            <div className="divide-y divide-border/40" aria-label="Loading conversations">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div key={idx} className="px-4 py-3.5 flex items-center gap-3 animate-pulse">
                  <div className="w-10 h-10 rounded-full bg-secondary shrink-0" />
                  <div className="flex-1 space-y-2 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="h-3.5 w-28 rounded bg-secondary" />
                      <div className="h-3 w-10 rounded bg-secondary/70" />
                    </div>
                    <div className="h-3 w-44 rounded bg-secondary/70" />
                  </div>
                </div>
              ))}
            </div>
          ) : !user ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-xs text-muted-foreground">
                Sign in to view your conversations.
              </p>
              <Link href="/login">
                <Button size="sm" className="rounded-full text-xs cursor-pointer">
                  Sign In
                </Button>
              </Link>
            </div>
          ) : convsError && filteredConversations.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-xs text-destructive font-medium">
                {(convsErrorObj as any)?.response?.data?.detail ||
                  (convsErrorObj as any)?.response?.data?.error ||
                  'Unable to load conversations right now.'}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => refetchConvs()}
                className="rounded-full text-xs cursor-pointer"
              >
                Retry
              </Button>
            </div>
          ) : filteredConversations.length > 0 ? (
            filteredConversations.map((conv: any) => (
              <ConversationItem
                key={conv.id}
                conversation={conv}
                active={conv.id === convId}
              />
            ))
          ) : searchQuery.trim() ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              No conversations matching &ldquo;{searchQuery.trim()}&rdquo;.
            </div>
          ) : (
            <EmptyState
              icon={Mail}
              title={
                activeTab === 'requests'
                  ? 'No message requests'
                  : 'No conversations yet. Start a new chat.'
              }
              description={
                activeTab === 'requests'
                  ? 'When people you do not follow send you messages, they will appear here.'
                  : 'Drop a line, share posts and media, and chat in real time with people on NOVA.'
              }
              actionLabel={activeTab === 'inbox' ? t('messages.new_chat') : undefined}
              onAction={
                activeTab === 'inbox'
                  ? () => {
                      setStartError(null);
                      setUserSearchQuery('');
                      setNewChatOpen(true);
                    }
                  : undefined
              }
            />
          )}
        </div>
      </aside>

      {/* RIGHT PANEL: Active Conversation OR Empty Placeholder */}
      <section
        className={`${
          convId ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 relative bg-background`}
      >
        {!convId ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-sm mx-auto space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <MessageSquarePlus className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-xl font-extrabold tracking-tight text-foreground">
                Select a message
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Choose from your existing conversations on the left, or start a new direct message.
              </p>
            </div>
            <Button
              type="button"
              onClick={() => {
                setStartError(null);
                setNewChatOpen(true);
              }}
              className="rounded-full px-5 h-10 font-semibold shadow-sm shadow-primary/20 cursor-pointer"
            >
              {t('messages.new_chat')}
            </Button>
          </div>
        ) : (
          <div className="flex-1 flex min-w-0 min-h-0 relative overflow-hidden">
            <div
              className={`flex-1 flex flex-col min-w-0 relative ${
                infoMessage ? 'hidden sm:flex' : 'flex'
              }`}
            >
              {/* Conversation Header */}
              <header className="sticky top-0 z-30 bg-background/90 backdrop-blur border-b border-border px-4 py-2.5 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <Link
                    href="/messages"
                    aria-label="Back to conversations"
                    className="md:hidden p-1.5 rounded-full hover:bg-secondary text-muted-foreground transition-colors shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </Link>

                  {otherParticipant && (
                    <Link href={`/profile/${otherUsername}`} className="relative shrink-0">
                      <UserAvatar user={otherParticipant} size="sm" />
                      {isOtherUserOnline && (
                        <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-background" />
                      )}
                    </Link>
                  )}

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h2 className="text-sm font-bold text-foreground truncate">
                        {otherDisplayName}
                      </h2>
                      {otherUsername && (
                        <span className="text-xs text-muted-foreground truncate">
                          @{otherUsername}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          isOtherUserOnline
                            ? 'bg-emerald-500'
                            : otherParticipant?.presence_status === 'active_recently'
                            ? 'bg-amber-500'
                            : otherUserLastSeen
                            ? 'bg-amber-500/80'
                            : 'bg-muted-foreground/60'
                        }`}
                      />
                      <span
                        className={
                          isOtherUserOnline
                            ? 'text-emerald-500 font-medium'
                            : otherParticipant?.presence_status === 'active_recently'
                            ? 'text-amber-500 font-medium'
                            : 'text-muted-foreground'
                        }
                      >
                        {isOtherUserOnline
                          ? 'Online'
                          : otherParticipant?.presence_status === 'active_recently'
                          ? 'Active recently'
                          : otherUserLastSeen
                          ? `Last seen ${formatDistanceToNowStrict(new Date(otherUserLastSeen), {
                              addSuffix: true,
                            })}`
                          : 'Offline'}
                      </span>
                    </div>
                  </div>
                </div>
              </header>

              {/* Message Request Banner for Recipient */}
              {convData?.status === 'pending_request' &&
                convData?.requested_by?.toLowerCase() !== user?.username?.toLowerCase() && (
                  <div className="bg-card border-b border-border p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-gradient-to-r from-primary/10 via-card to-card shrink-0">
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        @{otherUsername} sent you a message request
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        They won&apos;t know you&apos;ve seen their message until you accept.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleRejectRequest}
                        disabled={isActionPending}
                        className="rounded-full text-xs h-8 text-destructive hover:bg-destructive/10 cursor-pointer"
                      >
                        Delete
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleBlockRequest}
                        disabled={isActionPending}
                        className="rounded-full text-xs h-8 text-muted-foreground hover:bg-muted cursor-pointer"
                      >
                        Block
                      </Button>
                      <Button
                        size="sm"
                        onClick={handleAcceptRequest}
                        disabled={isActionPending}
                        className="rounded-full text-xs h-8 bg-primary text-white hover:bg-primary/90 font-medium cursor-pointer"
                      >
                        Accept
                      </Button>
                    </div>
                  </div>
                )}

              {/* Message Request Info Banner for Sender */}
              {convData?.status === 'pending_request' &&
                convData?.requested_by?.toLowerCase() === user?.username?.toLowerCase() && (
                  <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 text-xs text-amber-500 text-center font-medium shrink-0">
                    Message request sent. You can send more messages once @{otherUsername} accepts your request.
                  </div>
                )}

              {/* Messages Scroll Area */}
              <div
                ref={scrollContainerRef}
                className="flex-1 overflow-y-auto px-4 py-4 md:px-6 space-y-2.5"
              >
                {messagesLoading ? (
                  <div className="flex flex-col items-center justify-center py-20 gap-2">
                    <Loader2 className="w-5 h-5 animate-spin text-primary" />
                    <span className="text-xs text-muted-foreground">Loading messages...</span>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="text-center py-16 text-xs text-muted-foreground">
                    Say hello to start the conversation!
                  </div>
                ) : (
                  messages.map((msg, idx) => {
                    const prevMsg = idx > 0 ? messages[idx - 1] : null;
                    const currDay = msg.created_at
                      ? new Date(msg.created_at).toDateString()
                      : '';
                    const prevDay = prevMsg?.created_at
                      ? new Date(prevMsg.created_at).toDateString()
                      : '';
                    const showDateDivider = currDay && currDay !== prevDay;

                    return (
                      <React.Fragment key={msg.id}>
                        {showDateDivider && (
                          <div className="flex items-center justify-center my-3">
                            <span className="px-3 py-0.5 rounded-full bg-secondary/70 border border-border/50 text-[11px] font-medium text-muted-foreground">
                              {formatDateSeparator(msg.created_at)}
                            </span>
                          </div>
                        )}
                        <MessageBubble
                          message={msg}
                          isSelf={
                            msg.sender?.username?.toLowerCase() ===
                            user?.username?.toLowerCase()
                          }
                          currentUsername={user?.username || ''}
                          onUpdateMessage={updateMessage}
                          onEditMessage={editMessage}
                          onDeleteMessage={deleteMessage}
                          onReplyMessage={(m) => setReplyingTo(m)}
                          onMessageInfo={(m) => setInfoMessageId(m.id)}
                        />
                      </React.Fragment>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              {/* Real-time Typing Indicator Bar */}
              {isOtherUserTyping && (
                <div className="flex items-center gap-2 px-6 py-1.5 text-xs text-muted-foreground bg-card/40 border-t border-border/30 shrink-0">
                  <div className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce [animation-delay:-0.3s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce [animation-delay:-0.15s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" />
                  </div>
                  <span className="font-medium text-foreground">
                    {otherDisplayName} is typing...
                  </span>
                </div>
              )}

              {/* Emoji Picker Popover */}
              {isEmojiPickerOpen && (
                <div className="absolute bottom-16 right-4 z-40 animate-in fade-in zoom-in-95">
                  <EmojiPicker
                    onSelect={handleSelectEmoji}
                    onClose={() => setIsEmojiPickerOpen(false)}
                    toggleRef={emojiToggleRef}
                  />
                </div>
              )}

              {/* Bottom Input & Attachment Bar */}
              <div className="p-3 border-t border-border bg-card/60 backdrop-blur shrink-0">
                {replyingTo && (
                  <div className="flex items-center justify-between px-3 py-2 mb-2 bg-secondary/80 rounded-xl border border-border/80 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Reply className="w-3.5 h-3.5 text-primary shrink-0" />
                      <div className="min-w-0">
                        <span className="font-semibold text-foreground">
                          Replying to @{replyingTo.sender?.username || 'User'}
                        </span>
                        <p className="truncate text-muted-foreground text-[11px]">
                          {replyingTo.content ||
                            (replyingTo.attachments?.length
                              ? `[${replyingTo.type || 'Attachment'}]`
                              : 'Message')}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setReplyingTo(null)}
                      className="h-6 w-6 rounded-full hover:bg-background/80 text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
                      title="Cancel reply"
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                )}

                <form onSubmit={handleSendText} className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => {
                      setIsEmojiPickerOpen(false);
                      setIsAttachmentOpen(true);
                    }}
                    className="rounded-full h-9 w-9 shrink-0 hover:border-primary/50 text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                    title="Attach device file, video, audio, document"
                  >
                    <Paperclip className="w-4 h-4" />
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      setIsEmojiPickerOpen(false);
                      setIsPollModalOpen(true);
                    }}
                    className="rounded-full h-9 w-9 shrink-0 text-emerald-500 hover:bg-emerald-500/10 cursor-pointer"
                    title="Create Poll"
                  >
                    <BarChart2 className="w-4 h-4" />
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      setIsEmojiPickerOpen(false);
                      setIsAttachmentOpen(true);
                    }}
                    className="rounded-full h-9 w-9 shrink-0 text-rose-500 hover:bg-rose-500/10 cursor-pointer hidden sm:inline-flex"
                    title="AI Concept Art"
                  >
                    <Sparkles className="w-4 h-4" />
                  </Button>

                  <Input
                    ref={composerInputRef}
                    value={input}
                    onChange={handleInputChange}
                    placeholder={
                      otherUsername ? `Message @${otherUsername}...` : 'Start a new message'
                    }
                    className="rounded-full bg-secondary/50 border-border flex-1 text-sm h-10 px-4"
                  />

                  <Button
                    ref={emojiToggleRef}
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setIsEmojiPickerOpen((prev) => !prev)}
                    aria-label="Toggle composer emoji picker"
                    className={`rounded-full h-9 w-9 shrink-0 transition-colors cursor-pointer ${
                      isEmojiPickerOpen
                        ? 'text-primary bg-primary/10'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                    title="Emoji"
                  >
                    <Smile className="w-5 h-5" />
                  </Button>

                  <Button
                    type="submit"
                    size="icon"
                    disabled={!input.trim()}
                    aria-label="Send message"
                    className="rounded-full h-10 w-10 shrink-0 shadow-sm shadow-primary/20 bg-primary hover:bg-primary/90 text-white cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </Button>
                </form>
              </div>

              <CreatePollModal
                isOpen={isPollModalOpen}
                onClose={() => setIsPollModalOpen(false)}
                onSubmit={(pollData) => {
                  sendMessage({
                    type: 'poll',
                    metadata: {
                      question: pollData.question,
                      options: pollData.options,
                      is_multiple_choice: pollData.is_multiple_choice,
                      poll_type: pollData.is_multiple_choice ? 'multiple' : 'single',
                      total_votes: 0,
                    },
                    username: user?.username || '',
                    reply_to: replyingTo ? { id: replyingTo.id } : undefined,
                  });
                  setReplyingTo(null);
                }}
              />

              <AttachmentPickerModal
                isOpen={isAttachmentOpen}
                onClose={() => setIsAttachmentOpen(false)}
                conversationId={convId}
                onSendAttachment={handleSendAttachment}
              />
            </div>

            {infoMessage && (
              <MessageInfoPanel
                message={infoMessage}
                isSelf={
                  infoMessage.sender?.username?.toLowerCase() ===
                  user?.username?.toLowerCase()
                }
                onClose={() => setInfoMessageId(null)}
              />
            )}
          </div>
        )}
      </section>

      {/* New Message Dialog */}
      <Dialog
        open={newChatOpen}
        onOpenChange={(open) => {
          setNewChatOpen(open);
          if (!open) {
            setUserSearchQuery('');
            setUserSearchResults([]);
            setStartError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">New Message</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleStartChat} className="space-y-4 pt-2">
            <div>
              <label className="text-xs font-medium text-muted-foreground">
                Search NOVA Users
              </label>
              <div className="relative mt-1">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  placeholder="Search by name or @username..."
                  value={userSearchQuery}
                  onChange={(e) => {
                    setUserSearchQuery(e.target.value);
                    setRecipient(e.target.value);
                  }}
                  className="pl-8"
                />
              </div>
              {isSearchingUsers && (
                <p className="text-[11px] text-muted-foreground mt-1.5 flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Searching users...
                </p>
              )}
              {userSearchResults.length > 0 && (
                <div className="mt-2 max-h-44 overflow-y-auto rounded-lg border border-border divide-y divide-border/50 bg-background">
                  {userSearchResults.map((u: any) => {
                    const selected = recipient.toLowerCase() === (u.username || '').toLowerCase();
                    return (
                      <button
                        key={u.id || u.username}
                        type="button"
                        onClick={() => {
                          setRecipient(u.username);
                          setUserSearchQuery(u.username);
                        }}
                        className={`w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                          selected ? 'bg-primary/15' : 'hover:bg-secondary/60'
                        }`}
                      >
                        <UserAvatar user={u} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-foreground truncate">
                            {u.display_name || u.username}
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            @{u.username}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">
                Recipient Username
              </label>
              <Input
                placeholder="Selected or type @username (e.g. alex)"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                className="mt-1"
                required
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">
                Initial Message (optional)
              </label>
              <Input
                placeholder="Say something nice..."
                value={initialMsg}
                onChange={(e) => setInitialMsg(e.target.value)}
                className="mt-1"
              />
            </div>
            {startError && (
              <p className="text-xs text-destructive font-medium">{startError}</p>
            )}
            <Button
              type="submit"
              disabled={isStarting || !recipient.trim()}
              className="w-full cursor-pointer"
            >
              {isStarting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Starting conversation...
                </>
              ) : (
                'Start Conversation'
              )}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
