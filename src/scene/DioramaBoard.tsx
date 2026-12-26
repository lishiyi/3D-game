import { lazy, Suspense, useEffect, useMemo } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { coordKey } from '../core/grid';
import type { Coord3D, LevelTile } from '../core/types';
import { useGameStore } from '../store/useGameStore';
import {
  dirToRotationY,
  getPlayerFootY,
  getSandTexture,
  getWaterTexture,
  NOOP_RAYCAST,
  pointerGesture,
} from './sceneUtils';
import {
  getGypsumTextureSet,
  getMicroTintedColor,
  getTerracottaTextureSet,
  SHARED_STAIR_STRINGER_GEOM,
} from './proceduralMaterials';
import { getSceneTheme, type SceneTheme } from './themes';

const LazyFloatingBasaltPedestal = lazy(() =>
  import('./BonsaiGarden').then((m) => ({ default: m.FloatingBasaltPedestal })),
);
const LazyBonsaiDecorations = lazy(() =>
  import('./BonsaiDecorations').then((m) => ({ default: m.BonsaiDecorations })),
);

function LitFloorDecal({
  pos,
  theme,
}: {
  pos: [number, number, number];
  theme: SceneTheme;
}) {
  return (
    <group position={pos}>
      {/* Warm gold glowing fill */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={2}>
        <planeGeometry args={[0.76, 0.76]} />
        <meshBasicMaterial
          color={theme.litFloorFill}
          transparent
          opacity={theme.litFloorOpacity}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>
      {/* High-contrast deep amber inner frame */}
      <mesh position={[0, 0.004, -0.35]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={3}>
        <planeGeometry args={[0.76, 0.06]} />
        <meshBasicMaterial color={theme.litFloorBorder} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.004, 0.35]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={3}>
        <planeGeometry args={[0.76, 0.06]} />
        <meshBasicMaterial color={theme.litFloorBorder} depthWrite={false} />
      </mesh>
      <mesh position={[-0.35, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={3}>
        <planeGeometry args={[0.06, 0.64]} />
        <meshBasicMaterial color={theme.litFloorBorder} depthWrite={false} />
      </mesh>
      <mesh position={[0.35, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={3}>
        <planeGeometry args={[0.06, 0.64]} />
        <meshBasicMaterial color={theme.litFloorBorder} depthWrite={false} />
      </mesh>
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
  const gypsumTex = getGypsumTextureSet();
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
      {/* Main architectural gypsum body slightly inset beneath the overhanging coping slab */}
      <mesh
        position={[0, 0.458, 0]}
        castShadow
        receiveShadow
        onClick={handleSideClick}
      >
        <boxGeometry args={[0.94, 0.916, 0.94]} />
        <meshStandardMaterial
          color={trimColor}
          map={gypsumTex?.map}
          bumpMap={gypsumTex?.bumpMap}
          bumpScale={0.012}
          roughnessMap={gypsumTex?.roughnessMap}
          roughness={0.96}
          metalness={0.04}
        />
      </mesh>
      {/* Subtle architectural shadow reveal tucked under the coping overhang */}
      <mesh position={[0, 0.908, 0]} raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.955, 0.022, 0.955]} />
        <meshStandardMaterial color={theme.contactShadowColor} transparent opacity={0.18} roughness={1} />
      </mesh>
      {/* Overhanging thin coping slab (~0.025 per side): sole top-surface pick target (flush at y=1.0) */}
      <mesh
        position={[0, 0.96, 0]}
        castShadow
        receiveShadow
        onClick={handleTopClick}
      >
        <boxGeometry args={[0.99, 0.08, 0.99]} />
        <meshStandardMaterial
          color={mainColor}
          map={gypsumTex?.map}
          bumpMap={gypsumTex?.bumpMap}
          bumpScale={0.011}
          roughnessMap={gypsumTex?.roughnessMap}
          roughness={0.94}
          metalness={0.05}
        />
      </mesh>
    </group>
  );
}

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
      {/* Step 1 (low) */}
      <mesh position={[-1 / 3, 1 / 6, 0]} castShadow receiveShadow onClick={handleClick}>
        <boxGeometry args={[1 / 3 + 0.01, 1 / 3, 0.88]} />
        <meshStandardMaterial
          color={stairAColor}
          map={clayTex?.map}
          bumpMap={clayTex?.bumpMap}
          bumpScale={0.014}
          roughnessMap={clayTex?.roughnessMap}
          roughness={0.92}
          metalness={0.04}
        />
      </mesh>
      {/* Step 2 (mid) */}
      <mesh position={[0, 1 / 3, 0]} castShadow receiveShadow onClick={handleClick}>
        <boxGeometry args={[1 / 3 + 0.01, 2 / 3, 0.88]} />
        <meshStandardMaterial
          color={stairBColor}
          map={clayTex?.map}
          bumpMap={clayTex?.bumpMap}
          bumpScale={0.014}
          roughnessMap={clayTex?.roughnessMap}
          roughness={0.92}
          metalness={0.04}
        />
      </mesh>
      {/* Step 3 (high) */}
      <mesh position={[1 / 3, 0.5, 0]} castShadow receiveShadow onClick={handleClick}>
        <boxGeometry args={[1 / 3, 1.0, 0.88]} />
        <meshStandardMaterial
          color={stairAColor}
          map={clayTex?.map}
          bumpMap={clayTex?.bumpMap}
          bumpScale={0.014}
          roughnessMap={clayTex?.roughnessMap}
          roughness={0.92}
          metalness={0.04}
        />
      </mesh>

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
          bumpScale={0.012}
          roughnessMap={clayTex?.roughnessMap}
          roughness={0.9}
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
          bumpScale={0.012}
          roughnessMap={clayTex?.roughnessMap}
          roughness={0.9}
          metalness={0.05}
        />
      </mesh>

      {/* Subtle golden lit tread strips when stair cell is lit */}
      {isLit && (
        <>
          <mesh position={[-1 / 3, 1 / 3 + 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.24, 0.72]} />
            <meshBasicMaterial color={theme.litFloorFill} transparent opacity={theme.litFloorOpacity} depthWrite={false} />
          </mesh>
          <mesh position={[0, 2 / 3 + 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.24, 0.72]} />
            <meshBasicMaterial color={theme.litFloorFill} transparent opacity={theme.litFloorOpacity} depthWrite={false} />
          </mesh>
          <mesh position={[1 / 3, 1.012, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.24, 0.72]} />
            <meshBasicMaterial color={theme.litFloorFill} transparent opacity={theme.litFloorOpacity} depthWrite={false} />
          </mesh>
        </>
      )}
    </group>
  );
}

export function DioramaBoard() {
  const level = useGameStore((s) => s.level);
  const world = useGameStore((s) => s.world);
  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const themeId = useGameStore((s) => s.theme);
  const pendingPrismSelection = useGameStore((s) => s.pendingPrismSelection);
  const pendingSplitterSelection = useGameStore((s) => s.pendingSplitterSelection);
  const pendingVerticalPrismSelection = useGameStore((s) => s.pendingVerticalPrismSelection);
  const firstPushAnchor = useGameStore((s) => s.firstPushAnchor);
  const hintStep = useGameStore((s) => s.hintStep);
  const moveTo = useGameStore((s) => s.moveTo);
  const interactPrism = useGameStore((s) => s.interactPrism);
  const interactSplitter = useGameStore((s) => s.interactSplitter);
  const interactVerticalPrism = useGameStore((s) => s.interactVerticalPrism);
  const clearFirstPushAnchor = useGameStore((s) => s.clearFirstPushAnchor);
  const theme = getSceneTheme(themeId);

  const displayWorld = visualPhase === 'walk' && activeAnimation ? activeAnimation.preWorld : world;

  const [gx, , gz] = level.gridSize;
  const sandTexture = useMemo(() => getSandTexture(), []);
  const waterTexture = useMemo(() => getWaterTexture(), []);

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

  const hintRingPos: [number, number, number] | null = useMemo(() => {
    if (!hintStep) return null;
    if (hintStep.type === 'rotatePrism') {
      const p = level.prisms.find((item) => item.id === hintStep.prismId);
      return p ? [p.pos[0], p.pos[1] + 0.04, p.pos[2]] : null;
    }
    if (hintStep.type === 'rotateSplitter') {
      const s = (level.splitters ?? []).find((item) => item.id === hintStep.splitterId);
      return s ? [s.pos[0], s.pos[1] + 0.04, s.pos[2]] : null;
    }
    if (hintStep.type === 'rotateVerticalPrism') {
      const vp = (level.verticalPrisms ?? []).find((item) => item.id === hintStep.verticalPrismId);
      return vp ? [vp.pos[0], vp.pos[1] + (vp.tilt === 'down' ? 0.14 : 0.04), vp.pos[2]] : null;
    }
    if (hintStep.type === 'pushBlock') {
      const b = useGameStore.getState().state.blocks.find((item) => item.id === hintStep.blockId);
      return b ? [b.pos[0], b.pos[1] + 0.04, b.pos[2]] : null;
    }
    return [hintStep.target[0], getPlayerFootY(level, hintStep.target) + 0.04, hintStep.target[2]];
  }, [hintStep, level]);

  return (
    <group name="diorama-board">
      {/* Japanese Lacquer Tray, Dual-Layer Moat & Columnar Basalt Floating Island (lazy-loaded) */}
      <Suspense fallback={null}>
        <LazyFloatingBasaltPedestal
          gx={gx}
          gz={gz}
          sandTexture={sandTexture}
          waterTexture={waterTexture}
          deterministicMode={deterministicMode}
          theme={theme}
        />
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
            waterTexture={waterTexture}
            deterministicMode={deterministicMode}
            theme={theme}
          />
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

      {/* Optional solver hint ring */}
      {hintRingPos && (
        <mesh position={hintRingPos} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
          <ringGeometry args={[0.38, 0.48, 28]} />
          <meshBasicMaterial color="#E6A938" transparent opacity={0.9} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}
