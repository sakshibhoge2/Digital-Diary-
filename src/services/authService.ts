import { apiRequest } from './api';
import type { AuthUser, LoginData, RegisterData } from '../types/auth';

type UserResponse = { user: AuthUser };
type SessionResponse = UserResponse & { sessionExpiresAt: number };

async function mutation<T>(path: string, data?: LoginData | RegisterData): Promise<T> {
  const { csrfToken } = await apiRequest<{ csrfToken: string }>('/auth/csrf');
  return apiRequest<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
}

export const authService = {
  me: (signal?: AbortSignal) => apiRequest<SessionResponse>('/auth/me', { signal }),
  login: (data: LoginData) => mutation<UserResponse>('/auth/login', data),
  register: (data: RegisterData) => mutation<UserResponse>('/auth/register', data),
  logout: () => mutation<void>('/auth/logout'),
};
