'use client';

import React, { useState, useEffect } from 'react';
import { Sidebar } from '@/components/layout/Sidebar';
import { RightSidebar } from '@/components/layout/RightSidebar';
import { MobileNav } from '@/components/layout/MobileNav';
import { PostComposer } from '@/components/post/PostComposer';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuthStore } from '@/store/auth';

export default function MainLayout({ children }: { children: React.ReactNode }) {
  const [composeOpen, setComposeOpen] = useState(false);
  const { initialize } = useAuthStore();

  useEffect(() => {
    initialize();
  }, [initialize]);

  return (
    <div className="min-h-screen bg-background flex justify-center">
      <div className="w-full max-w-7xl flex justify-between">
        {/* Left Navigation Sidebar */}
        <Sidebar onOpenCompose={() => setComposeOpen(true)} />

        {/* Central Content Area */}
        <main className="flex-1 min-w-0 max-w-2xl border-r border-border min-h-screen pb-16 md:pb-0">
          {children}
        </main>

        {/* Right Sidebar (Trends, suggestions) */}
        <RightSidebar />
      </div>

      {/* Mobile Bottom Navigation */}
      <MobileNav />

      {/* Floating Compose Modal */}
      <Dialog open={composeOpen} onOpenChange={setComposeOpen}>
        <DialogContent className="sm:max-w-lg p-0 bg-card border-border overflow-hidden">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle className="text-base font-semibold">Create Post</DialogTitle>
          </DialogHeader>
          <PostComposer
            onPostCreated={() => {
              setComposeOpen(false);
              window.location.reload();
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
