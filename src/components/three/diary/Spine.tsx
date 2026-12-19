import { RoundedBox } from '@react-three/drei/core/RoundedBox';
import { DIARY } from './dimensions';
import type { CoverId } from '../../../bookshelf/covers';
import { leatherColours } from '../../../bookshelf/bookTextures';

export function Spine({ cover }: { cover?: CoverId }) {
  return (
    <group position={[DIARY.spineX, 0, 0]}>
      <RoundedBox args={[0.07, DIARY.stackThickness + DIARY.coverThickness * 2, DIARY.height]} radius={0.025} smoothness={5} castShadow receiveShadow>
        <meshStandardMaterial color={cover ? leatherColours[cover] : '#593723'} roughness={0.84} />
      </RoundedBox>
      {[-0.68, 0, 0.68].map((z) => (
        <mesh key={z} position={[0.066, 0, z]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <torusGeometry args={[0.038, 0.0045, 6, 18]} />
          <meshStandardMaterial color="#c5a064" metalness={0.8} roughness={0.3} />
        </mesh>
      ))}
    </group>
  );
}
