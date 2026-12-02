'use client';

import { useEffect, useRef, useCallback } from 'react';
import { api } from '@/lib/api';

/**
 * Batches post impression events as posts scroll into the user's viewport.
 * Automatically flushes to /api/feed/impressions/ after debounce or window unload.
 */
export function useImpressionTracker(feedType: string = 'for-you') {
  const pendingPostIds = useRef<Set<string>>(new Set());
  const sessionObservedIds = useRef<Set<string>>(new Set());
  const flushTimer = useRef<NodeJS.Timeout | null>(null);

  const flushImpressions = useCallback(async () => {
    if (pendingPostIds.current.size === 0) return;

    const ids = Array.from(pendingPostIds.current);
    pendingPostIds.current.clear();

    try {
      await api.post('/api/feed/impressions/', {
        post_ids: ids,
        feed_type: feedType,
      });
    } catch (err) {
      // Non-critical background telemetry; fail silently
    }
  }, [feedType]);

  const scheduleFlush = useCallback(() => {
    if (flushTimer.current) clearTimeout(flushTimer.current);
    flushTimer.current = setTimeout(() => {
      flushImpressions();
    }, 2000); // 2 second batch interval
  }, [flushImpressions]);

  const observePost = useCallback((postId: string) => {
    if (!postId) return;
    const idStr = String(postId);
    if (sessionObservedIds.current.has(idStr)) return;
    sessionObservedIds.current.add(idStr);
    pendingPostIds.current.add(idStr);
    scheduleFlush();
  }, [scheduleFlush]);

  useEffect(() => {
    return () => {
      if (flushTimer.current) clearTimeout(flushTimer.current);
      if (pendingPostIds.current.size > 0) {
        flushImpressions();
      }
    };
  }, [flushImpressions]);

  return { observePost, flushImpressions };
}
