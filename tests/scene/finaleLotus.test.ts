import { describe, expect, it } from 'vitest';
import { deriveWorld, initState } from '../../src/core/engine';
import { replaySolution, solveLevel } from '../../src/core/solver';
import { getLevelById } from '../../src/levels';
import {
  computeBrickOpacityFromPolar,
  computeFinaleTopZoom,
  computeOneWaySnapPolar,
  computeShowcaseBloomFromPolar,
  computeTopFactorFromPolar,
  createInitialFinaleDirectorState,
  evaluateFinaleDirectorStep,
  FINALE_BLOOM_DURATION_SEC,
  FINALE_RISING_DURATION_SEC,
  FINALE_SNAP_POLAR_THRESHOLD,
  FINALE_TOP_BRICK_OPACITY,
  FINALE_TOP_POLAR,
  FINALE_TOP_ZOOM_REF,
  FINALE_TOWER_DURATION_SEC,
  FINALE_TOWER_POLAR,
  getFreezePoseForFinalePhase,
  normalizeAzimuthToQuarterTurn,
} from '../../src/scene/finaleCamera';
import {
  computeBeamSignature,
  FINALE_LOTUS_PARAMS,
  FINALE_STATIC_SOLUTIONS,
  FINALE_TIER_SPECS,
  getResolvedFinaleTrilogy,
} from '../../src/scene/finaleSolutions';

describe('Phase B Finale Static Optimal Solutions (anti-staleness gate)', () => {
  it('replays all 3 acts to isWon===true, matches solveLevel().minInteractions, and preserves beam signatures', () => {
    const expectedVerticalCounts: Record<'level26a' | 'level26b' | 'level26', number> = {
      level26a: 0,
      level26b: 2,
      level26: 3,
    };

    const resolved = getResolvedFinaleTrilogy();
    expect(resolved).toHaveLength(3);

    for (const tier of resolved) {
      const level = getLevelById(tier.spec.id)!;
      const staticSteps = FINALE_STATIC_SOLUTIONS[tier.spec.id];
      const replay = replaySolution(level, initState(level), staticSteps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) continue;
      expect(replay.finalState.isWon).toBe(true);

      const solved = solveLevel(level);
      expect(solved.status).toBe('solvable');
      // Interactions count excludes the terminal moveToGoal step
      const staticInteractionCount = staticSteps.filter((s) => s.type !== 'moveToGoal').length;
      expect(staticInteractionCount).toBe(solved.minInteractions);

      // Verify beam signature matches fresh solver replay
      const freshReplay = replaySolution(level, initState(level), solved.steps!);
      expect(freshReplay.ok).toBe(true);
      if (freshReplay.ok) {
        const freshWorld = deriveWorld(level, freshReplay.finalState);
        expect(tier.beamSignature).toBe(computeBeamSignature(freshWorld.beams));
      }

      expect(tier.verticalBeams).toHaveLength(expectedVerticalCounts[tier.spec.id]);
    }
  });

  it('locks Phase B0 tier scales, rotations, lacquer palettes, primary/echo weights, and 8-petal sharpness', () => {
    expect(FINALE_TIER_SPECS.map((t) => t.scale)).toEqual([1.12, 1.01, 0.84]);
    expect(FINALE_TIER_SPECS.map((t) => t.topRotationY)).toEqual([0, Math.PI / 4, 0]);
    expect(FINALE_TIER_SPECS[0]!.palette).toEqual({
      core: '#FFF1BD',
      halo: '#F5A320',
      rim: '#6E3404',
      mainRadius: 0.112,
    });
    expect(FINALE_TIER_SPECS[1]!.palette).toEqual({
      core: '#DCFFF9',
      halo: '#28D6C4',
      rim: '#074C54',
      mainRadius: 0.102,
    });
    expect(FINALE_TIER_SPECS[2]!.palette).toEqual({
      core: '#FFC2A3',
      halo: '#EA3E28',
      rim: '#6B0F08',
      mainRadius: 0.098,
    });
    expect(FINALE_LOTUS_PARAMS).toEqual({
      primaryOpacity: 1.0,
      primaryWidthMul: 1.0,
      echoOpacity: 0.42,
      echoWidthMul: 0.74,
      centerAttenRadius: 0.95,
      verticalRingPrimaryRadius: 0.96,
      verticalRingEchoRadius: 0.7,
      petalSharpness: 1.24,
    });
  });
});

describe('Phase B Finale Camera Mathematics (Single-Writer pure helpers)', () => {
  it('computes exact locked B0 top-down framing at 390x844 and responsive landscape zoom', () => {
    expect(computeFinaleTopZoom(390, 844)).toBe(FINALE_TOP_ZOOM_REF);
    expect(computeFinaleTopZoom(1024, 768)).toBeGreaterThan(35);
    expect(computeTopFactorFromPolar(FINALE_TOP_POLAR)).toBeCloseTo(1, 5);
    expect(computeTopFactorFromPolar(FINALE_TOWER_POLAR)).toBeCloseTo(0, 5);
    expect(computeBrickOpacityFromPolar(FINALE_TOP_POLAR)).toBeCloseTo(FINALE_TOP_BRICK_OPACITY, 5);
    expect(computeBrickOpacityFromPolar(FINALE_TOWER_POLAR)).toBeCloseTo(1, 5);
    expect(computeShowcaseBloomFromPolar(FINALE_TOP_POLAR)).toBeCloseTo(1, 5);
    expect(computeShowcaseBloomFromPolar(FINALE_TOWER_POLAR)).toBeCloseTo(0, 5);
  });

  it('normalizes azimuth to nearest quarter turn and applies one-way release snap strictly under 6 degrees', () => {
    expect(normalizeAzimuthToQuarterTurn(0.2)).toBeCloseTo(0, 6);
    expect(normalizeAzimuthToQuarterTurn(1.4)).toBeCloseTo(Math.PI / 2, 6);
    expect(normalizeAzimuthToQuarterTurn(-1.5)).toBeCloseTo(-Math.PI / 2, 6);

    // One-way release snap: < 6° snaps to 0.02; >= 6° yields null (zero resistance when dragging away)
    expect(computeOneWaySnapPolar(0.05)).toBe(FINALE_TOP_POLAR);
    expect(computeOneWaySnapPolar(FINALE_SNAP_POLAR_THRESHOLD - 0.001)).toBe(FINALE_TOP_POLAR);
    expect(computeOneWaySnapPolar(FINALE_SNAP_POLAR_THRESHOLD + 0.001)).toBeNull();
    expect(computeOneWaySnapPolar(0.5)).toBeNull();
  });

  it('advances the four-beat director cleanly through tower -> rising -> bloom -> showcase and produces deterministic freeze frames', () => {
    const dir = createInitialFinaleDirectorState();
    const startPose = getFreezePoseForFinalePhase('tower', 390, 844);
    dir.startPose = startPose;

    const towerMid = evaluateFinaleDirectorStep({
      director: dir,
      phase: 'tower',
      deltaSec: FINALE_TOWER_DURATION_SEC * 0.5,
      width: 390,
      height: 844,
      currentPose: startPose,
      deterministicMode: false,
    });
    expect(towerMid.nextPhase).toBeUndefined();
    expect(towerMid.visual.bloomProgress).toBe(0);

    const towerEnd = evaluateFinaleDirectorStep({
      director: dir,
      phase: 'tower',
      deltaSec: FINALE_TOWER_DURATION_SEC * 0.6,
      width: 390,
      height: 844,
      currentPose: towerMid.pose!,
      deterministicMode: false,
    });
    expect(towerEnd.nextPhase).toBe('rising');

    dir.phase = 'rising';
    dir.phaseElapsed = 0;
    dir.startPose = towerEnd.pose!;
    dir.snappedAzimuth = normalizeAzimuthToQuarterTurn(towerEnd.pose!.azimuth);

    const risingEnd = evaluateFinaleDirectorStep({
      director: dir,
      phase: 'rising',
      deltaSec: FINALE_RISING_DURATION_SEC + 0.05,
      width: 390,
      height: 844,
      currentPose: towerEnd.pose!,
      deterministicMode: false,
    });
    expect(risingEnd.nextPhase).toBe('bloom');
    expect(risingEnd.pose!.polar).toBeCloseTo(FINALE_TOP_POLAR, 5);
    expect(risingEnd.visual.brickOpacity).toBeCloseTo(FINALE_TOP_BRICK_OPACITY, 5);

    dir.phase = 'bloom';
    dir.phaseElapsed = 0;
    const bloomEnd = evaluateFinaleDirectorStep({
      director: dir,
      phase: 'bloom',
      deltaSec: FINALE_BLOOM_DURATION_SEC + 0.05,
      width: 390,
      height: 844,
      currentPose: risingEnd.pose!,
      deterministicMode: false,
    });
    expect(bloomEnd.nextPhase).toBe('showcase');
    expect(bloomEnd.visual.bloomProgress).toBeCloseTo(1, 5);

    // Deterministic freeze-frame verification for tower (35°) & showcase (90°)
    const freezeTower = evaluateFinaleDirectorStep({
      director: createInitialFinaleDirectorState(),
      phase: 'tower',
      deltaSec: 0,
      width: 390,
      height: 844,
      currentPose: startPose,
      deterministicMode: true,
    });
    expect(freezeTower.visual.topFactor).toBe(0);
    expect(freezeTower.visual.brickOpacity).toBe(1);
    expect(freezeTower.visual.bloomProgress).toBe(0);

    const topPose = getFreezePoseForFinalePhase('showcase', 390, 844);
    const freezeShowcase = evaluateFinaleDirectorStep({
      director: createInitialFinaleDirectorState(),
      phase: 'showcase',
      deltaSec: 0,
      width: 390,
      height: 844,
      currentPose: topPose,
      deterministicMode: true,
    });
    expect(freezeShowcase.visual.polar).toBe(FINALE_TOP_POLAR);
    expect(freezeShowcase.visual.topFactor).toBeCloseTo(1, 5);
    expect(freezeShowcase.visual.brickOpacity).toBeCloseTo(FINALE_TOP_BRICK_OPACITY, 5);
    expect(freezeShowcase.visual.bloomProgress).toBeCloseTo(1, 5);
  });
});
