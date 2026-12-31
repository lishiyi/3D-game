import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { PrismFacing, VerticalPrismDef } from '../core/types';
import { animationClock, useGameStore } from '../store/useGameStore';
import { ContactShadow } from './ContactShadow';
import {
  getBrassDialTexture,
  getSharedBrassMaterial,
  getSharedFresnelCrystalMaterial,
} from './proceduralMaterials';
import { getWoodTextureSet } from './gardenAssets';
import {
  adjustCanvasInteractiveHover,
  getLongPressChargeProgress,
} from './interactionFeedback';
import { NOOP_RAYCAST, pointerGesture } from './sceneUtils';
import {
  getChamferedCylinderGeometry,
  getRoundedBoxGeometry,
} from './roundedGeometries';
import type { SceneTheme } from './themes';
import { useLongPressPreview } from './useLongPressPreview';

const OCTAGON_RADIUS = 0.41;
const OCTAGON_SIDE_LEN = 2 * OCTAGON_RADIUS * Math.sin(Math.PI / 8) + 0.03;

const VP_BASE_GEOM = getChamferedCylinderGeometry(0.42, 0.45, 0.12, 24, 0.018);
const VP_INNER_BASE_GEOM = getChamferedCylinderGeometry(0.35, 0.38, 0.04, 24, 0.008);
const VP_REAR_WALL_GEOM = getRoundedBoxGeometry(0.68, 0.72, 0.1, 0.034, 1);
const VP_SIDE_WALL_GEOM = getRoundedBoxGeometry(0.09, 0.72, 0.6, 0.03, 1);
const VP_POST_GEOM = getChamferedCylinderGeometry(0.024, 0.024, 0.72, 10, 0.005);
const VP_FRONT_RAIL_GEOM = getRoundedBoxGeometry(0.7, 0.042, 0.062, 0.016, 1);
const VP_UP_BACK_GEOM = getRoundedBoxGeometry(0.54, 0.64, 0.062, 0.022, 1);
const VP_UP_CORE_GEOM = getRoundedBoxGeometry(0.48, 0.56, 0.046, 0.016, 1);
const VP_UP_SHELL_GEOM = getRoundedBoxGeometry(0.54, 0.62, 0.092, 0.028, 2);
const VP_UP_BEZEL_GEOM = getRoundedBoxGeometry(0.56, 0.038, 0.096, 0.014, 1);
const VP_TICK_GEOM = getRoundedBoxGeometry(0.24, 0.06, 0.1, 0.018, 1);

const VP_OCT_SEG_GEOM = getRoundedBoxGeometry(OCTAGON_SIDE_LEN, 0.095, 0.078, 0.024, 1);
const VP_CANOPY_GEOM = getChamferedCylinderGeometry(0.24, 0.47, 0.14, 12, 0.022);
const VP_DOWN_REAR_GEOM = getRoundedBoxGeometry(0.58, 0.66, 0.088, 0.03, 1);
const VP_DOWN_STRUT_GEOM = getChamferedCylinderGeometry(0.024, 0.024, 0.68, 10, 0.005);
const VP_DOWN_BACK_GEOM = getRoundedBoxGeometry(0.52, 0.6, 0.062, 0.022, 1);
const VP_DOWN_CORE_GEOM = getRoundedBoxGeometry(0.46, 0.52, 0.046, 0.016, 1);
const VP_DOWN_SHELL_GEOM = getRoundedBoxGeometry(0.52, 0.58, 0.092, 0.028, 2);
const VP_DOWN_BEZEL_GEOM = getRoundedBoxGeometry(0.54, 0.038, 0.092, 0.014, 1);

/**
 * 4-facing Vertical Prism ('up' = sky-tilted mirror on brass base; 'down' = suspended
 * hollow octagonal light-well ring with lacquer canopy and 45deg downward mirror).
 */
export function VerticalPrismMesh({
  verticalPrism,
  facing,
  isSelected,
  theme,
  onInteract,
}: {
  verticalPrism: VerticalPrismDef;
  facing: PrismFacing;
  isSelected: boolean;
  theme: SceneTheme;
  onInteract: (id: string) => void;
}) {
  const [x, y, z] = verticalPrism.pos;
  const isUp = verticalPrism.tilt === 'up';
  const [hovered, setHovered] = useState(false);

  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const rejectShake = useGameStore((s) => s.rejectShake);
  const { handlePointerDown, consumeSuppressedClick } = useLongPressPreview(
    'verticalPrism',
    verticalPrism.id,
  );

  const brassMat = getSharedBrassMaterial('#C5A059');
  const agedBronzeMat = getSharedBrassMaterial('#8A6D3B');
  const fresnelCrystalMat = getSharedFresnelCrystalMaterial('verticalPrism');
  const dialTex = getBrassDialTexture();
  const woodTex = getWoodTextureSet();

  const rotorRef = useRef<THREE.Group>(null);
  const rootRef = useRef<THREE.Group>(null);
  const chargeRingRef = useRef<THREE.Mesh>(null);
  const chargeMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const shakeStartRef = useRef<{ id: number; time: number }>({ id: 0, time: 0 });

  useEffect(() => {
    if (!hovered) return;
    adjustCanvasInteractiveHover(1);
    return () => adjustCanvasInteractiveHover(-1);
  }, [hovered]);

  // Precompute 8 perimeter segments for the hollow octagonal bronze light-well ring (tilt === 'down')
  const octagonSegments = useMemo(() => {
    const segs: Array<{ pos: [number, number, number]; rotY: number }> = [];
    const sides = 8;
    const apothem = OCTAGON_RADIUS * Math.cos(Math.PI / sides);
    for (let i = 0; i < sides; i += 1) {
      const a = (i + 0.5) * ((Math.PI * 2) / sides);
      segs.push({
        pos: [Math.sin(a) * apothem, 0.14, Math.cos(a) * apothem],
        rotY: a,
      });
    }
    return segs;
  }, []);

  useFrame(({ clock }) => {
    const rotor = rotorRef.current;
    const root = rootRef.current;
    if (!rotor || !root) return;

    let targetRotY = -facing * (Math.PI / 2);

    if (
      activeAnimation &&
      activeAnimation.verticalPrismAnim &&
      activeAnimation.verticalPrismAnim.verticalPrismId === verticalPrism.id &&
      animationClock.animId === activeAnimation.id
    ) {
      const fromAngle = -activeAnimation.verticalPrismAnim.fromFacing * (Math.PI / 2);
      if (visualPhase === 'walk') {
        targetRotY = fromAngle;
      } else if (activeAnimation.actionDurationSec > 0) {
        const actionElapsed = Math.max(0, animationClock.elapsed - activeAnimation.walkDurationSec);
        const t = THREE.MathUtils.clamp(actionElapsed / activeAnimation.actionDurationSec, 0, 1);
        const c4 = (2 * Math.PI) / 3;
        const eased =
          t === 0 || t === 1
            ? t
            : Math.pow(2, -9 * t) * Math.sin((t * 8 - 0.75) * c4) * 0.25 + 1;
        targetRotY = fromAngle - (Math.PI / 2) * eased;
      }
    }

    rotor.rotation.y = targetRotY;

    let shakeX = 0;
    if (
      rejectShake &&
      rejectShake.targetType === 'verticalPrism' &&
      rejectShake.targetId === verticalPrism.id
    ) {
      const now = clock.getElapsedTime();
      if (shakeStartRef.current.id !== rejectShake.id) {
        shakeStartRef.current = { id: rejectShake.id, time: now };
      }
      const dt = now - shakeStartRef.current.time;
      if (dt < 0.28 && !deterministicMode) {
        shakeX = Math.sin(dt * 48) * 0.07 * (1 - dt / 0.28);
      }
    }
    root.position.set(x + shakeX, y, z);

    if (chargeRingRef.current && chargeMatRef.current) {
      const progress = deterministicMode
        ? 0
        : getLongPressChargeProgress('verticalPrism', verticalPrism.id, performance.now());
      chargeRingRef.current.visible = progress > 0;
      if (progress > 0) {
        const s = 0.72 + progress * 0.42;
        chargeRingRef.current.scale.set(s, s, 1);
        chargeMatRef.current.opacity = 0.28 + progress * 0.68;
      }
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (consumeSuppressedClick()) return;
    if (!pointerGesture.isCleanTap(e)) return;
    onInteract(verticalPrism.id);
  };

  const showArcHint = hovered || isSelected;

  return (
    <group
      ref={rootRef}
      position={[x, y, z]}
      onPointerDown={handlePointerDown}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
      onClick={handleClick}
    >
      {/* Full-volume transparent hit target preventing mobile tap pass-through */}
      <mesh position={[0, 0.5, 0]}>
        <boxGeometry args={[0.88, 0.96, 0.88]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {/* Long-press optical preview charge ring */}
      <mesh
        ref={chargeRingRef}
        visible={false}
        position={[0, isUp ? 0.055 : 0.155, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={NOOP_RAYCAST}
        renderOrder={6}
      >
        <ringGeometry args={[0.42, 0.54, 24]} />
        <meshBasicMaterial
          ref={chargeMatRef}
          color="#5CE1E6"
          transparent
          opacity={0}
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
      {isUp ? (
        <>
          <ContactShadow theme={theme} size={1.06} />

          {/* Brass circular chamfered turntable base (#C5A059) */}
          <mesh geometry={VP_BASE_GEOM} position={[0, 0.06, 0]} castShadow receiveShadow material={brassMat} />
          <mesh geometry={VP_INNER_BASE_GEOM} position={[0, 0.13, 0]} raycast={NOOP_RAYCAST}>
            <meshStandardMaterial color="#384A43" roughness={0.54} metalness={0.38} />
          </mesh>
          {dialTex && (
            <mesh position={[0, 0.124, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <planeGeometry args={[0.84, 0.84]} />
              <meshBasicMaterial map={dialTex} transparent opacity={0.86} depthWrite={false} />
            </mesh>
          )}

          {/* Rotating 45deg sky-tilted jade mirror housing (local -Z = horizontal open aperture) */}
          <group ref={rotorRef} rotation={[0, -facing * (Math.PI / 2), 0]}>
            {/* Three softly beveled dark iron shield walls: rear (+Z) and sides (-X, +X) */}
            <mesh geometry={VP_REAR_WALL_GEOM} position={[0, 0.49, 0.31]} castShadow receiveShadow>
              <meshStandardMaterial color="#35312E" roughness={0.72} metalness={0.34} />
            </mesh>
            <mesh geometry={VP_SIDE_WALL_GEOM} position={[-0.31, 0.49, 0.04]} castShadow receiveShadow>
              <meshStandardMaterial color="#3E3833" roughness={0.72} metalness={0.32} />
            </mesh>
            <mesh geometry={VP_SIDE_WALL_GEOM} position={[0.31, 0.49, 0.04]} castShadow receiveShadow>
              <meshStandardMaterial color="#3E3833" roughness={0.72} metalness={0.32} />
            </mesh>

            {/* Brass cylindrical corner pillars & beveled front rail */}
            <mesh geometry={VP_POST_GEOM} position={[-0.33, 0.5, -0.25]} raycast={NOOP_RAYCAST} material={brassMat} />
            <mesh geometry={VP_POST_GEOM} position={[0.33, 0.5, -0.25]} raycast={NOOP_RAYCAST} material={brassMat} />
            <mesh geometry={VP_FRONT_RAIL_GEOM} position={[0, 0.165, -0.24]} raycast={NOOP_RAYCAST} material={brassMat} />

            {/* 45deg upward-tilted beveled ice-cyan crystal mirror */}
            <group position={[0, 0.47, 0.01]} rotation={[Math.PI / 4, 0, 0]}>
              <mesh geometry={VP_UP_BACK_GEOM} position={[0, 0, 0.055]} castShadow>
                <meshStandardMaterial color="#27313B" roughness={0.72} metalness={0.34} />
              </mesh>
              <mesh geometry={VP_UP_CORE_GEOM} position={[0, 0, -0.01]} raycast={NOOP_RAYCAST}>
                <meshStandardMaterial
                  color="#B2F4FF"
                  emissive="#4ACBE8"
                  emissiveIntensity={0.78}
                  roughness={0.12}
                  metalness={0.22}
                />
              </mesh>
              <mesh geometry={VP_UP_SHELL_GEOM} position={[0, 0, -0.02]} castShadow material={fresnelCrystalMat} />
              <mesh position={[0, 0.02, -0.068]} rotation={[0, 0, -0.45]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[0.11, 0.54]} />
                <meshBasicMaterial color="#F2FEFF" transparent opacity={0.9} depthWrite={false} toneMapped={false} />
              </mesh>
              <mesh geometry={VP_UP_BEZEL_GEOM} position={[0, 0.31, -0.01]} raycast={NOOP_RAYCAST} material={brassMat} />
              <mesh geometry={VP_UP_BEZEL_GEOM} position={[0, -0.31, -0.01]} raycast={NOOP_RAYCAST} material={brassMat} />
            </group>

            {/* Top open sky aperture: dark slate bezel + bold ice-cyan-white luminous locator ring */}
            <mesh position={[0, 0.86, 0]} raycast={NOOP_RAYCAST}>
              <cylinderGeometry args={[0.355, 0.365, 0.06, 24, 1, true]} />
              <meshStandardMaterial color="#23303C" roughness={0.5} metalness={0.48} />
            </mesh>
            <mesh position={[0, 0.889, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.295, 0.365, 24]} />
              <meshStandardMaterial color="#23303C" roughness={0.48} metalness={0.48} />
            </mesh>
            <mesh position={[0, 0.896, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.21, 0.305, 24]} />
              <meshBasicMaterial
                color="#E6FDFF"
                transparent
                opacity={0.98}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[0, 0.893, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.16, 0.215, 24]} />
              <meshBasicMaterial
                color="#6BE3FF"
                transparent
                opacity={0.86}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>

            {/* Front horizontal aperture (-Z) glowing rounded ice-cyan pointer tick */}
            <mesh geometry={VP_TICK_GEOM} position={[0, 0.165, -0.38]} raycast={NOOP_RAYCAST}>
              <meshStandardMaterial color="#D8FBFF" emissive="#5CE0FF" emissiveIntensity={0.95} />
            </mesh>
          </group>
        </>
      ) : (
        <>
          {/* Suspended hollow octagonal slate-bronze beveled light-well ring frame */}
          <group>
            {octagonSegments.map((seg, idx) => (
              <mesh
                key={idx}
                geometry={VP_OCT_SEG_GEOM}
                position={seg.pos}
                rotation={[0, seg.rotY, 0]}
                castShadow
                receiveShadow
                material={agedBronzeMat}
              />
            ))}
            {/* Bottom hollow open aperture high-contrast ice-cyan-white luminous ring */}
            <mesh position={[0, 0.082, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.24, 0.345, 20]} />
              <meshBasicMaterial
                color="#E6FDFF"
                transparent
                opacity={0.98}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[0, 0.078, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.345, 0.39, 20]} />
              <meshBasicMaterial
                color="#5FDFFF"
                transparent
                opacity={0.82}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[0, 0.194, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.32, 0.425, 16]} />
              <meshStandardMaterial color="#253340" roughness={0.5} metalness={0.45} />
            </mesh>
          </group>

          {/* Rotating lacquer umbrella canopy & 45deg downward mirror */}
          <group ref={rotorRef} rotation={[0, -facing * (Math.PI / 2), 0]}>
            {/* Top deep lacquer wood chamfered umbrella canopy */}
            <mesh geometry={VP_CANOPY_GEOM} position={[0, 0.87, 0]} rotation={[0, Math.PI / 12, 0]} castShadow receiveShadow>
              <meshStandardMaterial
                color="#261E22"
                map={woodTex?.map}
                bumpMap={woodTex?.bumpMap}
                bumpScale={0.01}
                roughnessMap={woodTex?.roughnessMap}
                roughness={0.58}
                metalness={0.26}
              />
            </mesh>
            <mesh position={[0, 0.802, 0]} rotation={[0, Math.PI / 12, 0]} raycast={NOOP_RAYCAST} material={brassMat}>
              <cylinderGeometry args={[0.475, 0.485, 0.032, 12, 1, true]} />
            </mesh>
            <mesh position={[0, 0.946, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.115, 0.18, 20]} />
              <meshBasicMaterial color="#E6FDFF" side={THREE.DoubleSide} toneMapped={false} />
            </mesh>
            <mesh position={[0, 0.96, 0]} castShadow raycast={NOOP_RAYCAST}>
              <cylinderGeometry args={[0.036, 0.075, 0.06, 12]} />
              <meshStandardMaterial color="#253340" roughness={0.45} metalness={0.5} />
            </mesh>
            <mesh position={[0, 0.952, -0.25]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <coneGeometry args={[0.095, 0.18, 3]} />
              <meshBasicMaterial color="#78ECFF" toneMapped={false} />
            </mesh>

            {/* Beveled dark rear shield (+Z) + slender cylindrical bronze suspension struts */}
            <mesh geometry={VP_DOWN_REAR_GEOM} position={[0, 0.5, 0.33]} castShadow>
              <meshStandardMaterial color="#2B323A" roughness={0.72} metalness={0.34} />
            </mesh>
            <mesh geometry={VP_DOWN_STRUT_GEOM} position={[-0.31, 0.49, 0.14]} raycast={NOOP_RAYCAST} material={brassMat} />
            <mesh geometry={VP_DOWN_STRUT_GEOM} position={[0.31, 0.49, 0.14]} raycast={NOOP_RAYCAST} material={brassMat} />

            {/* 45deg downward-tilted beveled ice-cyan crystal mirror */}
            <group position={[0, 0.5, 0.01]} rotation={[-Math.PI / 4, 0, 0]}>
              <mesh geometry={VP_DOWN_BACK_GEOM} position={[0, 0, 0.055]} castShadow>
                <meshStandardMaterial color="#27313B" roughness={0.72} metalness={0.32} />
              </mesh>
              <mesh geometry={VP_DOWN_CORE_GEOM} position={[0, 0, -0.01]} raycast={NOOP_RAYCAST}>
                <meshStandardMaterial
                  color="#B8F6FF"
                  emissive="#4ACBE8"
                  emissiveIntensity={0.8}
                  roughness={0.12}
                  metalness={0.22}
                />
              </mesh>
              <mesh geometry={VP_DOWN_SHELL_GEOM} position={[0, 0, -0.02]} castShadow material={fresnelCrystalMat} />
              <mesh position={[0, 0.02, -0.068]} rotation={[0, 0, 0.45]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[0.11, 0.5]} />
                <meshBasicMaterial color="#F2FEFF" transparent opacity={0.9} depthWrite={false} toneMapped={false} />
              </mesh>
              <mesh geometry={VP_DOWN_BEZEL_GEOM} position={[0, 0.29, -0.01]} raycast={NOOP_RAYCAST} material={brassMat} />
              <mesh geometry={VP_DOWN_BEZEL_GEOM} position={[0, -0.29, -0.01]} raycast={NOOP_RAYCAST} material={brassMat} />
            </group>

            {/* Front horizontal aperture (-Z) glowing rounded ice-cyan pointer bar */}
            <mesh geometry={VP_TICK_GEOM} position={[0, 0.17, -0.4]} raycast={NOOP_RAYCAST}>
              <meshStandardMaterial color="#DFFBFF" emissive="#64E4FF" emissiveIntensity={0.95} />
            </mesh>
          </group>
        </>
      )}

      {/* Hover / selected clockwise +90° arc cue */}
      {showArcHint && (
        <group position={[0, isUp ? 0.04 : 0.14, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <ringGeometry args={[0.48, 0.55, 24, 1, 0, Math.PI * 1.35]} />
            <meshBasicMaterial color="#C86D51" transparent opacity={0.92} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0.515, 0.01, 0.06]} rotation={[Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <coneGeometry args={[0.075, 0.15, 8]} />
            <meshBasicMaterial color="#C86D51" />
          </mesh>
        </group>
      )}
    </group>
  );
}
