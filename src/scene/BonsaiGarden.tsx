import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getSharedBrassMaterial,
  hash2D,
} from './proceduralMaterials';
import {
  getPebbleBedTexture,
  getSandTextureSet,
  getWaterTexture,
  getWoodTextureSet,
  SHARED_HEX_BASALT_GEOM,
} from './gardenAssets';
import { NOOP_RAYCAST } from './sceneUtils';
import { getRoundedBoxGeometry } from './roundedGeometries';
import type { SceneTheme } from './themes';

const KANAGU_RIVET_GEOM = new THREE.SphereGeometry(0.026, 10, 8);

interface BasaltColumnSpec {
  x: number;
  z: number;
  radius: number;
  height: number;
  rotY: number;
  shadeMix: number;
}

type Vec3 = [number, number, number];

const CLOUD_VERT = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';

const CLOUD_FRAG =
  'uniform float uTime,uOpacity,uPhase;uniform vec3 uColor;varying vec2 vUv;float wisp(vec2 p){float a=sin(p.x*3.2+sin(p.y*2.4+uPhase)*.85)*cos(p.y*2.8+cos(p.x*2.2-uPhase)*.75);float b=sin((p.x*5.6-p.y*3.2)+uPhase*1.3)*.5+cos((p.x*3.9+p.y*5.8)-uPhase)*.5;return clamp(.52+.36*a+.24*b,0.,1.);}void main(){vec2 d=(vUv-.5)*2.;float r=length(d);float radial=smoothstep(1.,.28,r)*smoothstep(.16,.52,r+.18);float drift=uTime*.045;vec2 p1=vUv*vec2(2.8,2.2)+vec2(drift,sin(drift*.7+uPhase)*.08);vec2 p2=vUv*vec2(4.2,3.4)+vec2(-drift*.65+1.7,drift*.25);float n=wisp(p1)*.62+wisp(p2)*.38;float cloud=smoothstep(.26,.74,n)*radial;float alpha=cloud*uOpacity;if(alpha<.004)discard;gl_FragColor=vec4(uColor,alpha);\n#include <colorspace_fragment>\n}';

/**
 * Japanese walnut/ebony lacquer tray with brass L-shaped corner fittings (kanagu),
 * dual-layer celadon perimeter moat, raked white sand bed with bump relief,
 * single-draw-call tapered inverted-cone basalt floating island with vertical mist fade,
 * and dual translucent drifting cloud mist layers beneath.
 */
export function FloatingBasaltPedestal({
  gx,
  gz,
  deterministicMode,
  theme,
}: {
  gx: number;
  gz: number;
  deterministicMode: boolean;
  theme: SceneTheme;
}) {
  const centerX = (gx - 1) / 2;
  const centerZ = (gz - 1) / 2;
  const woodTex = getWoodTextureSet();
  const sandSet = getSandTextureSet();
  const waterTexture = getWaterTexture();
  const pebbleTex = getPebbleBedTexture();
  const brassMat = getSharedBrassMaterial('#CFA85E');

  const pondMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const basaltInstRef = useRef<THREE.InstancedMesh>(null);

  const basaltTipUniform = useMemo(() => ({ value: new THREE.Color('#C4CCD2') }), []);
  basaltTipUniform.value.set(theme.basaltTip);

  const woodMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: theme.woodFrame,
        map: woodTex?.map ?? null,
        bumpMap: woodTex?.bumpMap ?? null,
        bumpScale: 0.01,
        roughnessMap: woodTex?.roughnessMap ?? null,
        roughness: 0.58,
        metalness: 0.16,
      }),
    [theme.woodFrame, woodTex],
  );
  useEffect(() => () => woodMat.dispose(), [woodMat]);

  const basaltMat = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.9,
      metalness: 0.06,
      flatShading: true,
    });
    mat.customProgramCacheKey = () => 'basalt-mist-fade-v2';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTipColor = basaltTipUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vBasaltY;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvec4 bWp=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nbWp=instanceMatrix*bWp;\n#endif\nvBasaltY=(modelMatrix*bWp).y;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uTipColor;\nvarying float vBasaltY;')
        .replace(
          '#include <map_fragment>',
          '#include <map_fragment>\nfloat bFade=smoothstep(-0.32,-2.65,vBasaltY);diffuseColor.rgb=mix(diffuseColor.rgb,uTipColor,bFade*0.86);',
        )
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\nfloat bGlow=smoothstep(-0.42,-2.65,vBasaltY);totalEmissiveRadiance=mix(totalEmissiveRadiance,uTipColor*0.58,bGlow*0.76);',
        );
    };
    return mat;
  }, [basaltTipUniform]);
  useEffect(() => () => basaltMat.dispose(), [basaltMat]);

  const cloudMatUpper = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: CLOUD_VERT,
        fragmentShader: CLOUD_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(theme.cloudColor) },
          uOpacity: { value: theme.cloudOpacity },
          uPhase: { value: 0.7 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const cloudMatLower = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: CLOUD_VERT,
        fragmentShader: CLOUD_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(theme.cloudColor) },
          uOpacity: { value: theme.cloudOpacity * 0.85 },
          uPhase: { value: 2.85 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    (cloudMatUpper.uniforms.uColor!.value as THREE.Color).set(theme.cloudColor);
    cloudMatUpper.uniforms.uOpacity!.value = theme.cloudOpacity;
    (cloudMatLower.uniforms.uColor!.value as THREE.Color).set(theme.cloudColor);
    cloudMatLower.uniforms.uOpacity!.value = theme.cloudOpacity * 0.85;
  }, [cloudMatUpper, cloudMatLower, theme.cloudColor, theme.cloudOpacity]);

  useEffect(
    () => () => {
      cloudMatUpper.dispose();
      cloudMatLower.dispose();
    },
    [cloudMatUpper, cloudMatLower],
  );

  // Natural inverted-cone basalt column silhouette tall enough to read clearly below tray at iso elevation
  const basaltColumns = useMemo<BasaltColumnSpec[]>(() => {
    const specs: BasaltColumnSpec[] = [];
    const rx = gx / 2 + 0.34;
    const rz = gz / 2 + 0.34;
    const spanBoost = Math.min(0.95, Math.max(gx, gz) * 0.14);
    const stepX = 0.64;
    const stepZ = 0.56;
    const cols = Math.ceil((rx * 2) / stepX) + 1;
    const rows = Math.ceil((rz * 2) / stepZ) + 1;

    for (let r = 0; r < rows; r += 1) {
      const zBase = -rz + (r / Math.max(1, rows - 1)) * (rz * 2);
      const stagger = (r % 2) * (stepX * 0.5);
      for (let c = 0; c < cols; c += 1) {
        const px =
          -rx +
          (c / Math.max(1, cols - 1)) * (rx * 2) +
          stagger -
          stepX * 0.25 +
          (hash2D(c, r, 401) - 0.5) * 0.14;
        const pz = zBase + (hash2D(c, r, 409) - 0.5) * 0.14;
        const normDist = Math.hypot(px / (rx + 0.12), pz / (rz + 0.12));
        if (normDist > 1.06) continue;
        const cone = Math.pow(Math.max(0, 1 - normDist * 0.86), 1.2);
        const stepQuant = Math.floor(hash2D(c, r, 419) * 4) / 3;
        specs.push({
          x: px,
          z: pz,
          height: 0.22 + cone * (2.05 + spanBoost) + stepQuant * (0.14 + cone * 0.32),
          radius: 0.24 + hash2D(c, r, 431) * 0.15,
          rotY: (Math.floor(hash2D(c, r, 439) * 6) * Math.PI) / 3,
          shadeMix: hash2D(c, r, 443),
        });
      }
    }
    return specs;
  }, [gx, gz]);

  useLayoutEffect(() => {
    const inst = basaltInstRef.current;
    if (!inst) return;
    const dummy = new THREE.Object3D();
    const upper = new THREE.Color(theme.basaltUpper);
    const lower = new THREE.Color(theme.basaltLower);
    const color = new THREE.Color();
    basaltColumns.forEach((col, i) => {
      dummy.position.set(col.x, -0.18 - col.height * 0.5, col.z);
      dummy.rotation.set(0, col.rotY, 0);
      dummy.scale.set(col.radius, col.height, col.radius);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      color.copy(lower).lerp(upper, 0.28 + col.shadeMix * 0.68);
      inst.setColorAt(i, color);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, [basaltColumns, theme.basaltUpper, theme.basaltLower]);

  useFrame(({ clock }) => {
    const t = deterministicMode ? 0 : clock.getElapsedTime();
    cloudMatUpper.uniforms.uTime!.value = t;
    cloudMatLower.uniforms.uTime!.value = t;
    if (waterTexture) {
      if (deterministicMode) waterTexture.offset.set(0, 0);
      else waterTexture.offset.set(t * 0.018, Math.sin(t * 0.45) * 0.016);
    }
    if (pondMatRef.current) {
      pondMatRef.current.emissiveIntensity = deterministicMode
        ? theme.pondEmissiveBase
        : theme.pondEmissiveBase + Math.sin(t * 1.35) * 0.04;
    }
  });

  const moatW = gx + 0.94;
  const moatD = gz + 0.94;
  const railW = 0.11;
  const railH = 0.22;
  const railY = -0.07;
  const nsLen = moatW + railW * 2 + 0.15;
  const ewLen = moatD + railW * 2 + 0.15;
  const rzOff = moatD / 2 + railW * 0.45;
  const rxOff = moatW / 2 + railW * 0.45;
  const railGeoms = useMemo(
    () => ({
      ns: getRoundedBoxGeometry(nsLen, railH, railW, 0.034, 1, 0.028),
      ew: getRoundedBoxGeometry(railW, railH, ewLen, 0.034, 1, 0.028),
      kanaguX: getRoundedBoxGeometry(0.38, railH + 0.014, railW + 0.016, 0.03, 1, 0.024),
      kanaguZ: getRoundedBoxGeometry(railW + 0.016, railH + 0.014, 0.38, 0.03, 1, 0.024),
      subSlab: getRoundedBoxGeometry(gx + 0.98, 0.19, gz + 0.98, 0.12, 1, 0.055),
      wetSand: getRoundedBoxGeometry(gx + 0.69, 0.016, gz + 0.69, 0.14, 1, 0.007),
      sandBed: getRoundedBoxGeometry(gx + 0.62, 0.032, gz + 0.62, 0.14, 1, 0.014),
    }),
    [nsLen, ewLen, railH, railW, gx, gz],
  );
  const rails: Array<{ pos: Vec3; geom: THREE.BufferGeometry }> = [
    { pos: [0, railY, -rzOff], geom: railGeoms.ns },
    { pos: [0, railY, rzOff], geom: railGeoms.ns },
    { pos: [-rxOff, railY, 0], geom: railGeoms.ew },
    { pos: [rxOff, railY, 0], geom: railGeoms.ew },
  ];
  const corners: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  return (
    <group position={[centerX, 0, centerZ]}>
      {/* Single-draw-call tapered inverted-cone basalt columns with atmospheric tip fade */}
      <instancedMesh
        ref={basaltInstRef}
        args={[SHARED_HEX_BASALT_GEOM, basaltMat, basaltColumns.length]}
        frustumCulled={false}
        raycast={NOOP_RAYCAST}
      />

      {/* Dual translucent flowing cloud mist ribbons wrapping & floating beneath the island */}
      <mesh
        position={[0, -0.46, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={cloudMatUpper}
        raycast={NOOP_RAYCAST}
        renderOrder={1}
      >
        <planeGeometry args={[gx + 5.6, gz + 5.6]} />
      </mesh>
      <mesh
        position={[0.18, -1.35, 0.18]}
        rotation={[-Math.PI / 2, 0, 0.35]}
        material={cloudMatLower}
        raycast={NOOP_RAYCAST}
        renderOrder={1}
      >
        <planeGeometry args={[gx + 4.4, gz + 4.4]} />
      </mesh>

      <mesh geometry={railGeoms.subSlab} position={[0, -0.155, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <meshStandardMaterial color={theme.basaltUpper} roughness={0.86} metalness={0.1} />
      </mesh>

      {rails.map((r, idx) => (
        <mesh key={idx} geometry={r.geom} position={r.pos} receiveShadow raycast={NOOP_RAYCAST} material={woodMat} />
      ))}

      {/* Traditional Japanese brass L-shaped corner fittings (kanagu) with softened bevels & domed rivets */}
      {corners.map(([sx, sz], idx) => {
        const cx = sx * rxOff;
        const cz = sz * rzOff;
        return (
          <group key={idx} position={[cx, railY, cz]}>
            <mesh
              geometry={railGeoms.kanaguX}
              position={[-sx * 0.14, 0, 0]}
              raycast={NOOP_RAYCAST}
              material={brassMat}
            />
            <mesh
              geometry={railGeoms.kanaguZ}
              position={[0, 0, -sz * 0.14]}
              raycast={NOOP_RAYCAST}
              material={brassMat}
            />
            <mesh
              geometry={KANAGU_RIVET_GEOM}
              position={[0, railH * 0.5 + 0.008, 0]}
              scale={[1, 0.55, 1]}
              raycast={NOOP_RAYCAST}
              material={brassMat}
            />
          </group>
        );
      })}

      {/* Dual-layer perimeter celadon moat */}
      <mesh position={[0, -0.04, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <boxGeometry args={[moatW, 0.03, moatD]} />
        <meshStandardMaterial color={theme.pondBed} map={pebbleTex ?? undefined} roughness={0.88} metalness={0.06} />
      </mesh>
      <mesh position={[0, -0.008, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <boxGeometry args={[moatW - 0.01, 0.018, moatD - 0.01]} />
        <meshStandardMaterial
          ref={pondMatRef}
          color={theme.pondColor}
          map={waterTexture ?? undefined}
          emissive={theme.pondEmissive}
          emissiveIntensity={theme.pondEmissiveBase}
          roughness={0.14}
          metalness={0.18}
          transparent
          opacity={0.72}
        />
      </mesh>

      {/* Softly beveled wet sand shoreline + bumped raked karesansui white sand bed */}
      <mesh geometry={railGeoms.wetSand} position={[0, 0.006, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <meshStandardMaterial color={theme.wetSand} roughness={0.86} metalness={0.03} />
      </mesh>
      <mesh geometry={railGeoms.sandBed} position={[0, 0.015, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <meshStandardMaterial
          color={theme.sandTint}
          map={sandSet?.map ?? undefined}
          bumpMap={sandSet?.bumpMap ?? undefined}
          bumpScale={0.018}
          roughness={0.94}
          metalness={0.02}
        />
      </mesh>
    </group>
  );
}
