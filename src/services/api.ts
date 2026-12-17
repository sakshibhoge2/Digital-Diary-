import type { FieldErrors } from '../types/auth';

const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(public code: string, message: string, public fields?: FieldErrors) {
    super(message);
    this.name = 'ApiError';
  }
}

type ErrorResponse = { error?: { code?: string; message?: string; fields?: FieldErrors } };

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, { ...options, credentials: 'include' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError('SERVER_UNAVAILABLE', 'The server is unavailable. Please try again.');
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null) as (T & ErrorResponse) | null;
  if (!response.ok || !body) {
    const error = body?.error;
    if (response.status === 401 && error?.code === 'UNAUTHENTICATED') {
      window.dispatchEvent(new Event('dear-diary-session-expired'));
    }
    throw new ApiError(
      error?.code || 'SERVER_UNAVAILABLE',
      error?.message || 'The server is unavailable. Please try again.',
      error?.fields,
    );
  }
  return body;
}
