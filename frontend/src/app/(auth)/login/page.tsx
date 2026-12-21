'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { loginUser } from '@/lib/auth';
import { useAuthStore } from '@/store/auth';
import { getSafeNextUrl } from '@/store/authPrompt';
import { GoogleAuthButton } from '@/components/auth/GoogleAuthButton';
import { useI18n } from '@/lib/i18n';

export default function LoginPage() {
  const router = useRouter();
  const { setUser } = useAuthStore();
  const { t, dir } = useI18n();
  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [nextUrl, setNextUrl] = useState('/home');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const rawNext = new URLSearchParams(window.location.search).get('next');
      setNextUrl(getSafeNextUrl(rawNext, '/home'));
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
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
      window.location.href = nextUrl;
    } catch (err: any) {
      console.error('Login Error:', err);
      const status = err?.response?.status;
      setError(
        err?.response?.data?.non_field_errors?.[0] ||
        err?.response?.data?.detail ||
        (status === 404
          ? 'Authentication backend is not connected yet (BACKEND_URL is not configured on this deployment).'
          : err?.message) ||
        'Invalid username/email or password.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div dir={dir} className="space-y-6">
      <div className="text-center space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('auth.welcome_back')}</h1>
        <p className="text-xs text-muted-foreground">{t('auth.sign_in_subtitle')}</p>
      </div>

      {error && (
        <div className="p-3 text-xs rounded-xl bg-destructive/10 text-destructive border border-destructive/20 font-medium">
          {error}
        </div>
      )}

      {/* Firebase Google Sign-In */}
      <div className="space-y-4">
        <GoogleAuthButton
          label={t('auth.sign_in_google')}
          nextUrl={nextUrl}
          onError={(msg) => setError(msg)}
        />

        <div className="relative flex items-center justify-center">
          <div className="border-t border-border/80 w-full" />
          <span className="bg-background px-3 text-[11px] uppercase tracking-wider text-muted-foreground font-semibold shrink-0">
            {t('auth.or_continue_email')}
          </span>
          <div className="border-t border-border/80 w-full" />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="identity">{t('auth.username_or_email')}</Label>
          <Input
            id="identity"
            type="text"
            placeholder={t('auth.enter_username_email')}
            value={usernameOrEmail}
            onChange={(e) => setUsernameOrEmail(e.target.value)}
            disabled={isLoading}
            required
            className="rounded-xl"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">{t('auth.password')}</Label>
            <Link
              href="/forgot-password"
              className="text-xs text-primary hover:underline font-medium"
            >
              {t('auth.forgot_password')}
            </Link>
          </div>
          <Input
            id="password"
            type="password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isLoading}
            required
            className="rounded-xl"
          />
        </div>

        <Button
          type="submit"
          disabled={isLoading}
          className="w-full rounded-xl py-5 font-semibold text-sm shadow-md shadow-primary/20"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              {t('auth.signing_in')}
            </>
          ) : (
            t('auth.sign_in_btn')
          )}
        </Button>
      </form>

      <div className="text-center text-xs text-muted-foreground">
        {t('auth.no_account')}{' '}
        <Link href="/register" className="text-primary font-semibold hover:underline">
          {t('auth.create_account')}
        </Link>
      </div>
    </div>
  );
}
