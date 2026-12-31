import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  FINALE_BOARD_CENTER_X,
  FINALE_BOARD_CENTER_Z,
  finaleVisualState,
} from './finaleCamera';
import {
  FINALE_LOTUS_PARAMS,
  type FinaleTierResolved,
} from './finaleSolutions';
import { computeBeamVisuals, NOOP_RAYCAST } from './sceneUtils';

const SHARED_UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true);
const SHARED_RING_QUAD = new THREE.PlaneGeometry(1, 1);

const LACQUER_BEAM_VERTEX =
  'varying vec2 vUv;varying vec3 vN;varying vec3 vWorldPos;void main(){vUv=uv;vN=normalize(normalMatrix*normal);vec4 wp=modelMatrix*vec4(position,1.);vWorldPos=wp.xyz;gl_Position=projectionMatrix*viewMatrix*wp;}';

/**
 * Three-color Japanese lacquer optical beam shader (NormalBlending).
 * - Crisp dark rim (`uRimColor`), vibrant body (`uHaloColor`), incandescent inner core (`uCoreColor`)
 * - Gentle radial attenuation inside r < 0.95 around pagoda center (3.5, 3.0) in top-down view
 *   to prevent center whiteout while keeping primary (1.0) vs echo (0.42) legibility crisp.
 */
const LACQUER_BEAM_FRAGMENT =
  'uniform float uTime,uOpacity,uTopFactor,uIsEcho,uCenterAttenRadius;uniform vec2 uCenterXZ;uniform vec3 uCoreColor,uHaloColor,uRimColor;varying vec2 vUv;varying vec3 vN;varying vec3 vWorldPos;void main(){float f=clamp(abs(normalize(vN).z),0.,1.);float outerMask=smoothstep(.04,.16,f);float rimFactor=1.-smoothstep(.26,.54,f);float body=pow(f,1.25);float core=smoothstep(.60,.92,f);float flow=.5+.5*sin(vUv.y*16.-uTime*2.2+vUv.x*6.28318);vec3 fill=mix(uHaloColor,uCoreColor,body*.36+flow*.14);vec3 col=mix(fill,uRimColor,rimFactor*.92);col=mix(col,uCoreColor,core*.96);float r=length(vWorldPos.xz-uCenterXZ);float minCenter=uIsEcho>.5?.24:.48;float centerAtten=mix(minCenter,1.,smoothstep(.12,uCenterAttenRadius,r));float radialMul=mix(1.,centerAtten,uTopFactor);float endCap=smoothstep(0.,.035,vUv.y)*smoothstep(0.,.035,1.-vUv.y);float alpha=outerMask*clamp(rimFactor*.92+body*.64+core*.98,0.,1.)*(.62+.38*endCap)*uOpacity*radialMul;if(alpha<.004)discard;gl_FragColor=vec4(col,clamp(alpha,0.,1.));\n#include <colorspace_fragment>\n}';

const WELL_RING_VERTEX =
  'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';

/**
 * Top-view vertical light well ring node (NormalBlending):
 * - Deep indigo lacquer backing disc so rings stay crisp above overlapping beams
 * - Concentric double rings in tier lacquer colors (core / halo / rim)
 * - Four cardinal tick marks (N/E/S/W)
 */
const WELL_RING_FRAGMENT =
  'uniform float uOpacity,uTime;uniform vec3 uCoreColor,uHaloColor,uRimColor;varying vec2 vUv;void main(){vec2 p=(vUv-.5)*2.;float r=length(p);float ax=abs(p.x);float ay=abs(p.y);float bgDisc=1.-smoothstep(.76,.96,r);float outerRing=exp(-pow((r-.78)/.068,2.));float outerCore=exp(-pow((r-.78)/.026,2.));float innerRing=exp(-pow((r-.42)/.058,2.));float innerCore=exp(-pow((r-.42)/.022,2.));float tickBand=smoothstep(.48,.56,r)*(1.-smoothstep(.92,.98,r));float tickH=exp(-pow(ay/.042,2.))*step(.46,ax);float tickV=exp(-pow(ax/.042,2.))*step(.46,ay);float ticks=clamp((tickH+tickV)*tickBand,0.,1.);float centerDot=1.-smoothstep(.12,.22,r);float pulse=.94+.06*sin(uTime*2.4);vec3 bg=vec3(.04,.062,.125);vec3 col=bg;float rimMask=clamp(outerRing+innerRing+ticks*.85,0.,1.);col=mix(col,uRimColor,rimMask*.88);col=mix(col,uHaloColor,clamp(outerRing*.95+innerRing*.92+ticks*.85,0.,1.));col=mix(col,uCoreColor,clamp(outerCore*1.05+innerCore*1.05+ticks*.55+centerDot*.95,0.,1.));float alpha=clamp(bgDisc*.84+outerRing*.96+innerRing*.96+ticks*.92+centerDot*.94,0.,1.)*uOpacity*pulse;if(alpha<.004)discard;gl_FragColor=vec4(col,alpha);\n#include <colorspace_fragment>\n}';

const QUADRANT_ANGLES = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2] as const;

function createBeamMaterial(
  tier: FinaleTierResolved,
  isEcho: boolean,
): THREE.ShaderMaterial {
  const { palette } = tier.spec;
  return new THREE.ShaderMaterial({
    vertexShader: LACQUER_BEAM_VERTEX,
    fragmentShader: LACQUER_BEAM_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: isEcho ? 0 : FINALE_LOTUS_PARAMS.primaryOpacity },
      uTopFactor: { value: 0 },
      uIsEcho: { value: isEcho ? 1 : 0 },
      uCenterAttenRadius: { value: FINALE_LOTUS_PARAMS.centerAttenRadius },
      uCenterXZ: { value: new THREE.Vector2(FINALE_BOARD_CENTER_X, FINALE_BOARD_CENTER_Z) },
      uCoreColor: { value: new THREE.Color(palette.core) },
      uHaloColor: { value: new THREE.Color(palette.halo) },
      uRimColor: { value: new THREE.Color(palette.rim) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    toneMapped: false,
  });
}

function createWellRingMaterial(tier: FinaleTierResolved): THREE.ShaderMaterial {
  const { palette } = tier.spec;
  return new THREE.ShaderMaterial({
    vertexShader: WELL_RING_VERTEX,
    fragmentShader: WELL_RING_FRAGMENT,
    uniforms: {
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(palette.core) },
      uHaloColor: { value: new THREE.Color(palette.halo) },
      uRimColor: { value: new THREE.Color(palette.rim) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

interface FinaleTierBeamLayerProps {
  tier: FinaleTierResolved;
  deterministicMode: boolean;
  baseRenderOrder: number;
}

/**
 * Renders one tier's genuine `deriveWorld()` optical beams (horizontal + 3D vertical columns),
 * 4-fold rotational kaleidoscope copies (unfolding smoothly during `bloom`), and top-down
 * vertical light well ring nodes (`level26b`: 2 wells, `level26`: 3 wells).
 */
export function FinaleTierBeamLayer({
  tier,
  deterministicMode,
  baseRenderOrder,
}: FinaleTierBeamLayerProps) {
  const visuals = useMemo(() => computeBeamVisuals(tier.beams), [tier.beams]);
  const wellNodes = useMemo(
    () =>
      tier.verticalBeams.map((seg, idx) => ({
        key: `${tier.spec.id}-well-${idx}-${seg.from.join(',')}`,
        x: seg.to[0] - FINALE_BOARD_CENTER_X,
        y: Math.max(seg.from[1], seg.to[1]) + 0.72,
        z: seg.to[2] - FINALE_BOARD_CENTER_Z,
      })),
    [tier.spec.id, tier.verticalBeams],
  );

  const primaryBeamMat = useMemo(() => createBeamMaterial(tier, false), [tier]);
  const echoBeamMat = useMemo(() => createBeamMaterial(tier, true), [tier]);
  const primaryWellMat = useMemo(() => createWellRingMaterial(tier), [tier]);
  const echoWellMat = useMemo(() => createWellRingMaterial(tier), [tier]);

  const echoGroupRefs = useRef<Array<THREE.Group | null>>([null, null, null]);

  useEffect(
    () => () => {
      primaryBeamMat.dispose();
      echoBeamMat.dispose();
      primaryWellMat.dispose();
      echoWellMat.dispose();
    },
    [primaryBeamMat, echoBeamMat, primaryWellMat, echoWellMat],
  );

  const primaryRadius = tier.spec.palette.mainRadius * FINALE_LOTUS_PARAMS.primaryWidthMul;
  const echoRadius = tier.spec.palette.mainRadius * FINALE_LOTUS_PARAMS.echoWidthMul;

  useFrame(({ clock }) => {
    const t = deterministicMode ? 0 : clock.getElapsedTime();
    const topFactor = finaleVisualState.topFactor;
    const bloom = finaleVisualState.bloomProgress;
    const wellVis = Math.max(0, Math.min(1, (topFactor - 0.1) / 0.72));

    primaryBeamMat.uniforms.uTime!.value = t;
    primaryBeamMat.uniforms.uTopFactor!.value = topFactor;
    primaryBeamMat.uniforms.uOpacity!.value = FINALE_LOTUS_PARAMS.primaryOpacity;

    echoBeamMat.uniforms.uTime!.value = t;
    echoBeamMat.uniforms.uTopFactor!.value = topFactor;
    echoBeamMat.uniforms.uOpacity!.value = FINALE_LOTUS_PARAMS.echoOpacity * bloom;

    primaryWellMat.uniforms.uTime!.value = t;
    primaryWellMat.uniforms.uOpacity!.value = FINALE_LOTUS_PARAMS.primaryOpacity * wellVis;

    echoWellMat.uniforms.uTime!.value = t;
    echoWellMat.uniforms.uOpacity!.value = FINALE_LOTUS_PARAMS.echoOpacity * wellVis * bloom;

    // Smoothly unfold the 90° / 180° / 270° kaleidoscope copies from 0° during bloom
    for (let i = 0; i < 3; i += 1) {
      const grp = echoGroupRefs.current[i];
      if (!grp) continue;
      const targetAngle = QUADRANT_ANGLES[i + 1]!;
      grp.rotation.y = targetAngle * bloom;
      grp.visible = bloom > 0.005;
    }
  });

  return (
    <group name={`finale-beams-${tier.spec.id}`}>
      {QUADRANT_ANGLES.map((angle, qIdx) => {
        const isEcho = qIdx > 0;
        const radius = isEcho ? echoRadius : primaryRadius;
        const beamMat = isEcho ? echoBeamMat : primaryBeamMat;
        const wellMat = isEcho ? echoWellMat : primaryWellMat;
        const wellScale = isEcho
          ? FINALE_LOTUS_PARAMS.verticalRingEchoRadius
          : FINALE_LOTUS_PARAMS.verticalRingPrimaryRadius;
        const beamOrder = baseRenderOrder + (isEcho ? 0 : 2);
        const wellOrder = baseRenderOrder + (isEcho ? 4 : 6);

        return (
          <group
            key={qIdx}
            ref={
              isEcho
                ? (node) => {
                    echoGroupRefs.current[qIdx - 1] = node;
                  }
                : undefined
            }
            rotation={[0, isEcho ? 0 : angle, 0]}
          >
            {visuals.map((beam) => (
              <mesh
                key={beam.key}
                geometry={SHARED_UNIT_CYL}
                material={beamMat}
                position={[
                  beam.midpoint[0] - FINALE_BOARD_CENTER_X,
                  beam.midpoint[1],
                  beam.midpoint[2] - FINALE_BOARD_CENTER_Z,
                ]}
                quaternion={beam.quaternion}
                scale={[radius, beam.length, radius]}
                raycast={NOOP_RAYCAST}
                renderOrder={beamOrder}
              />
            ))}

            {wellNodes.map((node) => (
              <mesh
                key={node.key}
                geometry={SHARED_RING_QUAD}
                material={wellMat}
                position={[node.x, node.y, node.z]}
                rotation={[-Math.PI / 2, 0, 0]}
                scale={[wellScale, wellScale, 1]}
                raycast={NOOP_RAYCAST}
                renderOrder={wellOrder}
              />
            ))}
          </group>
        );
      })}
    </group>
  );
}
