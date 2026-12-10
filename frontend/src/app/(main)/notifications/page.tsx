'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useNotifications } from '@/hooks/useNotifications';
import { useAuthStore } from '@/store/auth';
import { useI18n } from '@/lib/i18n';
import { NotificationItem } from '@/components/notifications/NotificationItem';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { Button } from '@/components/ui/button';
import {
  Bell,
  CheckCheck,
  Loader2,
  Mail,
  AtSign,
  Layers,
  Settings,
  BellRing,
} from 'lucide-react';

type TabType = 'all' | 'unread' | 'messages' | 'mentions';

export default function NotificationsPage() {
  const { user } = useAuthStore();
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<TabType>('all');
  const {
    notifications,
    isLoading,
    error,
    unreadCount,
    browserPermission,
    requestBrowserPermission,
    markAsRead,
    markAllAsRead,
    refetch,
  } = useNotifications(activeTab);

  const tabs: { id: TabType; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'all', label: 'All', icon: Layers },
    { id: 'unread', label: 'Unread', icon: Bell },
    { id: 'messages', label: 'Messages', icon: Mail },
    { id: 'mentions', label: 'Mentions & Replies', icon: AtSign },
  ];

  return (
    <div className="min-h-screen bg-background">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur border-b border-border px-4 py-3 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-2.5">
          <h1 className="text-lg font-bold tracking-tight text-foreground">{t('notifications.title')}</h1>
          {unreadCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-primary text-white">
              {unreadCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {user && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={markAllAsRead}
                disabled={notifications.length === 0}
                className="text-xs text-primary hover:bg-primary/10 gap-1.5 h-8 rounded-full cursor-pointer"
                title="Mark all as read"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Mark all as read</span>
              </Button>
              <Link
                href="/settings"
                className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                title="Notification preferences"
              >
                <Settings className="w-4 h-4" />
              </Link>
            </>
          )}
        </div>
      </header>

      {/* Push Notification Permission Prompt Banner */}
      {user && browserPermission === 'default' && (
        <div className="mx-4 mt-3 p-3 bg-primary/10 border border-primary/20 rounded-2xl flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <BellRing className="w-4 h-4 text-primary shrink-0 animate-bounce" />
            <div>
              <p className="font-semibold text-foreground">Enable Browser Push Notifications</p>
              <p className="text-[11px] text-muted-foreground">Receive instant desktop alerts when someone messages or follows you.</p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={requestBrowserPermission}
            className="rounded-full text-xs h-7 px-3 bg-primary text-white hover:bg-primary/90 shrink-0 font-medium cursor-pointer"
          >
            Enable
          </Button>
        </div>
      )}

      {/* Filter Navigation Tabs */}
      {user && (
        <div className="flex border-b border-border px-2 sticky top-[53px] z-20 bg-background/95 backdrop-blur">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 py-3 px-2 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-all cursor-pointer ${
                  isActive
                    ? 'border-primary text-primary font-bold'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {tab.id === 'unread' && unreadCount > 0 && (
                  <span className="w-2 h-2 rounded-full bg-primary" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Content Area */}
      {!user ? (
        <EmptyState
          icon={Bell}
          title="Sign in to view notifications"
          description="Stay updated when someone interacts with your posts, replies, or follows your account."
          actionLabel="Sign In"
          onAction={() => (window.location.href = '/login')}
        />
      ) : isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-2">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
          <span className="text-xs text-muted-foreground">Loading notifications...</span>
        </div>
      ) : error ? (
        <ErrorState onRetry={() => refetch()} />
      ) : notifications && notifications.length > 0 ? (
        <div className="divide-y divide-border/60">
          {notifications.map((n: any) => (
            <NotificationItem key={n.id} notification={n} onMarkRead={markAsRead} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Bell}
          title={
            activeTab === 'unread'
              ? 'No unread notifications'
              : activeTab === 'messages'
              ? 'No message notifications'
              : activeTab === 'mentions'
              ? 'No mentions or replies yet'
              : 'No notifications yet'
          }
          description="When other users interact with your profile, send messages, or react, you'll see them here in real-time."
        />
      )}
    </div>
  );
}
