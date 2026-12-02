import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { feedApi } from '@/lib/api';
import type { PaginatedResponse, Post } from '@/types';

export function useFeed() {
  return useInfiniteQuery({
    queryKey: ['feed', 'home'],
    queryFn: async ({ pageParam = 1 }) => {
      const res = await feedApi.getHome(pageParam as number);
      return res.data as PaginatedResponse<Post>;
    },
    initialPageParam: 1,
    getNextPageParam: (last, _, lastPageParam) =>
      last.next ? (lastPageParam as number) + 1 : undefined,
  });
}

export function useProfileFeed(username: string) {
  return useInfiniteQuery({
    queryKey: ['feed', 'profile', username],
    queryFn: async ({ pageParam = 1 }) => {
      const res = await feedApi.getProfile(username, pageParam as number);
      return res.data as PaginatedResponse<Post>;
    },
    initialPageParam: 1,
    getNextPageParam: (last, _, lastPageParam) =>
      last.next ? (lastPageParam as number) + 1 : undefined,
    enabled: !!username,
  });
}

export function usePostActions() {
  const queryClient = useQueryClient();

  const invalidateFeed = () => {
    queryClient.invalidateQueries({ queryKey: ['feed'] });
  };

  const likeMutation = useMutation({
    mutationFn: async ({ id, isLiked }: { id: number; isLiked: boolean }) => {
      if (isLiked) {
        await feedApi.unlikePost(id);
      } else {
        await feedApi.likePost(id);
      }
    },
    onSuccess: invalidateFeed,
  });

  const repostMutation = useMutation({
    mutationFn: async ({ id, isReposted }: { id: number; isReposted: boolean }) => {
      if (isReposted) {
        await feedApi.unrepost(id);
      } else {
        await feedApi.repost(id);
      }
    },
    onSuccess: invalidateFeed,
  });

  const bookmarkMutation = useMutation({
    mutationFn: async ({ id, isBookmarked }: { id: number; isBookmarked: boolean }) => {
      if (isBookmarked) {
        await feedApi.unbookmark(id);
      } else {
        await feedApi.bookmark(id);
      }
    },
    onSuccess: invalidateFeed,
  });

  const createPostMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await feedApi.createPost(payload);
      return res.data as Post;
    },
    onSuccess: invalidateFeed,
  });

  return { likeMutation, repostMutation, bookmarkMutation, createPostMutation };
}
