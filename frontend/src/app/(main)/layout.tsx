'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Sidebar } from '@/components/layout/Sidebar';
import { RightSidebar } from '@/components/layout/RightSidebar';
import { MobileNav } from '@/components/layout/MobileNav';
import { PostComposer } from '@/components/post/PostComposer';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Globe } from 'lucide-react';
import { useAuthStore } from '@/store/auth';
import { SUPPORTED_LANGUAGES, type SupportedLanguage, useI18n } from '@/lib/i18n';

export default function MainLayout({ children }: { children: React.ReactNode }) {
  const [composeOpen, setComposeOpen] = useState(false);
  const [langPromptOpen, setLangPromptOpen] = useState(false);
  const [selectedLang, setSelectedLang] = useState<SupportedLanguage>('en');
  const [savingLang, setSavingLang] = useState(false);
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const isMessagesRoute = pathname?.startsWith('/messages');
  const isBookmarksRoute = pathname?.startsWith('/bookmarks');
  const isPulseArticleRoute = pathname?.startsWith('/pulse/article/');
  const { user, initialize } = useAuthStore();
  const { t, dir, setAppLanguage } = useI18n();

  useEffect(() => {
    initialize();
  }, [initialize]);

  useEffect(() => {
    if (user && typeof window !== 'undefined') {
      if (sessionStorage.getItem('nova_prompt_language') === '1') {
        setLangPromptOpen(true);
      }
    }
  }, [user]);

  const handleSaveNewUserLanguage = async () => {
    setSavingLang(true);
    try {
      await setAppLanguage(selectedLang);
      queryClient.invalidateQueries({ queryKey: ['nexus-news'] });
      queryClient.invalidateQueries({ queryKey: ['nexus-news-overview'] });
    } finally {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('nova_prompt_language');
      }
      setSavingLang(false);
      setLangPromptOpen(false);
    }
  };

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

      {/* One-time Language Onboarding Modal for New Users */}
      <Dialog
        open={langPromptOpen}
        onOpenChange={(open) => {
          if (!open && typeof window !== 'undefined') {
            sessionStorage.removeItem('nova_prompt_language');
          }
          setLangPromptOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <Globe className="w-4 h-4 text-primary" />
              <span>Choose your preferred language</span>
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            NOVA will display the interface and global news in your selected language. You can change this anytime in Settings.
          </p>
          <div className="grid grid-cols-2 gap-2 py-2">
            {SUPPORTED_LANGUAGES.map((item) => {
              const active = selectedLang === item.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => setSelectedLang(item.code)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    active
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border/80 bg-background hover:border-primary/40 text-foreground/90'
                  }`}
                >
                  <p className="text-sm font-semibold">{item.nativeName}</p>
                  <p className="text-[11px] text-muted-foreground">{item.name}</p>
                </button>
              );
            })}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  sessionStorage.removeItem('nova_prompt_language');
                }
                setLangPromptOpen(false);
              }}
            >
              Keep English
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={savingLang}
              onClick={handleSaveNewUserLanguage}
              className="rounded-xl px-4"
            >
              {savingLang ? 'Saving...' : 'Continue'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
