import { useThree } from '@react-three/fiber';
import { gsap } from 'gsap';
import { useEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import * as THREE from 'three';
import { getDiaryViewportLayout, type DiaryCameraFrame } from '../../diary/diaryLayout';

type Props = {
  reducedMotion: boolean;
  instantResize?: boolean;
  isSmall: boolean;
  isOpen: boolean;
  coverRef: RefObject<THREE.Group | null>;
  onTransitionComplete: (isOpen: boolean) => void;
  onCameraFrame: (frame: DiaryCameraFrame) => void;
};

export function CameraControls({ reducedMotion, instantResize, isSmall, isOpen, coverRef, onTransitionComplete, onCameraFrame }: Props) {
  const { camera, size, invalidate } = useThree();
  const ortho = camera as THREE.OrthographicCamera;
  const target = useMemo(() => new THREE.Vector3(), []);
  const previous = useRef<{ initialized: boolean; isOpen: boolean; isSmall: boolean; width: number; height: number }>({
    initialized: false,
    isOpen: false,
    isSmall: false,
    width: 0,
    height: 0,
  });

  useEffect(() => {
    const layout = getDiaryViewportLayout(size.width, size.height, isSmall, isOpen);
    const nextTarget = new THREE.Vector3(layout.targetX, 0.08, layout.targetZ);
    const cameraPosition = new THREE.Vector3(nextTarget.x, 10, nextTarget.z);
    const zoom = layout.zoom;
    const previousState = previous.current;
    const reportFrame = () => onCameraFrame({
      width: size.width,
      height: size.height,
      zoom: ortho.zoom,
      targetX: target.x,
      targetZ: target.z,
      coverAngle: coverRef.current?.rotation.z ?? (isOpen ? Math.PI : 0),
      isOpen,
    });

    // Fix the camera's roll reference for a true overhead view. Screen-up is
    // aligned with the book's top edge, so the camera has no cursor sway.
    camera.up.set(0, 0, -1);

    if (!previousState.initialized) {
      target.copy(nextTarget);
      camera.position.copy(cameraPosition);
      camera.lookAt(target);
      ortho.zoom = zoom;
      ortho.updateProjectionMatrix();
      if (coverRef.current) coverRef.current.rotation.z = isOpen ? Math.PI : 0;
      previous.current = { initialized: true, isOpen, isSmall, width: size.width, height: size.height };
      reportFrame();
      invalidate();
      return;
    }

    const openingStateChanged = previousState.isOpen !== isOpen;
    const resizing = previousState.width !== size.width || previousState.height !== size.height || previousState.isSmall !== isSmall;
    const cameraNeedsFinish = camera.position.distanceToSquared(cameraPosition) > 0.000001
      || target.distanceToSquared(nextTarget) > 0.000001
      || Math.abs(ortho.zoom - zoom) > 0.0001;
    const coverTarget = isOpen ? Math.PI : 0;
    const coverNeedsFinish = Boolean(coverRef.current && Math.abs(coverRef.current.rotation.z - coverTarget) > 0.001);
    if (!openingStateChanged && !resizing && !cameraNeedsFinish && !coverNeedsFinish) return;

    if (instantResize && resizing && !openingStateChanged) {
      target.copy(nextTarget);
      camera.position.copy(cameraPosition);
      camera.lookAt(target);
      ortho.zoom = zoom;
      ortho.updateProjectionMatrix();
      if (coverRef.current) coverRef.current.rotation.z = coverTarget;
      previous.current = { initialized: true, isOpen, isSmall, width: size.width, height: size.height };
      reportFrame(); invalidate(); onTransitionComplete(isOpen);
      return;
    }

    const duration = openingStateChanged ? (isOpen ? 1.62 : 1.45) : 0.28;
    const ease = openingStateChanged ? 'power3.inOut' : 'power2.inOut';
    const timeline = gsap.timeline({
      onUpdate: () => {
        camera.lookAt(target);
        ortho.updateProjectionMatrix();
        reportFrame();
        invalidate();
      },
      onComplete: () => {
        camera.position.copy(cameraPosition);
        target.copy(nextTarget);
        camera.lookAt(target);
        ortho.zoom = zoom;
        ortho.updateProjectionMatrix();
        reportFrame();
        invalidate();
        onTransitionComplete(isOpen);
      },
    });

    timeline.to(camera.position, {
      x: cameraPosition.x,
      y: cameraPosition.y,
      z: cameraPosition.z,
      duration: reducedMotion ? 0.01 : duration,
      ease,
    }, 0);
    timeline.to(target, {
      x: nextTarget.x,
      y: nextTarget.y,
      z: nextTarget.z,
      duration: reducedMotion ? 0.01 : duration,
      ease,
    }, 0);
    timeline.to(ortho, {
      zoom,
      duration: reducedMotion ? 0.01 : duration,
      ease,
    }, 0);

    if (coverNeedsFinish && coverRef.current) {
      timeline.to(coverRef.current.rotation, {
        z: isOpen ? Math.PI : 0,
        duration: reducedMotion ? 0.01 : duration,
        ease,
      }, 0);
    }

    previous.current = { initialized: true, isOpen, isSmall, width: size.width, height: size.height };
    invalidate();
    return () => { timeline.kill(); };
  }, [camera, ortho, size.width, size.height, isOpen, isSmall, reducedMotion, instantResize, coverRef, target, invalidate, onTransitionComplete, onCameraFrame]);

  return null;
}
