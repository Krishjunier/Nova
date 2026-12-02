'use client';

import { useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type FeedType = 'home' | 'for-you' | 'personalized' | 'discover' | 'profile' | 'hashtag';

export interface FeedOptions {
  username?: string;
  hashtag?: string;
  tab?: 'posts' | 'replies' | 'media' | 'likes';
}

export function useFeed(feedType: FeedType, options?: FeedOptions) {
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    isError,
    error,
    refetch,
  } = useInfiniteQuery({
    queryKey: ['feed', feedType, options],
    queryFn: async ({ pageParam = 1 }) => {
      let url = `/api/feed/${feedType}/?page=${pageParam}`;
      if (feedType === 'hashtag' && options?.hashtag) {
        url = `/api/posts/hashtag/${options.hashtag}/?page=${pageParam}`;
      } else if (feedType === 'profile' && options?.username) {
        url = `/api/posts/?author=${options.username}&page=${pageParam}`;
      }

      const res = await api.get(url);
      return res.data;
    },
    getNextPageParam: (lastPage, allPages) => {
      if (lastPage?.next) {
        return allPages.length + 1;
      }
      return undefined;
    },
    initialPageParam: 1,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const posts = useMemo(() => {
    if (!data?.pages) return [];
    return data.pages.flatMap((page: any) => page?.results || (Array.isArray(page) ? page : []));
  }, [data]);

  return {
    posts,
    loadMore: fetchNextPage,
    fetchNextPage,
    hasMore: hasNextPage ?? false,
    hasNextPage: hasNextPage ?? false,
    isFetchingNextPage,
    isLoading,
    isError,
    error: error as Error | null,
    refetch,
  };
}
