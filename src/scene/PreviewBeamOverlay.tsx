import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BeamPreviewState } from '../store/useGameStore';
import { computeBeamVisuals, NOOP_RAYCAST, type ComputedBeamVisual } from './sceneUtils';

const MAX_PREVIEW_DASHES = 180;

interface DashInstance {
  pos: [number, number, number];
  quaternion: THREE.Quaternion;
  length: number;
}

function buildPreviewDashes(visuals: ComputedBeamVisual[]): DashInstance[] {
  const dashes: DashInstance[] = [];
  const dashLen = 0.24;
  const stride = 0.42;

  for (const beam of visuals) {
    if (dashes.length >= MAX_PREVIEW_DASHES) break;
    const dir = new THREE.Vector3().subVectors(beam.end, beam.start).normalize();
    const isVert = Math.abs(dir.y) > 0.5;
    let dist = 0.14;
    while (dist < beam.length - 0.05 && dashes.length < MAX_PREVIEW_DASHES) {
      const segLen = Math.min(dashLen, beam.length - dist);
      if (segLen < 0.06) break;
      const centerDist = dist + segLen * 0.5;
      dashes.push({
        pos: [
          beam.start.x + dir.x * centerDist,
          beam.start.y + dir.y * centerDist + (isVert ? 0 : 0.04),
          beam.start.z + dir.z * centerDist,
        ],
        quaternion: beam.quaternion,
        length: segLen,
      });
      dist += stride;
    }
  }

  return dashes;
}

export function PreviewBeamOverlay({
  beamPreview,
  deterministicMode,
}: {
  beamPreview: BeamPreviewState;
  deterministicMode: boolean;
}) {
  const previewVisuals = useMemo(
    () => computeBeamVisuals(beamPreview.preview.beams),
    [beamPreview.preview.beams],
  );
  const dashes = useMemo(() => buildPreviewDashes(previewVisuals), [previewVisuals]);

  const coreInstRef = useRef<THREE.InstancedMesh>(null);
  const haloInstRef = useRef<THREE.InstancedMesh>(null);
  const ringGroupRef = useRef<THREE.Group>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => {
    const coreMesh = coreInstRef.current;
    const haloMesh = haloInstRef.current;
    if (!coreMesh || !haloMesh) return;

    coreMesh.count = dashes.length;
    haloMesh.count = dashes.length;

    for (let i = 0; i < dashes.length; i += 1) {
      const d = dashes[i]!;
      dummy.position.set(d.pos[0], d.pos[1], d.pos[2]);
      dummy.quaternion.copy(d.quaternion);
      dummy.scale.set(1, d.length, 1);
      dummy.updateMatrix();
      coreMesh.setMatrixAt(i, dummy.matrix);
      haloMesh.setMatrixAt(i, dummy.matrix);
    }

    coreMesh.instanceMatrix.needsUpdate = true;
    haloMesh.instanceMatrix.needsUpdate = true;
  }, [dashes, dummy]);

  useFrame(({ clock }) => {
    if (!ringGroupRef.current) return;
    const pulse = deterministicMode ? 1 : 1 + Math.sin(clock.getElapsedTime() * 4.5) * 0.045;
    ringGroupRef.current.children.forEach((child) => {
      child.scale.set(pulse, 1, pulse);
    });
  });

  return (
    <group name="beam-preview-overlay">
      {/* Single-draw-call cool-cyan dashed preview core */}
      <instancedMesh
        ref={coreInstRef}
        args={[undefined, undefined, MAX_PREVIEW_DASHES]}
        count={dashes.length}
        frustumCulled={false}
        raycast={NOOP_RAYCAST}
        renderOrder={8}
      >
        <cylinderGeometry args={[0.04, 0.04, 1, 8, 1, false]} />
        <meshBasicMaterial
          color="#7FE7DC"
          transparent
          opacity={0.92}
          depthWrite={false}
          toneMapped={false}
        />
      </instancedMesh>

      {/* Single-draw-call pale-gold translucent outer aura around dashes */}
      <instancedMesh
        ref={haloInstRef}
        args={[undefined, undefined, MAX_PREVIEW_DASHES]}
        count={dashes.length}
        frustumCulled={false}
        raycast={NOOP_RAYCAST}
        renderOrder={7}
      >
        <cylinderGeometry args={[0.105, 0.105, 1, 8, 1, false]} />
        <meshBasicMaterial
          color="#FFE49E"
          transparent
          opacity={0.34}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </instancedMesh>

      {/* Restrained translucent contour rings on bridges & lifts that will change state */}
      <group ref={ringGroupRef}>
        {beamPreview.preview.changedBridges.map((change) => {
          const ringColor = change.nextActive ? '#F6C667' : '#8FA4E0';
          return (
            <group
              key={`preview-bridge-${change.key}`}
              position={[change.pos[0], change.pos[1] + 1.03, change.pos[2]]}
            >
              <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={9}>
                <ringGeometry args={[0.35, 0.46, 28]} />
                <meshBasicMaterial
                  color={ringColor}
                  transparent
                  opacity={0.86}
                  depthWrite={false}
                  side={THREE.DoubleSide}
                  toneMapped={false}
                />
              </mesh>
            </group>
          );
        })}

        {beamPreview.preview.changedLifts.map((change) => {
          const ringColor = change.nextRaised ? '#F6C667' : '#8FA4E0';
          const ringY = change.pos[1] + (change.nextRaised ? 1.05 : 2.05);
          return (
            <group
              key={`preview-lift-${change.key}`}
              position={[change.pos[0], ringY, change.pos[2]]}
            >
              <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={9}>
                <ringGeometry args={[0.35, 0.47, 8]} />
                <meshBasicMaterial
                  color={ringColor}
                  transparent
                  opacity={0.9}
                  depthWrite={false}
                  side={THREE.DoubleSide}
                  toneMapped={false}
                />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
}
