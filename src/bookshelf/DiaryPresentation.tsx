import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { WebGLErrorBoundary } from '../components/common/WebGLErrorBoundary';
import { DeskBackdrop } from '../personalisation/DeskBackdrop';
import { deskCatalog } from '../personalisation/deskCatalog';
import type { DiaryMetadata } from './covers';

const DiaryScene = lazy(() => import('../components/three/DiaryScene').then((m) => ({ default: m.DiaryScene })));
const noop = () => {};

// The same hardcover scene is used by the writing desk. It covers the route while the lid moves.
export function DiaryPresentation({ metadata, direction, active = true, onComplete }: {
  metadata: DiaryMetadata; direction: 'open' | 'close'; active?: boolean; onComplete: () => void;
}) {
  const [open, setOpen] = useState(direction === 'close');
  const [sceneReady, setSceneReady] = useState(false);
  const unavailable = useRef(false);
  const started = useRef(false);
  const finished = useRef(false);
  const frame = useRef(0);
  const completeRef = useRef(onComplete); completeRef.current = onComplete;
  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true; completeRef.current();
  }, []);
  const ready = useCallback(() => {
    if (finished.current) return;
    cancelAnimationFrame(frame.current);
    // Let the demand-rendered canvas paint its closed or open starting pose first.
    frame.current = requestAnimationFrame(() => {
      frame.current = requestAnimationFrame(() => setSceneReady(true));
    });
  }, []);
  const sceneUnavailable = useCallback(() => {
    unavailable.current = true;
    setSceneReady(false);
    if (active) finish();
  }, [active, finish]);
  useEffect(() => {
    if (!active) return;
    if (unavailable.current) { finish(); return; }
    if (!sceneReady || started.current) return;
    frame.current = requestAnimationFrame(() => { started.current = true; setOpen(direction === 'open'); });
    return () => cancelAnimationFrame(frame.current);
  }, [active, sceneReady, direction, finish]);
  const transitionComplete = useCallback((opened: boolean) => {
    if (started.current && opened === (direction === 'open')) finish();
  }, [direction, finish]);
  useEffect(() => () => { cancelAnimationFrame(frame.current); }, []);
  return <div className="diary-presentation" aria-hidden="true" style={{ visibility: active && sceneReady ? 'visible' : 'hidden' }}>
    <DeskBackdrop environment={metadata.personalisation?.environment ?? deskCatalog[0].name} />
    <div className="diary-presentation__scene"><WebGLErrorBoundary onError={sceneUnavailable}><Suspense fallback={null}>
      <DiaryScene isOpen={open} pageTurn={null} onOpen={noop} onCoverTransitionComplete={transitionComplete}
        onPageTurnComplete={noop} onPageTurnClipsChange={noop} onCameraFrame={noop} onReady={ready}
        selectedCover={metadata.cover} selectedTitle={metadata.title} personalisation={metadata.personalisation} onUnavailable={sceneUnavailable} />
    </Suspense></WebGLErrorBoundary></div>
  </div>;
}
