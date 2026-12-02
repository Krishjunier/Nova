/**
 * NEXUS — Auth API module
 *
 * All functions communicate with the Django backend via the shared Axios
 * instance (`api.ts`).  Session authentication is used (cookies).
 */

import { api } from '@/lib/api'
import type {
  User,
  RegisterData,
  ChangePasswordData,
  ResetPasswordData,
} from '@/types'

// ─── Response shapes ──────────────────────────────────────────────────────────

export interface LoginCredentials {
  username: string
  password: string
}

export interface LoginResponse {
  user: User
  detail: string
}

export interface SessionResponse {
  user: User
  isAuthenticated: boolean
}

export interface MessageResponse {
  detail: string
}

// ─── Auth API functions ───────────────────────────────────────────────────────

/**
 * Authenticate a user with username + password.
 * The backend sets a `sessionid` cookie on success.
 */
export async function login(credentials: any): Promise<any> {
  const { data } = await api.post('/api/auth/login/', credentials)
  return data.user || data
}

export async function logout(): Promise<void> {
  await api.post('/api/auth/logout/')
}

export async function register(registerData: any): Promise<any> {
  const { data } = await api.post('/api/auth/register/', registerData)
  return data.user || data
}

export const loginUser = login
export const registerUser = register
export { signInWithGoogle, logOutOfFirebase } from './firebase'

/**
 * Retrieve the current authenticated user from the session.
 * Returns `null` when no valid session exists (401 is caught internally).
 */
export async function getSession(): Promise<User | null> {
  try {
    const { data } = await api.get<any>('/api/auth/session/')
    return (data?.isAuthenticated || data?.authenticated) ? data.user : null
  } catch {
    // 401 is handled in the Axios interceptor; we just return null here
    return null
  }
}

/**
 * Change the password of the currently authenticated user.
 */
export async function changePassword(passwordData: ChangePasswordData): Promise<MessageResponse> {
  const { data } = await api.post<MessageResponse>(
    '/api/auth/password/change/',
    passwordData,
  )
  return data
}

/**
 * Send a password-reset email.
 */
export async function forgotPassword(email: string): Promise<MessageResponse> {
  const { data } = await api.post<MessageResponse>('/api/auth/password/reset/', { email })
  return data
}

/**
 * Confirm the password reset using the UID + token from the email link.
 */
export async function resetPassword(resetData: ResetPasswordData): Promise<MessageResponse> {
  const { data } = await api.post<MessageResponse>(
    '/api/auth/password/reset/confirm/',
    resetData,
  )
  return data
}

/**
 * Refresh the CSRF token by making a lightweight GET request.
 * Useful before initiating a sequence of mutating requests.
 */
export async function refreshCsrf(): Promise<void> {
  await api.get('/api/auth/csrf/')
}

/**
 * Verify a user's email address using the token from the confirmation email.
 */
export async function verifyEmail(token: string): Promise<MessageResponse> {
  const { data } = await api.post<MessageResponse>('/api/auth/email/verify/', { token })
  return data
}

/**
 * Resend the email-verification message to the currently authenticated user.
 */
export async function resendVerificationEmail(): Promise<MessageResponse> {
  const { data } = await api.post<MessageResponse>('/api/auth/email/resend/')
  return data
}
