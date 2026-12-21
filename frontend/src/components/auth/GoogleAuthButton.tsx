'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { signInWithGoogle } from '@/lib/firebase';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/components/ui/button';

interface GoogleAuthButtonProps {
  label?: string;
  onError?: (errMessage: string) => void;
  onSuccess?: (user: any) => void;
  nextUrl?: string;
  className?: string;
}

export const GoogleAuthButton: React.FC<GoogleAuthButtonProps> = ({
  label = 'Continue with Google',
  onError,
  onSuccess,
  nextUrl,
  className = '',
}) => {
  const router = useRouter();
  const { setUser } = useAuthStore();
  const [isLoading, setIsLoading] = useState(false);

  const handleGoogleSignIn = async () => {
    setIsLoading(true);
    try {
      const user = await signInWithGoogle();
      setUser(user);
      if (onSuccess) {
        onSuccess(user);
      } else {
        window.location.href = nextUrl || '/home';
      }
    } catch (err: any) {
      console.error('Google Sign-In Error:', err);
      const code = err?.code || '';
      let message = 'Failed to sign in with Google. Please try again.';
      
      if (code === 'auth/popup-closed-by-user') {
        message = 'Sign-in popup was closed before completing.';
      } else if (code === 'auth/cancelled-popup-request') {
        message = 'Only one popup request allowed at a time.';
      } else if (code === 'auth/network-request-failed') {
        message = 'Network connection issue. Please check your internet.';
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        message = `Google Sign-In is not authorized for "${host}". Add it under Firebase Console → Authentication → Settings → Authorized domains.`;
      } else if (err?.response?.status === 404) {
        message = 'Authentication backend is not connected yet. Check BACKEND_URL configuration.';
      } else if (err?.response?.status >= 500) {
        message = err?.response?.data?.error || 'Authentication server error. Please try again in a moment.';
      } else if (err?.message) {
        message = err.message;
      }

      if (onError) {
        onError(message);
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      disabled={isLoading}
      onClick={handleGoogleSignIn}
      className={`w-full py-5 rounded-xl border border-border/80 bg-card hover:bg-secondary/60 text-foreground font-semibold text-xs sm:text-sm flex items-center justify-center gap-3 shadow-xs transition-all hover:border-primary/40 ${className}`}
    >
      {isLoading ? (
        <Loader2 className="w-4 h-4 animate-spin text-primary" />
      ) : (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
          />
        </svg>
      )}
      <span>{isLoading ? 'Connecting to Google...' : label}</span>
    </Button>
  );
};
