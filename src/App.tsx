import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useCallback } from 'react';
import type { AuthMode } from './types/diary';
import { LandingPage } from './pages/Landing/LandingPage';
import { BookshelfPage } from './pages/Bookshelf/BookshelfPage';
import { ProtectedRoute } from './routes/ProtectedRoute';
import { UnlockedVaultRoute } from './routes/UnlockedVaultRoute';
import { VaultPageBoundary } from './routes/VaultPageBoundary';
import { VaultSetupPage } from './pages/VaultSetup/VaultSetupPage';
import { VaultUnlockPage } from './pages/VaultUnlock/VaultUnlockPage';
import { VaultRecoveryPage } from './pages/VaultRecovery/VaultRecoveryPage';
import { DiaryPage } from './pages/Diary/DiaryPage';
import { DiaryLibraryProvider } from './context/DiaryLibraryContext';
import { AccountPublic } from './account/AccountPublic';
import { AccountCentre } from './account/AccountCentre';
import { DeleteAccount, AccountDeleted } from './account/DeleteAccount';

function UnlockedLibrary() {
  return <ProtectedRoute><UnlockedVaultRoute><DiaryLibraryProvider><Outlet /></DiaryLibraryProvider></UnlockedVaultRoute></ProtectedRoute>;
}

function DiaryExperience() {
  const location = useLocation();
  const navigate = useNavigate();
  const isOpen = location.pathname === '/login' || location.pathname === '/register';
  const mode: AuthMode = location.pathname === '/register' ? 'register' : 'login';
  const debugSearch = new URLSearchParams(location.search).get('debug') === '1' ? '?debug=1' : '';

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
    <Routes>
      <Route path="/" element={<DiaryExperience />} />
      <Route path="/login" element={<DiaryExperience />} />
      <Route path="/register" element={<DiaryExperience />} />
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
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
