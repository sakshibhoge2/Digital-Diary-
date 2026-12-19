import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { gsap } from 'gsap';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { covers, coverIds } from './covers';
import { makeCoverArtwork } from './coverArtwork';
import { curvedSpineGeometry, leatherColours, pageEdgeTexture, spineBands, spineTexture } from './bookTextures';
import type { ShelfPosition } from './physicalLayout';
import type { ShelfDiary } from '../context/DiaryLibraryContext';
import { getDiaryViewportLayout } from '../components/diary/diaryLayout';
import { DIARY } from '../components/three/diary/dimensions';
import { ribbonColours } from '../personalisation/settings';

export type ShelfMotion = { id: string; direction: 'open' | 'return' };
type Pose = { x: number; y: number; z: number; rx: number; ry: number; rz: number; scale: number };
type Props = {
  positions: ShelfPosition[]; diaries: ShelfDiary[]; width: number; height: number; endLimit: number;
  motion: ShelfMotion | null; hover: string | null; deskLayer: RefObject<HTMLDivElement | null>;
  onComplete: (motion: ShelfMotion) => void; onReady: () => void; onUnavailable: () => void;
};
const coverUrls = coverIds.map((id) => covers[id]);
const focal = (height: number) => height / (2 * Math.tan(Math.PI / 10));

type View = { current: { angle: number } };
function Camera({ width, height, view }: { width: number; height: number; view: View }) {
  const { camera, invalidate } = useThree();
  useFrame(() => {
    const a = view.current.angle, f = focal(height);
    camera.position.set(0, f * Math.sin(a), f * Math.cos(a));
    camera.up.set(0, Math.cos(a), -Math.sin(a)); camera.lookAt(0, 0, 0);
  }, -2);
  useLayoutEffect(() => {
    camera.position.set(0, 0, focal(height)); camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix(); invalidate();
  }, [camera, height, width, invalidate]);
  return null;
}

function Resources({ children }: { children: (resources: ResourcesType) => ReactNode }) {
  const resources = useMemo(() => {
    const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(1, .5);
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(43,20,8,.65)'); gradient.addColorStop(.55, 'rgba(43,20,8,.27)');
    gradient.addColorStop(1, 'rgba(43,20,8,0)'); ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128);
    const seamCanvas = document.createElement('canvas'); seamCanvas.width = 128; seamCanvas.height = 8;
    const seamCtx = seamCanvas.getContext('2d')!;
    const seamGradient = seamCtx.createLinearGradient(0, 0, 128, 0);
    seamGradient.addColorStop(0, 'rgba(38,18,8,0)'); seamGradient.addColorStop(.09, 'rgba(38,18,8,.72)');
    seamGradient.addColorStop(.91, 'rgba(38,18,8,.72)'); seamGradient.addColorStop(1, 'rgba(38,18,8,0)');
    seamCtx.fillStyle = seamGradient; seamCtx.fillRect(0, 0, 128, 8);
    const deskCanvas = document.createElement('canvas'); deskCanvas.width = 256; deskCanvas.height = 352;
    const deskCtx = deskCanvas.getContext('2d')!;
    deskCtx.filter = 'blur(5px)'; deskCtx.fillStyle = 'rgba(34,15,6,.55)';
    deskCtx.beginPath(); deskCtx.roundRect(12, 12, 232, 328, 9); deskCtx.fill();
    const ribbon = new THREE.Shape();
    ribbon.moveTo(-.5, .5); ribbon.lineTo(.5, .5); ribbon.lineTo(.5, -.5);
    ribbon.lineTo(0, -.27); ribbon.lineTo(-.5, -.5); ribbon.closePath();
    return { box: new RoundedBoxGeometry(1, 1, 1, 3, .035), spine: curvedSpineGeometry(),
      plane: new THREE.PlaneGeometry(1, 1), ribbon: new THREE.ShapeGeometry(ribbon),
      edges: pageEdgeTexture(), shadow: new THREE.CanvasTexture(canvas), seam: new THREE.CanvasTexture(seamCanvas),
      deskShadow: new THREE.CanvasTexture(deskCanvas) };
  }, []);
  useEffect(() => () => { resources.box.dispose(); resources.spine.dispose(); resources.plane.dispose();
    resources.ribbon.dispose(); resources.edges.dispose(); resources.shadow.dispose(); resources.seam.dispose(); resources.deskShadow.dispose(); }, [resources]);
  return children(resources);
}
type ResourcesType = { box: THREE.BufferGeometry; spine: THREE.BufferGeometry; plane: THREE.BufferGeometry; ribbon: THREE.BufferGeometry;
  edges: THREE.Texture; shadow: THREE.Texture; seam: THREE.Texture; deskShadow: THREE.Texture };

function Book({ position: p, diary, width, height, motion, hover, deskLayer, onComplete, resources, images, fade, view, fonts }: {
  position: ShelfPosition; diary: ShelfDiary; width: number; height: number; motion: ShelfMotion | null;
  hover: boolean; deskLayer: Props['deskLayer']; onComplete: Props['onComplete']; resources: ResourcesType;
  images: THREE.Texture[]; fade: { current: number }; view: View; fonts: number;
}) {
  const group = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.MeshBasicMaterial>(null);
  const deskShadow = useRef<THREE.MeshBasicMaterial>(null);
  const spineMaterial = useRef<THREE.MeshStandardMaterial>(null);
  const foil = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c99b51', metalness: .72, roughness: .32 }), []);
  useEffect(() => () => foil.dispose(), [foil]);
  const shadowMesh = useRef<THREE.Mesh>(null);
  const { invalidate } = useThree();
  const metadata = diary.metadata;
  const active = motion?.id === diary.id ? motion : null;
  const source = images[coverIds.indexOf(metadata?.cover ?? 'chestnut')];
  const pose = useRef<Pose>({ x: p.x - width / 2, y: height / 2 - p.y, z: 0, rx: 0, ry: 0, rz: p.lean, scale: 1 });
  const completeRef = useRef(onComplete); completeRef.current = onComplete;
  const lastFade = useRef(-1);
  const timelineState = useRef<{ key: string; progress: number } | null>(null);
  const rotation = useMemo(() => ({ tilt: new THREE.Quaternion(), local: new THREE.Quaternion(),
    axis: new THREE.Vector3(1, 0, 0), euler: new THREE.Euler() }), []);
  const spine = useMemo(() => spineTexture(source.image as HTMLImageElement, metadata?.title ?? 'Unreadable diary',
    metadata?.cover ?? 'chestnut', metadata?.personalisation), [source, metadata, fonts]);
  const front = useMemo(() => {
    if (active && metadata) return makeCoverArtwork(source, metadata.title, metadata.cover, metadata.personalisation);
    const texture = source.clone(); texture.colorSpace = THREE.SRGBColorSpace;
    texture.repeat.set(.825, .808); texture.offset.set(.08, .168); texture.needsUpdate = true;
    return texture;
  }, [source, metadata, !!active, fonts]);
  useEffect(() => () => spine.dispose(), [spine]);
  useEffect(() => () => front.dispose(), [front]);
  useLayoutEffect(() => {
    const node = group.current, contact = shadow.current;
    return () => {
      const materials = new Set<THREE.Material>();
      node?.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
      });
      if (contact) materials.add(contact);
      materials.forEach((material) => material.dispose());
    };
  }, [!!metadata]);

  const syncPose = () => {
    if (!group.current) return;
    const v = pose.current, a = view.current.angle, c = Math.cos(a), s = Math.sin(a);
    group.current.position.set(v.x, v.y * c + v.z * s, -v.y * s + v.z * c);
    rotation.tilt.setFromAxisAngle(rotation.axis, -a);
    rotation.local.setFromEuler(rotation.euler.set(v.rx, v.ry, v.rz, 'XYZ'));
    group.current.quaternion.copy(rotation.tilt).multiply(rotation.local);
    // Project the forward slide while keeping the resting shelf view front-on.
    const projection = focal(height) / Math.max(focal(height) * .5, focal(height) - v.z);
    group.current.position.multiplyScalar(projection);
    group.current.scale.setScalar(v.scale * projection);
  };
  const apply = () => { syncPose(); invalidate(); };
  const applyRef = useRef(apply); applyRef.current = apply;
  useFrame(() => {
    if (!group.current) return;
    syncPose();
    if (shadowMesh.current) {
      const x = p.x - width / 2, y = height / 2 - p.y - p.height / 2 - 3, z = -5;
      const a = view.current.angle, c = Math.cos(a), s = Math.sin(a);
      shadowMesh.current.position.set(x, y * c + z * s, -y * s + z * c);
      shadowMesh.current.quaternion.copy(rotation.tilt);
    }
    const opacity = active ? 1 : 1 - fade.current;
    if (shadow.current) shadow.current.opacity = (1 - fade.current) * Math.max(0, 1 - Math.max(0, pose.current.z) / (p.depth * .45));
    if (deskShadow.current) deskShadow.current.opacity = active ? Math.min(1, view.current.angle * 1.3) : 0;
    if (lastFade.current === opacity) return;
    lastFade.current = opacity;
    group.current.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => { material.opacity = opacity; material.transparent = true;
        material.depthWrite = opacity > .98 && !material.userData.noDepthWrite; });
    });
  });

  useLayoutEffect(() => {
    const v = pose.current;
    const home = { x: p.x - width / 2, y: height / 2 - p.y, z: 0, rx: 0, ry: 0, rz: p.lean, scale: 1 };
    if (!active) {
      timelineState.current = null;
      const z = v.z;
      gsap.killTweensOf(v);
      Object.assign(v, home, { z });
      applyRef.current();
      const tween = gsap.to(v, { z: hover ? 15 : 0, duration: .28, ease: 'power2.out', onUpdate: () => applyRef.current() });
      const light = spineMaterial.current && gsap.to(spineMaterial.current, { emissiveIntensity: hover ? .18 : 0,
        duration: .28, onUpdate: invalidate });
      return () => { tween.kill(); light?.kill(); };
    }
    const small = width <= 740;
    const layout = getDiaryViewportLayout(width, height, small, false);
    const finalScale = DIARY.height * layout.zoom / p.height;
    const finalX = (DIARY.stackCenterX - layout.targetX) * layout.zoom - p.depth * finalScale / 2;
    const finalY = layout.targetZ * layout.zoom;
    const finalZ = 0;
    const blend = fade;
    const layer = deskLayer.current;
    const hoverZ = v.z;
    gsap.killTweensOf(v);
    Object.assign(v, home, { z: active.direction === 'open' && !timelineState.current ? hoverZ : 0 });
    blend.current = 0; view.current.angle = 0;
    if (layer) gsap.set(layer, { opacity: 0 });
    const timeline = gsap.timeline({
      paused: true, onUpdate: () => applyRef.current(),
      onComplete: () => { if (active.direction === 'open') completeRef.current(active); },
      onReverseComplete: () => { if (active.direction === 'return') completeRef.current(active); },
    });
    // Clear the full depth before turning. The spine remains fixed during extraction.
    timeline.to(v, { z: p.depth * 1.18, duration: .55, ease: 'power2.inOut' }, 0)
      .to(v, { y: home.y + p.height * .075, duration: .35, ease: 'power2.out' }, .55)
      .to(v, { ry: -Math.PI / 2, rz: 0, duration: .7, ease: 'power2.inOut' }, .88)
      .to(v, { x: -p.depth / 2, y: 0, duration: .5, ease: 'power2.inOut' }, 1.5)
      .to(blend, { current: 1, duration: .7, ease: 'power2.inOut' }, 1.72)
      .to(v, { x: finalX, y: finalY, z: finalZ, rx: 0, ry: -Math.PI / 2, rz: 0, scale: finalScale,
        duration: .8, ease: 'power2.inOut' }, 1.94)
      .to(view.current, { angle: Math.PI / 2, duration: .8, ease: 'power2.inOut' }, 1.94);
    if (layer) timeline.to(layer, { opacity: 1, duration: .7, ease: 'power2.inOut' }, 1.72);
    const key = active.id + ':' + active.direction;
    const progress = timelineState.current?.key === key ? timelineState.current.progress : active.direction === 'return' ? 1 : 0;
    timelineState.current = { key, progress };
    timeline.progress(progress, true);
    applyRef.current();
    if (active.direction === 'return') timeline.reverse(); else timeline.play();
    return () => { timelineState.current = { key, progress: timeline.progress() }; timeline.kill(); };
  }, [active?.id, active?.direction, p, width, height, hover, deskLayer, fade, view]);
  if (!metadata) return null;
  const t = p.width, h = p.height, d = p.depth, board = Math.max(2, t * .075);
  const ribbonLength = h * (.055 + (metadata.personalisation?.ribbon.length ?? 44) / 1000);
  const leather = leatherColours[metadata.cover];
  return <><mesh ref={shadowMesh} geometry={resources.plane} position={[p.x - width / 2, height / 2 - p.y - p.height / 2 - 3, -5]}
    scale={[p.width * 1.8, 15, 1]} dispose={null}>
    <meshBasicMaterial ref={shadow} map={resources.shadow} transparent depthWrite={false} toneMapped={false} />
  </mesh><group ref={group} dispose={null}>
    <mesh geometry={resources.plane} position={[0, 0, -t * .32]} scale={[t + 5, h * .992, 1]}>
      <meshBasicMaterial map={resources.seam} transparent depthWrite={false} toneMapped={false} userData={{ noDepthWrite: true }} />
    </mesh>
    <mesh visible={!!active} geometry={resources.plane} position={[-t / 2 - 3, -h * .012, -d * .515]}
      rotation={[0, Math.PI / 2, 0]} scale={[d * 1.12, h * 1.05, 1]}>
      <meshBasicMaterial ref={deskShadow} map={resources.deskShadow} transparent depthWrite={false} toneMapped={false}
        userData={{ noDepthWrite: true }} />
    </mesh>
    {/* Covers are parallel to the pages. The front faces +X and the spine faces +Z. */}
    {[-1, 1].map((side) => <mesh key={side} geometry={resources.box} position={[side * (t - board) / 2, 0, -d / 2]}
      scale={[board, h, d]}>
      <meshStandardMaterial color={leather} roughness={.68} />
    </mesh>)}
    <mesh geometry={resources.box} position={[0, 0, -d / 2]} scale={[t - board * 2, h * .963, d * .965]}>
      <meshStandardMaterial map={resources.edges} color="#fff6e5" roughness={.94} />
    </mesh>
    <mesh geometry={resources.spine} position={[0, 0, -.6]} scale={[t, h, t]}>
      <meshStandardMaterial ref={spineMaterial} map={spine} roughness={.57} metalness={.08} side={THREE.DoubleSide}
        emissive="#a96630" emissiveIntensity={0} />
    </mesh>
    {spineBands(metadata.cover).map((fraction) => <mesh key={fraction} geometry={resources.spine} material={foil}
      position={[0, h * (.5 - fraction), .35]} scale={[t * .98, h * .0035, t]} />)}
    <mesh geometry={resources.plane} position={[t / 2 + .25, 0, -d / 2]} rotation={[0, Math.PI / 2, 0]} scale={[d, h, 1]}>
      <meshBasicMaterial map={front} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
    <mesh geometry={resources.ribbon} position={[0, -h / 2 - ribbonLength * .28, -d * .25]}
      rotation={[0, Math.PI / 2, 0]} scale={[d * .075, ribbonLength, 1]}>
      <meshStandardMaterial color={metadata.personalisation ? ribbonColours[metadata.personalisation.ribbon.colour] : '#762c42'} roughness={.4} side={THREE.DoubleSide} />
    </mesh>
  </group></>;
}

function Scene(props: Props) {
  const images = useLoader(THREE.TextureLoader, coverUrls);
  const { invalidate, gl } = useThree();
  const fade = useRef(0);
  const view = useRef({ angle: 0 });
  const [fonts, setFonts] = useState(0);
  useEffect(() => {
    let live = true;
    void Promise.all([document.fonts.load('600 70px "Cormorant Garamond"'), document.fonts.load('400 86px "Great Vibes"'),
      document.fonts.load('400 70px "Noto Serif Devanagari"', 'माझी डायरी')])
      .then(() => { if (live) { setFonts(1); invalidate(); } }).catch(() => {});
    return () => { live = false; };
  }, [invalidate]);
  useLayoutEffect(() => {
    if (!props.motion) { fade.current = 0; view.current.angle = 0; invalidate(); }
  }, [props.motion, invalidate]);
  useEffect(() => { props.onReady(); invalidate(); }, [props.onReady, invalidate]);
  useEffect(() => {
    const lost = (event: Event) => { event.preventDefault(); props.onUnavailable(); };
    gl.domElement.addEventListener('webglcontextlost', lost);
    return () => gl.domElement.removeEventListener('webglcontextlost', lost);
  }, [gl, props.onUnavailable]);
  const byId = useMemo(() => new Map(props.diaries.map((d) => [d.id, d])), [props.diaries]);
  return <><Camera width={props.width} height={props.height} view={view} />
    <ambientLight intensity={1.55} color="#fff1dc" />
    <directionalLight position={[-450, 700, 900]} intensity={2.3} color="#ffdfab" />
    <directionalLight position={[500, 120, 500]} intensity={.55} color="#ffeaca" />
    <Resources>{(resources) => <>{props.positions.map((position) => {
      const diary = byId.get(position.id);
      return diary && <Book key={position.id} position={position} diary={diary} width={props.width} height={props.height}
        motion={props.motion} hover={!props.motion && props.hover === position.id} deskLayer={props.deskLayer}
        onComplete={props.onComplete} resources={resources} images={images} fade={fade} view={view} fonts={fonts} />;
    })}
    {props.positions.length > 1 && (() => {
      const last = props.positions[props.positions.length - 1];
      const x = last.x + last.width / 2 + 3;
      return props.endLimit - x >= 42 ? <Bookend x={x - props.width / 2} y={props.height / 2 - last.y - last.height / 2}
        height={last.height} resources={resources} view={view} fade={fade} /> : null;
    })()}</>}</Resources>
  </>;
}

function Bookend({ x, y, height, resources, view, fade }: { x: number; y: number; height: number;
  resources: ResourcesType; view: View; fade: { current: number } }) {
  const group = useRef<THREE.Group>(null);
  const pieces = useMemo(() => {
    const leaf = new THREE.Shape(); leaf.moveTo(0, -.5);
    leaf.bezierCurveTo(-.55, -.18, -.45, .24, 0, .5); leaf.bezierCurveTo(.45, .24, .55, -.18, 0, -.5);
    const geometry = new THREE.ExtrudeGeometry(leaf, { depth: .07, bevelEnabled: true, bevelSize: .03, bevelThickness: .03, bevelSegments: 2 });
    return { bronze: new THREE.MeshStandardMaterial({ color: '#795024', metalness: .65, roughness: .37, transparent: true }),
      gold: new THREE.MeshStandardMaterial({ color: '#c49a55', metalness: .75, roughness: .3, transparent: true }),
      leaf: geometry, axis: new THREE.Vector3(1, 0, 0) };
  }, []);
  useEffect(() => () => { pieces.bronze.dispose(); pieces.gold.dispose(); pieces.leaf.dispose(); }, [pieces]);
  useFrame(() => {
    if (!group.current) return;
    const a = view.current.angle;
    group.current.position.set(x, y * Math.cos(a), -y * Math.sin(a));
    group.current.quaternion.setFromAxisAngle(pieces.axis, -a);
    pieces.bronze.opacity = pieces.gold.opacity = 1 - fade.current;
  });
  const h = height * .39, w = Math.min(35, height * .095);
  return <group ref={group} dispose={null}>
    <mesh geometry={resources.box} material={pieces.bronze} position={[w / 2, 2, -w]} scale={[w, 4, w * 2.1]} />
    <mesh geometry={resources.box} material={pieces.bronze} position={[3, h / 2, -w]} scale={[6, h, w * 1.8]} />
    <mesh geometry={resources.box} material={pieces.gold} position={[w * .36, h * .76, -w * .08]} scale={[2, h * .36, 2]} />
    {[-1, 1].map((side) => <mesh key={side} geometry={pieces.leaf} material={pieces.gold}
      position={[w * (.43 + side * .20), h * (side < 0 ? .79 : .90), -w * .08]}
      rotation={[0, 0, side * -.65]} scale={[w * .35, w * .66, w * .35]} />)}
  </group>;
}

class ShelfBoundary extends Component<{ children: ReactNode; onUnavailable: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onUnavailable(); }
  render() { return this.state.failed ? null : this.props.children; }
}

export function PhysicalShelfScene(props: Props) {
  return <ShelfBoundary onUnavailable={props.onUnavailable}><Canvas orthographic frameloop="demand" dpr={[1, 1.5]}
    camera={{ zoom: 1, near: 1, far: 100000, position: [0, 0, focal(props.height)] }}
    gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
    onCreated={({ gl, scene }) => { gl.setClearColor(0, 0); scene.background = null; }}>
    <Suspense fallback={null}><Scene {...props} /></Suspense>
  </Canvas></ShelfBoundary>;
}
