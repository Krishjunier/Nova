'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  MailCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { GoogleAuthButton } from '@/components/auth/GoogleAuthButton';
import { NexusLogo } from '@/components/common/NexusLogo';
import { AvatarCreatorModal } from '@/components/user/AvatarCreatorModal';
import { api } from '@/lib/api';
import { registerUser } from '@/lib/auth';
import { SUPPORTED_LANGUAGES, useI18n } from '@/lib/i18n';
import { useAuthStore } from '@/store/auth';
import { getSafeNextUrl } from '@/store/authPrompt';

const TOTAL_FORM_STEPS = 5;

const INTEREST_TOPICS = [
  'Technology',
  'AI & Robotics',
  'World News',
  'Sports',
  'Entertainment',
  'Gaming',
  'Business',
  'Science',
];

export default function RegisterPage() {
  const { setUser, user } = useAuthStore();
  const { dir, setAppLanguage } = useI18n();

  // 0 = Welcome screen (no step counter); 1..5 = 5-step registration flow
  const [step, setStep] = useState(0);
  const [nextUrl, setNextUrl] = useState('/home');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Step 1: Basic Info
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');

  // Step 2: Email Verification
  const [otp, setOtp] = useState('');
  const [verificationToken, setVerificationToken] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [emailSent, setEmailSent] = useState(true);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Step 3: Password
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Step 4: Username
  const [username, setUsername] = useState('');
  const [usernameValid, setUsernameValid] = useState(false);
  const [usernameAvailable, setUsernameAvailable] = useState<boolean | null>(null);
  const [usernameChecking, setUsernameChecking] = useState(false);
  const [usernameSuggestions, setUsernameSuggestions] = useState<string[]>([]);

  // Step 5: Optional Personalization & Profile Setup
  const [preferredLanguage, setPreferredLanguage] = useState('en');
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);
  const [avatarCreatorOpen, setAvatarCreatorOpen] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const rawNext = new URLSearchParams(window.location.search).get('next');
      setNextUrl(getSafeNextUrl(rawNext, '/home'));
    }
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // Seed username suggestion when entering Step 4
  useEffect(() => {
    if (step !== 4) return;
    const seed = displayName
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 18);
    if (!username && seed.length >= 3) {
      setUsername(seed);
    } else if (!username) {
      setUsername('nova_user');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Live username availability check on Step 4
  useEffect(() => {
    if (step !== 4) return;
    const clean = username.trim().toLowerCase();
    const timer = setTimeout(async () => {
      setUsernameChecking(true);
      try {
        const res = await api.get('/api/auth/username-availability/', {
          params: { username: clean, display_name: displayName },
        });
        setUsernameValid(Boolean(res.data?.valid));
        setUsernameAvailable(Boolean(res.data?.available));
        if (Array.isArray(res.data?.suggestions)) {
          setUsernameSuggestions(res.data.suggestions);
        }
      } catch {
        setUsernameAvailable(null);
      } finally {
        setUsernameChecking(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [username, displayName, step]);

  const sendOtpCode = async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await api.post('/api/auth/register/send-otp/', { email: email.trim() });
      setEmailSent(Boolean(res.data?.email_sent));
      setPreviewOtp(res.data?.preview_otp || null);
      setResendCooldown(30);
      return true;
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 404 || (status && status >= 500)) {
        setError('Verification service is temporarily unavailable. Please try again in a moment.');
      } else {
        setError(err?.response?.data?.error || err?.message || 'Could not send verification code.');
      }
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const handleStep1Next = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (dateOfBirth) {
      const dob = new Date(dateOfBirth);
      if (Number.isNaN(dob.getTime()) || dob > new Date()) {
        setError('Date of birth cannot be in the future.');
        return;
      }
    }
    const ok = await sendOtpCode();
    if (ok) setStep(2);
  };

  const handleStep2Verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otp.trim() || otp.trim().length < 6) {
      setError('Please enter the 6-digit verification code.');
      return;
    }
    setIsLoading(true);
    setError('');
    try {
      const res = await api.post('/api/auth/register/verify-otp/', {
        email: email.trim(),
        otp: otp.trim(),
      });
      if (res.data?.verified && res.data?.verification_token) {
        setVerificationToken(res.data.verification_token);
        setStep(3);
      } else {
        setError('Verification failed. Please try again.');
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || 'Invalid verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleStep3Next = (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== passwordConfirm) {
      setError('Passwords do not match.');
      return;
    }
    setError('');
    setStep(4);
  };

  const handleStep4CreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(cleanUsername)) {
      setError('Username must be 3–30 characters using letters, numbers, or underscores.');
      return;
    }
    if (usernameAvailable === false) {
      setError('That username is already taken. Please pick another.');
      return;
    }

    setIsLoading(true);
    setError('');
    try {
      const createdUser = await registerUser({
        username: cleanUsername,
        email: email.trim().toLowerCase(),
        display_name: displayName.trim(),
        date_of_birth: dateOfBirth || null,
        password,
        password_confirm: passwordConfirm,
        preferred_language: preferredLanguage,
        verification_token: verificationToken || undefined,
      });
      setUser(createdUser);
      setStep(5);
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.error) {
        setError(String(data.error));
      } else if (data && typeof data === 'object') {
        const firstKey = Object.keys(data)[0];
        const msg = Array.isArray(data[firstKey]) ? data[firstKey][0] : data[firstKey];
        setError(`${firstKey}: ${msg}`);
      } else {
        setError(err?.message || 'Could not create your account.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleImagePick = (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'avatar' | 'banner'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type.toLowerCase())) {
      toast.error('Please select a JPG, JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image must be 5 MB or smaller.');
      return;
    }
    const url = URL.createObjectURL(file);
    if (kind === 'avatar') {
      setAvatarFile(file);
      setAvatarPreview(url);
    } else {
      setBannerFile(file);
      setBannerPreview(url);
    }
  };

  const handleStep5Finish = async () => {
    setIsLoading(true);
    setError('');
    try {
      await setAppLanguage(preferredLanguage);
      if (typeof window !== 'undefined' && selectedInterests.length > 0) {
        try {
          localStorage.setItem('nova_interests', JSON.stringify(selectedInterests));
        } catch {}
      }

      if (user?.username && (bio.trim() || location.trim() || avatarFile || bannerFile)) {
        const formData = new FormData();
        if (bio.trim()) formData.append('bio', bio.trim());
        if (location.trim()) formData.append('location', location.trim());
        if (avatarFile) formData.append('avatar', avatarFile);
        if (bannerFile) formData.append('banner_image', bannerFile);

        const res = await api.patch(`/api/accounts/profile/${user.username}/`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        setUser(res.data);
      }
      window.location.href = nextUrl;
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || 'Could not save profile customizations.');
      setIsLoading(false);
    }
  };

  const passwordStrength = (() => {
    let score = 0;
    if (password.length >= 8) score++;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
    if (/\d/.test(password)) score++;
    if (/[^a-zA-Z0-9]/.test(password)) score++;
    return score;
  })();

  const canGoBack = step >= 1 && step <= 4;

  return (
    <div dir={dir} className="space-y-4">
      {/* Compact Header: Welcome screen has NO step counter or progress bar */}
      {step === 0 ? (
        <div className="flex items-center justify-between">
          <NexusLogo size={28} />
          <Link
            href="/home"
            className="p-1.5 rounded-full hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setError('');
                setStep((s) => Math.max(0, s - 1));
              }}
              disabled={!canGoBack}
              className={`p-1.5 rounded-full transition-colors ${
                canGoBack
                  ? 'hover:bg-secondary text-muted-foreground hover:text-foreground'
                  : 'opacity-0 pointer-events-none'
              }`}
              aria-label="Back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <span className="text-xs font-semibold text-muted-foreground">
              Step {step} of {TOTAL_FORM_STEPS}
            </span>

            <Link
              href="/home"
              className="p-1.5 rounded-full hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </Link>
          </div>

          <div className="h-1 w-full bg-secondary rounded-full overflow-hidden">
            <div
              className="h-full bg-primary transition-all duration-300 rounded-full"
              style={{ width: `${(step / TOTAL_FORM_STEPS) * 100}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 text-xs rounded-xl bg-destructive/10 text-destructive border border-destructive/20 font-medium">
          {error}
        </div>
      )}

      {/* WELCOME SCREEN (Step 0 — No step counter) */}
      {step === 0 && (
        <div className="space-y-5 pt-1">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
              Join the conversation.
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Connect with people, share your thoughts, and discover what’s happening around you.
            </p>
          </div>

          <div className="space-y-3">
            <GoogleAuthButton
              label="Continue with Google"
              nextUrl={nextUrl}
              onError={(msg) => setError(msg)}
              className="h-11 py-0"
            />

            <div className="relative flex items-center justify-center">
              <div className="border-t border-border/80 w-full" />
              <span className="bg-card px-3 text-[11px] uppercase tracking-wider text-muted-foreground font-semibold shrink-0">
                or
              </span>
              <div className="border-t border-border/80 w-full" />
            </div>

            <Button
              type="button"
              onClick={() => {
                setError('');
                setStep(1);
              }}
              className="w-full h-11 rounded-xl font-semibold text-sm shadow-md shadow-primary/20 transition-all"
            >
              Sign up with email
            </Button>
          </div>

          <p className="text-center text-xs text-muted-foreground pt-1">
            Already have an account?{' '}
            <Link
              href={`/login?next=${encodeURIComponent(nextUrl)}`}
              className="text-primary font-semibold hover:underline"
            >
              Sign in
            </Link>
          </p>
        </div>
      )}

      {/* STEP 1 OF 5: Basic Information */}
      {step === 1 && (
        <form onSubmit={handleStep1Next} className="space-y-4">
          <div>
            <h1 className="text-xl font-bold text-foreground">Create your account</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Enter your name, email, and date of birth.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-display-name">Name</Label>
            <Input
              id="reg-display-name"
              placeholder="Your name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={100}
              required
              className="rounded-xl"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-email">Email</Label>
            <Input
              id="reg-email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="rounded-xl"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-dob">Date of birth</Label>
            <Input
              id="reg-dob"
              type="date"
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              max={new Date().toISOString().split('T')[0]}
              className="rounded-xl"
            />
          </div>

          <Button type="submit" disabled={isLoading} className="w-full h-11 rounded-xl font-semibold">
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Continue'}
          </Button>
        </form>
      )}

      {/* STEP 2 OF 5: Email Verification */}
      {step === 2 && (
        <form onSubmit={handleStep2Verify} className="space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-primary">
              <MailCheck className="w-5 h-5" />
              <h1 className="text-xl font-bold text-foreground">Verify your email</h1>
            </div>
            <p className="text-xs text-muted-foreground">
              Enter the 6-digit code sent to <span className="text-foreground font-medium">{email}</span>.
            </p>
          </div>

          {!emailSent && previewOtp && (
            <div className="p-3 rounded-xl bg-primary/10 border border-primary/25 text-xs text-foreground">
              <p className="font-semibold text-primary">Verification Code Preview</p>
              <p className="text-muted-foreground mt-0.5">
                SMTP email delivery is not configured on this server. Use code:{' '}
                <span className="font-mono font-bold text-foreground tracking-widest">{previewOtp}</span>
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="reg-otp">Verification code</Label>
            <Input
              id="reg-otp"
              inputMode="numeric"
              maxLength={6}
              placeholder="000000"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
              className="rounded-xl text-center tracking-[0.4em] font-mono text-base"
            />
          </div>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              disabled={resendCooldown > 0 || isLoading}
              onClick={sendOtpCode}
              className="text-primary hover:underline disabled:text-muted-foreground disabled:no-underline font-medium"
            >
              {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
            </button>
          </div>

          <Button type="submit" disabled={isLoading} className="w-full h-11 rounded-xl font-semibold">
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Verify & Continue'}
          </Button>
        </form>
      )}

      {/* STEP 3 OF 5: Password Creation */}
      {step === 3 && (
        <form onSubmit={handleStep3Next} className="space-y-4">
          <div>
            <h1 className="text-xl font-bold text-foreground">Secure your account</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Create a password with at least 8 characters.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-password">Password</Label>
            <div className="relative">
              <Input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="rounded-xl pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Toggle password visibility"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {password && (
              <div className="space-y-1 pt-1">
                <div className="grid grid-cols-4 gap-1">
                  {[1, 2, 3, 4].map((lvl) => (
                    <div
                      key={lvl}
                      className={`h-1 rounded-full ${
                        passwordStrength >= lvl
                          ? passwordStrength >= 3
                            ? 'bg-emerald-500'
                            : 'bg-amber-500'
                          : 'bg-secondary'
                      }`}
                    />
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {passwordStrength <= 1 ? 'Weak' : passwordStrength === 2 ? 'Fair' : passwordStrength === 3 ? 'Good' : 'Strong'} password
                </p>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-password-confirm">Confirm password</Label>
            <div className="relative">
              <Input
                id="reg-password-confirm"
                type={showConfirmPassword ? 'text' : 'password'}
                placeholder="Repeat your password"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                required
                className="rounded-xl pr-10"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Toggle confirm password visibility"
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <Button type="submit" className="w-full h-11 rounded-xl font-semibold">
            Continue
          </Button>
        </form>
      )}

      {/* STEP 4 OF 5: Username Selection & Account Creation */}
      {step === 4 && (
        <form onSubmit={handleStep4CreateAccount} className="space-y-4">
          <div>
            <h1 className="text-xl font-bold text-foreground">Choose your username</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Pick a unique handle for your NOVA profile.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-username">Username</Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-medium">
                @
              </span>
              <Input
                id="reg-username"
                value={username}
                onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                placeholder="username"
                maxLength={30}
                required
                className="rounded-xl pl-7 pr-9"
              />
              <div className="absolute right-3 top-1/2 -translate-y-1/2">
                {usernameChecking ? (
                  <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                ) : usernameValid && usernameAvailable ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                ) : null}
              </div>
            </div>
            {username && !usernameChecking && (
              <p className={`text-[11px] ${usernameValid && usernameAvailable ? 'text-emerald-500' : 'text-amber-500'}`}>
                {!usernameValid
                  ? 'Use 3–30 letters, numbers, or underscores.'
                  : usernameAvailable
                  ? `@${username} is available`
                  : `@${username} is already taken`}
              </p>
            )}
          </div>

          {usernameSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {usernameSuggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => setUsername(sug)}
                  className="px-2.5 py-1 rounded-full text-xs bg-secondary/70 hover:bg-primary/15 hover:text-primary text-foreground border border-border/70 transition-colors"
                >
                  @{sug}
                </button>
              ))}
            </div>
          )}

          <Button
            type="submit"
            disabled={isLoading || usernameAvailable === false}
            className="w-full h-11 rounded-xl font-semibold shadow-md shadow-primary/20"
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create Account'}
          </Button>
        </form>
      )}

      {/* STEP 5 OF 5: Optional Profile Personalization */}
      {step === 5 && (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-bold text-foreground">Personalize your profile</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Optional — customize your photo, bio, language, and interests.
            </p>
          </div>

          {/* Compact Banner + Avatar Picker */}
          <div className="rounded-xl border border-border overflow-hidden bg-card/40">
            <div className="relative h-20 bg-gradient-to-r from-violet-600/30 via-indigo-600/20 to-purple-600/30">
              {bannerPreview && (
                <img src={bannerPreview} alt="Banner preview" className="w-full h-full object-cover" />
              )}
              <button
                type="button"
                onClick={() => bannerInputRef.current?.click()}
                className="absolute inset-0 bg-black/30 hover:bg-black/45 flex items-center justify-center text-white text-xs font-medium gap-1.5 transition-colors"
              >
                <ImagePlus className="w-4 h-4" />
                <span>{bannerPreview ? 'Change banner' : 'Add banner'}</span>
              </button>
              <input
                ref={bannerInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => handleImagePick(e, 'banner')}
              />
            </div>
            <div className="px-4 pb-2.5 -mt-7 flex items-end justify-between">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="relative w-14 h-14 rounded-full ring-4 ring-background bg-secondary overflow-hidden flex items-center justify-center group"
              >
                {avatarPreview ? (
                  <img src={avatarPreview} alt="Avatar preview" className="w-full h-full object-cover" />
                ) : (
                  <ImagePlus className="w-4 h-4 text-muted-foreground group-hover:text-primary" />
                )}
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => handleImagePick(e, 'avatar')}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAvatarCreatorOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-primary/15 text-primary hover:bg-primary/25 transition-colors"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Create Avatar</span>
                </button>
                <span className="text-[11px] text-muted-foreground">@{user?.username || username}</span>
              </div>
            </div>
          </div>

          <AvatarCreatorModal
            open={avatarCreatorOpen}
            onOpenChange={setAvatarCreatorOpen}
            onSave={(file, previewUrl) => {
              setAvatarFile(file);
              setAvatarPreview(previewUrl);
            }}
          />

          <div className="grid grid-cols-2 gap-2">
            <Input
              placeholder="Bio (optional)"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={200}
              className="rounded-xl text-xs h-9"
            />
            <Input
              placeholder="Location (optional)"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              maxLength={100}
              className="rounded-xl text-xs h-9"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="reg-lang" className="text-xs">Preferred language</Label>
            <select
              id="reg-lang"
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value)}
              className="w-full h-9 px-3 rounded-xl border border-input bg-background text-xs text-foreground"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nativeName} ({l.name})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {INTEREST_TOPICS.map((topic) => {
              const active = selectedInterests.includes(topic);
              return (
                <button
                  key={topic}
                  type="button"
                  onClick={() =>
                    setSelectedInterests((prev) =>
                      prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic]
                    )
                  }
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors flex items-center gap-1 ${
                    active
                      ? 'bg-primary text-white border-primary'
                      : 'bg-secondary/40 text-foreground border-border hover:border-primary/50'
                  }`}
                >
                  {active && <Check className="w-3 h-3" />}
                  <span>{topic}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                window.location.href = nextUrl;
              }}
              className="flex-1 rounded-xl h-10 text-xs"
            >
              Skip for now
            </Button>
            <Button
              type="button"
              disabled={isLoading}
              onClick={handleStep5Finish}
              className="flex-1 rounded-xl h-10 font-semibold text-xs"
            >
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Finish & enter NOVA'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
