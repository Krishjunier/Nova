'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Loader2, Heart, Repeat2, MessageCircle, Share2, Bookmark, PenSquare, UserPlus, Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NexusLogo } from '@/components/common/NexusLogo';
import { GoogleAuthButton } from '@/components/auth/GoogleAuthButton';
import { loginUser, registerUser } from '@/lib/auth';
import { useAuthStore } from '@/store/auth';
import { PendingActionType, useAuthPromptStore } from '@/store/authPrompt';
import { SUPPORTED_LANGUAGES, useI18n } from '@/lib/i18n';

const ACTION_COPY: Record<PendingActionType, { title: string; subtitle: string; Icon: React.ComponentType<{ className?: string }> }> = {
  like: {
    title: 'Like this post to share the love',
    subtitle: 'Join NOVA to like posts, follow creators, and join the conversation.',
    Icon: Heart,
  },
  repost: {
    title: 'Repost to amplify this to your followers',
    subtitle: 'Sign in or create an account to repost and share ideas on NOVA.',
    Icon: Repeat2,
  },
  comment: {
    title: 'Reply to join the conversation',
    subtitle: 'Sign in or create an account to post your reply.',
    Icon: MessageCircle,
  },
  share: {
    title: 'Sign in to share this post',
    subtitle: 'Join NOVA to share posts with your network and external platforms.',
    Icon: Share2,
  },
  bookmark: {
    title: 'Save posts for later',
    subtitle: 'Sign in or create an account to bookmark posts to your collection.',
    Icon: Bookmark,
  },
  create_post: {
    title: 'Share what’s happening',
    subtitle: 'Sign in or create a NOVA account to publish posts.',
    Icon: PenSquare,
  },
  follow: {
    title: 'Follow creators on NOVA',
    subtitle: 'Sign in or create an account to follow people and personalize your feed.',
    Icon: UserPlus,
  },
};

export const AuthPromptModal: React.FC = () => {
  const router = useRouter();
  const pathname = usePathname();
  const { setUser } = useAuthStore();
  const { setAppLanguage } = useI18n();
  const { isOpen, initialMode, pendingAction, closePrompt } = useAuthPromptStore();

  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [password, setPassword] = useState('');

  const [regForm, setRegForm] = useState({
    username: '',
    email: '',
    display_name: '',
    password: '',
    password_confirm: '',
    preferred_language: 'en',
  });

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setError('');
    }
  }, [isOpen, initialMode]);

  const copy = pendingAction?.type ? ACTION_COPY[pendingAction.type] : null;
  const ActionIcon = copy?.Icon || Sparkles;
  const returnTo = pendingAction?.returnTo || pathname || '/home';
  const encodedNext = encodeURIComponent(returnTo);

  const completeAuth = () => {
    closePrompt();
    if (pendingAction?.returnTo && pendingAction.returnTo !== pathname) {
      router.push(pendingAction.returnTo);
    } else if (pendingAction && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nova:pending-action', { detail: pendingAction }));
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usernameOrEmail || !password) {
      setError('Please fill in all fields.');
      return;
    }
    setIsLoading(true);
    setError('');
    try {
      const user = await loginUser({ username_or_email: usernameOrEmail, password });
      setUser(user);
      completeAuth();
    } catch (err: any) {
      setError(
        err?.response?.data?.non_field_errors?.[0] ||
          err?.response?.data?.detail ||
          err?.message ||
          'Invalid username/email or password.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (regForm.password !== regForm.password_confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (regForm.password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setIsLoading(true);
    setError('');
    try {
      const user = await registerUser(regForm);
      setUser(user);
      completeAuth();
    } catch (err: any) {
      const fieldErrors = err?.response?.data;
      if (typeof fieldErrors === 'object' && fieldErrors !== null) {
        const firstKey = Object.keys(fieldErrors)[0];
        const msg = Array.isArray(fieldErrors[firstKey]) ? fieldErrors[firstKey][0] : fieldErrors[firstKey];
        setError(`${firstKey}: ${msg}`);
      } else {
        setError(err?.message || 'Registration failed. Please check your information and try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && closePrompt()}>
      <DialogContent className="sm:max-w-md bg-card border-border p-6 max-h-[90vh] overflow-y-auto">
        <DialogHeader className="items-center text-center space-y-2">
          <div className="flex items-center justify-center gap-2">
            <NexusLogo size={28} />
            <div className="w-8 h-8 rounded-full bg-primary/15 text-primary flex items-center justify-center">
              <ActionIcon className="w-4 h-4" />
            </div>
          </div>
          <DialogTitle className="text-lg font-bold tracking-tight text-foreground">
            {copy?.title || 'Join NOVA today'}
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            {copy?.subtitle || 'Sign in or create an account to interact with posts on NOVA.'}
          </p>
        </DialogHeader>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-secondary/50 border border-border/60 mt-2">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
              mode === 'login'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
              mode === 'register'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Create account
          </button>
        </div>

        {error && (
          <div className="p-2.5 text-xs rounded-xl bg-destructive/10 text-destructive border border-destructive/20 font-medium">
            {error}
          </div>
        )}

        <GoogleAuthButton
          label={mode === 'login' ? 'Sign in with Google' : 'Sign up with Google'}
          onError={(msg) => setError(msg)}
          onSuccess={() => completeAuth()}
        />

        <div className="relative flex items-center justify-center">
          <div className="border-t border-border/80 w-full" />
          <span className="bg-card px-3 text-[10px] uppercase tracking-wider text-muted-foreground font-semibold shrink-0">
            or continue with email
          </span>
          <div className="border-t border-border/80 w-full" />
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleLoginSubmit} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="modal-identity" className="text-xs">Username or Email</Label>
              <Input
                id="modal-identity"
                type="text"
                placeholder="you@example.com or @username"
                value={usernameOrEmail}
                onChange={(e) => setUsernameOrEmail(e.target.value)}
                disabled={isLoading}
                required
                className="rounded-xl h-9 text-sm"
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label htmlFor="modal-password" className="text-xs">Password</Label>
                <Link href="/forgot-password" onClick={closePrompt} className="text-[11px] text-primary hover:underline">
                  Forgot password?
                </Link>
              </div>
              <Input
                id="modal-password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isLoading}
                required
                className="rounded-xl h-9 text-sm"
              />
            </div>
            <Button type="submit" disabled={isLoading} className="w-full rounded-xl h-10 font-semibold text-sm">
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Sign in'}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="modal-username" className="text-xs">Username</Label>
                <Input
                  id="modal-username"
                  placeholder="username"
                  value={regForm.username}
                  onChange={(e) => setRegForm((p) => ({ ...p, username: e.target.value }))}
                  disabled={isLoading}
                  required
                  className="rounded-xl h-9 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="modal-display-name" className="text-xs">Display Name</Label>
                <Input
                  id="modal-display-name"
                  placeholder="Your Name"
                  value={regForm.display_name}
                  onChange={(e) => setRegForm((p) => ({ ...p, display_name: e.target.value }))}
                  disabled={isLoading}
                  required
                  className="rounded-xl h-9 text-sm"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="modal-email" className="text-xs">Email</Label>
              <Input
                id="modal-email"
                type="email"
                placeholder="you@example.com"
                value={regForm.email}
                onChange={(e) => setRegForm((p) => ({ ...p, email: e.target.value }))}
                disabled={isLoading}
                required
                className="rounded-xl h-9 text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="modal-lang" className="text-xs">Preferred Language</Label>
              <select
                id="modal-lang"
                value={regForm.preferred_language}
                onChange={(e) => {
                  const val = e.target.value;
                  setRegForm((p) => ({ ...p, preferred_language: val }));
                  void setAppLanguage(val);
                }}
                disabled={isLoading}
                className="w-full h-9 px-3 rounded-xl border border-input bg-background text-xs text-foreground"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} ({l.name})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="modal-reg-pass" className="text-xs">Password</Label>
                <Input
                  id="modal-reg-pass"
                  type="password"
                  placeholder="Min 8 chars"
                  value={regForm.password}
                  onChange={(e) => setRegForm((p) => ({ ...p, password: e.target.value }))}
                  disabled={isLoading}
                  required
                  className="rounded-xl h-9 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="modal-reg-pass2" className="text-xs">Confirm</Label>
                <Input
                  id="modal-reg-pass2"
                  type="password"
                  placeholder="Repeat"
                  value={regForm.password_confirm}
                  onChange={(e) => setRegForm((p) => ({ ...p, password_confirm: e.target.value }))}
                  disabled={isLoading}
                  required
                  className="rounded-xl h-9 text-sm"
                />
              </div>
            </div>
            <Button type="submit" disabled={isLoading} className="w-full rounded-xl h-10 font-semibold text-sm">
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create account'}
            </Button>
          </form>
        )}

        <div className="flex items-center justify-center gap-4 pt-1 text-[11px] text-muted-foreground">
          <Link href={`/login?next=${encodedNext}`} onClick={closePrompt} className="hover:text-primary hover:underline">
            Full login page
          </Link>
          <span>·</span>
          <Link href={`/register?next=${encodedNext}`} onClick={closePrompt} className="hover:text-primary hover:underline">
            Full sign up page
          </Link>
        </div>
      </DialogContent>
    </Dialog>
  );
};
