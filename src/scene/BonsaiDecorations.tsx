import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Coord3D, DecorationDef } from '../core/types';
import { ContactShadow } from './ContactShadow';
import {
  getContactShadowTexture,
  hash3D,
  SHARED_UNIT_PLANE_GEOM,
} from './proceduralMaterials';
import {
  getPondDepthBedTexture,
  getWaterTexture,
  SHARED_CLOUD_PAD_GEOM,
} from './gardenAssets';
import { NOOP_RAYCAST } from './sceneUtils';
import { getRoundedBoxGeometry } from './roundedGeometries';
import type { SceneTheme } from './themes';

const POND_CURB_NS_GEOM = getRoundedBoxGeometry(0.97, 0.064, 0.065, 0.018, 1);
const POND_CURB_EW_GEOM = getRoundedBoxGeometry(0.065, 0.064, 0.85, 0.018, 1);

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

const POND_CURB_BARS: Array<{ pos: Vec3; geom: THREE.BufferGeometry }> = [
  { pos: [0, 0.056, -0.455], geom: POND_CURB_NS_GEOM },
  { pos: [0, 0.056, 0.455], geom: POND_CURB_NS_GEOM },
  { pos: [-0.455, 0.056, 0], geom: POND_CURB_EW_GEOM },
  { pos: [0.455, 0.056, 0], geom: POND_CURB_EW_GEOM },
];

const BARK_MAT = new THREE.MeshStandardMaterial({ color: '#38261E', roughness: 0.9, flatShading: true });
const LANTERN_STONE_MAT = new THREE.MeshStandardMaterial({ color: '#8C877D', roughness: 0.91, flatShading: true });
const LANTERN_ROOF_MAT = new THREE.MeshStandardMaterial({ color: '#7A756B', roughness: 0.88, flatShading: true });
const PEBBLE_MAT = new THREE.MeshStandardMaterial({ color: '#425E60', roughness: 0.8, flatShading: true });
const KOI_WHITE_MAT = new THREE.MeshBasicMaterial({ color: '#FFF8F0' });
const KOI_RED_MAT = new THREE.MeshBasicMaterial({ color: '#E2452B' });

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

const pineUniforms = {
  uTopTint: { value: new THREE.Color('#EBF8DC') },
  uBotTint: { value: new THREE.Color('#658F88') },
};

const pineMatCache = new Map<string, THREE.MeshStandardMaterial>();
function getPineCanopyMat(color: string): THREE.MeshStandardMaterial {
  let mat = pineMatCache.get(color);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color, roughness: 0.84, flatShading: true });
    mat.customProgramCacheKey = () => 'bonsai-pine-grad-v1';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTopTint = pineUniforms.uTopTint;
      shader.uniforms.uBotTint = pineUniforms.uBotTint;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vPineH;')
        .replace(
          '#include <beginnormal_vertex>',
          '#include <beginnormal_vertex>\nvPineH = clamp(objectNormal.y * 0.5 + 0.5, 0.0, 1.0);',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uTopTint,uBotTint;\nvarying float vPineH;')
        .replace(
          '#include <map_fragment>',
          '#include <map_fragment>\ndiffuseColor.rgb *= mix(uBotTint, uTopTint, smoothstep(0.18, 0.82, vPineH));',
        );
    };
    pineMatCache.set(color, mat);
  }
  return mat;
}

function WaterAccentDecoration({
  pos,
  deterministicMode,
  theme,
}: {
  pos: Coord3D;
  deterministicMode: boolean;
  theme: SceneTheme;
}) {
  const [x, y, z] = pos;
  const depthBedTex = getPondDepthBedTexture();
  const waterTexture = getWaterTexture();
  const ripple1Ref = useRef<THREE.Mesh>(null);
  const ripple1MatRef = useRef<THREE.MeshBasicMaterial>(null);
  const ripple2Ref = useRef<THREE.Mesh>(null);
  const ripple2MatRef = useRef<THREE.MeshBasicMaterial>(null);
  const koi1Ref = useRef<THREE.Group>(null);
  const koi2Ref = useRef<THREE.Group>(null);
  const tail1Ref = useRef<THREE.Mesh>(null);
  const tail2Ref = useRef<THREE.Mesh>(null);

  const sx = hash3D(x, y, z, 521) > 0.5 ? 1 : -1;
  const sz = hash3D(x, y, z, 523) > 0.5 ? 1 : -1;
  const koiSeed = hash3D(x, y, z, 541);
  const hasSecondKoi = hash3D(x, y, z, 547) > 0.42;
  const curbMat = getFlatMat(theme.pondCurb, 0.88);

  useFrame(({ clock }) => {
    const t = deterministicMode ? 0 : clock.getElapsedTime();

    // Two phase-offset slow fine water ripples (strictly frozen at t=0 in deterministicMode)
    const p1 = ((t * 0.22 + x * 0.19 + z * 0.31) % 1 + 1) % 1;
    const p2 = (p1 + 0.5) % 1;
    if (ripple1Ref.current && ripple1MatRef.current) {
      const s = 0.36 + p1 * 0.78;
      ripple1Ref.current.scale.set(s, s, 1);
      ripple1MatRef.current.opacity = Math.sin(p1 * Math.PI) * 0.42;
    }
    if (ripple2Ref.current && ripple2MatRef.current) {
      const s = 0.36 + p2 * 0.78;
      ripple2Ref.current.scale.set(s, s, 1);
      ripple2MatRef.current.opacity = Math.sin(p2 * Math.PI) * 0.36;
    }

    // Deterministic closed-loop koi paths submerged just under the celadon surface
    const a1 = t * 0.42 + koiSeed * Math.PI * 2;
    if (koi1Ref.current) {
      const rx = 0.21;
      const rz = 0.16;
      const kx = Math.cos(a1) * rx;
      const kz = Math.sin(a1 * 2) * rz * 0.65;
      const dx = -Math.sin(a1) * rx;
      const dz = Math.cos(a1 * 2) * rz * 1.3;
      koi1Ref.current.position.set(kx, 0.056, kz);
      koi1Ref.current.rotation.y = Math.atan2(dx, dz);
    }
    if (tail1Ref.current) {
      tail1Ref.current.rotation.y = deterministicMode ? 0.14 : Math.sin(t * 7.5 + koiSeed * 6) * 0.32;
    }

    if (hasSecondKoi && koi2Ref.current) {
      const a2 = -t * 0.34 + koiSeed * Math.PI * 2 + 2.1;
      const rx = 0.17;
      const rz = 0.2;
      const kx = Math.cos(a2) * rx;
      const kz = Math.sin(a2) * rz;
      const dx = Math.sin(a2) * rx;
      const dz = -Math.cos(a2) * rz;
      koi2Ref.current.position.set(kx, 0.054, kz);
      koi2Ref.current.rotation.y = Math.atan2(dx, dz);
    }
    if (tail2Ref.current) {
      tail2Ref.current.rotation.y = deterministicMode ? -0.14 : Math.sin(t * 6.8 + 1.8) * 0.3;
    }
  });

  return (
    <group position={[x, y, z]}>
      {/* Dark-gray softly beveled masonry stone curb basin */}
      {POND_CURB_BARS.map((bar, i) => (
        <mesh
          key={i}
          geometry={bar.geom}
          position={bar.pos}
          castShadow
          receiveShadow
          raycast={NOOP_RAYCAST}
          material={curbMat}
        />
      ))}

      {/* Center-deep teal -> edge-shallow celadon depth-gradient pebble bed */}
      <mesh position={[0, 0.036, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <planeGeometry args={[0.85, 0.85]} />
        <meshStandardMaterial
          color={theme.isDark ? '#A5B8C8' : '#FFFFFF'}
          map={depthBedTex ?? undefined}
          roughness={0.86}
          metalness={0.05}
        />
      </mesh>
      <mesh geometry={SHARED_CLOUD_PAD_GEOM} position={[-0.18 * sx, 0.044, 0.14 * sz]} scale={[0.088, 0.028, 0.068]} raycast={NOOP_RAYCAST} material={PEBBLE_MAT} />
      <mesh geometry={SHARED_CLOUD_PAD_GEOM} position={[0.13 * sx, 0.043, -0.17 * sz]} scale={[0.07, 0.024, 0.06]} raycast={NOOP_RAYCAST} material={PEBBLE_MAT} />

      {/* Miniature Kohaku red-and-white koi fish swimming clearly beneath the translucent surface */}
      <group ref={koi1Ref} position={[0.16, 0.056, 0]}>
        <mesh scale={[0.044, 0.018, 0.105]} raycast={NOOP_RAYCAST} material={KOI_WHITE_MAT}>
          <octahedronGeometry args={[1, 0]} />
        </mesh>
        <mesh position={[0, 0.006, 0.022]} scale={[0.04, 0.018, 0.048]} raycast={NOOP_RAYCAST} material={KOI_RED_MAT}>
          <octahedronGeometry args={[1, 0]} />
        </mesh>
        <mesh ref={tail1Ref} position={[0, 0, -0.095]} scale={[0.028, 0.012, 0.044]} raycast={NOOP_RAYCAST} material={KOI_WHITE_MAT}>
          <octahedronGeometry args={[1, 0]} />
        </mesh>
      </group>
      {hasSecondKoi && (
        <group ref={koi2Ref} position={[-0.12, 0.054, 0.1]}>
          <mesh scale={[0.038, 0.016, 0.088]} raycast={NOOP_RAYCAST} material={KOI_WHITE_MAT}>
            <octahedronGeometry args={[1, 0]} />
          </mesh>
          <mesh position={[0, 0.005, 0.014]} scale={[0.034, 0.015, 0.042]} raycast={NOOP_RAYCAST} material={KOI_RED_MAT}>
            <octahedronGeometry args={[1, 0]} />
          </mesh>
          <mesh ref={tail2Ref} position={[0, 0, -0.078]} scale={[0.024, 0.01, 0.038]} raycast={NOOP_RAYCAST} material={KOI_RED_MAT}>
            <octahedronGeometry args={[1, 0]} />
          </mesh>
        </group>
      )}

      {/* Translucent shimmering celadon water surface */}
      <mesh position={[0, 0.062, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.85, 0.01, 0.85]} />
        <meshStandardMaterial
          color={theme.pondColor}
          map={waterTexture ?? undefined}
          emissive={theme.pondEmissive}
          emissiveIntensity={theme.pondEmissiveBase + 0.04}
          roughness={0.12}
          metalness={0.2}
          transparent
          opacity={0.44}
        />
      </mesh>

      {/* Dual slow expanding fine white surface ripples */}
      <mesh ref={ripple1Ref} position={[0, 0.07, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
        <ringGeometry args={[0.2, 0.23, 24]} />
        <meshBasicMaterial ref={ripple1MatRef} color={theme.pondRipple} transparent opacity={0.28} depthWrite={false} />
      </mesh>
      <mesh ref={ripple2Ref} position={[0, 0.071, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
        <ringGeometry args={[0.2, 0.228, 24]} />
        <meshBasicMaterial ref={ripple2MatRef} color={theme.pondRipple} transparent opacity={0.22} depthWrite={false} />
      </mesh>

      {/* Corner garden boulder & moss tuft perched on stone curb */}
      <mesh
        geometry={SHARED_CLOUD_PAD_GEOM}
        position={[0.35 * sx, 0.095, 0.35 * sz]}
        scale={[0.11, 0.062, 0.095]}
        rotation={[0.1, sx * 0.7, 0]}
        raycast={NOOP_RAYCAST}
        material={getFlatMat(theme.gardenStone, 0.92)}
      />
      <mesh
        geometry={SHARED_CLOUD_PAD_GEOM}
        position={[0.28 * sx, 0.088, 0.39 * sz]}
        scale={[0.072, 0.034, 0.065]}
        raycast={NOOP_RAYCAST}
        material={getFlatMat(theme.mossColor, 0.96)}
      />
    </group>
  );
}

/** Cloud-pruned Japanese black pine with ink-umber trunk and two-tone lit-top / cool-base emerald cloud pads. */
function BonsaiPine({ pos, shadowY, theme }: { pos: Coord3D; shadowY: number; theme: SceneTheme }) {
  const [x, y, z] = pos;
  const yaw = hash3D(x, y, z, 503) * Math.PI * 2;
  pineUniforms.uTopTint.value.set(theme.pineTopTint);
  pineUniforms.uBotTint.value.set(theme.pineBottomTint);
  const rockMats = [getFlatMat(theme.gardenStone, 0.92), getFlatMat(theme.mossColor, 0.96)];
  const pineMats = theme.pineColors.map((c) => getPineCanopyMat(c));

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

/** Yukimi-doro (snow-viewing stone lantern) with bright warm candlelight firebox and soft glow aura. */
function YukimiLantern({ pos, shadowY, theme }: { pos: Coord3D; shadowY: number; theme: SceneTheme }) {
  const [x, y, z] = pos;
  const rockMats = [getFlatMat(theme.gardenStone, 0.92), getFlatMat(theme.mossColor, 0.96)];
  const glowTex = getContactShadowTexture();
  const haloRef = useRef<THREE.Mesh>(null);

  useFrame(({ camera }) => {
    if (haloRef.current) {
      haloRef.current.quaternion.copy(camera.quaternion);
    }
  });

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
        <cylinderGeometry args={[0.122, 0.122, 0.16, 6]} />
        <meshStandardMaterial
          color="#FFF3C4"
          emissive="#FF8E1C"
          emissiveIntensity={theme.lanternEmissiveInt}
          roughness={0.22}
          toneMapped={false}
        />
      </mesh>
      {/* Soft warm candlelight glow billboard around firebox */}
      <mesh
        ref={haloRef}
        geometry={SHARED_UNIT_PLANE_GEOM}
        position={[0, 0.33, 0]}
        scale={[0.7, 0.7, 1]}
        raycast={NOOP_RAYCAST}
        renderOrder={6}
      >
        <meshBasicMaterial
          color={theme.isDark ? '#FFA838' : '#FF9E2C'}
          map={glowTex ?? undefined}
          transparent
          opacity={theme.isDark ? 0.68 : 0.56}
          blending={theme.isDark ? THREE.AdditiveBlending : THREE.NormalBlending}
          depthWrite={false}
          toneMapped={false}
        />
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
  deterministicMode,
  theme,
}: {
  decorations: DecorationDef[];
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
            deterministicMode={deterministicMode}
            theme={theme}
          />
        );
      })}
    </>
  );
}
