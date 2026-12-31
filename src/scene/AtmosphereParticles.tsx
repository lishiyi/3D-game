import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isGrandFinale } from '../core/types';
import { useGameStore } from '../store/useGameStore';
import { hashInt } from './proceduralMaterials';
import { NOOP_RAYCAST } from './sceneUtils';
import type { ThemeId } from './themes';

const PARTICLE_COUNT = 28;

interface ParticleSeed {
  nx: number;
  ny: number;
  nz: number;
  phase: number;
  speed: number;
  swayRadius: number;
  swayFreq: number;
  scale: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  colorIdx: number;
}

const DAY_PALETTE = ['#FFE699', '#F4C45D', '#FFF4C8', '#EBB344'] as const;
const DUSK_PALETTE = ['#D94B38', '#C85A3B', '#E67C45', '#B53930'] as const;
const NIGHT_PALETTE = ['#E8F7FF', '#B7E6F8', '#FFFFFF', '#A2D8F0'] as const;
const FINALE_DAWN_PALETTE = ['#FFF2B8', '#FFD466', '#FFB84D', '#FFF9DC'] as const;

const MOTE_GEOM = new THREE.OctahedronGeometry(0.036, 0);

function createMapleLeafGeometry(): THREE.BufferGeometry {
  // Minimal slender 4-vertex diamond leaf silhouette (2 triangles)
  const positions = new Float32Array([
    0, 0.085, 0,
    -0.052, -0.01, 0.008,
    0, -0.075, 0,
    0.052, -0.01, -0.008,
  ]);
  const indices = [0, 1, 2, 0, 2, 3];
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

const LEAF_GEOM = createMapleLeafGeometry();

const SEEDS: readonly ParticleSeed[] = Array.from({ length: PARTICLE_COUNT }, (_, i) => {
  const b = (i + 1) * 31;
  return {
    nx: hashInt(b + 1) * 2 - 1,
    ny: hashInt(b + 2),
    nz: hashInt(b + 3) * 2 - 1,
    phase: hashInt(b + 4),
    speed: 0.065 + hashInt(b + 5) * 0.075,
    swayRadius: 0.14 + hashInt(b + 6) * 0.24,
    swayFreq: 0.75 + hashInt(b + 7) * 0.95,
    scale: 0.72 + hashInt(b + 8) * 0.56,
    spinX: 0.8 + hashInt(b + 9) * 1.1,
    spinY: 0.6 + hashInt(b + 10) * 1.2,
    spinZ: 0.5 + hashInt(b + 11) * 0.9,
    colorIdx: i % 4,
  };
});

function getThemePalette(themeId: ThemeId, finaleCelebration: boolean): readonly string[] {
  if (finaleCelebration) return FINALE_DAWN_PALETTE;
  if (themeId === 'dusk') return DUSK_PALETTE;
  if (themeId === 'night') return NIGHT_PALETTE;
  return DAY_PALETTE;
}

/**
 * Single-draw-call InstancedMesh themed atmosphere particles (28 instances):
 * - day: gently rising warm-gold dust motes
 * - dusk: diagonally drifting tumbling red maple leaves
 * - night: softly falling luminous frost-snow particles
 * - L26 finale win: celebratory rising gilded dawn dust motes (zero extra draw calls)
 * Strictly frozen at t = 0 in deterministicMode (?testMode=1).
 */
export function AtmosphereParticles() {
  const gridSize = useGameStore((s) => s.level.gridSize);
  const isGrandFinaleLevel = useGameStore((s) => isGrandFinale(s.level));
  const isWon = useGameStore((s) => s.state.isWon);
  const finalePhase = useGameStore((s) => s.finalePhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const themeId = useGameStore((s) => s.theme);

  const finaleCelebration =
    ((isGrandFinaleLevel && isWon) || finalePhase !== 'idle') && !deterministicMode;
  const [gx, gy, gz] = gridSize;
  const centerX = (gx - 1) / 2;
  const centerZ = (gz - 1) / 2;
  const spanX = gx * 0.62 + 0.9;
  const spanZ = gz * 0.62 + 0.9;
  const minY = 0.45;
  const heightSpan = Math.max(2.6, gy + 2.0);

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const geometry = !finaleCelebration && themeId === 'dusk' ? LEAF_GEOM : MOTE_GEOM;

  // Apply deterministic per-instance palette colors whenever theme or finale celebration changes
  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const palette = getThemePalette(themeId, finaleCelebration);
    const col = new THREE.Color();
    for (let i = 0; i < PARTICLE_COUNT; i += 1) {
      col.set(palette[SEEDS[i]!.colorIdx]!);
      mesh.setColorAt(i, col);
    }
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
  }, [themeId, finaleCelebration]);

  useFrame(({ clock }) => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const reducedMotion =
      finalePhase !== 'idle' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = deterministicMode || reducedMotion ? 0 : clock.getElapsedTime();

    for (let i = 0; i < PARTICLE_COUNT; i += 1) {
      const p = SEEDS[i]!;
      const speedMul = finaleCelebration ? 1.48 : 1.0;
      const cycle = ((p.phase + t * p.speed * speedMul) % 1 + 1) % 1;
      const envelope = Math.sin(cycle * Math.PI);
      const swayPhase = t * p.swayFreq + p.phase * Math.PI * 2;

      let x = centerX + p.nx * spanX;
      let y = minY + p.ny * heightSpan;
      let z = centerZ + p.nz * spanZ;
      let scale = p.scale * (0.28 + 0.72 * envelope);

      if (finaleCelebration) {
        // Celebratory gilded dawn motes rising gracefully around the 3-tier golden lattice
        const swirl = swayPhase * 1.25;
        x += Math.cos(swirl) * p.swayRadius * 1.3;
        y = minY + cycle * (heightSpan + 0.8);
        z += Math.sin(swirl) * p.swayRadius * 1.3;
        dummy.rotation.set(swirl * 0.5, swirl * 0.8, swirl * 0.35);
        scale *= 1.26;
      } else if (themeId === 'day') {
        // Warm-gold dust motes slowly rising with subtle circular float
        x += Math.cos(swayPhase) * p.swayRadius;
        y = minY + cycle * heightSpan;
        z += Math.sin(swayPhase) * p.swayRadius;
        dummy.rotation.set(swayPhase * 0.4, swayPhase * 0.65, 0);
      } else if (themeId === 'dusk') {
        // Sparse red maple leaves drifting diagonally with graceful 3D flutter
        const drift = cycle - 0.5;
        x += drift * 2.1 + Math.sin(swayPhase) * p.swayRadius * 1.1;
        y = minY + (1 - cycle) * heightSpan;
        z += drift * 1.35 + Math.cos(swayPhase * 0.85) * p.swayRadius;
        dummy.rotation.set(
          Math.sin(t * p.spinX + p.phase * 6.28) * 0.85,
          t * p.spinY + p.phase * 6.28,
          Math.cos(t * p.spinZ + p.phase * 6.28) * 0.65,
        );
        scale *= 1.05;
      } else {
        // Luminous frost-snow particles falling softly under moonlight
        x += Math.sin(swayPhase) * p.swayRadius * 0.85;
        y = minY + (1 - cycle) * heightSpan;
        z += Math.cos(swayPhase * 0.9) * p.swayRadius * 0.85;
        dummy.rotation.set(swayPhase * 0.3, swayPhase * 0.5, swayPhase * 0.25);
        scale *= 0.92;
      }

      dummy.position.set(x, y, z);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
  });

  const isNight = themeId === 'night';
  const isDusk = themeId === 'dusk' && !finaleCelebration;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, undefined, PARTICLE_COUNT]}
      count={PARTICLE_COUNT}
      frustumCulled={false}
      raycast={NOOP_RAYCAST}
      renderOrder={7}
      name="atmosphere-particles"
    >
      <meshBasicMaterial
        color="#FFFFFF"
        transparent
        opacity={finaleCelebration ? 0.9 : isDusk ? 0.88 : isNight ? 0.84 : 0.76}
        depthWrite={false}
        side={isDusk ? THREE.DoubleSide : THREE.FrontSide}
        blending={finaleCelebration || isNight ? THREE.AdditiveBlending : THREE.NormalBlending}
        toneMapped={false}
      />
    </instancedMesh>
  );
}
