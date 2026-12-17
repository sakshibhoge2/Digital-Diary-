import { useLoader } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { textureAssets } from './textureAssets';

export function DeskEnvironment({ soft = false }: { soft?: boolean }) {
  const [woodAlbedo, woodNormal, woodRoughness] = useLoader(THREE.TextureLoader, [
    textureAssets.wood.albedo,
    textureAssets.wood.normal,
    textureAssets.wood.roughness,
  ]);
  const maps = useMemo(() => {
    const values = [woodAlbedo.clone(), woodNormal.clone(), woodRoughness.clone()];
    values.forEach((map) => {
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(4, 3);
      map.anisotropy = 8;
    });
    values[0].colorSpace = THREE.SRGBColorSpace;
    values[1].colorSpace = THREE.NoColorSpace;
    values[2].colorSpace = THREE.NoColorSpace;
    return values;
  }, [woodAlbedo, woodNormal, woodRoughness]);

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.12, 0]} receiveShadow>
        <planeGeometry args={[10, 9]} />
        <meshStandardMaterial map={maps[0]} normalMap={maps[1]} roughnessMap={maps[2]} color="#dfd1c3" roughness={0.88} metalness={0.01} normalScale={new THREE.Vector2(0.25, 0.25)} />
      </mesh>
      <mesh position={[-0.5, -0.07, 0]} scale={[5.8, 0.01, 3.45]} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <shadowMaterial transparent opacity={soft ? 0.12 : 0.2} />
      </mesh>
    </group>
  );
}
