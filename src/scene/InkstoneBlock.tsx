import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { DIR_VECTORS, isMirrorBlockKind } from '../core/grid';
import type { BlockState, Dir } from '../core/types';
import { animationClock, useGameStore } from '../store/useGameStore';
import { adjustCanvasInteractiveHover } from './interactionFeedback';
import {
  buildPbrTriple,
  getContactShadowTexture,
  getSharedBrassMaterial,
  getSharedFresnelCrystalMaterial,
  hash2D,
  SHARED_UNIT_PLANE_GEOM,
  smoothstep,
  valueNoise2D,
  type PbrTextureSet,
} from './proceduralMaterials';
import { dirToRotationY, easeLift, NOOP_RAYCAST, pointerGesture } from './sceneUtils';
import {
  getChamferedCylinderGeometry,
  getRoundedBoxGeometry,
} from './roundedGeometries';
import type { SceneTheme } from './themes';

const INKSTONE_BODY_GEOM = getRoundedBoxGeometry(0.84, 0.84, 0.84, 0.115, 2, 0.1);
const MIRROR_BODY_GEOM = getRoundedBoxGeometry(0.84, 0.68, 0.84, 0.115, 2, 0.095);
const INKSTONE_CROWN_GEOM = getRoundedBoxGeometry(0.72, 0.056, 0.72, 0.105, 1, 0.024);
const INKSTONE_SEAL_GEOM = getRoundedBoxGeometry(0.32, 0.018, 0.32, 0.045, 1, 0.008);
const MIRROR_CROWN_GEOM = getRoundedBoxGeometry(0.76, 0.054, 0.76, 0.105, 1, 0.022);
const MIRROR_CHANNEL_GEOM = getRoundedBoxGeometry(1.06, 0.042, 0.22, 0.032, 1, 0.016);
const MIRROR_TOP_RAIL_GEOM = getRoundedBoxGeometry(1.04, 0.038, 0.15, 0.024, 1, 0.015);
const MIRROR_SIDE_RAIL_GEOM = getRoundedBoxGeometry(0.048, 0.82, 0.155, 0.02, 1);
const MIRROR_CORE_GEOM = getRoundedBoxGeometry(0.98, 0.7, 0.095, 0.032, 1);
const MIRROR_SHEEN_GEOM = getRoundedBoxGeometry(1.0, 0.73, 0.145, 0.038, 1);
const MIRROR_SPINE_GEOM = getRoundedBoxGeometry(0.96, 0.024, 0.072, 0.012, 1);
const CORNER_ROD_INK_GEOM = getChamferedCylinderGeometry(0.028, 0.028, 0.76, 10, 0.008);
const CORNER_ROD_MIRROR_GEOM = getChamferedCylinderGeometry(0.028, 0.028, 0.6, 10, 0.008);
const CORNER_CLASP_GEOM = new THREE.SphereGeometry(0.044, 10, 8);
const GRIP_GROOVE_INK_GEOM = getRoundedBoxGeometry(0.46, 0.38, 0.014, 0.035, 1, 0.006);
const GRIP_GROOVE_MIRROR_GEOM = getRoundedBoxGeometry(0.46, 0.3, 0.014, 0.035, 1, 0.006);
const GRIP_HANDLE_GEOM = getChamferedCylinderGeometry(0.028, 0.028, 0.27, 10, 0.008);
const FRAME_H_GEOM = getRoundedBoxGeometry(0.54, 0.044, 0.024, 0.014, 1, 0.01);
const FRAME_V_INK_GEOM = getRoundedBoxGeometry(0.044, 0.46, 0.024, 0.014, 1, 0.01);
const FRAME_V_MIRROR_GEOM = getRoundedBoxGeometry(0.044, 0.37, 0.024, 0.014, 1, 0.01);
const PUSH_SHAFT_GEOM = getChamferedCylinderGeometry(0.055, 0.055, 0.2, 10, 0.012);

let cachedInkstoneTex: PbrTextureSet | null = null;
let cachedJadeTex: PbrTextureSet | null = null;

/** 256x256 matte inkstone with carved veins & subtle luminous chamfered edge rim. */
function getInkstoneTextureSet(): PbrTextureSet | null {
  if (cachedInkstoneTex) return cachedInkstoneTex;
  cachedInkstoneTex = buildPbrTriple(256, THREE.ClampToEdgeWrapping, (u, v, px, py) => {
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const bevel = smoothstep(0.015, 0.042, edge) * (1 - smoothstep(0.048, 0.09, edge));
    const rim = 0.86 + 0.14 * smoothstep(0, 0.025, edge);
    const vein = Math.sin((u * 3.5 + v * 2.2) * Math.PI + valueNoise2D(u, v, 12, 109) * 3.2);
    const st = valueNoise2D(u, v, 32, 127) - 0.5;
    const gr = hash2D(px, py, 139) - 0.5;
    const base = (224 + st * 14 + gr * 8 + vein * 5 + bevel * 28) * rim;
    return [base - 2, base, base + 4, 128 + st * 24 + gr * 14 + bevel * 22, 212 - bevel * 64 + st * 16 + gr * 8];
  });
  return cachedInkstoneTex;
}

/** 256x256 pale warm-jade stone texture with subtle mineral fleck & crisp chamfered border. */
function getJadeBlockTextureSet(): PbrTextureSet | null {
  if (cachedJadeTex) return cachedJadeTex;
  cachedJadeTex = buildPbrTriple(256, THREE.ClampToEdgeWrapping, (u, v, px, py) => {
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const bevel = smoothstep(0.014, 0.04, edge) * (1 - smoothstep(0.046, 0.085, edge));
    const rim = 0.9 + 0.1 * smoothstep(0, 0.022, edge);
    const cloud = valueNoise2D(u, v, 14, 311) - 0.5;
    const fine = valueNoise2D(u, v, 48, 337) - 0.5;
    const gr = hash2D(px, py, 353) - 0.5;
    const lum = (242 + cloud * 10 + fine * 6 + gr * 4 + bevel * 16) * rim;
    return [lum - 1, lum + 1, lum, 128 + cloud * 18 + fine * 12 + bevel * 16, 178 - bevel * 48 + fine * 14];
  });
  return cachedJadeTex;
}

const CORNERS: Array<[number, number]> = [
  [-0.37, -0.37],
  [0.37, -0.37],
  [0.37, 0.37],
  [-0.37, 0.37],
];

const FACES: Array<{ pos: [number, number, number]; rot: [number, number, number] }> = [
  { pos: [0, 0.42, 0.422], rot: [0, 0, 0] },
  { pos: [0, 0.42, -0.422], rot: [0, Math.PI, 0] },
  { pos: [0.422, 0.42, 0], rot: [0, Math.PI / 2, 0] },
  { pos: [-0.422, 0.42, 0], rot: [0, -Math.PI / 2, 0] },
];

const FRAME_BARS: Array<{ pos: [number, number, number]; isVertical: boolean }> = [
  { pos: [0, 0.22, 0], isVertical: false },
  { pos: [0, -0.22, 0], isVertical: false },
  { pos: [-0.26, 0, 0], isVertical: true },
  { pos: [0.26, 0, 0], isVertical: true },
];

/**
 * Pushable block monolith supporting both heavy dark inkstone blocks and pale warm-jade
 * double-sided 45-degree Mirror Blocks (mirrorSlash '/' & mirrorBackslash '\').
 */
export function InkstoneBlockMesh({
  block,
  theme,
  pendingDirs,
  onInteract,
  onPickDir,
}: {
  block: BlockState;
  theme: SceneTheme;
  pendingDirs: Dir[] | null;
  onInteract: (id: string) => void;
  onPickDir: (id: string, dir: Dir) => void;
}) {
  const isMirror = isMirrorBlockKind(block.kind);
  // Mirror ridge along local X rotated by:
  //   mirrorSlash ('/', SW-NE): +Math.PI / 4  (local +X -> +X, -Z = NE)
  //   mirrorBackslash ('\', NW-SE): -Math.PI / 4 (local +X -> +X, +Z = SE)
  const mirrorRotY = block.kind === 'mirrorSlash' ? Math.PI / 4 : -Math.PI / 4;

  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const rejectShake = useGameStore((s) => s.rejectShake);
  const [hovered, setHovered] = useState(false);
  const stoneTex = isMirror ? getJadeBlockTextureSet() : getInkstoneTextureSet();
  const shadowTex = getContactShadowTexture();
  const bronzeMat = getSharedBrassMaterial(isMirror ? '#9B7B42' : '#8C6F3E');
  const claspMat = getSharedBrassMaterial(isMirror ? '#C9A154' : '#A5844A');
  const mirrorGoldMat = getSharedBrassMaterial('#E6B84C');
  const fresnelMirrorMat = isMirror ? getSharedFresnelCrystalMaterial('verticalPrism') : null;

  const crownHex = isMirror ? theme.mirrorBlockCrown : theme.inkstoneCrown;
  const grooveHex = isMirror ? theme.mirrorBlockGroove : theme.inkstoneGroove;

  const reliefCrownMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: crownHex,
        roughness: isMirror ? 0.72 : 0.9,
        metalness: isMirror ? 0.08 : 0.14,
      }),
    [crownHex, isMirror],
  );
  const grooveMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: grooveHex, roughness: isMirror ? 0.88 : 0.96 }),
    [grooveHex, isMirror],
  );

  const rootRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const shadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const impactRingRef = useRef<THREE.Mesh>(null);
  const impactMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const shakeStartRef = useRef<{ id: number; time: number }>({ id: 0, time: 0 });
  const impactRef = useRef<{ animId: number; startTime: number }>({ animId: 0, startTime: -1 });

  useEffect(() => {
    if (!hovered) return;
    adjustCanvasInteractiveHover(1);
    return () => adjustCanvasInteractiveHover(-1);
  }, [hovered]);

  useFrame(({ clock }) => {
    const root = rootRef.current;
    if (!root) return;

    const now = clock.getElapsedTime();
    let wx = block.pos[0];
    let wy = block.pos[1];
    let wz = block.pos[2];
    let groundY = wy;
    let altitude = 0;

    const animEntry =
      activeAnimation && animationClock.animId === activeAnimation.id
        ? activeAnimation.blockAnims.find((b) => b.blockId === block.id)
        : undefined;

    if (animEntry && activeAnimation) {
      if (visualPhase === 'walk') {
        [wx, wy, wz] = animEntry.from;
        groundY = wy;
      } else if (activeAnimation.actionDurationSec > 0) {
        const actionElapsed = Math.max(0, animationClock.elapsed - activeAnimation.walkDurationSec);
        const t = THREE.MathUtils.clamp(actionElapsed / activeAnimation.actionDurationSec, 0, 1);

        if (animEntry.mid) {
          if (t < 0.5) {
            const p = t / 0.5;
            const eased = 1 - Math.pow(1 - p, 2);
            wx = THREE.MathUtils.lerp(animEntry.from[0], animEntry.mid[0], eased);
            wy = THREE.MathUtils.lerp(animEntry.from[1], animEntry.mid[1], eased);
            wz = THREE.MathUtils.lerp(animEntry.from[2], animEntry.mid[2], eased);
            const dropDist = Math.max(0, animEntry.mid[1] - animEntry.to[1]);
            groundY = p > 0.65 && dropDist > 0 ? animEntry.to[1] : wy;
            altitude = dropDist > 0 ? Math.max(wy - groundY, p * 0.55) : 0;
          } else {
            const p = (t - 0.5) / 0.5;
            const dropEase = p * p;
            wx = THREE.MathUtils.lerp(animEntry.mid[0], animEntry.to[0], dropEase);
            wy = THREE.MathUtils.lerp(animEntry.mid[1], animEntry.to[1], dropEase);
            wz = THREE.MathUtils.lerp(animEntry.mid[2], animEntry.to[2], dropEase);
            groundY = animEntry.to[1];
            altitude = Math.max(0, wy - groundY);
            if (!deterministicMode && p >= 0.92 && impactRef.current.animId !== activeAnimation.id) {
              impactRef.current = { animId: activeAnimation.id, startTime: now };
            }
          }
        } else {
          const isVerticalDrop = !animEntry.isLiftCarry && animEntry.from[1] !== animEntry.to[1];
          const eased = animEntry.isLiftCarry
            ? easeLift(t)
            : isVerticalDrop
              ? t * t
              : 1 - Math.pow(1 - t, 2);
          wx = THREE.MathUtils.lerp(animEntry.from[0], animEntry.to[0], eased);
          wy = THREE.MathUtils.lerp(animEntry.from[1], animEntry.to[1], eased);
          wz = THREE.MathUtils.lerp(animEntry.from[2], animEntry.to[2], eased);
          groundY = isVerticalDrop && animEntry.from[1] > animEntry.to[1] ? animEntry.to[1] : wy;
          altitude = Math.max(0, wy - groundY);
          if (
            !deterministicMode &&
            isVerticalDrop &&
            animEntry.from[1] > animEntry.to[1] &&
            t >= 0.92 &&
            impactRef.current.animId !== activeAnimation.id
          ) {
            impactRef.current = { animId: activeAnimation.id, startTime: now };
          }
        }
      }
    }

    let shakeX = 0;
    if (rejectShake && rejectShake.targetType === 'block' && rejectShake.targetId === block.id) {
      if (shakeStartRef.current.id !== rejectShake.id) {
        shakeStartRef.current = { id: rejectShake.id, time: now };
      }
      const dt = now - shakeStartRef.current.time;
      if (dt < 0.28 && !deterministicMode) {
        shakeX = Math.sin(dt * 50) * 0.08 * (1 - dt / 0.28);
      }
    }

    // Heavy stone landing squash-and-stretch + dust ring
    let squashY = 1;
    let squashXZ = 1;
    if (!deterministicMode && impactRef.current.startTime >= 0) {
      const impDt = now - impactRef.current.startTime;
      const impDur = 0.24;
      if (impDt >= 0 && impDt < impDur) {
        const p = impDt / impDur;
        const damped = Math.exp(-8.5 * p) * Math.sin(p * Math.PI * 1.6);
        squashY = 1 - damped * 0.11;
        squashXZ = 1 + damped * 0.065;
        if (impactRingRef.current && impactMatRef.current) {
          impactRingRef.current.visible = true;
          const rScale = 0.8 + (1 - Math.pow(1 - p, 3)) * 0.65;
          impactRingRef.current.scale.set(rScale, rScale, 1);
          impactMatRef.current.opacity = (1 - p) * (1 - p) * 0.55;
        }
      } else {
        impactRef.current.startTime = -1;
        if (impactRingRef.current) impactRingRef.current.visible = false;
      }
    } else if (impactRingRef.current) {
      impactRingRef.current.visible = false;
    }

    root.position.set(wx + shakeX, wy, wz);
    root.scale.set(squashXZ, squashY, squashXZ);

    if (shadowRef.current && shadowMatRef.current) {
      shadowRef.current.position.y = groundY - wy + 0.004;
      const s = 1.08 * (1 + Math.min(altitude, 2) * 0.16);
      shadowRef.current.scale.set(s, s, 1);
      const opacity = theme.contactShadowOpacity * 1.15 * Math.max(0, 1 - altitude * 0.78);
      shadowMatRef.current.opacity = opacity;
      shadowRef.current.visible = opacity > 0.01;
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!pointerGesture.isCleanTap(e)) return;
    onInteract(block.id);
  };

  return (
    <group
      ref={rootRef}
      position={[block.pos[0], block.pos[1], block.pos[2]]}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      <mesh
        ref={shadowRef}
        geometry={SHARED_UNIT_PLANE_GEOM}
        position={[0, 0.004, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[1.08, 1.08, 1]}
        raycast={NOOP_RAYCAST}
        renderOrder={1}
      >
        <meshBasicMaterial
          ref={shadowMatRef}
          color={theme.contactShadowColor}
          map={shadowTex ?? undefined}
          transparent
          opacity={theme.contactShadowOpacity * 1.15}
          depthWrite={false}
        />
      </mesh>

      {/* Landing dust impact ring for vertical drops */}
      <mesh
        ref={impactRingRef}
        visible={false}
        position={[0, 0.025, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={NOOP_RAYCAST}
        renderOrder={4}
      >
        <ringGeometry args={[0.42, 0.56, 20]} />
        <meshBasicMaterial
          ref={impactMatRef}
          color={isMirror ? '#B8FAF2' : '#D9C8AE'}
          transparent
          opacity={0}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Subtle desktop hover base cue */}
      {hovered && !deterministicMode && !pendingDirs && (
        <mesh
          position={[0, 0.032, 0]}
          rotation={[-Math.PI / 2, 0, Math.PI / 4]}
          raycast={NOOP_RAYCAST}
          renderOrder={4}
        >
          <ringGeometry args={[0.56, 0.62, 4]} />
          <meshBasicMaterial
            color={isMirror ? '#5CE1E6' : '#E0A85B'}
            transparent
            opacity={0.78}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Main pushable stone monolith with softly rounded corners & beveled edges */}
      <mesh
        geometry={isMirror ? MIRROR_BODY_GEOM : INKSTONE_BODY_GEOM}
        position={[0, isMirror ? 0.34 : 0.42, 0]}
        castShadow
        receiveShadow
        onClick={handleClick}
      >
        <meshStandardMaterial
          color={isMirror ? theme.mirrorBlockBody : theme.inkstoneBody}
          map={stoneTex?.map}
          bumpMap={stoneTex?.bumpMap}
          bumpScale={isMirror ? 0.01 : 0.014}
          roughnessMap={stoneTex?.roughnessMap}
          emissive={isMirror ? '#000000' : theme.inkstoneEmissive}
          emissiveIntensity={isMirror ? 0 : theme.inkstoneEmissiveInt}
          roughness={isMirror ? 0.78 : 0.96}
          metalness={isMirror ? 0.06 : 0.12}
        />
      </mesh>

      {/* Top bevel crown (plus invisible upper hitbox for Mirror Block so tapping the mirror crest works cleanly) */}
      {isMirror ? (
        <>
          <mesh geometry={MIRROR_CROWN_GEOM} position={[0, 0.705, 0]} castShadow receiveShadow onClick={handleClick}>
            <meshStandardMaterial
              color={theme.mirrorBlockCrown}
              map={stoneTex?.map}
              bumpMap={stoneTex?.bumpMap}
              bumpScale={0.008}
              roughnessMap={stoneTex?.roughnessMap}
              roughness={0.72}
              metalness={0.06}
            />
          </mesh>
          {/* Upper clickable volume covering the raised 45-degree mirror ridge */}
          <mesh position={[0, 0.81, 0]} onClick={handleClick}>
            <boxGeometry args={[0.74, 0.24, 0.74]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
          {/* Double-sided 45-degree glazed cyan & gilded gold mirror ridge strictly aligned with optics.ts */}
          <group rotation={[0, mirrorRotY, 0]}>
            <mesh geometry={MIRROR_CHANNEL_GEOM} position={[0, 0.735, 0]} raycast={NOOP_RAYCAST} material={grooveMat} />
            <mesh geometry={MIRROR_TOP_RAIL_GEOM} position={[0, 0.935, 0]} raycast={NOOP_RAYCAST} material={mirrorGoldMat} />
            <mesh geometry={MIRROR_SIDE_RAIL_GEOM} position={[-0.51, 0.54, 0]} raycast={NOOP_RAYCAST} material={mirrorGoldMat} />
            <mesh geometry={MIRROR_SIDE_RAIL_GEOM} position={[0.51, 0.54, 0]} raycast={NOOP_RAYCAST} material={mirrorGoldMat} />
            <mesh geometry={MIRROR_CORE_GEOM} position={[0, 0.57, 0]} castShadow raycast={NOOP_RAYCAST}>
              <meshStandardMaterial
                color="#7CF4FA"
                emissive="#25C6D4"
                emissiveIntensity={theme.isDark ? 0.95 : 0.62}
                roughness={0.1}
                metalness={0.28}
              />
            </mesh>
            {fresnelMirrorMat && (
              <mesh geometry={MIRROR_SHEEN_GEOM} position={[0, 0.57, 0]} raycast={NOOP_RAYCAST} material={fresnelMirrorMat} />
            )}
            <mesh geometry={MIRROR_SPINE_GEOM} position={[0, 0.96, 0]} raycast={NOOP_RAYCAST}>
              <meshBasicMaterial color="#E6FFFF" toneMapped={false} />
            </mesh>
          </group>
        </>
      ) : (
        <>
          <mesh geometry={INKSTONE_CROWN_GEOM} position={[0, 0.86, 0]} castShadow receiveShadow onClick={handleClick}>
            <meshStandardMaterial
              color={theme.inkstoneCrown}
              map={stoneTex?.map}
              bumpMap={stoneTex?.bumpMap}
              bumpScale={0.012}
              roughnessMap={stoneTex?.roughnessMap}
              emissive={theme.inkstoneEmissive}
              emissiveIntensity={theme.inkstoneEmissiveInt}
              roughness={0.9}
              metalness={0.14}
            />
          </mesh>
          <mesh geometry={INKSTONE_SEAL_GEOM} position={[0, 0.89, 0]} raycast={NOOP_RAYCAST} material={bronzeMat} />
        </>
      )}

      {/* Four slender cylindrical dark-gold corner rods & rounded upper/lower clasps */}
      {CORNERS.map(([cx, cz], idx) => (
        <group key={idx} position={[cx, 0, cz]}>
          <mesh
            geometry={isMirror ? CORNER_ROD_MIRROR_GEOM : CORNER_ROD_INK_GEOM}
            position={[0, isMirror ? 0.34 : 0.42, 0]}
            raycast={NOOP_RAYCAST}
            material={bronzeMat}
          />
          <mesh
            geometry={CORNER_CLASP_GEOM}
            position={[0, isMirror ? 0.65 : 0.8, 0]}
            raycast={NOOP_RAYCAST}
            material={claspMat}
          />
          <mesh geometry={CORNER_CLASP_GEOM} position={[0, 0.055, 0]} raycast={NOOP_RAYCAST} material={claspMat} />
        </group>
      ))}

      {/* Four-sided recessed push-handle grooves & smooth cylindrical bronze grip bars */}
      {FACES.map((face, idx) => (
        <group
          key={idx}
          position={[face.pos[0], isMirror ? 0.34 : face.pos[1], face.pos[2]]}
          rotation={face.rot}
        >
          {FRAME_BARS.map((bar, bIdx) => (
            <mesh
              key={bIdx}
              geometry={
                bar.isVertical
                  ? isMirror
                    ? FRAME_V_MIRROR_GEOM
                    : FRAME_V_INK_GEOM
                  : FRAME_H_GEOM
              }
              position={[bar.pos[0], isMirror ? bar.pos[1] * 0.8 : bar.pos[1], bar.pos[2]]}
              raycast={NOOP_RAYCAST}
              material={reliefCrownMat}
            />
          ))}
          <mesh
            geometry={isMirror ? GRIP_GROOVE_MIRROR_GEOM : GRIP_GROOVE_INK_GEOM}
            position={[0, 0, -0.002]}
            raycast={NOOP_RAYCAST}
            material={grooveMat}
          />
          <mesh
            geometry={GRIP_HANDLE_GEOM}
            position={[0, 0, 0.012]}
            rotation={[0, 0, Math.PI / 2]}
            raycast={NOOP_RAYCAST}
            material={bronzeMat}
          />
        </group>
      ))}

      {/* 3D push direction targets & arrows when multiple directions are reachable */}
      {pendingDirs &&
        pendingDirs.map((dir) => {
          const [dx, , dz] = DIR_VECTORS[dir];
          const rotY = dirToRotationY(dir);
          return (
            <group
              key={`push-${dir}`}
              position={[dx, 0, dz]}
              rotation={[0, rotY, 0]}
              onClick={(e) => {
                e.stopPropagation();
                if (!pointerGesture.isCleanTap(e)) return;
                onPickDir(block.id, dir);
              }}
            >
              <mesh position={[0, 0.44, 0]}>
                <boxGeometry args={[0.94, 0.88, 0.94]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
              </mesh>
              <mesh position={[0, 0.035, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[0.78, 0.78]} />
                <meshBasicMaterial color="#C86D51" transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} />
              </mesh>
              <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 4]} raycast={NOOP_RAYCAST}>
                <ringGeometry args={[0.48, 0.56, 4]} />
                <meshBasicMaterial color="#E87A56" transparent opacity={0.92} depthWrite={false} side={THREE.DoubleSide} />
              </mesh>
              <group position={[-0.12, 0.48, 0]}>
                <mesh position={[0.08, 0, 0]} rotation={[0, 0, -Math.PI / 2]} raycast={NOOP_RAYCAST}>
                  <coneGeometry args={[0.2, 0.38, 12]} />
                  <meshStandardMaterial color="#C86D51" emissive="#D95B43" emissiveIntensity={0.5} roughness={0.38} />
                </mesh>
                <mesh
                  geometry={PUSH_SHAFT_GEOM}
                  position={[-0.16, 0, 0]}
                  rotation={[0, 0, Math.PI / 2]}
                  raycast={NOOP_RAYCAST}
                >
                  <meshStandardMaterial color="#F6C667" emissive="#E6A938" emissiveIntensity={0.45} />
                </mesh>
              </group>
            </group>
          );
        })}
    </group>
  );
}
