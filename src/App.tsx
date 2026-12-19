import { Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { lazy, Suspense, useCallback, useEffect } from 'react';
import type { AuthMode } from './types/diary';
import { LandingPage } from './pages/Landing/LandingPage';
import { DiaryPage } from './pages/Diary/DiaryPage';
import { PresentationProvider } from './bookshelf/PresentationProvider';
import { ProtectedRoute } from './routes/ProtectedRoute';
import { UnlockedVaultRoute } from './routes/UnlockedVaultRoute';
import { VaultPageBoundary } from './routes/VaultPageBoundary';
import { informationLinks } from './information/links';

const BookshelfPage = lazy(() => import('./pages/Bookshelf/BookshelfPage').then((m) => ({ default: m.BookshelfPage })));
const VaultSetupPage = lazy(() => import('./pages/VaultSetup/VaultSetupPage').then((m) => ({ default: m.VaultSetupPage })));
const VaultUnlockPage = lazy(() => import('./pages/VaultUnlock/VaultUnlockPage').then((m) => ({ default: m.VaultUnlockPage })));
const VaultRecoveryPage = lazy(() => import('./pages/VaultRecovery/VaultRecoveryPage').then((m) => ({ default: m.VaultRecoveryPage })));
const DiaryLibraryProvider = lazy(() => import('./context/DiaryLibraryContext').then((m) => ({ default: m.DiaryLibraryProvider })));
const AccountPublic = lazy(() => import('./account/AccountPublic').then((m) => ({ default: m.AccountPublic })));
const AccountCentre = lazy(() => import('./account/AccountCentre').then((m) => ({ default: m.AccountCentre })));
const DeleteAccount = lazy(() => import('./account/DeleteAccount').then((m) => ({ default: m.DeleteAccount })));
const AccountDeleted = lazy(() => import('./account/DeleteAccount').then((m) => ({ default: m.AccountDeleted })));
const InformationPage = lazy(() => import('./information/InformationPage').then((m) => ({ default: m.InformationPage })));
const NotFoundPage = lazy(() => import('./information/InformationPage').then((m) => ({ default: m.NotFoundPage })));

function RouteMetadata() {
  const { pathname } = useLocation();
  useEffect(() => {
    const publicPage = informationLinks.find((item) => item.path === pathname);
    const title = publicPage?.title ?? ({
      '/login': 'Sign in', '/register': 'Create a diary', '/bookshelf': 'Bookshelf',
      '/settings': 'Account and privacy', '/vault/setup': 'Set up vault', '/vault/unlock': 'Unlock vault',
      '/vault/recover': 'Vault recovery', '/account/forgot': 'Password recovery',
      '/account/action': 'Account action', '/account/delete': 'Delete account', '/account/deleted': 'Account deleted',
    } as Record<string, string>)[pathname] ?? (pathname.startsWith('/diary/') ? 'Writing desk' : '');
    document.title = title ? title + ' · Dear Diary' : 'Dear Diary — Your little world';
    const privatePage = /^\/(?:bookshelf|settings|vault(?:\/|$)|diary(?:\/|$)|account(?:\/|$))/.test(pathname);
    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (robots) robots.content = privatePage ? 'noindex, nofollow' : 'index, follow';
  }, [pathname]);
  return null;
}

function UnlockedLibrary() {
  return <ProtectedRoute><UnlockedVaultRoute><DiaryLibraryProvider><Outlet /></DiaryLibraryProvider></UnlockedVaultRoute></ProtectedRoute>;
}

function DiaryExperience() {
  const location = useLocation();
  const navigate = useNavigate();
  const isOpen = location.pathname === '/login' || location.pathname === '/register';
  const mode: AuthMode = location.pathname === '/register' ? 'register' : 'login';
  const debugSearch = import.meta.env.DEV && new URLSearchParams(location.search).get('debug') === '1' ? '?debug=1' : '';

  const openDiary = useCallback(() => {
    navigate(`/login${debugSearch}`);
  }, [navigate, debugSearch]);

  const closeDiary = useCallback(() => {
    navigate(`/${debugSearch}`);
  }, [navigate, debugSearch]);

  const changeMode = useCallback((nextMode: AuthMode) => {
    navigate(`${nextMode === 'register' ? '/register' : '/login'}${debugSearch}`);
  }, [navigate, debugSearch]);

  return (
    <LandingPage
      isOpen={isOpen}
      mode={mode}
      onOpen={openDiary}
      onClose={closeDiary}
      onModeChange={changeMode}
    />
  );
}

export default function App() {
  return (
    <PresentationProvider>
    <RouteMetadata />
    <Suspense fallback={<div className="auth-restoring" role="status">Opening Dear Diary…</div>}>
    <Routes>
      <Route path="/" element={<DiaryExperience />} />
      <Route path="/login" element={<DiaryExperience />} />
      <Route path="/register" element={<DiaryExperience />} />
      {informationLinks.map((item) => <Route key={item.path} path={item.path} element={<InformationPage path={item.path} />} />)}
      <Route path="/account/forgot" element={<AccountPublic mode="forgot" />} />
      <Route path="/account/action" element={<AccountPublic mode="action" />} />
      <Route path="/account/deleted" element={<AccountDeleted />} />
      <Route path="/account/delete" element={<ProtectedRoute><DeleteAccount /></ProtectedRoute>} />
      <Route element={<UnlockedLibrary />}>
        <Route path="/bookshelf" element={<BookshelfPage />} />
        <Route path="/settings" element={<AccountCentre />} />
        <Route path="/diary/:diaryId" element={<DiaryPage />} />
      </Route>
      <Route path="/vault/setup" element={<ProtectedRoute><VaultPageBoundary><VaultSetupPage /></VaultPageBoundary></ProtectedRoute>} />
      <Route path="/vault/unlock" element={<ProtectedRoute><VaultPageBoundary><VaultUnlockPage /></VaultPageBoundary></ProtectedRoute>} />
      <Route path="/vault/recover" element={<ProtectedRoute><VaultPageBoundary><VaultRecoveryPage /></VaultPageBoundary></ProtectedRoute>} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </Suspense>
    </PresentationProvider>
  );
}
