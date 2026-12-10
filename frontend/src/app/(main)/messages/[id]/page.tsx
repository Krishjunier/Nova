'use client';

import { useParams } from 'next/navigation';
import { MessagesWorkspace } from '@/components/messages/MessagesWorkspace';

export default function ChatViewPage() {
  const { id } = useParams() as { id: string };
  return <MessagesWorkspace activeConversationId={id} />;
}
