'use client'

import { useCallback } from 'react'
import {
  useQuery,
  useMutation,
  useQueryClient,
  useInfiniteQuery,
} from '@tanstack/react-query'
import apiClient from '@/lib/apiClient'
import type { Post, CreatePostData } from '@/types/post'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PostPage {
  posts: Post[]
  next_cursor: string | null
  count: number
}

export interface UsePostReturn {
  // Single post query (only populated when postId is provided)
  post: Post | undefined
  isLoadingPost: boolean
  postError: Error | null

  // Replies
  replies: Post[]
  isLoadingReplies: boolean

  // Mutations
  createPost: (data: CreatePostData) => Promise<Post>
  deletePost: (id: string) => Promise<void>
  likePost: (id: string) => Promise<void>
  unlikePost: (id: string) => Promise<void>
  bookmarkPost: (id: string) => Promise<void>
  unbookmarkPost: (id: string) => Promise<void>
  repostPost: (id: string) => Promise<void>
  unrepostPost: (id: string) => Promise<void>

  isCreating: boolean
  isDeleting: boolean
  isLiking: boolean
  isBookmarking: boolean
  isReposting: boolean
}

// ---------------------------------------------------------------------------
// Helper — optimistic toggle on a feed/post list cache
// ---------------------------------------------------------------------------

type OptimisticToggle = {
  field: 'is_liked' | 'is_bookmarked' | 'is_reposted'
  counterField: 'likes_count' | 'bookmarks_count' | 'reposts_count'
  value: boolean
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function usePost(postId?: string): UsePostReturn {
  const queryClient = useQueryClient()

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /** Optimistically update a single post in all relevant caches */
  const optimisticallyUpdatePost = (
    id: string,
    { field, counterField, value }: OptimisticToggle,
  ) => {
    const postKey = ['post', id]

    // Snapshot for rollback
    const previousPost = queryClient.getQueryData<Post>(postKey)

    // Update single-post cache
    queryClient.setQueryData<Post>(postKey, (old) => {
      if (!old) return old
      return {
        ...old,
        [field]: value,
        [counterField]: ((old as any)[counterField] ?? 0) + (value ? 1 : -1),
      }
    })

    // Update feed caches that contain this post
    queryClient.setQueriesData<{ pages: PostPage[] }>(
      { queryKey: ['feed'], exact: false },
      (old) => {
        if (!old) return old
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            posts: page.posts.map((p) =>
              String(p.id) === String(id)
                ? {
                    ...p,
                    [field]: value,
                    [counterField]: ((p as any)[counterField] ?? 0) + (value ? 1 : -1),
                  }
                : p,
            ),
          })),
        }
      },
    )

    return previousPost
  }

  // -------------------------------------------------------------------------
  // Single post query
  // -------------------------------------------------------------------------

  const {
    data: post,
    isLoading: isLoadingPost,
    error: postError,
  } = useQuery<Post, Error>({
    queryKey: ['post', postId],
    queryFn: async () => {
      const res = await apiClient.get<Post>(`/api/v1/posts/${postId}/`)
      return res.data
    },
    enabled: !!postId,
    staleTime: 30_000,
  })

  // -------------------------------------------------------------------------
  // Replies query
  // -------------------------------------------------------------------------

  const { data: repliesData, isLoading: isLoadingReplies } = useQuery<
    PostPage,
    Error
  >({
    queryKey: ['post', postId, 'replies'],
    queryFn: async () => {
      const res = await apiClient.get<PostPage>(
        `/api/v1/posts/${postId}/replies/`,
      )
      return res.data
    },
    enabled: !!postId,
    staleTime: 30_000,
  })

  const replies = repliesData?.posts ?? []

  // -------------------------------------------------------------------------
  // Create post
  // -------------------------------------------------------------------------

  const createMutation = useMutation<Post, Error, CreatePostData>({
    mutationFn: async (data) => {
      const res = await apiClient.post<Post>('/api/v1/posts/', data)
      return res.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
  })

  // -------------------------------------------------------------------------
  // Delete post
  // -------------------------------------------------------------------------

  const deleteMutation = useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`/api/v1/posts/${id}/`)
    },
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: ['post', id] })
      queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
  })

  // -------------------------------------------------------------------------
  // Like / Unlike
  // -------------------------------------------------------------------------

  const likeMutation = useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.post(`/api/v1/posts/${id}/like/`)
    },
    onMutate: (id) =>
      optimisticallyUpdatePost(id, {
        field: 'is_liked',
        counterField: 'likes_count',
        value: true,
      }),
    onError: (_err, id, previousPost) => {
      if (previousPost) queryClient.setQueryData(['post', id], previousPost)
      queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
  })

  const unlikeMutation = useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`/api/v1/posts/${id}/like/`)
    },
    onMutate: (id) =>
      optimisticallyUpdatePost(id, {
        field: 'is_liked',
        counterField: 'likes_count',
        value: false,
      }),
    onError: (_err, id, previousPost) => {
      if (previousPost) queryClient.setQueryData(['post', id], previousPost)
      queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
  })

  // -------------------------------------------------------------------------
  // Bookmark / Unbookmark
  // -------------------------------------------------------------------------

  const bookmarkMutation = useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.post(`/api/v1/posts/${id}/bookmark/`)
    },
    onMutate: (id) =>
      optimisticallyUpdatePost(id, {
        field: 'is_bookmarked',
        counterField: 'bookmarks_count',
        value: true,
      }),
    onError: (_err, id, previousPost) => {
      if (previousPost) queryClient.setQueryData(['post', id], previousPost)
      queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
  })

  const unbookmarkMutation = useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`/api/v1/posts/${id}/bookmark/`)
    },
    onMutate: (id) =>
      optimisticallyUpdatePost(id, {
        field: 'is_bookmarked',
        counterField: 'bookmarks_count',
        value: false,
      }),
    onError: (_err, id, previousPost) => {
      if (previousPost) queryClient.setQueryData(['post', id], previousPost)
      queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
  })

  // -------------------------------------------------------------------------
  // Repost / Unrepost
  // -------------------------------------------------------------------------

  const repostMutation = useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.post(`/api/v1/posts/${id}/repost/`)
    },
    onMutate: (id) =>
      optimisticallyUpdatePost(id, {
        field: 'is_reposted',
        counterField: 'reposts_count',
        value: true,
      }),
    onError: (_err, id, previousPost) => {
      if (previousPost) queryClient.setQueryData(['post', id], previousPost)
      queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
  })

  const unrepostMutation = useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`/api/v1/posts/${id}/repost/`)
    },
    onMutate: (id) =>
      optimisticallyUpdatePost(id, {
        field: 'is_reposted',
        counterField: 'reposts_count',
        value: false,
      }),
    onError: (_err, id, previousPost) => {
      if (previousPost) queryClient.setQueryData(['post', id], previousPost)
      queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['feed'] })
    },
  })

  // -------------------------------------------------------------------------
  // Stable callbacks
  // -------------------------------------------------------------------------

  const createPost = useCallback(
    (data: CreatePostData) => createMutation.mutateAsync(data),
    [createMutation],
  )
  const deletePost = useCallback(
    (id: string) => deleteMutation.mutateAsync(id),
    [deleteMutation],
  )
  const likePost = useCallback(
    (id: string) => likeMutation.mutateAsync(id),
    [likeMutation],
  )
  const unlikePost = useCallback(
    (id: string) => unlikeMutation.mutateAsync(id),
    [unlikeMutation],
  )
  const bookmarkPost = useCallback(
    (id: string) => bookmarkMutation.mutateAsync(id),
    [bookmarkMutation],
  )
  const unbookmarkPost = useCallback(
    (id: string) => unbookmarkMutation.mutateAsync(id),
    [unbookmarkMutation],
  )
  const repostPost = useCallback(
    (id: string) => repostMutation.mutateAsync(id),
    [repostMutation],
  )
  const unrepostPost = useCallback(
    (id: string) => unrepostMutation.mutateAsync(id),
    [unrepostMutation],
  )

  return {
    post,
    isLoadingPost,
    postError: postError ?? null,

    replies,
    isLoadingReplies,

    createPost,
    deletePost,
    likePost,
    unlikePost,
    bookmarkPost,
    unbookmarkPost,
    repostPost,
    unrepostPost,

    isCreating: createMutation.isPending,
    isDeleting: deleteMutation.isPending,
    isLiking: likeMutation.isPending || unlikeMutation.isPending,
    isBookmarking: bookmarkMutation.isPending || unbookmarkMutation.isPending,
    isReposting: repostMutation.isPending || unrepostMutation.isPending,
  }
}
