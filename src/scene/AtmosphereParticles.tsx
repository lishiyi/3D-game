import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DIR_VECTORS } from '../core/grid';
import type { BeamSegment } from '../core/types';
import { useGameStore } from '../store/useGameStore';
import { NOOP_RAYCAST } from './sceneUtils';
import { getSceneTheme } from './themes';

const MAX_PARTICLES = 96;

interface DustMoteSeed {
  baseX: number;
  baseY: number;
  baseZ: number;
  riseHeight: number;
  swayRadius: number;
  swayFreq: number;
  phase: number;
  speed: number;
  baseScale: number;
}

function hash01(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function buildDustSeeds(beams: BeamSegment[]): DustMoteSeed[] {
  const seeds: DustMoteSeed[] = [];
  const seenImpactKeys = new Set<string>();

  beams.forEach((seg, segIdx) => {
    if (seg.cells.length === 0 || seeds.length >= MAX_PARTICLES) return;

    const [dx, , dz] = DIR_VECTORS[seg.dir];
    const startX = seg.from[0] + dx * 0.12;
    const startY = seg.from[1] + 0.5;
    const startZ = seg.from[2] + dz * 0.12;

    let endX = seg.to[0];
    const endY = seg.to[1] + 0.5;
    let endZ = seg.to[2];
    if (seg.terminatedBy === 'bounds') {
      endX += dx * 0.5;
      endZ += dz * 0.5;
    } else if (seg.terminatedBy === 'block') {
      endX -= dx * 0.48;
      endZ -= dz * 0.48;
    }

    // 1. Floating warm-gold motes clustered around prism / splitter / block impact points
    const isImpact =
      seg.terminatedBy === 'prism' ||
      seg.terminatedBy === 'splitter' ||
      seg.terminatedBy === 'block';
    if (isImpact) {
      const impactKey = `${seg.to[0]},${seg.to[1]},${seg.to[2]},${seg.terminatedBy}`;
      if (!seenImpactKeys.has(impactKey)) {
        seenImpactKeys.add(impactKey);
        const count = seg.terminatedBy === 'block' ? 4 : 6;
        for (let i = 0; i < count && seeds.length < MAX_PARTICLES; i += 1) {
          const baseSeed = (segIdx + 1) * 101 + i * 17 + seg.to[0] * 13 + seg.to[2] * 29;
          const angle = hash01(baseSeed + 1) * Math.PI * 2;
          const radius = 0.08 + hash01(baseSeed + 2) * 0.24;
          seeds.push({
            baseX: endX + Math.cos(angle) * radius,
            baseY: endY + (hash01(baseSeed + 3) - 0.35) * 0.22,
            baseZ: endZ + Math.sin(angle) * radius,
            riseHeight: 0.28 + hash01(baseSeed + 4) * 0.24,
            swayRadius: 0.03 + hash01(baseSeed + 5) * 0.045,
            swayFreq: 1.1 + hash01(baseSeed + 6) * 1.1,
            phase: hash01(baseSeed + 7),
            speed: 0.22 + hash01(baseSeed + 8) * 0.18,
            baseScale: 0.85 + hash01(baseSeed + 9) * 0.55,
          });
        }
      }
    }

    // 2. Sparse gentle motes drifting above each beam path
    const segLen = Math.hypot(endX - startX, endZ - startZ);
    const pathMotes = Math.min(8, Math.max(1, Math.floor(segLen * 1.6)));
    for (let i = 0; i < pathMotes && seeds.length < MAX_PARTICLES; i += 1) {
      const baseSeed = (segIdx + 1) * 313 + i * 23 + seg.from[0] * 7 + seg.from[2] * 19;
      const frac = (i + 0.3 + hash01(baseSeed + 1) * 0.4) / pathMotes;
      const lateral = (hash01(baseSeed + 2) - 0.5) * 0.26;
      const perpX = -dz;
      const perpZ = dx;
      seeds.push({
        baseX: startX + (endX - startX) * frac + perpX * lateral,
        baseY: startY + 0.06 + hash01(baseSeed + 3) * 0.16,
        baseZ: startZ + (endZ - startZ) * frac + perpZ * lateral,
        riseHeight: 0.22 + hash01(baseSeed + 4) * 0.18,
        swayRadius: 0.025 + hash01(baseSeed + 5) * 0.035,
        swayFreq: 0.9 + hash01(baseSeed + 6) * 0.9,
        phase: hash01(baseSeed + 7),
        speed: 0.16 + hash01(baseSeed + 8) * 0.14,
        baseScale: 0.65 + hash01(baseSeed + 9) * 0.45,
      });
    }
  });

  return seeds;
}

/**
 * Single-draw-call InstancedMesh warm-gold floating dust motes at beam refraction points
 * and along sunlit beam corridors. Strictly frozen at t = 0 in deterministicMode (?testMode=1).
 */
export function AtmosphereParticles() {
  const world = useGameStore((s) => s.world);
  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const themeId = useGameStore((s) => s.theme);
  const theme = getSceneTheme(themeId);

  const displayWorld = visualPhase === 'walk' && activeAnimation ? activeAnimation.preWorld : world;
  const seeds = useMemo(() => buildDustSeeds(displayWorld.beams), [displayWorld.beams]);

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock }) => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const t = deterministicMode ? 0 : clock.getElapsedTime();
    const count = seeds.length;
    mesh.count = count;

    for (let i = 0; i < count; i += 1) {
      const p = seeds[i]!;
      const cycle = (p.phase + t * p.speed) % 1;
      const envelope = Math.sin(cycle * Math.PI);
      const scale = p.baseScale * (0.25 + 0.75 * envelope);

      const angle = t * p.swayFreq + p.phase * Math.PI * 2;
      dummy.position.set(
        p.baseX + Math.cos(angle) * p.swayRadius,
        p.baseY + cycle * p.riseHeight,
        p.baseZ + Math.sin(angle) * p.swayRadius,
      );
      dummy.rotation.set(angle * 0.5, angle * 0.7, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, MAX_PARTICLES]}
      count={seeds.length}
      frustumCulled={false}
      raycast={NOOP_RAYCAST}
      renderOrder={7}
      name="atmosphere-particles"
    >
      <octahedronGeometry args={[0.028, 0]} />
      <meshBasicMaterial
        color={theme.dustColor}
        transparent
        opacity={theme.dustOpacity}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </instancedMesh>
  );
}
