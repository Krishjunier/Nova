/**
 * NOVA — Authentication Zustand store
 *
 * Django session is the single source of truth.
 * Session state is validated against the backend via `initialize()`.
 */

import { create } from 'zustand'
import { getSession } from '@/lib/auth'
import type { User } from '@/types'

// ─── State interface ──────────────────────────────────────────────────────────

export interface AuthState {
  /** The currently authenticated user, or null when logged out */
  user: User | null
  /** Derived flag — true when user is non-null */
  isAuthenticated: boolean
  /** True while the session is being fetched / validated */
  isLoading: boolean
  /** Last authentication error message */
  error: string | null

  // ── Setters ──────────────────────────────────────────────────────────────
  setUser: (user: User | null) => void
  setLoading: (loading: boolean) => void
  setError: (error: string | null) => void

  /** Clear user + auth state & cookies and redirect to /login */
  logout: () => Promise<void>

  /**
   * Called once on application mount to re-validate the persisted session
   * against the backend.  Updates `user` and `isAuthenticated` accordingly.
   */
  initialize: () => Promise<void>
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useAuthStore = create<AuthState>()(
  (set, get) => ({
    user: null,
    isAuthenticated: false,
    isLoading: true,
    error: null,

    setUser(user) {
      if (typeof window !== 'undefined') {
        try {
          if (user) {
            localStorage.setItem('nexus_user', JSON.stringify(user));
          } else {
            localStorage.removeItem('nexus_user');
            localStorage.removeItem('nexus-auth');
          }
        } catch {}
      }
      set({ user, isAuthenticated: user !== null, error: null });
    },

    setLoading(isLoading) {
      set({ isLoading });
    },

    setError(error) {
      set({ error });
    },

    async logout() {
      try {
        const { api } = await import('@/lib/api');
        await api.post('/api/auth/logout/').catch(() => {});
      } catch {}
      try {
        const { logOutOfFirebase } = await import('@/lib/firebase');
        await logOutOfFirebase().catch(() => {});
      } catch {}
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem('nexus_user');
          localStorage.removeItem('nexus-auth');
          localStorage.removeItem('nova_lang_cache');
          document.cookie = 'sessionid=; Path=/; Expires=Thu, 01 Jan 1970 00:00:01 GMT;';
          document.cookie = 'csrftoken=; Path=/; Expires=Thu, 01 Jan 1970 00:00:01 GMT;';
        } catch {}
      }
      set({
        user: null,
        isAuthenticated: false,
        error: null,
        isLoading: false,
      });
      if (typeof window !== 'undefined') {
        window.location.href = '/login';
      }
    },

    async initialize() {
      set({ isLoading: true, error: null });
      try {
        const user = await getSession();
        if (user) {
          if (typeof window !== 'undefined') {
            try {
              localStorage.setItem('nexus_user', JSON.stringify(user));
            } catch {}
          }
          set({
            user,
            isAuthenticated: true,
            isLoading: false,
          });
        } else {
          // Explicitly clear any stale cached user — backend is single source of truth
          if (typeof window !== 'undefined') {
            try {
              localStorage.removeItem('nexus_user');
              localStorage.removeItem('nexus-auth');
            } catch {}
          }
          set({
            user: null,
            isAuthenticated: false,
            isLoading: false,
          });
        }
      } catch (err) {
        console.warn('[AuthStore] Session check returned unauthenticated or error:', err);
        if (typeof window !== 'undefined') {
          try {
            localStorage.removeItem('nexus_user');
            localStorage.removeItem('nexus-auth');
          } catch {}
        }
        set({
          user: null,
          isAuthenticated: false,
          isLoading: false,
          error: null,
        });
      }
    },
  })
);

// ─── Selectors (memoisation helpers) ─────────────────────────────────────────

export const selectUser = (s: AuthState) => s.user
export const selectIsAuthenticated = (s: AuthState) => s.isAuthenticated
export const selectIsLoading = (s: AuthState) => s.isLoading
export const selectAuthError = (s: AuthState) => s.error
