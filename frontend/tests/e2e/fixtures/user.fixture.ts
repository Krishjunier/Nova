/**
 * NEXUS – User fixture data for E2E tests
 */

export interface MockUser {
  id: string
  username: string
  displayName: string
  email: string
  avatar: string | null
  bio: string
  followersCount: number
  followingCount: number
  postsCount: number
  isVerified: boolean
  isFollowing: boolean
  createdAt: string
}

export interface MockAuthResponse {
  user: MockUser
  accessToken: string
  refreshToken: string
}

export const TEST_USER: MockUser = {
  id: 'user_test_001',
  username: 'testuser',
  displayName: 'Test User',
  email: 'testuser@nexus.dev',
  avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=testuser',
  bio: 'Building the future, one commit at a time. 🚀',
  followersCount: 1240,
  followingCount: 387,
  postsCount: 92,
  isVerified: false,
  isFollowing: false,
  createdAt: '2024-01-15T09:00:00Z',
}

export const OTHER_USER: MockUser = {
  id: 'user_other_001',
  username: 'nexus_admin',
  displayName: 'Nexus Admin',
  email: 'admin@nexus.dev',
  avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=nexus_admin',
  bio: 'Official NEXUS platform account. Welcome! 🌐',
  followersCount: 98500,
  followingCount: 212,
  postsCount: 347,
  isVerified: true,
  isFollowing: false,
  createdAt: '2023-06-01T00:00:00Z',
}

export const FOLLOWED_USER: MockUser = {
  id: 'user_followed_001',
  username: 'alice_dev',
  displayName: 'Alice Dev',
  email: 'alice@nexus.dev',
  avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=alice',
  bio: 'Full-stack engineer. Coffee enthusiast. ☕',
  followersCount: 3820,
  followingCount: 512,
  postsCount: 211,
  isVerified: false,
  isFollowing: true,
  createdAt: '2024-02-20T12:00:00Z',
}

export const AUTH_RESPONSE: MockAuthResponse = {
  user: TEST_USER,
  accessToken: 'mock_access_token_eyJhbGciOiJIUzI1NiJ9.testpayload.sig',
  refreshToken: 'mock_refresh_token_abc123',
}

export const FOLLOWERS_LIST: MockUser[] = [
  {
    id: 'user_follower_001',
    username: 'bob_smith',
    displayName: 'Bob Smith',
    email: 'bob@nexus.dev',
    avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=bob',
    bio: 'Just a regular dev.',
    followersCount: 150,
    followingCount: 200,
    postsCount: 45,
    isVerified: false,
    isFollowing: false,
    createdAt: '2024-03-01T00:00:00Z',
  },
  {
    id: 'user_follower_002',
    username: 'carol_jones',
    displayName: 'Carol Jones',
    email: 'carol@nexus.dev',
    avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=carol',
    bio: 'Designer & developer.',
    followersCount: 780,
    followingCount: 340,
    postsCount: 128,
    isVerified: false,
    isFollowing: true,
    createdAt: '2024-01-28T00:00:00Z',
  },
]

export const FOLLOWING_LIST: MockUser[] = [FOLLOWED_USER, OTHER_USER]

export const SEARCH_USERS_RESULT: MockUser[] = [OTHER_USER, FOLLOWED_USER]
