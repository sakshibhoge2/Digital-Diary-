import { randomUUID } from 'node:crypto';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../src/context/AuthContext';
import { VaultProvider } from '../src/context/VaultContext';
import { useAuth } from '../src/hooks/useAuth';
import { useVault } from '../src/hooks/useVault';

const service = vi.hoisted(() => ({ me: vi.fn(), login: vi.fn(), register: vi.fn(), logout: vi.fn() }));
vi.mock('../src/services/authService', () => ({ authService: service }));
const user = { id: 'account-a', fullName: 'Synthetic Reader', email: 'reader@example.test', isEmailVerified: false };
const channels: TestChannel[] = [];
class TestChannel {
  onmessage?: (event: { data: string }) => void;
  constructor() { channels.push(this); }
  postMessage() {}
  close() {}
}
function Probe() {
  const vault = useVault();
  const auth = useAuth();
  return <>
    <button onClick={() => { void vault.unlock({} as CryptoKey, user.id, vault.beginUnlock()); }}>Unlock</button>
    <button onClick={vault.lock}>Lock</button>
    <button onClick={() => { void auth.logout(); }}>Logout</button>
    <button onClick={() => { void auth.login({ email: 'other@example.test', password: randomUUID() }); }}>Switch</button>
    {vault.isUnlocked && <div>synthetic private content</div>}
  </>;
}
function App() {
  return <MemoryRouter><AuthProvider><VaultProvider><Probe /></VaultProvider></AuthProvider></MemoryRouter>;
}
async function mountUnlocked() {
  const view = render(<App />);
  await act(async () => {});
  await act(async () => { fireEvent.click(view.getByText('Unlock')); });
  expect(view.queryByText('synthetic private content')).not.toBeNull();
  return view;
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('BroadcastChannel', TestChannel);
  channels.length = 0;
  service.me.mockReset().mockImplementation(async () => ({ user, sessionExpiresAt: Date.now() + 30 * 60_000 }));
  service.logout.mockReset().mockResolvedValue(undefined);
  service.login.mockReset().mockResolvedValue({ user: { ...user, id: 'account-b' } });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('vault lifecycle', () => {
  it('locks manually, across tabs, and on a fresh mount', async () => {
    const view = await mountUnlocked();
    act(() => channels.at(-1)?.onmessage?.({ data: 'lock' }));
    expect(view.queryByText('synthetic private content')).toBeNull();
    await act(async () => { fireEvent.click(view.getByText('Unlock')); });
    act(() => { fireEvent.click(view.getByText('Lock')); });
    expect(view.queryByText('synthetic private content')).toBeNull();
    view.unmount();
    const refreshed = render(<App />);
    await act(async () => {});
    expect(refreshed.queryByText('synthetic private content')).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
  it('locks after ten minutes even when session checks succeed', async () => {
    const view = await mountUnlocked();
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000 + 1); });
    expect(view.queryByText('synthetic private content')).toBeNull();
  });
  it('clears private content on session expiration, logout and account switching', async () => {
    const view = await mountUnlocked();
    act(() => window.dispatchEvent(new Event('dear-diary-session-expired')));
    expect(view.queryByText('synthetic private content')).toBeNull();
    view.unmount();
    const loggedOut = await mountUnlocked();
    await act(async () => { fireEvent.click(loggedOut.getByText('Logout')); });
    expect(loggedOut.queryByText('synthetic private content')).toBeNull();
    loggedOut.unmount();
    const switched = await mountUnlocked();
    await act(async () => { fireEvent.click(switched.getByText('Switch')); });
    expect(switched.queryByText('synthetic private content')).toBeNull();
  });
  it('locks when the known session expiry is reached', async () => {
    service.me.mockImplementation(async () => ({ user, sessionExpiresAt: Date.now() + 5000 }));
    const view = await mountUnlocked();
    await act(async () => { await vi.advanceTimersByTimeAsync(5001); });
    expect(view.queryByText('synthetic private content')).toBeNull();
  });
});
