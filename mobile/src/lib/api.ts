import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

// ── Constants ─────────────────────────────────────────────────────────────────
const SESSION_COOKIE_KEY = 'nexus_session_cookie';
const CSRF_TOKEN_KEY = 'nexus_csrf_token';

const API_URL =
  (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8000').replace(/\/$/, '');

// ── Axios instance ────────────────────────────────────────────────────────────
export const api = axios.create({
  baseURL: `${API_URL}/api`,
  withCredentials: true,
  timeout: 15_000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function parseCookies(rawHeader: string): Record<string, string> {
  return rawHeader.split(';').reduce<Record<string, string>>((acc, part) => {
    const [k, ...rest] = part.trim().split('=');
    if (k) acc[k.trim()] = rest.join('=').trim();
    return acc;
  }, {});
}

async function getStoredCookie(): Promise<string | null> {
  return AsyncStorage.getItem(SESSION_COOKIE_KEY);
}

async function getStoredCsrf(): Promise<string | null> {
  return AsyncStorage.getItem(CSRF_TOKEN_KEY);
}

export async function clearStoredSession(): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(SESSION_COOKIE_KEY),
    AsyncStorage.removeItem(CSRF_TOKEN_KEY),
  ]);
}

// ── Request interceptor — inject stored cookie + CSRF header ──────────────────
api.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const [cookie, csrf] = await Promise.all([getStoredCookie(), getStoredCsrf()]);

  if (cookie) {
    config.headers.set('Cookie', cookie);
  }
  if (csrf) {
    config.headers.set('X-CSRFToken', csrf);
  }
  return config;
});

// ── Response interceptor — persist session + CSRF cookies ─────────────────────
api.interceptors.response.use(
  async (response) => {
    const setCookie = response.headers['set-cookie'];
    if (setCookie) {
      const raw = Array.isArray(setCookie) ? setCookie.join('; ') : setCookie;
      const parsed = parseCookies(raw);

      const sessionId = parsed['sessionid'];
      const csrfToken = parsed['csrftoken'];

      const saves: Promise<void>[] = [];
      if (sessionId) {
        saves.push(AsyncStorage.setItem(SESSION_COOKIE_KEY, `sessionid=${sessionId}`));
      }
      if (csrfToken) {
        saves.push(
          AsyncStorage.setItem(SESSION_COOKIE_KEY, raw.split(',')[0]!.trim()),
          AsyncStorage.setItem(CSRF_TOKEN_KEY, csrfToken),
        );
      }
      await Promise.all(saves);
    }
    return response;
  },
  (error: AxiosError) => {
    // Surface meaningful error messages
    const data = error.response?.data as Record<string, unknown> | undefined;
    const detail =
      typeof data?.detail === 'string'
        ? data.detail
        : typeof data?.non_field_errors === 'object'
          ? (data.non_field_errors as string[])[0]
          : error.message;

    return Promise.reject(new Error(detail));
  },
);

// ── Auth endpoints ────────────────────────────────────────────────────────────
export const authApi = {
  login: (username: string, password: string) =>
    api.post('/auth/login/', { username, password }),
  register: (data: Record<string, string>) => api.post('/auth/register/', data),
  logout: () => api.post('/auth/logout/'),
  me: () => api.get('/auth/me/'),
  forgotPassword: (email: string) => api.post('/auth/password/reset/', { email }),
};

// ── Feed endpoints ────────────────────────────────────────────────────────────
export const feedApi = {
  getHome: (page = 1) => api.get(`/feed/?page=${page}`),
  getProfile: (username: string, page = 1) =>
    api.get(`/users/${username}/posts/?page=${page}`),
  createPost: (payload: Record<string, unknown>) => api.post('/posts/', payload),
  getPost: (id: number) => api.get(`/posts/${id}/`),
  getReplies: (id: number, page = 1) => api.get(`/posts/${id}/replies/?page=${page}`),
  likePost: (id: number) => api.post(`/posts/${id}/like/`),
  unlikePost: (id: number) => api.delete(`/posts/${id}/like/`),
  repost: (id: number) => api.post(`/posts/${id}/repost/`),
  unrepost: (id: number) => api.delete(`/posts/${id}/repost/`),
  bookmark: (id: number) => api.post(`/posts/${id}/bookmark/`),
  unbookmark: (id: number) => api.delete(`/posts/${id}/bookmark/`),
  deletePost: (id: number) => api.delete(`/posts/${id}/`),
};

// ── User / Profile endpoints ──────────────────────────────────────────────────
export const userApi = {
  getProfile: (username: string) => api.get(`/users/${username}/`),
  follow: (username: string) => api.post(`/users/${username}/follow/`),
  unfollow: (username: string) => api.delete(`/users/${username}/follow/`),
  updateProfile: (data: Record<string, unknown>) =>
    api.patch('/auth/me/', data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  getFollowers: (username: string, page = 1) =>
    api.get(`/users/${username}/followers/?page=${page}`),
  getFollowing: (username: string, page = 1) =>
    api.get(`/users/${username}/following/?page=${page}`),
};

// ── Search endpoints ──────────────────────────────────────────────────────────
export const searchApi = {
  search: (q: string, type = 'top', page = 1) =>
    api.get(`/search/?q=${encodeURIComponent(q)}&type=${type}&page=${page}`),
};

// ── Notifications endpoints ───────────────────────────────────────────────────
export const notificationsApi = {
  list: (page = 1) => api.get(`/notifications/?page=${page}`),
  markAllRead: () => api.post('/notifications/mark-all-read/'),
  markRead: (id: number) => api.patch(`/notifications/${id}/`, { is_read: true }),
};

// ── Messages endpoints ────────────────────────────────────────────────────────
export const messagesApi = {
  listConversations: () => api.get('/conversations/'),
  getConversation: (id: number, page = 1) =>
    api.get(`/conversations/${id}/messages/?page=${page}`),
  sendMessage: (conversationId: number, content: string) =>
    api.post(`/conversations/${conversationId}/messages/`, { content }),
  createConversation: (userId: number) =>
    api.post('/conversations/', { participant_id: userId }),
};

// ── Media upload ──────────────────────────────────────────────────────────────
export const mediaApi = {
  upload: (formData: FormData) =>
    api.post('/media/', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
};
