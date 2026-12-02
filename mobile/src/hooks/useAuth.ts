import { useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { authApi, clearStoredSession } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import type { AuthUser, LoginCredentials, RegisterData } from '@/types';

export function useAuth() {
  const { user, isAuthenticated, setUser, clearUser } = useAuthStore();
  const queryClient = useQueryClient();

  const loginMutation = useMutation({
    mutationFn: async (creds: LoginCredentials) => {
      const res = await authApi.login(creds.username, creds.password);
      return res.data.user as AuthUser;
    },
    onSuccess: (authUser) => {
      setUser(authUser);
      queryClient.clear();
    },
  });

  const registerMutation = useMutation({
    mutationFn: async (data: RegisterData) => {
      const res = await authApi.register(data as unknown as Record<string, string>);
      return res.data.user as AuthUser;
    },
    onSuccess: (authUser) => {
      setUser(authUser);
      queryClient.clear();
    },
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      await authApi.logout();
      await clearStoredSession();
    },
    onSuccess: () => {
      clearUser();
      queryClient.clear();
    },
    onError: async () => {
      // Force local logout even if server fails
      await clearStoredSession();
      clearUser();
      queryClient.clear();
    },
  });

  const refreshUser = useCallback(async () => {
    try {
      const res = await authApi.me();
      setUser(res.data as AuthUser);
    } catch {
      // Session expired
      await clearStoredSession();
      clearUser();
    }
  }, [setUser, clearUser]);

  return {
    user,
    isAuthenticated,
    login: loginMutation.mutateAsync,
    register: registerMutation.mutateAsync,
    logout: logoutMutation.mutate,
    refreshUser,
    isLoginPending: loginMutation.isPending,
    isRegisterPending: registerMutation.isPending,
    isLogoutPending: logoutMutation.isPending,
    loginError: loginMutation.error,
    registerError: registerMutation.error,
  };
}
