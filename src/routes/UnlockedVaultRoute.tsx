import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useVault } from '../hooks/useVault';

export function UnlockedVaultRoute({ children }: { children: ReactNode }) {
  const { isUnlocked } = useVault();
  const location = useLocation();
  return isUnlocked ? children : <Navigate to="/vault/unlock" replace
    state={{ returnTo: location.pathname + location.search }} />;
}
