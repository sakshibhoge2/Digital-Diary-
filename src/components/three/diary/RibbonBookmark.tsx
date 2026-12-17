export function RibbonBookmark({ isOpen = false }: { isOpen?: boolean }) {
  return (
    <group position={[isOpen ? -0.8 : 0.36, isOpen ? 0.084 : 0.116, 0.82]} rotation={[0, isOpen ? 0 : 0.07, -0.015]}>
      <mesh position={[0, 0, 0.16]} castShadow>
        <boxGeometry args={[0.1, 0.008, 0.44]} />
        <meshStandardMaterial color="#762c42" roughness={0.42} metalness={0.04} />
      </mesh>
      <mesh position={[0, 0.005, 0.19]}>
        <boxGeometry args={[0.065, 0.002, 0.34]} />
        <meshStandardMaterial color="#ac5869" roughness={0.48} />
      </mesh>
    </group>
  );
}
