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
import type { SceneTheme } from './themes';
import { useLongPressPreview } from './useLongPressPreview';

const OCTAGON_RADIUS = 0.41;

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
    const segs: Array<{ pos: [number, number, number]; rotY: number; len: number }> = [];
    const sides = 8;
    const sideLen = 2 * OCTAGON_RADIUS * Math.sin(Math.PI / sides) + 0.03;
    const apothem = OCTAGON_RADIUS * Math.cos(Math.PI / sides);
    for (let i = 0; i < sides; i += 1) {
      const a = (i + 0.5) * ((Math.PI * 2) / sides);
      segs.push({
        pos: [Math.sin(a) * apothem, 0.14, Math.cos(a) * apothem],
        rotY: a,
        len: sideLen,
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

          {/* Brass circular turntable base (#C5A059) */}
          <mesh position={[0, 0.06, 0]} castShadow receiveShadow material={brassMat}>
            <cylinderGeometry args={[0.42, 0.45, 0.12, 24]} />
          </mesh>
          <mesh position={[0, 0.13, 0]} raycast={NOOP_RAYCAST}>
            <cylinderGeometry args={[0.35, 0.38, 0.04, 24]} />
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
            {/* Three dark iron shield walls: rear (+Z) and sides (-X, +X) */}
            <mesh position={[0, 0.49, 0.31]} castShadow receiveShadow>
              <boxGeometry args={[0.68, 0.72, 0.1]} />
              <meshStandardMaterial color="#35312E" roughness={0.72} metalness={0.34} />
            </mesh>
            <mesh position={[-0.31, 0.49, 0.04]} castShadow receiveShadow>
              <boxGeometry args={[0.09, 0.72, 0.6]} />
              <meshStandardMaterial color="#3E3833" roughness={0.72} metalness={0.32} />
            </mesh>
            <mesh position={[0.31, 0.49, 0.04]} castShadow receiveShadow>
              <boxGeometry args={[0.09, 0.72, 0.6]} />
              <meshStandardMaterial color="#3E3833" roughness={0.72} metalness={0.32} />
            </mesh>

            {/* Brass edge rails & corner pillars framing the open front & top apertures */}
            <mesh position={[-0.33, 0.5, -0.25]} raycast={NOOP_RAYCAST} material={brassMat}>
              <boxGeometry args={[0.045, 0.72, 0.045]} />
            </mesh>
            <mesh position={[0.33, 0.5, -0.25]} raycast={NOOP_RAYCAST} material={brassMat}>
              <boxGeometry args={[0.045, 0.72, 0.045]} />
            </mesh>
            <mesh position={[0, 0.165, -0.24]} raycast={NOOP_RAYCAST} material={brassMat}>
              <boxGeometry args={[0.7, 0.04, 0.06]} />
            </mesh>

            {/* 45deg upward-tilted ice-cyan crystal mirror (+45deg around X: normal points +Y & -Z) */}
            <group position={[0, 0.47, 0.01]} rotation={[Math.PI / 4, 0, 0]}>
              <mesh position={[0, 0, 0.055]} castShadow>
                <boxGeometry args={[0.54, 0.64, 0.06]} />
                <meshStandardMaterial color="#27313B" roughness={0.72} metalness={0.34} />
              </mesh>
              <mesh position={[0, 0, -0.01]} raycast={NOOP_RAYCAST}>
                <boxGeometry args={[0.48, 0.56, 0.045]} />
                <meshStandardMaterial
                  color="#B2F4FF"
                  emissive="#4ACBE8"
                  emissiveIntensity={0.78}
                  roughness={0.12}
                  metalness={0.22}
                />
              </mesh>
              <mesh position={[0, 0, -0.02]} castShadow material={fresnelCrystalMat}>
                <boxGeometry args={[0.54, 0.62, 0.09]} />
              </mesh>
              {/* Crisp diagonal mirror specular highlight strip for instant tilt readability */}
              <mesh position={[0, 0.02, -0.068]} rotation={[0, 0, -0.45]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[0.11, 0.54]} />
                <meshBasicMaterial color="#F2FEFF" transparent opacity={0.9} depthWrite={false} toneMapped={false} />
              </mesh>
              {/* Brass bezel around tilted mirror */}
              <mesh position={[0, 0.31, -0.01]} raycast={NOOP_RAYCAST} material={brassMat}>
                <boxGeometry args={[0.56, 0.036, 0.095]} />
              </mesh>
              <mesh position={[0, -0.31, -0.01]} raycast={NOOP_RAYCAST} material={brassMat}>
                <boxGeometry args={[0.56, 0.036, 0.095]} />
              </mesh>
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

            {/* Front horizontal aperture (-Z) glowing ice-cyan pointer tick */}
            <mesh position={[0, 0.165, -0.38]} raycast={NOOP_RAYCAST}>
              <boxGeometry args={[0.24, 0.058, 0.1]} />
              <meshStandardMaterial color="#D8FBFF" emissive="#5CE0FF" emissiveIntensity={0.95} />
            </mesh>
          </group>
        </>
      ) : (
        <>
          {/* Suspended hollow octagonal slate-bronze light-well ring frame (open bottom, NO base / NO shadow) */}
          <group>
            {octagonSegments.map((seg, idx) => (
              <mesh
                key={idx}
                position={seg.pos}
                rotation={[0, seg.rotY, 0]}
                castShadow
                receiveShadow
                material={agedBronzeMat}
              >
                <boxGeometry args={[seg.len, 0.095, 0.075]} />
              </mesh>
            ))}
            {/* Bottom hollow open aperture high-contrast ice-cyan-white luminous ring */}
            <mesh position={[0, 0.082, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.24, 0.345, 16]} />
              <meshBasicMaterial
                color="#E6FDFF"
                transparent
                opacity={0.98}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[0, 0.078, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.345, 0.39, 16]} />
              <meshBasicMaterial
                color="#5FDFFF"
                transparent
                opacity={0.82}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[0, 0.194, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.32, 0.425, 8]} />
              <meshStandardMaterial color="#253340" roughness={0.5} metalness={0.45} />
            </mesh>
          </group>

          {/* Rotating lacquer umbrella canopy & 45deg downward mirror (local -Z = horizontal open aperture) */}
          <group ref={rotorRef} rotation={[0, -facing * (Math.PI / 2), 0]}>
            {/* Top deep lacquer wood umbrella canopy blocking upward/overhead stray light */}
            <mesh position={[0, 0.87, 0]} rotation={[0, Math.PI / 8, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.24, 0.47, 0.14, 8]} />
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
            {/* Ice-cyan eaves trim & canopy micro-emblem (luminous hollow ring + chevron) */}
            <mesh position={[0, 0.802, 0]} rotation={[0, Math.PI / 8, 0]} raycast={NOOP_RAYCAST} material={brassMat}>
              <cylinderGeometry args={[0.475, 0.485, 0.032, 8, 1, true]} />
            </mesh>
            <mesh position={[0, 0.946, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.115, 0.18, 16]} />
              <meshBasicMaterial color="#E6FDFF" side={THREE.DoubleSide} toneMapped={false} />
            </mesh>
            <mesh position={[0, 0.96, 0]} castShadow raycast={NOOP_RAYCAST}>
              <cylinderGeometry args={[0.036, 0.075, 0.06, 8]} />
              <meshStandardMaterial color="#253340" roughness={0.45} metalness={0.5} />
            </mesh>
            {/* Top canopy aperture direction chevron cue pointing toward -Z so facing reads from high iso angle */}
            <mesh position={[0, 0.952, -0.25]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <coneGeometry args={[0.095, 0.18, 3]} />
              <meshBasicMaterial color="#78ECFF" toneMapped={false} />
            </mesh>

            {/* Dark rear shield (+Z) + two slender bronze suspension struts connecting canopy to ring */}
            <mesh position={[0, 0.5, 0.33]} castShadow>
              <boxGeometry args={[0.58, 0.66, 0.085]} />
              <meshStandardMaterial color="#2B323A" roughness={0.72} metalness={0.34} />
            </mesh>
            <mesh position={[-0.31, 0.49, 0.14]} raycast={NOOP_RAYCAST} material={brassMat}>
              <boxGeometry args={[0.045, 0.68, 0.045]} />
            </mesh>
            <mesh position={[0.31, 0.49, 0.14]} raycast={NOOP_RAYCAST} material={brassMat}>
              <boxGeometry args={[0.045, 0.68, 0.045]} />
            </mesh>

            {/* 45deg downward-tilted ice-cyan crystal mirror (-45deg around X: normal points -Y & -Z) */}
            <group position={[0, 0.5, 0.01]} rotation={[-Math.PI / 4, 0, 0]}>
              <mesh position={[0, 0, 0.055]} castShadow>
                <boxGeometry args={[0.52, 0.6, 0.06]} />
                <meshStandardMaterial color="#27313B" roughness={0.72} metalness={0.32} />
              </mesh>
              <mesh position={[0, 0, -0.01]} raycast={NOOP_RAYCAST}>
                <boxGeometry args={[0.46, 0.52, 0.045]} />
                <meshStandardMaterial
                  color="#B8F6FF"
                  emissive="#4ACBE8"
                  emissiveIntensity={0.8}
                  roughness={0.12}
                  metalness={0.22}
                />
              </mesh>
              <mesh position={[0, 0, -0.02]} castShadow material={fresnelCrystalMat}>
                <boxGeometry args={[0.52, 0.58, 0.09]} />
              </mesh>
              {/* Crisp diagonal mirror specular highlight strip */}
              <mesh position={[0, 0.02, -0.068]} rotation={[0, 0, 0.45]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[0.11, 0.5]} />
                <meshBasicMaterial color="#F2FEFF" transparent opacity={0.9} depthWrite={false} toneMapped={false} />
              </mesh>
              <mesh position={[0, 0.29, -0.01]} raycast={NOOP_RAYCAST} material={brassMat}>
                <boxGeometry args={[0.54, 0.036, 0.09]} />
              </mesh>
              <mesh position={[0, -0.29, -0.01]} raycast={NOOP_RAYCAST} material={brassMat}>
                <boxGeometry args={[0.54, 0.036, 0.09]} />
              </mesh>
            </group>

            {/* Front horizontal aperture (-Z) glowing ice-cyan pointer bar on the bronze ring */}
            <mesh position={[0, 0.17, -0.4]} raycast={NOOP_RAYCAST}>
              <boxGeometry args={[0.24, 0.062, 0.095]} />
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
