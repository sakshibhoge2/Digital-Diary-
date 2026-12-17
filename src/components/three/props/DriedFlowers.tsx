import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { gsap } from 'gsap';

function makePetalGeometry(length: number, width: number, curl: number) {
  const rows = 7;
  const columns = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    const t = row / rows;
    const halfWidth = Math.pow(Math.sin(Math.PI * t), 0.72) * width / 2;
    for (let column = 0; column <= columns; column += 1) {
      const across = column / columns * 2 - 1;
      positions.push(across * halfWidth, curl * t * t + Math.abs(across) * curl * 0.25, length * t);
      uvs.push(column / columns, t);
    }
  }
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const a = row * (columns + 1) + column;
      const b = a + columns + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const rosePetal = makePetalGeometry(0.105, 0.078, 0.032);
const leafPetal = makePetalGeometry(0.16, 0.07, 0.018);

function Stem({ from, to, radius = 0.008, color = '#78805f' }: { from: THREE.Vector3; to: THREE.Vector3; radius?: number; color?: string }) {
  const shape = useMemo(() => {
    const direction = to.clone().sub(from);
    const length = direction.length();
    return {
      position: from.clone().add(to).multiplyScalar(0.5),
      quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()),
      length,
    };
  }, [from, to]);
  return (
    <mesh position={shape.position} quaternion={shape.quaternion} castShadow>
      <cylinderGeometry args={[radius * 0.72, radius, shape.length, 7]} />
      <meshStandardMaterial color={color} roughness={0.96} />
    </mesh>
  );
}

function Rose({ position, color, rotation = 0 }: { position: [number, number, number]; color: string; rotation?: number }) {
  const outerColors = [color, '#cf9999', '#a85f73', '#d7a5a0', '#b66c7e', '#d2a0a0', '#aa6371', '#c4828d'];
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <Stem from={new THREE.Vector3(-0.08, -0.045, 0.18)} to={new THREE.Vector3(0, 0.09, 0)} radius={0.009} />
      <Stem from={new THREE.Vector3(-0.08, -0.01, 0.12)} to={new THREE.Vector3(-0.18, 0.025, -0.02)} radius={0.006} color="#87906a" />
      <Stem from={new THREE.Vector3(-0.05, 0.025, 0.08)} to={new THREE.Vector3(0.12, 0.045, -0.08)} radius={0.006} color="#87906a" />
      <mesh position={[-0.12, 0.026, 0.015]} rotation={[0, 0.25, 0]} scale={[0.78, 0.42, 0.85]}>
        <primitive object={leafPetal} attach="geometry" />
        <meshStandardMaterial color="#788363" roughness={0.92} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0.055, 0.045, -0.045]} rotation={[0, 2.3, 0]} scale={[0.64, 0.4, 0.72]}>
        <primitive object={leafPetal} attach="geometry" />
        <meshStandardMaterial color="#92916b" roughness={0.94} side={THREE.DoubleSide} />
      </mesh>

      {Array.from({ length: 5 }, (_, index) => {
        const angle = index * Math.PI * 2 / 5;
        return (
          <mesh key={`inner-${index}`} position={[Math.sin(angle) * 0.004, 0.092, Math.cos(angle) * 0.004]} rotation={[0, angle + 0.45, 0]} castShadow>
            <primitive object={rosePetal} attach="geometry" />
            <meshStandardMaterial color={index % 2 ? '#d29a9a' : color} roughness={0.92} side={THREE.DoubleSide} />
          </mesh>
        );
      })}
      {outerColors.map((petalColor, index) => {
        const angle = index * Math.PI * 2 / outerColors.length;
        return (
          <mesh key={`outer-${index}`} position={[Math.sin(angle) * 0.019, 0.088, Math.cos(angle) * 0.019]} rotation={[0, angle, 0]} castShadow>
            <primitive object={rosePetal} attach="geometry" />
            <meshStandardMaterial color={petalColor} roughness={0.92} side={THREE.DoubleSide} />
          </mesh>
        );
      })}
      <mesh position={[0, 0.098, 0]} castShadow>
        <sphereGeometry args={[0.019, 12, 8]} />
        <meshStandardMaterial color="#b58168" roughness={0.87} />
      </mesh>
    </group>
  );
}

function BabyFlower({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 0, 0]}>
        <sphereGeometry args={[0.0065, 7, 5]} />
        <meshStandardMaterial color="#d0ac70" roughness={0.9} />
      </mesh>
      {Array.from({ length: 5 }, (_, index) => {
        const angle = index * Math.PI * 2 / 5;
        return (
          <mesh key={index} position={[Math.cos(angle) * 0.014, 0.003, Math.sin(angle) * 0.014]} scale={[0.72, 0.38, 1]}>
            <sphereGeometry args={[0.011, 7, 5]} />
            <meshStandardMaterial color={index % 2 ? '#fbf5e9' : '#f2eadc'} roughness={0.95} />
          </mesh>
        );
      })}
    </group>
  );
}

export function DriedFlowers({ isOpen = false }: { isOpen?: boolean }) {
  const bouquetRef = useRef<THREE.Group>(null);

  useEffect(() => {
    if (!bouquetRef.current) return;
    const tween = gsap.to(bouquetRef.current.position, { x: isOpen ? -2.96 : -1.65, duration: 1.4, ease: 'power2.inOut', overwrite: true });
    return () => { tween.kill(); };
  }, [isOpen]);

  return (
    <group ref={bouquetRef} position={[-1.65, -0.09, -0.02]} rotation={[0, -0.1, 0]}>
      <Rose position={[-0.12, 0, -0.12]} color="#b96f7b" rotation={0.2} />
      <Rose position={[0.16, 0, 0.12]} color="#ce9291" rotation={1.15} />
      <Rose position={[-0.1, 0, 0.31]} color="#974b61" rotation={-0.8} />

      <Stem from={new THREE.Vector3(0.24, -0.06, 0.36)} to={new THREE.Vector3(0.34, 0.22, 0.62)} radius={0.0045} color="#9a9973" />
      <Stem from={new THREE.Vector3(0.2, -0.05, 0.3)} to={new THREE.Vector3(0.53, 0.2, 0.34)} radius={0.004} color="#9a9973" />
      <Stem from={new THREE.Vector3(0.12, -0.05, 0.3)} to={new THREE.Vector3(-0.04, 0.23, 0.57)} radius={0.004} color="#9a9973" />
      <Stem from={new THREE.Vector3(0.27, -0.05, 0.38)} to={new THREE.Vector3(0.51, 0.18, 0.04)} radius={0.004} color="#9a9973" />
      <Stem from={new THREE.Vector3(0.1, -0.06, 0.25)} to={new THREE.Vector3(-0.2, 0.19, 0.29)} radius={0.004} color="#9a9973" />

      {[
        [0.34, 0.225, 0.62], [0.42, 0.23, 0.54], [0.29, 0.21, 0.49],
        [0.53, 0.205, 0.34], [0.45, 0.22, 0.25], [0.62, 0.2, 0.33],
        [-0.04, 0.24, 0.57], [0.03, 0.21, 0.47], [-0.12, 0.2, 0.5],
        [0.51, 0.19, 0.04], [0.44, 0.22, 0.13], [0.59, 0.2, 0.1],
        [-0.2, 0.2, 0.29], [-0.11, 0.22, 0.21], [-0.28, 0.19, 0.19],
      ].map((position, index) => (
        <BabyFlower key={index} position={position as [number, number, number]} />
      ))}
    </group>
  );
}
