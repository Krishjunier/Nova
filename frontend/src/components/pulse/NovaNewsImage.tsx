'use client';

import React, { useState } from 'react';

export interface NovaImageArticle {
  id: string;
  headline: string;
  source_name: string;
  category: string;
  topic?: string;
  country_flag?: string;
  image_url?: string | null;
  has_genuine_image?: boolean;
  visual_type?: 'publisher' | 'nova_placeholder';
}

export const NOVA_DEFAULT_NEWS_IMAGE = '/nova-logo.jpg';

const UNSUPPORTED_NON_IMAGE_EXT_RE =
  /\.(html?|php|asp|aspx|jsp|pdf|txt|json|xml|js|css|zip|mp4|webm|mp3)(\?|#|$)/i;

export function isUsablePublisherImageUrl(article: NovaImageArticle): string | null {
  if (article.has_genuine_image === false || article.visual_type === 'nova_placeholder') {
    return null;
  }
  const raw = (article.image_url || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (UNSUPPORTED_NON_IMAGE_EXT_RE.test(parsed.pathname)) {
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

export function NovaNewsPlaceholder({
  article,
  compact = false,
}: {
  article: NovaImageArticle;
  compact?: boolean;
}) {
  const [defaultFailed, setDefaultFailed] = useState(false);

  if (defaultFailed) {
    return (
      <div
        role="img"
        aria-label={`NOVA default news image for ${article.headline}`}
        className="w-full h-full flex items-center justify-center bg-black select-none"
      >
        <span
          className={`font-extrabold tracking-widest bg-gradient-to-r from-violet-400 via-indigo-300 to-purple-400 bg-clip-text text-transparent ${
            compact ? 'text-[10px]' : 'text-lg'
          }`}
        >
          NOVA
        </span>
      </div>
    );
  }

  return (
    <div
      data-nova-default-image="true"
      className="w-full h-full bg-black overflow-hidden select-none"
    >
      <img
        src={NOVA_DEFAULT_NEWS_IMAGE}
        alt={`NOVA — ${article.headline}`}
        loading={compact ? 'lazy' : 'eager'}
        onError={() => setDefaultFailed(true)}
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth === 0) {
            setDefaultFailed(true);
          }
        }}
        className="w-full h-full object-cover object-center"
      />
    </div>
  );
}

export function NovaNewsImage({
  article,
  compact = false,
  lazy = true,
  className = 'w-full h-full object-cover',
}: {
  article: NovaImageArticle;
  compact?: boolean;
  lazy?: boolean;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const candidateUrl = isUsablePublisherImageUrl(article);
  const shouldShowPublisher = Boolean(candidateUrl && failedUrl !== candidateUrl);

  if (!shouldShowPublisher || !candidateUrl) {
    return <NovaNewsPlaceholder article={article} compact={compact} />;
  }

  return (
    <img
      src={candidateUrl}
      alt={article.headline}
      loading={lazy ? 'lazy' : 'eager'}
      onError={() => setFailedUrl(candidateUrl)}
      onLoad={(e) => {
        if (e.currentTarget.naturalWidth === 0) {
          setFailedUrl(candidateUrl);
        }
      }}
      className={className}
    />
  );
}
