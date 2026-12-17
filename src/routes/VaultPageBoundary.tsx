import { Fragment, type ReactNode } from 'react';
import { useVault } from '../hooks/useVault';

// Discard passphrase and recovery UI state whenever any tab locks the vault.
export function VaultPageBoundary({ children }: { children: ReactNode }) {
  const { lockEpoch } = useVault();
  return <Fragment key={lockEpoch}>{children}</Fragment>;
}
