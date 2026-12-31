import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { coordKey } from '../core/grid';
import type { EmitterDef, PrismDef, PrismFacing } from '../core/types';
import { animationClock, useGameStore } from '../store/useGameStore';
import { BridgeTile } from './BridgeTile';
import { requestShadowUpdate } from './renderScheduler';
import {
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
import {
  getChamferedCylinderGeometry,
  getRoundedBoxGeometry,
} from './roundedGeometries';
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

const EMITTER_BASE_GEOM = getChamferedCylinderGeometry(0.37, 0.43, 0.26, 12, 0.022);
const EMITTER_COLLAR_GEOM = getChamferedCylinderGeometry(0.35, 0.37, 0.05, 12, 0.01);
const EMITTER_BODY_GEOM = getRoundedBoxGeometry(0.56, 0.46, 0.56, 0.095, 2, 0.075);
const EMITTER_EAVES_GEOM = getChamferedCylinderGeometry(0.34, 0.44, 0.095, 8, 0.016);
const EMITTER_BEZEL_GEOM = getRoundedBoxGeometry(0.068, 0.4, 0.4, 0.032, 2);

const PRISM_BASE_GEOM = getChamferedCylinderGeometry(0.41, 0.44, 0.12, 24, 0.018);
const PRISM_INNER_BASE_GEOM = getChamferedCylinderGeometry(0.34, 0.37, 0.04, 24, 0.008);
const PRISM_BACKPLATE_GEOM = getRoundedBoxGeometry(0.76, 0.64, 0.14, 0.042, 2);
const PRISM_TOP_MOLD_GEOM = getRoundedBoxGeometry(0.79, 0.054, 0.3, 0.018, 1);
const PRISM_BOT_MOLD_GEOM = getRoundedBoxGeometry(0.77, 0.038, 0.27, 0.014, 1);
const PRISM_SPINE_GEOM = getRoundedBoxGeometry(0.12, 0.56, 0.044, 0.014, 1);
const PRISM_POST_GEOM = getChamferedCylinderGeometry(0.019, 0.019, 0.64, 10, 0.004);
const PRISM_CORE_SLAB_GEOM = getRoundedBoxGeometry(0.62, 0.52, 0.062, 0.02, 1);
const PRISM_SHELL_SLAB_GEOM = getRoundedBoxGeometry(0.72, 0.6, 0.125, 0.032, 2);
const PRISM_TICK_N_GEOM = getRoundedBoxGeometry(0.12, 0.042, 0.082, 0.014, 1);
const PRISM_TICK_E_GEOM = getRoundedBoxGeometry(0.082, 0.042, 0.12, 0.014, 1);

function ShadowSync() {
  useEffect(() => {
    requestShadowUpdate(2);
  }, []);
  return null;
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
      {/* Dark iron-stone chamfered polygonal base */}
      <mesh geometry={EMITTER_BASE_GEOM} position={[0, 0.13, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#3B332C" roughness={0.76} metalness={0.28} />
      </mesh>
      {/* Emitter dark-lacquer softly rounded lantern body with vermilion base collar */}
      <mesh geometry={EMITTER_COLLAR_GEOM} position={[0, 0.27, 0]} raycast={NOOP_RAYCAST}>
        <meshStandardMaterial color="#B83B26" roughness={0.48} metalness={0.14} />
      </mesh>
      <mesh geometry={EMITTER_BODY_GEOM} position={[0, 0.48, 0]} castShadow>
        <meshStandardMaterial color="#362F2A" roughness={0.68} metalness={0.32} />
      </mesh>
      {/* Vermilion-lacquer chamfered eaves collar + glowing warm-gold lantern crown marking light origin */}
      <mesh geometry={EMITTER_EAVES_GEOM} position={[0, 0.74, 0]} castShadow raycast={NOOP_RAYCAST}>
        <meshStandardMaterial color="#C83E26" roughness={0.42} metalness={0.16} />
      </mesh>
      <mesh position={[0, 0.855, 0]} raycast={NOOP_RAYCAST}>
        <cylinderGeometry args={[0.21, 0.27, 0.16, 12]} />
        <meshStandardMaterial
          color="#FFF2B0"
          emissive="#FF9E24"
          emissiveIntensity={1.85}
          roughness={0.18}
          toneMapped={false}
        />
      </mesh>
      <mesh position={[0, 0.96, 0]} raycast={NOOP_RAYCAST} material={brightGoldMat}>
        <cylinderGeometry args={[0.06, 0.24, 0.08, 12]} />
      </mesh>
      <mesh position={[0, 1.015, 0]} raycast={NOOP_RAYCAST}>
        <octahedronGeometry args={[0.068, 0]} />
        <meshBasicMaterial color="#FFF0A8" toneMapped={false} />
      </mesh>
      {/* Highlighted rounded gold aperture bezel + bright glowing emission lens pointing along +X */}
      <mesh geometry={EMITTER_BEZEL_GEOM} position={[0.285, 0.5, 0]} raycast={NOOP_RAYCAST}>
        <meshStandardMaterial
          color="#FFD66E"
          emissive="#E69A1E"
          emissiveIntensity={0.85}
          roughness={0.32}
          metalness={0.5}
        />
      </mesh>
      <mesh position={[0.31, 0.5, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.165, 0.185, 0.09, 18]} />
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
      <mesh geometry={PRISM_BASE_GEOM} position={[0, 0.06, 0]} castShadow receiveShadow material={brassMat} />
      <mesh geometry={PRISM_INNER_BASE_GEOM} position={[0, 0.13, 0]} raycast={NOOP_RAYCAST}>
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
          {/* Warm slate-bronze softly beveled backplate blocking non-reflective side */}
          <mesh geometry={PRISM_BACKPLATE_GEOM} position={[0, 0.46, 0.1]} castShadow receiveShadow>
            <meshStandardMaterial color="#5B5247" roughness={0.68} metalness={0.32} />
          </mesh>
          {/* Light elegant brass spine, beveled top/bottom molding rails, and cylindrical crystal edge posts */}
          <mesh geometry={PRISM_TOP_MOLD_GEOM} position={[0, 0.795, 0.03]} raycast={NOOP_RAYCAST} material={brassMat} />
          <mesh geometry={PRISM_BOT_MOLD_GEOM} position={[0, 0.165, 0.03]} raycast={NOOP_RAYCAST} material={brassMat} />
          <mesh geometry={PRISM_SPINE_GEOM} position={[0, 0.46, 0.18]} raycast={NOOP_RAYCAST} material={brassMat} />
          <mesh geometry={PRISM_POST_GEOM} position={[-0.365, 0.475, -0.09]} raycast={NOOP_RAYCAST} material={brassMat} />
          <mesh geometry={PRISM_POST_GEOM} position={[0.365, 0.475, -0.09]} raycast={NOOP_RAYCAST} material={brassMat} />

          {/* Glowing refractive inner crystal slab + Fresnel glazed celadon beveled outer shell */}
          <mesh geometry={PRISM_CORE_SLAB_GEOM} position={[0, 0.46, -0.03]} raycast={NOOP_RAYCAST}>
            <meshStandardMaterial
              color="#9AF4EC"
              emissive="#3CC7BA"
              emissiveIntensity={0.62}
              roughness={0.14}
              metalness={0.18}
            />
          </mesh>
          <mesh geometry={PRISM_SHELL_SLAB_GEOM} position={[0, 0.46, -0.04]} castShadow material={fresnelCrystalMat} />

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

        {/* Subtle rounded open-aperture pointer ticks on N (-Z) and E (+X) */}
        <mesh geometry={PRISM_TICK_N_GEOM} position={[0, 0.16, -0.35]} raycast={NOOP_RAYCAST}>
          <meshStandardMaterial color="#7FE7DC" emissive="#42C8BC" emissiveIntensity={0.5} />
        </mesh>
        <mesh geometry={PRISM_TICK_E_GEOM} position={[0.35, 0.16, 0]} raycast={NOOP_RAYCAST}>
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
