/**
 * NEXUS — UI Zustand store
 *
 * Manages transient UI state: panel visibility, composer state, unread counts,
 * and sidebar toggle.  Not persisted — resets on every page load.
 */

import { create } from 'zustand'
import type { Post } from '@/types'

// ─── State interface ──────────────────────────────────────────────────────────

export interface UIState {
  /** Whether the slide-out notifications panel is visible */
  isNotificationsPanelOpen: boolean

  /** Whether the post composer modal is open */
  isPostComposerOpen: boolean

  /** When replying, the post being replied to; null for new posts */
  composerReplyTo: Post | null

  /** Number of unseen notifications (drives badge on bell icon) */
  unreadNotificationCount: number

  /** Number of unread direct messages (drives badge on DM icon) */
  unreadMessageCount: number

  /** Whether the responsive sidebar is expanded (mobile / narrow layouts) */
  sidebarOpen: boolean

  // ── Actions ──────────────────────────────────────────────────────────────

  /** Toggle the notifications slide-out panel */
  toggleNotificationsPanel: () => void

  /** Open the post composer, optionally with a parent post to reply to */
  openPostComposer: (replyTo?: Post) => void

  /** Close the post composer and clear replyTo */
  closePostComposer: () => void

  /** Set the unread notification badge count */
  setUnreadNotificationCount: (count: number) => void

  /** Set the unread direct-message badge count */
  setUnreadMessageCount: (count: number) => void

  /** Toggle the responsive sidebar */
  toggleSidebar: () => void

  /** Explicitly close the sidebar (e.g. on route change) */
  closeSidebar: () => void

  /** Decrement unread notification count by n (min 0) */
  decrementUnreadNotifications: (n?: number) => void

  /** Decrement unread message count by n (min 0) */
  decrementUnreadMessages: (n?: number) => void
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useUIStore = create<UIState>()((set, get) => ({
  isNotificationsPanelOpen: false,
  isPostComposerOpen: false,
  composerReplyTo: null,
  unreadNotificationCount: 0,
  unreadMessageCount: 0,
  sidebarOpen: false,

  toggleNotificationsPanel() {
    set((s) => ({ isNotificationsPanelOpen: !s.isNotificationsPanelOpen }))
  },

  openPostComposer(replyTo?: Post) {
    set({ isPostComposerOpen: true, composerReplyTo: replyTo ?? null })
  },

  closePostComposer() {
    set({ isPostComposerOpen: false, composerReplyTo: null })
  },

  setUnreadNotificationCount(count) {
    set({ unreadNotificationCount: Math.max(0, count) })
  },

  setUnreadMessageCount(count) {
    set({ unreadMessageCount: Math.max(0, count) })
  },

  toggleSidebar() {
    set((s) => ({ sidebarOpen: !s.sidebarOpen }))
  },

  closeSidebar() {
    set({ sidebarOpen: false })
  },

  decrementUnreadNotifications(n = 1) {
    set((s) => ({
      unreadNotificationCount: Math.max(0, s.unreadNotificationCount - n),
    }))
  },

  decrementUnreadMessages(n = 1) {
    set((s) => ({
      unreadMessageCount: Math.max(0, s.unreadMessageCount - n),
    }))
  },
}))

// ─── Selectors ────────────────────────────────────────────────────────────────

export const selectIsNotificationsPanelOpen = (s: UIState) => s.isNotificationsPanelOpen
export const selectIsPostComposerOpen = (s: UIState) => s.isPostComposerOpen
export const selectComposerReplyTo = (s: UIState) => s.composerReplyTo
export const selectUnreadNotificationCount = (s: UIState) => s.unreadNotificationCount
export const selectUnreadMessageCount = (s: UIState) => s.unreadMessageCount
export const selectSidebarOpen = (s: UIState) => s.sidebarOpen
