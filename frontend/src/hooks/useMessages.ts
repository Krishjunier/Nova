'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface SendMessagePayload {
  content?: string;
  type?: string;
  attachments?: any[];
  metadata?: any;
  username?: string;
  reply_to?: any;
}

export function useMessages(conversationId: string) {
  const queryClient = useQueryClient();
  const [messages, setMessages] = useState<any[]>([]);
  const [typingUsers, setTypingUsers] = useState<{ [username: string]: boolean }>({});
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const [lastSeenMap, setLastSeenMap] = useState<{ [username: string]: string }>({});
  const wsRef = useRef<WebSocket | null>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Initial fetch from MongoDB backend
  const { data: initialMessages, isLoading, refetch } = useQuery({
    queryKey: ['messages', conversationId],
    queryFn: async () => {
      const res = await api.get(`/api/messaging/conversations/${conversationId}/messages/`);
      return res.data?.results || res.data || [];
    },
    enabled: !!conversationId,
  });

  useEffect(() => {
    if (initialMessages) {
      setMessages(initialMessages);
    }
  }, [initialMessages]);

  // WebSocket connection for real-time live chat
  useEffect(() => {
    if (!conversationId) return;

    const wsUrl =
      (process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:8000') +
      `/ws/dm/${conversationId}/`;
    
    let ws: WebSocket;
    let isActive = true;
    try {
      ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!isActive) return;
        // Sync any missed offline messages on connection / reconnection
        refetch();
      };

      ws.onmessage = (event) => {
        if (!isActive) return;
        try {
          const data = JSON.parse(event.data);

          // 1. Message received
          if (data.id) {
            setMessages((prev) => {
              const existingIndex = prev.findIndex((m) => m.id === data.id);
              if (existingIndex >= 0) {
                const next = [...prev];
                next[existingIndex] = data;
                return next;
              }
              return [...prev, data];
            });

            // Automatically clear typing when message arrives
            if (data.sender?.username) {
              setTypingUsers((prev) => ({
                ...prev,
                [data.sender.username.toLowerCase()]: false,
              }));
            }
            queryClient.invalidateQueries({ queryKey: ['conversations'] });
            queryClient.invalidateQueries({ queryKey: ['conversation', conversationId] });
            queryClient.invalidateQueries({ queryKey: ['message-requests-count'] });
          }

          // 2. Typing event
          if (data.action === 'typing' && data.username) {
            const user = data.username.toLowerCase();
            setTypingUsers((prev) => ({
              ...prev,
              [user]: !!data.is_typing,
            }));
          }

          // 3. Read & Delivered events
          if (data.action === 'delivered') {
            const deliveredAt = data.delivered_at || new Date().toISOString();
            setMessages((prev) =>
              prev.map((m) => {
                if (
                  m.status === 'sent' &&
                  (!data.recipient ||
                    m.sender?.username?.toLowerCase() !== data.recipient.toLowerCase())
                ) {
                  return {
                    ...m,
                    status: 'delivered',
                    delivered_at: m.delivered_at || deliveredAt,
                  };
                }
                return m;
              })
            );
          }

          if (data.action === 'read') {
            const readAt = data.read_at || new Date().toISOString();
            setMessages((prev) =>
              prev.map((m) => {
                if (
                  data.reader &&
                  m.sender?.username?.toLowerCase() === data.reader.toLowerCase()
                ) {
                  return m;
                }
                return {
                  ...m,
                  is_read: true,
                  status: 'read',
                  read_at: m.read_at || readAt,
                  delivered_at: m.delivered_at || readAt,
                };
              })
            );
          }

          // 4. Presence event
          if (data.action === 'presence') {
            if (data.username && data.last_seen) {
              setLastSeenMap((prev) => ({
                ...prev,
                [data.username.toLowerCase()]: data.last_seen,
              }));
            }
            if (data.online_users) {
              setOnlineUsers(data.online_users);
            } else if (data.username) {
              setOnlineUsers((prev) => {
                const user = data.username.toLowerCase();
                if (data.is_online && !prev.includes(user)) {
                  return [...prev, user];
                } else if (!data.is_online) {
                  return prev.filter((u) => u !== user);
                }
                return prev;
              });
            }
          }

          // 5. Reaction event
          if (data.action === 'reaction' && data.message_id) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === data.message_id
                  ? { ...m, reactions: data.reactions }
                  : m
              )
            );
          }

          // 6. Edit event
          if (data.action === 'edit' && data.message_id) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === data.message_id
                  ? {
                      ...m,
                      content: data.content,
                      edited: true,
                      edited_at: data.edited_at,
                    }
                  : m
              )
            );
          }

          // 7. Delete event
          if (data.action === 'delete' && data.message_id) {
            if (data.delete_type === 'for_everyone') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === data.message_id
                    ? {
                        ...m,
                        is_deleted: true,
                        content: 'This message was deleted',
                        attachments: [],
                        reactions: [],
                      }
                    : m
                )
              );
            } else {
              setMessages((prev) => prev.filter((m) => m.id !== data.message_id));
            }
          }
        } catch (err) {
          console.error('WS parse error:', err);
        }
      };
    } catch (e) {
      console.warn('WS initialization fallback to HTTP:', e);
    }

    return () => {
      isActive = false;
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [conversationId, queryClient]);

  const sendTyping = useCallback(
    (isTyping: boolean, username: string) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            action: 'typing',
            username,
            is_typing: isTyping,
          })
        );
      }
    },
    []
  );

  const markAsRead = useCallback(
    (username: string) => {
      if (!username) return;
      const lower = username.toLowerCase();

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            action: 'read',
            username,
          })
        );
      }
      // Only mark incoming messages (sent by the other participant) as read;
      // the current user's own sent messages must stay 'sent' / 'delivered' until
      // the recipient actually reads them and broadcasts a 'read' event.
      setMessages((prev) =>
        prev.map((m) =>
          m.sender?.username?.toLowerCase() !== lower
            ? { ...m, is_read: true, status: 'read' }
            : m
        )
      );
    },
    []
  );

  const sendMessage = useCallback(
    async (payloadOrContent: string | SendMessagePayload) => {
      const payload: SendMessagePayload =
        typeof payloadOrContent === 'string'
          ? { content: payloadOrContent, type: 'text' }
          : payloadOrContent;

      // Stop typing
      if (payload.username) {
        sendTyping(false, payload.username);
      }

      try {
        const res = await api.post(
          `/api/messaging/conversations/${conversationId}/messages/`,
          payload
        );
        const savedDoc = res.data;
        savedDoc.status = savedDoc.status || 'delivered';
        
        setMessages((prev) => {
          if (prev.some((m) => m.id === savedDoc.id)) return prev;
          return [...prev, savedDoc];
        });

        // Note: HTTP POST /messages/ already saves to MongoDB and broadcasts via channel_layer.
        // Do NOT re-send over WebSocket here or DirectMessageConsumer will create a duplicate message.

        return savedDoc;
      } catch (err) {
        console.error('Send message error:', err);
      }
    },
    [conversationId, sendTyping]
  );

  const updateMessage = useCallback((updatedMsg: any) => {
    if (!updatedMsg || !updatedMsg.id) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === updatedMsg.id ? updatedMsg : m))
    );
  }, []);

  const sendReaction = useCallback(
    async (messageId: string, emoji: string) => {
      try {
        const res = await api.post(
          `/api/messaging/conversations/${conversationId}/messages/${messageId}/react/`,
          { emoji }
        );
        if (res.data) {
          updateMessage(res.data);
        }
      } catch (err) {
        console.error('Reaction API error:', err);
      }
    },
    [conversationId, updateMessage]
  );

  const editMessage = useCallback(
    async (messageId: string, newContent: string) => {
      // Optimistic update
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, content: newContent, edited: true, edited_at: new Date().toISOString() }
            : m
        )
      );

      // WebSocket broadcast
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            action: 'edit',
            message_id: messageId,
            content: newContent,
          })
        );
      }

      // REST persistence
      try {
        const res = await api.patch(
          `/api/messaging/conversations/${conversationId}/messages/${messageId}/`,
          { content: newContent }
        );
        if (res.data) {
          updateMessage(res.data);
        }
        return res.data;
      } catch (err) {
        console.error('Edit message error:', err);
        throw err;
      }
    },
    [conversationId, updateMessage]
  );

  const deleteMessage = useCallback(
    async (messageId: string, deleteType: 'for_everyone' | 'for_me' = 'for_me') => {
      // Optimistic update
      if (deleteType === 'for_everyone') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? { ...m, is_deleted: true, content: 'This message was deleted', attachments: [], reactions: [] }
              : m
          )
        );
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
      }

      // WebSocket broadcast
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            action: 'delete',
            message_id: messageId,
            delete_type: deleteType,
          })
        );
      }

      // REST persistence
      try {
        await api.delete(
          `/api/messaging/conversations/${conversationId}/messages/${messageId}/?type=${deleteType}`
        );
      } catch (err) {
        console.error('Delete message error:', err);
        throw err;
      }
    },
    [conversationId]
  );

  return {
    messages,
    isLoading,
    typingUsers,
    onlineUsers,
    lastSeenMap,
    sendTyping,
    markAsRead,
    sendMessage,
    updateMessage,
    sendReaction,
    editMessage,
    deleteMessage,
    refetch,
  };
}
