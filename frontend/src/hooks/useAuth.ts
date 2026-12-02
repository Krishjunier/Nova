'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useMutation } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth'
import * as authApi from '@/lib/auth'
import type { User } from '@/types'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface UseAuthReturn {
  user: User | null
  isAuthenticated: boolean
  isLoading: boolean
  error: string | null
  login: (credentials: any) => Promise<void>
  logout: () => Promise<void>
  register: (credentials: any) => Promise<void>
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useAuth(): UseAuthReturn {
  const router = useRouter()

  const {
    user,
    isAuthenticated,
    isLoading: storeLoading,
    error: storeError,
    setUser,
    setLoading,
    setError,
    logout: storeLogout,
  } = useAuthStore()

  // ------------------------------------------------------------------
  // Login
  // ------------------------------------------------------------------
  const loginMutation = useMutation({
    mutationFn: (credentials: any) => authApi.login(credentials),
    onMutate: () => {
      setLoading(true)
      setError(null)
    },
    onSuccess: (data) => {
      setUser(data.user || data)
      setLoading(false)
      router.push('/home')
    },
    onError: (err: Error) => {
      setError(err.message ?? 'Login failed')
      setLoading(false)
    },
  })

  // ------------------------------------------------------------------
  // Register
  // ------------------------------------------------------------------
  const registerMutation = useMutation({
    mutationFn: (credentials: any) =>
      authApi.register(credentials),
    onMutate: () => {
      setLoading(true)
      setError(null)
    },
    onSuccess: (data) => {
      setUser(data.user || data)
      setLoading(false)
      router.push('/home')
    },
    onError: (err: Error) => {
      setError(err.message ?? 'Registration failed')
      setLoading(false)
    },
  })

  // ------------------------------------------------------------------
  // Logout
  // ------------------------------------------------------------------
  const logoutMutation = useMutation({
    mutationFn: () => authApi.logout(),
    onMutate: () => {
      setLoading(true)
      setError(null)
    },
    onSuccess: () => {
      storeLogout()
    },
    onError: (err: Error) => {
      // Even on error, clear local state and redirect
      storeLogout()
      setError(err.message ?? 'Logout failed')
    },
  })

  // ------------------------------------------------------------------
  // Stable callbacks
  // ------------------------------------------------------------------
  const login = useCallback(
    (credentials: any) => loginMutation.mutateAsync(credentials),
    [loginMutation],
  )

  const register = useCallback(
    (credentials: any) =>
      registerMutation.mutateAsync(credentials),
    [registerMutation],
  )

  const logout = useCallback(
    () => logoutMutation.mutateAsync(),
    [logoutMutation],
  )

  const isLoading =
    storeLoading ||
    loginMutation.isPending ||
    registerMutation.isPending ||
    logoutMutation.isPending

  const error =
    storeError ??
    (loginMutation.error as Error | null)?.message ??
    (registerMutation.error as Error | null)?.message ??
    (logoutMutation.error as Error | null)?.message ??
    null

  return {
    user,
    isAuthenticated,
    isLoading,
    error,
    login,
    logout,
    register,
  }
}
