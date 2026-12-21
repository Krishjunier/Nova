'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Loader2, RotateCcw, Shuffle, Sparkles, UserCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export interface AvatarConfig {
  bgId: string;
  skinColor: string;
  faceShape: 'oval' | 'round' | 'square';
  hairStyle: 'fade' | 'wavy' | 'long' | 'curly' | 'spiky' | 'bob' | 'bald';
  hairColor: string;
  eyeStyle: 'classic' | 'happy' | 'wink' | 'cool';
  eyeColor: string;
  eyebrowStyle: 'natural' | 'arched' | 'bold';
  mouthStyle: 'smile' | 'grin' | 'smirk' | 'neutral';
  facialHair: 'none' | 'stubble' | 'goatee' | 'beard';
  glasses: 'none' | 'round' | 'square' | 'shades';
  accessory: 'none' | 'headphones' | 'cap';
  outfitStyle: 'tee' | 'hoodie' | 'collar';
  outfitColor: string;
}

const DEFAULT_CONFIG: AvatarConfig = {
  bgId: 'nova',
  skinColor: '#F1C27D',
  faceShape: 'oval',
  hairStyle: 'fade',
  hairColor: '#1F1B24',
  eyeStyle: 'classic',
  eyeColor: '#2B2118',
  eyebrowStyle: 'natural',
  mouthStyle: 'smile',
  facialHair: 'none',
  glasses: 'none',
  accessory: 'none',
  outfitStyle: 'hoodie',
  outfitColor: '#6C47FF',
};

const BG_OPTIONS = [
  { id: 'nova', label: 'NOVA Purple', c1: '#6C47FF', c2: '#311B92' },
  { id: 'midnight', label: 'Midnight', c1: '#1E293B', c2: '#090D16' },
  { id: 'sunset', label: 'Sunset', c1: '#F97316', c2: '#DB2777' },
  { id: 'ocean', label: 'Ocean', c1: '#0EA5E9', c2: '#1D4ED8' },
  { id: 'emerald', label: 'Emerald', c1: '#10B981', c2: '#065F46' },
  { id: 'rose', label: 'Rose', c1: '#EC4899', c2: '#7E22CE' },
  { id: 'amber', label: 'Gold', c1: '#F59E0B', c2: '#B45309' },
  { id: 'slate', label: 'Slate', c1: '#475569', c2: '#0F172A' },
];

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
  onSave: (file: File, previewUrl: string) => void;
  currentPhotoUrl?: string | null;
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
}) => {
  const [config, setConfig] = useState<AvatarConfig>(DEFAULT_CONFIG);
  const [activeTab, setActiveTab] = useState<TabId>('face');
  const [exporting, setExporting] = useState(false);
  const [analyzingPhoto, setAnalyzingPhoto] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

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
    applyPhotoToAvatar(videoRef.current, videoRef.current.videoWidth || 128, videoRef.current.videoHeight || 128);
    stopCamera();
  };

  const handleUploadPhotoPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const objUrl = URL.createObjectURL(file);
    void handleAnalyzePhotoUrl(objUrl);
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
    if (!svgRef.current) return;
    setExporting(true);
    try {
      const serializer = new XMLSerializer();
      const svgStr = serializer.serializeToString(svgRef.current);
      const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);

      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 512;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          setExporting(false);
          return;
        }
        ctx.drawImage(img, 0, 0, 512, 512);
        URL.revokeObjectURL(url);

        canvas.toBlob(
          (pngBlob) => {
            if (!pngBlob) {
              setExporting(false);
              return;
            }
            const file = new File([pngBlob], `nova-avatar-${Date.now()}.png`, {
              type: 'image/png',
            });
            const previewUrl = URL.createObjectURL(pngBlob);
            onSave(file, previewUrl);
            setExporting(false);
            onOpenChange(false);
          },
          'image/png',
          0.95
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        setExporting(false);
      };
      img.src = url;
    } catch {
      setExporting(false);
    }
  };

  const headPath =
    config.faceShape === 'round'
      ? 'M166,185 C166,115 346,115 346,185 C346,275 316,332 256,332 C196,332 166,275 166,185 Z'
      : config.faceShape === 'square'
      ? 'M172,175 C172,115 340,115 340,175 L336,282 C334,316 300,334 256,334 C212,334 178,316 176,282 Z'
      : 'M172,182 C172,114 340,114 340,182 C340,268 308,336 256,336 C204,336 172,268 172,182 Z';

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

        {/* Photo-to-Avatar & Selfie Capture Bar */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {currentPhotoUrl && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={analyzingPhoto}
              onClick={() => handleAnalyzePhotoUrl(currentPhotoUrl)}
              className="rounded-full h-8 px-3 text-xs gap-1.5 border-primary/40 hover:bg-primary/10"
            >
              {analyzingPhoto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5 text-primary" />}
              <span>From Profile Photo</span>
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

        {/* Live 512x512 SVG Preview */}
        <div className="flex justify-center py-2">
          <div className="w-44 h-44 sm:w-48 sm:h-48 rounded-full overflow-hidden ring-4 ring-primary/30 shadow-xl bg-background">
            <svg
              ref={svgRef}
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 512 512"
              className="w-full h-full"
            >
              <defs>
                <linearGradient id="novaAvatarBg" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={bg.c1} />
                  <stop offset="100%" stopColor={bg.c2} />
                </linearGradient>
              </defs>

              {/* Backdrop */}
              <rect width="512" height="512" fill="url(#novaAvatarBg)" />
              <circle cx="420" cy="95" r="90" fill="#ffffff" fillOpacity="0.06" />
              <circle cx="90" cy="410" r="110" fill="#000000" fillOpacity="0.12" />

              {/* Back Hair for Long / Bob */}
              {config.hairStyle === 'long' && (
                <path
                  d="M150,185 C140,260 135,360 155,415 L357,415 C377,360 372,260 362,185 C355,105 157,105 150,185 Z"
                  fill={config.hairColor}
                />
              )}
              {config.hairStyle === 'bob' && (
                <path
                  d="M154,185 C148,245 150,295 170,322 L342,322 C362,295 364,245 358,185 C352,108 160,108 154,185 Z"
                  fill={config.hairColor}
                />
              )}

              {/* Outfit */}
              <path
                d="M110,512 C116,408 175,368 256,368 C337,368 396,408 402,512 Z"
                fill={config.outfitColor}
              />
              {config.outfitStyle === 'hoodie' && (
                <>
                  <path
                    d="M188,376 Q256,422 324,376 Q304,352 256,352 Q208,352 188,376 Z"
                    fill="#000000"
                    fillOpacity="0.18"
                  />
                  <line x1="234" y1="408" x2="230" y2="468" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" strokeOpacity="0.7" />
                  <line x1="278" y1="408" x2="282" y2="468" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" strokeOpacity="0.7" />
                </>
              )}
              {config.outfitStyle === 'collar' && (
                <>
                  <polygon points="214,372 256,418 228,426" fill="#ffffff" fillOpacity="0.88" />
                  <polygon points="298,372 256,418 284,426" fill="#ffffff" fillOpacity="0.88" />
                </>
              )}

              {/* Neck */}
              <rect x="228" y="315" width="56" height="65" rx="24" fill={config.skinColor} />
              <path d="M228,332 Q256,352 284,332 L284,315 L228,315 Z" fill="#000000" fillOpacity="0.12" />

              {/* Ears */}
              <ellipse cx="168" cy="236" rx="16" ry="24" fill={config.skinColor} />
              <ellipse cx="344" cy="236" rx="16" ry="24" fill={config.skinColor} />

              {/* Head */}
              <path d={headPath} fill={config.skinColor} />

              {/* Headphones Back Band */}
              {config.accessory === 'headphones' && (
                <path
                  d="M158,230 C158,108 354,108 354,230"
                  fill="none"
                  stroke="#1E293B"
                  strokeWidth="16"
                  strokeLinecap="round"
                />
              )}

              {/* Eyebrows */}
              {config.eyebrowStyle === 'natural' && (
                <>
                  <path d="M196,198 Q216,190 236,197" fill="none" stroke={config.hairColor} strokeWidth="6" strokeLinecap="round" />
                  <path d="M276,197 Q296,190 316,198" fill="none" stroke={config.hairColor} strokeWidth="6" strokeLinecap="round" />
                </>
              )}
              {config.eyebrowStyle === 'arched' && (
                <>
                  <path d="M195,200 Q216,184 236,196" fill="none" stroke={config.hairColor} strokeWidth="5.5" strokeLinecap="round" />
                  <path d="M276,196 Q296,184 317,200" fill="none" stroke={config.hairColor} strokeWidth="5.5" strokeLinecap="round" />
                </>
              )}
              {config.eyebrowStyle === 'bold' && (
                <>
                  <path d="M194,196 Q216,189 238,197" fill="none" stroke={config.hairColor} strokeWidth="9" strokeLinecap="round" />
                  <path d="M274,197 Q296,189 318,196" fill="none" stroke={config.hairColor} strokeWidth="9" strokeLinecap="round" />
                </>
              )}

              {/* Eyes */}
              {config.eyeStyle === 'classic' && (
                <>
                  <circle cx="216" cy="224" r="11" fill="#ffffff" />
                  <circle cx="216" cy="224" r="6.5" fill={config.eyeColor} />
                  <circle cx="218.5" cy="221.5" r="2.2" fill="#ffffff" />
                  <circle cx="296" cy="224" r="11" fill="#ffffff" />
                  <circle cx="296" cy="224" r="6.5" fill={config.eyeColor} />
                  <circle cx="298.5" cy="221.5" r="2.2" fill="#ffffff" />
                </>
              )}
              {config.eyeStyle === 'happy' && (
                <>
                  <path d="M202,226 Q216,212 230,226" fill="none" stroke="#1F1B24" strokeWidth="5" strokeLinecap="round" />
                  <path d="M282,226 Q296,212 310,226" fill="none" stroke="#1F1B24" strokeWidth="5" strokeLinecap="round" />
                </>
              )}
              {config.eyeStyle === 'wink' && (
                <>
                  <circle cx="216" cy="224" r="11" fill="#ffffff" />
                  <circle cx="216" cy="224" r="6.5" fill={config.eyeColor} />
                  <circle cx="218.5" cy="221.5" r="2.2" fill="#ffffff" />
                  <path d="M282,225 Q296,214 310,225" fill="none" stroke="#1F1B24" strokeWidth="5" strokeLinecap="round" />
                </>
              )}
              {config.eyeStyle === 'cool' && (
                <>
                  <ellipse cx="216" cy="224" rx="12" ry="7" fill="#ffffff" />
                  <circle cx="216" cy="224" r="5.5" fill={config.eyeColor} />
                  <ellipse cx="296" cy="224" rx="12" ry="7" fill="#ffffff" />
                  <circle cx="296" cy="224" r="5.5" fill={config.eyeColor} />
                </>
              )}

              {/* Nose */}
              <path d="M256,228 L250,255 Q256,260 264,256" fill="none" stroke="#000000" strokeOpacity="0.22" strokeWidth="4" strokeLinecap="round" />

              {/* Facial Hair */}
              {config.facialHair === 'stubble' && (
                <path
                  d="M178,266 C185,316 218,334 256,334 C294,334 327,316 334,266 C320,295 292,312 256,312 C220,312 192,295 178,266 Z"
                  fill={config.hairColor}
                  fillOpacity="0.28"
                />
              )}
              {config.facialHair === 'goatee' && (
                <path
                  d="M228,286 Q256,274 284,286 C284,320 272,336 256,336 C240,336 228,320 228,286 Z"
                  fill={config.hairColor}
                  fillOpacity="0.9"
                />
              )}
              {config.facialHair === 'beard' && (
                <path
                  d="M174,252 C176,316 212,344 256,344 C300,344 336,316 338,252 C328,274 306,282 284,276 Q256,268 228,276 C206,282 184,274 174,252 Z"
                  fill={config.hairColor}
                />
              )}

              {/* Mouth */}
              {config.mouthStyle === 'smile' && (
                <path d="M232,286 Q256,304 280,286" fill="none" stroke="#88392A" strokeWidth="5" strokeLinecap="round" />
              )}
              {config.mouthStyle === 'grin' && (
                <path d="M228,282 Q256,314 284,282 Z" fill="#ffffff" stroke="#88392A" strokeWidth="3.5" strokeLinejoin="round" />
              )}
              {config.mouthStyle === 'smirk' && (
                <path d="M238,290 Q262,296 282,282" fill="none" stroke="#88392A" strokeWidth="5" strokeLinecap="round" />
              )}
              {config.mouthStyle === 'neutral' && (
                <line x1="238" y1="290" x2="274" y2="290" stroke="#88392A" strokeWidth="5" strokeLinecap="round" />
              )}

              {/* Front Hair */}
              {config.hairStyle === 'fade' && (
                <path
                  d="M168,195 C166,118 220,96 260,98 C312,100 348,132 344,195 C334,158 302,144 256,146 C210,144 178,158 168,195 Z"
                  fill={config.hairColor}
                />
              )}
              {config.hairStyle === 'wavy' && (
                <path
                  d="M162,202 C152,126 205,88 262,92 C320,96 356,134 348,202 C330,174 306,154 272,158 C240,162 220,142 195,160 C176,174 168,188 162,202 Z"
                  fill={config.hairColor}
                />
              )}
              {config.hairStyle === 'curly' && (
                <g fill={config.hairColor}>
                  <circle cx="192" cy="142" r="34" />
                  <circle cx="232" cy="120" r="38" />
                  <circle cx="278" cy="120" r="38" />
                  <circle cx="320" cy="142" r="34" />
                  <circle cx="174" cy="176" r="24" />
                  <circle cx="338" cy="176" r="24" />
                </g>
              )}
              {config.hairStyle === 'spiky' && (
                <path
                  d="M168,194 L164,140 L196,154 L214,96 L246,138 L272,88 L296,138 L334,108 L330,158 L350,152 L344,194 C324,154 188,154 168,194 Z"
                  fill={config.hairColor}
                />
              )}
              {(config.hairStyle === 'long' || config.hairStyle === 'bob') && (
                <path
                  d="M164,194 C168,120 220,104 256,104 C292,104 344,120 348,194 C320,154 286,144 256,152 C226,144 192,154 164,194 Z"
                  fill={config.hairColor}
                />
              )}

              {/* Glasses */}
              {config.glasses === 'round' && (
                <g fill="none" stroke="#1E293B" strokeWidth="5">
                  <circle cx="216" cy="224" r="24" />
                  <circle cx="296" cy="224" r="24" />
                  <line x1="240" y1="224" x2="272" y2="224" />
                </g>
              )}
              {config.glasses === 'square' && (
                <g fill="none" stroke="#1E293B" strokeWidth="5">
                  <rect x="190" y="204" width="52" height="38" rx="8" />
                  <rect x="270" y="204" width="52" height="38" rx="8" />
                  <line x1="242" y1="222" x2="270" y2="222" />
                </g>
              )}
              {config.glasses === 'shades' && (
                <g stroke="#0F172A" strokeWidth="4">
                  <rect x="188" y="204" width="56" height="36" rx="10" fill="#0F172A" fillOpacity="0.88" />
                  <rect x="268" y="204" width="56" height="36" rx="10" fill="#0F172A" fillOpacity="0.88" />
                  <line x1="244" y1="218" x2="268" y2="218" />
                </g>
              )}

              {/* Accessories */}
              {config.accessory === 'headphones' && (
                <g>
                  <rect x="142" y="206" width="24" height="58" rx="12" fill="#334155" stroke="#6C47FF" strokeWidth="3" />
                  <rect x="346" y="206" width="24" height="58" rx="12" fill="#334155" stroke="#6C47FF" strokeWidth="3" />
                </g>
              )}
              {config.accessory === 'cap' && (
                <g>
                  <path d="M164,162 C172,96 340,96 348,162 Z" fill="#6C47FF" />
                  <path d="M158,160 Q256,144 388,172 Q256,178 158,160 Z" fill="#4C1D95" />
                </g>
              )}
            </svg>
          </div>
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
      </DialogContent>
    </Dialog>
  );
};
