import type { FieldErrors } from '../types/auth';

const apiUrl = '/api';

export class ApiError extends Error {
  constructor(public code: string, message: string, public fields?: FieldErrors) {
    super(message);
    this.name = 'ApiError';
  }
}

type ErrorResponse = { error?: { code?: string; message?: string; fields?: FieldErrors } };

function waitForRetry(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
  });
}

export async function apiRequest<T>(path: string, options: RequestInit = {}, readResponse?: (response: Response) => Promise<T>): Promise<T> {
  const retryable = (options.method ?? 'GET').toUpperCase() === 'GET';
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(`${apiUrl}${path}`, { ...options, credentials: 'include' });
    } catch (error) {
      if (options.signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw error;
      if (retryable && attempt < 2) { await waitForRetry(250 * 2 ** attempt, options.signal); continue; }
      throw new ApiError('NETWORK_ERROR', 'Unable to reach the server. Check your connection and try again.');
    }
    if (retryable && attempt < 2 && [502, 503, 504].includes(response.status)) {
      await response.body?.cancel().catch(() => {});
      await waitForRetry(250 * 2 ** attempt, options.signal);
      continue;
    }
    if (response.status === 204) return undefined as T;
    if (response.ok && readResponse) return readResponse(response);
    let body: (T & ErrorResponse) | null;
    try { body = await response.json() as T & ErrorResponse; }
    catch (error) {
      if (options.signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw error;
      if (error instanceof TypeError) {
        if (retryable && attempt < 2) { await waitForRetry(250 * 2 ** attempt, options.signal); continue; }
        throw new ApiError('NETWORK_ERROR', 'Unable to reach the server. Check your connection and try again.');
      }
      body = null;
    }
    if (!response.ok || !body) {
      const error = body?.error;
      const code = error?.code || (response.status === 503 || response.status === 502 || response.status === 504
        ? 'SERVICE_UNAVAILABLE' : response.status === 401 ? 'UNAUTHENTICATED' : !body ? 'INVALID_RESPONSE' : 'REQUEST_FAILED');
      if (response.status === 401 && code === 'UNAUTHENTICATED') {
        window.dispatchEvent(new Event('dear-diary-session-expired'));
      }
      throw new ApiError(code, error?.message || 'The server is unavailable. Please try again.', error?.fields);
    }
    return body;
  }
}
