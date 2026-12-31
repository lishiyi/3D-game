import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isGrandFinale } from '../core/types';
import { useGameStore } from '../store/useGameStore';
import {
  FINALE_BOARD_CENTER_X,
  FINALE_BOARD_CENTER_Z,
  finaleVisualState,
} from './finaleCamera';
import { NOOP_RAYCAST } from './sceneUtils';

export const FINALE_PILLAR_RISE_SEC = 1.15;

const PILLAR_CORE_GEOM = new THREE.CylinderGeometry(0.16, 0.24, 1, 20, 1, true);
const PILLAR_HALO_GEOM = new THREE.CylinderGeometry(0.42, 0.56, 1, 24, 1, true);
const PILLAR_BASE_RING_GEOM = new THREE.RingGeometry(0.28, 0.78, 32);
const LOTUS_HEART_SEAL_GEOM = new THREE.PlaneGeometry(1.48, 1.48);

const PILLAR_VERTEX_SHADER =
  'varying vec2 vUv;varying vec3 vN;void main(){vUv=uv;vN=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';

const PILLAR_FRAGMENT_SHADER =
  'uniform float uTime,uProgress,uOpacity;uniform vec3 uBottomCol,uTopCol;varying vec2 vUv;varying vec3 vN;void main(){float f=clamp(abs(normalize(vN).z),0.,1.);float rim=pow(f,1.35);float riseMask=1.-smoothstep(max(.001,uProgress-.16),max(.002,uProgress),vUv.y);float baseFade=smoothstep(0.,.09,vUv.y);float topFade=1.-smoothstep(.62,1.,vUv.y);float shimmer=.88+.12*sin(vUv.y*14.-uTime*3.2+vUv.x*6.28318);vec3 col=mix(uBottomCol,uTopCol,smoothstep(.08,.88,vUv.y));float alpha=rim*riseMask*baseFade*topFade*shimmer*uOpacity;gl_FragColor=vec4(col,clamp(alpha,0.,1.));\n#include <colorspace_fragment>\n}';

const HEART_SEAL_VERTEX_SHADER =
  'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';

/**
 * Top-view double-ring lotus heart seal (中轴金柱顶视双环莲心印) rendered in NormalBlending:
 * dark indigo lacquer center backing + warm amber-gold concentric double rings + 8-fold inner stamen ticks + central gold pearl.
 */
const HEART_SEAL_FRAGMENT_SHADER =
  'uniform float uOpacity,uTime;varying vec2 vUv;void main(){vec2 p=(vUv-.5)*2.;float r=length(p);float a=atan(p.y,p.x);float disc=1.-smoothstep(.76,.94,r);float outerRim=exp(-pow((r-.78)/.048,2.));float outerCore=exp(-pow((r-.78)/.021,2.));float innerRim=exp(-pow((r-.48)/.042,2.));float innerCore=exp(-pow((r-.48)/.018,2.));float pearl=1.-smoothstep(.12,.22,r);float pet8=pow(abs(cos(4.*a)),6.)*smoothstep(.24,.34,r)*(1.-smoothstep(.66,.74,r));float pulse=.94+.06*sin(uTime*2.1);vec3 bg=vec3(.045,.068,.135);vec3 rimCol=vec3(.43,.20,.02);vec3 haloCol=vec3(.96,.64,.125);vec3 coreCol=vec3(1.,.945,.74);vec3 col=bg;float ringMask=clamp(outerRim+innerRim+pet8*.65,0.,1.);col=mix(col,rimCol,ringMask*.85);col=mix(col,haloCol,clamp(outerRim*.9+innerRim*.92+pet8*.55,0.,1.));col=mix(col,coreCol,clamp(outerCore*1.05+innerCore*1.05+pearl*.96,0.,1.));float alpha=clamp(disc*.82+outerRim*.95+innerRim*.95+pearl*.95,0.,1.)*uOpacity*pulse;if(alpha<.004)discard;gl_FragColor=vec4(col,alpha);\n#include <colorspace_fragment>\n}';

/**
 * Lightweight procedural golden light pillar anchored at the diorama geometric center
 * (3.5, *, 3.0 for 8x4x7 boards).
 * - `mode="act"` (default): single-tier pillar rising after clearing Finale Act 1 or Act 2.
 * - `mode="pagoda"`: full 3-tier axis pillar for Grand Finale merged pagoda, smoothly
 *   revealing the top-view double-ring lotus heart seal (中轴金柱顶视双环莲心印) at polar -> 0.02.
 */
export function FinaleBeamPillar({ mode = 'act' }: { mode?: 'act' | 'pagoda' }) {
  const level = useGameStore((s) => s.level);
  const isWon = useGameStore((s) => s.state.isWon);
  const deterministicMode = useGameStore((s) => s.deterministicMode);

  const isPagoda = mode === 'pagoda';
  const shouldShow = isPagoda || (Boolean(level.isFinale) && !isGrandFinale(level) && isWon);
  const isSecondAct = !isPagoda && level.finaleAct === 2;
  const [gx, , gz] = level.gridSize;
  const centerX = isPagoda ? FINALE_BOARD_CENTER_X : (gx - 1) / 2;
  const centerZ = isPagoda ? FINALE_BOARD_CENTER_Z : (gz - 1) / 2;
  const pillarHeight = isPagoda ? 13.4 : isSecondAct ? 9.2 : 7.6;

  const progressRef = useRef(0);
  const ringRef = useRef<THREE.Mesh>(null);
  const ringMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const heartSealRef = useRef<THREE.Mesh>(null);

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

  const heartSealMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: HEART_SEAL_VERTEX_SHADER,
        fragmentShader: HEART_SEAL_FRAGMENT_SHADER,
        uniforms: {
          uOpacity: { value: 0 },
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

  useEffect(() => {
    (coreMat.uniforms.uTopCol!.value as THREE.Color).set(
      isPagoda ? '#FFF1BD' : isSecondAct ? '#FFF0BA' : '#F6C458',
    );
    (haloMat.uniforms.uTopCol!.value as THREE.Color).set(
      isPagoda ? '#F5A320' : isSecondAct ? '#B9F0E2' : '#FFE296',
    );
  }, [coreMat, haloMat, isSecondAct, isPagoda]);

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
      progressRef.current = isPagoda ? 0.25 : 0;
    }
  }, [shouldShow, deterministicMode, level.id, coreMat, haloMat, isPagoda]);

  useEffect(
    () => () => {
      coreMat.dispose();
      haloMat.dispose();
      heartSealMat.dispose();
    },
    [coreMat, haloMat, heartSealMat],
  );

  useFrame(({ clock }, delta) => {
    if (!shouldShow) return;
    const t = deterministicMode ? 0 : clock.getElapsedTime();

    if (isPagoda) {
      const topFactor = finaleVisualState.topFactor;
      const towerP = deterministicMode ? 1 : Math.max(0.25, finaleVisualState.towerProgress);
      // Soften vertical additive column as camera ascends to 90° to prevent center whiteout
      const columnAtten = 1 - topFactor * 0.78;
      coreMat.uniforms.uProgress!.value = towerP;
      haloMat.uniforms.uProgress!.value = towerP;
      coreMat.uniforms.uOpacity!.value = 0.88 * columnAtten;
      haloMat.uniforms.uOpacity!.value = 0.38 * columnAtten;
      coreMat.uniforms.uTime!.value = t;
      haloMat.uniforms.uTime!.value = t;

      if (ringRef.current) {
        const pulse = deterministicMode ? 1 : 1 + Math.sin(t * 2.2) * 0.05;
        ringRef.current.scale.setScalar((0.55 + 0.45 * towerP) * pulse);
      }
      if (ringMatRef.current) {
        ringMatRef.current.opacity = 0.48 * towerP * (1 - topFactor * 0.85);
      }

      // Top-down double-ring lotus heart seal (中轴金柱顶视双环莲心印) fades in smoothly at top view
      const sealVis = Math.max(0, Math.min(1, (topFactor - 0.12) / 0.72));
      heartSealMat.uniforms.uOpacity!.value = sealVis;
      heartSealMat.uniforms.uTime!.value = t;
      if (heartSealRef.current) {
        heartSealRef.current.visible = sealVis > 0.01;
      }
      return;
    }

    if (deterministicMode) {
      coreMat.uniforms.uProgress!.value = 1;
      haloMat.uniforms.uProgress!.value = 1;
      coreMat.uniforms.uOpacity!.value = 0.92;
      haloMat.uniforms.uOpacity!.value = 0.42;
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

    coreMat.uniforms.uProgress!.value = eased;
    haloMat.uniforms.uProgress!.value = eased;
    coreMat.uniforms.uOpacity!.value = 0.92;
    haloMat.uniforms.uOpacity!.value = 0.42;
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
    <group name={isPagoda ? 'finale-pagoda-pillar' : 'finale-beam-pillar'} position={[centerX, 0.12, centerZ]}>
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
      {isPagoda && (
        <mesh
          ref={heartSealRef}
          name="finale-lotus-heart-seal"
          geometry={LOTUS_HEART_SEAL_GEOM}
          material={heartSealMat}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 11.4, 0]}
          raycast={NOOP_RAYCAST}
          renderOrder={24}
        />
      )}
    </group>
  );
}
