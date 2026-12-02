// ──────────────────────────────────────────────
// NEXUS Frontend — API Client (Axios + Cookie auth)
// ──────────────────────────────────────────────
import axios, { AxiosError } from 'axios';

const API_URL =
  typeof window !== 'undefined'
    ? ''
    : (process.env.BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

export const api = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  timeout: 15_000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// ── CSRF helper ───────────────────────────────────────────────────────────────
function getCsrfFromCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/csrftoken=([^;]+)/);
  return match ? match[1] ?? null : null;
}

let csrfPromise: Promise<string | null> | null = null;
async function ensureCsrfToken(): Promise<string | null> {
  const token = getCsrfFromCookie();
  if (token) return token;
  if (!csrfPromise && typeof window !== 'undefined') {
    csrfPromise = fetch('/api/accounts/csrf/')
      .then((res) => res.json())
      .then((data) => data?.csrfToken || null)
      .catch(() => null)
      .finally(() => {
        csrfPromise = null;
      });
  }
  return csrfPromise;
}

// ── Request interceptor — normalize /api prefix & inject CSRF header ──────────
api.interceptors.request.use(async (config) => {
  if (config.url && !config.url.startsWith('/api') && !config.url.startsWith('http')) {
    config.url = `/api${config.url.startsWith('/') ? '' : '/'}${config.url}`;
  }
  if (config.method && config.method.toLowerCase() !== 'get' && typeof document !== 'undefined') {
    const csrf = await ensureCsrfToken();
    if (csrf) {
      config.headers.set('X-CSRFToken', csrf);
    }
  }
  return config;
});

// ── Response interceptor — surface error messages ────────────────────────────
api.interceptors.response.use(
  (res) => res,
  (error: AxiosError) => {
    const data = error.response?.data as Record<string, any> | undefined;
    let detail = '';
    if (typeof data?.detail === 'string') {
      detail = data.detail;
    } else if (Array.isArray(data?.non_field_errors) && data.non_field_errors[0]) {
      detail = String(data.non_field_errors[0]);
    } else if (data && typeof data === 'object') {
      const firstKey = Object.keys(data)[0];
      if (firstKey) {
        const val = data[firstKey];
        detail = Array.isArray(val) ? `${firstKey}: ${val[0]}` : `${firstKey}: ${val}`;
      }
    }
    if (!detail) {
      detail = error.message;
    }
    const enhancedError: any = new Error(detail);
    enhancedError.response = error.response;
    enhancedError.isAxiosError = true;
    return Promise.reject(enhancedError);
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
  createPost: (payload: FormData | Record<string, unknown>) =>
    api.post('/posts/', payload, {
      headers:
        payload instanceof FormData
          ? { 'Content-Type': 'multipart/form-data' }
          : undefined,
    }),
  getPost: (id: number) => api.get(`/posts/${id}/`),
  getReplies: (id: number, page = 1) =>
    api.get(`/posts/${id}/replies/?page=${page}`),
  likePost: (id: number) => api.post(`/posts/${id}/like/`),
  unlikePost: (id: number) => api.delete(`/posts/${id}/like/`),
  repost: (id: number) => api.post(`/posts/${id}/repost/`),
  unrepost: (id: number) => api.delete(`/posts/${id}/repost/`),
  bookmark: (id: number) => api.post(`/posts/${id}/bookmark/`),
  unbookmark: (id: number) => api.delete(`/posts/${id}/bookmark/`),
  deletePost: (id: number) => api.delete(`/posts/${id}/`),
  getHashtagSuggestions: (q: string) =>
    api.get(`/hashtags/?q=${encodeURIComponent(q)}`),
};

// ── User / Profile endpoints ──────────────────────────────────────────────────
export const userApi = {
  getProfile: (username: string) => api.get(`/accounts/profile/${username}/`),
  follow: (username: string) => api.post(`/accounts/profile/${username}/follow/`),
  unfollow: (username: string) => api.post(`/accounts/profile/${username}/follow/`),
  updateProfile: (data: FormData | Record<string, unknown>) =>
    api.patch('/accounts/profile/me/', data, {
      headers:
        data instanceof FormData
          ? { 'Content-Type': 'multipart/form-data' }
          : undefined,
    }),
  getFollowers: (username: string, page = 1, q?: string) =>
    api.get(`/api/accounts/profile/${username}/followers/`, {
      params: { page, ...(q ? { q } : {}) },
    }),
  getFollowing: (username: string, page = 1, q?: string) =>
    api.get(`/api/accounts/profile/${username}/following/`, {
      params: { page, ...(q ? { q } : {}) },
    }),
  getSuggestions: () => api.get('/feed/suggested/'),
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
    api.post('/media/upload/', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
};

export default api;

