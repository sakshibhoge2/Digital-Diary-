import { randomBytes } from 'node:crypto';
import { useRef } from 'react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthSpread } from '../src/components/diary/AuthSpread';
import { AuthProvider } from '../src/context/AuthContext';
import { VaultProvider } from '../src/context/VaultContext';
import { useAuth } from '../src/hooks/useAuth';
import { ProtectedRoute } from '../src/routes/ProtectedRoute';
import { ApiError } from '../src/services/api';

const service = vi.hoisted(() => ({
  me: vi.fn(), login: vi.fn(), register: vi.fn(), logout: vi.fn(),
}));
vi.mock('../src/services/authService', () => ({ authService: service }));

const user = { id: '0123456789abcdef01234567', fullName: 'Avery Reader', email: 'reader@example.test', isEmailVerified: false };
const waitForInterface = (check: () => void) => waitFor(check, {
  onTimeout: () => new Error(`Timed out at route ${document.querySelector('[data-route]')?.getAttribute('data-route')}`),
});

function RouteProbe() {
  return <span data-route={useLocation().pathname} hidden />;
}

function DiaryForm() {
  const ref = useRef<HTMLElement>(null);
  const location = useLocation();
  const navigate = useNavigate();
  return <AuthSpread mode={location.pathname === '/register' ? 'register' : 'login'}
    isTurning={false} isOpening={false} isSmall={false} pageStyle={{}} authRef={ref}
    onClose={() => navigate('/')} onModeRequest={(mode) => navigate(`/${mode}`)} />;
}
function AuthenticatedLibraryProbe() {
  const { logout } = useAuth();
  return <section className="bookshelf-paper"><button onClick={() => { void logout(); }}>Log out</button></section>;
}

function TestApp({ initial = '/login' }: { initial?: string }) {
  return <MemoryRouter initialEntries={[initial]}><AuthProvider><VaultProvider><RouteProbe /><Routes>
    <Route path="/" element={<Link to="/bookshelf">Open library</Link>} />
    <Route path="/login" element={<DiaryForm />} />
    <Route path="/register" element={<DiaryForm />} />
    <Route path="/vault/setup" element={<div data-vault-route="setup" />} />
    <Route path="/vault/unlock" element={<div data-vault-route="unlock" />} />
    <Route path="/bookshelf" element={<ProtectedRoute><AuthenticatedLibraryProbe /></ProtectedRoute>} />
  </Routes></VaultProvider></AuthProvider></MemoryRouter>;
}

beforeEach(() => {
  vi.resetAllMocks();
  service.me.mockRejectedValue(new ApiError('UNAUTHENTICATED', 'Please sign in.'));
});
afterEach(cleanup);

describe('authentication interface', () => {
  it('validates registration fields and preserves a passphrase on submission', async () => {
    service.register.mockImplementation(async () => {
      service.me.mockResolvedValue({ user });
      return { user };
    });
    const { container } = render(<TestApp initial="/register" />);
    await waitForInterface(() => expect(Boolean(container.querySelector('button[type="submit"]:not(:disabled)'))).toBe(true));
    const form = container.querySelector('form')!;
    fireEvent.submit(form);
    expect(Boolean(container.querySelectorAll('[aria-invalid="true"]').length >= 3)).toBe(true);
    expect(service.register.mock.calls.length).toBe(0);
    const passphrase = `  雨 ${randomBytes(24).toString('base64url')}  `;
    const inputs = container.querySelectorAll('input');
    fireEvent.change(inputs[0], { target: { value: 'Avery Reader' } });
    fireEvent.change(inputs[1], { target: { value: user.email } });
    fireEvent.change(inputs[2], { target: { value: passphrase } });
    fireEvent.change(inputs[3], { target: { value: `${passphrase}x` } });
    fireEvent.submit(form);
    expect(Boolean(container.querySelector('[name="confirmPassword"][aria-invalid="true"]'))).toBe(true);
    fireEvent.change(inputs[3], { target: { value: passphrase } });
    fireEvent.submit(form);
    await waitForInterface(() => expect(Boolean(container.querySelector('[data-vault-route="setup"]'))).toBe(true));
    expect(Boolean(service.register.mock.calls[0]?.[0].password === passphrase)).toBe(true);
  });

  it('restores a session before deciding protected access and logs out', async () => {
    let restore!: (value: { user: typeof user }) => void;
    service.me.mockReturnValue(new Promise((resolve) => { restore = resolve; }));
    service.logout.mockResolvedValue(undefined);
    const { container } = render(<TestApp initial="/bookshelf" />);
    expect(Boolean(container.querySelector('.auth-restoring'))).toBe(true);
    restore({ user });
    await waitForInterface(() => expect(Boolean(container.querySelector('.bookshelf-paper'))).toBe(true));
    fireEvent.click(Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Log out')!);
    expect(service.logout.mock.calls.length).toBe(1);
    await waitForInterface(() => expect(Boolean(container.querySelector('a'))).toBe(true));
    fireEvent.click(container.querySelector('a')!);
    await waitForInterface(() => expect(Boolean(container.querySelector('.auth-form'))).toBe(true));
  });

  it('redirects unauthenticated visitors to login and accepts valid login', async () => {
    service.login.mockImplementation(async () => {
      service.me.mockResolvedValue({ user });
      return { user };
    });
    const { container } = render(<TestApp initial="/bookshelf" />);
    await waitForInterface(() => expect(Boolean(container.querySelector('.auth-form'))).toBe(true));
    const inputs = container.querySelectorAll('input');
    const passphrase = randomBytes(24).toString('base64url');
    fireEvent.change(inputs[0], { target: { value: user.email } });
    fireEvent.change(inputs[1], { target: { value: passphrase } });
    fireEvent.submit(container.querySelector('form')!);
    await waitForInterface(() => expect(Boolean(container.querySelector('[data-vault-route="unlock"]'))).toBe(true));
    expect(Boolean(service.login.mock.calls[0]?.[0].password === passphrase)).toBe(true);
  });

  it('prevents repeated submissions and shows rate-limit errors', async () => {
    let rejectLogin!: (error: Error) => void;
    service.login.mockReturnValue(new Promise((_resolve, reject) => { rejectLogin = reject; }));
    const { container } = render(<TestApp />);
    await waitForInterface(() => expect(Boolean(container.querySelector('button[type="submit"]:not(:disabled)'))).toBe(true));
    const inputs = container.querySelectorAll('input');
    fireEvent.change(inputs[0], { target: { value: user.email } });
    fireEvent.change(inputs[1], { target: { value: randomBytes(24).toString('base64url') } });
    const form = container.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(service.login.mock.calls.length).toBe(1);
    expect(Boolean(container.querySelector('button[type="submit"]:disabled'))).toBe(true);
    rejectLogin(new ApiError('TOO_MANY_ATTEMPTS', 'Too many attempts.'));
    await waitForInterface(() => expect(Boolean(container.querySelector('[role="alert"]')?.textContent?.includes('Too many attempts'))).toBe(true));
    expect(Boolean(container.querySelector('button[type="submit"]:not(:disabled)'))).toBe(true);
  });

  it('rejects a stale session before showing the bookshelf', async () => {
    service.me.mockResolvedValueOnce({ user }).mockRejectedValueOnce(new ApiError('UNAUTHENTICATED', 'Expired'));
    const { container } = render(<TestApp initial="/bookshelf" />);
    await waitForInterface(() => expect(Boolean(container.querySelector('.auth-form'))).toBe(true));
    expect(Boolean(container.querySelector('.bookshelf-paper'))).toBe(false);
  });

  it('keeps protected content hidden until an unavailable session check can be retried', async () => {
    service.me.mockResolvedValueOnce({ user }).mockRejectedValueOnce(new ApiError('SERVER_UNAVAILABLE', 'Unavailable'))
      .mockResolvedValue({ user });
    const { container, getByText } = render(<TestApp initial="/bookshelf" />);
    await waitForInterface(() => expect(Boolean(container.querySelector('.auth-restoring button'))).toBe(true));
    expect(Boolean(container.querySelector('.bookshelf-paper'))).toBe(false);
    fireEvent.click(getByText('Retry'));
    await waitForInterface(() => expect(Boolean(container.querySelector('.bookshelf-paper'))).toBe(true));
  });

  it('allows retrying a failed initial session restoration without redirecting to login', async () => {
    service.me.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Offline')).mockResolvedValue({ user });
    const { container, getByText } = render(<TestApp initial="/bookshelf" />);
    await waitForInterface(() => expect(Boolean(container.querySelector('.auth-restoring button'))).toBe(true));
    expect(Boolean(container.querySelector('.auth-form'))).toBe(false);
    fireEvent.click(getByText('Retry'));
    await waitForInterface(() => expect(Boolean(container.querySelector('.bookshelf-paper'))).toBe(true));
  });
});
