'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Loader2, RotateCcw, Shuffle, Sparkles, UserCheck, Wand2, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  Avatar3DCanvas,
  AvatarConfig,
  AVATAR_BG_OPTIONS,
  DEFAULT_AVATAR_CONFIG,
} from './Avatar3DCanvas';

export type { AvatarConfig };

const DEFAULT_CONFIG = DEFAULT_AVATAR_CONFIG;
const BG_OPTIONS = AVATAR_BG_OPTIONS;

const SKIN_TONES = ['#FFDBAC', '#F5CBA7', '#F1C27D', '#E0AC69', '#C68642', '#A66E38', '#8D5524', '#5C3818'];
const HAIR_COLORS = ['#1F1B24', '#4A2C18', '#8B4513', '#D4A017', '#CBD5E1', '#6C47FF', '#0EA5E9', '#E11D48'];
const EYE_COLORS = ['#2B2118', '#1E3A8A', '#065F46', '#4C1D95', '#78350F', '#334155'];
const OUTFIT_COLORS = ['#6C47FF', '#1E293B', '#0EA5E9', '#10B981', '#E11D48', '#F59E0B', '#EC4899', '#F8FAFC'];

const TABS = [
  { id: 'face', label: 'Skin & Face' },
  { id: 'hair', label: 'Hair' },
  { id: 'eyes', label: 'Eyes' },
  { id: 'mouth', label: 'Mouth & Beard' },
  { id: 'outfit', label: 'Outfit' },
  { id: 'extras', label: 'Extras' },
  { id: 'bg', label: 'Backdrop' },
] as const;

type TabId = (typeof TABS)[number]['id'];

interface AvatarCreatorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (file: File, previewUrl: string, config: AvatarConfig) => void;
  currentPhotoUrl?: string | null;
  initialConfig?: Partial<AvatarConfig> | null;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function closestColor(rgb: [number, number, number], palette: readonly string[]): string {
  let best = palette[0];
  let bestDist = Infinity;
  for (const hex of palette) {
    const [r2, g2, b2] = hexToRgb(hex);
    const d = (rgb[0] - r2) ** 2 + (rgb[1] - g2) ** 2 + (rgb[2] - b2) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = hex;
    }
  }
  return best;
}

function sampleRegionRgb(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number
): [number, number, number] {
  const data = ctx.getImageData(x0, y0, w, h).data;
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
    count++;
  }
  if (!count) return [128, 128, 128];
  return [Math.round(r / count), Math.round(g / count), Math.round(b / count)];
}

export const AvatarCreatorModal: React.FC<AvatarCreatorModalProps> = ({
  open,
  onOpenChange,
  onSave,
  currentPhotoUrl,
  initialConfig,
}) => {
  const [studioMode, setStudioMode] = useState<'ai' | 'customizer'>('ai');
  const [config, setConfig] = useState<AvatarConfig>({ ...DEFAULT_CONFIG, ...(initialConfig || {}) });
  const [activeTab, setActiveTab] = useState<TabId>('face');
  const [exporting, setExporting] = useState(false);
  const [analyzingPhoto, setAnalyzingPhoto] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  // AI 3D Avatar Generator state
  const [aiSourceFile, setAiSourceFile] = useState<File | null>(null);
  const [aiSourcePreview, setAiSourcePreview] = useState<string | null>(null);
  const [aiStyle, setAiStyle] = useState<'casual' | 'streetwear' | 'formal' | 'sporty' | 'cyberpunk'>('casual');
  const [aiBackdrop, setAiBackdrop] = useState<string>('NOVA Purple');
  const [aiPose, setAiPose] = useState<'wave_hi' | 'smile' | 'cool'>('wave_hi');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiResultUrl, setAiResultUrl] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (open && initialConfig && Object.keys(initialConfig).length > 0) {
      setConfig({ ...DEFAULT_CONFIG, ...initialConfig });
    }
  }, [open, initialConfig]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
    }
    return () => stopCamera();
  }, [open]);

  const applyPhotoToAvatar = (imgEl: HTMLImageElement | HTMLVideoElement, w: number, h: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(imgEl, 0, 0, 128, 128);

    const faceRgb = sampleRegionRgb(ctx, 44, 44, 40, 40);
    const hairRgb = sampleRegionRgb(ctx, 44, 14, 40, 20);
    const outfitRgb = sampleRegionRgb(ctx, 38, 100, 52, 24);
    const bgRgb = sampleRegionRgb(ctx, 4, 4, 24, 24);

    const matchedSkin = closestColor(faceRgb, SKIN_TONES);
    const matchedHair = closestColor(hairRgb, HAIR_COLORS);
    const matchedOutfit = closestColor(outfitRgb, OUTFIT_COLORS);
    const matchedBgHex = closestColor(
      bgRgb,
      BG_OPTIONS.map((b) => b.c1)
    );
    const matchedBg = BG_OPTIONS.find((b) => b.c1 === matchedBgHex)?.id || 'nova';
    const brightness = (faceRgb[0] + faceRgb[1] + faceRgb[2]) / 3;

    setConfig((prev) => ({
      ...prev,
      skinColor: matchedSkin,
      hairColor: matchedHair,
      outfitColor: matchedOutfit,
      bgId: matchedBg,
      eyeStyle: brightness > 150 ? 'happy' : 'classic',
      mouthStyle: brightness > 140 ? 'grin' : 'smile',
    }));
    toast.success('Generated avatar from photo! Fine-tune any trait below.');
  };

  const handleAnalyzePhotoUrl = async (url: string) => {
    setAnalyzingPhoto(true);
    try {
      let objectUrl: string | null = null;
      let loadSrc = url;
      if (url.startsWith('http')) {
        try {
          const resp = await fetch(url);
          const blob = await resp.blob();
          objectUrl = URL.createObjectURL(blob);
          loadSrc = objectUrl;
        } catch {
          // Fallback to direct crossOrigin image load
        }
      }
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          applyPhotoToAvatar(img, img.naturalWidth || 128, img.naturalHeight || 128);
        } catch {
          toast.error('Could not sample colors from this photo.');
        } finally {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          setAnalyzingPhoto(false);
        }
      };
      img.onerror = () => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        toast.error('Could not load photo for avatar conversion.');
        setAnalyzingPhoto(false);
      };
      img.src = loadSrc;
    } catch {
      setAnalyzingPhoto(false);
      toast.error('Could not convert photo to avatar.');
    }
  };

  const handleStartCamera = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      toast.error('Camera capture is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      toast.error('Camera permission denied or unavailable.');
    }
  };

  const handleSnapSelfie = () => {
    if (!videoRef.current) return;
    if (studioMode === 'ai') {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(videoRef.current, 0, 0, 512, 512);
        c.toBlob((blob) => {
          if (blob) {
            const f = new File([blob], `selfie-${Date.now()}.jpg`, { type: 'image/jpeg' });
            setAiSourceFile(f);
            setAiSourcePreview(URL.createObjectURL(blob));
            setAiResultUrl(null);
            setAiError(null);
          }
        }, 'image/jpeg', 0.92);
      }
      stopCamera();
      return;
    }
    applyPhotoToAvatar(videoRef.current, videoRef.current.videoWidth || 128, videoRef.current.videoHeight || 128);
    stopCamera();
  };

  const handleUploadPhotoPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const objUrl = URL.createObjectURL(file);
    if (studioMode === 'ai') {
      setAiSourceFile(file);
      setAiSourcePreview(objUrl);
      setAiResultUrl(null);
      setAiError(null);
      return;
    }
    void handleAnalyzePhotoUrl(objUrl);
  };

  const handleGenerateAiAvatar = async () => {
    if (aiGenerating) return;
    setAiGenerating(true);
    setAiError(null);
    try {
      const fd = new FormData();
      if (aiSourceFile) {
        fd.append('photo', aiSourceFile);
      }
      fd.append('style', aiStyle);
      fd.append('backdrop', aiBackdrop);
      fd.append('expression', aiPose);

      const res = await api.post('/api/accounts/avatar/generate/', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 65_000,
      });
      if (res.data?.image_data_url) {
        setAiResultUrl(res.data.image_data_url);
        toast.success('AI 3D Avatar generated!');
      } else {
        setAiError('No image returned by AI provider. Please retry or switch to 3D Customizer.');
      }
    } catch (err: any) {
      const status = err?.response?.status;
      const msg =
        status === 429
          ? "AI image generation is temporarily unavailable because the image provider's quota has been exceeded."
          : err?.response?.data?.error || 'AI image generation is temporarily unavailable right now.';
      setAiError(msg);
    } finally {
      setAiGenerating(false);
    }
  };

  const handleSaveAiAvatar = async () => {
    if (!aiResultUrl) return;
    setExporting(true);
    try {
      const resp = await fetch(aiResultUrl);
      const blob = await resp.blob();
      const file = new File([blob], `nova-ai-3d-avatar-${Date.now()}.png`, { type: blob.type || 'image/png' });
      const previewUrl = URL.createObjectURL(blob);
      onSave(file, previewUrl, config);
      onOpenChange(false);
    } catch {
      toast.error('Failed to prepare generated 3D avatar.');
    } finally {
      setExporting(false);
    }
  };

  const bg = BG_OPTIONS.find((b) => b.id === config.bgId) || BG_OPTIONS[0];

  const randomize = () => {
    const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
    setConfig({
      bgId: pick(BG_OPTIONS).id,
      skinColor: pick(SKIN_TONES),
      faceShape: pick(['oval', 'round', 'square']),
      hairStyle: pick(['fade', 'wavy', 'long', 'curly', 'spiky', 'bob', 'bald']),
      hairColor: pick(HAIR_COLORS),
      eyeStyle: pick(['classic', 'happy', 'wink', 'cool']),
      eyeColor: pick(EYE_COLORS),
      eyebrowStyle: pick(['natural', 'arched', 'bold']),
      mouthStyle: pick(['smile', 'grin', 'smirk', 'neutral']),
      facialHair: pick(['none', 'none', 'stubble', 'goatee', 'beard']),
      glasses: pick(['none', 'none', 'round', 'square', 'shades']),
      accessory: pick(['none', 'none', 'headphones', 'cap']),
      outfitStyle: pick(['tee', 'hoodie', 'collar']),
      outfitColor: pick(OUTFIT_COLORS),
    });
  };

  const handleSaveAvatar = async () => {
    if (!glCanvasRef.current) return;
    setExporting(true);
    try {
      const outCanvas = document.createElement('canvas');
      outCanvas.width = 512;
      outCanvas.height = 512;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) {
        setExporting(false);
        return;
      }
      const grad = ctx.createLinearGradient(0, 0, 512, 512);
      grad.addColorStop(0, bg.c1);
      grad.addColorStop(1, bg.c2);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 512);
      ctx.drawImage(glCanvasRef.current, 0, 0, 512, 512);

      outCanvas.toBlob(
        (pngBlob) => {
          if (!pngBlob) {
            setExporting(false);
            return;
          }
          const file = new File([pngBlob], `nova-3d-avatar-${Date.now()}.png`, {
            type: 'image/png',
          });
          const previewUrl = URL.createObjectURL(pngBlob);
          onSave(file, previewUrl, config);
          setExporting(false);
          onOpenChange(false);
        },
        'image/png',
        0.95
      );
    } catch {
      setExporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl bg-card border-border p-5 max-h-[92vh] overflow-y-auto">
        <DialogHeader className="flex flex-row items-center justify-between space-y-0">
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            <span>NOVA Avatar Studio</span>
          </DialogTitle>
          <div className="flex items-center gap-1.5 pr-6">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={randomize}
              className="h-8 px-2.5 rounded-full text-xs gap-1"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>Randomize</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfig(DEFAULT_CONFIG)}
              className="h-8 px-2.5 rounded-full text-xs gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </Button>
          </div>
        </DialogHeader>

        {/* Studio Mode Switcher: AI 3D Avatar vs 3D Customizer */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-secondary/50 border border-border/60">
          <button
            type="button"
            onClick={() => setStudioMode('ai')}
            className={`py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
              studioMode === 'ai'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5 text-primary" />
            <span>AI 3D Avatar</span>
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('customizer')}
            className={`py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
              studioMode === 'customizer'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            <span>3D Customizer</span>
          </button>
        </div>

        {/* Photo-to-Avatar & Selfie Capture Bar */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {currentPhotoUrl && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={analyzingPhoto || aiGenerating}
              onClick={() => {
                if (studioMode === 'ai') {
                  setAiSourceFile(null);
                  setAiSourcePreview(currentPhotoUrl);
                  setAiResultUrl(null);
                  setAiError(null);
                  toast.info('Using your current profile photo as reference.');
                } else {
                  void handleAnalyzePhotoUrl(currentPhotoUrl);
                }
              }}
              className="rounded-full h-8 px-3 text-xs gap-1.5 border-primary/40 hover:bg-primary/10"
            >
              {analyzingPhoto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5 text-primary" />}
              <span>Use Profile Photo</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => (cameraOpen ? stopCamera() : handleStartCamera())}
            className="rounded-full h-8 px-3 text-xs gap-1.5"
          >
            <Camera className="w-3.5 h-3.5 text-primary" />
            <span>{cameraOpen ? 'Close Camera' : 'Take Selfie'}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={analyzingPhoto}
            onClick={() => photoInputRef.current?.click()}
            className="rounded-full h-8 px-3 text-xs gap-1.5"
          >
            <ImagePlus className="w-3.5 h-3.5 text-primary" />
            <span>Upload Photo</span>
          </Button>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleUploadPhotoPick}
          />
        </div>

        {/* Live Camera Selfie Capture View */}
        {cameraOpen && (
          <div className="relative rounded-2xl overflow-hidden border border-primary/40 bg-black flex flex-col items-center p-2 gap-2">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-44 h-44 rounded-full object-cover scale-x-[-1] border-2 border-primary"
            />
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" onClick={handleSnapSelfie} className="rounded-full px-4 h-8 text-xs gap-1.5">
                <Camera className="w-3.5 h-3.5" />
                <span>Snap & Convert</span>
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={stopCamera} className="rounded-full h-8 text-xs text-white">
                <X className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}

        {studioMode === 'ai' ? (
          <div className="space-y-4">
            {/* Circular AI Preview */}
            <div className="flex flex-col items-center gap-2 py-1">
              <div className="relative w-48 h-48 sm:w-52 sm:h-52 rounded-full overflow-hidden ring-4 ring-primary/30 shadow-xl bg-secondary/40 flex items-center justify-center">
                {aiGenerating ? (
                  <div className="flex flex-col items-center justify-center gap-2 text-center px-4 animate-pulse">
                    <Loader2 className="w-8 h-8 animate-spin text-primary" />
                    <span className="text-xs font-semibold text-foreground">Sculpting your 3D avatar...</span>
                  </div>
                ) : aiResultUrl ? (
                  <img src={aiResultUrl} alt="Generated AI 3D Avatar" className="w-full h-full object-cover" />
                ) : aiSourcePreview || currentPhotoUrl ? (
                  <img
                    src={aiSourcePreview || currentPhotoUrl || ''}
                    alt="Reference photo"
                    className="w-full h-full object-cover opacity-80"
                  />
                ) : (
                  <div className="text-center px-4 text-xs text-muted-foreground space-y-1">
                    <Wand2 className="w-7 h-7 mx-auto text-primary/70" />
                    <p>Take a selfie or upload a photo to generate your 3D avatar</p>
                  </div>
                )}
              </div>
              <span className="text-[11px] text-muted-foreground">
                {aiResultUrl ? 'Instagram-style 3D render ready' : 'Reference photo → Pixar/Meta 3D Avatar'}
              </span>
            </div>

            {aiError && (
              <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/25 text-xs text-destructive space-y-2.5">
                <p>{aiError}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={aiGenerating}
                    onClick={handleGenerateAiAvatar}
                    className="px-3 py-1 rounded-full bg-background/80 border border-border text-foreground font-semibold hover:bg-background transition-colors"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudioMode('customizer')}
                    className="px-3 py-1 rounded-full bg-primary/15 text-primary font-semibold hover:bg-primary/25 transition-colors"
                  >
                    Switch to 3D Customizer →
                  </button>
                </div>
              </div>
            )}

            {/* Style, Pose, Backdrop Controls */}
            <div className="space-y-2.5">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-muted-foreground">Outfit Style</p>
                <div className="flex flex-wrap gap-1.5">
                  {([
                    ['casual', 'Casual Hoodie'],
                    ['streetwear', 'Streetwear'],
                    ['formal', 'Formal'],
                    ['sporty', 'Sporty'],
                    ['cyberpunk', 'Cyberpunk'],
                  ] as const).map(([val, label]) => (
                    <Button
                      key={val}
                      type="button"
                      size="sm"
                      variant={aiStyle === val ? 'default' : 'outline'}
                      onClick={() => setAiStyle(val)}
                      className="rounded-full text-xs h-7 px-3"
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold text-muted-foreground">Pose</p>
                <div className="flex flex-wrap gap-1.5">
                  {([
                    ['wave_hi', 'Wave Hi 👋'],
                    ['smile', 'Warm Smile'],
                    ['cool', 'Cool'],
                  ] as const).map(([val, label]) => (
                    <Button
                      key={val}
                      type="button"
                      size="sm"
                      variant={aiPose === val ? 'default' : 'outline'}
                      onClick={() => setAiPose(val)}
                      className="rounded-full text-xs h-7 px-3"
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold text-muted-foreground">Backdrop</p>
                <div className="flex flex-wrap gap-1.5">
                  {AVATAR_BG_OPTIONS.slice(0, 5).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setAiBackdrop(b.label)}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold text-white border-2 ${
                        aiBackdrop === b.label ? 'border-white ring-2 ring-primary' : 'border-transparent'
                      }`}
                      style={{ background: `linear-gradient(135deg, ${b.c1}, ${b.c2})` }}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                disabled={aiGenerating}
                onClick={handleGenerateAiAvatar}
                className="rounded-full px-4 text-xs font-semibold gap-1.5"
              >
                {aiGenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5 text-primary" />}
                <span>{aiResultUrl ? 'Regenerate' : 'Generate 3D Avatar'}</span>
              </Button>
              {aiResultUrl && (
                <Button
                  type="button"
                  disabled={exporting}
                  onClick={handleSaveAiAvatar}
                  className="rounded-full px-5 text-xs font-semibold gap-1.5"
                >
                  {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>Save Avatar</span>
                </Button>
              )}
            </div>
          </div>
        ) : (
        <>
        {/* Live 3D Avatar Preview (drag horizontally to rotate) */}
        <div className="flex flex-col items-center py-1 gap-1.5">
          <div className="w-48 h-48 sm:w-52 sm:h-52 rounded-full overflow-hidden ring-4 ring-primary/30 shadow-xl bg-background">
            <Avatar3DCanvas
              config={config}
              mode="interactive"
              onCanvasReady={(canvas) => {
                glCanvasRef.current = canvas;
              }}
            />
          </div>
          <span className="text-[11px] text-muted-foreground">Drag horizontally to rotate 3D avatar</span>
        </div>

        {/* Category Tabs */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                activeTab === t.id
                  ? 'bg-primary text-white'
                  : 'bg-secondary/60 text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Trait Controls */}
        <div className="min-h-[120px] space-y-3 pt-1">
          {activeTab === 'face' && (
            <>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Skin Tone</p>
                <div className="flex flex-wrap gap-2">
                  {SKIN_TONES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, skinColor: c }))}
                      className={`w-8 h-8 rounded-full border-2 transition-transform ${
                        config.skinColor === c ? 'border-primary scale-110' : 'border-border'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Face Shape</p>
                <div className="flex gap-2">
                  {(['oval', 'round', 'square'] as const).map((shape) => (
                    <Button
                      key={shape}
                      type="button"
                      size="sm"
                      variant={config.faceShape === shape ? 'default' : 'outline'}
                      onClick={() => setConfig((p) => ({ ...p, faceShape: shape }))}
                      className="rounded-full capitalize text-xs h-8"
                    >
                      {shape}
                    </Button>
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'hair' && (
            <>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Hair Style</p>
                <div className="flex flex-wrap gap-1.5">
                  {(['fade', 'wavy', 'curly', 'spiky', 'bob', 'long', 'bald'] as const).map((h) => (
                    <Button
                      key={h}
                      type="button"
                      size="sm"
                      variant={config.hairStyle === h ? 'default' : 'outline'}
                      onClick={() => setConfig((p) => ({ ...p, hairStyle: h }))}
                      className="rounded-full capitalize text-xs h-8"
                    >
                      {h}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Hair Color</p>
                <div className="flex flex-wrap gap-2">
                  {HAIR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, hairColor: c }))}
                      className={`w-8 h-8 rounded-full border-2 transition-transform ${
                        config.hairColor === c ? 'border-primary scale-110' : 'border-border'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'eyes' && (
            <>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Expression</p>
                <div className="flex flex-wrap gap-1.5">
                  {(['classic', 'happy', 'wink', 'cool'] as const).map((e) => (
                    <Button
                      key={e}
                      type="button"
                      size="sm"
                      variant={config.eyeStyle === e ? 'default' : 'outline'}
                      onClick={() => setConfig((p) => ({ ...p, eyeStyle: e }))}
                      className="rounded-full capitalize text-xs h-8"
                    >
                      {e}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Eyebrows & Eye Color</p>
                <div className="flex flex-wrap items-center gap-2">
                  {(['natural', 'arched', 'bold'] as const).map((b) => (
                    <Button
                      key={b}
                      type="button"
                      size="sm"
                      variant={config.eyebrowStyle === b ? 'default' : 'outline'}
                      onClick={() => setConfig((p) => ({ ...p, eyebrowStyle: b }))}
                      className="rounded-full capitalize text-xs h-8"
                    >
                      {b}
                    </Button>
                  ))}
                  {EYE_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, eyeColor: c }))}
                      className={`w-7 h-7 rounded-full border-2 ${
                        config.eyeColor === c ? 'border-primary scale-110' : 'border-border'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'mouth' && (
            <>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Mouth</p>
                <div className="flex flex-wrap gap-1.5">
                  {(['smile', 'grin', 'smirk', 'neutral'] as const).map((m) => (
                    <Button
                      key={m}
                      type="button"
                      size="sm"
                      variant={config.mouthStyle === m ? 'default' : 'outline'}
                      onClick={() => setConfig((p) => ({ ...p, mouthStyle: m }))}
                      className="rounded-full capitalize text-xs h-8"
                    >
                      {m}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Facial Hair</p>
                <div className="flex flex-wrap gap-1.5">
                  {(['none', 'stubble', 'goatee', 'beard'] as const).map((f) => (
                    <Button
                      key={f}
                      type="button"
                      size="sm"
                      variant={config.facialHair === f ? 'default' : 'outline'}
                      onClick={() => setConfig((p) => ({ ...p, facialHair: f }))}
                      className="rounded-full capitalize text-xs h-8"
                    >
                      {f}
                    </Button>
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'outfit' && (
            <>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Style</p>
                <div className="flex gap-2">
                  {(['hoodie', 'tee', 'collar'] as const).map((o) => (
                    <Button
                      key={o}
                      type="button"
                      size="sm"
                      variant={config.outfitStyle === o ? 'default' : 'outline'}
                      onClick={() => setConfig((p) => ({ ...p, outfitStyle: o }))}
                      className="rounded-full capitalize text-xs h-8"
                    >
                      {o}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Color</p>
                <div className="flex flex-wrap gap-2">
                  {OUTFIT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, outfitColor: c }))}
                      className={`w-8 h-8 rounded-full border-2 ${
                        config.outfitColor === c ? 'border-primary scale-110' : 'border-border'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'extras' && (
            <>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Eyewear</p>
                <div className="flex flex-wrap gap-1.5">
                  {(['none', 'round', 'square', 'shades'] as const).map((g) => (
                    <Button
                      key={g}
                      type="button"
                      size="sm"
                      variant={config.glasses === g ? 'default' : 'outline'}
                      onClick={() => setConfig((p) => ({ ...p, glasses: g }))}
                      className="rounded-full capitalize text-xs h-8"
                    >
                      {g}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Accessories</p>
                <div className="flex flex-wrap gap-1.5">
                  {(['none', 'headphones', 'cap'] as const).map((a) => (
                    <Button
                      key={a}
                      type="button"
                      size="sm"
                      variant={config.accessory === a ? 'default' : 'outline'}
                      onClick={() => setConfig((p) => ({ ...p, accessory: a }))}
                      className="rounded-full capitalize text-xs h-8"
                    >
                      {a}
                    </Button>
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'bg' && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground">Backdrop Gradient</p>
              <div className="grid grid-cols-4 gap-2">
                {BG_OPTIONS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setConfig((p) => ({ ...p, bgId: b.id }))}
                    className={`h-10 rounded-xl border-2 text-[11px] font-semibold text-white flex items-center justify-center ${
                      config.bgId === b.id ? 'border-white ring-2 ring-primary' : 'border-transparent'
                    }`}
                    style={{ background: `linear-gradient(135deg, ${b.c1}, ${b.c2})` }}
                  >
                    {config.bgId === b.id && <Check className="w-4 h-4" />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="rounded-full text-xs"
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={exporting}
            onClick={handleSaveAvatar}
            className="rounded-full px-5 text-xs font-semibold gap-1.5"
          >
            {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>Use this Avatar</span>
          </Button>
        </div>
        </>
        )}
      </DialogContent>
    </Dialog>
  );
};
