import { ribbonColours, type Personalisation } from '../../../personalisation/settings';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

export function RibbonBookmark({ isOpen = false, personalisation }: { isOpen?: boolean; personalisation?: Personalisation }) {
  const ribbon = personalisation?.ribbon;
  const colour = ribbon ? ribbonColours[ribbon.colour] : '#762c42';
  const length = (ribbon?.length ?? 44) / 100;
  const initials = ribbon?.initials ? personalisation?.cover.initials : '';
  const lettering = useMemo(() => {
    if (!initials) return null;
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 128;
    const ctx = canvas.getContext('2d'); if (!ctx) return null;
    ctx.fillStyle = '#ffdf9a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'bold 48px Georgia'; ctx.fillText(initials, 128, 64, 235);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; return texture;
  }, [initials]);
  useEffect(() => () => lettering?.dispose(), [lettering]);
  return <group position={[isOpen ? -0.8 : 0.36, isOpen ? 0.084 : 0.074, 0.82]} rotation={[0, isOpen ? 0 : 0.07, -0.015]}>
    <mesh position={[0, 0, length / 2 - .06]} castShadow>
      <boxGeometry args={[0.1, 0.008, length]} />
      <meshStandardMaterial color={colour} roughness={0.28} metalness={0.16} />
    </mesh>
    <mesh position={[0, 0.005, length / 2 - .03]}>
      <boxGeometry args={[0.065, 0.002, length * .74]} />
      <meshStandardMaterial color={colour} roughness={0.18} metalness={0.28} />
    </mesh>
    {ribbon?.charm && <mesh position={[0, .009, length - .06]} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[.044, 24]} /><meshStandardMaterial color="#c69a47" metalness={.65} roughness={.26} />
    </mesh>}
    {lettering && <mesh position={[0, .012, length * .72 - .06]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[.095, .05]} /><meshBasicMaterial map={lettering} transparent depthWrite={false} />
    </mesh>}
  </group>;
}
