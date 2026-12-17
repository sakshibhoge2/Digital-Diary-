import * as THREE from 'three';
import type { RefObject } from 'react';
import { BackCover } from './BackCover';
import { DiaryCover } from './DiaryCover';
import { PaperStack } from './PaperStack';
import { RibbonBookmark } from './RibbonBookmark';
import { Spine } from './Spine';
import type { CoverId } from '../../../bookshelf/covers';

export function DiaryBook({
  isOpen,
  onOpen,
  coverRef,
  selectedCover,
  selectedTitle,
}: {
  isOpen: boolean;
  onOpen: () => void;
  coverRef: RefObject<THREE.Group | null>;
  selectedCover?: CoverId;
  selectedTitle?: string;
}) {
  return (
    <group>
      <BackCover />
      <PaperStack isOpen={isOpen} />
      <Spine />
      <RibbonBookmark isOpen={isOpen} />
      <DiaryCover coverRef={coverRef} isOpen={isOpen} onOpen={onOpen} selectedCover={selectedCover} selectedTitle={selectedTitle} />
    </group>
  );
}
