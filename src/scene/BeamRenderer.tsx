import { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DIR_VECTORS } from '../core/grid';
import type { EmitterDef } from '../core/types';
import { useGameStore } from '../store/useGameStore';
import { getOpticalFlareTexture, SHARED_UNIT_PLANE_GEOM } from './proceduralMaterials';
import { computeBeamVisuals, NOOP_RAYCAST, type ComputedBeamVisual } from './sceneUtils';
import { getSceneTheme, type SceneTheme } from './themes';

const LazyPreviewBeamOverlay = lazy(() =>
  import('./PreviewBeamOverlay').then((mod) => ({ default: mod.PreviewBeamOverlay })),
);

interface OpticalFlareNode {
  key: string;
  pos: [number, number, number];
  kind: 'emitter' | 'refract' | 'block';
  phase: number;
}

const SHARED_BEAM_CYL_GEOM = new THREE.CylinderGeometry(0.19, 0.19, 1, 16, 1, true);

const BEAM_VERTEX_SHADER = 'varying vec2 vUv;varying vec3 vN;void main(){vUv=uv;vN=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';

const BEAM_FRAGMENT_SHADER = 'uniform float uTime,uLength,uIsDark;uniform vec3 uCoreColor,uHaloColor,uOutlineColor,uCyanColor;varying vec2 vUv;varying vec3 vN;void main(){float f=clamp(abs(normalize(vN).z),0.,1.);float core=smoothstep(.64,.94,f);float body=pow(f,1.4);float halo=pow(f,2.05);float a=vUv.y*uLength-uTime*2.15;float silk=(.5+.5*sin(a*8.5+vUv.x*12.56637)*.62+.5*sin(a*15.-vUv.x*6.28318+1.25)*.38)*smoothstep(.22,.82,f);float cy=pow(max(0.,sin(a*5.8+vUv.x*6.28318+2.)),5.)*smoothstep(.28,.86,f);float outerMask=smoothstep(.04,.17,f);float rimFactor=1.-smoothstep(.3,.56,f);vec3 dayFill=mix(uHaloColor,uCoreColor,body*.42+silk*.34);dayFill=mix(dayFill,uCyanColor,cy*.22);vec3 dayCol=mix(mix(dayFill,uOutlineColor,rimFactor*.94),uCoreColor,core);vec3 darkSh=mix(uHaloColor,uCoreColor,body*.46+silk*.26);darkSh=mix(darkSh,uCyanColor,cy*.44);vec3 darkCol=mix(darkSh,uCoreColor,core);vec3 col=mix(dayCol,darkCol,uIsDark);float cap=smoothstep(0.,.045,vUv.y*uLength)*smoothstep(0.,.045,(1.-vUv.y)*uLength);float dayAl=outerMask*clamp(rimFactor*.95+body*.56+halo*.45+core*.99+silk*.12,0.,.99);float darkAl=clamp(halo*.8+body*.28+core*.96+silk*.14,0.,.99);float al=mix(dayAl*(.56+.44*cap),darkAl*(.44+.56*cap),uIsDark);gl_FragColor=vec4(col,al);\n#include <colorspace_fragment>\n}';

function collectFlareNodes(
  emitters: EmitterDef[],
  visuals: ComputedBeamVisual[],
): OpticalFlareNode[] {
  const nodes: OpticalFlareNode[] = [];
  const seen = new Set<string>();

  emitters.forEach((em, idx) => {
    const [dx, , dz] = DIR_VECTORS[em.dir];
    const pos: [number, number, number] = [
      em.pos[0] + dx * 0.3,
      em.pos[1] + 0.5,
      em.pos[2] + dz * 0.3,
    ];
    const key = `em-${em.id}`;
    seen.add(key);
    nodes.push({ key, pos, kind: 'emitter', phase: idx * 1.1 });
  });

  visuals.forEach((beam, idx) => {
    if (!beam.showEndGlow) return;
    const [ex, ey, ez] = beam.endPoint;
    const kind = beam.isPrismHit ? 'refract' : 'block';
    const key = `${kind}-${ex.toFixed(2)},${ey.toFixed(2)},${ez.toFixed(2)}`;
    if (seen.has(key)) return;
    seen.add(key);
    nodes.push({ key, pos: beam.endPoint, kind, phase: idx * 0.85 + 0.4 });
  });

  return nodes;
}

function SilkBeamSegment({
  beam,
  theme,
  deterministicMode,
}: {
  beam: ComputedBeamVisual;
  theme: SceneTheme;
  deterministicMode: boolean;
}) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BEAM_VERTEX_SHADER,
        fragmentShader: BEAM_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uLength: { value: beam.length },
          uIsDark: { value: theme.isDark ? 1 : 0 },
          uCoreColor: { value: new THREE.Color(theme.beamCore) },
          uHaloColor: { value: new THREE.Color(theme.beamHalo) },
          uOutlineColor: { value: new THREE.Color(theme.beamEdgeOutline) },
          uCyanColor: { value: new THREE.Color(theme.beamCyanAccent) },
        },
        transparent: true,
        depthWrite: false,
        blending: theme.isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
        toneMapped: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [theme.isDark],
  );

  useEffect(() => {
    material.uniforms.uLength!.value = beam.length;
    material.uniforms.uIsDark!.value = theme.isDark ? 1 : 0;
    (material.uniforms.uCoreColor!.value as THREE.Color).set(theme.beamCore);
    (material.uniforms.uHaloColor!.value as THREE.Color).set(theme.beamHalo);
    (material.uniforms.uOutlineColor!.value as THREE.Color).set(theme.beamEdgeOutline);
    (material.uniforms.uCyanColor!.value as THREE.Color).set(theme.beamCyanAccent);
  }, [material, beam.length, theme]);

  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock }) => {
    material.uniforms.uTime!.value = deterministicMode ? 0 : clock.getElapsedTime();
  });

  return (
    <mesh
      geometry={SHARED_BEAM_CYL_GEOM}
      material={material}
      position={beam.midpoint}
      quaternion={beam.quaternion}
      scale={[1, beam.length, 1]}
      raycast={NOOP_RAYCAST}
      renderOrder={5}
    />
  );
}

function OpticalStarburstFlare({
  node,
  theme,
  deterministicMode,
}: {
  node: OpticalFlareNode;
  theme: SceneTheme;
  deterministicMode: boolean;
}) {
  const flareTex = getOpticalFlareTexture();
  const spriteRef = useRef<THREE.Mesh>(null);

  const baseSize = node.kind === 'refract' ? 0.74 : node.kind === 'emitter' ? 0.6 : 0.5;
  const coreRadius = node.kind === 'refract' ? 0.1 : node.kind === 'emitter' ? 0.084 : 0.076;
  const flareColor =
    node.kind === 'refract'
      ? theme.isDark
        ? '#D4FAFF'
        : '#F7B538'
      : theme.beamEndHalo;

  useFrame(({ camera, clock }) => {
    const mesh = spriteRef.current;
    if (!mesh) return;
    mesh.quaternion.copy(camera.quaternion);
    const t = deterministicMode ? 0 : clock.getElapsedTime();
    const spin = deterministicMode ? 0 : Math.sin(t * 0.7 + node.phase) * 0.18;
    const pulse = deterministicMode ? 1 : 1 + Math.sin(t * 3.1 + node.phase) * 0.08;
    mesh.rotateZ(spin);
    const s = baseSize * pulse;
    mesh.scale.set(s, s, 1);
  });

  return (
    <group position={node.pos}>
      <mesh raycast={NOOP_RAYCAST} renderOrder={5}>
        <sphereGeometry args={[coreRadius, 10, 10]} />
        <meshBasicMaterial color={theme.beamEndCore} toneMapped={false} />
      </mesh>
      <mesh
        ref={spriteRef}
        geometry={SHARED_UNIT_PLANE_GEOM}
        scale={[baseSize, baseSize, 1]}
        raycast={NOOP_RAYCAST}
        renderOrder={6}
      >
        <meshBasicMaterial
          color={flareColor}
          map={flareTex ?? undefined}
          transparent
          opacity={theme.isDark ? 0.92 : 0.9}
          depthWrite={false}
          blending={theme.isDark ? THREE.AdditiveBlending : THREE.NormalBlending}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

export function BeamRenderer() {
  const level = useGameStore((s) => s.level);
  const world = useGameStore((s) => s.world);
  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const beamPreview = useGameStore((s) => s.beamPreview);
  const themeId = useGameStore((s) => s.theme);
  const theme = getSceneTheme(themeId);

  const displayWorld = visualPhase === 'walk' && activeAnimation ? activeAnimation.preWorld : world;

  const visuals = useMemo(() => computeBeamVisuals(displayWorld.beams), [displayWorld.beams]);
  const flareNodes = useMemo(
    () => collectFlareNodes(level.emitters, visuals),
    [level.emitters, visuals],
  );

  return (
    <group name="beam-renderer">
      {visuals.map((beam) => (
        <SilkBeamSegment
          key={beam.key}
          beam={beam}
          theme={theme}
          deterministicMode={deterministicMode}
        />
      ))}

      {flareNodes.map((node) => (
        <OpticalStarburstFlare
          key={node.key}
          node={node}
          theme={theme}
          deterministicMode={deterministicMode}
        />
      ))}

      {beamPreview && (
        <Suspense fallback={null}>
          <LazyPreviewBeamOverlay
            beamPreview={beamPreview}
            deterministicMode={deterministicMode}
          />
        </Suspense>
      )}
    </group>
  );
}
