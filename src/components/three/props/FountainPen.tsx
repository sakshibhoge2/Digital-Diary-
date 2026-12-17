import { useEffect, useRef } from 'react';
import { gsap } from 'gsap';
import * as THREE from 'three';

export function FountainPen({ isOpen = false }: { isOpen?: boolean }) {
  const penRef = useRef<THREE.Group>(null);

  useEffect(() => {
    if (!penRef.current) return;
    const tween = gsap.to(penRef.current.position, { x: isOpen ? 1.65 : 1.25, duration: 1.4, ease: 'power2.inOut', overwrite: true });
    return () => { tween.kill(); };
  }, [isOpen]);

  return (
    <group ref={penRef} position={[1.25, -0.073, 0.22]} rotation={[Math.PI / 2, -0.48, -0.18]} castShadow>
      <mesh position={[0, 0, 0]} castShadow>
        <cylinderGeometry args={[0.035, 0.044, 1.42, 24, 1]} />
        <meshStandardMaterial color="#111313" roughness={0.25} metalness={0.32} />
      </mesh>
      <mesh position={[0, 0.45, 0]} castShadow>
        <cylinderGeometry args={[0.047, 0.047, 0.09, 24]} />
        <meshStandardMaterial color="#c6a15e" metalness={0.84} roughness={0.23} />
      </mesh>
      <mesh position={[0, 0.57, 0]} castShadow>
        <cylinderGeometry args={[0.044, 0.044, 0.25, 24]} />
        <meshStandardMaterial color="#171817" roughness={0.24} metalness={0.31} />
      </mesh>
      <mesh position={[0, -0.5, 0]} castShadow>
        <cylinderGeometry args={[0.04, 0.03, 0.11, 20]} />
        <meshStandardMaterial color="#c6a15e" metalness={0.84} roughness={0.24} />
      </mesh>
      <mesh position={[0, -0.72, 0]} castShadow>
        <coneGeometry args={[0.032, 0.34, 16]} />
        <meshStandardMaterial color="#b48d50" metalness={0.9} roughness={0.2} />
      </mesh>
      <mesh position={[0, 0.28, 0.039]} rotation={[0, 0, -0.08]} castShadow>
        <boxGeometry args={[0.012, 0.51, 0.012]} />
        <meshStandardMaterial color="#d5b56f" metalness={0.85} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.28, 0.01]} castShadow>
        <torusGeometry args={[0.04, 0.004, 6, 18]} />
        <meshStandardMaterial color="#d4b269" metalness={0.86} roughness={0.22} />
      </mesh>
    </group>
  );
}
