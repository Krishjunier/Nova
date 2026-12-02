import { useEffect, useRef, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import { messagesApi } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import type { Conversation, Message, PaginatedResponse } from '@/types';

const WS_BASE =
  (process.env.EXPO_PUBLIC_WS_URL ?? 'ws://localhost:8000').replace(/\/$/, '');

export function useConversations() {
  return useQuery({
    queryKey: ['conversations'],
    queryFn: async () => {
      const res = await messagesApi.listConversations();
      return res.data as Conversation[];
    },
    refetchInterval: 15_000, // poll every 15 s
  });
}

export function useMessages(conversationId: number) {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const wsRef = useRef<WebSocket | null>(null);

  const query = useInfiniteQuery({
    queryKey: ['messages', conversationId],
    queryFn: async ({ pageParam = 1 }) => {
      const res = await messagesApi.getConversation(conversationId, pageParam as number);
      return res.data as PaginatedResponse<Message>;
    },
    initialPageParam: 1,
    getNextPageParam: (last, _, lastPageParam) =>
      last.next ? (lastPageParam as number) + 1 : undefined,
    enabled: !!conversationId,
  });

  // WebSocket for real-time messages
  useEffect(() => {
    if (!conversationId || !user) return;

    const ws = new WebSocket(`${WS_BASE}/ws/conversations/${conversationId}/`);
    wsRef.current = ws;

    ws.onmessage = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data as string) as { message: Message };
        queryClient.setQueryData(
          ['messages', conversationId],
          (old: { pages: PaginatedResponse<Message>[] } | undefined) => {
            if (!old) return old;
            const pages = [...old.pages];
            const firstPage = { ...pages[0]!, results: [data.message, ...pages[0]!.results] };
            return { ...old, pages: [firstPage, ...pages.slice(1)] };
          },
        );
        // Update conversation list
        queryClient.invalidateQueries({ queryKey: ['conversations'] });
      } catch {
        // Ignore parse errors
      }
    };

    ws.onerror = () => {
      wsRef.current = null;
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [conversationId, user, queryClient]);

  const sendMessageMutation = useMutation({
    mutationFn: (content: string) =>
      messagesApi.sendMessage(conversationId, content),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', conversationId] });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  const sendMessage = useCallback(
    (content: string) => sendMessageMutation.mutate(content),
    [sendMessageMutation],
  );

  return { ...query, sendMessage, isSending: sendMessageMutation.isPending };
}
