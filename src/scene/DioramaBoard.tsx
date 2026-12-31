import { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { coordKey } from '../core/grid';
import type { Coord3D, LevelTile } from '../core/types';
import { isTestModeUrl } from '../store/persistence';
import { useGameStore } from '../store/useGameStore';
import { getOnboardingGuide } from '../ui/onboarding';
import { tapRippleState } from './interactionFeedback';
import { requestShadowUpdate } from './renderScheduler';
import {
  dirToRotationY,
  getPlayerFootY,
  NOOP_RAYCAST,
  pointerGesture,
} from './sceneUtils';
import {
  createTriFaceGypsumMaterial,
  getLitFloorFillTexture,
  getLitFloorFrameTexture,
  getMicroTintedColor,
  getTerracottaTextureSet,
  SHARED_STAIR_STRINGER_GEOM,
  syncTriFaceGypsumUniforms,
} from './proceduralMaterials';
import { getRoundedBoxGeometry } from './roundedGeometries';
import { getSceneTheme, type SceneTheme } from './themes';

const SOLID_SAND_COLLAR_GEOM = new THREE.CylinderGeometry(0.55, 0.59, 0.024, 8);
const SOLID_BODY_GEOM = getRoundedBoxGeometry(0.94, 0.916, 0.94, 0.095, 1, 0.055);
const SOLID_REVEAL_GEOM = new THREE.BoxGeometry(0.91, 0.022, 0.91);
const SOLID_CAP_GEOM = getRoundedBoxGeometry(0.978, 0.084, 0.978, 0.095, 1, 0.036);

const STAIR_SAND_COLLAR_GEOM = new THREE.CylinderGeometry(0.54, 0.58, 0.022, 8);
const STAIR_STEP1_GEOM = getRoundedBoxGeometry(1 / 3 + 0.012, 1 / 3, 0.88, 0.055, 1, 0.034);
const STAIR_STEP2_GEOM = getRoundedBoxGeometry(1 / 3 + 0.012, 2 / 3, 0.88, 0.055, 1, 0.034);
const STAIR_STEP3_GEOM = getRoundedBoxGeometry(1 / 3, 1.0, 0.88, 0.055, 1, 0.034);
const STAIR_NOSING_GEOM = new THREE.BoxGeometry(0.042, 0.012, 0.82);
const STAIR_RISER_GEOM = new THREE.BoxGeometry(0.01, 1 / 3 - 0.024, 0.82);

const LazyFloatingBasaltPedestal = lazy(() =>
  import('./BonsaiGarden').then((m) => ({ default: m.FloatingBasaltPedestal })),
);
const LazyBonsaiDecorations = lazy(() =>
  import('./BonsaiDecorations').then((m) => ({ default: m.BonsaiDecorations })),
);
const LazyHintGuideOverlay = lazy(() =>
  import('./HintGuideOverlay').then((m) => ({ default: m.HintGuideOverlay })),
);

function ShadowSync() {
  useEffect(() => {
    requestShadowUpdate(2);
  }, []);
  return null;
}

function TapRippleOverlay({
  deterministicMode,
  theme,
}: {
  deterministicMode: boolean;
  theme: SceneTheme;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const ringMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const innerMatRef = useRef<THREE.MeshBasicMaterial>(null);

  useFrame(() => {
    const group = groupRef.current;
    const ringMat = ringMatRef.current;
    const innerMat = innerMatRef.current;
    if (!group || !ringMat || !innerMat) return;
    if (deterministicMode || tapRippleState.id === 0) {
      group.visible = false;
      return;
    }
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const durationMs = tapRippleState.kind === 'reject' ? 320 : 420;
    const p = (nowMs - tapRippleState.startPerfMs) / durationMs;
    if (p < 0 || p >= 1) {
      group.visible = false;
      return;
    }
    group.visible = true;
    const [rx, ry, rz] = tapRippleState.pos;
    group.position.set(rx, ry + 0.032, rz);
    const eased = 1 - Math.pow(1 - p, 3);
    const scale = tapRippleState.kind === 'reject' ? 0.55 + eased * 0.55 : 0.45 + eased * 0.82;
    group.scale.set(scale, 1, scale);
    const color =
      tapRippleState.kind === 'reject'
        ? '#E8654A'
        : theme.isDark
          ? '#FFE69C'
          : '#D98E2B';
    ringMat.color.set(color);
    innerMat.color.set(color);
    const fade = (1 - p) * (1 - p);
    ringMat.opacity = fade * 0.9;
    innerMat.opacity = fade * 0.28;
  });

  return (
    <group ref={groupRef} visible={false}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={7}>
        <ringGeometry args={[0.32, 0.43, 28]} />
        <meshBasicMaterial
          ref={ringMatRef}
          color="#D98E2B"
          transparent
          opacity={0}
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={7}>
        <circleGeometry args={[0.32, 24]} />
        <meshBasicMaterial
          ref={innerMatRef}
          color="#D98E2B"
          transparent
          opacity={0}
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

function LitFloorDecal({
  pos,
  theme,
}: {
  pos: [number, number, number];
  theme: SceneTheme;
}) {
  const fillTex = getLitFloorFillTexture();
  const frameTex = getLitFloorFrameTexture();
  return (
    <group position={pos}>
      {/* Warm gold soft-cornered glowing cushion fill */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={2}>
        <planeGeometry args={[0.82, 0.82]} />
        <meshBasicMaterial
          color={theme.litFloorFill}
          map={fillTex ?? undefined}
          transparent
          opacity={theme.litFloorOpacity}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>
      {/* High-contrast deep amber rounded inner frame */}
      {frameTex && (
        <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={3}>
          <planeGeometry args={[0.82, 0.82]} />
          <meshBasicMaterial
            color={theme.litFloorBorder}
            map={frameTex}
            transparent
            opacity={0.94}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
}

function SolidBlockTile({
  tile,
  theme,
  onSelectTop,
}: {
  tile: LevelTile;
  theme: SceneTheme;
  onSelectTop: (target: Coord3D) => void;
}) {
  const [x, y, z] = tile.pos;
  const isAlternate = (x + y + z) % 2 === 1;
  const baseMain = isAlternate ? theme.solidMainB : theme.solidMainA;
  const mainColor = useMemo(
    () => getMicroTintedColor(baseMain, tile.pos, 0.025),
    [baseMain, tile.pos],
  );
  const trimColor = useMemo(
    () => getMicroTintedColor(theme.solidTrim, tile.pos, 0.018),
    [theme.solidTrim, tile.pos],
  );

  const bodyMat = useMemo(() => createTriFaceGypsumMaterial(false), []);
  const capMat = useMemo(() => createTriFaceGypsumMaterial(true), []);

  useEffect(() => {
    bodyMat.color.set(trimColor);
    capMat.color.set(mainColor);
  }, [bodyMat, capMat, trimColor, mainColor]);

  useEffect(
    () => () => {
      bodyMat.dispose();
      capMat.dispose();
    },
    [bodyMat, capMat],
  );

  const handleTopClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!pointerGesture.isCleanTap(e)) return;
    if (!e.face || e.face.normal.y <= 0.9) return;
    onSelectTop([x, y + 1, z]);
  };

  const handleSideClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
  };

  return (
    <group position={[x, y, z]}>
      {/* Soft rounded sand-ridge collar nestling y=0 architecture into the karesansui sand bed */}
      {y === 0 && (
        <mesh
          geometry={SOLID_SAND_COLLAR_GEOM}
          position={[0, 0.036, 0]}
          rotation={[0, Math.PI / 8, 0]}
          receiveShadow
          raycast={NOOP_RAYCAST}
        >
          <meshStandardMaterial color={theme.sandTint} roughness={0.96} metalness={0.01} />
        </mesh>
      )}
      {/* Main architectural gypsum body with smoothly rounded vertical & horizontal edges */}
      <mesh
        geometry={SOLID_BODY_GEOM}
        position={[0, 0.458, 0]}
        castShadow
        receiveShadow
        onClick={handleSideClick}
        material={bodyMat}
      />
      {/* Subtle architectural shadow reveal tucked under the coping overhang */}
      <mesh geometry={SOLID_REVEAL_GEOM} position={[0, 0.908, 0]} raycast={NOOP_RAYCAST}>
        <meshStandardMaterial color={theme.contactShadowColor} transparent opacity={0.14} roughness={1} />
      </mesh>
      {/* Softly beveled overhanging coping slab: sole top-surface pick target (flat top flush at y=1.0) */}
      <mesh
        geometry={SOLID_CAP_GEOM}
        position={[0, 0.96, 0]}
        castShadow
        receiveShadow
        onClick={handleTopClick}
        material={capMat}
      />
    </group>
  );
}

const STAIR_STEPS: Array<{ x: number; topY: number; riserY: number; riserH: number }> = [
  { x: -1 / 3, topY: 1 / 3, riserY: 1 / 6, riserH: 1 / 3 },
  { x: 0, topY: 2 / 3, riserY: 0.5, riserH: 1 / 3 },
  { x: 1 / 3, topY: 1.0, riserY: 5 / 6, riserH: 1 / 3 },
];

function TerracottaStairTile({
  tile,
  isLit,
  theme,
  onSelectStair,
}: {
  tile: LevelTile;
  isLit: boolean;
  theme: SceneTheme;
  onSelectStair: (target: Coord3D) => void;
}) {
  const [x, y, z] = tile.pos;
  const rotY = dirToRotationY(tile.climbDir ?? 'E');
  const clayTex = getTerracottaTextureSet();
  const litFillTex = getLitFloorFillTexture();
  const stairAColor = useMemo(
    () => getMicroTintedColor(theme.stairA, tile.pos, 0.02),
    [theme.stairA, tile.pos],
  );
  const stairBColor = useMemo(
    () => getMicroTintedColor(theme.stairB, tile.pos, 0.02),
    [theme.stairB, tile.pos],
  );

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!pointerGesture.isCleanTap(e)) return;
    onSelectStair([x, y, z]);
  };

  return (
    <group position={[x, y, z]} rotation={[0, rotY, 0]}>
      {/* Soft sand-ridge collar nestling y=0 stairs into karesansui sand */}
      {y === 0 && (
        <mesh
          geometry={STAIR_SAND_COLLAR_GEOM}
          position={[0, 0.036, 0]}
          rotation={[0, Math.PI / 8, 0]}
          receiveShadow
          raycast={NOOP_RAYCAST}
        >
          <meshStandardMaterial color={theme.sandTint} roughness={0.96} metalness={0.01} />
        </mesh>
      )}
      {/* Step 1 (low) */}
      <mesh geometry={STAIR_STEP1_GEOM} position={[-1 / 3, 1 / 6, 0]} castShadow receiveShadow onClick={handleClick}>
        <meshStandardMaterial
          color={stairAColor}
          map={clayTex?.map}
          bumpMap={clayTex?.bumpMap}
          bumpScale={0.012}
          roughnessMap={clayTex?.roughnessMap}
          roughness={0.9}
          metalness={0.04}
        />
      </mesh>
      {/* Step 2 (mid) */}
      <mesh geometry={STAIR_STEP2_GEOM} position={[0, 1 / 3, 0]} castShadow receiveShadow onClick={handleClick}>
        <meshStandardMaterial
          color={stairBColor}
          map={clayTex?.map}
          bumpMap={clayTex?.bumpMap}
          bumpScale={0.012}
          roughnessMap={clayTex?.roughnessMap}
          roughness={0.9}
          metalness={0.04}
        />
      </mesh>
      {/* Step 3 (high) */}
      <mesh geometry={STAIR_STEP3_GEOM} position={[1 / 3, 0.5, 0]} castShadow receiveShadow onClick={handleClick}>
        <meshStandardMaterial
          color={stairAColor}
          map={clayTex?.map}
          bumpMap={clayTex?.bumpMap}
          bumpScale={0.012}
          roughnessMap={clayTex?.roughnessMap}
          roughness={0.9}
          metalness={0.04}
        />
      </mesh>

      {/* Pale warm-beige rounded tread leading-edge nosing highlights & shaded risers */}
      {STAIR_STEPS.map((st, idx) => (
        <group key={idx}>
          <mesh
            geometry={STAIR_NOSING_GEOM}
            position={[st.x - 1 / 6 + 0.028, st.topY + 0.003, 0]}
            raycast={NOOP_RAYCAST}
          >
            <meshStandardMaterial color={theme.stairHighlight} roughness={0.68} metalness={0.04} />
          </mesh>
          <mesh
            geometry={STAIR_RISER_GEOM}
            position={[st.x - 1 / 6 - 0.004, st.riserY, 0]}
            raycast={NOOP_RAYCAST}
          >
            <meshStandardMaterial color={theme.stairRiser} roughness={0.95} metalness={0.03} />
          </mesh>
        </group>
      ))}

      {/* Sloped architectural side stringers framing the stair treads */}
      <mesh
        geometry={SHARED_STAIR_STRINGER_GEOM}
        position={[0, 0, -0.455]}
        castShadow
        receiveShadow
        raycast={NOOP_RAYCAST}
      >
        <meshStandardMaterial
          color={stairBColor}
          map={clayTex?.map}
          bumpMap={clayTex?.bumpMap}
          bumpScale={0.01}
          roughnessMap={clayTex?.roughnessMap}
          roughness={0.88}
          metalness={0.05}
        />
      </mesh>
      <mesh
        geometry={SHARED_STAIR_STRINGER_GEOM}
        position={[0, 0, 0.455]}
        castShadow
        receiveShadow
        raycast={NOOP_RAYCAST}
      >
        <meshStandardMaterial
          color={stairBColor}
          map={clayTex?.map}
          bumpMap={clayTex?.bumpMap}
          bumpScale={0.01}
          roughnessMap={clayTex?.roughnessMap}
          roughness={0.88}
          metalness={0.05}
        />
      </mesh>

      {/* Subtle golden rounded lit tread strips when stair cell is lit */}
      {isLit && (
        <>
          <mesh position={[-1 / 3, 1 / 3 + 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.25, 0.74]} />
            <meshBasicMaterial
              color={theme.litFloorFill}
              map={litFillTex ?? undefined}
              transparent
              opacity={theme.litFloorOpacity}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[0, 2 / 3 + 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.25, 0.74]} />
            <meshBasicMaterial
              color={theme.litFloorFill}
              map={litFillTex ?? undefined}
              transparent
              opacity={theme.litFloorOpacity}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[1 / 3, 1.012, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.25, 0.74]} />
            <meshBasicMaterial
              color={theme.litFloorFill}
              map={litFillTex ?? undefined}
              transparent
              opacity={theme.litFloorOpacity}
              depthWrite={false}
            />
          </mesh>
        </>
      )}
    </group>
  );
}

export function DioramaBoard() {
  const level = useGameStore((s) => s.level);
  const state = useGameStore((s) => s.state);
  const world = useGameStore((s) => s.world);
  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const showCover = useGameStore((s) => s.showCover);
  const themeId = useGameStore((s) => s.theme);
  const pendingPrismSelection = useGameStore((s) => s.pendingPrismSelection);
  const pendingSplitterSelection = useGameStore((s) => s.pendingSplitterSelection);
  const pendingVerticalPrismSelection = useGameStore((s) => s.pendingVerticalPrismSelection);
  const hasPushedInLevel = useGameStore((s) => s.hasPushedInLevel);
  const firstPushAnchor = useGameStore((s) => s.firstPushAnchor);
  const hintStep = useGameStore((s) => s.hintStep);
  const hintTier = useGameStore((s) => s.hintTier);
  const completedStars = useGameStore((s) => s.completedStars);
  const bestMoves = useGameStore((s) => s.bestMoves);
  const seenTips = useGameStore((s) => s.seenTips);
  const dismissedOnboarding = useGameStore((s) => s.dismissedOnboarding);
  const moveTo = useGameStore((s) => s.moveTo);
  const interactPrism = useGameStore((s) => s.interactPrism);
  const interactSplitter = useGameStore((s) => s.interactSplitter);
  const interactVerticalPrism = useGameStore((s) => s.interactVerticalPrism);
  const clearFirstPushAnchor = useGameStore((s) => s.clearFirstPushAnchor);
  const theme = getSceneTheme(themeId);

  // Sync shared tri-face gypsum shader uniforms synchronously so frame 0 matches active theme
  syncTriFaceGypsumUniforms(theme.solidTopTint, theme.solidLitSideTint, theme.solidShadeSideTint);

  const displayWorld = visualPhase === 'walk' && activeAnimation ? activeAnimation.preWorld : world;

  const [gx, , gz] = level.gridSize;

  useEffect(() => {
    if (!firstPushAnchor) return;
    const timer = window.setTimeout(() => {
      clearFirstPushAnchor();
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [firstPushAnchor, clearFirstPushAnchor]);

  const solidTiles = useMemo(
    () => level.tiles.filter((t) => t.type === 'solid'),
    [level.tiles],
  );
  const stairTiles = useMemo(
    () => level.tiles.filter((t) => t.type === 'stair'),
    [level.tiles],
  );

  // Compute all lit walkable floor decal positions (above solid tiles, active bridges, and low lightLifts)
  const litDecalPositions = useMemo(() => {
    const positions: Array<{ key: string; pos: [number, number, number] }> = [];
    for (const tile of level.tiles) {
      if (tile.type === 'stair') continue;
      const tileKey = coordKey(tile.pos);
      const isActive =
        tile.type === 'solid' ||
        displayWorld.activeBridges.has(tileKey) ||
        (tile.type === 'lightLift' && !displayWorld.activeLifts.has(tileKey));
      if (!isActive) continue;
      const above: Coord3D = [tile.pos[0], tile.pos[1] + 1, tile.pos[2]];
      const aboveKey = coordKey(above);
      if (displayWorld.litCoords.has(aboveKey)) {
        positions.push({
          key: aboveKey,
          pos: [tile.pos[0], tile.pos[1] + 1.015, tile.pos[2]],
        });
      }
    }
    return positions;
  }, [level.tiles, displayWorld]);

  const guideTarget = useMemo(() => {
    if (hintStep) return null;
    return (
      getOnboardingGuide({
        level,
        world: displayWorld,
        isWon: state.isWon,
        showCover,
        isTestMode: isTestModeUrl(),
        deterministicMode,
        hasPushedInLevel,
        completedStars,
        bestMoves,
        seenTips,
        dismissedOnboarding,
      })?.highlightTarget ?? null
    );
  }, [
    hintStep,
    level,
    displayWorld,
    state.isWon,
    showCover,
    deterministicMode,
    hasPushedInLevel,
    completedStars,
    bestMoves,
    seenTips,
    dismissedOnboarding,
  ]);

  return (
    <group name="diorama-board">
      {/* Japanese Lacquer Tray, Dual-Layer Moat & Columnar Basalt Floating Island (lazy-loaded) */}
      <Suspense fallback={null}>
        <LazyFloatingBasaltPedestal
          gx={gx}
          gz={gz}
          deterministicMode={deterministicMode}
          theme={theme}
        />
        <ShadowSync />
      </Suspense>

      {/* Architectural Gypsum Solid Tiles */}
      {solidTiles.map((tile) => (
        <SolidBlockTile key={coordKey(tile.pos)} tile={tile} theme={theme} onSelectTop={moveTo} />
      ))}

      {/* 3-Step Terracotta Stairs */}
      {stairTiles.map((tile) => (
        <TerracottaStairTile
          key={coordKey(tile.pos)}
          tile={tile}
          isLit={displayWorld.litCoords.has(coordKey(tile.pos))}
          theme={theme}
          onSelectStair={moveTo}
        />
      ))}

      {/* High-Contrast Lit Floor Decals */}
      {litDecalPositions.map((d) => (
        <LitFloorDecal key={d.key} pos={d.pos} theme={theme} />
      ))}

      {/* Perimeter Bonsai Decorations (lazy-loaded non-interactive garden accents) */}
      {(level.decorations?.length ?? 0) > 0 && (
        <Suspense fallback={null}>
          <LazyBonsaiDecorations
            decorations={level.decorations ?? []}
            deterministicMode={deterministicMode}
            theme={theme}
          />
          <ShadowSync />
        </Suspense>
      )}

      {/* Cut-bridge / lift-stand disambiguation candidate stand rings */}
      {(() => {
        const activeStandSelection = pendingPrismSelection
          ? {
              prefix: 'stand',
              fill: '#7FE7DC',
              positions: pendingPrismSelection.standPositions,
              onPick: (pos: Coord3D) => interactPrism(pendingPrismSelection.prismId, pos),
            }
          : pendingSplitterSelection
            ? {
                prefix: 'splitter-stand',
                fill: '#6CE5E8',
                positions: pendingSplitterSelection.standPositions,
                onPick: (pos: Coord3D) => interactSplitter(pendingSplitterSelection.splitterId, pos),
              }
            : pendingVerticalPrismSelection
              ? {
                  prefix: 'vprism-stand',
                  fill: '#7CEAD0',
                  positions: pendingVerticalPrismSelection.standPositions,
                  onPick: (pos: Coord3D) =>
                    interactVerticalPrism(pendingVerticalPrismSelection.verticalPrismId, pos),
                }
              : null;
        if (!activeStandSelection) return null;
        return activeStandSelection.positions.map((pos) => (
          <group
            key={`${activeStandSelection.prefix}-${coordKey(pos)}`}
            position={[pos[0], getPlayerFootY(level, pos) + 0.04, pos[2]]}
          >
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              onClick={(e) => {
                e.stopPropagation();
                if (!pointerGesture.isCleanTap(e)) return;
                activeStandSelection.onPick(pos);
              }}
            >
              <ringGeometry args={[0.24, 0.4, 24]} />
              <meshBasicMaterial color="#189E8E" side={2} />
            </mesh>
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              onClick={(e) => {
                e.stopPropagation();
                if (!pointerGesture.isCleanTap(e)) return;
                activeStandSelection.onPick(pos);
              }}
            >
              <circleGeometry args={[0.24, 20]} />
              <meshBasicMaterial
                color={activeStandSelection.fill}
                transparent
                opacity={0.38}
                depthWrite={false}
              />
            </mesh>
          </group>
        ));
      })()}

      {/* First-push steady anchor ring beneath player feet */}
      {firstPushAnchor && (
        <mesh
          position={[
            firstPushAnchor.pos[0],
            getPlayerFootY(level, firstPushAnchor.pos) + 0.035,
            firstPushAnchor.pos[2],
          ]}
          rotation={[-Math.PI / 2, 0, 0]}
          raycast={NOOP_RAYCAST}
        >
          <ringGeometry args={[0.3, 0.42, 24]} />
          <meshBasicMaterial color="#C86D51" transparent opacity={0.85} depthWrite={false} />
        </mesh>
      )}

      {/* Instant tactile tap confirmation ripple on walkable tiles */}
      <TapRippleOverlay deterministicMode={deterministicMode} theme={theme} />

      {/* Lazy-loaded 3D onboarding & two-tier hint highlight overlay (all NOOP_RAYCAST) */}
      {(hintStep || guideTarget) && (
        <Suspense fallback={null}>
          <LazyHintGuideOverlay
            level={level}
            blocks={state.blocks}
            hintStep={hintStep}
            hintTier={hintTier}
            guideTarget={guideTarget}
            displayWorld={displayWorld}
          />
        </Suspense>
      )}
    </group>
  );
}
