import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isGrandFinale } from '../core/types';
import { useGameStore } from '../store/useGameStore';
import { NOOP_RAYCAST } from './sceneUtils';

export const FINALE_PILLAR_RISE_SEC = 1.15;

const PILLAR_CORE_GEOM = new THREE.CylinderGeometry(0.16, 0.24, 1, 20, 1, true);
const PILLAR_HALO_GEOM = new THREE.CylinderGeometry(0.42, 0.56, 1, 24, 1, true);
const PILLAR_BASE_RING_GEOM = new THREE.RingGeometry(0.28, 0.78, 32);

const PILLAR_VERTEX_SHADER =
  'varying vec2 vUv;varying vec3 vN;void main(){vUv=uv;vN=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';

const PILLAR_FRAGMENT_SHADER =
  'uniform float uTime,uProgress,uOpacity;uniform vec3 uBottomCol,uTopCol;varying vec2 vUv;varying vec3 vN;void main(){float f=clamp(abs(normalize(vN).z),0.,1.);float rim=pow(f,1.35);float riseMask=1.-smoothstep(max(.001,uProgress-.16),max(.002,uProgress),vUv.y);float baseFade=smoothstep(0.,.09,vUv.y);float topFade=1.-smoothstep(.62,1.,vUv.y);float shimmer=.88+.12*sin(vUv.y*14.-uTime*3.2+vUv.x*6.28318);vec3 col=mix(uBottomCol,uTopCol,smoothstep(.08,.88,vUv.y));float alpha=rim*riseMask*baseFade*topFade*shimmer*uOpacity;gl_FragColor=vec4(col,clamp(alpha,0.,1.));\n#include <colorspace_fragment>\n}';

/**
 * Lightweight procedural golden light pillar anchored at the diorama geometric center
 * (3.5, *, 3.0 for 8x4x7 boards). Renders strictly after clearing Finale Act 1 or Act 2
 * in Phase A so it never obstructs puzzle solving. All meshes use NOOP_RAYCAST.
 */
export function FinaleBeamPillar() {
  const level = useGameStore((s) => s.level);
  const isWon = useGameStore((s) => s.state.isWon);
  const deterministicMode = useGameStore((s) => s.deterministicMode);

  const shouldShow = Boolean(level.isFinale) && !isGrandFinale(level) && isWon;
  const isSecondAct = level.finaleAct === 2;
  const [gx, , gz] = level.gridSize;
  const centerX = (gx - 1) / 2;
  const centerZ = (gz - 1) / 2;
  const pillarHeight = isSecondAct ? 9.2 : 7.6;

  const progressRef = useRef(0);
  const ringRef = useRef<THREE.Mesh>(null);
  const ringMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const coreMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PILLAR_VERTEX_SHADER,
        fragmentShader: PILLAR_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uProgress: { value: 0 },
          uOpacity: { value: 0.92 },
          uBottomCol: { value: new THREE.Color('#FFF5D4') },
          uTopCol: { value: new THREE.Color('#F6C458') },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    [],
  );

  const haloMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PILLAR_VERTEX_SHADER,
        fragmentShader: PILLAR_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uProgress: { value: 0 },
          uOpacity: { value: 0.42 },
          uBottomCol: { value: new THREE.Color('#E8A63C') },
          uTopCol: { value: new THREE.Color('#FFE296') },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => {
    // Act 2 continues upward with a slightly more luminous golden-jade apex accent
    (coreMat.uniforms.uTopCol!.value as THREE.Color).set(isSecondAct ? '#FFF0BA' : '#F6C458');
    (haloMat.uniforms.uTopCol!.value as THREE.Color).set(isSecondAct ? '#B9F0E2' : '#FFE296');
  }, [coreMat, haloMat, isSecondAct]);

  useEffect(() => {
    if (!shouldShow) {
      progressRef.current = 0;
      coreMat.uniforms.uProgress!.value = 0;
      haloMat.uniforms.uProgress!.value = 0;
      return;
    }
    if (deterministicMode) {
      progressRef.current = 1;
      coreMat.uniforms.uProgress!.value = 1;
      haloMat.uniforms.uProgress!.value = 1;
      coreMat.uniforms.uTime!.value = 0;
      haloMat.uniforms.uTime!.value = 0;
    } else {
      progressRef.current = 0;
    }
  }, [shouldShow, deterministicMode, level.id, coreMat, haloMat]);

  useEffect(
    () => () => {
      coreMat.dispose();
      haloMat.dispose();
    },
    [coreMat, haloMat],
  );

  useFrame(({ clock }, delta) => {
    if (!shouldShow) return;
    if (deterministicMode) {
      coreMat.uniforms.uProgress!.value = 1;
      haloMat.uniforms.uProgress!.value = 1;
      coreMat.uniforms.uTime!.value = 0;
      haloMat.uniforms.uTime!.value = 0;
      if (ringRef.current) ringRef.current.scale.setScalar(1);
      if (ringMatRef.current) ringMatRef.current.opacity = 0.55;
      return;
    }

    const clampedDelta = Math.min(delta, 0.05);
    const nextProgress = Math.min(1, progressRef.current + clampedDelta / FINALE_PILLAR_RISE_SEC);
    progressRef.current = nextProgress;
    const eased = 1 - Math.pow(1 - nextProgress, 3);
    const t = clock.getElapsedTime();

    coreMat.uniforms.uProgress!.value = eased;
    haloMat.uniforms.uProgress!.value = eased;
    coreMat.uniforms.uTime!.value = t;
    haloMat.uniforms.uTime!.value = t;

    const pulse = 1 + Math.sin(t * 2.4) * 0.06;
    if (ringRef.current) {
      ringRef.current.scale.setScalar((0.45 + 0.55 * eased) * pulse);
    }
    if (ringMatRef.current) {
      ringMatRef.current.opacity = 0.52 * eased;
    }
  });

  if (!shouldShow) return null;

  return (
    <group name="finale-beam-pillar" position={[centerX, 0.12, centerZ]}>
      <mesh
        geometry={PILLAR_CORE_GEOM}
        material={coreMat}
        position={[0, pillarHeight / 2, 0]}
        scale={[1, pillarHeight, 1]}
        raycast={NOOP_RAYCAST}
        renderOrder={12}
      />
      <mesh
        geometry={PILLAR_HALO_GEOM}
        material={haloMat}
        position={[0, pillarHeight / 2, 0]}
        scale={[1, pillarHeight, 1]}
        raycast={NOOP_RAYCAST}
        renderOrder={11}
      />
      <mesh
        ref={ringRef}
        geometry={PILLAR_BASE_RING_GEOM}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.06, 0]}
        raycast={NOOP_RAYCAST}
        renderOrder={10}
      >
        <meshBasicMaterial
          ref={ringMatRef}
          color="#FFD87A"
          transparent
          opacity={0.55}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}
