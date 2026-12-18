// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { apiRequest } from '../src/services/api';
import { diaryService } from '../src/services/diaryService';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
});
const signal = () => new AbortController().signal;

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('retries safe requests with bounded exponential backoff and accepts an empty shelf', async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn().mockResolvedValueOnce(json({}, 503)).mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(json({ diaries: [], nextCursor: null }));
  vi.stubGlobal('fetch', fetchMock);
  const result = diaryService.list(null, signal());
  await vi.advanceTimersByTimeAsync(249);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(500);
  await expect(result).resolves.toEqual({ diaries: [], nextCursor: null });
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it('does not retry writes or turn failures and invalid responses into empty shelves', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(json({ error: { code: 'DATABASE_UNAVAILABLE' } }, 503))
    .mockResolvedValueOnce(json({ diaries: null, nextCursor: null }))
    .mockResolvedValueOnce(json({ error: { code: 'UNAUTHENTICATED' } }, 401));
  vi.stubGlobal('fetch', fetchMock);
  await expect(apiRequest('/diaries', { method: 'POST' })).rejects.toMatchObject({ code: 'DATABASE_UNAVAILABLE' });
  await expect(diaryService.list(null, signal())).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  const events = new EventTarget();
  const expired = vi.fn();
  events.addEventListener('dear-diary-session-expired', expired);
  vi.stubGlobal('window', events);
  await expect(diaryService.list(null, signal())).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  expect(expired).toHaveBeenCalledOnce();
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it('cancels backoff when a request is aborted', async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn().mockRejectedValue(new TypeError('offline'));
  vi.stubGlobal('fetch', fetchMock);
  const controller = new AbortController();
  const result = apiRequest('/diaries', { signal: controller.signal });
  const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
  await vi.advanceTimersByTimeAsync(1);
  controller.abort();
  await rejected;
  await vi.advanceTimersByTimeAsync(1000);
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('reports network exhaustion separately from database unavailability', async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn().mockRejectedValue(new TypeError('offline'));
  vi.stubGlobal('fetch', fetchMock);
  const result = expect(diaryService.list(null, signal())).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  await vi.advanceTimersByTimeAsync(750);
  await result;
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
