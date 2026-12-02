/**
 * NEXUS — Global TypeScript type definitions
 *
 * Single source of truth for every domain entity used across the frontend.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Enums
// ─────────────────────────────────────────────────────────────────────────────

export enum PostType {
  Post     = 'post',
  Reply    = 'reply',
  Repost   = 'repost',
  Quote    = 'quote',
}

export enum NotificationType {
  Like          = 'like',
  Comment       = 'comment',
  Follow        = 'follow',
  Mention       = 'mention',
  Repost        = 'repost',
  Quote         = 'quote',
  SystemMessage = 'system_message',
  CommunityInvite = 'community_invite',
  ListAdd       = 'list_add',
}

export enum MediaType {
  Image = 'image',
  Video = 'video',
  Gif   = 'gif',
}

export enum MemberRole {
  Owner     = 'owner',
  Moderator = 'moderator',
  Member    = 'member',
}

export enum ConversationType {
  Direct = 'direct',
  Group  = 'group',
}

// ─────────────────────────────────────────────────────────────────────────────
// User
// ─────────────────────────────────────────────────────────────────────────────

export interface User {
  id: number | string
  username: string
  email?: string
  displayName?: string
  display_name?: string
  avatar: string | null
  bio?: string
  isVerified?: boolean
  is_verified?: boolean
  isPrivate?: boolean
  is_private?: boolean
  isActive?: boolean
  is_active?: boolean
  dateJoined?: string           // ISO 8601
  date_joined?: string
  lastSeen?: string | null      // ISO 8601
  websiteUrl?: string | null
  website?: string | null
  location?: string | null
  date_of_birth?: string | null
  preferred_language?: string
  timezone?: string
  coverImage?: string | null
  cover_image?: string | null
  banner_image?: string | null
}

export interface UserProfile extends User {
  stats?: UserStats
  followers_count?: number
  following_count?: number
  posts_count?: number
  /** Whether the current viewer follows this user */
  isFollowing?: boolean
  is_following?: boolean
  /** Whether this user follows the current viewer */
  isFollowedBy?: boolean
  /** Whether the current viewer has sent a follow request (for private accounts) */
  hasFollowRequest?: boolean
  /** Whether the current viewer has blocked this user */
  isBlocked?: boolean
  /** Whether this user has blocked the current viewer */
  isBlockedBy?: boolean
  /** Whether the current viewer has muted this user */
  isMuted: boolean
}

export interface UserStats {
  postsCount: number
  followersCount: number
  followingCount: number
  likesCount: number
}

// ─────────────────────────────────────────────────────────────────────────────
// Post / Feed
// ─────────────────────────────────────────────────────────────────────────────

export interface PostMedia {
  id: number
  url: string
  type: MediaType
  width: number | null
  height: number | null
  altText: string | null
  thumbnailUrl: string | null
}

export interface Post {
  id: number
  author: User
  content: string
  postType: PostType
  /** For replies — the post this is a direct reply to */
  replyTo: Post | null
  /** For quote-reposts — the post being quoted */
  quotedPost: Post | null
  media: PostMedia[]
  hashtags: string[]
  mentions: User[]
  likesCount?: number
  likes_count?: number
  repliesCount?: number
  replies_count?: number
  repostsCount?: number
  reposts_count?: number
  quotesCount?: number
  quotes_count?: number
  bookmarksCount?: number
  bookmarks_count?: number
  viewsCount?: number
  views_count?: number
  /** Whether the current viewer has liked this post */
  isLiked?: boolean
  is_liked?: boolean
  /** Whether the current viewer has reposted this post */
  isReposted?: boolean
  is_reposted?: boolean
  /** Whether the current viewer has bookmarked this post */
  isBookmarked?: boolean
  is_bookmarked?: boolean
  isPinned?: boolean
  isEdited?: boolean
  recommendation_reason?: string | null
  recommendationReason?: string | null
  createdAt?: string    // ISO 8601
  created_at?: string
  updatedAt?: string    // ISO 8601
  updated_at?: string
}

/** Feed item — wraps a Post with optional repost context */
export interface FeedPost {
  post: Post
  /** Set when this item is a repost — the user who reposted */
  repostedBy: User | null
  /** ISO 8601 — when this item appeared in the feed */
  feedAt: string
}

// Reply is semantically identical to a Post with postType === PostType.Reply
export type Comment = Post

// ─────────────────────────────────────────────────────────────────────────────
// Interactions
// ─────────────────────────────────────────────────────────────────────────────

export interface Like {
  id: number
  user: User
  post: number       // Post ID
  createdAt: string
}

export interface Bookmark {
  id: number
  user: number       // User ID
  post: Post
  createdAt: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Notifications
// ─────────────────────────────────────────────────────────────────────────────

export interface Notification {
  id: number
  type: NotificationType
  actor: User
  /** Post associated with the notification (nullable for follow notifications) */
  post: Post | null
  /** Notification-type-specific text (pre-rendered by the server) */
  text: string
  isRead: boolean
  createdAt: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Messaging
// ─────────────────────────────────────────────────────────────────────────────

export interface Message {
  id: number
  conversation: number   // Conversation ID
  sender: User
  content: string
  media: PostMedia[]
  isRead: boolean
  readAt: string | null
  isDeleted: boolean
  createdAt: string
  updatedAt: string
}

export interface ConversationParticipant {
  user: User
  joinedAt: string
  lastRead: string | null
  role: 'admin' | 'member'
}

export interface Conversation {
  id: number
  type: ConversationType
  name: string | null           // Non-null for group conversations
  avatar: string | null
  participants: ConversationParticipant[]
  lastMessage: Message | null
  unreadCount: number
  createdAt: string
  updatedAt: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Communities
// ─────────────────────────────────────────────────────────────────────────────

export interface Community {
  id: number
  name: string
  slug: string
  description: string
  avatar: string | null
  coverImage: string | null
  isPrivate: boolean
  isVerified: boolean
  membersCount: number
  postsCount: number
  owner: User
  createdAt: string
}

export interface CommunityMember {
  user: User
  community: number   // Community ID
  role: MemberRole
  joinedAt: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Lists
// ─────────────────────────────────────────────────────────────────────────────

export interface UserList {
  id: number
  owner: User
  name: string
  description: string
  isPrivate: boolean
  membersCount: number
  followersCount: number
  /** Whether the current viewer follows this list */
  isFollowing: boolean
  createdAt: string
  updatedAt: string
}

export interface ListMember {
  user: User
  list: number     // UserList ID
  addedAt: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Hashtags
// ─────────────────────────────────────────────────────────────────────────────

export interface Hashtag {
  id: number
  name: string          // Without the '#' prefix
  postsCount: number
  createdAt: string
}

export interface TrendingHashtag extends Hashtag {
  /** Percentage change in posts over the last 24 h */
  trendScore: number
  recentPostsCount: number   // Posts in the last 24 h
}

// ─────────────────────────────────────────────────────────────────────────────
// Pagination
// ─────────────────────────────────────────────────────────────────────────────

/** Standard DRF paginated list response */
export interface PaginatedResponse<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

/** Cursor-based pagination for infinite scroll */
export interface InfiniteResponse<T> {
  results: T[]
  nextCursor: string | null
  hasMore: boolean
}

// ─────────────────────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────────────────────

export interface ApiError {
  message: string
  status: number
  /** Field-level validation errors keyed by field name */
  errors: Record<string, string[]>
}

// ─────────────────────────────────────────────────────────────────────────────
// Auth DTOs
// ─────────────────────────────────────────────────────────────────────────────

export interface RegisterData {
  username: string
  email: string
  password: string
  password2: string
  displayName?: string
}

export interface ChangePasswordData {
  oldPassword: string
  newPassword: string
  newPassword2: string
}

export interface ResetPasswordData {
  uid: string
  token: string
  newPassword: string
  newPassword2: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Search
// ─────────────────────────────────────────────────────────────────────────────

export interface AuthTokens {
  access: string;
  refresh: string;
}

export interface CreatePostData {
  content: string;
  media_ids?: string[];
  reply_to?: string | number;
  repost_of?: string | number;
}

export interface UpdateProfileData {
  displayName?: string;
  display_name?: string;
  bio?: string;
  location?: string;
  website?: string;
  websiteUrl?: string;
  avatar?: string | null;
  coverImage?: string | null;
  isPrivate?: boolean;
}

export interface SearchResults {
  users: User[]
  posts: Post[]
  hashtags: Hashtag[]
  communities: Community[]
  /** Total hit count across all categories */
  totalCount: number
  query: string
}
