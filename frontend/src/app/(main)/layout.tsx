'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Sidebar } from '@/components/layout/Sidebar';
import { RightSidebar } from '@/components/layout/RightSidebar';
import { MobileNav } from '@/components/layout/MobileNav';
import { PostComposer } from '@/components/post/PostComposer';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuthStore } from '@/store/auth';
import { useI18n } from '@/lib/i18n';

export default function MainLayout({ children }: { children: React.ReactNode }) {
  const [composeOpen, setComposeOpen] = useState(false);
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const isMessagesRoute = pathname?.startsWith('/messages');
  const isBookmarksRoute = pathname?.startsWith('/bookmarks');
  const isPulseArticleRoute = pathname?.startsWith('/pulse/article/');
  const { initialize } = useAuthStore();
  const { t, dir } = useI18n();

  useEffect(() => {
    initialize();
  }, [initialize]);

  return (
    <div className="min-h-screen bg-background flex justify-center overflow-x-hidden">
      <div className="w-full max-w-7xl flex justify-between">
        {/* Left Navigation Sidebar */}
        <Sidebar onOpenCompose={() => setComposeOpen(true)} />

        {/* Central Content Area */}
        <main
          dir={dir}
          className={`flex-1 min-w-0 min-h-screen pb-20 md:pb-0 ${
            isMessagesRoute
              ? 'max-w-5xl md:border-r border-border'
              : isPulseArticleRoute
              ? 'max-w-[960px] mx-auto w-full'
              : isBookmarksRoute
              ? 'max-w-3xl mx-auto md:border-r border-border'
              : 'max-w-2xl md:border-r border-border'
          }`}
        >
          {children}
        </main>

        {/* Right Sidebar (Trends, suggestions) */}
        {!isMessagesRoute && !isBookmarksRoute && !isPulseArticleRoute && <RightSidebar />}
      </div>

      {/* Mobile Bottom Navigation */}
      <MobileNav />

      {/* Floating Compose Modal */}
      <Dialog open={composeOpen} onOpenChange={setComposeOpen}>
        <DialogContent className="sm:max-w-lg p-0 bg-card border-border overflow-hidden">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle className="text-base font-semibold">{t('nav.create_post')}</DialogTitle>
          </DialogHeader>
          <PostComposer
            onPostCreated={() => {
              setComposeOpen(false);
              queryClient.invalidateQueries({ queryKey: ['feed'] });
              queryClient.invalidateQueries({ queryKey: ['trending-hashtags'] });
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
