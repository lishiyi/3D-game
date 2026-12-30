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
- **Tile types** (`src/core/types.ts`): `solid` | `lightBridge` | `shadowBridge` | `stair` (requires `climbDir`) | `lightLift`.
  - `lightBridge` at `(x, y, z)` is active (walkable/supporting) when the walking cell directly above it `(x, y + 1, z)` is lit (`litCoords`).
  - `shadowBridge` at `(x, y, z)` is active when the walking cell directly above it `(x, y + 1, z)` is unlit.
  - `lightLift` at `(x, y, z)` senses light at `(x, y + 1, z)`:
    - Low (`raised = false`): supports `(x, y + 1, z)`.
    - Raised (`raised = true`): solid pillar occupies `(x, y + 1, z)` (blocks entry; lights first to stay self-stable, then blocks same-layer beams behind it) and supports `(x, y + 2, z)`.
    - Vertical carry: rising/lowering carries a player or block between `y + 1` and `y + 2` (rolls back with `COLLISION_OR_OCCUPIED` if target cell is blocked).
    - **Mandatory clearance** (`validateLevel`): `y + 2 < gridSize[1]`, and `(x, y + 1, z)` & `(x, y + 2, z)` must NOT contain static `tiles`, `emitter`, `prism`, `splitter`, `goal`, or `decorations` (initial `playerStart` / `block` allowed at `y + 1`).
  - Entities (player, emitter, prism, splitter, block, goal) sit at `y + 1` above their supporting tile at `y` (`emitter`, `prism`, `splitter`, `verticalPrism(up)`, `goal`, `stair` require permanent `solid` below).
- **4-facing L-prism reflection table** (`src/core/optics.ts`, `inDir -> outDir`, else blocked by backplate):
  - `0` (NE): `S -> E`, `W -> N`
  - `1` (ES): `W -> S`, `N -> E`
  - `2` (SW): `N -> W`, `E -> S`
  - `3` (WN): `E -> N`, `S -> W`
  - Rotating increments `(facing + 1) % 4`.
- **4-facing T-splitter reflection table** (`src/core/optics.ts`, `facing` = main central opening, `inDir -> outDirs[]`):
  - `0` (N): `S -> [E, W]`, `W -> [N]`, `E -> [N]`, `N -> []`
  - `1` (E): `W -> [N, S]`, `N -> [E]`, `S -> [E]`, `E -> []`
  - `2` (S): `N -> [E, W]`, `E -> [S]`, `W -> [S]`, `S -> []`
  - `3` (W): `E -> [N, S]`, `S -> [W]`, `N -> [W]`, `W -> []`
  - Rotating increments `(facing + 1) % 4`.
- **4-facing Vertical Prism reflection table & rules** (`src/core/optics.ts`, `src/core/engine.ts`, `facing` = horizontal open aperture `0:N, 1:E, 2:S, 3:W`, `expectedHorizIn = opposite(facing)`):
  - `tilt: "up"` (仰天镜):
    - Reflection: horizontal `inDir === opposite(facing)` -> `'U'` (`+Y`); vertical `'D'` (`-Y`) -> `facing`; else blocked.
    - Support constraint (`validateLevel`): MUST sit directly above a permanent `solid` tile at `(x, y - 1, z)`.
  - `tilt: "down"` (俯地镜):
    - Reflection: horizontal `inDir === opposite(facing)` -> `'D'` (`-Y`); vertical `'U'` (`+Y`) -> `facing`; else blocked.
    - Support & light-well clearance (`validateLevel`): MUST satisfy `y >= 2`, and `(x, y - 1, z)` MUST NOT contain a `solid` or `stair` tile (may hover above empty air, a bridge, or an `up` vertical prism directly below).
  - **Vertical beam (`'U' | 'D'`) propagation**:
    - Passes through `lightBridge` and `shadowBridge` unconditionally (while still lighting walking cells `(x, y + 1, z)` above bridges).
    - Blocks immediately **without lighting** `solid`, `stair`, or `lightLift` base tiles.
    - Lights first then blocks `block`, `emitter`, horizontal `prism`/`splitter`, and raised `lightLift` pillars.
    - Rotating increments `(facing + 1) % 4` (`action.type === 'rotateVerticalPrism'`).
- **Pushable Block Archetypes (`blocks[].kind`, `src/core/optics.ts`)**:
  - `'inkstone'` (default): absorbs all horizontal & vertical beams (`litCoords` marked first so it sustains a `lightBridge` beneath it while shielding downstream `shadowBridge`s with zero side reflection).
  - `'mirrorSlash'` (`/` SW–NE ridge): double-sided 45° horizontal reflection (`E -> N`, `S -> W`, `W -> S`, `N -> E`); lights first then reflects horizontally; vertical `'U'|'D'` beams light first then block.
  - `'mirrorBackslash'` (`\` NW–SE ridge): double-sided 45° horizontal reflection (`E -> S`, `N -> W`, `W -> N`, `S -> E`); lights first then reflects horizontally; vertical `'U'|'D'` beams light first then block.
  - **Dual-block / heterogeneous BFS guardrail**: When pairing two blocks (e.g. 1 `inkstone` + 1 `mirror*` in L25/L26), isolate each block into a tight 4–6 tile corridor and gate later acts behind bridges so complete 3-state BFS stays strictly `< 200ms`.

## 2. Authoring Steps

1. Inspect `src/core/types.ts` (`LevelDefinition`) and an existing level (e.g., `src/levels/level21.json`, `level25.json`, `level26.json`) if needed.
2. Add or edit `src/levels/levelXX.json` with:
   - Unique `id` (e.g., `"level26"`), `name`, optional `subtitle`, `gridSize`, `expectedMinMoves`, `parMoves`, optional `initialCameraPreset`, optional `isFinale` (grand-finale visual/audio/UI showcase flag; ignored by pure core rules).
   - `tiles`, `emitters`, `prisms`, optional `splitters`, optional `verticalPrisms`, `blocks`, `playerStart`, `goal`, optional `decorations`.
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
