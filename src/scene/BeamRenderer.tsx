import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DIR_VECTORS } from '../core/grid';
import type { BeamSegment } from '../core/types';
import { useGameStore, type BeamPreviewState } from '../store/useGameStore';
import { NOOP_RAYCAST } from './sceneUtils';
import { getSceneTheme } from './themes';

interface ComputedBeamVisual {
  key: string;
  start: THREE.Vector3;
  end: THREE.Vector3;
  midpoint: [number, number, number];
  length: number;
  quaternion: THREE.Quaternion;
  endPoint: [number, number, number];
  showEndGlow: boolean;
  isPrismHit: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const MAX_PREVIEW_DASHES = 180;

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
      start,
      end,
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
    let dist = 0.14;
    while (dist < beam.length - 0.05 && dashes.length < MAX_PREVIEW_DASHES) {
      const segLen = Math.min(dashLen, beam.length - dist);
      if (segLen < 0.06) break;
      const centerDist = dist + segLen * 0.5;
      dashes.push({
        pos: [
          beam.start.x + dir.x * centerDist,
          beam.start.y + 0.04,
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

function PreviewBeamOverlay({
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

export function BeamRenderer() {
  const world = useGameStore((s) => s.world);
  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const beamPreview = useGameStore((s) => s.beamPreview);
  const themeId = useGameStore((s) => s.theme);
  const theme = getSceneTheme(themeId);

  const displayWorld = visualPhase === 'walk' && activeAnimation ? activeAnimation.preWorld : world;

  const visuals = useMemo(() => computeBeamVisuals(displayWorld.beams), [displayWorld.beams]);
  const outerMatRef = useRef<THREE.MeshBasicMaterial>(null);

  useFrame(({ clock }) => {
    if (!outerMatRef.current) return;
    if (deterministicMode) {
      outerMatRef.current.opacity = theme.beamHaloOpacity;
    } else {
      outerMatRef.current.opacity =
        Math.max(0.2, theme.beamHaloOpacity - 0.03) + Math.sin(clock.getElapsedTime() * 3.2) * 0.05;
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
            <meshBasicMaterial color={theme.beamCore} toneMapped={false} />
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
              color={theme.beamHalo}
              transparent
              opacity={theme.beamHaloOpacity}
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
                <meshBasicMaterial color={theme.beamEndCore} toneMapped={false} />
              </mesh>
              <mesh raycast={NOOP_RAYCAST} renderOrder={6}>
                <sphereGeometry args={[beam.isPrismHit ? 0.24 : 0.19, 12, 12]} />
                <meshBasicMaterial
                  color={theme.beamEndHalo}
                  transparent
                  opacity={theme.beamEndHaloOpacity}
                  depthWrite={false}
                  blending={THREE.AdditiveBlending}
                  toneMapped={false}
                />
              </mesh>
            </group>
          )}
        </group>
      ))}

      {beamPreview && (
        <PreviewBeamOverlay beamPreview={beamPreview} deterministicMode={deterministicMode} />
      )}
    </group>
  );
}
