import { useLoader } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { diaryAssets } from '../../../assets/images/diaryAssets';
import { DIARY } from './dimensions';

export function makeCurvedPageGeometry(page: 'left' | 'right') {
  const geometry = new THREE.PlaneGeometry(DIARY.paperPageWidth, DIARY.paperPageHeight, 32, 40);
  const positions = geometry.attributes.position;
  const cornerRadius = 0.035;
  for (let index = 0; index < positions.count; index += 1) {
    let x = positions.getX(index);
    let y = positions.getY(index);
    const outerDistance = page === 'left'
      ? x + DIARY.paperPageWidth / 2
      : DIARY.paperPageWidth / 2 - x;
    const edgeDistance = DIARY.paperPageHeight / 2 - Math.abs(y);
    if (outerDistance < cornerRadius && edgeDistance < cornerRadius) {
      const cornerX = cornerRadius - outerDistance;
      const cornerY = cornerRadius - edgeDistance;
      const cornerLength = Math.hypot(cornerX, cornerY);
      if (cornerLength > cornerRadius) {
        const scale = cornerRadius / cornerLength;
        const roundedOuterDistance = cornerRadius - cornerX * scale;
        const roundedEdgeDistance = cornerRadius - cornerY * scale;
        x = page === 'left'
          ? -DIARY.paperPageWidth / 2 + roundedOuterDistance
          : DIARY.paperPageWidth / 2 - roundedOuterDistance;
        y = Math.sign(y) * (DIARY.paperPageHeight / 2 - roundedEdgeDistance);
      }
    }
    const innerProgress = page === 'left'
      ? (DIARY.paperPageWidth / 2 - x) / DIARY.paperPageWidth
      : (x + DIARY.paperPageWidth / 2) / DIARY.paperPageWidth;
    const t = THREE.MathUtils.clamp(innerProgress, 0, 1);
    const gutterDip = -0.003 * Math.exp(-t * 12);
    const edgeLift = 0.004 * THREE.MathUtils.smoothstep(t, 0.84, 1);
    positions.setXYZ(index, x, y, gutterDip + edgeLift);
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

export function PaperStack({ isOpen }: { isOpen: boolean }) {
  const loadedPaper = useLoader(THREE.TextureLoader, diaryAssets.paper);
  const paper = useMemo(() => {
    const texture = loadedPaper.clone();
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }, [loadedPaper]);
  const rightPage = useMemo(() => makeCurvedPageGeometry('right'), []);
  const pageMaterial = useMemo(() => new THREE.MeshBasicMaterial({
    map: paper,
    toneMapped: false,
    side: THREE.DoubleSide,
  }), [paper]);
  useEffect(() => () => paper.dispose(), [paper]);
  useEffect(() => () => rightPage.dispose(), [rightPage]);
  useEffect(() => () => pageMaterial.dispose(), [pageMaterial]);

  return (
    <group>
      <mesh position={[DIARY.stackCenterX, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[DIARY.stackWidth, DIARY.stackThickness, DIARY.stackHeight]} />
        <meshStandardMaterial color="#f0dfc4" roughness={0.98} />
      </mesh>

      {!isOpen && (
        <mesh position={[DIARY.stackCenterX, DIARY.paperTopY + 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={pageMaterial} receiveShadow>
          <planeGeometry args={[DIARY.stackWidth - 0.025, DIARY.stackHeight - 0.025]} />
        </mesh>
      )}

      {Array.from({ length: 10 }, (_, index) => (
        <mesh key={index} position={[DIARY.stackCenterX, -0.068 + index * 0.014, DIARY.stackHeight / 2 + 0.002]} castShadow>
          <boxGeometry args={[DIARY.stackWidth - 0.035 - Math.abs(4.5 - index) * 0.004, 0.002, 0.003]} />
          <meshStandardMaterial color={index % 3 === 0 ? '#d5c2a5' : '#f2e5d0'} roughness={0.98} />
        </mesh>
      ))}

      {isOpen && (
        <group>
          <mesh geometry={rightPage} position={[DIARY.stackCenterX, DIARY.paperTopY + 0.037, 0]} rotation={[-Math.PI / 2, 0, 0]} material={pageMaterial} castShadow receiveShadow />
        </group>
      )}
    </group>
  );
}
