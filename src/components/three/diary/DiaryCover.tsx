import { useLoader } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import * as THREE from 'three';
import { diaryAssets } from '../../../assets/images/diaryAssets';
import { DIARY } from './dimensions';
import { makeCurvedPageGeometry } from './PaperStack';
import { covers, type CoverId } from '../../../bookshelf/covers';
import { makeCoverArtwork } from '../../../bookshelf/coverArtwork';
import { leatherColours } from '../../../bookshelf/bookTextures';
import type { Personalisation } from '../../../personalisation/settings';

const COVER_ASPECT = 1086 / 1448;

function roundedCoverShape() {
  const { width, height, coverCornerRadius: radius } = DIARY;
  const shape = new THREE.Shape();
  shape.moveTo(radius, -height / 2);
  shape.lineTo(width - radius, -height / 2);
  shape.quadraticCurveTo(width, -height / 2, width, -height / 2 + radius);
  shape.lineTo(width, height / 2 - radius);
  shape.quadraticCurveTo(width, height / 2, width - radius, height / 2);
  shape.lineTo(radius, height / 2);
  shape.quadraticCurveTo(0, height / 2, 0, height / 2 - radius);
  shape.lineTo(0, -height / 2 + radius);
  shape.quadraticCurveTo(0, -height / 2, radius, -height / 2);
  return shape;
}

export function DiaryCover({
  coverRef,
  isOpen,
  onOpen,
  selectedCover,
  selectedTitle,
  personalisation,
}: {
  coverRef: RefObject<THREE.Group | null>;
  isOpen: boolean;
  onOpen: () => void;
  selectedCover?: CoverId;
  selectedTitle?: string;
  personalisation?: Personalisation;
}) {
  const [outsideImage, insideImage] = useLoader(THREE.TextureLoader, [selectedCover ? covers[selectedCover] : diaryAssets.cover, diaryAssets.innerCover]);
  const paperImage = useLoader(THREE.TextureLoader, diaryAssets.paper);
  // Only the cover fields affect this texture during live preview.
  const coverSettings = useMemo(() => personalisation, [personalisation?.cover]);
  const [outsideTexture, insideTexture] = useMemo(() => {
    const outside = selectedCover && selectedTitle ? makeCoverArtwork(outsideImage, selectedTitle, selectedCover, coverSettings) : outsideImage.clone();
    outside.colorSpace = THREE.SRGBColorSpace;
    outside.anisotropy = 8;
    // TextureLoader's default flipY maps the source top to local +Y. On the
    // closed cover, local +Y points toward screen-up, so keep the source UVs.

    const inside = insideImage.clone();
    inside.colorSpace = THREE.SRGBColorSpace;
    inside.anisotropy = 8;
    // When open, the cover is reversed around the hinge and the inside face
    // turns toward the camera. A half turn compensates both image axes.
    inside.center.set(0.5, 0.5);
    inside.rotation = Math.PI;
    inside.needsUpdate = true;
    return [outside, inside];
  }, [insideImage, outsideImage, selectedCover, selectedTitle, coverSettings]);
  useEffect(() => () => { outsideTexture.dispose(); insideTexture.dispose(); }, [outsideTexture, insideTexture]);
  const paperTexture = useMemo(() => {
    const texture = paperImage.clone();
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }, [paperImage]);
  useEffect(() => () => paperTexture.dispose(), [paperTexture]);
  const leftPage = useMemo(() => {
    const page = makeCurvedPageGeometry('right');
    const uv = page.attributes.uv;
    for (let index = 0; index < uv.count; index += 1) {
      uv.setXY(index, 1 - uv.getX(index), 1 - uv.getY(index));
    }
    uv.needsUpdate = true;
    return page;
  }, []);
  const geometry = useMemo(() => {
    const depth = DIARY.coverThickness;
    const bevel = 0.003;
    const result = new THREE.ExtrudeGeometry(roundedCoverShape(), {
      depth,
      bevelEnabled: true,
      bevelSegments: 4,
      bevelSize: bevel,
      bevelThickness: bevel,
      curveSegments: 6,
      steps: 1,
    });
    result.translate(0, 0, -depth / 2);
    return result;
  }, []);
  useEffect(() => () => { leftPage.dispose(); geometry.dispose(); }, [leftPage, geometry]);
  const hitRef = useRef<THREE.Mesh>(null);

  const artWidth = DIARY.height * COVER_ASPECT;
  const artworkY = DIARY.coverThickness / 2 + 0.004;

  return (
    <group ref={coverRef} position={[DIARY.hingeX, DIARY.coverCenterY, 0]}>
      <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <meshStandardMaterial attach="material-0" color={selectedCover ? leatherColours[selectedCover] : '#583321'} roughness={0.88} metalness={0.01} />
        <meshStandardMaterial attach="material-1" color={selectedCover ? leatherColours[selectedCover] : '#633b28'} roughness={0.84} metalness={0.01} />
      </mesh>

      <mesh position={[DIARY.coverCenterX, artworkY, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
        <planeGeometry args={[artWidth, DIARY.height]} />
        <meshBasicMaterial map={outsideTexture} transparent alphaTest={0.01} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[DIARY.coverCenterX, -artworkY, 0]} rotation={[Math.PI / 2, 0, 0]} renderOrder={1}>
        <planeGeometry args={[artWidth, DIARY.height]} />
        <meshBasicMaterial map={insideTexture} transparent alphaTest={0.01} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh
        geometry={leftPage}
        position={[DIARY.paperPageWidth / 2, -DIARY.coverThickness / 2 - 0.01, 0]}
        rotation={[Math.PI / 2, 0, 0]}
        castShadow receiveShadow
      >
        <meshBasicMaterial map={paperTexture} toneMapped={false} side={THREE.FrontSide} />
      </mesh>

      <mesh
        ref={hitRef}
        position={[DIARY.coverCenterX, DIARY.coverThickness / 2 + 0.01, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        onClick={(event) => { event.stopPropagation(); if (!isOpen) onOpen(); }}
      >
        <planeGeometry args={[DIARY.width - 0.04, DIARY.height - 0.04]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}
