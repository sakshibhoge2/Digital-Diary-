import { RoundedBox } from '@react-three/drei';
import { useLoader } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { gsap } from 'gsap';
import { textureAssets } from '../environment/textureAssets';

function makePolaroidTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 820;
  const context = canvas.getContext('2d');
  if (!context) return new THREE.CanvasTexture(canvas);

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.save();
  context.translate(54, 60);
  context.fillStyle = '#e6e7dc';
  context.fillRect(0, 0, 532, 520);
  const sky = context.createLinearGradient(0, 0, 0, 520);
  sky.addColorStop(0, '#e7e8dd');
  sky.addColorStop(0.62, '#d8d9c8');
  sky.addColorStop(1, '#c1c5a9');
  context.fillStyle = sky;
  context.fillRect(8, 8, 516, 504);

  context.fillStyle = '#b5b79d';
  context.beginPath();
  context.moveTo(8, 340);
  context.bezierCurveTo(120, 285, 187, 330, 288, 287);
  context.bezierCurveTo(378, 250, 435, 292, 524, 258);
  context.lineTo(524, 512);
  context.lineTo(8, 512);
  context.closePath();
  context.fill();
  context.fillStyle = '#899173';
  context.beginPath();
  context.moveTo(8, 420);
  context.bezierCurveTo(116, 350, 260, 418, 368, 358);
  context.bezierCurveTo(427, 330, 472, 350, 524, 326);
  context.lineTo(524, 512);
  context.lineTo(8, 512);
  context.closePath();
  context.fill();

  const stems = [
    [105, 461, 133, 225], [214, 470, 235, 202], [319, 465, 310, 231],
    [395, 472, 420, 259], [464, 469, 461, 210],
  ];
  context.lineCap = 'round';
  stems.forEach(([x0, y0, x1, y1], index) => {
    context.strokeStyle = ['#606d4f', '#687452', '#74815a'][index % 3];
    context.lineWidth = 7;
    context.beginPath();
    context.moveTo(x0, y0);
    context.bezierCurveTo(x0 - 15, (y0 + y1) / 2, x1 + 17, (y0 + y1) / 2, x1, y1);
    context.stroke();
    context.fillStyle = '#76845e';
    context.beginPath();
    context.ellipse(x0 - 28, (y0 + y1) * 0.59, 27, 11, -0.48, 0, Math.PI * 2);
    context.fill();
  });

  const flowers = [
    [133, 212, '#c88387'], [235, 190, '#d2a09a'], [310, 219, '#a95e6b'],
    [420, 247, '#d4aaa0'], [461, 198, '#bd7a82'], [170, 278, '#e2c2ae'],
  ];
  flowers.forEach(([x, y, color]) => {
    const flowerColor = color as string;
    context.fillStyle = flowerColor;
    for (let petal = 0; petal < 7; petal += 1) {
      const angle = petal * Math.PI * 2 / 7;
      context.beginPath();
      context.ellipse(Number(x) + Math.cos(angle) * 15, Number(y) + Math.sin(angle) * 15, 11, 19, angle, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = '#d1ac69';
    context.beginPath();
    context.arc(Number(x), Number(y), 8, 0, Math.PI * 2);
    context.fill();
  });
  context.restore();

  context.fillStyle = '#53473b';
  context.font = 'italic 38px "Caveat", cursive';
  context.textAlign = 'center';
  context.fillText('a summer garden', 320, 690);
  context.strokeStyle = 'rgba(151, 122, 83, .45)';
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(225, 714);
  context.quadraticCurveTo(320, 723, 415, 714);
  context.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function DeskEphemera({ isOpen = false }: { isOpen?: boolean }) {
  const [paperAlbedo, paperNormal, paperRoughness] = useLoader(THREE.TextureLoader, [
    textureAssets.paper.albedo,
    textureAssets.paper.normal,
    textureAssets.paper.roughness,
  ]);
  const paperMaps = useMemo(() => {
    const values = [paperAlbedo.clone(), paperNormal.clone(), paperRoughness.clone()];
    values[0].colorSpace = THREE.SRGBColorSpace;
    values[1].colorSpace = THREE.NoColorSpace;
    values[2].colorSpace = THREE.NoColorSpace;
    values.forEach((map) => { map.anisotropy = 8; });
    return values;
  }, [paperAlbedo, paperNormal, paperRoughness]);
  const polaroid = useMemo(makePolaroidTexture, []);
  const [letter, setLetter] = useState<THREE.CanvasTexture | null>(null);
  const propsRef = useRef<THREE.Group>(null);

  useEffect(() => {
    if (!propsRef.current) return;
    const tween = gsap.to(propsRef.current.position, { x: isOpen ? -2.7 : -1.75, duration: 1.4, ease: 'power2.inOut', overwrite: true });
    return () => { tween.kill(); };
  }, [isOpen]);

  useEffect(() => {
    let active = true;
    void Promise.all([document.fonts.load('42px "Caveat"'), document.fonts.load('28px "Cormorant Garamond"')]).catch(() => undefined).then(() => {
      if (!active) return;
      const canvas = document.createElement('canvas');
      canvas.width = 700;
      canvas.height = 900;
      const context = canvas.getContext('2d');
      if (!context) return;
      context.fillStyle = 'rgba(52, 42, 34, .88)';
      context.textAlign = 'left';
      context.font = '42px "Caveat", cursive';
      context.fillText('June, on a quiet afternoon', 45, 75);
      context.font = '39px "Caveat", cursive';
      context.fillText('Dear you,', 45, 157);
      const lines = [
        'I want to remember how this',
        'moment felt — the soft light,',
        'the slow hour, and all the',
        'things I am still becoming.',
        '',
        'Let today be enough.',
      ];
      lines.forEach((line, index) => context.fillText(line, 45, 225 + index * 57));
      context.font = 'italic 31px "Cormorant Garamond", serif';
      context.fillStyle = 'rgba(86, 74, 59, .65)';
      context.fillText('keep this close', 375, 738);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      setLetter(texture);
    });
    return () => { active = false; };
  }, []);

  return (
    <group ref={propsRef} position={[-1.75, 0, 0]}>
      <group position={[0, -0.108, 0.9]} rotation={[0, 0.13, 0.018]}>
        <RoundedBox args={[0.67, 0.017, 0.86]} radius={0.012} smoothness={3} castShadow receiveShadow>
          <meshStandardMaterial map={paperMaps[0]} normalMap={paperMaps[1]} roughnessMap={paperMaps[2]} color="#fffaf1" roughness={0.98} normalScale={new THREE.Vector2(0.12, 0.12)} />
        </RoundedBox>
        {letter && (
          <mesh position={[0, 0.010, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.63, 0.82]} />
            <meshBasicMaterial map={letter} transparent toneMapped={false} depthWrite={false} />
          </mesh>
        )}
      </group>

      <group position={[0, -0.101, -0.78]} rotation={[0, -0.11, -0.035]}>
        <RoundedBox args={[0.58, 0.02, 0.72]} radius={0.012} smoothness={3} castShadow receiveShadow>
          <meshStandardMaterial color="#f7f2e8" roughness={0.91} />
        </RoundedBox>
        <mesh position={[0, 0.011, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.56, 0.70]} />
          <meshBasicMaterial map={polaroid} transparent toneMapped={false} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}
