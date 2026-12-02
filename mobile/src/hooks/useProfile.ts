import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { userApi } from '@/lib/api';
import type { User } from '@/types';

export function useProfile(username: string) {
  return useQuery({
    queryKey: ['profile', username],
    queryFn: async () => {
      const res = await userApi.getProfile(username);
      return res.data as User;
    },
    enabled: !!username,
  });
}

export function useFollowUser(username: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (isFollowing: boolean) => {
      if (isFollowing) {
        await userApi.unfollow(username);
      } else {
        await userApi.follow(username);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile', username] });
    },
  });
}
