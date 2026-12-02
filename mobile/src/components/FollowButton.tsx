import React from 'react';
import { TouchableOpacity, Text, ActivityIndicator } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { userApi } from '@/lib/api';

interface FollowButtonProps {
  username: string;
  isFollowing: boolean;
  size?: 'sm' | 'md';
}

export function FollowButton({ username, isFollowing, size = 'md' }: FollowButtonProps) {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: async () => {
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

  const padX = size === 'sm' ? 'px-3' : 'px-5';
  const padY = size === 'sm' ? 'py-1' : 'py-2';
  const textSize = size === 'sm' ? 'text-xs' : 'text-sm';

  return (
    <TouchableOpacity
      onPress={() => mutation.mutate()}
      disabled={mutation.isPending}
      className={`rounded-full border ${padX} ${padY} items-center justify-center ${
        isFollowing
          ? 'border-dark-border bg-transparent'
          : 'border-nexus bg-nexus'
      }`}
      style={{ minWidth: size === 'sm' ? 72 : 96 }}
    >
      {mutation.isPending ? (
        <ActivityIndicator size="small" color={isFollowing ? '#8888A8' : '#fff'} />
      ) : (
        <Text
          className={`font-semibold ${textSize} ${
            isFollowing ? 'text-dark-subtext dark:text-dark-subtext' : 'text-white'
          }`}
        >
          {isFollowing ? 'Following' : 'Follow'}
        </Text>
      )}
    </TouchableOpacity>
  );
}
