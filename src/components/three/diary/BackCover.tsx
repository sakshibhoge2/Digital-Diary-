import { RoundedBox } from '@react-three/drei/core/RoundedBox';
import { DIARY } from './dimensions';

export function BackCover() {
  return (
    <RoundedBox
      args={[DIARY.width + 0.04, DIARY.coverThickness, DIARY.height + 0.04]}
      radius={DIARY.coverCornerRadius}
      smoothness={5}
      position={[DIARY.stackCenterX, -DIARY.stackThickness / 2 - DIARY.coverThickness / 2, 0]}
      castShadow
      receiveShadow
    >
      <meshStandardMaterial color="#714a35" roughness={0.88} metalness={0.01} />
    </RoundedBox>
  );
}
