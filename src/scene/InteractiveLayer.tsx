import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { coordKey } from '../core/grid';
import type { Coord3D, EmitterDef, LevelTile, PrismDef, PrismFacing } from '../core/types';
import { animationClock, useGameStore } from '../store/useGameStore';
import { requestShadowUpdate } from './renderScheduler';
import {
  createDashedBridgeGeometry,
  dirToRotationY,
  NOOP_RAYCAST,
  pointerGesture,
} from './sceneUtils';
import { ContactShadow } from './ContactShadow';
import {
  getBrassDialTexture,
  getSharedBrassMaterial,
  getSharedFresnelCrystalMaterial,
} from './proceduralMaterials';
import { getSceneTheme, type SceneTheme } from './themes';
import {
  adjustCanvasInteractiveHover,
  getLongPressChargeProgress,
} from './interactionFeedback';
import { useLongPressPreview } from './useLongPressPreview';

const LazyGoalTorii = lazy(() =>
  import('./GoalTorii').then((m) => ({ default: m.GoalTorii })),
);
const LazySplitterMesh = lazy(() =>
  import('./Phase2Mechanisms').then((m) => ({ default: m.SplitterMesh })),
);
const LazyLightLiftMesh = lazy(() =>
  import('./Phase2Mechanisms').then((m) => ({ default: m.LightLiftMesh })),
);
const LazyVerticalPrismMesh = lazy(() =>
  import('./VerticalPrismMesh').then((m) => ({ default: m.VerticalPrismMesh })),
);
const LazyInkstoneBlockMesh = lazy(() =>
  import('./InkstoneBlock').then((m) => ({ default: m.InkstoneBlockMesh })),
);

const BRIDGE_DASHED_GEOM = createDashedBridgeGeometry(0.92, 0.24, 0.92);

function ShadowSync() {
  useEffect(() => {
    requestShadowUpdate(2);
  }, []);
  return null;
}

function BridgeTile({
  tile,
  isReal,
  theme,
  onSelectTop,
}: {
  tile: LevelTile;
  isReal: boolean;
  theme: SceneTheme;
  onSelectTop: (target: Coord3D) => void;
}) {
  const [x, y, z] = tile.pos;
  const isLight = tile.type === 'lightBridge';
  const deterministicMode = useGameStore((s) => s.deterministicMode);

  const solidDeckRef = useRef<THREE.Group>(null);
  const rippleMeshRef = useRef<THREE.Mesh>(null);
  const rippleMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const dissolveGhostRef = useRef<THREE.Mesh>(null);
  const dissolveMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const prevRealRef = useRef(isReal);
  const transitionRef = useRef<{ mode: 'none' | 'materialize' | 'dissolve'; startTime: number }>({
    mode: 'none',
    startTime: -1,
  });

  useEffect(() => {
    if (prevRealRef.current === isReal) return;
    prevRealRef.current = isReal;
    if (deterministicMode) {
      transitionRef.current = { mode: 'none', startTime: -1 };
      return;
    }
    transitionRef.current = { mode: isReal ? 'materialize' : 'dissolve', startTime: -1 };
    requestShadowUpdate(14);
  }, [isReal, deterministicMode]);

  useFrame(({ clock }) => {
    const tr = transitionRef.current;

    if (deterministicMode || tr.mode === 'none') {
      if (solidDeckRef.current) {
        solidDeckRef.current.scale.set(1, 1, 1);
        solidDeckRef.current.position.set(0, 0, 0);
      }
      if (rippleMeshRef.current) rippleMeshRef.current.visible = false;
      if (dissolveGhostRef.current) dissolveGhostRef.current.visible = false;
      return;
    }

    const now = clock.getElapsedTime();
    if (tr.startTime < 0) {
      tr.startTime = now;
    }
    const elapsed = Math.max(0, now - tr.startTime);

    if (tr.mode === 'materialize') {
      const duration = 0.38;
      const p = Math.min(1, elapsed / duration);
      // Damped spring overshoot emergence
      const spring =
        p >= 1 ? 1 : 1 - Math.exp(-8.8 * p) * Math.cos(p * Math.PI * 2.5) * 0.36;

      if (solidDeckRef.current) {
        const xz = 0.86 + 0.14 * spring;
        solidDeckRef.current.scale.set(xz, Math.max(0.2, spring), xz);
        solidDeckRef.current.position.y = (1 - spring) * -0.055;
      }

      if (rippleMeshRef.current && rippleMatRef.current) {
        rippleMeshRef.current.visible = p < 1;
        const rScale = 0.65 + (1 - Math.pow(1 - p, 3)) * 0.86;
        rippleMeshRef.current.scale.set(rScale, rScale, 1);
        rippleMatRef.current.opacity = (1 - p) * (1 - p) * 0.78;
      }
      if (dissolveGhostRef.current) dissolveGhostRef.current.visible = false;

      if (p >= 1) {
        tr.mode = 'none';
      }
      return;
    }

    // Dissolve transition: gentle contraction & soft halo fade-out
    const duration = 0.24;
    const p = Math.min(1, elapsed / duration);
    if (dissolveGhostRef.current && dissolveMatRef.current) {
      dissolveGhostRef.current.visible = p < 1;
      const shrink = 1 - p * 0.28;
      dissolveGhostRef.current.scale.set(shrink, Math.max(0.15, 1 - p * 0.72), shrink);
      dissolveMatRef.current.opacity = (1 - p) * 0.5;
    }
    if (rippleMeshRef.current && rippleMatRef.current) {
      rippleMeshRef.current.visible = p < 1;
      const rScale = 1.08 - p * 0.45;
      rippleMeshRef.current.scale.set(rScale, rScale, 1);
      rippleMatRef.current.opacity = (1 - p) * 0.42;
    }
    if (p >= 1) {
      tr.mode = 'none';
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (!isReal) return;
    e.stopPropagation();
    if (!pointerGesture.isCleanTap(e)) return;
    if (!e.face || e.face.normal.y <= 0.9) return;
    onSelectTop([x, y + 1, z]);
  };

  const cornerOffsets: Array<[number, number]> = [
    [-0.41, -0.41],
    [0.41, -0.41],
    [0.41, 0.41],
    [-0.41, 0.41],
  ];

  const slabColor = isLight ? theme.lightBridgeSlab : theme.shadowBridgeSlab;
  const emissiveColor = isLight ? theme.lightBridgeEmissive : theme.shadowBridgeEmissive;
  const emissiveInt = isLight ? theme.lightBridgeEmissiveInt : theme.shadowBridgeEmissiveInt;
  const frameColor = isLight ? theme.lightBridgeFrame : theme.shadowBridgeFrame;
  const rippleColor = isLight ? '#FFE49E' : '#8FA2DB';
  const dashColor = isLight ? theme.lightBridgeDash : theme.shadowBridgeDash;
  const fillOpacity = isLight ? theme.lightBridgeFillOpacity : theme.shadowBridgeFillOpacity;

  return (
    <group position={[x, y, z]}>
      {isReal ? (
        <group ref={solidDeckRef}>
          {/* Main opaque solid bridge deck (top face at y + 1.0) */}
          <mesh position={[0, 0.87, 0]} castShadow receiveShadow onClick={handleClick}>
            <boxGeometry args={[0.92, 0.26, 0.92]} />
            <meshStandardMaterial
              color={slabColor}
              emissive={emissiveColor}
              emissiveIntensity={emissiveInt}
              roughness={0.55}
              metalness={0.12}
            />
          </mesh>
          {/* Outer subtle frame */}
          <mesh position={[0, 0.72, 0]} raycast={NOOP_RAYCAST}>
            <boxGeometry args={[0.96, 0.05, 0.96]} />
            <meshStandardMaterial color={frameColor} roughness={0.65} metalness={0.25} />
          </mesh>
          {/* Four corner pedestals */}
          {cornerOffsets.map(([cx, cz], idx) => (
            <mesh key={idx} position={[cx, 0.44, cz]} raycast={NOOP_RAYCAST}>
              <boxGeometry args={[0.1, 0.88, 0.1]} />
              <meshStandardMaterial color={frameColor} roughness={0.65} metalness={0.28} />
            </mesh>
          ))}
        </group>
      ) : (
        <>
          {/* Dashed outline frame */}
          <lineSegments
            geometry={BRIDGE_DASHED_GEOM}
            position={[0, 0.87, 0]}
            raycast={NOOP_RAYCAST}
          >
            <lineDashedMaterial
              color={dashColor}
              dashSize={0.13}
              gapSize={0.07}
              linewidth={1}
            />
          </lineSegments>

          {/* Translucent floor hint plane */}
          <mesh position={[0, 0.94, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.84, 0.84]} />
            <meshBasicMaterial
              color={slabColor}
              transparent
              opacity={fillOpacity}
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>

          {/* Soft contracting ghost slab during real -> virtual dissolve */}
          <mesh
            ref={dissolveGhostRef}
            visible={false}
            position={[0, 0.87, 0]}
            raycast={NOOP_RAYCAST}
            renderOrder={4}
          >
            <boxGeometry args={[0.9, 0.22, 0.9]} />
            <meshBasicMaterial
              ref={dissolveMatRef}
              color={slabColor}
              transparent
              opacity={0}
              depthWrite={false}
            />
          </mesh>

          {/* Shadow bridge scorched shimmer rim when dissolved by light */}
          {!isLight && (
            <mesh position={[0, 0.955, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.26, 0.34, 4]} />
              <meshBasicMaterial
                color="#F6C667"
                transparent
                opacity={0.28}
                depthWrite={false}
                side={THREE.DoubleSide}
              />
            </mesh>
          )}

          {/* Four corner anchor pedestals / rivets */}
          {cornerOffsets.map(([cx, cz], idx) => (
            <group key={idx} position={[cx, 0, cz]}>
              <mesh position={[0, 0.44, 0]} raycast={NOOP_RAYCAST}>
                <boxGeometry args={[0.08, 0.88, 0.08]} />
                <meshStandardMaterial color={dashColor} roughness={0.75} metalness={0.2} />
              </mesh>
              <mesh position={[0, 0.94, 0]} raycast={NOOP_RAYCAST}>
                <cylinderGeometry args={[0.065, 0.065, 0.08, 8]} />
                <meshStandardMaterial color={isLight ? '#C5A059' : '#2C3A63'} roughness={0.5} metalness={0.35} />
              </mesh>
            </group>
          ))}
        </>
      )}

      {/* Expanding / contracting phase-transition halo ring */}
      <mesh
        ref={rippleMeshRef}
        visible={false}
        position={[0, 0.99, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={NOOP_RAYCAST}
        renderOrder={6}
      >
        <ringGeometry args={[0.38, 0.49, 24]} />
        <meshBasicMaterial
          ref={rippleMatRef}
          color={rippleColor}
          transparent
          opacity={0}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

function EmitterMesh({ emitter, theme }: { emitter: EmitterDef; theme: SceneTheme }) {
  const [x, y, z] = emitter.pos;
  const rotY = dirToRotationY(emitter.dir);
  const brightGoldMat = getSharedBrassMaterial('#E6B84C');

  return (
    <group
      position={[x, y, z]}
      rotation={[0, rotY, 0]}
      onClick={(e) => {
        e.stopPropagation();
      }}
    >
      <ContactShadow theme={theme} size={1.04} />
      {/* Dark iron-stone octagonal base */}
      <mesh position={[0, 0.13, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.37, 0.43, 0.26, 8]} />
        <meshStandardMaterial color="#3B332C" roughness={0.76} metalness={0.28} />
      </mesh>
      {/* Emitter dark-lacquer lantern body with vermilion base collar */}
      <mesh position={[0, 0.27, 0]} raycast={NOOP_RAYCAST}>
        <cylinderGeometry args={[0.35, 0.37, 0.05, 8]} />
        <meshStandardMaterial color="#B83B26" roughness={0.48} metalness={0.14} />
      </mesh>
      <mesh position={[0, 0.48, 0]} castShadow>
        <boxGeometry args={[0.56, 0.46, 0.56]} />
        <meshStandardMaterial color="#362F2A" roughness={0.68} metalness={0.32} />
      </mesh>
      {/* Vermilion-lacquer eaves collar + glowing warm-gold lantern crown marking light origin */}
      <mesh position={[0, 0.74, 0]} castShadow raycast={NOOP_RAYCAST}>
        <cylinderGeometry args={[0.34, 0.44, 0.09, 4]} />
        <meshStandardMaterial color="#C83E26" roughness={0.42} metalness={0.16} />
      </mesh>
      <mesh position={[0, 0.855, 0]} raycast={NOOP_RAYCAST}>
        <cylinderGeometry args={[0.21, 0.27, 0.16, 8]} />
        <meshStandardMaterial
          color="#FFF2B0"
          emissive="#FF9E24"
          emissiveIntensity={1.85}
          roughness={0.18}
          toneMapped={false}
        />
      </mesh>
      <mesh position={[0, 0.96, 0]} raycast={NOOP_RAYCAST} material={brightGoldMat}>
        <cylinderGeometry args={[0.06, 0.24, 0.08, 8]} />
      </mesh>
      <mesh position={[0, 1.015, 0]} raycast={NOOP_RAYCAST}>
        <octahedronGeometry args={[0.068, 0]} />
        <meshBasicMaterial color="#FFF0A8" toneMapped={false} />
      </mesh>
      {/* Highlighted gold aperture frame + bright glowing emission lens pointing along +X */}
      <mesh position={[0.285, 0.5, 0]} raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.06, 0.4, 0.4]} />
        <meshStandardMaterial
          color="#FFD66E"
          emissive="#E69A1E"
          emissiveIntensity={0.85}
          roughness={0.32}
          metalness={0.5}
        />
      </mesh>
      <mesh position={[0.31, 0.5, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.165, 0.185, 0.09, 16]} />
        <meshStandardMaterial
          color="#FFF7D0"
          emissive="#FFB838"
          emissiveIntensity={2.0}
          roughness={0.16}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

function PrismMesh({
  prism,
  facing,
  isSelected,
  theme,
  onInteract,
}: {
  prism: PrismDef;
  facing: PrismFacing;
  isSelected: boolean;
  theme: SceneTheme;
  onInteract: (id: string) => void;
}) {
  const [x, y, z] = prism.pos;
  const [hovered, setHovered] = useState(false);

  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const rejectShake = useGameStore((s) => s.rejectShake);
  const { handlePointerDown, consumeSuppressedClick } = useLongPressPreview('prism', prism.id);
  const brassMat = getSharedBrassMaterial('#E0C27C');
  const fresnelCrystalMat = getSharedFresnelCrystalMaterial('prism');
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
      activeAnimation.prismAnim &&
      activeAnimation.prismAnim.prismId === prism.id &&
      animationClock.animId === activeAnimation.id
    ) {
      const fromAngle = -activeAnimation.prismAnim.fromFacing * (Math.PI / 2);
      if (visualPhase === 'walk') {
        targetRotY = fromAngle;
      } else if (activeAnimation.actionDurationSec > 0) {
        const actionElapsed = Math.max(0, animationClock.elapsed - activeAnimation.walkDurationSec);
        const t = THREE.MathUtils.clamp(actionElapsed / activeAnimation.actionDurationSec, 0, 1);
        // Elastic ease-out clockwise rotation (-pi/2)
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
    if (rejectShake && rejectShake.targetType === 'prism' && rejectShake.targetId === prism.id) {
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
        : getLongPressChargeProgress('prism', prism.id, performance.now());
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
    onInteract(prism.id);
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
      <mesh position={[0, 0.45, 0]}>
        <boxGeometry args={[0.88, 0.9, 0.88]} />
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
      <ContactShadow theme={theme} size={1.06} />

      {/* Light elegant brass circular turntable base (#E0C27C) */}
      <mesh position={[0, 0.06, 0]} castShadow receiveShadow material={brassMat}>
        <cylinderGeometry args={[0.41, 0.44, 0.12, 24]} />
      </mesh>
      <mesh position={[0, 0.13, 0]} raycast={NOOP_RAYCAST}>
        <cylinderGeometry args={[0.34, 0.37, 0.04, 24]} />
        <meshStandardMaterial color="#3B7F78" roughness={0.48} metalness={0.34} />
      </mesh>
      {/* Precision compass graduation dial ring on turntable bezel */}
      {dialTex && (
        <mesh position={[0, 0.124, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
          <planeGeometry args={[0.82, 0.82]} />
          <meshBasicMaterial map={dialTex} transparent opacity={0.88} depthWrite={false} />
        </mesh>
      )}

      {/* Rotating L-prism mirror & light-brass framed backplate assembly */}
      <group ref={rotorRef} rotation={[0, -facing * (Math.PI / 2), 0]}>
        {/* Local -Z inside this -45deg group points NE (open), +Z points SW (blocked backplate) */}
        <group rotation={[0, -Math.PI / 4, 0]}>
          {/* Warm slate-bronze backplate blocking non-reflective side */}
          <mesh position={[0, 0.46, 0.1]} castShadow receiveShadow>
            <boxGeometry args={[0.76, 0.64, 0.14]} />
            <meshStandardMaterial color="#5B5247" roughness={0.68} metalness={0.32} />
          </mesh>
          {/* Light elegant brass spine, top/bottom molding rails, and vertical crystal edge posts */}
          <mesh position={[0, 0.795, 0.03]} raycast={NOOP_RAYCAST} material={brassMat}>
            <boxGeometry args={[0.79, 0.052, 0.3]} />
          </mesh>
          <mesh position={[0, 0.165, 0.03]} raycast={NOOP_RAYCAST} material={brassMat}>
            <boxGeometry args={[0.77, 0.036, 0.27]} />
          </mesh>
          <mesh position={[0, 0.46, 0.18]} raycast={NOOP_RAYCAST} material={brassMat}>
            <boxGeometry args={[0.12, 0.56, 0.04]} />
          </mesh>
          <mesh position={[-0.365, 0.475, -0.09]} raycast={NOOP_RAYCAST} material={brassMat}>
            <boxGeometry args={[0.034, 0.64, 0.034]} />
          </mesh>
          <mesh position={[0.365, 0.475, -0.09]} raycast={NOOP_RAYCAST} material={brassMat}>
            <boxGeometry args={[0.034, 0.64, 0.034]} />
          </mesh>

          {/* Glowing refractive inner crystal slab + Fresnel glazed celadon outer shell */}
          <mesh position={[0, 0.46, -0.03]} raycast={NOOP_RAYCAST}>
            <boxGeometry args={[0.62, 0.52, 0.06]} />
            <meshStandardMaterial
              color="#9AF4EC"
              emissive="#3CC7BA"
              emissiveIntensity={0.62}
              roughness={0.14}
              metalness={0.18}
            />
          </mesh>
          <mesh position={[0, 0.46, -0.04]} castShadow material={fresnelCrystalMat}>
            <boxGeometry args={[0.72, 0.6, 0.125]} />
          </mesh>

          {/* Faceted crystal center core gleaming toward open side with Fresnel outer prism shell */}
          <mesh position={[0, 0.46, -0.14]} rotation={[0, Math.PI / 4, 0]}>
            <cylinderGeometry args={[0.115, 0.17, 0.5, 4]} />
            <meshStandardMaterial
              color="#B8FAF2"
              emissive="#64DDD1"
              emissiveIntensity={0.68}
              roughness={0.1}
              metalness={0.22}
              flatShading
            />
          </mesh>
          <mesh
            position={[0, 0.46, -0.14]}
            rotation={[0, Math.PI / 4, 0]}
            raycast={NOOP_RAYCAST}
            material={fresnelCrystalMat}
          >
            <cylinderGeometry args={[0.148, 0.21, 0.55, 4]} />
          </mesh>
        </group>

        {/* Subtle open-aperture brass pointer ticks on N (-Z) and E (+X) */}
        <mesh position={[0, 0.16, -0.35]} raycast={NOOP_RAYCAST}>
          <boxGeometry args={[0.12, 0.04, 0.08]} />
          <meshStandardMaterial color="#7FE7DC" emissive="#42C8BC" emissiveIntensity={0.5} />
        </mesh>
        <mesh position={[0.35, 0.16, 0]} raycast={NOOP_RAYCAST}>
          <boxGeometry args={[0.08, 0.04, 0.12]} />
          <meshStandardMaterial color="#7FE7DC" emissive="#42C8BC" emissiveIntensity={0.5} />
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

export function InteractiveLayer() {
  const level = useGameStore((s) => s.level);
  const state = useGameStore((s) => s.state);
  const world = useGameStore((s) => s.world);
  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const themeId = useGameStore((s) => s.theme);
  const pendingPrismSelection = useGameStore((s) => s.pendingPrismSelection);
  const pendingSplitterSelection = useGameStore((s) => s.pendingSplitterSelection);
  const pendingVerticalPrismSelection = useGameStore((s) => s.pendingVerticalPrismSelection);
  const pendingBlockPush = useGameStore((s) => s.pendingBlockPush);

  const moveTo = useGameStore((s) => s.moveTo);
  const interactPrism = useGameStore((s) => s.interactPrism);
  const interactSplitter = useGameStore((s) => s.interactSplitter);
  const interactVerticalPrism = useGameStore((s) => s.interactVerticalPrism);
  const interactBlock = useGameStore((s) => s.interactBlock);
  const theme = getSceneTheme(themeId);

  const displayWorld = visualPhase === 'walk' && activeAnimation ? activeAnimation.preWorld : world;

  const bridgeTiles = useMemo(
    () => level.tiles.filter((t) => t.type === 'lightBridge' || t.type === 'shadowBridge'),
    [level.tiles],
  );
  const lightLiftTiles = useMemo(
    () => level.tiles.filter((t) => t.type === 'lightLift'),
    [level.tiles],
  );

  return (
    <group name="interactive-layer">
      {/* Light & Shadow Bridges */}
      {bridgeTiles.map((tile) => {
        const key = coordKey(tile.pos);
        const isReal = displayWorld.activeBridges.has(key);
        return (
          <BridgeTile
            key={`${level.id}-${key}`}
            tile={tile}
            isReal={isReal}
            theme={theme}
            onSelectTop={moveTo}
          />
        );
      })}

      {/* Light-Activated Lift Platforms (lazy-loaded on Chapter 2-3 levels) */}
      {lightLiftTiles.length > 0 && (
        <Suspense fallback={null}>
          {lightLiftTiles.map((tile) => {
            const key = coordKey(tile.pos);
            const isRaised = displayWorld.activeLifts.has(key);
            return (
              <LazyLightLiftMesh
                key={key}
                tile={tile}
                isRaised={isRaised}
                onSelectTop={moveTo}
              />
            );
          })}
          <ShadowSync />
        </Suspense>
      )}

      {/* Emitters */}
      {level.emitters.map((emitter) => (
        <EmitterMesh key={emitter.id} emitter={emitter} theme={theme} />
      ))}

      {/* 4-Facing L-Prisms */}
      {level.prisms.map((prism) => {
        const facing = state.prismFacings[prism.id] ?? prism.facing;
        return (
          <PrismMesh
            key={prism.id}
            prism={prism}
            facing={facing}
            isSelected={pendingPrismSelection?.prismId === prism.id}
            theme={theme}
            onInteract={(id) => interactPrism(id)}
          />
        );
      })}

      {/* 4-Facing T-Splitters (lazy-loaded on Chapter 2-3 levels) */}
      {(level.splitters?.length ?? 0) > 0 && (
        <Suspense fallback={null}>
          {(level.splitters ?? []).map((splitter) => {
            const facing = state.splitterFacings[splitter.id] ?? splitter.facing;
            return (
              <LazySplitterMesh
                key={splitter.id}
                splitter={splitter}
                facing={facing}
                isSelected={pendingSplitterSelection?.splitterId === splitter.id}
                theme={theme}
                onInteract={(id) => interactSplitter(id)}
              />
            );
          })}
          <ShadowSync />
        </Suspense>
      )}

      {/* 4-Facing Vertical Prisms (lazy-loaded on Chapter 4+ levels) */}
      {(level.verticalPrisms?.length ?? 0) > 0 && (
        <Suspense fallback={null}>
          {(level.verticalPrisms ?? []).map((vp) => {
            const facing = state.verticalPrismFacings[vp.id] ?? vp.facing;
            return (
              <LazyVerticalPrismMesh
                key={vp.id}
                verticalPrism={vp}
                facing={facing}
                isSelected={pendingVerticalPrismSelection?.verticalPrismId === vp.id}
                theme={theme}
                onInteract={(id) => interactVerticalPrism(id)}
              />
            );
          })}
          <ShadowSync />
        </Suspense>
      )}

      {/* Inkstone Pushable Blocks (lazy-loaded on levels containing blocks) */}
      {state.blocks.length > 0 && (
        <Suspense fallback={null}>
          {state.blocks.map((block) => (
            <LazyInkstoneBlockMesh
              key={block.id}
              block={block}
              theme={theme}
              pendingDirs={pendingBlockPush?.blockId === block.id ? pendingBlockPush.dirs : null}
              onInteract={(id) => interactBlock(id)}
              onPickDir={(id, dir) => interactBlock(id, dir)}
            />
          ))}
          <ShadowSync />
        </Suspense>
      )}

      {/* Goal Miniature Vermilion Torii Shrine */}
      <Suspense fallback={null}>
        <LazyGoalTorii pos={level.goal} theme={theme} onSelectGoal={moveTo} />
        <ShadowSync />
      </Suspense>
    </group>
  );
}
