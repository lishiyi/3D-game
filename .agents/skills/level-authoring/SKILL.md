---
name: level-authoring
description: >-
  Author, tune, or debug Helio-Terrarium puzzle levels (`src/levels/level*.json`)
  using the exact `LevelDefinition` schema, 4-facing L-prism reflection table,
  and mandatory three-state BFS solver gate (`tests/core/levels.solver.test.ts`).
  Use when creating, editing, or troubleshooting any level layout.
---

# Level Authoring & Solver Gate

Create or modify puzzle levels without reading the 35 KB `plan.md` in full.

## 1. Coordinate & Optics Reference

- **Grid coordinates**: `[x, y, z]` (`gridSize: [X, Y, Z]`).
- **Direction vectors** (`src/core/grid.ts`): `N: [0,0,-1]`, `E: [1,0,0]`, `S: [0,0,1]`, `W: [-1,0,0]`.
- **Tile types** (`src/core/types.ts`): `solid` | `lightBridge` | `shadowBridge` | `stair` (requires `climbDir`).
  - `lightBridge` at `(x, y, z)` is active (walkable/supporting) when the walking cell directly above it `(x, y + 1, z)` is lit (`litCoords`).
  - `shadowBridge` at `(x, y, z)` is active when the walking cell directly above it `(x, y + 1, z)` is unlit.
  - Entities (player, emitter, prism, block, goal) sit at `y + 1` above their supporting tile at `y`.
- **4-facing L-prism reflection table** (`src/core/optics.ts`, `inDir -> outDir`, else blocked by backplate):
  - `0` (NE): `S -> E`, `W -> N`
  - `1` (ES): `W -> S`, `N -> E`
  - `2` (SW): `N -> W`, `E -> S`
  - `3` (WN): `E -> N`, `S -> W`
  - Rotating increments `(facing + 1) % 4`.

## 2. Authoring Steps

1. Inspect `src/core/types.ts` (`LevelDefinition`) and an existing level (e.g., `src/levels/level01.json`) if needed.
2. Add or edit `src/levels/levelXX.json` with:
   - Unique `id` (e.g., `"level04"`), `name`, optional `subtitle`, `gridSize`, `expectedMinMoves`, `parMoves`, optional `initialCameraPreset`.
   - `tiles`, `emitters`, `prisms`, `blocks`, `playerStart`, `goal`, optional `decorations`.
3. Register new levels in `src/levels/index.ts` (`LEVELS` array) in progression order.
4. Keep `parMoves >= minInteractions >= expectedMinMoves`.

## 3. Mandatory Solver Gate Verification

Run the solver gate test suite:

```bash
npx vitest run tests/core/levels.solver.test.ts --reporter=dot
```

Every registered level must pass:
- `validateLevel(level).valid === true` with `errors: []`.
- `solveLevel(level).status === 'solvable'` (Phase 2+ target: `< 200ms` per level).
- `minInteractions >= level.expectedMinMoves` and `level.parMoves >= minInteractions`.
- `replaySolution(...)` succeeds with `isWon === true`, `moves === minInteractions`, and 3 stars (`calcStars`).
- For multi-branch or trap levels (like `level03`), add targeted branch and dead-end (`status === 'unsolvable'`) assertions in `tests/core/levels.solver.test.ts`.
