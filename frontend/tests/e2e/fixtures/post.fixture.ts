/**
 * NEXUS – Post fixture data for E2E tests
 */
import { TEST_USER, OTHER_USER, FOLLOWED_USER, type MockUser } from './user.fixture'

export interface MockPost {
  id: string
  content: string
  author: MockUser
  likesCount: number
  repliesCount: number
  repostsCount: number
  bookmarksCount: number
  isLiked: boolean
  isBookmarked: boolean
  isReposted: boolean
  imageUrl: string | null
  hashtags: string[]
  mentions: string[]
  createdAt: string
  updatedAt: string
  quotedPost?: MockPost | null
  parentPostId?: string | null
}

export interface MockPostsPage {
  posts: MockPost[]
  nextCursor: string | null
  hasMore: boolean
}

export const POST_1: MockPost = {
  id: 'post_001',
  content: 'Just shipped a new feature on #NEXUS! The real-time messaging is now 10x faster. 🚀 Check it out @nexus_admin',
  author: TEST_USER,
  likesCount: 42,
  repliesCount: 8,
  repostsCount: 12,
  bookmarksCount: 5,
  isLiked: false,
  isBookmarked: false,
  isReposted: false,
  imageUrl: null,
  hashtags: ['NEXUS'],
  mentions: ['nexus_admin'],
  createdAt: '2026-10-28T08:00:00Z',
  updatedAt: '2026-10-28T08:00:00Z',
  quotedPost: null,
  parentPostId: null,
}

export const POST_2: MockPost = {
  id: 'post_002',
  content: 'What\'s your favorite programming language in 2026? Mine is still TypeScript! 💙 #typescript #webdev',
  author: FOLLOWED_USER,
  likesCount: 127,
  repliesCount: 34,
  repostsCount: 22,
  bookmarksCount: 18,
  isLiked: true,
  isBookmarked: false,
  isReposted: false,
  imageUrl: 'https://picsum.photos/seed/post002/800/400',
  hashtags: ['typescript', 'webdev'],
  mentions: [],
  createdAt: '2026-10-28T07:30:00Z',
  updatedAt: '2026-10-28T07:30:00Z',
  quotedPost: null,
  parentPostId: null,
}

export const POST_3: MockPost = {
  id: 'post_003',
  content: 'Welcome to the NEXUS platform! We\'re building the next generation of social networking. Join us! #nexuslaunch',
  author: OTHER_USER,
  likesCount: 5820,
  repliesCount: 892,
  repostsCount: 1430,
  bookmarksCount: 720,
  isLiked: false,
  isBookmarked: true,
  isReposted: false,
  imageUrl: null,
  hashtags: ['nexuslaunch'],
  mentions: [],
  createdAt: '2026-10-27T18:00:00Z',
  updatedAt: '2026-10-27T18:00:00Z',
  quotedPost: null,
  parentPostId: null,
}

export const REPLY_POST: MockPost = {
  id: 'post_reply_001',
  content: 'This is amazing! Love the new speed improvements 🔥',
  author: FOLLOWED_USER,
  likesCount: 7,
  repliesCount: 1,
  repostsCount: 0,
  bookmarksCount: 0,
  isLiked: false,
  isBookmarked: false,
  isReposted: false,
  imageUrl: null,
  hashtags: [],
  mentions: [],
  createdAt: '2026-10-28T08:15:00Z',
  updatedAt: '2026-10-28T08:15:00Z',
  quotedPost: null,
  parentPostId: 'post_001',
}

export const QUOTED_POST: MockPost = {
  id: 'post_quote_001',
  content: 'Adding to this thread: the new architecture is built on top of WebSockets with Redis pub/sub. Full details in our blog post!',
  author: OTHER_USER,
  likesCount: 234,
  repliesCount: 12,
  repostsCount: 45,
  bookmarksCount: 30,
  isLiked: false,
  isBookmarked: false,
  isReposted: false,
  imageUrl: null,
  hashtags: [],
  mentions: [],
  createdAt: '2026-10-28T09:00:00Z',
  updatedAt: '2026-10-28T09:00:00Z',
  quotedPost: POST_1,
  parentPostId: null,
}

export const HOME_FEED_PAGE_1: MockPostsPage = {
  posts: [POST_3, POST_2, POST_1],
  nextCursor: 'cursor_page1_end',
  hasMore: true,
}

export const HOME_FEED_PAGE_2: MockPostsPage = {
  posts: [
    {
      ...POST_1,
      id: 'post_004',
      content: 'Older post – page 2 content loaded via infinite scroll.',
      createdAt: '2026-10-27T12:00:00Z',
      updatedAt: '2026-10-27T12:00:00Z',
    },
    {
      ...POST_2,
      id: 'post_005',
      content: 'Another older post – #testing the infinite scroll feature.',
      createdAt: '2026-10-27T10:00:00Z',
      updatedAt: '2026-10-27T10:00:00Z',
    },
  ],
  nextCursor: null,
  hasMore: false,
}

export const TRENDING_POSTS: MockPostsPage = {
  posts: [POST_3, QUOTED_POST, POST_2],
  nextCursor: null,
  hasMore: false,
}

export const HASHTAG_NEXUS_POSTS: MockPostsPage = {
  posts: [POST_3, POST_1],
  nextCursor: null,
  hasMore: false,
}

export const SEARCH_POSTS_RESULT: MockPostsPage = {
  posts: [POST_1, POST_2],
  nextCursor: null,
  hasMore: false,
}

export const NEW_POST_RESPONSE: MockPost = {
  id: 'post_new_001',
  content: 'Hello NEXUS! This is my first post.',
  author: TEST_USER,
  likesCount: 0,
  repliesCount: 0,
  repostsCount: 0,
  bookmarksCount: 0,
  isLiked: false,
  isBookmarked: false,
  isReposted: false,
  imageUrl: null,
  hashtags: [],
  mentions: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  quotedPost: null,
  parentPostId: null,
}
