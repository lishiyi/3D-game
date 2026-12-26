import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Coord3D, DecorationDef } from '../core/types';
import { ContactShadow } from './ContactShadow';
import {
  getPebbleBedTexture,
  hash3D,
  SHARED_CLOUD_PAD_GEOM,
} from './proceduralMaterials';
import { NOOP_RAYCAST } from './sceneUtils';
import type { SceneTheme } from './themes';

type Vec3 = [number, number, number];
type CloudSpec = { pos: Vec3; scale: Vec3; rot?: Vec3; mat: number };

const BONSAI_ROCKS: CloudSpec[] = [
  { pos: [0, 0.075, 0], scale: [0.33, 0.1, 0.28], rot: [0.06, 0.4, -0.05], mat: 0 },
  { pos: [0.2, 0.065, 0.14], scale: [0.16, 0.065, 0.13], mat: 1 },
  { pos: [-0.21, 0.07, -0.11], scale: [0.14, 0.08, 0.12], rot: [0.15, 0.9, 0], mat: 0 },
  { pos: [-0.08, 0.11, 0.16], scale: [0.13, 0.05, 0.11], mat: 1 },
];

const BONSAI_TRUNK: Array<{ pos: Vec3; rot: Vec3; args: [number, number, number, number] }> = [
  { pos: [-0.03, 0.22, 0], rot: [0.05, 0, -0.26], args: [0.052, 0.076, 0.3, 6] },
  { pos: [0.03, 0.46, -0.02], rot: [-0.05, 0, 0.22], args: [0.036, 0.052, 0.28, 6] },
  { pos: [0.13, 0.41, 0.04], rot: [0.08, 0, -1.06], args: [0.022, 0.034, 0.23, 5] },
  { pos: [-0.11, 0.55, -0.05], rot: [-0.12, 0.35, 1.02], args: [0.02, 0.03, 0.21, 5] },
];

const BONSAI_CANOPIES: CloudSpec[] = [
  { pos: [0.21, 0.49, 0.06], scale: [0.25, 0.095, 0.21], rot: [0.08, 0.35, -0.06], mat: 0 },
  { pos: [-0.18, 0.64, -0.07], scale: [0.24, 0.09, 0.2], rot: [-0.06, 1.05, 0.07], mat: 1 },
  { pos: [0.02, 0.77, 0.01], scale: [0.26, 0.1, 0.22], rot: [0.05, 0.6, 0.04], mat: 2 },
  { pos: [0.13, 0.72, -0.07], scale: [0.15, 0.07, 0.13], rot: [-0.08, 1.4, -0.05], mat: 1 },
];

const YUKIMI_LEGS = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
const YUKIMI_MULLIONS: Array<[number, number]> = [
  [-0.09, -0.09],
  [0.09, -0.09],
  [0.09, 0.09],
  [-0.09, 0.09],
];
const YUKIMI_STONES: CloudSpec[] = [
  { pos: [0.25, 0.075, 0.19], scale: [0.13, 0.085, 0.11], rot: [0.12, 0.6, 0], mat: 0 },
  { pos: [0.17, 0.058, 0.27], scale: [0.1, 0.042, 0.09], mat: 1 },
  { pos: [-0.22, 0.058, -0.18], scale: [0.11, 0.045, 0.095], mat: 1 },
];

const BARK_MAT = new THREE.MeshStandardMaterial({ color: '#554032', roughness: 0.92, flatShading: true });
const LANTERN_STONE_MAT = new THREE.MeshStandardMaterial({ color: '#8C877D', roughness: 0.91, flatShading: true });
const LANTERN_ROOF_MAT = new THREE.MeshStandardMaterial({ color: '#7D786F', roughness: 0.9, flatShading: true });
const PEBBLE_MAT = new THREE.MeshStandardMaterial({ color: '#465F61', roughness: 0.8, flatShading: true });

const themeMatCache = new Map<string, THREE.MeshStandardMaterial>();
function getFlatMat(color: string, roughness: number): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}`;
  let mat = themeMatCache.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color, roughness, flatShading: true });
    themeMatCache.set(key, mat);
  }
  return mat;
}

function WaterAccentDecoration({
  pos,
  waterTexture,
  deterministicMode,
  theme,
}: {
  pos: Coord3D;
  waterTexture: THREE.CanvasTexture | null;
  deterministicMode: boolean;
  theme: SceneTheme;
}) {
  const [x, y, z] = pos;
  const pebbleTex = getPebbleBedTexture();
  const rippleRef = useRef<THREE.Mesh>(null);
  const rippleMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const sx = hash3D(x, y, z, 521) > 0.5 ? 1 : -1;
  const sz = hash3D(x, y, z, 523) > 0.5 ? 1 : -1;

  useFrame(({ clock }) => {
    const t = deterministicMode ? 0 : clock.getElapsedTime();
    const phase = ((t * 0.28 + x * 0.19 + z * 0.31) % 1 + 1) % 1;
    if (rippleRef.current) {
      const s = 0.44 + phase * 0.58;
      rippleRef.current.scale.set(s, s, 1);
    }
    if (rippleMatRef.current) rippleMatRef.current.opacity = Math.sin(phase * Math.PI) * 0.38;
  });

  return (
    <group position={[x, y, z]}>
      <mesh position={[0, 0.028, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.96, 0.014, 0.96]} />
        <meshStandardMaterial color={theme.wetSand} roughness={0.86} metalness={0.03} />
      </mesh>
      <mesh position={[0, 0.034, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.88, 0.016, 0.88]} />
        <meshStandardMaterial color={theme.pondBed} map={pebbleTex ?? undefined} roughness={0.88} metalness={0.06} />
      </mesh>
      <mesh geometry={SHARED_CLOUD_PAD_GEOM} position={[-0.18 * sx, 0.044, 0.14 * sz]} scale={[0.095, 0.032, 0.075]} raycast={NOOP_RAYCAST} material={PEBBLE_MAT} />
      <mesh geometry={SHARED_CLOUD_PAD_GEOM} position={[0.12 * sx, 0.043, -0.18 * sz]} scale={[0.075, 0.028, 0.065]} raycast={NOOP_RAYCAST} material={PEBBLE_MAT} />
      <mesh position={[0, 0.056, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.87, 0.012, 0.87]} />
        <meshStandardMaterial
          color={theme.pondColor}
          map={waterTexture ?? undefined}
          emissive={theme.pondEmissive}
          emissiveIntensity={theme.pondEmissiveBase + 0.04}
          roughness={0.12}
          metalness={0.2}
          transparent
          opacity={0.68}
        />
      </mesh>
      <mesh ref={rippleRef} position={[0, 0.066, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
        <ringGeometry args={[0.21, 0.27, 20]} />
        <meshBasicMaterial ref={rippleMatRef} color={theme.pondRipple} transparent opacity={0.24} depthWrite={false} />
      </mesh>
      <mesh
        geometry={SHARED_CLOUD_PAD_GEOM}
        position={[0.34 * sx, 0.068, 0.34 * sz]}
        scale={[0.11, 0.065, 0.095]}
        rotation={[0.1, sx * 0.7, 0]}
        raycast={NOOP_RAYCAST}
        material={getFlatMat(theme.gardenStone, 0.92)}
      />
      <mesh
        geometry={SHARED_CLOUD_PAD_GEOM}
        position={[0.28 * sx, 0.064, 0.38 * sz]}
        scale={[0.075, 0.036, 0.068]}
        raycast={NOOP_RAYCAST}
        material={getFlatMat(theme.mossColor, 0.96)}
      />
    </group>
  );
}

/** Cloud-pruned Japanese black pine with gnarled trunk, spreading boughs, and polyhedral cloud pads. */
function BonsaiPine({ pos, shadowY, theme }: { pos: Coord3D; shadowY: number; theme: SceneTheme }) {
  const [x, y, z] = pos;
  const yaw = hash3D(x, y, z, 503) * Math.PI * 2;
  const rockMats = [getFlatMat(theme.gardenStone, 0.92), getFlatMat(theme.mossColor, 0.96)];
  const pineMats = theme.pineColors.map((c) => getFlatMat(c, 0.87));

  return (
    <group position={[x, y, z]}>
      <ContactShadow theme={theme} size={1.06} y={shadowY} opacityScale={0.95} />
      <group rotation={[0, yaw, 0]}>
        {BONSAI_ROCKS.map((r, i) => (
          <mesh key={i} geometry={SHARED_CLOUD_PAD_GEOM} position={r.pos} scale={r.scale} rotation={r.rot} receiveShadow raycast={NOOP_RAYCAST} material={rockMats[r.mat]} />
        ))}
        {BONSAI_TRUNK.map((b, i) => (
          <mesh key={i} position={b.pos} rotation={b.rot} castShadow raycast={NOOP_RAYCAST} material={BARK_MAT}>
            <cylinderGeometry args={b.args} />
          </mesh>
        ))}
        {BONSAI_CANOPIES.map((c, i) => (
          <mesh key={i} geometry={SHARED_CLOUD_PAD_GEOM} position={c.pos} scale={c.scale} rotation={c.rot} castShadow raycast={NOOP_RAYCAST} material={pineMats[c.mat]} />
        ))}
      </group>
    </group>
  );
}

/** Yukimi-doro (snow-viewing stone lantern) with 3 tripod legs, glowing windowed firebox, wide roof, and moss rocks. */
function YukimiLantern({ pos, shadowY, theme }: { pos: Coord3D; shadowY: number; theme: SceneTheme }) {
  const [x, y, z] = pos;
  const rockMats = [getFlatMat(theme.gardenStone, 0.92), getFlatMat(theme.mossColor, 0.96)];

  return (
    <group position={[x, y, z]}>
      <ContactShadow theme={theme} size={0.88} y={shadowY} opacityScale={0.92} />
      <mesh position={[0, 0.045, 0]} receiveShadow raycast={NOOP_RAYCAST} material={LANTERN_STONE_MAT}>
        <cylinderGeometry args={[0.22, 0.25, 0.05, 6]} />
      </mesh>
      {YUKIMI_LEGS.map((a, i) => (
        <mesh key={i} position={[Math.cos(a) * 0.12, 0.13, Math.sin(a) * 0.12]} rotation={[Math.sin(a) * 0.26, 0, -Math.cos(a) * 0.26]} castShadow raycast={NOOP_RAYCAST} material={LANTERN_STONE_MAT}>
          <cylinderGeometry args={[0.032, 0.046, 0.17, 5]} />
        </mesh>
      ))}
      <mesh position={[0, 0.22, 0]} castShadow raycast={NOOP_RAYCAST} material={LANTERN_STONE_MAT}>
        <cylinderGeometry args={[0.19, 0.16, 0.055, 6]} />
      </mesh>
      <mesh position={[0, 0.33, 0]} raycast={NOOP_RAYCAST}>
        <cylinderGeometry args={[0.105, 0.105, 0.155, 6]} />
        <meshStandardMaterial color="#FFE49E" emissive="#FFBE55" emissiveIntensity={theme.lanternEmissiveInt} roughness={0.35} />
      </mesh>
      {YUKIMI_MULLIONS.map(([mx, mz], i) => (
        <mesh key={i} position={[mx, 0.33, mz]} raycast={NOOP_RAYCAST} material={LANTERN_ROOF_MAT}>
          <boxGeometry args={[0.026, 0.165, 0.026]} />
        </mesh>
      ))}
      <mesh position={[0, 0.42, 0]} castShadow raycast={NOOP_RAYCAST} material={LANTERN_ROOF_MAT}>
        <cylinderGeometry args={[0.33, 0.36, 0.026, 6]} />
      </mesh>
      <mesh position={[0, 0.485, 0]} castShadow raycast={NOOP_RAYCAST} material={LANTERN_ROOF_MAT}>
        <coneGeometry args={[0.34, 0.13, 6]} />
      </mesh>
      <mesh position={[0, 0.575, 0]} raycast={NOOP_RAYCAST} material={LANTERN_ROOF_MAT}>
        <octahedronGeometry args={[0.048, 0]} />
      </mesh>
      {YUKIMI_STONES.map((r, i) => (
        <mesh key={i} geometry={SHARED_CLOUD_PAD_GEOM} position={r.pos} scale={r.scale} rotation={r.rot} raycast={NOOP_RAYCAST} material={rockMats[r.mat]} />
      ))}
    </group>
  );
}

export function BonsaiDecorations({
  decorations,
  waterTexture,
  deterministicMode,
  theme,
}: {
  decorations: DecorationDef[];
  waterTexture: THREE.CanvasTexture | null;
  deterministicMode: boolean;
  theme: SceneTheme;
}) {
  return (
    <>
      {decorations.map((deco, idx) => {
        const key = `${deco.kind}-${idx}-${deco.pos.join(',')}`;
        const shadowY = deco.pos[1] === 0 ? 0.034 : 0.004;
        if (deco.kind === 'pine') return <BonsaiPine key={key} pos={deco.pos} shadowY={shadowY} theme={theme} />;
        if (deco.kind === 'lantern') return <YukimiLantern key={key} pos={deco.pos} shadowY={shadowY} theme={theme} />;
        return (
          <WaterAccentDecoration
            key={key}
            pos={deco.pos}
            waterTexture={waterTexture}
            deterministicMode={deterministicMode}
            theme={theme}
          />
        );
      })}
    </>
  );
}
