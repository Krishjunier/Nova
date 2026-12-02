import React from 'react';
import Link from 'next/link';
import { NexusLogo } from '@/components/common/NexusLogo';
import { ThemeToggle } from '@/components/common/ThemeToggle';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col justify-between bg-gradient-to-b from-background via-card/30 to-background p-4 sm:p-6">
      <header className="flex justify-between items-center max-w-5xl w-full mx-auto py-2">
        <Link href="/login">
          <NexusLogo size={36} />
        </Link>
        <ThemeToggle />
      </header>

      <main className="flex-1 flex items-center justify-center my-8">
        <div className="w-full max-w-md p-6 sm:p-8 rounded-2xl bg-card border border-border shadow-xl shadow-primary/5">
          {children}
        </div>
      </main>

      <footer className="text-center text-xs text-muted-foreground py-4">
        © 2026 NOVA Inc. All rights reserved. Built for creators and communities.
      </footer>
    </div>
  );
}
