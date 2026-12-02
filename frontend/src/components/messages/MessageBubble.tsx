'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { format } from 'date-fns';
import {
  FileText,
  MapPin,
  Calendar,
  Check,
  CheckCheck,
  CheckSquare,
  Square,
  Circle,
  Dot,
  User as UserIcon,
  Download,
  ExternalLink,
  Sparkles,
  BarChart2,
  Smile,
  Maximize2,
  Plus,
  Edit2,
  Trash2,
  MoreHorizontal,
  Ban,
  X,
  Loader2,
  Reply,
  Info,
} from 'lucide-react';
import { XVideoPlayer } from '@/components/media/XVideoPlayer';
import { XAudioPlayer } from '@/components/media/XAudioPlayer';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { EmojiPicker } from './EmojiPicker';
import { api } from '@/lib/api';

interface MessageBubbleProps {
  message: any;
  isSelf: boolean;
  currentUsername?: string;
  onUpdateMessage?: (updated: any) => void;
  onEditMessage?: (messageId: string, newContent: string) => Promise<any>;
  onDeleteMessage?: (messageId: string, deleteType: 'for_everyone' | 'for_me') => Promise<any>;
  onReplyMessage?: (message: any) => void;
  onMessageInfo?: (message: any) => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isSelf,
  currentUsername = 'alice',
  onUpdateMessage,
  onEditMessage,
  onDeleteMessage,
  onReplyMessage,
  onMessageInfo,
}) => {
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [showReactionPicker, setShowReactionPicker] = useState(false);
  const [showFullEmojiPicker, setShowFullEmojiPicker] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(message.content || '');
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);
  const [showActionMenu, setShowActionMenu] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<'for_everyone' | 'for_me' | null>(null);
  const reactionContainerRef = useRef<HTMLDivElement>(null);
  const reactionToggleRef = useRef<HTMLButtonElement>(null);
  const actionMenuContainerRef = useRef<HTMLDivElement>(null);
  // Per-emoji in-flight lock: prevents duplicate API calls on rapid double-click
  const reactingRef = useRef<{ [emoji: string]: boolean }>({});

  useEffect(() => {
    if (!showReactionPicker && !showActionMenu) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowReactionPicker(false);
        setShowActionMenu(false);
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (showReactionPicker && reactionContainerRef.current && !reactionContainerRef.current.contains(target)) {
        setShowReactionPicker(false);
      }
      if (showActionMenu && actionMenuContainerRef.current && !actionMenuContainerRef.current.contains(target)) {
        setShowActionMenu(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [showReactionPicker, showActionMenu]);

  const handleSaveEdit = async () => {
    if (!editContent.trim() || isSubmittingEdit) return;
    setIsSubmittingEdit(true);
    try {
      if (onEditMessage) {
        await onEditMessage(message.id, editContent.trim());
      } else {
        const res = await api.patch(
          `/api/messaging/conversations/${message.conversation_id}/messages/${message.id}/`,
          { content: editContent.trim() }
        );
        if (onUpdateMessage) onUpdateMessage(res.data);
      }
      setIsEditing(false);
    } catch (err) {
      console.error('Failed to edit message:', err);
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  const handleDelete = async (deleteType: 'for_everyone' | 'for_me') => {
    setShowActionMenu(false);
    setShowDeleteConfirm(null);
    try {
      if (onDeleteMessage) {
        await onDeleteMessage(message.id, deleteType);
      } else {
        await api.delete(
          `/api/messaging/conversations/${message.conversation_id}/messages/${message.id}/?type=${deleteType}`
        );
        if (deleteType === 'for_everyone') {
          if (onUpdateMessage) {
            onUpdateMessage({
              ...message,
              is_deleted: true,
              content: 'This message was deleted',
              attachments: [],
              reactions: [],
            });
          }
        }
      }
    } catch (err) {
      console.error('Failed to delete message:', err);
    }
  };

  const time = message.created_at
    ? format(new Date(message.created_at), 'h:mm a')
    : '';

  const handleVote = async (optionId: string) => {
    try {
      const res = await api.post(
        `/api/messaging/conversations/${message.conversation_id}/messages/${message.id}/vote/`,
        { option_id: optionId, username: currentUsername }
      );
      if (onUpdateMessage) onUpdateMessage(res.data);
    } catch (err) {
      console.error('Vote error:', err);
    }
  };

  const handleRsvp = async (status: 'going' | 'maybe' | 'declined') => {
    try {
      const res = await api.post(
        `/api/messaging/conversations/${message.conversation_id}/messages/${message.id}/rsvp/`,
        { status, username: currentUsername }
      );
      if (onUpdateMessage) onUpdateMessage(res.data);
    } catch (err) {
      console.error('RSVP error:', err);
    }
  };

  const handleReact = useCallback(async (emoji: string) => {
    // Guard: ignore if a request for this emoji is already in flight
    if (reactingRef.current[emoji]) return;
    reactingRef.current[emoji] = true;

    setShowReactionPicker(false);
    setShowFullEmojiPicker(false);
    try {
      const res = await api.post(
        `/api/messaging/conversations/${message.conversation_id}/messages/${message.id}/react/`,
        { emoji, username: currentUsername }
      );
      // Update from the authoritative REST response (single source of truth).
      // The WS echo that arrives at the same time carries identical data — the
      // useMessages WS handler will also call setMessages, but React will coalesce
      // duplicate state if the reference is the same, so there is no double-render issue.
      if (onUpdateMessage) onUpdateMessage(res.data);
    } catch (err) {
      console.error('Reaction error:', err);
    } finally {
      // Release lock after a short debounce so rapid repeated clicks are still blocked
      setTimeout(() => {
        delete reactingRef.current[emoji];
      }, 400);
    }
  }, [message.conversation_id, message.id, currentUsername, onUpdateMessage]);

  const senderName = message.sender?.display_name || message.sender?.username || 'User';
  const senderAvatar = message.sender?.avatar;

  // Group reactions deduplicated by actor (user_id or username): { '🔥': { count, reacted } }
  const reactionCounts: { [emoji: string]: { count: number; reacted: boolean } } = {};
  const seenActors = new Set<string>();
  (message.reactions || []).forEach((r: any) => {
    const actorKey = String(r.user_id || r.username || '').toLowerCase();
    if (actorKey && seenActors.has(`${actorKey}:${r.emoji}`)) return;
    if (actorKey) seenActors.add(`${actorKey}:${r.emoji}`);

    if (!reactionCounts[r.emoji]) {
      reactionCounts[r.emoji] = { count: 0, reacted: false };
    }
    reactionCounts[r.emoji].count += 1;
    if (r.username?.toLowerCase() === currentUsername?.toLowerCase()) {
      reactionCounts[r.emoji].reacted = true;
    }
  });

  const isPollMultiple =
    message.metadata?.is_multiple_choice ||
    message.metadata?.poll_type === 'multiple';

  return (
    <div
      id={`msg-${message.id}`}
      className={`flex flex-col mb-4 group transition-all duration-300 rounded-2xl ${
        isSelf ? 'items-end' : 'items-start'
      }`}
    >
      {/* Sender indicator for 2-way conversation */}
      <div className="flex items-center gap-2 mb-1 px-1">
        {!isSelf && senderAvatar && (
          <img
            src={senderAvatar}
            alt={senderName}
            className="w-4 h-4 rounded-full object-cover"
          />
        )}
        <span className="text-[11px] font-medium text-muted-foreground">
          {isSelf ? 'You' : senderName}
        </span>
      </div>

      <div className="relative max-w-[85%] md:max-w-[70%]">
        {/* Main Content Bubble */}
        <div
          className={`rounded-2xl p-3.5 shadow-sm text-sm overflow-hidden ${
            message.is_deleted
              ? 'bg-muted/40 border border-border/50 text-muted-foreground italic rounded-2xl'
              : isSelf
              ? 'bg-primary text-white rounded-br-sm'
              : 'bg-card text-card-foreground border border-border/80 rounded-bl-sm'
          }`}
        >
          {/* Quoted Parent Reply Preview */}
          {message.reply_to && !message.is_deleted && (
            <div
              onClick={() => {
                const el = document.getElementById(`msg-${message.reply_to.id}`);
                if (el) {
                  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  el.classList.add('ring-2', 'ring-primary', 'bg-primary/5');
                  setTimeout(() => {
                    el.classList.remove('ring-2', 'ring-primary', 'bg-primary/5');
                  }, 1800);
                }
              }}
              className={`mb-2.5 p-2 rounded-xl text-xs border-l-3 cursor-pointer transition-opacity hover:opacity-85 ${
                isSelf
                  ? 'bg-black/25 border-white/80 text-white/95'
                  : 'bg-secondary/70 border-primary text-foreground'
              }`}
              title="Click to jump to original message"
            >
              <div className="flex items-center gap-1 font-semibold text-[11px] mb-0.5 opacity-90">
                <Reply className="w-3 h-3 rotate-180" />
                <span>
                  {message.reply_to.sender_display_name || `@${message.reply_to.sender_username}`}
                </span>
              </div>
              <p className="line-clamp-2 text-[11px] opacity-80 break-words">
                {message.reply_to.content || '[Attachment]'}
              </p>
            </div>
          )}

          {message.is_deleted ? (
            <div className="flex items-center gap-2 py-0.5 text-xs text-muted-foreground/80 not-italic">
              <Ban className="w-3.5 h-3.5 shrink-0 text-muted-foreground/60" />
              <span className="italic">This message was deleted</span>
            </div>
          ) : isEditing ? (
            <div className="space-y-2 py-0.5">
              <textarea
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                className="w-full text-xs p-2 rounded-xl bg-background text-foreground border border-border focus:outline-hidden focus:ring-1 focus:ring-primary resize-none min-h-[60px]"
                rows={2}
                autoFocus
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditing(false);
                    setEditContent(message.content || '');
                  }}
                  className="px-2.5 py-1 text-[11px] rounded-lg hover:bg-secondary text-muted-foreground font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={isSubmittingEdit || !editContent.trim()}
                  className="px-3 py-1 text-[11px] rounded-lg bg-primary text-white font-medium hover:bg-primary/90 disabled:opacity-50 cursor-pointer flex items-center gap-1 shadow-xs"
                >
                  {isSubmittingEdit ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                  <span>Save</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {message.content && (
                <p className="whitespace-pre-line leading-relaxed mb-2 break-words">
                  {message.content}
                </p>
              )}
            </>
          )}

          {/* 1. Image Attachment */}
          {message.type === 'image' && message.attachments?.[0] && (
            <div className="mt-1 rounded-xl overflow-hidden border border-border/40">
              <div
                onClick={() => setSelectedImage(message.attachments[0].url)}
                className="relative group cursor-zoom-in max-h-80 overflow-hidden"
              >
                <img
                  src={message.attachments[0].url}
                  alt={message.attachments[0].title || 'Photo'}
                  className="w-full h-auto object-cover max-h-80 transition-transform group-hover:scale-105"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
                  <Maximize2 className="w-5 h-5 text-white drop-shadow" />
                </div>
              </div>
            </div>
          )}

          {/* 2. GIF Attachment */}
          {message.type === 'gif' && message.attachments?.[0] && (
            <div className="mt-1 rounded-xl overflow-hidden border border-border/40 relative">
              <img
                src={message.attachments[0].url}
                alt={message.attachments[0].title || 'GIF'}
                className="w-full max-h-64 object-cover"
              />
              <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded text-[10px] font-bold bg-black/70 text-white backdrop-blur">
                GIF
              </span>
            </div>
          )}

          {/* 3. Video Attachment (XVideoPlayer) */}
          {message.type === 'video' && message.attachments?.[0] && (
            <div className="mt-1 w-full rounded-xl overflow-hidden">
              <XVideoPlayer
                id={`msg-vid-${message.id}`}
                src={message.attachments[0].url}
              />
            </div>
          )}

          {/* 4. Audio / Voice Note (XAudioPlayer) */}
          {message.type === 'audio' && message.attachments?.[0] && (
            <div className="mt-1 w-full">
              <XAudioPlayer
                id={`msg-aud-${message.id}`}
                src={message.attachments[0].url}
                title={message.attachments[0].title || 'Voice Note'}
                subtitle="Encrypted Audio Stream"
              />
            </div>
          )}

          {/* 5. Interactive Poll (Single Choice or Multiple Choice) */}
          {message.type === 'poll' && message.metadata && (
            <div className="mt-2 p-3.5 rounded-xl bg-background/60 border border-border/70 text-foreground space-y-3">
              {/* Poll Header & Type Badge */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                  <BarChart2 className="w-4 h-4" />
                  <span>POLL</span>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary/10 text-primary border border-primary/20">
                  {isPollMultiple ? (
                    <>
                      <CheckSquare className="w-3 h-3" />
                      Multiple Choice (Select all)
                    </>
                  ) : (
                    <>
                      <Circle className="w-2.5 h-2.5 fill-current" />
                      Single Choice (Pick one)
                    </>
                  )}
                </span>
              </div>

              {/* Question */}
              <p className="font-bold text-sm text-foreground">
                {message.metadata.question}
              </p>

              {/* Poll Options */}
              <div className="space-y-2 pt-1">
                {(message.metadata.options || []).map((opt: any) => {
                  const totalVotes =
                    message.metadata.total_votes ||
                    message.metadata.options.reduce(
                      (acc: number, o: any) => acc + (o.votes || 0),
                      0
                    ) ||
                    1;
                  const pct = Math.round(((opt.votes || 0) / totalVotes) * 100);
                  const hasVoted = (opt.voters || []).includes(currentUsername);

                  return (
                    <div
                      key={opt.id}
                      onClick={() => handleVote(opt.id)}
                      className={`relative overflow-hidden rounded-xl p-3 border cursor-pointer transition-all select-none ${
                        hasVoted
                          ? 'border-primary bg-primary/15 shadow-xs'
                          : 'border-border/70 hover:border-primary/50 bg-card/60'
                      }`}
                    >
                      {/* Animated Progress Bar Fill */}
                      <div
                        className="absolute inset-y-0 left-0 bg-primary/25 rounded-xl transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                      <div className="relative flex items-center justify-between text-xs z-10 gap-2">
                        <div className="flex items-center gap-2 min-w-0 font-medium">
                          {isPollMultiple ? (
                            hasVoted ? (
                              <CheckSquare className="w-4 h-4 text-primary shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-muted-foreground shrink-0" />
                            )
                          ) : (
                            <span
                              className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                hasVoted
                                  ? 'border-primary'
                                  : 'border-muted-foreground'
                              }`}
                            >
                              {hasVoted && (
                                <span className="w-2 h-2 rounded-full bg-primary" />
                              )}
                            </span>
                          )}
                          <span className="truncate">{opt.text}</span>
                        </div>
                        <span className="font-mono font-bold text-foreground shrink-0">
                          {pct}% ({opt.votes || 0})
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Footer voter total & note */}
              <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-1 border-t border-border/30">
                <span>
                  {isPollMultiple ? 'Select all that apply' : 'Select one option'}
                </span>
                <span>
                  {message.metadata.options?.reduce(
                    (a: number, o: any) => a + (o.votes || 0),
                    0
                  )}{' '}
                  votes total
                </span>
              </div>
            </div>
          )}

          {/* 6. Event Invitation */}
          {message.type === 'event' && message.metadata && (
            <div className="mt-2 rounded-xl overflow-hidden bg-background/50 border border-border/60 text-foreground">
              {message.metadata.cover_image && (
                <img
                  src={message.metadata.cover_image}
                  alt={message.metadata.title}
                  className="w-full h-32 object-cover"
                />
              )}
              <div className="p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                  <Calendar className="w-4 h-4" />
                  <span>EVENT INVITATION</span>
                </div>
                <h4 className="font-bold text-sm text-foreground">
                  {message.metadata.title}
                </h4>
                <div className="text-xs text-muted-foreground space-y-1">
                  <p className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-primary" />
                    <span>
                      {message.metadata.date} • {message.metadata.time}
                    </span>
                  </p>
                  <p className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-primary" />
                    <span>{message.metadata.location}</span>
                  </p>
                </div>

                {/* RSVP Actions */}
                <div className="pt-2 border-t border-border/40 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleRsvp('going')}
                    className={`flex-1 py-1 px-2 rounded-lg text-xs font-medium border transition-colors ${
                      message.metadata.rsvps?.going?.includes(currentUsername)
                        ? 'bg-primary text-white border-primary'
                        : 'border-border/60 hover:bg-primary/10'
                    }`}
                  >
                    Going ({message.metadata.rsvps?.going?.length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRsvp('maybe')}
                    className={`flex-1 py-1 px-2 rounded-lg text-xs font-medium border transition-colors ${
                      message.metadata.rsvps?.maybe?.includes(currentUsername)
                        ? 'bg-primary text-white border-primary'
                        : 'border-border/60 hover:bg-primary/10'
                    }`}
                  >
                    Maybe ({message.metadata.rsvps?.maybe?.length || 0})
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 7. Location Card */}
          {message.type === 'location' && message.metadata && (
            <div className="mt-2 rounded-xl overflow-hidden bg-background/50 border border-border/60 text-foreground">
              {message.metadata.map_preview && (
                <div className="relative h-28 w-full overflow-hidden">
                  <img
                    src={message.metadata.map_preview}
                    alt="Map"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                    <div className="p-2 rounded-full bg-primary text-white shadow-lg animate-bounce">
                      <MapPin className="w-5 h-5" />
                    </div>
                  </div>
                </div>
              )}
              <div className="p-3">
                <p className="font-bold text-xs text-foreground">
                  {message.metadata.name || 'Shared Location'}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {message.metadata.address}
                </p>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                    message.metadata.address ||
                      `${message.metadata.latitude},${message.metadata.longitude}`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary mt-2 hover:underline"
                >
                  <span>Open in Maps</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}

          {/* 8. Contact Card */}
          {message.type === 'contact' && message.metadata && (
            <div className="mt-2 p-3 rounded-xl bg-background/50 border border-border/60 text-foreground flex items-center gap-3">
              <div className="w-10 h-10 rounded-full overflow-hidden bg-secondary flex items-center justify-center shrink-0">
                {message.metadata.avatar ? (
                  <img
                    src={message.metadata.avatar}
                    alt={message.metadata.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <UserIcon className="w-5 h-5 text-muted-foreground" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-xs truncate">{message.metadata.name}</p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {message.metadata.role || `@${message.metadata.username}`}
                </p>
                <p className="text-[11px] text-primary truncate mt-0.5">
                  {message.metadata.phone || message.metadata.email}
                </p>
              </div>
            </div>
          )}

          {/* 9. Document / File Attachment */}
          {message.type === 'document' && message.attachments?.[0] && (
            <div className="mt-2 p-3 rounded-xl bg-background/50 border border-border/60 text-foreground flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-red-500/10 text-red-500 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-xs truncate">
                    {message.attachments[0].title || 'Document'}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {message.attachments[0].data?.file_size || 'File'}
                  </p>
                </div>
              </div>
              <a
                href={message.attachments[0].url}
                target="_blank"
                rel="noreferrer"
                download
                className="p-2 rounded-full hover:bg-secondary text-primary transition-colors shrink-0"
                title="Download Document"
              >
                <Download className="w-4 h-4" />
              </a>
            </div>
          )}

          {/* 10. AI Generated Image (Gemini) */}
          {message.type === 'ai_image' && message.attachments?.[0] && (
            <div className="mt-2 rounded-xl overflow-hidden bg-background/50 border border-border/60 text-foreground">
              <div className="p-2.5 pb-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-primary flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  AI Concept Art
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-mono">
                  {message.attachments[0].data?.model || 'Gemini 3.5'}
                </span>
              </div>
              <div
                onClick={() => setSelectedImage(message.attachments[0].url)}
                className="relative group cursor-zoom-in max-h-72 overflow-hidden"
              >
                <img
                  src={message.attachments[0].url}
                  alt={message.attachments[0].title || 'AI Image'}
                  className="w-full h-auto object-cover max-h-72 transition-transform group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
                  <Maximize2 className="w-5 h-5 text-white drop-shadow" />
                </div>
              </div>
              {message.attachments[0].data?.prompt && (
                <div className="p-2.5 bg-muted/30 border-t border-border/40">
                  <p className="text-[11px] text-muted-foreground italic line-clamp-2">
                    &quot;{message.attachments[0].data.prompt}&quot;
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Reaction Pill & Emoji Trigger */}
        <div className="flex items-center gap-1.5 mt-1 px-1">
          {!message.is_deleted && (
            <>
              {Object.entries(reactionCounts).map(([emoji, data]) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleReact(emoji)}
                  className={`px-2 py-0.5 rounded-full text-xs flex items-center border shadow-xs transition-transform active:scale-95 ${
                    data.reacted
                      ? 'bg-primary/15 border-primary/40 text-foreground font-semibold'
                      : 'bg-card border-border/60 hover:bg-card/80 text-muted-foreground'
                  }`}
                >
                  <span>{emoji}</span>
                </button>
              ))}

              {/* Quick Reply Button */}
              <button
                type="button"
                onClick={() => onReplyMessage && onReplyMessage(message)}
                className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary/60 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                title="Reply"
              >
                <Reply className="w-3.5 h-3.5" />
              </button>

              {/* Quick Reaction Button */}
              <div ref={reactionContainerRef} className="relative">
                <button
                  ref={reactionToggleRef}
                  type="button"
                  onClick={() => {
                    setShowFullEmojiPicker(false);
                    setShowReactionPicker((prev) => !prev);
                  }}
                  aria-label="Add reaction"
                  className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary/60 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                  title="Add reaction"
                >
                  <Smile className="w-3.5 h-3.5" />
                </button>

                {/* Quick Emoji Menu with Full Category Expander */}
                {showReactionPicker && (
                  <div className={`absolute bottom-6 ${isSelf ? 'right-0' : 'left-0'} z-30 p-1.5 rounded-2xl bg-card border border-border shadow-2xl flex items-center gap-1.5 backdrop-blur-md animate-in fade-in zoom-in-95`}>
                    {['❤️', '😂', '👍', '🔥', '😢', '😮', '🎉'].map((e) => (
                      <button
                        key={e}
                        type="button"
                        onClick={() => handleReact(e)}
                        className="hover:scale-125 transition-transform text-sm p-1 cursor-pointer"
                      >
                        {e}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setShowReactionPicker(false);
                        setShowFullEmojiPicker(true);
                      }}
                      className="p-1 rounded-full text-muted-foreground hover:text-primary hover:bg-secondary transition-colors cursor-pointer"
                      title="More emoji categories"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Full Category Emoji Picker Popover */}
                {showFullEmojiPicker && (
                  <div className={`absolute bottom-6 ${isSelf ? 'right-0' : 'left-0'} z-40 animate-in fade-in zoom-in-95`}>
                    <EmojiPicker
                      onSelect={handleReact}
                      onClose={() => setShowFullEmojiPicker(false)}
                      toggleRef={reactionToggleRef}
                    />
                  </div>
                )}
              </div>

              {/* Action Menu (Edit / Delete) */}
              <div ref={actionMenuContainerRef} className="relative">
                <button
                  type="button"
                  onClick={() => setShowActionMenu(!showActionMenu)}
                  className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary/60 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                  title="Message options"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>

                {showActionMenu && (
                  <div className={`absolute bottom-6 ${isSelf ? 'right-0' : 'left-0'} z-30 py-1 rounded-xl bg-card border border-border shadow-xl min-w-[150px] animate-in fade-in zoom-in-95 text-xs text-foreground`}>
                    <button
                      type="button"
                      onClick={() => {
                        setShowActionMenu(false);
                        if (onReplyMessage) onReplyMessage(message);
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-secondary flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <Reply className="w-3.5 h-3.5 text-muted-foreground" />
                      <span>Reply</span>
                    </button>
                    {isSelf && onMessageInfo && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowActionMenu(false);
                          onMessageInfo(message);
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-secondary flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Info className="w-3.5 h-3.5 text-muted-foreground" />
                        <span>Message info</span>
                      </button>
                    )}
                    {isSelf && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowActionMenu(false);
                          setIsEditing(true);
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-secondary flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Edit2 className="w-3.5 h-3.5 text-muted-foreground" />
                        <span>Edit message</span>
                      </button>
                    )}
                    {isSelf && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowActionMenu(false);
                          setShowDeleteConfirm('for_everyone');
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-destructive/10 text-destructive flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete for everyone</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setShowActionMenu(false);
                        handleDelete('for_me');
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-secondary flex items-center gap-2 cursor-pointer text-muted-foreground transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete for me</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground ml-auto pl-2">
            {message.edited && (
              <span className="text-[10px] text-muted-foreground/80 italic font-normal">
                (edited)
              </span>
            )}
            <span>{time}</span>
            {isSelf && !message.is_deleted && (
              <span
                title={
                  message.is_read || message.status === 'read'
                    ? 'Read'
                    : message.status === 'delivered'
                    ? 'Delivered'
                    : 'Sent'
                }
                className="inline-flex items-center"
              >
                {message.is_read || message.status === 'read' ? (
                  <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                ) : message.status === 'delivered' ? (
                  <CheckCheck className="w-3.5 h-3.5 text-muted-foreground" />
                ) : (
                  <Check className="w-3.5 h-3.5 text-muted-foreground" />
                )}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Lightbox Modal */}
      <Dialog open={!!selectedImage} onOpenChange={() => setSelectedImage(null)}>
        <DialogContent className="max-w-4xl p-0 bg-black/90 border-none overflow-hidden flex items-center justify-center">
          {selectedImage && (
            <img
              src={selectedImage}
              alt="Enlarged media"
              className="max-h-[85vh] max-w-full object-contain"
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Confirmation Dialog for Delete for everyone */}
      <Dialog open={!!showDeleteConfirm} onOpenChange={() => setShowDeleteConfirm(null)}>
        <DialogContent className="sm:max-w-xs p-5 bg-card border-border">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-foreground">Delete for everyone?</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground mt-1">
              This message will be deleted for both participants in this conversation.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-end gap-2 mt-4">
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(null)}
              className="px-3 py-1.5 text-xs rounded-xl hover:bg-secondary font-medium text-muted-foreground cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleDelete('for_everyone')}
              className="px-3 py-1.5 text-xs rounded-xl bg-destructive text-destructive-foreground font-semibold hover:bg-destructive/90 cursor-pointer shadow-xs"
            >
              Delete
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
