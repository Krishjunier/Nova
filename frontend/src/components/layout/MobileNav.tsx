'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Compass, Globe, Search, Bell, Mail, User } from 'lucide-react';
import { useAuthStore } from '@/store/auth';
import { useNotifications } from '@/hooks/useNotifications';
import { useI18n } from '@/lib/i18n';

export const MobileNav: React.FC = () => {
  const pathname = usePathname();
  const { user } = useAuthStore();
  const { unreadCount } = useNotifications();
  const { t, dir } = useI18n();

  const navItems = [
    { key: 'home', href: '/home', icon: Home, label: t('nav.home') },
    { key: 'pulse', href: '/pulse', icon: Globe, label: t('nav.pulse') },
    { key: 'discover', href: '/discover', icon: Compass, label: t('nav.discover') },
    { key: 'search', href: '/search', icon: Search, label: t('nav.search') },
    { key: 'alerts', href: '/notifications', icon: Bell, label: t('nav.alerts') },
    { key: 'messages', href: '/messages', icon: Mail, label: t('nav.messages') },
    { key: 'profile', href: user?.username ? `/profile/${user.username}` : '/profile', icon: User, label: t('nav.profile') },
  ];

  return (
    <div dir={dir} className="fixed bottom-0 left-0 right-0 z-40 bg-background/95 backdrop-blur border-t border-border flex items-center justify-around py-2 px-1.5 md:hidden">
      {navItems.map((item) => {
        const isActive = pathname === item.href;
        const Icon = item.icon;
        return (
          <Link
            key={item.key}
            href={item.href}
            className={`p-1.5 rounded-xl flex flex-col items-center gap-0.5 transition-colors relative min-w-0 ${
              isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
            }`}
            aria-label={item.label}
          >
            <div className="relative">
              <Icon className="w-5 h-5" />
              {item.href === '/notifications' && unreadCount > 0 && (
                <span className="absolute -top-1 -right-1.5 min-w-[14px] h-[14px] px-1 rounded-full bg-primary text-white text-[9px] font-bold flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </div>
            <span className="text-[10px] font-medium">{item.label}</span>
          </Link>
        );
      })}
    </div>
  );
};
