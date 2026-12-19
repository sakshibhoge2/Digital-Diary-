import { Canvas, useLoader, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { diaryAssets } from '../../assets/images/diaryAssets';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { DiaryCameraFrame } from '../diary/diaryLayout';
import { DiaryBook } from './diary/DiaryBook';
import { TurningPage, type PageTurnClips, type PageTurnRequest } from './diary/TurningPage';
import { DIARY } from './diary/dimensions';
import { CameraControls } from './environment/CameraControls';
import type { CoverId } from '../../bookshelf/covers';
import type { Personalisation } from '../../personalisation/settings';

function SceneReady({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady]);
  return null;
}

function RosePreload() {
  useLoader(THREE.TextureLoader, diaryAssets.rose);
  return null;
}

function SceneContextMonitor({ onUnavailable }: { onUnavailable?: () => void }) {
  const { gl } = useThree();
  useEffect(() => {
    const canvas = gl.domElement;
    const lost = (event: Event) => { event.preventDefault(); onUnavailable?.(); };
    canvas.addEventListener('webglcontextlost', lost);
    return () => canvas.removeEventListener('webglcontextlost', lost);
  }, [gl, onUnavailable]);
  return null;
}

export function DiaryScene({
  isOpen,
  pageTurn,
  onOpen,
  onCoverTransitionComplete,
  onPageTurnComplete,
  onPageTurnClipsChange,
  onCameraFrame,
  onReady,
  selectedCover,
  selectedTitle,
  personalisation,
  onUnavailable,
  instantResize = false,
}: {
  isOpen: boolean;
  pageTurn: PageTurnRequest | null;
  onOpen: () => void;
  onCoverTransitionComplete: (opened: boolean) => void;
  onPageTurnComplete: () => void;
  onPageTurnClipsChange: (clips: PageTurnClips) => void;
  onCameraFrame: (frame: DiaryCameraFrame) => void;
  onReady: () => void;
  selectedCover?: CoverId;
  selectedTitle?: string;
  personalisation?: Personalisation;
  onUnavailable?: () => void;
  instantResize?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const coverRef = useRef<THREE.Group>(null);
  const [isSmall, setIsSmall] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 740px)').matches);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 740px)');
    const update = () => setIsSmall(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  return (
    <Canvas
      orthographic
      frameloop="demand"
      shadows={!reducedMotion && !isSmall ? 'percentage' : false}
      dpr={[1, isSmall ? 1.2 : 1.6]}
      camera={{ position: [0, 10, 0], up: [0, 0, -1], zoom: 1, near: 0.1, far: 40 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      onCreated={({ gl, scene }) => {
        gl.setClearColor(0x000000, 0);
        gl.setClearAlpha(0);
        scene.background = null;
      }}
      fallback={<div className="webgl-fallback" role="status"><h2>Your diary is still here.</h2><p>This browser does not support the 3D scene. Try a browser with WebGL enabled.</p></div>}
      performance={{ min: 0.65 }}
    >
      <Suspense fallback={null}>
        <SceneContextMonitor onUnavailable={onUnavailable} />
        <CameraControls
          reducedMotion={reducedMotion}
          instantResize={instantResize}
          isSmall={isSmall}
          isOpen={isOpen}
          coverRef={coverRef}
          onTransitionComplete={onCoverTransitionComplete}
          onCameraFrame={onCameraFrame}
        />
        <ambientLight intensity={0.9} color="#fff3df" />
        <directionalLight
          castShadow={!reducedMotion && !isSmall}
          position={[-3.8, 7.5, -3.2]}
          intensity={1.8}
          color="#ffe1b2"
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-left={-4}
          shadow-camera-right={4}
          shadow-camera-top={4}
          shadow-camera-bottom={-4}
          shadow-bias={-0.00025}
          shadow-radius={4}
        />
        <mesh position={[isOpen ? DIARY.spreadCenterX : DIARY.stackCenterX, -0.118, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[isOpen ? DIARY.spreadWidth + 0.35 : DIARY.width + 0.35, DIARY.height + 0.35]} />
          <shadowMaterial transparent opacity={0.2} />
        </mesh>
        <DiaryBook isOpen={isOpen} onOpen={onOpen} coverRef={coverRef} selectedCover={selectedCover} selectedTitle={selectedTitle} personalisation={personalisation} />
        {!selectedCover && <RosePreload />}
        <SceneReady onReady={onReady} />
        {isOpen && pageTurn && (
          <TurningPage
            fromMode={pageTurn.fromMode}
            toMode={pageTurn.toMode}
            direction={pageTurn.direction}
            artwork={pageTurn.artwork}
            onComplete={onPageTurnComplete}
            onClipsChange={onPageTurnClipsChange}
          />
        )}
      </Suspense>
    </Canvas>
  );
}
