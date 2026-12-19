import * as THREE from 'three';
import type { RefObject } from 'react';
import { BackCover } from './BackCover';
import { DiaryCover } from './DiaryCover';
import { PaperStack } from './PaperStack';
import { RibbonBookmark } from './RibbonBookmark';
import { Spine } from './Spine';
import type { CoverId } from '../../../bookshelf/covers';
import type { Personalisation } from '../../../personalisation/settings';

export function DiaryBook({
  isOpen,
  onOpen,
  coverRef,
  selectedCover,
  selectedTitle,
  personalisation,
}: {
  isOpen: boolean;
  onOpen: () => void;
  coverRef: RefObject<THREE.Group | null>;
  selectedCover?: CoverId;
  selectedTitle?: string;
  personalisation?: Personalisation;
}) {
  return (
    <group>
      <BackCover cover={selectedCover} />
      <PaperStack isOpen={isOpen} />
      <Spine cover={selectedCover} />
      <RibbonBookmark isOpen={isOpen} personalisation={personalisation} />
      <DiaryCover coverRef={coverRef} isOpen={isOpen} onOpen={onOpen} selectedCover={selectedCover} selectedTitle={selectedTitle} personalisation={personalisation} />
    </group>
  );
}
