'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  X,
  Camera,
  Loader2,
  ZoomIn,
  ZoomOut,
  Check,
  Calendar,
  MapPin,
  Link as LinkIcon,
  AtSign,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/auth';
import { api } from '@/lib/api';
import { UserAvatar } from '@/components/user/UserAvatar';
import { AvatarCreatorModal, type AvatarConfig } from '@/components/user/AvatarCreatorModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/lib/i18n';

interface CropTarget {
  type: 'avatar' | 'banner';
  src: string;
  fileName: string;
}

interface ImageCropModalProps {
  target: CropTarget | null;
  onCancel: () => void;
  onApply: (file: File, previewUrl: string) => void;
}

function ImageCropModal({ target, onCancel, onApply }: ImageCropModalProps) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number }>({
    x: 0,
    y: 0,
    ox: 0,
    oy: 0,
  });
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
    } else {
      setImgSize(null);
    }
  }, [target]);

  if (!target) return null;

  const isBanner = target.type === 'banner';
  const frameW = isBanner ? 420 : 260;
  const frameH = isBanner ? 140 : 260;

  const handlePointerDown = (e: React.PointerEvent) => {
    setDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      ox: offset.x,
      oy: offset.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    setOffset({
      x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setDragging(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handleConfirm = () => {
    const img = imgRef.current;
    if (!img) return;
    const natW = imgSize?.w || img.naturalWidth;
    const natH = imgSize?.h || img.naturalHeight;
    if (!natW || !natH) return;

    const outW = isBanner ? 1200 : 512;
    const outH = isBanner ? 400 : 512;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const baseScale = Math.max(frameW / natW, frameH / natH);
    const totalScale = baseScale * zoom;
    const drawW = natW * totalScale * (outW / frameW);
    const drawH = natH * totalScale * (outH / frameH);
    const centerX = outW / 2 + offset.x * (outW / frameW);
    const centerY = outH / 2 + offset.y * (outH / frameH);

    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], target.fileName, { type: 'image/jpeg' });
        const previewUrl = URL.createObjectURL(blob);
        onApply(file, previewUrl);
      },
      'image/jpeg',
      0.92
    );
  };

  const baseScale = imgSize ? Math.max(frameW / imgSize.w, frameH / imgSize.h) : 1;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-card border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-full hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
          <h2 className="text-sm font-bold text-foreground">
            {isBanner ? 'Edit header photo' : 'Edit profile photo'}
          </h2>
          <Button
            type="button"
            size="sm"
            onClick={handleConfirm}
            className="rounded-full h-8 px-4 text-xs font-semibold gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            Apply
          </Button>
        </div>

        <div className="p-6 flex flex-col items-center gap-5 bg-background/60">
          <p className="text-xs text-muted-foreground">
            Drag to reposition, use slider to zoom
          </p>

          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            style={{ width: frameW, height: frameH }}
            className={`relative overflow-hidden bg-black border-2 border-primary/70 select-none touch-none cursor-grab active:cursor-grabbing ${
              isBanner ? 'rounded-xl' : 'rounded-full'
            }`}
          >
            <img
              ref={imgRef}
              src={target.src}
              alt="Crop preview"
              draggable={false}
              onLoad={(e) => {
                const el = e.currentTarget;
                setImgSize({ w: el.naturalWidth, h: el.naturalHeight });
              }}
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: imgSize ? imgSize.w : 'auto',
                height: imgSize ? imgSize.h : 'auto',
                maxWidth: 'none',
                transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${
                  baseScale * zoom
                })`,
                transformOrigin: 'center center',
              }}
            />
          </div>

          <div className="flex items-center gap-3 w-full max-w-xs">
            <ZoomOut className="w-4 h-4 text-muted-foreground shrink-0" />
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              aria-label="Zoom"
              className="flex-1 accent-primary cursor-pointer"
            />
            <ZoomIn className="w-4 h-4 text-muted-foreground shrink-0" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function EditProfilePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, setUser, isLoading: authLoading } = useAuthStore();
  const { t } = useI18n();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [website, setWebsite] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');

  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);

  const [avatar3dFile, setAvatar3dFile] = useState<File | null>(null);
  const [avatar3dPreview, setAvatar3dPreview] = useState<string | null>(null);
  const [avatar3dConfig, setAvatar3dConfig] = useState<AvatarConfig | null>(null);

  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);
  const [removeBanner, setRemoveBanner] = useState(false);

  const [cropTarget, setCropTarget] = useState<CropTarget | null>(null);
  const [avatarCreatorOpen, setAvatarCreatorOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  const hydrateFromProfile = useCallback((profileData: any) => {
    setDisplayName(profileData.display_name || '');
    setUsername(profileData.username || '');
    setBio(profileData.bio || '');
    setLocation(profileData.location || '');
    setWebsite(profileData.website || '');
    setDateOfBirth(profileData.date_of_birth || '');
    if (profileData.avatar_config && Object.keys(profileData.avatar_config).length > 0) {
      setAvatar3dConfig(profileData.avatar_config);
    }
  }, []);

  // Load latest profile data from Django for the authenticated user
  useEffect(() => {
    if (authLoading) return;
    if (!user?.username) {
      router.replace('/login');
      return;
    }
    hydrateFromProfile(user);
    api
      .get(`/api/accounts/profile/${user.username}/`)
      .then((res) => {
        hydrateFromProfile(res.data);
      })
      .catch(() => {});
  }, [authLoading, user?.username, router, hydrateFromProfile]);

  const handleFileSelect = (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'avatar' | 'banner'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      toast.error('Please select a JPG, JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Image must be 10 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCropTarget({
          type,
          src: reader.result,
          fileName: type === 'banner' ? 'banner.jpg' : 'avatar.jpg',
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const validate = (): boolean => {
    const nextErrors: Record<string, string> = {};
    if (!displayName.trim()) {
      nextErrors.display_name = 'Name cannot be blank.';
    }
    const cleanUsername = username.trim();
    if (!cleanUsername) {
      nextErrors.username = 'Username is required.';
    } else if (!/^[a-zA-Z0-9_]+$/.test(cleanUsername)) {
      nextErrors.username = 'Username can only contain letters, numbers, and underscores.';
    }
    if (website.trim()) {
      try {
        const parsed = new URL(website.trim());
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          nextErrors.website = 'Website must start with http:// or https://';
        }
      } catch {
        nextErrors.website = 'Enter a valid URL (e.g. https://example.com).';
      }
    }
    if (dateOfBirth) {
      const dob = new Date(dateOfBirth);
      if (Number.isNaN(dob.getTime()) || dob > new Date()) {
        nextErrors.date_of_birth = 'Birth date cannot be in the future.';
      }
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !validate()) return;

    setIsSaving(true);
    try {
      const formData = new FormData();
      formData.append('display_name', displayName.trim());
      formData.append('username', username.trim());
      formData.append('bio', bio);
      formData.append('location', location.trim());
      formData.append('website', website.trim());
      formData.append('date_of_birth', dateOfBirth || '');

      if (avatarFile) {
        formData.append('avatar', avatarFile);
      } else if (removeAvatar) {
        formData.append('remove_avatar', 'true');
      }

      if (avatar3dFile) {
        formData.append('avatar_image', avatar3dFile);
      }
      if (avatar3dConfig) {
        formData.append('avatar_config', JSON.stringify(avatar3dConfig));
      }

      if (bannerFile) {
        formData.append('banner_image', bannerFile);
      } else if (removeBanner) {
        formData.append('remove_banner', 'true');
      }

      const res = await api.patch(
        `/api/accounts/profile/${user.username}/`,
        formData,
        {
          headers: { 'Content-Type': 'multipart/form-data' },
        }
      );

      setUser(res.data);
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['user-posts'] });
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      queryClient.invalidateQueries({ queryKey: ['discovery-feed'] });
      toast.success('Profile updated!');
      router.push(`/profile/${res.data.username}`);
    } catch (err: any) {
      const data = err?.response?.data;
      if (data && typeof data === 'object') {
        const fieldErrors: Record<string, string> = {};
        Object.entries(data).forEach(([key, val]) => {
          fieldErrors[key] = Array.isArray(val) ? String(val[0]) : String(val);
        });
        setErrors(fieldErrors);
        toast.error(Object.values(fieldErrors)[0] || 'Failed to update profile.');
      } else {
        toast.error('Failed to update profile.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  if (authLoading || !user) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const activeBanner = removeBanner ? null : bannerPreview || user.banner_image;
  const activeAvatar = removeAvatar ? null : avatarPreview || user.avatar;

  return (
    <div className="min-h-screen bg-background pb-12">
      <form onSubmit={handleSubmit}>
        {/* Sticky X-style Header */}
        <header className="sticky top-0 z-30 bg-background/85 backdrop-blur-md border-b border-border px-4 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              href={`/profile/${user.username}`}
              aria-label="Cancel and go back to profile"
              className="p-2 -ml-2 rounded-full hover:bg-secondary text-foreground transition-colors"
            >
              <X className="w-4 h-4" />
            </Link>
            <h1 className="text-base font-bold text-foreground">{t('profile.edit_profile')}</h1>
          </div>

          <Button
            type="submit"
            size="sm"
            disabled={isSaving}
            className="rounded-full px-5 h-8 text-xs font-bold shadow-sm"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                {t('profile.saving')}
              </>
            ) : (
              t('common.save')
            )}
          </Button>
        </header>

        {/* Header / Cover Photo */}
        <div className="relative h-44 sm:h-[260px] bg-gradient-to-r from-violet-600/30 via-indigo-600/20 to-purple-600/30 overflow-hidden">
          {activeBanner && (
            <img
              src={activeBanner}
              alt="Header banner preview"
              className="w-full h-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-black/35 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => bannerInputRef.current?.click()}
              aria-label="Upload header photo"
              title="Add header photo"
              className="w-11 h-11 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <Camera className="w-5 h-5" />
            </button>
            {activeBanner && (
              <button
                type="button"
                onClick={() => {
                  setBannerFile(null);
                  setBannerPreview(null);
                  setRemoveBanner(true);
                }}
                aria-label="Remove header photo"
                title="Remove header photo"
                className="w-11 h-11 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
          <input
            ref={bannerInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleFileSelect(e, 'banner')}
          />
        </div>

        {/* Profile Photo (112x112 overlapping bottom-left of cover, camera at bottom-right) */}
        <div className="px-4 pb-4 flex items-end justify-between gap-3 flex-wrap">
          <div className="relative w-28 h-28 -mt-14">
            <div className="w-28 h-28 rounded-full ring-4 ring-background overflow-hidden bg-card">
              <UserAvatar
                user={{ ...user, avatar: activeAvatar }}
                size="2xl"
                className="w-28 h-28 text-3xl"
              />
            </div>
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              aria-label="Upload profile photo"
              title="Change profile photo"
              className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-black/80 hover:bg-black text-white border-2 border-background flex items-center justify-center shadow-md transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4" />
            </button>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFileSelect(e, 'avatar')}
            />
          </div>

          <div className="flex items-center gap-2.5">
            {(avatar3dPreview || (user as any)?.avatar_image) && (
              <img
                src={avatar3dPreview || (user as any).avatar_image}
                alt="3D Avatar preview"
                className="w-9 h-9 rounded-full object-cover ring-2 ring-primary/40"
              />
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAvatarCreatorOpen(true)}
              className="rounded-full h-8 px-3.5 text-xs font-semibold gap-1.5 border-primary/40 hover:bg-primary/10 text-primary"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{avatar3dConfig || (user as any)?.avatar_image ? 'Edit 3D Avatar' : 'Create 3D Avatar'}</span>
            </Button>
          </div>
        </div>

        <AvatarCreatorModal
          open={avatarCreatorOpen}
          onOpenChange={setAvatarCreatorOpen}
          currentPhotoUrl={activeAvatar || user.avatar}
          initialConfig={avatar3dConfig}
          onSave={(file, previewUrl, cfg) => {
            setAvatar3dFile(file);
            setAvatar3dPreview(previewUrl);
            setAvatar3dConfig(cfg);
            toast.success('3D Avatar ready — click Save to apply!');
          }}
        />

        {/* Form Fields */}
        <div className="px-4 space-y-5 max-w-2xl">
          {/* Name */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="displayName" className="text-xs font-semibold text-muted-foreground">
                {t('profile.name')}
              </Label>
              <span className="text-[11px] text-muted-foreground">
                {displayName.length} / 100
              </span>
            </div>
            <Input
              id="displayName"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={100}
              className="rounded-xl h-11"
              placeholder="Your display name"
            />
            {errors.display_name && (
              <p className="text-xs text-destructive">{errors.display_name}</p>
            )}
          </div>

          {/* Username */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="username" className="text-xs font-semibold text-muted-foreground">
                {t('auth.username')}
              </Label>
              <span className="text-[11px] text-muted-foreground">
                Changed {Number((user as any)?.name_change_count || 0)} {Number((user as any)?.name_change_count || 0) === 1 ? 'time' : 'times'}
              </span>
            </div>
            <div className="relative">
              <AtSign className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                maxLength={150}
                className="rounded-xl h-11 pl-9"
                placeholder="username"
              />
            </div>
            {errors.username && (
              <p className="text-xs text-destructive">{errors.username}</p>
            )}
          </div>

          {/* Bio */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="bio" className="text-xs font-semibold text-muted-foreground">
                {t('profile.bio')}
              </Label>
              <span className="text-[11px] text-muted-foreground">
                {bio.length} / 500
              </span>
            </div>
            <Textarea
              id="bio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              rows={3}
              maxLength={500}
              className="rounded-xl resize-none"
              placeholder="Tell the universe about yourself..."
            />
            {errors.bio && <p className="text-xs text-destructive">{errors.bio}</p>}
          </div>

          {/* Location */}
          <div className="space-y-1.5">
            <Label htmlFor="location" className="text-xs font-semibold text-muted-foreground">
              {t('profile.location')}
            </Label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                id="location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                maxLength={100}
                className="rounded-xl h-11 pl-9"
                placeholder="City, Country"
              />
            </div>
          </div>

          {/* Website */}
          <div className="space-y-1.5">
            <Label htmlFor="website" className="text-xs font-semibold text-muted-foreground">
              {t('profile.website')}
            </Label>
            <div className="relative">
              <LinkIcon className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                id="website"
                type="url"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                maxLength={200}
                className="rounded-xl h-11 pl-9"
                placeholder="https://example.com"
              />
            </div>
            {errors.website && (
              <p className="text-xs text-destructive">{errors.website}</p>
            )}
          </div>

          {/* Birth date (Smooth Month / Day / Year Picker) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="dateOfBirth" className="text-xs font-semibold text-muted-foreground">
                Birth date
              </Label>
              <div className="flex items-center gap-3">
                {dateOfBirth && (
                  <span className="text-[11px] text-muted-foreground transition-opacity duration-200">
                    {new Date(`${dateOfBirth}T00:00:00`).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </span>
                )}
                {dateOfBirth && (
                  <button
                    type="button"
                    onClick={() => setDateOfBirth('')}
                    className="text-[11px] text-primary hover:underline cursor-pointer transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            {(() => {
              const parts = dateOfBirth ? dateOfBirth.split('-') : [];
              const y = parts[0] || '';
              const m = parts[1] || '';
              const d = parts[2] || '';
              const updateDob = (ny: string, nm: string, nd: string) => {
                if (!ny && !nm && !nd) {
                  setDateOfBirth('');
                  return;
                }
                const cy = ny || String(new Date().getFullYear() - 20);
                const cm = nm || '01';
                const cd = nd || '01';
                setDateOfBirth(`${cy}-${cm}-${cd}`);
              };
              const months = [
                'January', 'February', 'March', 'April', 'May', 'June',
                'July', 'August', 'September', 'October', 'November', 'December',
              ];
              const currentYear = new Date().getFullYear();
              const years = Array.from({ length: 100 }, (_, i) => String(currentYear - i));
              const days = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0'));
              return (
                <div className="grid grid-cols-3 gap-2 transition-all duration-200">
                  <select
                    aria-label="Birth month"
                    value={m}
                    onChange={(e) => updateDob(y, e.target.value, d)}
                    className="h-11 rounded-xl border border-input bg-background px-3 text-sm text-foreground transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-primary/40"
                  >
                    <option value="">Month</option>
                    {months.map((label, idx) => (
                      <option key={label} value={String(idx + 1).padStart(2, '0')}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Birth day"
                    value={d}
                    onChange={(e) => updateDob(y, m, e.target.value)}
                    className="h-11 rounded-xl border border-input bg-background px-3 text-sm text-foreground transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-primary/40"
                  >
                    <option value="">Day</option>
                    {days.map((dayVal) => (
                      <option key={dayVal} value={dayVal}>
                        {Number(dayVal)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Birth year"
                    value={y}
                    onChange={(e) => updateDob(e.target.value, m, d)}
                    className="h-11 rounded-xl border border-input bg-background px-3 text-sm text-foreground transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-primary/40"
                  >
                    <option value="">Year</option>
                    {years.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })()}
            {errors.date_of_birth && (
              <p className="text-xs text-destructive">{errors.date_of_birth}</p>
            )}
          </div>
        </div>
      </form>

      {/* Crop & Reposition Modal */}
      <ImageCropModal
        target={cropTarget}
        onCancel={() => setCropTarget(null)}
        onApply={(file, previewUrl) => {
          if (cropTarget?.type === 'banner') {
            setBannerFile(file);
            setBannerPreview(previewUrl);
            setRemoveBanner(false);
          } else {
            setAvatarFile(file);
            setAvatarPreview(previewUrl);
            setRemoveAvatar(false);
          }
          setCropTarget(null);
        }}
      />
    </div>
  );
}
