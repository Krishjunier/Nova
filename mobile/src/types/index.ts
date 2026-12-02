// ──────────────────────────────────────────────
// NEXUS Mobile — Shared TypeScript types
// ──────────────────────────────────────────────

// ── User ─────────────────────────────────────
export interface User {
  id: number;
  username: string;
  display_name: string;
  bio: string;
  avatar: string | null;
  header_image: string | null;
  location: string;
  website: string;
  followers_count: number;
  following_count: number;
  posts_count: number;
  is_following: boolean;
  is_followed_by: boolean;
  is_verified: boolean;
  joined_date: string;
}

export interface AuthUser extends User {
  email: string;
  unread_notifications_count: number;
  unread_messages_count: number;
}

// ── Post / Feed ───────────────────────────────
export type PostType = 'post' | 'repost' | 'quote' | 'reply';
export type MediaType = 'image' | 'video' | 'gif';

export interface Media {
  id: number;
  url: string;
  media_type: MediaType;
  width: number | null;
  height: number | null;
  alt_text: string;
}

export interface Post {
  id: number;
  author: User;
  content: string;
  post_type: PostType;
  media: Media[];
  parent_post: Post | null;
  repost_of: Post | null;
  quoted_post: Post | null;
  likes_count: number;
  replies_count: number;
  reposts_count: number;
  quotes_count: number;
  bookmarks_count: number;
  is_liked: boolean;
  is_reposted: boolean;
  is_bookmarked: boolean;
  created_at: string;
  updated_at: string;
  hashtags: string[];
  mentions: string[];
}

// ── Notifications ─────────────────────────────
export type NotificationType =
  | 'like'
  | 'reply'
  | 'repost'
  | 'quote'
  | 'follow'
  | 'mention'
  | 'bookmark';

export interface Notification {
  id: number;
  notification_type: NotificationType;
  actor: User;
  post: Post | null;
  is_read: boolean;
  created_at: string;
}

// ── Messages ──────────────────────────────────
export interface Conversation {
  id: number;
  participants: User[];
  last_message: Message | null;
  unread_count: number;
  updated_at: string;
}

export interface Message {
  id: number;
  conversation: number;
  sender: User;
  content: string;
  is_read: boolean;
  created_at: string;
}

// ── Paginated response ────────────────────────
export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

// ── Auth ──────────────────────────────────────
export interface LoginCredentials {
  username: string;
  password: string;
}

export interface RegisterData {
  username: string;
  email: string;
  password: string;
  password_confirm: string;
  display_name?: string;
}

export interface AuthResponse {
  user: AuthUser;
  message: string;
}

// ── Search ────────────────────────────────────
export type SearchTab = 'top' | 'people' | 'posts' | 'hashtags';

export interface HashtagResult {
  name: string;
  posts_count: number;
}

export interface SearchResults {
  users: User[];
  posts: Post[];
  hashtags: HashtagResult[];
}

// ── Post compose ──────────────────────────────
export interface CreatePostPayload {
  content: string;
  post_type?: PostType;
  parent_post?: number;
  repost_of?: number;
  quoted_post?: number;
  media?: number[];
}

// ── Profile edit ──────────────────────────────
export interface UpdateProfilePayload {
  display_name?: string;
  bio?: string;
  location?: string;
  website?: string;
}
