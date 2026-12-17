import { DIARY } from '../three/diary/dimensions';

export type DiaryViewportLayout = {
  targetX: number;
  targetZ: number;
  zoom: number;
};

export type DiaryCameraFrame = {
  width: number;
  height: number;
  zoom: number;
  targetX: number;
  targetZ: number;
  coverAngle: number;
  isOpen: boolean;
};

export function getDiaryViewportLayout(
  width: number,
  height: number,
  isSmall: boolean,
  isOpen: boolean,
): DiaryViewportLayout {
  const targetX = isOpen
    ? (isSmall ? DIARY.stackCenterX : DIARY.spreadCenterX)
    : 0;
  const buttonHeight = isSmall ? 55 : 76;
  const buttonBottom = isSmall ? 25 : Math.max(height * 0.047, 14);
  const availableClosedHeight = Math.max(1, height - 24 - buttonBottom - buttonHeight - 24);
  const zoom = isOpen
    ? (isSmall
      ? Math.min(width * 0.88 / DIARY.paperPageWidth, height * 0.76 / DIARY.paperPageHeight)
      : Math.min(width * 0.88 / DIARY.spreadWidth, height * 0.85 / DIARY.spreadHeight))
    : Math.min(width * 0.9 / DIARY.width, height * 0.68 / DIARY.height, availableClosedHeight / 2.25);

  const ribbonBottom = height / 2 + 1.2 * zoom;
  const buttonTop = height - buttonBottom - buttonHeight;
  const targetZ = isOpen ? 0 : Math.max(0, ribbonBottom + 24 - buttonTop) / zoom;

  return { targetX, targetZ, zoom };
}

export function getAuthOverlayBounds(width: number, height: number, isSmall: boolean) {
  const { targetX, zoom } = getDiaryViewportLayout(width, height, isSmall, true);
  return getProjectedAuthBounds(width, height, isSmall, zoom, targetX, 0);
}

export function getProjectedAuthBounds(
  width: number, height: number, isSmall: boolean, zoom: number, targetX: number, targetZ: number,
) {
  const worldWidth = isSmall ? DIARY.paperPageWidth : DIARY.paperPageWidth * 2;
  const worldCenterX = isSmall ? DIARY.stackCenterX : DIARY.spineX;

  return {
    left: width / 2 + (worldCenterX - targetX) * zoom - worldWidth * zoom / 2,
    top: height / 2 - targetZ * zoom - DIARY.paperPageHeight * zoom / 2,
    width: worldWidth * zoom,
    height: DIARY.paperPageHeight * zoom,
  };
}
