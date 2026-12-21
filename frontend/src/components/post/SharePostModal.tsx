'use client';

import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Share2, BadgeCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { UserAvatar } from '@/components/user/UserAvatar';

interface SharePostModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  post: any;
}

export const SharePostModal: React.FC<SharePostModalProps> = ({ open, onOpenChange, post }) => {
  const [copied, setCopied] = useState(false);

  if (!post) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://nova-omega-sepia.vercel.app';
  const postUrl = `${origin}/post/${post.id}`;
  const authorName = post.author?.display_name || post.author?.username || 'NOVA User';
  const authorUsername = post.author?.username || '';
  const rawText = (post.content || '').trim();
  const snippet = rawText.length > 180 ? `${rawText.slice(0, 177)}...` : rawText;
  const shareText = snippet
    ? `${authorName} (@${authorUsername}) on NOVA: ${snippet}`
    : `Check out ${authorName}'s post on NOVA`;

  const imageMedia = Array.isArray(post.media)
    ? post.media.find((m: any) => m?.url && m.media_type !== 'video' && m.media_type !== 'audio')
    : null;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(postUrl);
      setCopied(true);
      toast.success('Post link copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy link');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: `${authorName} (@${authorUsername}) on NOVA`,
        text: shareText,
        url: postUrl,
      });
      onOpenChange(false);
    } catch {
      // User cancelled native share sheet
    }
  };

  const shareTargets = [
    {
      name: 'WhatsApp',
      href: `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${postUrl}`)}`,
      className: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25 hover:bg-emerald-500/20',
    },
    {
      name: 'Telegram',
      href: `https://t.me/share/url?url=${encodeURIComponent(postUrl)}&text=${encodeURIComponent(shareText)}`,
      className: 'bg-sky-500/10 text-sky-400 border-sky-500/25 hover:bg-sky-500/20',
    },
    {
      name: 'Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(postUrl)}`,
      className: 'bg-blue-500/10 text-blue-400 border-blue-500/25 hover:bg-blue-500/20',
    },
    {
      name: 'X / Twitter',
      href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(postUrl)}`,
      className: 'bg-secondary/70 text-foreground border-border hover:bg-secondary',
    },
  ];

  const supportsNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-md bg-card border-border p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <Share2 className="w-4 h-4 text-primary" />
            <span>Share post</span>
          </DialogTitle>
        </DialogHeader>

        {/* Visual Post Preview Card */}
        <div className="rounded-xl border border-border/80 bg-background/60 p-3.5 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <UserAvatar user={post.author} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="text-xs font-semibold text-foreground truncate">{authorName}</span>
                {post.author?.is_verified && (
                  <BadgeCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                )}
              </div>
              {authorUsername && (
                <p className="text-[11px] text-muted-foreground truncate">@{authorUsername}</p>
              )}
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/10 text-primary">
              NOVA
            </span>
          </div>

          {snippet && (
            <p className="text-xs text-foreground/90 leading-relaxed line-clamp-3">{snippet}</p>
          )}

          {imageMedia?.url && (
            <div className="rounded-lg overflow-hidden border border-border/60 max-h-40 bg-muted/30">
              <img
                src={imageMedia.url}
                alt="Post preview"
                className="w-full h-36 object-cover"
              />
            </div>
          )}

          <p className="text-[11px] text-muted-foreground truncate">{postUrl}</p>
        </div>

        {/* Platform Share Links */}
        <div className="grid grid-cols-2 gap-2">
          {shareTargets.map((target) => (
            <a
              key={target.name}
              href={target.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onOpenChange(false)}
              className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${target.className}`}
            >
              <span>{target.name}</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-80" />
            </a>
          ))}
        </div>

        {/* Copy Link + Native Device Share */}
        <div className="flex items-center gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={handleCopyLink}
            className="flex-1 rounded-xl h-10 text-xs font-semibold gap-2"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Link copied' : 'Copy link'}</span>
          </Button>
          {supportsNativeShare && (
            <Button
              type="button"
              onClick={handleNativeShare}
              className="flex-1 rounded-xl h-10 text-xs font-semibold gap-2"
            >
              <Share2 className="w-4 h-4" />
              <span>More apps</span>
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
