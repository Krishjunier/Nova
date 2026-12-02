'use client';

import React, { useEffect } from 'react';
import { format, isToday, isYesterday } from 'date-fns';
import { X, Check, CheckCheck } from 'lucide-react';

interface MessageInfoPanelProps {
  message: any;
  isSelf: boolean;
  onClose: () => void;
}

function formatReceiptTime(iso?: string | null): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  if (isToday(date)) {
    return `Today at ${format(date, 'h:mm a')}`;
  }
  if (isYesterday(date)) {
    return `Yesterday at ${format(date, 'h:mm a')}`;
  }
  return format(date, 'MMM d, yyyy, h:mm a');
}

function getMessagePreviewText(message: any): string {
  if (message.is_deleted) return 'This message was deleted';
  if (message.content) return message.content;
  if (message.type === 'poll') return message.metadata?.question || '[Poll]';
  if (message.type === 'event') return message.metadata?.title || '[Event]';
  if (message.type === 'location') return message.metadata?.name || '[Location]';
  if (message.type === 'contact') return message.metadata?.name || '[Contact]';
  if (message.attachments?.length) {
    return `[${message.type ? message.type.charAt(0).toUpperCase() + message.type.slice(1) : 'Attachment'}]`;
  }
  return 'Message';
}

export const MessageInfoPanel: React.FC<MessageInfoPanelProps> = ({
  message,
  isSelf,
  onClose,
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!message) return null;

  const sentTime = message.created_at
    ? format(new Date(message.created_at), 'h:mm a')
    : '';

  const isRead = Boolean(message.is_read || message.status === 'read');
  const isDelivered = Boolean(
    isRead || message.status === 'delivered' || message.delivered_at
  );

  const readTimeDisplay = isRead ? formatReceiptTime(message.read_at) : '-';
  const deliveredTimeDisplay = isDelivered
    ? formatReceiptTime(message.delivered_at)
    : '-';

  return (
    <aside
      aria-label="Message info"
      className="w-full sm:w-80 md:w-96 shrink-0 border-l border-border bg-card flex flex-col h-full animate-in slide-in-from-right-4 duration-200 z-20"
    >
      {/* Header */}
      <div className="h-14 px-4 border-b border-border flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close message info"
          className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
        <h3 className="text-sm font-semibold text-foreground">Message info</h3>
      </div>

      {/* Message Preview Banner */}
      <div
        className="relative px-5 py-6 border-b border-border overflow-hidden bg-background/80"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.06) 1px, transparent 0)',
          backgroundSize: '20px 20px',
        }}
      >
        <div className={`flex ${isSelf ? 'justify-end' : 'justify-start'}`}>
          <div
            className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-sm shadow-sm ${
              isSelf
                ? 'bg-primary text-primary-foreground rounded-tr-sm'
                : 'bg-card border border-border text-foreground rounded-tl-sm'
            }`}
          >
            <p className="whitespace-pre-wrap break-words leading-relaxed">
              {getMessagePreviewText(message)}
            </p>
            <div
              className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                isSelf ? 'text-primary-foreground/80' : 'text-muted-foreground'
              }`}
            >
              <span>{sentTime}</span>
              {isSelf && !message.is_deleted && (
                <span className="inline-flex items-center">
                  {isRead ? (
                    <CheckCheck className="w-3.5 h-3.5 text-sky-300" />
                  ) : isDelivered ? (
                    <CheckCheck className="w-3.5 h-3.5 text-primary-foreground/75" />
                  ) : (
                    <Check className="w-3.5 h-3.5 text-primary-foreground/75" />
                  )}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Receipt Details */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 text-sm font-medium text-foreground">
            <CheckCheck className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Read</span>
          </div>
          <p className="pl-6.5 text-xs text-muted-foreground">
            {readTimeDisplay}
          </p>
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-2.5 text-sm font-medium text-foreground">
            <CheckCheck className="w-4 h-4 text-muted-foreground shrink-0" />
            <span>Delivered</span>
          </div>
          <p className="pl-6.5 text-xs text-muted-foreground">
            {deliveredTimeDisplay}
          </p>
        </div>
      </div>
    </aside>
  );
};
