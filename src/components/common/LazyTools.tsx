import { lazy, Suspense, type ReactNode } from 'react';

export const PersonalisationStudio = lazy(() => import('../../personalisation/PersonalisationStudio')
  .then((module) => ({ default: module.PersonalisationStudio })));
export const ExportBackupDialog = lazy(() => import('../../export/ExportBackupDialog')
  .then((module) => ({ default: module.ExportBackupDialog })));

export function ToolSuspense({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="tool-loading" role="status">Opening tools…</div>}>{children}</Suspense>;
}
