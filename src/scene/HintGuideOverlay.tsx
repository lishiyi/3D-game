import { useMemo } from 'react';
import { DIR_VECTORS } from '../core/grid';
import type { DerivedWorld, LevelDefinition, SolutionStep } from '../core/types';
import type { HintTier } from '../store/useGameStore';
import type { OnboardingHighlightTarget } from '../ui/onboarding';
import { dirToRotationY, getPlayerFootY, NOOP_RAYCAST } from './sceneUtils';

interface HintGuideOverlayProps {
  level: LevelDefinition;
  blocks: Array<{ id: string; pos: [number, number, number] }>;
  hintStep: SolutionStep | null;
  hintTier: HintTier;
  guideTarget: OnboardingHighlightTarget | null;
  displayWorld: DerivedWorld;
}

export function HintGuideOverlay({
  level,
  blocks,
  hintStep,
  hintTier,
  guideTarget,
}: HintGuideOverlayProps) {
  const hintVisual = useMemo(() => {
    if (!hintStep) return null;
    let ringPos: [number, number, number] | null = null;
    let standPos: [number, number, number] | null = null;
    let pushArrow: { pos: [number, number, number]; rotY: number } | null = null;

    if (hintStep.type === 'rotatePrism') {
      const p = level.prisms.find((item) => item.id === hintStep.prismId);
      ringPos = p ? [p.pos[0], p.pos[1] + 0.04, p.pos[2]] : null;
      if (hintTier === 2) {
        standPos = [
          hintStep.standPos[0],
          getPlayerFootY(level, hintStep.standPos) + 0.045,
          hintStep.standPos[2],
        ];
      }
    } else if (hintStep.type === 'rotateSplitter') {
      const s = (level.splitters ?? []).find((item) => item.id === hintStep.splitterId);
      ringPos = s ? [s.pos[0], s.pos[1] + 0.04, s.pos[2]] : null;
      if (hintTier === 2) {
        standPos = [
          hintStep.standPos[0],
          getPlayerFootY(level, hintStep.standPos) + 0.045,
          hintStep.standPos[2],
        ];
      }
    } else if (hintStep.type === 'rotateVerticalPrism') {
      const vp = (level.verticalPrisms ?? []).find((item) => item.id === hintStep.verticalPrismId);
      ringPos = vp ? [vp.pos[0], vp.pos[1] + (vp.tilt === 'down' ? 0.14 : 0.04), vp.pos[2]] : null;
      if (hintTier === 2) {
        standPos = [
          hintStep.standPos[0],
          getPlayerFootY(level, hintStep.standPos) + 0.045,
          hintStep.standPos[2],
        ];
      }
    } else if (hintStep.type === 'pushBlock') {
      const b = blocks.find((item) => item.id === hintStep.blockId);
      if (b) {
        ringPos = [b.pos[0], b.pos[1] + 0.04, b.pos[2]];
        if (hintTier === 2) {
          const [dx, , dz] = DIR_VECTORS[hintStep.dir];
          pushArrow = {
            pos: [b.pos[0] + dx * 0.62, b.pos[1] + 0.45, b.pos[2] + dz * 0.62],
            rotY: dirToRotationY(hintStep.dir),
          };
          standPos = [
            hintStep.standPos[0],
            getPlayerFootY(level, hintStep.standPos) + 0.045,
            hintStep.standPos[2],
          ];
        }
      }
    } else {
      ringPos = [hintStep.target[0], getPlayerFootY(level, hintStep.target) + 0.04, hintStep.target[2]];
    }

    if (!ringPos) return null;
    return { ringPos, standPos, pushArrow };
  }, [hintStep, hintTier, level, blocks]);

  const guideRingPos: [number, number, number] | null = useMemo(() => {
    if (hintStep || !guideTarget) return null;
    if (guideTarget.kind === 'prism') {
      const p = level.prisms.find((item) => item.id === guideTarget.id);
      return p ? [p.pos[0], p.pos[1] + 0.045, p.pos[2]] : null;
    }
    if (guideTarget.kind === 'block') {
      const b = blocks.find((item) => item.id === guideTarget.id);
      return b ? [b.pos[0], b.pos[1] + 0.045, b.pos[2]] : null;
    }
    return [
      guideTarget.pos[0],
      getPlayerFootY(level, guideTarget.pos) + 0.045,
      guideTarget.pos[2],
    ];
  }, [hintStep, guideTarget, level, blocks]);

  return (
    <group>
      {/* Non-blocking onboarding highlight ring (L01/L02 first playthrough, NOOP_RAYCAST) */}
      {guideRingPos && (
        <group position={guideRingPos}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={5}>
            <ringGeometry args={[0.42, 0.52, 32]} />
            <meshBasicMaterial color="#E6A938" transparent opacity={0.92} depthWrite={false} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={4}>
            <ringGeometry args={[0.52, 0.62, 32]} />
            <meshBasicMaterial color="#F6D57A" transparent opacity={0.35} depthWrite={false} />
          </mesh>
        </group>
      )}

      {/* Two-tier solver hint visuals (Tier 1: target ring; Tier 2: + stand ring & push arrow; all NOOP_RAYCAST) */}
      {hintVisual && (
        <group>
          <mesh
            position={hintVisual.ringPos}
            rotation={[-Math.PI / 2, 0, 0]}
            raycast={NOOP_RAYCAST}
            renderOrder={6}
          >
            <ringGeometry args={[0.38, 0.48, 28]} />
            <meshBasicMaterial color="#E6A938" transparent opacity={0.94} depthWrite={false} />
          </mesh>

          {hintVisual.standPos && (
            <group position={hintVisual.standPos}>
              <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={6}>
                <ringGeometry args={[0.24, 0.36, 24]} />
                <meshBasicMaterial color="#189E8E" transparent opacity={0.9} depthWrite={false} />
              </mesh>
              <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={5}>
                <circleGeometry args={[0.24, 20]} />
                <meshBasicMaterial color="#7FE7DC" transparent opacity={0.32} depthWrite={false} />
              </mesh>
            </group>
          )}

          {hintVisual.pushArrow && (
            <group position={hintVisual.pushArrow.pos} rotation={[0, hintVisual.pushArrow.rotY, 0]}>
              <mesh
                position={[-0.08, 0, 0]}
                rotation={[0, 0, -Math.PI / 2]}
                raycast={NOOP_RAYCAST}
                renderOrder={7}
              >
                <cylinderGeometry args={[0.045, 0.045, 0.24, 12]} />
                <meshBasicMaterial color="#E6A938" transparent opacity={0.95} depthWrite={false} />
              </mesh>
              <mesh
                position={[0.14, 0, 0]}
                rotation={[0, 0, -Math.PI / 2]}
                raycast={NOOP_RAYCAST}
                renderOrder={7}
              >
                <coneGeometry args={[0.12, 0.24, 12]} />
                <meshBasicMaterial color="#C86D51" transparent opacity={0.98} depthWrite={false} />
              </mesh>
            </group>
          )}
        </group>
      )}
    </group>
  );
}
