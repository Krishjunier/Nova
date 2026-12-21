/** @type {import('next').NextConfig} */
const BACKEND_URL = process.env.BACKEND_URL || (!process.env.VERCEL ? 'http://127.0.0.1:8000' : '');

const nextConfig = {
  reactStrictMode: true,
  swcMinify: process.platform !== 'win32',
  skipTrailingSlashRedirect: true,
  transpilePackages: ['three', '@react-three/fiber', '@react-three/drei', 'three-stdlib'],
  images: {
    remotePatterns: [
      { protocol: 'http', hostname: 'localhost' },
      { protocol: 'http', hostname: '127.0.0.1' },
      { protocol: 'https', hostname: '**.nexus.app' },
      { protocol: 'https', hostname: 'avatars.githubusercontent.com' },
      { protocol: 'https', hostname: 'lh3.googleusercontent.com' },
      { protocol: 'https', hostname: 'res.cloudinary.com' },
      { protocol: 'https', hostname: 'images.unsplash.com' },
    ],
    dangerouslyAllowSVG: true,
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin-allow-popups',
          },
        ],
      },
    ];
  },
  async rewrites() {
    if (!BACKEND_URL) {
      return [];
    }
    return [
      {
        source: '/api/:path*/',
        destination: `${BACKEND_URL}/api/:path*/`,
      },
      {
        source: '/api/:path*',
        destination: `${BACKEND_URL}/api/:path*/`,
      },
      {
        source: '/media/:path*',
        destination: `${BACKEND_URL}/media/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;
