'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Home, Compass, Search, Bell, Mail, Bookmark,
  Users2, ListFilter, User, Settings, LogOut, PenSquare, Globe
} from 'lucide-react';
import { NexusLogo } from '@/components/common/NexusLogo';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { useAuthStore } from '@/store/auth';
import { useNotifications } from '@/hooks/useNotifications';
import { UserAvatar } from '@/components/user/UserAvatar';
import { Button } from '@/components/ui/button';

export const Sidebar: React.FC<{ onOpenCompose?: () => void }> = ({ onOpenCompose }) => {
  const pathname = usePathname();
  const { user, logout } = useAuthStore();
  const { unreadCount } = useNotifications();

  const navItems = [
    { label: 'Home', href: '/home', icon: Home },
    { label: 'Discover', href: '/discover', icon: Compass },
    { label: 'AI Pulse', href: '/pulse', icon: Globe },
    { label: 'Search', href: '/search', icon: Search },
    { label: 'Notifications', href: '/notifications', icon: Bell },
    { label: 'Messages', href: '/messages', icon: Mail },
    { label: 'Bookmarks', href: '/bookmarks', icon: Bookmark },
    { label: 'Communities', href: '/communities', icon: Users2 },
    { label: 'Lists', href: '/lists', icon: ListFilter },
    { label: 'Profile', href: user?.username ? `/profile/${user.username}` : '/profile', icon: User },
    { label: 'Settings', href: '/settings', icon: Settings },
  ];

  return (
    <aside className="sticky top-0 h-screen w-64 border-r border-border p-4 flex flex-col justify-between hidden md:flex shrink-0">
      <div className="space-y-4">
        {/* Brand */}
        <div className="px-3 py-2 flex items-center justify-between">
          <Link href="/home">
            <NexusLogo size={32} />
          </Link>
          <ThemeToggle />
        </div>

        {/* Navigation Links */}
        <nav className="space-y-1">
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== '/home' && pathname.startsWith(item.href));
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                href={item.href}
                className={`flex items-center gap-3.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-primary/10 text-primary font-semibold'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'text-primary' : ''}`} />
                <span>{item.label}</span>
                {item.label === 'Notifications' && unreadCount > 0 && (
                  <span className="ml-auto px-1.5 py-0.5 rounded-full text-[11px] font-bold bg-primary text-white">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Post Button */}
        <div className="pt-2 px-1">
          <Button
            onClick={onOpenCompose}
            className="w-full rounded-xl py-6 font-semibold shadow-md shadow-primary/20 gap-2 text-base"
          >
            <PenSquare className="w-5 h-5" />
            <span>Post</span>
          </Button>
        </div>
      </div>

      {/* User Footer Profile */}
      {user ? (
        <div className="border-t border-border pt-3 px-1 flex items-center justify-between">
          <Link
            href={`/profile/${user.username}`}
            className="flex items-center gap-2.5 hover:opacity-85 transition-opacity min-w-0"
          >
            <UserAvatar user={user} size="sm" />
            <div className="truncate">
              <p className="text-sm font-medium leading-none truncate">{user.display_name || user.username}</p>
              <p className="text-xs text-muted-foreground truncate mt-1">@{user.username}</p>
            </div>
          </Link>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => logout()}
            className="text-muted-foreground hover:text-destructive h-8 w-8 rounded-lg"
            title="Log out"
          >
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
      ) : (
        <div className="border-t border-border pt-3 px-1">
          <Button
            asChild
            variant="outline"
            className="w-full rounded-xl gap-2 font-semibold text-xs border-primary/40 hover:bg-primary/10 text-foreground py-5 cursor-pointer"
          >
            <Link href="/login">
              <LogOut className="w-4 h-4 text-primary rotate-180" />
              <span>Sign In / Log In</span>
            </Link>
          </Button>
        </div>
      )}
    </aside>
  );
};
