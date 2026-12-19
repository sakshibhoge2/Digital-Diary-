import { AnimatePresence, motion } from 'framer-motion';
import { Feather, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AuthSpread } from '../../components/diary/AuthSpread';
import { getAuthOverlayBounds, getProjectedAuthBounds, type DiaryCameraFrame } from '../../components/diary/diaryLayout';
import { measureTurnArtwork } from '../../components/diary/pageArtwork';
import { DIARY } from '../../components/three/diary/dimensions';
import type { PageTurnClips, PageTurnDirection, PageTurnRequest } from '../../components/three/diary/TurningPage';
import { WebGLErrorBoundary } from '../../components/common/WebGLErrorBoundary';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { AuthMode } from '../../types/diary';
import { diaryAssets } from '../../assets/images/diaryAssets';
import { Link } from 'react-router-dom';
import { informationLinks } from '../../information/links';
import '../../information/information.css';

const DiaryScene = lazy(() => import('../../components/three/DiaryScene').then((module) => ({ default: module.DiaryScene })));

type Props = {
  isOpen: boolean;
  mode: AuthMode;
  onOpen: () => void;
  onClose: () => void;
  onModeChange: (mode: AuthMode) => void;
};

type ScenePhase = 'closed' | 'opening' | 'open' | 'turning' | 'closing';
type ViewportSize = { width: number; height: number };
type DebugMetrics = {
  mounted: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: string;
  visibility: string;
  zIndex: string;
};

const EMPTY_DEBUG: DebugMetrics = {
  mounted: false,
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  opacity: 'n/a',
  visibility: 'n/a',
  zIndex: 'n/a',
};

export function LandingPage({ isOpen, mode, onOpen, onClose, onModeChange }: Props) {
  const containerRef = useRef<HTMLElement>(null);
  const authRef = useRef<HTMLElement>(null);
  const previousOpen = useRef(isOpen);
  const previousMode = useRef(mode);
  const pageTurnRef = useRef<PageTurnRequest | null>(null);
  const turnLocked = useRef(false);
  const reducedMotion = useReducedMotion();
  const [phase, setPhase] = useState<ScenePhase>(() => isOpen ? 'open' : 'closed');
  const [pageTurn, setPageTurn] = useState<PageTurnRequest | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [viewport, setViewport] = useState<ViewportSize>(() => ({
    width: typeof window === 'undefined' ? 1280 : window.innerWidth,
    height: typeof window === 'undefined' ? 800 : window.innerHeight,
  }));
  const [debugMetrics, setDebugMetrics] = useState(EMPTY_DEBUG);
  const isSmall = viewport.width <= 740;
  // Route/open state owns DOM visibility. The camera callback only updates the
  // diagnostic animation phase; it cannot prevent the authentication DOM from mounting.
  const authVisible = isOpen;
  const debugEnabled = import.meta.env.DEV
    && typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('debug') === '1';

  const overlayBounds = useMemo(
    () => getAuthOverlayBounds(viewport.width, viewport.height, isSmall),
    [viewport.width, viewport.height, isSmall],
  );
  const authPageStyle = useMemo<CSSProperties>(() => ({
    position: 'absolute',
    left: overlayBounds.left,
    top: overlayBounds.top,
    width: overlayBounds.width,
    height: overlayBounds.height,
  }), [overlayBounds]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => {
      const rect = element.getBoundingClientRect();
      const next = { width: rect.width, height: rect.height };
      setViewport((current) => current.width === next.width && current.height === next.height ? current : next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  useEffect(() => {
    if (previousOpen.current === isOpen) return;
    previousOpen.current = isOpen;
    setPhase(isOpen ? 'opening' : 'closing');
  }, [isOpen]);

  useEffect(() => {
    const modeChanged = previousMode.current !== mode;
    previousMode.current = mode;
    const activeTurn = pageTurnRef.current;
    if (!activeTurn || (isOpen && !modeChanged)) return;
    pageTurnRef.current = null;
    turnLocked.current = false;
    setPageTurn(null);
    setPhase(isOpen ? 'open' : 'closing');
  }, [isOpen, mode]);

  const onCoverTransitionComplete = useCallback((opened: boolean) => {
    setPhase((current) => current === 'turning' && opened ? current : opened ? 'open' : 'closed');
  }, []);

  const updateTurnClips = useCallback(({ left, right }: PageTurnClips) => {
    const overlay = authRef.current;
    if (!overlay || !pageTurnRef.current) return;
    overlay.style.setProperty('--turn-left-clip', left);
    overlay.style.setProperty('--turn-right-clip', right);
  }, []);

  const updateCameraFrame = useCallback(({ width, height, zoom, targetX, targetZ, coverAngle, isOpen }: DiaryCameraFrame) => {
    const overlay = authRef.current;
    if (!overlay || !isOpen) return;
    const bounds = getProjectedAuthBounds(width, height, width <= 740, zoom, targetX, targetZ);
    overlay.style.left = `${bounds.left}px`;
    overlay.style.top = `${bounds.top}px`;
    overlay.style.width = `${bounds.width}px`;
    overlay.style.height = `${bounds.height}px`;
    const coveredRight = Math.min(1, Math.max(0, Math.cos(coverAngle) * DIARY.width / DIARY.paperPageWidth));
    const leftReveal = Math.min(1, Math.max(0, (coverAngle / Math.PI - 0.7) / 0.3));
    const easedLeftReveal = leftReveal * leftReveal * (3 - 2 * leftReveal);
    overlay.style.setProperty('--cover-right-clip', `inset(0 0 0 ${coveredRight * 100}%)`);
    overlay.style.setProperty('--cover-left-clip', `inset(0 ${(1 - easedLeftReveal) * 100}% 0 0)`);
  }, []);

  const handleOpen = useCallback(() => {
    setPhase('opening');
    onOpen();
  }, [onOpen]);

  const handleClose = useCallback(() => {
    pageTurnRef.current = null;
    turnLocked.current = false;
    setPageTurn(null);
    setPhase('closing');
    onClose();
  }, [onClose]);

  const requestModeChange = useCallback((nextMode: AuthMode) => {
    if (turnLocked.current || nextMode === mode || !isOpen) return;
    if (reducedMotion || !sceneReady || phase !== 'open') {
      onModeChange(nextMode);
      return;
    }
    const direction: PageTurnDirection = mode === 'login' && nextMode === 'register'
      ? 'right-to-left'
      : 'left-to-right';
    const artwork = authRef.current ? measureTurnArtwork(authRef.current) : null;
    const request = { fromMode: mode, toMode: nextMode, direction, artwork };
    turnLocked.current = true;
    pageTurnRef.current = request;
    authRef.current?.style.removeProperty('--turn-left-clip');
    authRef.current?.style.removeProperty('--turn-right-clip');
    setPageTurn(request);
    setPhase('turning');
    document.querySelector<HTMLButtonElement>('#scene-close-button')?.focus({ preventScroll: true });
  }, [isOpen, mode, onModeChange, phase, reducedMotion, sceneReady]);

  const completePageTurn = useCallback(() => {
    const finishedTurn = pageTurnRef.current;
    if (!finishedTurn) return;
    // Keep the final sheet in place until the router commits the new mode.
    onModeChange(finishedTurn.toMode);
  }, [onModeChange]);

  const handleSceneReady = useCallback(() => {
    setSceneReady(true);
    setPhase((current) => current === 'opening' ? 'open' : current === 'closing' ? 'closed' : current);
  }, []);

  const handleSceneError = useCallback(() => {
    setSceneReady(false);
    if (pageTurnRef.current) completePageTurn();
    else setPhase(isOpen ? 'open' : 'closed');
  }, [completePageTurn, isOpen]);

  useEffect(() => {
    if (!debugEnabled) return;
    let frame = 0;
    const update = () => {
      const element = authRef.current;
      if (!element) {
        setDebugMetrics(EMPTY_DEBUG);
        return;
      }
      const bounds = element.getBoundingClientRect();
      const computed = window.getComputedStyle(element);
      setDebugMetrics({
        mounted: true,
        left: bounds.left,
        top: bounds.top,
        width: bounds.width,
        height: bounds.height,
        opacity: computed.opacity,
        visibility: computed.visibility,
        zIndex: computed.zIndex,
      });
    };
    update();
    frame = window.requestAnimationFrame(update);
    const observer = new ResizeObserver(update);
    if (authRef.current) observer.observe(authRef.current);
    window.addEventListener('resize', update);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [authVisible, debugEnabled, mode, pageTurn, phase, viewport.height, viewport.width]);

  return (
    <main
      ref={containerRef}
      className={`experience${isOpen ? ' experience--open' : ''}`}
      data-scene-ready={sceneReady ? 'true' : 'false'}
      style={{ backgroundImage: `url("${diaryAssets.background}")` }}
    >
      <div className="scene-canvas" aria-label="An interactive leather diary on a writing desk">
        <WebGLErrorBoundary onError={handleSceneError}>
          <Suspense fallback={<div className="scene-loader" role="status"><span className="loader-spark">✦</span><span>Setting the scene…</span></div>}>
            <DiaryScene
              isOpen={isOpen}
              pageTurn={pageTurn}
              onOpen={handleOpen}
              onCoverTransitionComplete={onCoverTransitionComplete}
              onPageTurnComplete={completePageTurn}
              onPageTurnClipsChange={updateTurnClips}
              onReady={handleSceneReady}
              onCameraFrame={updateCameraFrame}
            />
          </Suspense>
        </WebGLErrorBoundary>
      </div>

      {authVisible && (
        <div className="auth-overlay" aria-label="Dear Diary account access">
          <AuthSpread
            authRef={authRef}
            pageStyle={authPageStyle}
            mode={pageTurn?.direction === 'right-to-left' ? pageTurn.toMode : mode}
            isTurning={Boolean(pageTurn)}
            isOpening={phase !== 'open' && phase !== 'turning' && sceneReady}
            turnDirection={pageTurn?.direction}
            isSmall={isSmall}
            onClose={handleClose}
            onModeRequest={requestModeChange}
          />
        </div>
      )}

      <header className="masthead">
        <a className="brand-lockup" href="/" onClick={(event) => { event.preventDefault(); if (isOpen) handleClose(); }} aria-label="Dear Diary home">
          <Feather className="brand-mark" size={20} strokeWidth={1.3} aria-hidden="true" />
          <span className="brand-name">Dear Diary</span>
        </a>
        {isOpen && (
          <button id="scene-close-button" className="scene-close-button" type="button" onClick={handleClose} aria-label="Close diary">
            <X size={20} strokeWidth={1.5} />
          </button>
        )}
      </header>

      <AnimatePresence>
        {!isOpen && (
          <motion.div
            className="invitation"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.55, delay: 0.25 }}
          >
            <button className="open-diary-button" type="button" onClick={handleOpen}>
              Open your diary <span className="button-arrow" aria-hidden="true">→</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {!isOpen && <nav className="public-information-links" aria-label="Information">
        {informationLinks.map((item) => <Link key={item.path} to={item.path}>{item.title}</Link>)}
      </nav>}

      {debugEnabled && (
        <aside className="render-diagnostics" aria-live="polite">
          <strong>Auth overlay diagnostic — outside Canvas</strong>
          <span>Route: {window.location.pathname}</span>
          <span>Animation state: {phase}</span>
          <span>AuthSpread mounted: {String(debugMetrics.mounted)}</span>
          <span>Overlay size: {debugMetrics.width.toFixed(0)} × {debugMetrics.height.toFixed(0)} px</span>
          <span>Bounds: x {debugMetrics.left.toFixed(0)}, y {debugMetrics.top.toFixed(0)}</span>
          <span>Opacity: {debugMetrics.opacity}; visibility: {debugMetrics.visibility}</span>
          <span>Stacking z-index: {debugMetrics.zIndex}; DOM z layer: 10</span>
        </aside>
      )}
    </main>
  );
}
