import { useEffect, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { coordKey } from '../core/grid';
import type { Coord3D, LevelTile, PrismFacing, SplitterDef } from '../core/types';
import { animationClock, useGameStore } from '../store/useGameStore';
import { easeLift, NOOP_RAYCAST, pointerGesture } from './sceneUtils';
import { ContactShadow } from './ContactShadow';
import {
  buildPbrTriple,
  getBrassDialTexture,
  getGypsumTextureSet,
  getSharedBrassMaterial,
  getSharedFresnelCrystalMaterial,
  hash2D,
  smoothstep,
  type PbrTextureSet,
} from './proceduralMaterials';
import type { SceneTheme } from './themes';
import {
  adjustCanvasInteractiveHover,
  getLongPressChargeProgress,
} from './interactionFeedback';
import {
  getChamferedCylinderGeometry,
  getRoundedBoxGeometry,
} from './roundedGeometries';
import { useLongPressPreview } from './useLongPressPreview';

const SPLITTER_BASE_GEOM = getChamferedCylinderGeometry(0.42, 0.45, 0.12, 6, 0.018);
const SPLITTER_INNER_BASE_GEOM = getChamferedCylinderGeometry(0.35, 0.38, 0.04, 6, 0.008);
const SPLITTER_BACKPLATE_GEOM = getRoundedBoxGeometry(0.72, 0.66, 0.12, 0.04, 2);
const SPLITTER_CROWN_BAR_GEOM = getRoundedBoxGeometry(0.78, 0.068, 0.17, 0.024, 1);
const SPLITTER_CROWN_STEM_GEOM = getRoundedBoxGeometry(0.17, 0.068, 0.4, 0.024, 1);
const SPLITTER_INLAY_BAR_GEOM = getRoundedBoxGeometry(0.68, 0.022, 0.082, 0.009, 1);
const SPLITTER_INLAY_STEM_GEOM = getRoundedBoxGeometry(0.082, 0.022, 0.34, 0.009, 1);
const SPLITTER_POST_GEOM = getChamferedCylinderGeometry(0.018, 0.018, 0.68, 10, 0.004);
const SPLITTER_LOWER_MOLD_GEOM = getRoundedBoxGeometry(0.66, 0.032, 0.12, 0.012, 1);
const SPLITTER_WING_CORE_GEOM = getRoundedBoxGeometry(0.38, 0.56, 0.058, 0.018, 1);
const SPLITTER_WING_SHELL_GEOM = getRoundedBoxGeometry(0.48, 0.64, 0.105, 0.028, 2);
const SPLITTER_TICK_N_GEOM = getRoundedBoxGeometry(0.22, 0.055, 0.11, 0.018, 1);
const SPLITTER_TICK_EW_GEOM = getRoundedBoxGeometry(0.1, 0.05, 0.16, 0.016, 1);

const LIFT_BASE_GEOM = getRoundedBoxGeometry(0.94, 0.86, 0.94, 0.1, 1, 0.06);
const LIFT_SKIRT_GEOM = getChamferedCylinderGeometry(0.525, 0.545, 0.12, 8, 0.02);
const LIFT_GOLD_BAND1_GEOM = getRoundedBoxGeometry(0.96, 0.034, 0.96, 0.1, 1, 0.014);
const LIFT_GOLD_BAND2_GEOM = getRoundedBoxGeometry(0.965, 0.028, 0.965, 0.1, 1, 0.012);
const LIFT_COLLAR_GEOM = getRoundedBoxGeometry(0.96, 0.058, 0.96, 0.1, 1, 0.022);
const LIFT_SENSOR_GEOM = getRoundedBoxGeometry(0.14, 0.044, 0.14, 0.04, 1, 0.018);
const LIFT_DAIS_SKIRT_GEOM = getRoundedBoxGeometry(0.95, 0.11, 0.95, 0.105, 2, 0.042);
const LIFT_DAIS_FRAME_GEOM = getRoundedBoxGeometry(0.88, 0.06, 0.88, 0.095, 2, 0.024);
const LIFT_DAIS_TOP_GEOM = getRoundedBoxGeometry(0.74, 0.04, 0.74, 0.085, 2, 0.018);

let cachedFlutedPillarTex: PbrTextureSet | null = null;
function getFlutedPillarTextureSet(): PbrTextureSet | null {
  if (cachedFlutedPillarTex) return cachedFlutedPillarTex;
  cachedFlutedPillarTex = buildPbrTriple(128, THREE.RepeatWrapping, (u, v, px, py) => {
    const flutes = Math.cos(u * Math.PI * 2 * 16);
    const groove = smoothstep(-0.7, 0.7, flutes);
    const band = Math.abs(v - 0.1) < 0.045 || Math.abs(v - 0.9) < 0.045 ? 1 : 0;
    const grain = (hash2D(px, py, 307) - 0.5) * 8;
    const lum = 205 + groove * 46 + band * 14 + grain;
    return [lum + 4, lum, lum - 10, 96 + groove * 110 + band * 25, 118 + (1 - groove) * 65 - band * 18];
  });
  return cachedFlutedPillarTex;
}

/**
 * 4-facing T-shaped beam splitter (#6CE5E8 ice-cyan dual-45deg wedge crystal,
 * brass three-aperture turntable base #C5A059, dark backplate #4A4238).
 */
export function SplitterMesh({
  splitter,
  facing,
  isSelected,
  theme,
  onInteract,
}: {
  splitter: SplitterDef;
  facing: PrismFacing;
  isSelected: boolean;
  theme: SceneTheme;
  onInteract: (id: string) => void;
}) {
  const [x, y, z] = splitter.pos;
  const [hovered, setHovered] = useState(false);

  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const rejectShake = useGameStore((s) => s.rejectShake);
  const { handlePointerDown, consumeSuppressedClick } = useLongPressPreview(
    'splitter',
    splitter.id,
  );
  const brassMat = getSharedBrassMaterial('#C5A059');
  const fresnelCrystalMat = getSharedFresnelCrystalMaterial('splitter');
  const dialTex = getBrassDialTexture();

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

  useFrame(({ clock }) => {
    const rotor = rotorRef.current;
    const root = rootRef.current;
    if (!rotor || !root) return;

    let targetRotY = -facing * (Math.PI / 2);

    if (
      activeAnimation &&
      activeAnimation.splitterAnim &&
      activeAnimation.splitterAnim.splitterId === splitter.id &&
      animationClock.animId === activeAnimation.id
    ) {
      const fromAngle = -activeAnimation.splitterAnim.fromFacing * (Math.PI / 2);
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
    if (rejectShake && rejectShake.targetType === 'splitter' && rejectShake.targetId === splitter.id) {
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
        : getLongPressChargeProgress('splitter', splitter.id, performance.now());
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
    onInteract(splitter.id);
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
      <mesh position={[0, 0.46, 0]}>
        <boxGeometry args={[0.88, 0.92, 0.88]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {/* Long-press optical preview charge ring */}
      <mesh
        ref={chargeRingRef}
        visible={false}
        position={[0, 0.055, 0]}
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
      <ContactShadow theme={theme} size={1.08} />

      {/* Brass hexagonal chamfered turntable base (#C5A059) */}
      <mesh geometry={SPLITTER_BASE_GEOM} position={[0, 0.06, 0]} castShadow receiveShadow material={brassMat} />
      <mesh geometry={SPLITTER_INNER_BASE_GEOM} position={[0, 0.13, 0]} raycast={NOOP_RAYCAST}>
        <meshStandardMaterial color="#4D3373" roughness={0.44} metalness={0.42} />
      </mesh>
      {/* Precision compass graduation dial ring on turntable rim */}
      {dialTex && (
        <mesh position={[0, 0.124, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
          <planeGeometry args={[0.84, 0.84]} />
          <meshBasicMaterial map={dialTex} transparent opacity={0.85} depthWrite={false} />
        </mesh>
      )}

      {/* Rotating dual-45° amethyst wedge crystal & beveled backplate */}
      <group ref={rotorRef} rotation={[0, -facing * (Math.PI / 2), 0]}>
        <mesh geometry={SPLITTER_BACKPLATE_GEOM} position={[0, 0.48, 0.25]} castShadow receiveShadow>
          <meshStandardMaterial color="#3B2E47" roughness={0.7} metalness={0.32} />
        </mesh>
        <mesh geometry={SPLITTER_CROWN_BAR_GEOM} position={[0, 0.845, 0.06]} raycast={NOOP_RAYCAST}>
          <meshStandardMaterial color="#3E2B52" roughness={0.5} metalness={0.4} />
        </mesh>
        <mesh geometry={SPLITTER_CROWN_STEM_GEOM} position={[0, 0.845, -0.14]} raycast={NOOP_RAYCAST}>
          <meshStandardMaterial color="#3E2B52" roughness={0.5} metalness={0.4} />
        </mesh>
        <mesh geometry={SPLITTER_INLAY_BAR_GEOM} position={[0, 0.884, 0.06]} raycast={NOOP_RAYCAST}>
          <meshBasicMaterial color="#F2DCFF" toneMapped={false} />
        </mesh>
        <mesh geometry={SPLITTER_INLAY_STEM_GEOM} position={[0, 0.884, -0.14]} raycast={NOOP_RAYCAST}>
          <meshBasicMaterial color="#F2DCFF" toneMapped={false} />
        </mesh>
        <mesh geometry={SPLITTER_POST_GEOM} position={[-0.33, 0.48, 0.15]} raycast={NOOP_RAYCAST} material={brassMat} />
        <mesh geometry={SPLITTER_POST_GEOM} position={[0.33, 0.48, 0.15]} raycast={NOOP_RAYCAST} material={brassMat} />
        <mesh geometry={SPLITTER_LOWER_MOLD_GEOM} position={[0, 0.175, -0.02]} raycast={NOOP_RAYCAST} material={brassMat} />

        {/* Left 45° reflective amethyst crystal wing */}
        <mesh
          geometry={SPLITTER_WING_CORE_GEOM}
          position={[-0.16, 0.48, -0.02]}
          rotation={[0, Math.PI / 4, 0]}
          raycast={NOOP_RAYCAST}
        >
          <meshStandardMaterial
            color="#D1B0FF"
            emissive="#8F57F2"
            emissiveIntensity={0.82}
            roughness={0.12}
            metalness={0.2}
          />
        </mesh>
        <mesh
          geometry={SPLITTER_WING_SHELL_GEOM}
          position={[-0.16, 0.48, -0.02]}
          rotation={[0, Math.PI / 4, 0]}
          castShadow
          material={fresnelCrystalMat}
        />

        {/* Right 45° reflective amethyst crystal wing */}
        <mesh
          geometry={SPLITTER_WING_CORE_GEOM}
          position={[0.16, 0.48, -0.02]}
          rotation={[0, -Math.PI / 4, 0]}
          raycast={NOOP_RAYCAST}
        >
          <meshStandardMaterial
            color="#D1B0FF"
            emissive="#8F57F2"
            emissiveIntensity={0.82}
            roughness={0.12}
            metalness={0.2}
          />
        </mesh>
        <mesh
          geometry={SPLITTER_WING_SHELL_GEOM}
          position={[0.16, 0.48, -0.02]}
          rotation={[0, -Math.PI / 4, 0]}
          castShadow
          material={fresnelCrystalMat}
        />

        {/* Sharp central amethyst crystal apex spire facing main opening (-Z) */}
        <mesh position={[0, 0.5, -0.2]} rotation={[0, Math.PI / 4, 0]}>
          <cylinderGeometry args={[0.072, 0.115, 0.68, 4]} />
          <meshStandardMaterial
            color="#E8D4FF"
            emissive="#A870FF"
            emissiveIntensity={0.92}
            roughness={0.08}
            metalness={0.22}
            flatShading
          />
        </mesh>
        <mesh
          position={[0, 0.5, -0.2]}
          rotation={[0, Math.PI / 4, 0]}
          raycast={NOOP_RAYCAST}
          material={fresnelCrystalMat}
        >
          <cylinderGeometry args={[0.095, 0.145, 0.72, 4]} />
        </mesh>

        {/* Three glowing rounded amethyst aperture ticks */}
        <mesh geometry={SPLITTER_TICK_N_GEOM} position={[0, 0.17, -0.37]} raycast={NOOP_RAYCAST}>
          <meshStandardMaterial color="#EBD6FF" emissive="#A66EFF" emissiveIntensity={0.95} />
        </mesh>
        <mesh geometry={SPLITTER_TICK_EW_GEOM} position={[0.37, 0.17, 0]} raycast={NOOP_RAYCAST}>
          <meshStandardMaterial color="#C8A2FF" emissive="#8B52F0" emissiveIntensity={0.82} />
        </mesh>
        <mesh geometry={SPLITTER_TICK_EW_GEOM} position={[-0.37, 0.17, 0]} raycast={NOOP_RAYCAST}>
          <meshStandardMaterial color="#C8A2FF" emissive="#8B52F0" emissiveIntensity={0.82} />
        </mesh>
      </group>

      {/* Hover / selected clockwise +90° arc cue around turntable base */}
      {showArcHint && (
        <group position={[0, 0.04, 0]}>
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

/**
 * Light-activated lift platform (octagonal bronze-stone base #4D5C59 with gold channel trim,
 * telescoping vertically fluted octagonal glowing pillar #F6C667, ivory carrying dais #EFE8D8).
 * Low top sits at y+1; raised top sits at y+2 with a solid light-blocking octagonal column in (x, y+1, z).
 */
export function LightLiftMesh({
  tile,
  isRaised,
  onSelectTop,
}: {
  tile: LevelTile;
  isRaised: boolean;
  onSelectTop: (target: Coord3D) => void;
}) {
  const [x, y, z] = tile.pos;
  const liftKey = coordKey(tile.pos);

  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);

  const daisGroupRef = useRef<THREE.Group>(null);
  const pillarGroupRef = useRef<THREE.Group>(null);
  const pillarMeshRef = useRef<THREE.Mesh>(null);
  const brassMat = getSharedBrassMaterial('#D8A84E');
  const gypsumTex = getGypsumTextureSet();
  const flutedTex = getFlutedPillarTextureSet();

  useFrame(() => {
    let progress = isRaised ? 1 : 0;

    if (activeAnimation && animationClock.animId === activeAnimation.id) {
      const liftAnim = activeAnimation.liftAnims.find((l) => l.liftKey === liftKey);
      if (liftAnim) {
        const fromVal = liftAnim.fromRaised ? 1 : 0;
        const toVal = liftAnim.toRaised ? 1 : 0;
        if (visualPhase === 'walk') {
          progress = fromVal;
        } else if (activeAnimation.actionDurationSec > 0) {
          const actionElapsed = Math.max(0, animationClock.elapsed - activeAnimation.walkDurationSec);
          const t = THREE.MathUtils.clamp(actionElapsed / activeAnimation.actionDurationSec, 0, 1);
          progress = THREE.MathUtils.lerp(fromVal, toVal, easeLift(t));
        }
      }
    }

    if (daisGroupRef.current) {
      daisGroupRef.current.position.y = progress;
    }
    if (pillarGroupRef.current && pillarMeshRef.current) {
      pillarGroupRef.current.visible = progress > 0.015;
      const height = Math.max(0.02, progress);
      pillarMeshRef.current.scale.set(1, height, 1);
      pillarMeshRef.current.position.y = 0.86 + height * 0.5;
    }
  });

  const handleTopClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!pointerGesture.isCleanTap(e)) return;
    if (!e.face || e.face.normal.y <= 0.9) return;
    onSelectTop([x, y + (isRaised ? 2 : 1), z]);
  };

  const stopProp = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
  };

  const cornerSlots: Array<[number, number]> = [
    [-0.36, -0.36],
    [0.36, -0.36],
    [0.36, 0.36],
    [-0.36, 0.36],
  ];

  return (
    <group position={[x, y, z]}>
      {/* Recessed softly rounded bronze-stone base (#4D5C59) */}
      <mesh geometry={LIFT_BASE_GEOM} position={[0, 0.43, 0]} castShadow receiveShadow onClick={stopProp}>
        <meshStandardMaterial color="#4D5C59" roughness={0.74} metalness={0.28} />
      </mesh>
      {/* Chamfered octagonal bronze base skirt */}
      <mesh
        geometry={LIFT_SKIRT_GEOM}
        position={[0, 0.06, 0]}
        rotation={[0, Math.PI / 8, 0]}
        receiveShadow
        raycast={NOOP_RAYCAST}
      >
        <meshStandardMaterial color="#3A4744" roughness={0.62} metalness={0.38} />
      </mesh>
      {/* Fine beveled gold decorative edge channels wrapping the bronze housing */}
      <mesh geometry={LIFT_GOLD_BAND1_GEOM} position={[0, 0.44, 0]} raycast={NOOP_RAYCAST} material={brassMat} />
      <mesh geometry={LIFT_GOLD_BAND2_GEOM} position={[0, 0.78, 0]} raycast={NOOP_RAYCAST} material={brassMat} />
      {/* Bronze beveled upper collar trim */}
      <mesh geometry={LIFT_COLLAR_GEOM} position={[0, 0.85, 0]} raycast={NOOP_RAYCAST}>
        <meshStandardMaterial color="#3A4744" roughness={0.65} metalness={0.35} />
      </mesh>
      {/* Four rounded corner light-sensor inlays */}
      {cornerSlots.map(([cx, cz], idx) => (
        <mesh key={idx} geometry={LIFT_SENSOR_GEOM} position={[cx, 0.89, cz]} raycast={NOOP_RAYCAST}>
          <meshStandardMaterial
            color="#F6C667"
            emissive="#D8A84E"
            emissiveIntensity={isRaised ? 1.1 : 0.45}
            roughness={0.32}
          />
        </mesh>
      ))}

      {/* Telescoping vertically fluted glowing octagonal pillar (#F6C667) occupying (x, y+1, z) when raised */}
      <group ref={pillarGroupRef} visible={isRaised}>
        <mesh
          ref={pillarMeshRef}
          position={[0, 1.36, 0]}
          castShadow
          receiveShadow
          onClick={stopProp}
        >
          <cylinderGeometry args={[0.3, 0.33, 1.0, 12]} />
          <meshStandardMaterial
            color="#F6C667"
            map={flutedTex?.map}
            bumpMap={flutedTex?.bumpMap}
            bumpScale={0.022}
            roughnessMap={flutedTex?.roughnessMap}
            emissive="#D99B29"
            emissiveIntensity={0.62}
            roughness={0.38}
            metalness={0.28}
          />
        </mesh>
      </group>

      {/* Ivory & gold-rimmed softly beveled carrying dais (flat top flush at y+1 / y+2) */}
      <group ref={daisGroupRef} position={[0, isRaised ? 1 : 0, 0]}>
        <mesh geometry={LIFT_DAIS_SKIRT_GEOM} position={[0, 0.91, 0]} castShadow receiveShadow onClick={handleTopClick}>
          <meshStandardMaterial color="#4D5C59" roughness={0.55} metalness={0.4} />
        </mesh>
        <mesh
          geometry={LIFT_DAIS_FRAME_GEOM}
          position={[0, 0.955, 0]}
          castShadow
          receiveShadow
          onClick={handleTopClick}
          material={brassMat}
        />
        <mesh geometry={LIFT_DAIS_TOP_GEOM} position={[0, 0.98, 0]} castShadow receiveShadow onClick={handleTopClick}>
          <meshStandardMaterial
            color="#EFE8D8"
            map={gypsumTex?.map}
            bumpMap={gypsumTex?.bumpMap}
            bumpScale={0.01}
            roughnessMap={gypsumTex?.roughnessMap}
            roughness={0.92}
            metalness={0.06}
          />
        </mesh>
        {/* Center inlaid golden sun ring + inner octagon cue */}
        <mesh position={[0, 1.005, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
          <ringGeometry args={[0.17, 0.25, 16]} />
          <meshBasicMaterial
            color={isRaised ? '#E6A938' : '#B87A28'}
            transparent
            opacity={isRaised ? 0.95 : 0.82}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[0, 1.006, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
          <circleGeometry args={[0.09, 16]} />
          <meshBasicMaterial
            color={isRaised ? '#FFE49E' : '#D8A84E'}
            transparent
            opacity={isRaised ? 0.95 : 0.72}
            depthWrite={false}
          />
        </mesh>
      </group>
    </group>
  );
}
