import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { DiaryPresentation } from './DiaryPresentation';
import type { DiaryMetadata } from './covers';

type Presentation = { id: string; metadata: DiaryMetadata; active: boolean; holding: boolean; onComplete: () => void };
type Controls = {
  prepare: (id: string, metadata: DiaryMetadata, onComplete: () => void) => void;
  activate: (id: string) => void;
  clear: (id: string) => void;
};
const Context = createContext<Controls | null>(null);

// Keep the open book on screen across navigation until the writing scene has painted.
export function PresentationProvider({ children }: { children: ReactNode }) {
  const [presentation, setPresentation] = useState<Presentation | null>(null);
  const { pathname } = useLocation();
  const arrived = useRef(false);
  const prepare = useCallback((id: string, metadata: DiaryMetadata, onComplete: () => void) => {
    arrived.current = false;
    setPresentation({ id, metadata, active: false, holding: false, onComplete });
  }, []);
  const activate = useCallback((id: string) => {
    setPresentation((current) => current?.id === id ? { ...current, active: true } : current);
  }, []);
  const clear = useCallback((id: string) => {
    setPresentation((current) => current?.id === id ? null : current);
  }, []);
  useEffect(() => {
    if (!presentation?.holding) return;
    if (pathname === '/diary/' + presentation.id) arrived.current = true;
    else if (arrived.current || pathname !== '/bookshelf') clear(presentation.id);
  }, [pathname, presentation, clear]);
  return <Context.Provider value={{ prepare, activate, clear }}>
    {children}
    {presentation && <DiaryPresentation metadata={presentation.metadata} direction="open"
      active={presentation.active} onComplete={() => {
        setPresentation((current) => current ? { ...current, holding: true } : current);
        presentation.onComplete();
      }} />}
    {presentation?.holding && <span className="sr-only" role="status">Opening your writing pages…</span>}
  </Context.Provider>;
}

export function usePresentation() {
  const context = useContext(Context);
  if (!context) throw new Error('PresentationProvider is required.');
  return context;
}
