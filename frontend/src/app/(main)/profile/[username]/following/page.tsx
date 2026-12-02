'use client';

import { useParams } from 'next/navigation';
import { FollowListView } from '@/components/user/FollowListView';

export default function FollowingPage() {
  const { username } = useParams() as { username: string };
  return <FollowListView username={username} tab="following" />;
}
