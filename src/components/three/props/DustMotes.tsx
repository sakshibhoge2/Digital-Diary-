import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';

export function DustMotes({ reducedMotion }: { reducedMotion: boolean }) {
  const points = useRef<THREE.Points>(null);
  const positions = useMemo(() => {
    const array = new Float32Array(96 * 3);
    for (let index = 0; index < 96; index += 1) {
      array[index * 3] = Math.sin(index * 1.72) * 6.8;
      array[index * 3 + 1] = 0.25 + ((index * 17) % 43) / 18;
      array[index * 3 + 2] = Math.cos(index * 2.36) * 4.5;
    }
    return array;
  }, []);

  useFrame((_, delta) => {
    if (!reducedMotion && points.current) points.current.rotation.y += delta * 0.009;
  });

  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial color="#f4d49d" size={0.024} sizeAttenuation transparent opacity={0.34} depthWrite={false} />
    </points>
  );
}
