'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Mail, Plus, Loader2, Database, Sparkles, MessageSquare } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { ConversationItem } from '@/components/messages/ConversationItem';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export default function MessagesPage() {
  const { user } = useAuthStore();
  const [activeTab, setActiveTab] = useState<'inbox' | 'requests'>('inbox');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [initialMsg, setInitialMsg] = useState('');
  const [isStarting, setIsStarting] = useState(false);

  // Pending requests count badge
  const { data: countData, refetch: refetchCount } = useQuery({
    queryKey: ['message-requests-count'],
    queryFn: async () => {
      const res = await api.get('/api/messaging/requests/count/');
      return res.data;
    },
    refetchInterval: 10000,
  });

  const pendingRequestsCount = countData?.count || 0;

  const { data: conversations, isLoading, refetch } = useQuery({
    queryKey: ['conversations', activeTab],
    queryFn: async () => {
      const res = await api.get(`/api/messaging/conversations/?filter=${activeTab}`);
      return res.data;
    },
  });

  const handleStartChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipient.trim()) return;
    setIsStarting(true);
    try {
      const res = await api.post('/api/messaging/conversations/', {
        recipient_username: recipient.trim(),
        initial_message: initialMsg.trim() || undefined,
      });
      setNewChatOpen(false);
      window.location.href = `/messages/${res.data.id}`;
    } catch (err) {
      console.error(err);
    } finally {
      setIsStarting(false);
    }
  };

  return (
    <div>
      {/* Header */}
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-3 flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-foreground">
              Direct Messages
            </h1>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
              <Database className="w-3 h-3" />
              MongoDB Atlas
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Private 1-on-1 conversations & message requests
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => setNewChatOpen(true)}
          className="rounded-full gap-1.5 h-8 px-3 text-xs shadow-sm shadow-primary/20 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          New Chat
        </Button>
      </header>

      {/* Tabs: Inbox vs Message Requests */}
      <div className="flex border-b border-border text-sm font-medium">
        <button
          type="button"
          onClick={() => setActiveTab('inbox')}
          className={`flex-1 py-3 text-center transition-colors relative cursor-pointer ${
            activeTab === 'inbox'
              ? 'text-foreground font-bold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <span>Messages</span>
          {activeTab === 'inbox' && (
            <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary rounded-full mx-8" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('requests')}
          className={`flex-1 py-3 text-center transition-colors relative cursor-pointer flex items-center justify-center gap-1.5 ${
            activeTab === 'requests'
              ? 'text-foreground font-bold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <span>Message Requests</span>
          {pendingRequestsCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-primary text-white">
              {pendingRequestsCount}
            </span>
          )}
          {activeTab === 'requests' && (
            <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary rounded-full mx-8" />
          )}
        </button>
      </div>

      {/* Conversations List */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-2">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
          <span className="text-xs text-muted-foreground">
            Fetching conversations from MongoDB Atlas...
          </span>
        </div>
      ) : conversations && conversations.length > 0 ? (
        <div className="divide-y divide-border/60">
          {conversations.map((conv: any) => (
            <ConversationItem key={conv.id} conversation={conv} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Mail}
          title={activeTab === 'requests' ? 'No message requests' : 'No direct messages yet'}
          description={
            activeTab === 'requests'
              ? 'When people you do not follow send you messages, they will appear here.'
              : 'Send private messages, share media, and chat in real-time with creators.'
          }
          actionLabel={activeTab === 'inbox' ? 'Start a Conversation' : undefined}
          onAction={activeTab === 'inbox' ? () => setNewChatOpen(true) : undefined}
        />
      )}

      {/* New Chat Dialog */}
      <Dialog open={newChatOpen} onOpenChange={setNewChatOpen}>
        <DialogContent className="sm:max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">New Message</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleStartChat} className="space-y-4 pt-2">
            <div>
              <label className="text-xs font-medium text-muted-foreground">
                Recipient Username
              </label>
              <Input
                placeholder="Enter username (e.g. alex)"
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
            <Button
              type="submit"
              disabled={isStarting || !recipient.trim()}
              className="w-full cursor-pointer"
            >
              {isStarting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Connecting to MongoDB...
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
