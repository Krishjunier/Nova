import { create } from 'zustand';
import { useAuthStore } from '@/store/auth';

export type PendingActionType =
  | 'like'
  | 'repost'
  | 'bookmark'
  | 'share'
  | 'comment'
  | 'create_post'
  | 'follow';

export interface PendingAction {
  type: PendingActionType;
  postId?: string;
  username?: string;
  returnTo?: string;
  label?: string;
}

const STORAGE_KEY = 'nova_pending_action';

export function getSafeNextUrl(next: string | null | undefined, fallback = '/home'): string {
  if (!next || typeof next !== 'string') return fallback;
  const trimmed = next.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  return trimmed;
}

export function savePendingActionToStorage(action: PendingAction | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (action) {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(action));
    } else {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {}
}

export function readPendingActionFromStorage(): PendingAction | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PendingAction;
  } catch {
    return null;
  }
}

interface AuthPromptState {
  isOpen: boolean;
  initialMode: 'login' | 'register';
  pendingAction: PendingAction | null;
  openPrompt: (action?: PendingAction, mode?: 'login' | 'register') => void;
  closePrompt: () => void;
  clearPendingAction: () => void;
  consumePendingAction: () => PendingAction | null;
}

export const useAuthPromptStore = create<AuthPromptState>((set, get) => ({
  isOpen: false,
  initialMode: 'login',
  pendingAction: null,

  openPrompt(action, mode = 'login') {
    const nextAction = action ?? null;
    if (nextAction) {
      savePendingActionToStorage(nextAction);
    }
    set({
      isOpen: true,
      initialMode: mode,
      pendingAction: nextAction,
    });
  },

  closePrompt() {
    set({ isOpen: false });
  },

  clearPendingAction() {
    savePendingActionToStorage(null);
    set({ pendingAction: null });
  },

  consumePendingAction() {
    const fromState = get().pendingAction;
    const fromStorage = readPendingActionFromStorage();
    const action = fromState || fromStorage;
    savePendingActionToStorage(null);
    set({ pendingAction: null });
    return action;
  },
}));

/**
 * Checks whether a user is authenticated; if not, opens the X-style
 * authentication prompt modal and remembers the intended action.
 */
export function requireAuth(action?: PendingAction, mode: 'login' | 'register' = 'login'): boolean {
  const { isAuthenticated, user } = useAuthStore.getState();
  if (isAuthenticated && user) {
    return true;
  }
  const returnTo =
    action?.returnTo ||
    (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/home');
  useAuthPromptStore.getState().openPrompt(
    action ? { ...action, returnTo } : { type: 'create_post', returnTo },
    mode
  );
  return false;
}
