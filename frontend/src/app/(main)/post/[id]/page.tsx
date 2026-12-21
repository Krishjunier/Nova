import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { PostDetailClient } from './PostDetailClient';

const BACKEND_URL = (
  process.env.BACKEND_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  (!process.env.VERCEL ? 'http://127.0.0.1:8000' : '')
).replace(/\/$/, '');

function resolveSiteOrigin(): string {
  try {
    const h = headers();
    const host = h.get('x-forwarded-host') || h.get('host');
    const proto = h.get('x-forwarded-proto') || (host?.includes('localhost') ? 'http' : 'https');
    if (host) return `${proto}://${host}`;
  } catch {}
  if (process.env.NEXT_PUBLIC_SITE_URL) {
    return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '');
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return 'https://nova-omega-sepia.vercel.app';
}

function toAbsoluteUrl(rawUrl: string | null | undefined, siteOrigin: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) return rawUrl;
  const path = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
  return `${siteOrigin}${path}`;
}

async function fetchPublicPost(id: string): Promise<any | null> {
  if (!BACKEND_URL || !id) return null;
  try {
    const res = await fetch(`${BACKEND_URL}/api/posts/${encodeURIComponent(id)}/`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: { id: string };
}): Promise<Metadata> {
  const siteOrigin = resolveSiteOrigin();
  const postUrl = `${siteOrigin}/post/${params.id}`;
  const defaultImage = `${siteOrigin}/nova-logo.jpg`;
  const post = await fetchPublicPost(params.id);

  if (!post) {
    return {
      title: 'Post on NOVA',
      description: 'Connect, share, and discover communities in real-time on NOVA.',
      openGraph: {
        title: 'Post on NOVA',
        description: 'Connect, share, and discover communities in real-time on NOVA.',
        url: postUrl,
        siteName: 'NOVA',
        type: 'article',
        images: [{ url: defaultImage, alt: 'NOVA' }],
      },
      twitter: {
        card: 'summary_large_image',
        title: 'Post on NOVA',
        description: 'Connect, share, and discover communities in real-time on NOVA.',
        images: [defaultImage],
      },
    };
  }

  const authorName = post.author?.display_name || post.author?.username || 'NOVA User';
  const authorHandle = post.author?.username ? `@${post.author.username}` : '';
  const title = authorHandle ? `${authorName} (${authorHandle}) on NOVA` : `${authorName} on NOVA`;
  const rawContent = (post.content || '').trim().replace(/\s+/g, ' ');
  const description =
    rawContent.length > 200
      ? `${rawContent.slice(0, 197)}...`
      : rawContent || `View ${authorName}'s post on NOVA.`;

  const attachedImage = Array.isArray(post.media)
    ? post.media.find((m: any) => m?.url && m.media_type !== 'video' && m.media_type !== 'audio')
    : null;
  const ogImage = toAbsoluteUrl(attachedImage?.url, siteOrigin) || defaultImage;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: postUrl,
      siteName: 'NOVA',
      type: 'article',
      images: [
        {
          url: ogImage,
          alt: title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
  };
}

export default async function PostDetailPage({ params }: { params: { id: string } }) {
  const initialPost = await fetchPublicPost(params.id);
  return <PostDetailClient id={params.id} initialPost={initialPost} />;
}
