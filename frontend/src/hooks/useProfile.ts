'use client'

import { useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import apiClient from '@/lib/apiClient'
import type { UserProfile, UpdateProfileData } from '@/types/user'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface FollowersPage {
  users: UserProfile[]
  next_cursor: string | null
  count: number
}

export interface UseProfileReturn {
  // Profile data
  profile: UserProfile | undefined
  isLoadingProfile: boolean
  profileError: Error | null

  // Followers / Following
  followers: UserProfile[]
  isLoadingFollowers: boolean
  following: UserProfile[]
  isLoadingFollowing: boolean

  // Mutations
  followUser: (username: string) => Promise<void>
  unfollowUser: (username: string) => Promise<void>
  updateProfile: (data: UpdateProfileData) => Promise<UserProfile>

  isFollowing: boolean
  isUpdating: boolean
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useProfile(username: string): UseProfileReturn {
  const queryClient = useQueryClient()

  // -------------------------------------------------------------------------
  // Profile query
  // -------------------------------------------------------------------------

  const {
    data: profile,
    isLoading: isLoadingProfile,
    error: profileError,
  } = useQuery<UserProfile, Error>({
    queryKey: ['profile', username],
    queryFn: async () => {
      const res = await apiClient.get<UserProfile>(`/api/v1/users/${username}/`)
      return res.data
    },
    enabled: !!username,
    staleTime: 60_000,
  })

  // -------------------------------------------------------------------------
  // Followers query
  // -------------------------------------------------------------------------

  const { data: followersData, isLoading: isLoadingFollowers } = useQuery<
    FollowersPage,
    Error
  >({
    queryKey: ['profile', username, 'followers'],
    queryFn: async () => {
      const res = await apiClient.get<FollowersPage>(
        `/api/v1/users/${username}/followers/`,
      )
      return res.data
    },
    enabled: !!username,
    staleTime: 60_000,
  })

  // -------------------------------------------------------------------------
  // Following query
  // -------------------------------------------------------------------------

  const { data: followingData, isLoading: isLoadingFollowing } = useQuery<
    FollowersPage,
    Error
  >({
    queryKey: ['profile', username, 'following'],
    queryFn: async () => {
      const res = await apiClient.get<FollowersPage>(
        `/api/v1/users/${username}/following/`,
      )
      return res.data
    },
    enabled: !!username,
    staleTime: 60_000,
  })

  // -------------------------------------------------------------------------
  // Follow mutation (optimistic)
  // -------------------------------------------------------------------------

  const followMutation = useMutation<void, Error, string>({
    mutationFn: async (uname) => {
      await apiClient.post(`/api/v1/users/${uname}/follow/`)
    },
    onMutate: async (uname) => {
      await queryClient.cancelQueries({ queryKey: ['profile', uname] })
      const previousProfile = queryClient.getQueryData<UserProfile>([
        'profile',
        uname,
      ])
      queryClient.setQueryData<UserProfile>(['profile', uname], (old) => {
        if (!old) return old
        return {
          ...old,
          is_following: true,
          followers_count: (old.followers_count ?? 0) + 1,
        }
      })
      return { previousProfile }
    },
    onError: (_err, uname, context: any) => {
      if (context?.previousProfile) {
        queryClient.setQueryData(['profile', uname], context.previousProfile)
      }
    },
    onSettled: (_, __, uname) => {
      queryClient.invalidateQueries({ queryKey: ['profile', uname] })
    },
  })

  // -------------------------------------------------------------------------
  // Unfollow mutation (optimistic)
  // -------------------------------------------------------------------------

  const unfollowMutation = useMutation<void, Error, string>({
    mutationFn: async (uname) => {
      await apiClient.delete(`/api/v1/users/${uname}/follow/`)
    },
    onMutate: async (uname) => {
      await queryClient.cancelQueries({ queryKey: ['profile', uname] })
      const previousProfile = queryClient.getQueryData<UserProfile>([
        'profile',
        uname,
      ])
      queryClient.setQueryData<UserProfile>(['profile', uname], (old) => {
        if (!old) return old
        return {
          ...old,
          is_following: false,
          followers_count: Math.max(0, (old.followers_count ?? 0) - 1),
        }
      })
      return { previousProfile }
    },
    onError: (_err, uname, context: any) => {
      if (context?.previousProfile) {
        queryClient.setQueryData(['profile', uname], context.previousProfile)
      }
    },
    onSettled: (_, __, uname) => {
      queryClient.invalidateQueries({ queryKey: ['profile', uname] })
    },
  })

  // -------------------------------------------------------------------------
  // Update profile mutation
  // -------------------------------------------------------------------------

  const updateProfileMutation = useMutation<
    UserProfile,
    Error,
    UpdateProfileData
  >({
    mutationFn: async (data) => {
      const res = await apiClient.patch<UserProfile>('/api/v1/users/me/', data)
      return res.data
    },
    onSuccess: (updatedProfile) => {
      // Update current user's profile cache
      queryClient.setQueryData<UserProfile>(
        ['profile', updatedProfile.username],
        updatedProfile,
      )
      // Also update the 'me' cache if it exists
      queryClient.setQueryData<UserProfile>(['profile', 'me'], updatedProfile)
    },
  })

  // -------------------------------------------------------------------------
  // Stable callbacks
  // -------------------------------------------------------------------------

  const followUser = useCallback(
    (uname: string) => followMutation.mutateAsync(uname),
    [followMutation],
  )

  const unfollowUser = useCallback(
    (uname: string) => unfollowMutation.mutateAsync(uname),
    [unfollowMutation],
  )

  const updateProfile = useCallback(
    (data: UpdateProfileData) => updateProfileMutation.mutateAsync(data),
    [updateProfileMutation],
  )

  return {
    profile,
    isLoadingProfile,
    profileError: profileError ?? null,

    followers: followersData?.users ?? [],
    isLoadingFollowers,
    following: followingData?.users ?? [],
    isLoadingFollowing,

    followUser,
    unfollowUser,
    updateProfile,

    isFollowing: followMutation.isPending || unfollowMutation.isPending,
    isUpdating: updateProfileMutation.isPending,
  }
}
