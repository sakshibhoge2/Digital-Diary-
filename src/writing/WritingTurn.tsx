import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import { gsap } from 'gsap';
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { diaryAssets } from '../assets/images/diaryAssets';
import { WebGLErrorBoundary } from '../components/common/WebGLErrorBoundary';
import { createPageGeometry, deformPage, type PageTurnDirection } from '../components/three/diary/TurningPage';
import { DIARY } from '../components/three/diary/dimensions';

export type WritingTurnData = { id: number; direction: PageTurnDirection; front: HTMLCanvasElement; back: HTMLCanvasElement;
  stationary?: { snapshot: HTMLCanvasElement; slot: number } };
export function StationaryPage({ turn, visible }: { turn: WritingTurnData | null; visible: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const target = canvas.current, source = turn?.stationary?.snapshot;
    if (target && source) target.getContext('2d')?.drawImage(source, 0, 0);
  }, [turn]);
  if (!turn?.stationary || visible !== 2) return null;
  return <canvas ref={canvas} className="writing-stationary" width={750} height={1000} aria-hidden="true"
    style={{ left: (turn.stationary.slot * 100 / visible) + '%', width: (100 / visible) + '%' }} />;
}
function Sheet({ turn, mobile, height, done }: { turn: WritingTurnData; mobile: boolean; height: number; done: () => void }) {
  const paper = useLoader(THREE.TextureLoader, diaryAssets.paper);
  const { camera, size, invalidate } = useThree();
  const geometry = useMemo(() => createPageGeometry(turn.direction), [turn.direction]);
  const textures = useMemo(() => [turn.front, turn.back].map((snapshot, side) => {
    const canvas = document.createElement('canvas'); canvas.width = 750; canvas.height = 1000;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(paper.image as CanvasImageSource, 0, 0, 750, 1000);
    // The opposite side of a turning sheet has reversed UV orientation.
    const flipped = turn.direction === 'right-to-left' ? side === 1 : side === 0;
    ctx.save();
    if (flipped) { ctx.translate(750, 0); ctx.scale(-1, 1); }
    ctx.drawImage(snapshot, 0, 0, 750, 1000);
    ctx.restore();
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }), [paper, turn]);
  const progress = useRef({ value: 0 });
  const active = useRef(false);
  useEffect(() => {
    const ortho = camera as THREE.OrthographicCamera;
    const x = mobile ? (turn.direction === 'right-to-left' ? 1 : -1) * DIARY.paperPageWidth / 2 : 0;
    ortho.position.set(x, 10, 0); ortho.up.set(0, 0, -1); ortho.lookAt(x, 0, 0);
    ortho.zoom = height / DIARY.paperPageHeight; ortho.updateProjectionMatrix();
    invalidate();
  }, [camera, height, mobile, size.width, size.height, turn.direction, invalidate]);
  useEffect(() => {
    active.current = true; progress.current.value = 0;
    deformPage(geometry, 0, turn.direction);
    const tween = gsap.to(progress.current, { value: 1, duration: 1.05, ease: 'power2.inOut',
      onUpdate: invalidate, onComplete: () => { active.current = false; done(); } });
    return () => { tween.kill(); active.current = false; };
  }, [geometry, turn.direction, invalidate, done]);
  useFrame(() => { if (active.current) deformPage(geometry, progress.current.value, turn.direction); });
  useEffect(() => () => { geometry.dispose(); }, [geometry]);
  useEffect(() => () => { textures.forEach((t) => t.dispose()); }, [textures]);
  return <>
    <ambientLight intensity={1.3} color="#fff3df" />
    <directionalLight position={[-3, 8, -2]} intensity={1.5} color="#ffe1b2" castShadow
      shadow-mapSize-width={512} shadow-mapSize-height={512} shadow-bias={-0.0005}
      shadow-camera-left={-4} shadow-camera-right={4} shadow-camera-top={4} shadow-camera-bottom={-4} />
    <mesh position={[mobile ? (turn.direction === 'right-to-left' ? 1 : -1) * DIARY.paperPageWidth / 2 : 0, -0.008, 0]}
      rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[mobile ? DIARY.paperPageWidth : DIARY.paperPageWidth * 2, DIARY.paperPageHeight]} />
      <shadowMaterial transparent opacity={0.22} depthWrite={false} />
    </mesh>
    <mesh geometry={geometry} castShadow><meshStandardMaterial map={textures[0]} side={THREE.FrontSide}
      shadowSide={THREE.DoubleSide} roughness={1} /></mesh>
    <mesh geometry={geometry}><meshStandardMaterial map={textures[1]} side={THREE.BackSide} roughness={1} /></mesh>
  </>;
}
export function WritingTurn({ turn, mobile, height, done }: {
  turn: WritingTurnData | null; mobile: boolean; height: number; done: () => void;
}) {
  return <div className={'writing-turn' + (turn ? '' : ' writing-turn--idle')} aria-hidden="true">
    <WebGLErrorBoundary onError={done}><Suspense fallback={null}>
      <Canvas orthographic frameloop="demand" shadows="percentage" gl={{ alpha: true, antialias: true }}
        camera={{ position: [0, 10, 0], up: [0, 0, -1], near: .1, far: 40 }}>
        {turn && <Sheet key={turn.id} turn={turn} mobile={mobile} height={height} done={done} />}
      </Canvas>
    </Suspense></WebGLErrorBoundary>
  </div>;
}
