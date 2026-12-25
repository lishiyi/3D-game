import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DIR_VECTORS } from '../core/grid';
import type { BeamSegment } from '../core/types';
import { useGameStore } from '../store/useGameStore';
import { NOOP_RAYCAST } from './sceneUtils';

interface ComputedBeamVisual {
  key: string;
  midpoint: [number, number, number];
  length: number;
  quaternion: THREE.Quaternion;
  endPoint: [number, number, number];
  showEndGlow: boolean;
  isPrismHit: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

function computeBeamVisuals(beams: BeamSegment[]): ComputedBeamVisual[] {
  const result: ComputedBeamVisual[] = [];

  beams.forEach((seg, idx) => {
    if (seg.cells.length === 0) return;

    const [dx, , dz] = DIR_VECTORS[seg.dir];
    const start = new THREE.Vector3(seg.from[0], seg.from[1] + 0.5, seg.from[2]);
    // Offset slightly forward from emitter/prism center so beam exits cleanly
    start.x += dx * 0.12;
    start.z += dz * 0.12;

    const end = new THREE.Vector3(seg.to[0], seg.to[1] + 0.5, seg.to[2]);
    if (seg.terminatedBy === 'bounds') {
      end.x += dx * 0.5;
      end.z += dz * 0.5;
    } else if (seg.terminatedBy === 'block') {
      end.x -= dx * 0.48;
      end.z -= dz * 0.48;
    }

    const diff = new THREE.Vector3().subVectors(end, start);
    const length = diff.length();
    if (length < 0.01) return;

    const dirVec = diff.clone().normalize();
    const quaternion = new THREE.Quaternion().setFromUnitVectors(UP, dirVec);
    const midpoint = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);

    result.push({
      key: `${idx}-${seg.from.join(',')}-${seg.to.join(',')}-${seg.dir}`,
      midpoint: [midpoint.x, midpoint.y, midpoint.z],
      length,
      quaternion,
      endPoint: [end.x, end.y, end.z],
      showEndGlow:
        seg.terminatedBy === 'prism' ||
        seg.terminatedBy === 'splitter' ||
        seg.terminatedBy === 'block',
      isPrismHit: seg.terminatedBy === 'prism' || seg.terminatedBy === 'splitter',
    });
  });

  return result;
}

export function BeamRenderer() {
  const world = useGameStore((s) => s.world);
  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);

  const displayWorld = visualPhase === 'walk' && activeAnimation ? activeAnimation.preWorld : world;

  const visuals = useMemo(() => computeBeamVisuals(displayWorld.beams), [displayWorld.beams]);
  const outerMatRef = useRef<THREE.MeshBasicMaterial>(null);

  useFrame(({ clock }) => {
    if (!outerMatRef.current) return;
    if (deterministicMode) {
      outerMatRef.current.opacity = 0.34;
    } else {
      outerMatRef.current.opacity = 0.31 + Math.sin(clock.getElapsedTime() * 3.2) * 0.05;
    }
  });

  return (
    <group name="beam-renderer">
      {visuals.map((beam) => (
        <group key={beam.key}>
          {/* Inner high-brightness beam core */}
          <mesh
            position={beam.midpoint}
            quaternion={beam.quaternion}
            raycast={NOOP_RAYCAST}
            renderOrder={4}
          >
            <cylinderGeometry args={[0.055, 0.055, beam.length, 10, 1, false]} />
            <meshBasicMaterial color="#FFF7DB" toneMapped={false} />
          </mesh>

          {/* Outer warm golden translucent halo */}
          <mesh
            position={beam.midpoint}
            quaternion={beam.quaternion}
            raycast={NOOP_RAYCAST}
            renderOrder={5}
          >
            <cylinderGeometry args={[0.145, 0.145, beam.length, 12, 1, false]} />
            <meshBasicMaterial
              ref={outerMatRef}
              color="#F6C667"
              transparent
              opacity={0.34}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
            />
          </mesh>

          {/* Refraction or block-stop impact glow */}
          {beam.showEndGlow && (
            <group position={beam.endPoint}>
              <mesh raycast={NOOP_RAYCAST} renderOrder={5}>
                <sphereGeometry args={[beam.isPrismHit ? 0.13 : 0.11, 12, 12]} />
                <meshBasicMaterial color="#FFF6D1" toneMapped={false} />
              </mesh>
              <mesh raycast={NOOP_RAYCAST} renderOrder={6}>
                <sphereGeometry args={[beam.isPrismHit ? 0.24 : 0.19, 12, 12]} />
                <meshBasicMaterial
                  color="#F6C667"
                  transparent
                  opacity={0.38}
                  depthWrite={false}
                  blending={THREE.AdditiveBlending}
                  toneMapped={false}
                />
              </mesh>
            </group>
          )}
        </group>
      ))}
    </group>
  );
}
