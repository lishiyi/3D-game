import { coordKey } from '../core/grid';
import type { Coord3D, DerivedWorld, LevelDefinition, StarRating } from '../core/types';

export type OnboardingHighlightTarget =
  | { kind: 'prism'; id: string }
  | { kind: 'block'; id: string }
  | { kind: 'goal'; pos: Coord3D };

export interface OnboardingGuideState {
  levelId: 'level01' | 'level02';
  stageId: 'level01-prism' | 'level01-goal' | 'level02-block';
  text: string;
  highlightTarget: OnboardingHighlightTarget;
}

export interface OnboardingGuideInput {
  level: LevelDefinition;
  world: DerivedWorld;
  isWon: boolean;
  showCover: boolean;
  isTestMode: boolean;
  deterministicMode: boolean;
  hasPushedInLevel: boolean;
  completedStars: Record<string, StarRating>;
  bestMoves: Record<string, number>;
  seenTips: Record<string, true>;
  dismissedOnboarding: Record<string, true>;
}

export type MechanicTipLevelId = 'level04' | 'level05' | 'level11' | 'level21';

export function isMechanicTipLevel(levelId: string): levelId is MechanicTipLevelId {
  return (
    levelId === 'level04' ||
    levelId === 'level05' ||
    levelId === 'level11' ||
    levelId === 'level21'
  );
}

/**
 * Pure selector for L01/L02 non-blocking onboarding step bubbles and 3D guide highlight.
 */
export function getOnboardingGuide(input: OnboardingGuideInput): OnboardingGuideState | null {
  const {
    level,
    world,
    isWon,
    showCover,
    isTestMode,
    deterministicMode,
    hasPushedInLevel,
    completedStars,
    bestMoves,
    seenTips,
    dismissedOnboarding,
  } = input;

  if (showCover || isTestMode || deterministicMode || isWon) return null;
  if (level.id !== 'level01' && level.id !== 'level02') return null;

  const alreadyCleared =
    (completedStars[level.id] ?? 0) > 0 || bestMoves[level.id] !== undefined;
  if (alreadyCleared) return null;
  if (dismissedOnboarding[level.id] || seenTips[`guide:${level.id}`]) return null;

  if (level.id === 'level01') {
    const hasActiveLightBridge = level.tiles.some(
      (t) => t.type === 'lightBridge' && world.activeBridges.has(coordKey(t.pos)),
    );
    if (!hasActiveLightBridge) {
      const prismId = level.prisms[0]?.id ?? 'p1';
      return {
        levelId: 'level01',
        stageId: 'level01-prism',
        text: '点击高亮的棱镜旋转，照亮光藤桥凝实通路',
        highlightTarget: { kind: 'prism', id: prismId },
      };
    }
    return {
      levelId: 'level01',
      stageId: 'level01-goal',
      text: '光藤桥已凝实，点击朱红鸟居或桥面即可通关',
      highlightTarget: { kind: 'goal', pos: level.goal },
    };
  }

  // level02: fade out automatically once the player pushes the inkstone block
  if (hasPushedInLevel) return null;
  const blockId = level.blocks[0]?.id ?? 'b1';
  return {
    levelId: 'level02',
    stageId: 'level02-block',
    text: '幽影桥须背光方现——点击墨玉石推入光路挡光即可搭桥（长按棱镜可预演下一转光路）',
    highlightTarget: { kind: 'block', id: blockId },
  };
}
