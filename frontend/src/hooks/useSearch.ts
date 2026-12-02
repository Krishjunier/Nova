'use client';

import { useState, useEffect, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export function useSearch(initialQuery = '', initialType = 'top') {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [searchType, setSearchType] = useState(initialType);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [hasMediaOnly, setHasMediaOnly] = useState(false);
  const [fromUser, setFromUser] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  // Main Search Query
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['search', debouncedQuery, searchType, verifiedOnly, hasMediaOnly, fromUser],
    queryFn: async () => {
      if (!debouncedQuery.trim()) {
        return { users: [], posts: [], hashtags: [] };
      }
      const params = new URLSearchParams({
        q: debouncedQuery.trim(),
        type: searchType,
      });
      if (verifiedOnly) params.append('verified_only', 'true');
      if (hasMediaOnly) params.append('has_media', 'true');
      if (fromUser.trim()) params.append('from_user', fromUser.trim());

      const res = await api.get(`/api/search/?${params.toString()}`);
      return res.data;
    },
    enabled: debouncedQuery.trim().length > 0,
  });

  // Recent Search History
  const { data: history = [], refetch: refetchHistory } = useQuery({
    queryKey: ['search-history'],
    queryFn: async () => {
      try {
        const res = await api.get('/api/search/history/');
        return Array.isArray(res.data) ? res.data : [];
      } catch {
        return [];
      }
    },
  });

  // Trending Topics
  const { data: trending = [] } = useQuery({
    queryKey: ['trending-topics'],
    queryFn: async () => {
      try {
        const res = await api.get('/api/search/trending/');
        return Array.isArray(res.data) ? res.data : [];
      } catch {
        return [];
      }
    },
  });

  // Suggested Creators / People
  const { data: suggestions = [] } = useQuery({
    queryKey: ['search-suggestions'],
    queryFn: async () => {
      try {
        const res = await api.get('/api/search/suggestions/');
        return Array.isArray(res.data) ? res.data : [];
      } catch {
        return [];
      }
    },
  });

  const deleteHistoryItem = useCallback(async (id: string) => {
    try {
      await api.delete(`/api/search/history/${id}/`);
      queryClient.setQueryData(['search-history'], (old: any[]) =>
        Array.isArray(old) ? old.filter((item) => item.id !== id && item.query !== id) : []
      );
    } catch (err) {
      console.error('Failed to delete search history item:', err);
    }
  }, [queryClient]);

  const clearHistory = useCallback(async () => {
    try {
      await api.delete('/api/search/history/');
      queryClient.setQueryData(['search-history'], []);
    } catch (err) {
      console.error('Failed to clear search history:', err);
    }
  }, [queryClient]);

  return {
    query,
    setQuery,
    searchType,
    setSearchType,
    verifiedOnly,
    setVerifiedOnly,
    hasMediaOnly,
    setHasMediaOnly,
    fromUser,
    setFromUser,
    data,
    isLoading,
    isError,
    history,
    trending,
    suggestions,
    deleteHistoryItem,
    clearHistory,
    refetch,
    refetchHistory,
  };
}
