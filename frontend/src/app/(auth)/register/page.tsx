'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { registerUser } from '@/lib/auth';
import { useAuthStore } from '@/store/auth';
import { getSafeNextUrl } from '@/store/authPrompt';
import { GoogleAuthButton } from '@/components/auth/GoogleAuthButton';
import { SUPPORTED_LANGUAGES, useI18n } from '@/lib/i18n';

export default function RegisterPage() {
  const router = useRouter();
  const { setUser } = useAuthStore();
  const { t, dir, setAppLanguage } = useI18n();
  const [nextUrl, setNextUrl] = useState('/home');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const rawNext = new URLSearchParams(window.location.search).get('next');
      setNextUrl(getSafeNextUrl(rawNext, '/home'));
    }
  }, []);
  const [form, setForm] = useState({
    username: '',
    email: '',
    display_name: '',
    password: '',
    password_confirm: '',
    preferred_language: 'en',
  });
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.password !== form.password_confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (form.password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const user = await registerUser(form);
      setUser(user);
      window.location.href = nextUrl;
    } catch (err: any) {
      const fieldErrors = err?.response?.data;
      if (typeof fieldErrors === 'object' && fieldErrors !== null) {
        const firstKey = Object.keys(fieldErrors)[0];
        const msg = Array.isArray(fieldErrors[firstKey]) ? fieldErrors[firstKey][0] : fieldErrors[firstKey];
        setError(`${firstKey}: ${msg}`);
      } else if (err?.message) {
        setError(err.message);
      } else {
        setError('Registration failed. Please check your information and try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div dir={dir} className="space-y-6">
      <div className="text-center space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('auth.create_account')}</h1>
        <p className="text-xs text-muted-foreground">{t('auth.register_subtitle')}</p>
      </div>

      {error && (
        <div className="p-3 text-xs rounded-xl bg-destructive/10 text-destructive border border-destructive/20 font-medium">
          {error}
        </div>
      )}

      {/* Firebase Google Sign-Up */}
      <div className="space-y-4">
        <GoogleAuthButton
          label={t('auth.sign_up_google')}
          nextUrl={nextUrl}
          onError={(msg) => setError(msg)}
        />

        <div className="relative flex items-center justify-center">
          <div className="border-t border-border/80 w-full" />
          <span className="bg-background px-3 text-[11px] uppercase tracking-wider text-muted-foreground font-semibold shrink-0">
            {t('auth.or_register_email')}
          </span>
          <div className="border-t border-border/80 w-full" />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="space-y-1.5">
          <Label htmlFor="preferred_language">{t('auth.preferred_language')}</Label>
          <select
            id="preferred_language"
            name="preferred_language"
            value={form.preferred_language}
            onChange={(e) => {
              const val = e.target.value;
              setForm((prev) => ({ ...prev, preferred_language: val }));
              void setAppLanguage(val);
            }}
            disabled={isLoading}
            className="w-full h-10 px-3 rounded-xl border border-input bg-background text-sm text-foreground"
          >
            {SUPPORTED_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.nativeName} ({l.name})
              </option>
            ))}
          </select>
          <p className="text-[11px] text-muted-foreground">{t('auth.language_help')}</p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="username">{t('auth.username')}</Label>
          <Input
            id="username"
            name="username"
            placeholder="johndoe"
            value={form.username}
            onChange={handleChange}
            disabled={isLoading}
            required
            className="rounded-xl"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="display_name">Display Name</Label>
          <Input
            id="display_name"
            name="display_name"
            placeholder="John Doe"
            value={form.display_name}
            onChange={handleChange}
            disabled={isLoading}
            className="rounded-xl"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            placeholder="john@example.com"
            value={form.email}
            onChange={handleChange}
            disabled={isLoading}
            required
            className="rounded-xl"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            placeholder="At least 8 characters"
            value={form.password}
            onChange={handleChange}
            disabled={isLoading}
            required
            className="rounded-xl"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="password_confirm">Confirm Password</Label>
          <Input
            id="password_confirm"
            name="password_confirm"
            type="password"
            placeholder="Repeat password"
            value={form.password_confirm}
            onChange={handleChange}
            disabled={isLoading}
            required
            className="rounded-xl"
          />
        </div>

        <Button
          type="submit"
          disabled={isLoading}
          className="w-full rounded-xl py-5 font-semibold text-sm shadow-md shadow-primary/20 mt-2"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              {t('auth.creating_account')}
            </>
          ) : (
            t('auth.create_account')
          )}
        </Button>
      </form>

      <div className="text-center text-xs text-muted-foreground">
        {t('auth.already_account')}{' '}
        <Link href="/login" className="text-primary font-semibold hover:underline">
          {t('auth.sign_in_btn')}
        </Link>
      </div>
    </div>
  );
}
