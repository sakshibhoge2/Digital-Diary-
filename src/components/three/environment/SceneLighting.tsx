export function SceneLighting({ soft = false }: { soft?: boolean }) {
  return (
    <>
      <ambientLight intensity={soft ? 1.1 : 0.86} color="#fff0dc" />
      <hemisphereLight args={['#fff1df', '#534033', 0.75]} />
      <directionalLight
        castShadow={!soft}
        position={[-3.8, 7.5, -3.2]}
        intensity={soft ? 1.45 : 1.9}
        color="#ffe2b7"
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-5}
        shadow-camera-right={5}
        shadow-camera-top={5}
        shadow-camera-bottom={-5}
        shadow-bias={-0.00025}
        shadow-radius={5}
      />
      <directionalLight position={[3.5, 4.5, 3.5]} intensity={0.5} color="#fff4e8" />
      <pointLight position={[-2.5, 2.4, -1.2]} intensity={2.2} distance={7} color="#ffd49d" />
    </>
  );
}
