# AGENTS.md — Helio-Terrarium (棱镜枯山水)

## 1. Token & Scope Guardrails (Mandatory)
- **Never scan or read**: `node_modules/`, `dist/`, `build/`, `.next/`, `coverage/`, `public/assets/`, `public/icons/`, lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`), and binary/media files unless explicitly requested.
- **Large-file rule**: Never whole-file read any source file > 30 KB unless explicitly scoped to split it. Use symbol outline/targeted search + line ranges (±60 lines).
- **Surgical edits only**: Touch only files in the task's scope. Do not reformat untouched lines, rename unrelated symbols, or refactor outside scope.
- **Concise output**: Summarize changes in <= 8 bullets. Never paste long raw test or build logs.
- **Media & screenshot hygiene**: Delegate bulk screenshot/QA checks to a read-only subagent returning text-only findings; compact context before switching from visual review back to heavy coding.

## 2. Architecture Map
- `src/core/` — 100% pure TypeScript game logic (strictly zero React / Three.js / DOM dependencies): `types.ts`, `grid.ts`, `optics.ts`, `pathfinding.ts`, `engine.ts`, `solver.ts`.
- `src/levels/` — JSON level definitions (`level01.json`–`level03.json`) and typed registry (`index.ts`).
- `src/store/useGameStore.ts` — Zustand state: pre-pathfinding Undo snapshots, synchronous three-state dead-end check, cut-bridge/multi-push disambiguation, star persistence.
- `src/debug/` — 2D layered playtest (`Debug2DView.tsx`) & live-validated level editor (`LevelEditorPanel.tsx`).
- `src/ui/` — Directly-bundled UI components (`WinModal.tsx`).
- `public/` — Static iOS Standalone PWA manifest (`manifest.webmanifest`) and icons (`icon.svg`, `apple-touch-icon.png`).
- `tests/core/` — Vitest unit & solver gate suites (`optics.test.ts`, `engine.test.ts`, `levels.solver.test.ts`).
- `.github/workflows/deploy.yml` — CI (`typecheck`, `lint`, `test`, `build`) and GitHub Pages deploy on `main`.

## 3. Test & Code Hygiene
- **No hardcoded tunable numbers in tests**: Import shared constants (`MAX_FIXED_POINT_ROUNDS`, `TWO_STAR_MARGIN`, `DEFAULT_MAX_VISITED_STATES`) from `src/core/types.ts`.
- **Pure core boundary**: Never import React, Zustand, Three.js, or DOM globals inside `src/core/`.
- **Deterministic tests**: Seed or mock RNG/timers when asserting probabilistic or time-sensitive behavior.
- **Bundle budget**: Keep first-load JS gzip `< 100 KB` in Phase 1A (`< 280 KB` in Phase 1B). Never lazy-load `WinModal`.

## 4. Verification Ladder
1. **Sync before edits & push**: Run `git pull --rebase` before starting edits and again before pushing.
2. **Batch fast local checks**: Run concurrently/sequentially before committing:
   - Typecheck: `npm run typecheck`
   - Lint: `npm run lint`
   - Unit & solver tests: `npm run test -- --reporter=dot`
   - Production build: `npm run build`
3. **CI confirmation**: After pushing to `main`, verify `.github/workflows/deploy.yml` (`gh run watch --exit-status`).

## 5. Self-Maintenance
- Update `AGENTS.md` only when adding/splitting large files (> 30 KB), adding major modules, or changing verification commands; keep this file <= 100 lines.
