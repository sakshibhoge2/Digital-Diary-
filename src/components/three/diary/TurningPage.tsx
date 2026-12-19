import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { gsap } from 'gsap';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { diaryAssets } from '../../../assets/images/diaryAssets';
import { paintPageArtwork, type PageArtwork, type TurnArtwork } from '../../diary/pageArtwork';
import type { AuthMode } from '../../../types/diary';
import { DIARY } from './dimensions';

export type PageTurnDirection = 'right-to-left' | 'left-to-right';
export type PageTurnRequest = {
  fromMode: AuthMode;
  toMode: AuthMode;
  direction: PageTurnDirection;
  artwork: TurnArtwork | null;
};
export type PageTurnClips = { left: string; right: string };

type Props = {
  fromMode: AuthMode;
  toMode: AuthMode;
  direction: PageTurnDirection;
  artwork: TurnArtwork | null;
  onComplete: () => void;
  onClipsChange: (clips: PageTurnClips) => void;
};

const SEGMENTS_X = 64;
const SEGMENTS_Z = 20;

export function createAuthPageTexture(mode: AuthMode, paperImage: CanvasImageSource, rose: CanvasImageSource, artwork?: PageArtwork) {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1200;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the diary page texture.');

  context.drawImage(paperImage, 0, 0, canvas.width, canvas.height);
  if (artwork?.width && artwork.height) {
    paintPageArtwork(context, artwork, rose);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }
  context.textAlign = 'center';
  context.fillStyle = '#3a2116';
  context.font = '500 62px "Cormorant Garamond", Georgia, serif';
  context.fillText(mode === 'login' ? 'Welcome back' : 'Create your diary', 450, 246);

  const fields = mode === 'login'
    ? ['Email address', 'Password']
    : ['Name', 'Email address', 'Password', 'Confirm password'];
  const lineLeft = 118;
  const lineRight = 782;
  const fieldGap = mode === 'login' ? 128 : 108;
  const firstFieldY = mode === 'login' ? 430 : 372;
  context.textAlign = 'left';
  context.fillStyle = '#492b1c';
  context.font = '400 34px "Cormorant Garamond", Georgia, serif';
  fields.forEach((label, index) => {
    const y = firstFieldY + index * fieldGap;
    context.fillText(label, lineLeft, y);
    context.beginPath();
    context.moveTo(lineLeft, y + 34);
    context.lineTo(lineRight, y + 34);
    context.lineWidth = 2;
    context.strokeStyle = 'rgba(78, 48, 29, .7)';
    context.stroke();
  });

  const buttonY = mode === 'login' ? 770 : 850;
  context.beginPath();
  context.roundRect(118, buttonY, 664, 72, 8);
  context.fillStyle = '#4a240f';
  context.fill();
  context.fillStyle = '#fff4e2';
  context.textAlign = 'center';
  context.font = '500 34px "Cormorant Garamond", Georgia, serif';
  context.fillText(mode === 'login' ? 'Open my diary  →' : 'Create my diary  →', 450, buttonY + 47);

  context.fillStyle = '#4e3426';
  context.font = '400 29px "Cormorant Garamond", Georgia, serif';
  context.fillText(mode === 'login' ? 'New here? Create a diary' : 'Already have a diary? Sign in', 450, buttonY + 142);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function createWelcomePageTexture(paperImage: CanvasImageSource, roseImage: HTMLImageElement, artwork?: PageArtwork) {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1200;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the diary page texture.');
  context.drawImage(paperImage, 0, 0, canvas.width, canvas.height);
  if (artwork?.width && artwork.height) {
    paintPageArtwork(context, artwork, roseImage);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }
  context.textAlign = 'center';
  context.fillStyle = '#3b2116';
  context.font = '400 92px "Great Vibes", cursive';
  context.fillText('Welcome to', 450, 310);
  context.fillText('your little world.', 450, 405);
  const roseWidth = 310;
  const roseHeight = roseWidth * roseImage.height / roseImage.width;
  context.drawImage(roseImage, (900 - roseWidth) / 2, 450, roseWidth, roseHeight);
  context.fillStyle = '#513527';
  context.font = 'italic 39px "Cormorant Garamond", Georgia, serif';
  const words = 'A place for your thoughts, your memories, and everything you never said out loud.'.split(' ');
  let line = '';
  let y = 915;
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > 730) {
      context.fillText(line, 450, y);
      y += 49;
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) context.fillText(line, 450, y);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function createPageGeometry(direction: PageTurnDirection, segmentsX = SEGMENTS_X, segmentsZ = SEGMENTS_Z) {
  const geometry = new THREE.PlaneGeometry(DIARY.paperPageWidth, DIARY.paperPageHeight, segmentsX, segmentsZ);
  const positions = geometry.attributes.position;
  for (let index = 0; index < positions.count; index += 1) {
    const distance = positions.getX(index) + DIARY.paperPageWidth / 2;
    const across = direction === 'right-to-left' ? distance : -distance;
    positions.setXYZ(index, across, 0, -positions.getY(index));
  }

  // A left-side leaf uses the opposite across-page direction. Reverse its
  // winding so both resting pages face upward before the turn starts.
  if (direction === 'left-to-right' && geometry.index) {
    for (let index = 0; index < geometry.index.count; index += 3) {
      const second = geometry.index.getX(index + 1);
      const third = geometry.index.getX(index + 2);
      geometry.index.setX(index + 1, third);
      geometry.index.setX(index + 2, second);
    }
    geometry.index.needsUpdate = true;
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), DIARY.paperPageWidth + DIARY.paperPageHeight);
  return geometry;
}

export function deformPage(geometry: THREE.BufferGeometry, progress: number, direction: PageTurnDirection): PageTurnClips {
  const positions = geometry.attributes.position as THREE.BufferAttribute;
  const columns = SEGMENTS_X + 1;
  const rows = SEGMENTS_Z + 1;
  const width = DIARY.paperPageWidth;
  const step = width / SEGMENTS_X;
  const height = DIARY.paperPageHeight;
  const easedTurn = THREE.MathUtils.smoothstep(progress, 0.08, 0.92);
  const baseAngle = direction === 'right-to-left' ? Math.PI * easedTurn : Math.PI * (1 - easedTurn);
  const curlSign = direction === 'right-to-left' ? 1 : -1;
  const startLift = 0.085 * Math.sin(Math.PI * THREE.MathUtils.clamp(progress / 0.3, 0, 1));
  const leftEdge: string[] = ['0% 0%'];
  const rightEdge: string[] = [];

  for (let row = 0; row < rows; row += 1) {
    const rowIndex = row * columns;
    const rowZ = positions.getZ(rowIndex);
    const edgeTwist = (rowZ / (height / 2)) * 0.12 * Math.sin(Math.PI * easedTurn);
    let curveX = 0;
    let curveY = 0;
    let minX = 0;
    let maxX = 0;

    for (let column = 0; column < columns; column += 1) {
      const distance = column * step;
      if (column > 0) {
        const middleDistance = distance - step / 2;
        const t = middleDistance / width;
        const curl = curlSign * 0.38 * Math.sin(Math.PI * easedTurn) * Math.pow(t, 1.55);
        const twist = edgeTwist * Math.pow(t, 1.2);
        const angle = baseAngle + curl + twist;
        curveX += Math.cos(angle) * step;
        curveY += Math.sin(angle) * step;
        minX = Math.min(minX, curveX);
        maxX = Math.max(maxX, curveX);
      }

      const t = distance / width;
      const cornerWeight = Math.pow(t, 2.6) * Math.pow(Math.abs(rowZ) / (height / 2), 1.6);
      const cornerLift = startLift * cornerWeight * (1 - THREE.MathUtils.smoothstep(progress, 0.14, 0.34));
      const vertexIndex = rowIndex + column;
      positions.setXYZ(vertexIndex, curveX, curveY + cornerLift, rowZ);
    }
    const rowPercent = row / SEGMENTS_Z * 100;
    leftEdge.push(`${THREE.MathUtils.clamp(1 + minX / width, 0, 1) * 100}% ${rowPercent}%`);
    rightEdge.push(`${THREE.MathUtils.clamp(maxX / width, 0, 1) * 100}% ${rowPercent}%`);
  }
  leftEdge.push('0% 100%');
  rightEdge.push('100% 100%', '100% 0%');

  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  return { left: `polygon(${leftEdge.join(',')})`, right: `polygon(${rightEdge.join(',')})` };
}

export function TurningPage({ fromMode, toMode, direction, artwork, onComplete, onClipsChange }: Props) {
  const paperTexture = useLoader(THREE.TextureLoader, diaryAssets.paper);
  const roseTexture = useLoader(THREE.TextureLoader, diaryAssets.rose);
  const { invalidate } = useThree();
  const geometry = useMemo(() => createPageGeometry(direction, SEGMENTS_X, SEGMENTS_Z), [direction]);
  const sourceTexture = useMemo(
    () => createAuthPageTexture(fromMode, paperTexture.image as CanvasImageSource, roseTexture.image as CanvasImageSource, artwork?.[fromMode]),
    [fromMode, paperTexture, roseTexture, artwork],
  );
  const targetTexture = useMemo(
    () => createAuthPageTexture(toMode, paperTexture.image as CanvasImageSource, roseTexture.image as CanvasImageSource, artwork?.[toMode]),
    [toMode, paperTexture, roseTexture, artwork],
  );
  const progress = useRef({ value: 0 });
  const active = useRef(true);
  const latestComplete = useRef(onComplete);
  latestComplete.current = onComplete;
  const welcomeTexture = useMemo(
    () => createWelcomePageTexture(paperTexture.image as CanvasImageSource, roseTexture.image as HTMLImageElement, artwork?.welcome),
    [paperTexture, roseTexture, artwork],
  );
  const welcomeFaceTexture = useMemo(() => {
    const texture = welcomeTexture.clone();
    texture.repeat.set(-1, 1);
    texture.offset.set(1, 0);
    texture.needsUpdate = true;
    return texture;
  }, [welcomeTexture]);

  const sourceMaterial = useMemo(() => new THREE.MeshStandardMaterial({
    map: direction === 'right-to-left' ? sourceTexture : welcomeFaceTexture,
    roughness: 0.96,
    side: THREE.FrontSide,
  }), [direction, sourceTexture, welcomeFaceTexture]);
  const targetMaterial = useMemo(() => new THREE.MeshStandardMaterial({
    map: direction === 'right-to-left' ? welcomeFaceTexture : targetTexture,
    roughness: 0.96,
    side: THREE.BackSide,
  }), [direction, targetTexture, welcomeFaceTexture]);

  useEffect(() => {
    active.current = true;
    progress.current.value = 0;
    onClipsChange(deformPage(geometry, 0, direction));
    const timeline = gsap.timeline({
      onUpdate: invalidate,
      onComplete: () => {
        active.current = false;
        latestComplete.current();
      },
    });
    timeline.to(progress.current, {
      value: 1,
      duration: 1.25,
      ease: 'power2.inOut',
      onUpdate: () => invalidate(),
    });
    invalidate();
    return () => { timeline.kill(); };
  }, [geometry, direction, invalidate, onClipsChange]);

  useFrame(() => {
    if (active.current) onClipsChange(deformPage(geometry, progress.current.value, direction));
  });

  useEffect(() => () => {
    welcomeTexture.dispose();
    welcomeFaceTexture.dispose();
  }, [welcomeTexture, welcomeFaceTexture]);
  useEffect(() => () => {
    sourceTexture.dispose();
    targetTexture.dispose();
  }, [sourceTexture, targetTexture]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => {
    sourceMaterial.dispose();
    targetMaterial.dispose();
  }, [sourceMaterial, targetMaterial]);

  return (
    <group>
      <group position={[DIARY.spineX, DIARY.paperTopY + 0.049, 0]} renderOrder={3}>
        <mesh geometry={geometry} material={sourceMaterial} castShadow receiveShadow />
        <mesh geometry={geometry} material={targetMaterial} castShadow receiveShadow />
      </group>
    </group>
  );
}
