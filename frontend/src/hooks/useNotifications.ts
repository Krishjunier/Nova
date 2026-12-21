'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';

export function useNotifications(filterType: 'all' | 'unread' | 'messages' | 'mentions' = 'all') {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [unreadCount, setUnreadCount] = useState(0);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const wsRef = useRef<WebSocket | null>(null);

  // Check initial browser notification permission
  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermission(Notification.permission);
    }
  }, []);

  // Request browser push permission
  const requestBrowserPermission = useCallback(async () => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        const result = await Notification.requestPermission();
        setPermission(result);
        if (result === 'granted') {
          toast.success('Browser push notifications enabled!');
        } else {
          toast.info('Browser push notifications declined.');
        }
        return result;
      } catch (err) {
        console.error('Error requesting notification permission:', err);
      }
    }
    return 'default';
  }, []);

  // Cross-tab authoritative presence heartbeat (works for both WS and cross-origin SSE)
  useEffect(() => {
    if (!user || typeof window === 'undefined') return;
    let tabId = '';
    try {
      tabId = sessionStorage.getItem('nova_tab_id') || '';
      if (!tabId) {
        tabId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        sessionStorage.setItem('nova_tab_id', tabId);
      }
    } catch {
      tabId = `${Date.now()}`;
    }

    let stopped = false;
    const sendHeartbeat = () => {
      if (stopped) return;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ action: 'heartbeat' }));
        } catch {}
      }
      api.post('/api/messaging/presence/heartbeat/', { tab_id: tabId }).catch((err: any) => {
        const st = err?.response?.status;
        if (st === 401 || st === 403 || st === 405) {
          stopped = true;
        }
      });
    };

    const sendDisconnect = () => {
      try {
        const csrfMatch = document.cookie.match(/csrftoken=([^;]+)/);
        const csrf = csrfMatch ? csrfMatch[1] : '';
        fetch('/api/messaging/presence/disconnect/', {
          method: 'POST',
          credentials: 'include',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            ...(csrf ? { 'X-CSRFToken': csrf } : {}),
          },
          body: JSON.stringify({ tab_id: tabId }),
        }).catch(() => {});
      } catch {
        api.post('/api/messaging/presence/disconnect/', { tab_id: tabId }).catch(() => {});
      }
    };

    sendHeartbeat();
    const interval = setInterval(sendHeartbeat, 30_000);
    window.addEventListener('pagehide', sendDisconnect);

    return () => {
      clearInterval(interval);
      window.removeEventListener('pagehide', sendDisconnect);
      sendDisconnect();
    };
  }, [user]);

  // Fetch initial unread count
  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      return;
    }
    api.get('/api/notifications/unread-count/')
      .then((res) => {
        if (typeof res.data?.unread_count === 'number') {
          setUnreadCount(res.data.unread_count);
        }
      })
      .catch(() => {});
  }, [user]);

  // Fetch notifications list
  const { data: notifications, isLoading, error, refetch } = useQuery({
    queryKey: ['notifications', filterType, user?.id],
    queryFn: async () => {
      const url = filterType === 'all'
        ? '/api/notifications/'
        : `/api/notifications/?type=${filterType}`;
      const res = await api.get(url);
      return res.data?.results || (Array.isArray(res.data) ? res.data : []);
    },
    enabled: !!user,
  });

  // Connect to WebSocket notification stream with SSE fallback
  useEffect(() => {
    if (!user) return;
    let ws: WebSocket | null = null;
    let sse: EventSource | null = null;
    let isCleanedUp = false;

    const isLocalHost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || (isLocalHost ? 'http://localhost:8000' : '');
    const configuredWsUrl =
      process.env.NEXT_PUBLIC_WS_URL || (apiUrl ? apiUrl.replace(/^http/, 'ws') : '');
    const wsUrl = configuredWsUrl;
    if (!wsUrl) return;

    const startSseFallback = () => {
      if (isCleanedUp || sse) return;
      try {
        // Use same-origin /api/notifications/stream/ so first-party session cookies are sent
        sse = new EventSource('/api/notifications/stream/', { withCredentials: true });
        sse.onmessage = (e) => {
          try {
            const payload = JSON.parse(e.data);
            if (typeof payload.unread_count === 'number') {
              setUnreadCount(payload.unread_count);
            }
          } catch {}
        };
      } catch {}
    };

    let isSameOriginWs = false;
    try {
      if (typeof window !== 'undefined') {
        isSameOriginWs = new URL(wsUrl).hostname === window.location.hostname;
      }
    } catch {}

    // Cross-origin WS (e.g. Vercel -> Render) cannot send Vercel's first-party sessionid cookie;
    // go straight to same-origin SSE without triggering a doomed WS handshake error.
    if (!isSameOriginWs) {
      startSseFallback();
      return () => {
        isCleanedUp = true;
        if (sse) sse.close();
      };
    }

    try {
      ws = new WebSocket(`${wsUrl}/ws/notifications/`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (isCleanedUp && ws && ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'unread_count' && typeof data.unread_count === 'number') {
            setUnreadCount(data.unread_count);
          } else if (data.type === 'notification') {
            const notif = data.notification;
            if (typeof data.unread_count === 'number') {
              setUnreadCount(data.unread_count);
            } else {
              setUnreadCount((c) => c + 1);
            }

            // Invalidate query to refresh notification list
            queryClient.invalidateQueries({ queryKey: ['notifications'] });

            // 1. In-app Toast alert
            toast(notif.title || 'New Notification', {
              description: notif.content || '',
              action: notif.link ? {
                label: 'View',
                onClick: () => {
                  window.location.href = notif.link;
                },
              } : undefined,
            });

            // 2. Native Browser Push Notification
            if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
              try {
                const nativeNotif = new Notification(notif.title || 'NOVA Notification', {
                  body: notif.content || '',
                  icon: notif.sender?.avatar || '/favicon.ico',
                });
                if (notif.link) {
                  nativeNotif.onclick = () => {
                    window.focus();
                    window.location.href = notif.link;
                  };
                }
              } catch (e) {
                console.debug('Browser notification error:', e);
              }
            }
          }
        } catch (e) {
          console.debug('WS parse error:', e);
        }
      };

      ws.onerror = () => {
        // Fallback to SSE if WebSocket fails
        if (!isCleanedUp && !sse) {
          try {
            sse = new EventSource(`${apiUrl}/api/notifications/stream/`, { withCredentials: true });
            sse.onmessage = (e) => {
              try {
                const payload = JSON.parse(e.data);
                if (typeof payload.unread_count === 'number') {
                  setUnreadCount(payload.unread_count);
                }
              } catch {}
            };
          } catch {}
        }
      };
    } catch {
      // ignore
    }

    return () => {
      isCleanedUp = true;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
      if (sse) sse.close();
    };
  }, [queryClient, user]);

  const markAsRead = useCallback(async (id: string) => {
    try {
      await api.post(`/api/notifications/${id}/read/`);
      queryClient.setQueriesData({ queryKey: ['notifications'] }, (old: any) =>
        Array.isArray(old) ? old.map((n) => (n.id === id ? { ...n, is_read: true } : n)) : []
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch (err) {
      console.error(err);
    }
  }, [queryClient]);

  const markAllAsRead = useCallback(async () => {
    try {
      await api.post('/api/notifications/read-all/');
      queryClient.setQueriesData({ queryKey: ['notifications'] }, (old: any) =>
        Array.isArray(old) ? old.map((n) => ({ ...n, is_read: true })) : []
      );
      setUnreadCount(0);
      toast.success('All notifications marked as read');
    } catch (err) {
      console.error(err);
    }
  }, [queryClient]);

  return {
    notifications: notifications || [],
    isLoading,
    error,
    unreadCount,
    browserPermission: permission,
    requestBrowserPermission,
    refetch,
    markAsRead,
    markAllAsRead,
  };
}
