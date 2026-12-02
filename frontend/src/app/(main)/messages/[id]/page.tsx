'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { formatDistanceToNowStrict } from 'date-fns';
import {
  ArrowLeft,
  Send,
  Loader2,
  Paperclip,
  Sparkles,
  Smile,
  Database,
  Users,
  BarChart2,
  Circle,
  Reply,
  X,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { UserAvatar } from '@/components/user/UserAvatar';
import { useMessages } from '@/hooks/useMessages';
import { useAuthStore } from '@/store/auth';
import { MessageBubble } from '@/components/messages/MessageBubble';
import { MessageInfoPanel } from '@/components/messages/MessageInfoPanel';
import { AttachmentPickerModal } from '@/components/messages/AttachmentPickerModal';
import { CreatePollModal } from '@/components/messages/CreatePollModal';
import { EmojiPicker } from '@/components/messages/EmojiPicker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export default function ChatViewPage() {
  const { id } = useParams() as { id: string };
  const { user } = useAuthStore();
  const {
    messages,
    isLoading,
    typingUsers,
    onlineUsers,
    lastSeenMap,
    sendTyping,
    markAsRead,
    sendMessage,
    updateMessage,
    editMessage,
    deleteMessage,
  } = useMessages(id);

  const [input, setInput] = useState('');
  const [replyingTo, setReplyingTo] = useState<any | null>(null);
  const [infoMessageId, setInfoMessageId] = useState<string | null>(null);

  const infoMessage = infoMessageId
    ? messages.find((m) => m.id === infoMessageId) || null
    : null;

  useEffect(() => {
    setInfoMessageId(null);
  }, [id]);
  const [isAttachmentOpen, setIsAttachmentOpen] = useState(false);
  const [isPollModalOpen, setIsPollModalOpen] = useState(false);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const emojiToggleRef = useRef<HTMLButtonElement>(null);
  const composerInputRef = useRef<HTMLInputElement>(null);
  const [isActionPending, setIsActionPending] = useState(false);

  // Close emoji picker when switching conversations
  useEffect(() => {
    setIsEmojiPickerOpen(false);
  }, [id]);

  // Fetch dynamic conversation details
  const { data: convData, refetch: refetchConv } = useQuery({
    queryKey: ['conversation', id],
    queryFn: async () => {
      const res = await api.get(`/api/messaging/conversations/${id}/`);
      return res.data;
    },
    enabled: !!id,
  });

  const handleAcceptRequest = async () => {
    setIsActionPending(true);
    try {
      await api.post(`/api/messaging/conversations/${id}/accept/`);
      await refetchConv();
    } catch (err: any) {
      console.error('Failed to accept request:', err);
    } finally {
      setIsActionPending(false);
    }
  };

  const handleRejectRequest = async () => {
    setIsActionPending(true);
    try {
      await api.post(`/api/messaging/conversations/${id}/reject/`);
      window.location.href = '/messages';
    } catch (err: any) {
      console.error('Failed to delete request:', err);
      setIsActionPending(false);
    }
  };

  const handleBlockRequest = async () => {
    setIsActionPending(true);
    try {
      await api.post(`/api/messaging/conversations/${id}/block/`);
      window.location.href = '/messages';
    } catch (err: any) {
      console.error('Failed to block request:', err);
      setIsActionPending(false);
    }
  };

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
    (!!otherUsername && onlineUsers.map((u) => u.toLowerCase()).includes(otherUsername.toLowerCase())) ||
    (presenceData?.is_online && !presenceData?.privacy_masked);

  const otherUserLastSeen = lastSeenMap[otherUsername.toLowerCase()] || presenceData?.last_seen;
  const isOtherUserTyping = !!otherUsername && !!typingUsers[otherUsername.toLowerCase()];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Mark incoming messages as read only when the tab is actively visible and there are unread incoming messages
  useEffect(() => {
    if (!user?.username || messages.length === 0) return;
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
  }, [messages, user?.username, markAsRead]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInput(val);

    if (user?.username) {
      sendTyping(true, user.username);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        sendTyping(false, user.username);
      }, 1500);
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !user?.username) return;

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
  };

  const handleSendAttachment = (payload: {
    type: string;
    content?: string;
    attachments?: any[];
    metadata?: any;
  }) => {
    if (!user?.username) return;
    sendMessage({
      ...payload,
      username: user.username,
      reply_to: replyingTo ? { id: replyingTo.id } : undefined,
    });
    setReplyingTo(null);
  };

  const handleSelectEmoji = (emoji: string) => {
    setInput((prev) => prev + emoji);
    setIsEmojiPickerOpen(false);
    setTimeout(() => composerInputRef.current?.focus(), 0);
  };

  return (
    <div className="flex h-[calc(100vh-4rem)] md:h-screen bg-background relative overflow-hidden">
      <div className={`flex-1 flex flex-col min-w-0 relative ${infoMessage ? 'hidden sm:flex' : 'flex'}`}>
        {/* Top Header */}
      <header className="sticky top-0 z-30 bg-background/90 backdrop-blur border-b border-border px-4 py-2.5 flex items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-3">
          <Link
            href="/messages"
            className="p-1.5 rounded-full hover:bg-secondary text-muted-foreground transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>

          {otherParticipant && (
            <Link href={`/profile/${otherUsername}`}>
              <UserAvatar user={otherParticipant} size="sm" />
            </Link>
          )}

          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold text-foreground">
                {otherDisplayName}
              </h1>
              {otherUsername && (
                <span className="text-xs text-muted-foreground">@{otherUsername}</span>
              )}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                <Database className="w-3 h-3" />
                MongoDB Atlas
              </span>
            </div>

            {/* Advanced Online / Offline Presence Status */}
            <div className="flex items-center gap-1.5 text-[11px] mt-0.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  isOtherUserOnline
                    ? 'bg-emerald-500 shadow-xs shadow-emerald-500/50'
                    : otherUserLastSeen
                    ? 'bg-amber-500/80'
                    : 'bg-muted-foreground'
                }`}
              />
              <span
                className={
                  isOtherUserOnline
                    ? 'text-emerald-500 font-semibold'
                    : 'text-muted-foreground'
                }
              >
                {isOtherUserOnline
                  ? 'Active Now'
                  : otherUserLastSeen
                  ? `Last seen ${formatDistanceToNowStrict(new Date(otherUserLastSeen), { addSuffix: true })}`
                  : 'Offline'}
              </span>
              <span className="text-muted-foreground">•</span>
              <span className="text-muted-foreground">Private 1-on-1 Chat</span>
            </div>
          </div>
        </div>
      </header>

      {/* Message Request Banner for Recipient */}
      {convData?.status === 'pending_request' &&
        convData?.requested_by?.toLowerCase() !== user?.username?.toLowerCase() && (
          <div className="bg-card border-b border-border p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-gradient-to-r from-primary/10 via-card to-card">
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
          <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2.5 text-xs text-amber-500 text-center font-medium">
            Message request sent. You can send more messages once @{otherUsername} accepts your request.
          </div>
        )}

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-3">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
            <span className="text-xs text-muted-foreground">
              Loading messages from MongoDB...
            </span>
          </div>
        ) : messages.length === 0 ? (
          <div className="text-center py-16 text-xs text-muted-foreground">
            Say hello to start the conversation!
          </div>
        ) : (
          messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              isSelf={
                msg.sender?.username?.toLowerCase() ===
                user?.username?.toLowerCase()
              }
              currentUsername={user?.username || ''}
              onUpdateMessage={updateMessage}
              onEditMessage={editMessage}
              onDeleteMessage={deleteMessage}
              onReplyMessage={(msg) => setReplyingTo(msg)}
              onMessageInfo={(msg) => setInfoMessageId(msg.id)}
            />
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Real-time Typing Indicator Bar */}
      {isOtherUserTyping && (
        <div className="flex items-center gap-2 px-6 py-1.5 text-xs text-muted-foreground bg-card/40 border-t border-border/30 animate-in fade-in">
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
      <div className="p-3 border-t border-border bg-card/60 backdrop-blur">
        {/* Active Quoted Reply Banner */}
        {replyingTo && (
          <div className="flex items-center justify-between px-3 py-2 mb-2 bg-secondary/80 rounded-xl border border-border/80 text-xs animate-in fade-in slide-in-from-bottom-2">
            <div className="flex items-center gap-2 min-w-0">
              <Reply className="w-3.5 h-3.5 text-primary shrink-0" />
              <div className="min-w-0">
                <span className="font-semibold text-foreground">
                  Replying to @{replyingTo.sender?.username || 'User'}
                </span>
                <p className="truncate text-muted-foreground text-[11px]">
                  {replyingTo.content || (replyingTo.attachments?.length ? `[${replyingTo.type || 'Attachment'}]` : 'Message')}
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
          {/* Main Attachment Trigger (Device files, polls, events) */}
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => {
              setIsEmojiPickerOpen(false);
              setIsAttachmentOpen(true);
            }}
            className="rounded-full h-9 w-9 shrink-0 hover:border-primary/50 text-muted-foreground hover:text-primary transition-colors"
            title="Attach device file, video, audio, document"
          >
            <Paperclip className="w-4 h-4" />
          </Button>

          {/* Quick Poll Creator Button */}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              setIsEmojiPickerOpen(false);
              setIsPollModalOpen(true);
            }}
            className="rounded-full h-9 w-9 shrink-0 text-emerald-500 hover:bg-emerald-500/10"
            title="Create Poll (Single / Multiple Choice)"
          >
            <BarChart2 className="w-4 h-4" />
          </Button>

          {/* Quick AI Generator Button */}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              setIsEmojiPickerOpen(false);
              setIsAttachmentOpen(true);
            }}
            className="rounded-full h-9 w-9 shrink-0 text-rose-500 hover:bg-rose-500/10"
            title="Gemini AI Concept Art Generator"
          >
            <Sparkles className="w-4 h-4" />
          </Button>

          {/* Text Input */}
          <Input
            ref={composerInputRef}
            value={input}
            onChange={handleInputChange}
            placeholder={otherUsername ? `Message @${otherUsername}...` : 'Start a message...'}
            className="rounded-full bg-secondary/50 border-border flex-1 text-sm h-10 px-4"
          />

          {/* Emoji Picker Trigger */}
          <Button
            ref={emojiToggleRef}
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setIsEmojiPickerOpen((prev) => !prev)}
            aria-label="Toggle composer emoji picker"
            className={`rounded-full h-9 w-9 shrink-0 transition-colors ${
              isEmojiPickerOpen
                ? 'text-primary bg-primary/10'
                : 'text-muted-foreground hover:text-foreground'
            }`}
            title="Different types of emojis"
          >
            <Smile className="w-5 h-5" />
          </Button>

          {/* Send Button */}
          <Button
            type="submit"
            size="icon"
            disabled={!input.trim()}
            className="rounded-full h-10 w-10 shrink-0 shadow-sm shadow-primary/20 bg-primary hover:bg-primary/90 text-white"
          >
            <Send className="w-4 h-4" />
          </Button>
        </form>
      </div>

      {/* Dedicated Poll Modal (Matching User Image with Toggle Button) */}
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

      {/* Full Attachment Drawer / Modal */}
      <AttachmentPickerModal
        isOpen={isAttachmentOpen}
        onClose={() => setIsAttachmentOpen(false)}
        conversationId={id}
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
  );
}
