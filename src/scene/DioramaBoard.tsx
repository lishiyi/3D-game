import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { coordKey } from '../core/grid';
import type { Coord3D, DecorationDef, LevelTile } from '../core/types';
import { useGameStore } from '../store/useGameStore';
import {
  dirToRotationY,
  getPlayerFootY,
  getSandTexture,
  getWaterTexture,
  NOOP_RAYCAST,
  pointerGesture,
} from './sceneUtils';
import { ContactShadow } from './ContactShadow';
import {
  getGypsumTextureSet,
  getMicroTintedColor,
  getTerracottaTextureSet,
} from './proceduralMaterials';
import { getSceneTheme, type SceneTheme } from './themes';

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

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!pointerGesture.isCleanTap(e)) return;
    if (!e.face || e.face.normal.y <= 0.9) return;
    onSelectTop([x, y + 1, z]);
  };

  return (
    <group position={[x, y, z]}>
      {/* Main architectural gypsum body */}
      <mesh
        position={[0, 0.46, 0]}
        castShadow
        receiveShadow
        onClick={handleClick}
      >
        <boxGeometry args={[0.98, 0.92, 0.98]} />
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
      {/* Slightly chamfered top cap for crisp grid legibility */}
      <mesh
        position={[0, 0.96, 0]}
        castShadow
        receiveShadow
        onClick={handleClick}
      >
        <boxGeometry args={[0.93, 0.08, 0.93]} />
        <meshStandardMaterial
          color={mainColor}
          map={gypsumTex?.map}
          bumpMap={gypsumTex?.bumpMap}
          bumpScale={0.011}
          roughnessMap={gypsumTex?.roughnessMap}
          roughness={0.95}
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
        <boxGeometry args={[1 / 3 + 0.01, 1 / 3, 0.94]} />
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
        <boxGeometry args={[1 / 3 + 0.01, 2 / 3, 0.94]} />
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
        <boxGeometry args={[1 / 3, 1.0, 0.94]} />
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

      {/* Subtle golden lit tread strips when stair cell is lit */}
      {isLit && (
        <>
          <mesh position={[-1 / 3, 1 / 3 + 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.24, 0.74]} />
            <meshBasicMaterial color={theme.litFloorFill} transparent opacity={theme.litFloorOpacity} depthWrite={false} />
          </mesh>
          <mesh position={[0, 2 / 3 + 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.24, 0.74]} />
            <meshBasicMaterial color={theme.litFloorFill} transparent opacity={theme.litFloorOpacity} depthWrite={false} />
          </mesh>
          <mesh position={[1 / 3, 1.012, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.24, 0.74]} />
            <meshBasicMaterial color={theme.litFloorFill} transparent opacity={theme.litFloorOpacity} depthWrite={false} />
          </mesh>
        </>
      )}
    </group>
  );
}

function WaterAccentDecoration({
  pos,
  waterTexture,
  deterministicMode,
  theme,
}: {
  pos: Coord3D;
  waterTexture: THREE.CanvasTexture | null;
  deterministicMode: boolean;
  theme: SceneTheme;
}) {
  const [x, y, z] = pos;
  const rippleRef = useRef<THREE.Mesh>(null);
  const rippleMatRef = useRef<THREE.MeshBasicMaterial>(null);

  useFrame(({ clock }) => {
    const t = deterministicMode ? 0 : clock.getElapsedTime();
    const phase = ((t * 0.28 + x * 0.19 + z * 0.31) % 1 + 1) % 1;
    if (rippleRef.current) {
      const s = 0.48 + phase * 0.62;
      rippleRef.current.scale.set(s, s, 1);
    }
    if (rippleMatRef.current) {
      rippleMatRef.current.opacity = Math.sin(phase * Math.PI) * 0.34;
    }
  });

  return (
    <group position={[x, y, z]}>
      <mesh position={[0, 0.03, 0]} raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.92, 0.04, 0.92]} />
        <meshStandardMaterial
          color={theme.pondColor}
          map={waterTexture ?? undefined}
          emissive={theme.pondEmissive}
          emissiveIntensity={theme.pondEmissiveBase}
          roughness={0.22}
          metalness={0.14}
        />
      </mesh>
      <mesh
        ref={rippleRef}
        position={[0, 0.055, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={NOOP_RAYCAST}
      >
        <ringGeometry args={[0.24, 0.3, 20]} />
        <meshBasicMaterial
          ref={rippleMatRef}
          color={theme.pondRipple}
          transparent
          opacity={0.22}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

function BonsaiDecoration({
  deco,
  waterTexture,
  deterministicMode,
  theme,
}: {
  deco: DecorationDef;
  waterTexture: THREE.CanvasTexture | null;
  deterministicMode: boolean;
  theme: SceneTheme;
}) {
  const [x, y, z] = deco.pos;
  // Perimeter decorations at y=0 sit on the sand bed (top y=0.03), so lift +0.004 above sand
  const shadowY = y === 0 ? 0.034 : 0.004;

  if (deco.kind === 'pine') {
    return (
      <group position={[x, y, z]}>
        <ContactShadow theme={theme} size={1.05} y={shadowY} opacityScale={0.95} />
        {/* Mossy stone base */}
        <mesh position={[0, 0.06, 0]} raycast={NOOP_RAYCAST}>
          <cylinderGeometry args={[0.34, 0.38, 0.12, 7]} />
          <meshStandardMaterial color="#8E9683" roughness={0.9} flatShading />
        </mesh>
        {/* Trunk */}
        <mesh position={[0, 0.32, 0]} castShadow raycast={NOOP_RAYCAST}>
          <cylinderGeometry args={[0.06, 0.09, 0.44, 6]} />
          <meshStandardMaterial color="#6A5240" roughness={0.9} />
        </mesh>
        {/* Layered geometric pine tiers */}
        <mesh position={[0, 0.62, 0]} castShadow raycast={NOOP_RAYCAST}>
          <coneGeometry args={[0.36, 0.42, 6]} />
          <meshStandardMaterial color={theme.pineColors[0]} roughness={0.85} flatShading />
        </mesh>
        <mesh position={[0, 0.9, 0]} castShadow raycast={NOOP_RAYCAST}>
          <coneGeometry args={[0.27, 0.36, 6]} />
          <meshStandardMaterial color={theme.pineColors[1]} roughness={0.85} flatShading />
        </mesh>
        <mesh position={[0, 1.14, 0]} castShadow raycast={NOOP_RAYCAST}>
          <coneGeometry args={[0.17, 0.28, 6]} />
          <meshStandardMaterial color={theme.pineColors[2]} roughness={0.85} flatShading />
        </mesh>
      </group>
    );
  }

  if (deco.kind === 'lantern') {
    return (
      <group position={[x, y, z]}>
        <ContactShadow theme={theme} size={0.84} y={shadowY} opacityScale={0.9} />
        {/* Stone plinth */}
        <mesh position={[0, 0.07, 0]} raycast={NOOP_RAYCAST}>
          <boxGeometry args={[0.38, 0.14, 0.38]} />
          <meshStandardMaterial color="#9E978B" roughness={0.9} />
        </mesh>
        {/* Pillar */}
        <mesh position={[0, 0.28, 0]} castShadow raycast={NOOP_RAYCAST}>
          <cylinderGeometry args={[0.08, 0.1, 0.3, 6]} />
          <meshStandardMaterial color="#8D867B" roughness={0.9} />
        </mesh>
        {/* Warm fire-box core */}
        <mesh position={[0, 0.52, 0]} raycast={NOOP_RAYCAST}>
          <boxGeometry args={[0.18, 0.18, 0.18]} />
          <meshStandardMaterial
            color="#FFE49E"
            emissive="#FFBE55"
            emissiveIntensity={theme.lanternEmissiveInt}
            roughness={0.4}
          />
        </mesh>
        {/* Stone lantern roof */}
        <mesh position={[0, 0.69, 0]} castShadow raycast={NOOP_RAYCAST}>
          <coneGeometry args={[0.3, 0.18, 4]} />
          <meshStandardMaterial color="#7C766C" roughness={0.9} flatShading />
        </mesh>
      </group>
    );
  }

  return (
    <WaterAccentDecoration
      pos={deco.pos}
      waterTexture={waterTexture}
      deterministicMode={deterministicMode}
      theme={theme}
    />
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
  const firstPushAnchor = useGameStore((s) => s.firstPushAnchor);
  const hintStep = useGameStore((s) => s.hintStep);
  const moveTo = useGameStore((s) => s.moveTo);
  const interactPrism = useGameStore((s) => s.interactPrism);
  const interactSplitter = useGameStore((s) => s.interactSplitter);
  const clearFirstPushAnchor = useGameStore((s) => s.clearFirstPushAnchor);
  const theme = getSceneTheme(themeId);

  const displayWorld = visualPhase === 'walk' && activeAnimation ? activeAnimation.preWorld : world;

  const [gx, , gz] = level.gridSize;
  const centerX = (gx - 1) / 2;
  const centerZ = (gz - 1) / 2;

  const sandTexture = useMemo(() => getSandTexture(), []);
  const waterTexture = useMemo(() => getWaterTexture(), []);
  const pondMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame(({ clock }) => {
    const t = deterministicMode ? 0 : clock.getElapsedTime();
    if (waterTexture) {
      if (deterministicMode) {
        waterTexture.offset.set(0, 0);
      } else {
        waterTexture.offset.set(t * 0.018, Math.sin(t * 0.45) * 0.016);
      }
    }
    if (pondMatRef.current) {
      pondMatRef.current.emissiveIntensity = deterministicMode
        ? theme.pondEmissiveBase
        : theme.pondEmissiveBase + Math.sin(t * 1.35) * 0.04;
    }
  });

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
    if (hintStep.type === 'pushBlock') {
      const b = useGameStore.getState().state.blocks.find((item) => item.id === hintStep.blockId);
      return b ? [b.pos[0], b.pos[1] + 0.04, b.pos[2]] : null;
    }
    return [hintStep.target[0], getPlayerFootY(level, hintStep.target) + 0.04, hintStep.target[2]];
  }, [hintStep, level]);

  return (
    <group name="diorama-board">
      {/* Floating Basalt Pedestal & Dry-Garden Sand Basin */}
      <group position={[centerX, 0, centerZ]}>
        {/* Upper basalt bezel (Y: -0.30 to -0.02) */}
        <mesh position={[0, -0.16, 0]} receiveShadow raycast={NOOP_RAYCAST}>
          <boxGeometry args={[gx + 1.15, 0.28, gz + 1.15]} />
          <meshStandardMaterial color={theme.basaltUpper} roughness={0.9} metalness={0.08} />
        </mesh>
        {/* Chamfered floating lower plinth (Y: -0.70 to -0.30) */}
        <mesh position={[0, -0.5, 0]} raycast={NOOP_RAYCAST}>
          <boxGeometry args={[gx + 0.72, 0.4, gz + 0.72]} />
          <meshStandardMaterial color={theme.basaltLower} roughness={0.92} metalness={0.08} />
        </mesh>
        {/* Subtle celadon water pond border strip (Y: -0.02 to 0.00) */}
        <mesh position={[0, -0.01, 0]} receiveShadow raycast={NOOP_RAYCAST}>
          <boxGeometry args={[gx + 0.94, 0.02, gz + 0.94]} />
          <meshStandardMaterial
            ref={pondMatRef}
            color={theme.pondColor}
            map={waterTexture ?? undefined}
            emissive={theme.pondEmissive}
            emissiveIntensity={theme.pondEmissiveBase}
            roughness={0.24}
            metalness={0.12}
          />
        </mesh>
        {/* Raked karesansui white sand bed (Y: 0.00 to +0.03, cleanly above water rim) */}
        <mesh position={[0, 0.015, 0]} receiveShadow raycast={NOOP_RAYCAST}>
          <boxGeometry args={[gx + 0.62, 0.03, gz + 0.62]} />
          <meshStandardMaterial
            color={theme.sandTint}
            map={sandTexture ?? undefined}
            roughness={0.95}
            metalness={0.02}
          />
        </mesh>
      </group>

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

      {/* Perimeter Bonsai Decorations */}
      {(level.decorations ?? []).map((deco, idx) => (
        <BonsaiDecoration
          key={`${deco.kind}-${idx}-${deco.pos.join(',')}`}
          deco={deco}
          waterTexture={waterTexture}
          deterministicMode={deterministicMode}
          theme={theme}
        />
      ))}

      {/* Cut-bridge / lift-stand disambiguation candidate stand rings */}
      {pendingPrismSelection &&
        pendingPrismSelection.standPositions.map((pos) => (
          <group
            key={`stand-${coordKey(pos)}`}
            position={[pos[0], getPlayerFootY(level, pos) + 0.04, pos[2]]}
          >
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              onClick={(e) => {
                e.stopPropagation();
                if (!pointerGesture.isCleanTap(e)) return;
                interactPrism(pendingPrismSelection.prismId, pos);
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
                interactPrism(pendingPrismSelection.prismId, pos);
              }}
            >
              <circleGeometry args={[0.24, 20]} />
              <meshBasicMaterial color="#7FE7DC" transparent opacity={0.38} depthWrite={false} />
            </mesh>
          </group>
        ))}

      {pendingSplitterSelection &&
        pendingSplitterSelection.standPositions.map((pos) => (
          <group
            key={`splitter-stand-${coordKey(pos)}`}
            position={[pos[0], getPlayerFootY(level, pos) + 0.04, pos[2]]}
          >
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              onClick={(e) => {
                e.stopPropagation();
                if (!pointerGesture.isCleanTap(e)) return;
                interactSplitter(pendingSplitterSelection.splitterId, pos);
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
                interactSplitter(pendingSplitterSelection.splitterId, pos);
              }}
            >
              <circleGeometry args={[0.24, 20]} />
              <meshBasicMaterial color="#6CE5E8" transparent opacity={0.38} depthWrite={false} />
            </mesh>
          </group>
        ))}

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
