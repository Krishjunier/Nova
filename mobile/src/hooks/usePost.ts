import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import { feedApi } from '@/lib/api';
import type { PaginatedResponse, Post } from '@/types';

export function usePost(id: number) {
  return useQuery({
    queryKey: ['post', id],
    queryFn: async () => {
      const res = await feedApi.getPost(id);
      return res.data as Post;
    },
    enabled: !!id,
  });
}

export function usePostReplies(id: number) {
  return useInfiniteQuery({
    queryKey: ['post', id, 'replies'],
    queryFn: async ({ pageParam = 1 }) => {
      const res = await feedApi.getReplies(id, pageParam as number);
      return res.data as PaginatedResponse<Post>;
    },
    initialPageParam: 1,
    getNextPageParam: (last, _, lastPageParam) =>
      last.next ? (lastPageParam as number) + 1 : undefined,
    enabled: !!id,
  });
}

export function useDeletePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => feedApi.deletePost(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });
}
