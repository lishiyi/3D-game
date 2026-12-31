import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useGameStore } from '../store/useGameStore';
import { FinaleBeamPillar } from './FinaleBeamPillar';
import { FinaleTierBeamLayer } from './FinaleBeamRenderer';
import {
  FINALE_BOARD_CENTER_X,
  FINALE_BOARD_CENTER_Z,
  finaleVisualState,
} from './finaleCamera';
import {
  FINALE_LOTUS_PARAMS,
  getResolvedFinaleTrilogy,
  type FinaleTierResolved,
} from './finaleSolutions';
import { getRoundedBoxGeometry } from './roundedGeometries';
import { NOOP_RAYCAST } from './sceneUtils';

const BRICK_GEOM = getRoundedBoxGeometry(0.94, 0.88, 0.94, 0.055, 1);
const ACCENT_BRICK_GEOM = getRoundedBoxGeometry(0.84, 0.34, 0.84, 0.045, 1);
const EAVE_PLINTH_GEOM = getRoundedBoxGeometry(8.55, 0.14, 7.55, 0.055, 1);
const EAVE_TRIM_GEOM = getRoundedBoxGeometry(8.92, 0.06, 7.92, 0.024, 1);
const BASALT_PEDESTAL_GEOM = new THREE.ConeGeometry(4.9, 2.55, 8);
const LOTUS_OUTLINE_GEOM = new THREE.PlaneGeometry(11.6, 11.6);

const LOTUS_OUTLINE_VERTEX =
  'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';

/**
 * Scheme C double-layer pointed 8-petal floating glow silhouette (sharpness = 1.24).
 * Sits beneath the three lacquer beam tiers as an understated gilded lotus frame.
 */
const LOTUS_OUTLINE_FRAGMENT =
  'uniform float uOpacity,uSharpness,uTime;varying vec2 vUv;void main(){vec2 p=(vUv-.5)*2.;float r=length(p);float a=atan(p.y,p.x);float p1=pow(abs(cos(4.*a)),uSharpness);float r1=.54+.26*p1;float d1=abs(r-r1);float line1=exp(-pow(d1/.014,2.))*.92+exp(-pow(d1/.045,2.))*.28;float fill1=(1.-smoothstep(r1-.03,r1+.01,r))*smoothstep(.26,r1,r)*.12;float p2=pow(abs(cos(4.*(a+.392699))),uSharpness);float r2=.64+.28*p2;float d2=abs(r-r2);float line2=exp(-pow(d2/.013,2.))*.76+exp(-pow(d2/.048,2.))*.22;float fill2=(1.-smoothstep(r2-.03,r2+.01,r))*smoothstep(.42,r2,r)*.08;float haloRing=exp(-pow((r-.92)/.06,2.))*.16;float shimmer=.95+.05*sin(uTime*1.6+a*8.);vec3 goldOuter=vec3(.88,.64,.26);vec3 goldBright=vec3(1.,.91,.66);float stroke=clamp(line1+line2*.85,0.,1.);float soft=clamp(fill1+fill2+haloRing,0.,1.);vec3 col=mix(goldOuter,goldBright,clamp(line1*.85+line2*.65,0.,1.));float alpha=clamp(stroke*.72+soft*.52,0.,1.)*uOpacity*shimmer;if(alpha<.004)discard;gl_FragColor=vec4(col,alpha);\n#include <colorspace_fragment>\n}';

const TIER_SOLID_COLORS = ['#6E685F', '#5E686E', '#756661'] as const;
const TIER_ACCENT_COLORS = ['#C89A4B', '#4FA89E', '#C95A42'] as const;

interface FinalePagodaTierProps {
  tier: FinaleTierResolved;
  tierIndex: number;
  deterministicMode: boolean;
}

/**
 * Simplified read-only pagoda tier using batched InstancedMeshes (`raycast={NOOP_RAYCAST}`).
 * Avoids mounting 3 full DioramaBoards while smoothly fading architectural blocks
 * from solid (1.0 at 35° tower) down to ultra-faint architectural ghost (0.04 at polar = 0.02).
 */
function FinalePagodaTier({ tier, tierIndex, deterministicMode }: FinalePagodaTierProps) {
  const groupRef = useRef<THREE.Group>(null);
  const solidRef = useRef<THREE.InstancedMesh>(null);
  const accentRef = useRef<THREE.InstancedMesh>(null);

  const solidMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: TIER_SOLID_COLORS[tierIndex] ?? '#6E685F',
        roughness: 0.86,
        metalness: 0.06,
        transparent: true,
        opacity: 1,
        depthWrite: true,
      }),
    [tierIndex],
  );

  const accentMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: TIER_ACCENT_COLORS[tierIndex] ?? '#C89A4B',
        roughness: 0.62,
        metalness: 0.14,
        transparent: true,
        opacity: 1,
        depthWrite: true,
      }),
    [tierIndex],
  );

  const plinthMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#2B282A',
        roughness: 0.72,
        metalness: 0.18,
        transparent: true,
        opacity: 1,
        depthWrite: true,
      }),
    [],
  );

  const trimMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#A98344',
        roughness: 0.45,
        metalness: 0.35,
        transparent: true,
        opacity: 1,
        depthWrite: true,
      }),
    [],
  );

  useEffect(
    () => () => {
      solidMat.dispose();
      accentMat.dispose();
      plinthMat.dispose();
      trimMat.dispose();
    },
    [solidMat, accentMat, plinthMat, trimMat],
  );

  // Populate static InstancedMesh transforms once per tier
  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (solidRef.current) {
      tier.solidBrickPositions.forEach((pos, idx) => {
        dummy.position.set(
          pos[0] - FINALE_BOARD_CENTER_X,
          pos[1] + 0.44,
          pos[2] - FINALE_BOARD_CENTER_Z,
        );
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        solidRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      solidRef.current.instanceMatrix.needsUpdate = true;
    }

    if (accentRef.current) {
      tier.accentBrickPositions.forEach((pos, idx) => {
        dummy.position.set(
          pos[0] - FINALE_BOARD_CENTER_X,
          pos[1] + 0.65,
          pos[2] - FINALE_BOARD_CENTER_Z,
        );
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        accentRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      accentRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [tier]);

  useFrame(() => {
    const brickOp = finaleVisualState.brickOpacity;
    const topFactor = finaleVisualState.topFactor;
    const towerP = deterministicMode ? 1 : finaleVisualState.towerProgress;
    const allowDepthWrite = brickOp > 0.45;

    solidMat.opacity = brickOp;
    solidMat.depthWrite = allowDepthWrite;
    accentMat.opacity = brickOp * 1.15;
    accentMat.depthWrite = allowDepthWrite;
    plinthMat.opacity = brickOp * 0.9;
    plinthMat.depthWrite = allowDepthWrite;
    trimMat.opacity = brickOp * 0.95;
    trimMat.depthWrite = allowDepthWrite;

    if (groupRef.current) {
      // Smooth vertical merge during Beat 1 (`tower`), co-axial around (3.5, *, 3.0)
      const mergeOffset = (1 - towerP) * tierIndex * 1.85;
      groupRef.current.position.set(
        FINALE_BOARD_CENTER_X,
        tier.spec.yBase + mergeOffset,
        FINALE_BOARD_CENTER_Z,
      );
      // Smoothly rotate middle tier from 0° (pagoda) to +45° (locked B0 lotus) as polar rises
      groupRef.current.rotation.y = tier.spec.topRotationY * topFactor;
      groupRef.current.scale.set(tier.spec.scale, 1, tier.spec.scale);
    }
  });

  const baseRenderOrder = 10 + tierIndex * 4;

  return (
    <group
      ref={groupRef}
      name={`finale-tier-${tier.spec.id}`}
      position={[FINALE_BOARD_CENTER_X, tier.spec.yBase, FINALE_BOARD_CENTER_Z]}
      scale={[tier.spec.scale, 1, tier.spec.scale]}
    >
      {/* Architectural plinth: bottom keeps basalt inverted cone; middle/top use thin eave trays */}
      <mesh
        geometry={EAVE_PLINTH_GEOM}
        material={plinthMat}
        position={[0, -0.07, 0]}
        raycast={NOOP_RAYCAST}
        renderOrder={3}
      />
      <mesh
        geometry={EAVE_TRIM_GEOM}
        material={trimMat}
        position={[0, -0.01, 0]}
        raycast={NOOP_RAYCAST}
        renderOrder={3}
      />
      {tier.spec.hasBasaltPedestal && (
        <mesh
          geometry={BASALT_PEDESTAL_GEOM}
          material={plinthMat}
          position={[0, -1.42, 0]}
          rotation={[Math.PI, Math.PI / 8, 0]}
          raycast={NOOP_RAYCAST}
          renderOrder={2}
        />
      )}

      {/* Batched InstancedMesh solid stone tiles */}
      {tier.solidBrickPositions.length > 0 && (
        <instancedMesh
          ref={solidRef}
          args={[BRICK_GEOM, solidMat, tier.solidBrickPositions.length]}
          count={tier.solidBrickPositions.length}
          frustumCulled={false}
          raycast={NOOP_RAYCAST}
          renderOrder={4}
        />
      )}

      {/* Batched InstancedMesh bridges, lifts & blocks */}
      {tier.accentBrickPositions.length > 0 && (
        <instancedMesh
          ref={accentRef}
          args={[ACCENT_BRICK_GEOM, accentMat, tier.accentBrickPositions.length]}
          count={tier.accentBrickPositions.length}
          frustumCulled={false}
          raycast={NOOP_RAYCAST}
          renderOrder={5}
        />
      )}

      {/* Three-color lacquer optical beams + 4-fold kaleidoscope + vertical well rings */}
      <FinaleTierBeamLayer
        tier={tier}
        deterministicMode={deterministicMode}
        baseRenderOrder={baseRenderOrder}
      />
    </group>
  );
}

/**
 * Lazy-loaded Grand Finale 3-tier pagoda & 90-degree kaleidoscope lotus diorama.
 * Never mutates the camera (reads `finaleVisualState` populated solely by `CameraRig`).
 */
export function FinaleLotusScene() {
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const tiers = useMemo(() => getResolvedFinaleTrilogy(), []);
  const outlineRef = useRef<THREE.Mesh>(null);

  const outlineMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: LOTUS_OUTLINE_VERTEX,
        fragmentShader: LOTUS_OUTLINE_FRAGMENT,
        uniforms: {
          uOpacity: { value: 0 },
          uSharpness: { value: FINALE_LOTUS_PARAMS.petalSharpness },
          uTime: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => () => outlineMat.dispose(), [outlineMat]);

  useFrame(({ clock }) => {
    const t = deterministicMode ? 0 : clock.getElapsedTime();
    const topFactor = finaleVisualState.topFactor;
    const bloom = finaleVisualState.bloomProgress;
    const vis = topFactor * (0.45 + 0.55 * bloom);
    outlineMat.uniforms.uOpacity!.value = vis;
    outlineMat.uniforms.uTime!.value = t;
    if (outlineRef.current) {
      outlineRef.current.visible = vis > 0.005;
      outlineRef.current.rotation.z = deterministicMode ? 0 : t * 0.025;
    }
  });

  return (
    <group name="finale-lotus-scene">
      {/* Scheme C outer double-layer pointed 8-petal floating glow silhouette (sharpness = 1.24) */}
      <mesh
        ref={outlineRef}
        name="finale-lotus-outline"
        geometry={LOTUS_OUTLINE_GEOM}
        material={outlineMat}
        position={[FINALE_BOARD_CENTER_X, -0.35, FINALE_BOARD_CENTER_Z]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={NOOP_RAYCAST}
        renderOrder={6}
      />

      {/* Three co-axial merged pagoda tiers (levelEa bottom, levelEb mid, levelEc top) */}
      {tiers.map((tier, idx) => (
        <FinalePagodaTier
          key={tier.spec.id}
          tier={tier}
          tierIndex={idx}
          deterministicMode={deterministicMode}
        />
      ))}

      {/* Central pagoda golden axis column + top-view double-ring lotus heart seal */}
      <FinaleBeamPillar mode="pagoda" />
    </group>
  );
}
