/**
 * NEXUS – Notification fixture data for E2E tests
 */
import { TEST_USER, OTHER_USER, FOLLOWED_USER } from './user.fixture'
import { POST_1, POST_2 } from './post.fixture'

export type NotificationType = 'like' | 'reply' | 'repost' | 'follow' | 'mention' | 'quote'

export interface MockNotification {
  id: string
  type: NotificationType
  isRead: boolean
  actor: {
    id: string
    username: string
    displayName: string
    avatar: string | null
  }
  post?: {
    id: string
    contentPreview: string
  } | null
  createdAt: string
}

export interface MockNotificationsPage {
  notifications: MockNotification[]
  unreadCount: number
  nextCursor: string | null
  hasMore: boolean
}

export const NOTIF_LIKE: MockNotification = {
  id: 'notif_001',
  type: 'like',
  isRead: false,
  actor: {
    id: OTHER_USER.id,
    username: OTHER_USER.username,
    displayName: OTHER_USER.displayName,
    avatar: OTHER_USER.avatar,
  },
  post: {
    id: POST_1.id,
    contentPreview: POST_1.content.substring(0, 80),
  },
  createdAt: '2026-10-28T10:00:00Z',
}

export const NOTIF_REPLY: MockNotification = {
  id: 'notif_002',
  type: 'reply',
  isRead: false,
  actor: {
    id: FOLLOWED_USER.id,
    username: FOLLOWED_USER.username,
    displayName: FOLLOWED_USER.displayName,
    avatar: FOLLOWED_USER.avatar,
  },
  post: {
    id: 'post_reply_001',
    contentPreview: 'This is amazing! Love the new speed improvements 🔥',
  },
  createdAt: '2026-10-28T09:45:00Z',
}

export const NOTIF_REPOST: MockNotification = {
  id: 'notif_003',
  type: 'repost',
  isRead: true,
  actor: {
    id: OTHER_USER.id,
    username: OTHER_USER.username,
    displayName: OTHER_USER.displayName,
    avatar: OTHER_USER.avatar,
  },
  post: {
    id: POST_2.id,
    contentPreview: POST_2.content.substring(0, 80),
  },
  createdAt: '2026-10-28T09:00:00Z',
}

export const NOTIF_FOLLOW: MockNotification = {
  id: 'notif_004',
  type: 'follow',
  isRead: false,
  actor: {
    id: 'user_new_follower',
    username: 'dan_wave',
    displayName: 'Dan Wave',
    avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=dan',
  },
  post: null,
  createdAt: '2026-10-28T08:30:00Z',
}

export const NOTIF_MENTION: MockNotification = {
  id: 'notif_005',
  type: 'mention',
  isRead: false,
  actor: {
    id: FOLLOWED_USER.id,
    username: FOLLOWED_USER.username,
    displayName: FOLLOWED_USER.displayName,
    avatar: FOLLOWED_USER.avatar,
  },
  post: {
    id: 'post_mention_001',
    contentPreview: `Hey @${TEST_USER.username}, what do you think about the new release?`,
  },
  createdAt: '2026-10-28T07:00:00Z',
}

export const NOTIF_QUOTE: MockNotification = {
  id: 'notif_006',
  type: 'quote',
  isRead: true,
  actor: {
    id: OTHER_USER.id,
    username: OTHER_USER.username,
    displayName: OTHER_USER.displayName,
    avatar: OTHER_USER.avatar,
  },
  post: {
    id: 'post_quote_001',
    contentPreview: 'Adding to this thread: the new architecture is built on top of WebSockets...',
  },
  createdAt: '2026-10-27T22:00:00Z',
}

export const NOTIFICATIONS_PAGE: MockNotificationsPage = {
  notifications: [NOTIF_LIKE, NOTIF_REPLY, NOTIF_REPOST, NOTIF_FOLLOW, NOTIF_MENTION, NOTIF_QUOTE],
  unreadCount: 4,
  nextCursor: null,
  hasMore: false,
}

export const MENTIONS_ONLY_PAGE: MockNotificationsPage = {
  notifications: [NOTIF_MENTION],
  unreadCount: 1,
  nextCursor: null,
  hasMore: false,
}

export const REALTIME_NOTIFICATION: MockNotification = {
  id: 'notif_rt_001',
  type: 'like',
  isRead: false,
  actor: {
    id: 'user_rt',
    username: 'realtime_user',
    displayName: 'Realtime User',
    avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=rt',
  },
  post: {
    id: POST_1.id,
    contentPreview: POST_1.content.substring(0, 80),
  },
  createdAt: new Date().toISOString(),
}
