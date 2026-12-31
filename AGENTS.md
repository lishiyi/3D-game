# AGENTS.md — Helio-Terrarium (棱镜枯山水)

## 1. Token & Scope Guardrails (Mandatory)
- **Never scan or read**: `node_modules/`, `dist/`, `build/`, `.next/`, `coverage/`, `public/assets/`, `public/icons/`, `public/audio/`, lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`), and binary/media files unless explicitly requested.
- **Large-file rule (> 30 KB — never whole-file read)**:
  - `plan.md` (~35 KB): locate sections via `grep -n '^#' plan.md` and read only targeted line ranges (±60 lines).
  - `src/debug/Debug2DView.tsx` (~17 KB after `DebugWalkLayer.tsx` split); keep all source files `<= 30 KB` (split rather than expanding past 30 KB).
  - Any other source file > 30 KB (e.g., `src/store/useGameStore.ts`): symbol outline/search + targeted line ranges only unless scoped to split it.
- **Surgical edits only**: Touch only files in scope. Do not reformat untouched lines, rename unrelated symbols, or refactor outside scope.
- **Concise output**: Summarize changes in <= 8 bullets. Never paste long raw test or build logs.
- **Media & screenshot hygiene**: Delegate bulk screenshot/QA checks to a read-only subagent returning text-only findings; compact context before switching back to heavy coding.

## 2. Architecture Map
- `plan.md` — Master design & phase roadmap (v1.8: Phase 1–3B, v1.1 quality pack, Art Pass 1–2, v1.2 Ch4 L11–L15, v1.3 Ch5 L16–L20, and v1.4 Ch6 L21–L25 + Finale L26 shipped).
- `src/main.tsx`, `src/App.tsx`, `src/index.css` — React entry (default 3D view + `ZenCover`; `?debug=1` lazy-loads 2D debug/editor), iOS audio unlock listeners, theme-color sync, `vite:preloadError` fallback, iOS safe-area & `touch-action: none` styles.
- `src/core/` — 100% pure TypeScript logic (strictly zero React / Zustand / Three.js / DOM globals; enforced by `.agents/hooks.json`): `types.ts` (incl. `BlockKind` & `isFinale`), `grid.ts`, `optics.ts` (6-way beams, `verticalPrism`, `mirrorSlash`/`mirrorBackslash`, `previewNextRotation`), `pathfinding.ts`, `engine.ts`, `solver.ts`.
- `src/audio/` — `context.ts` (shared singleton `AudioContext` + iOS gesture unlock), `client.ts` (sync BGM/SFX state, 3-state cycle, legacy `helio-terrarium:muted` migration, lazy loaders), `synth.ts` (pure Web Audio pentatonic SFX + L26 bronze bowl finale), `bgm.ts` (3-movement Guqin/Shakuhachi Web Audio BGM via `./audio/*.m4a`, single-slot buffer, `AbortController`, Day/Dusk/Night lowpass, `visibilitychange` suspend; `?testMode=1` strict no-op).
- `src/workers/` — Background BFS solver Web Worker (`solver.worker.ts`) and stale-response-guarded client (`solverClient.ts`).
- `src/levels/` — JSON level definitions (`level01.json`–`level26.json`, 26 levels / 78 stars) and typed registry (`index.ts`).
- `src/store/` — `useGameStore.ts` & `persistence.ts`: pre-pathfinding Undo snapshots, animation queue, action/win/finale/reject SFX hooks, `bgmEnabled`/`sfxEnabled`, `beamPreview`, `theme`, `showCover`, `isIdle`, camera commands, deterministic mode, async/sync dead-end check, disambiguation, star & best-moves persistence.
- `src/scene/` — R3F 3D diorama: `GameCanvas.tsx` (`frameloop="demand"`, interactive-bounds framing, testMode-only `preserveDrawingBuffer`, on-demand `shadowMap`, cover/victory/finale orbit), `WashiSkyBackdrop.tsx` (ukiyo-e sky + L26 eclipse-to-dawn shader), `renderScheduler.ts` (60fps active / 22fps idle throttle + background pause), `themes.ts`, `proceduralMaterials.ts`, `ContactShadow.tsx`, `DioramaBoard.tsx`, `BonsaiGarden.tsx`, `GoalTorii.tsx`, `InteractiveLayer.tsx`, `useLongPressPreview.ts`, `BeamRenderer.tsx`, `PlayerAvatar.tsx`, `sceneUtils.ts`, `three-slim.ts`, `debugBridge.ts`; lazy chunks: `BonsaiDecorations.tsx`, `InkstoneBlock.tsx` (inkstone + jade mirror blocks), `Phase2Mechanisms.tsx`, `VerticalPrismMesh.tsx`, `AtmosphereParticles.tsx` (incl. L26 celebration gold dust).
- `src/debug/` — Lazy-loaded (`?debug=1`) 2D layered playtest (`Debug2DView.tsx`, `DebugWalkLayer.tsx`, `DebugGlyphs.tsx`) & level editor (`LevelEditorPanel.tsx`).
- `src/ui/` — Directly-bundled iOS thumb HUD (`HUD.tsx`, theme & 3-state audio toggles, `AudioIcon.tsx`, preview capsule; lazy `LevelDrawerModal.tsx` 7-chapter 26-level drawer w/ 78 stars, gilded Finale chapter & independent BGM/SFX switches), `ZenCover.tsx`, `ThemeIcon.tsx`, `useAppUpdate.ts`, and `WinModal.tsx` (incl. L25 finale CTA & 1.8s L26 closing epilogue).
- `public/` — Static iOS Standalone PWA manifest (`manifest.webmanifest`), icons (`icon.svg`, `apple-touch-icon.png`), and on-demand AAC-LC BGM tracks (`public/audio/bgm-{guqin,shakuhachi,finale}.m4a`; never ES-imported or precached).
- `tests/` — Vitest unit & solver gate suites: `tests/core/` (all 26 levels `< 200ms` BFS), `tests/audio/` (`synth.test.ts`, `bgm.test.ts`), `tests/scene/` (`proceduralMaterials.test.ts`, `framingAndPower.test.ts`), `tests/store/`, and `tests/ui/useAppUpdate.test.ts`.
- `e2e/` (`visual-and-input.spec.ts`, `framing-and-power.spec.ts`) & `playwright.config.ts` — SwiftShader WebGL E2E (`?testMode=1` L01–L26 screenshots w/ zero `/audio/` requests, 390×844 cold-start `ZenCover` + L01 win, L15/L20/L21–L26 anti-clipping bounds, power-saving diagnostics, 26-level 7-chapter drawer, 3-state audio & theme persistence).
- `.github/workflows/deploy.yml` — CI (`typecheck`, `lint`, `test`, `build`, `check:bundle`, `test:e2e`) and GitHub Pages deploy on `main`.
- `.agents/` — Cloud VM bootstrap (`environment.json`), `src/core/` purity hook (`hooks.json`), and project skills (`level-authoring`, `verify-and-ship`).

## 3. Test, Bundle & Architecture Hygiene
- **No hardcoded tunable numbers in tests**: Import `MAX_FIXED_POINT_ROUNDS`, `TWO_STAR_MARGIN`, and `DEFAULT_MAX_VISITED_STATES` from `src/core/types.ts`.
- **Pure core boundary**: Never import React, Zustand, Three.js, or access DOM globals (`window`, `document`, `localStorage`) inside `src/core/`.
- **Deterministic tests**: Seed/mock RNG and clocks; E2E uses `?testMode=1` (frozen ambient clock `t=0`, `dpr=1`, zero BGM network/AudioContext activity) and `window.__GAME_DEBUG__.waitForIdle()`.
- **Bundle & offline PWA budget**: Keep true first-load JS gzip `<= 300 KB` (`npm run check:bundle`, excluding lazy chunks) and never lazy-load `WinModal` or `ZenCover`. `vite-plugin-pwa` uses `registerType: 'prompt'`, `injectRegister: null` (registered manually only outside DEV/`?testMode=1`), `manifest: false`, Workbox `cacheId: 'helio-terrarium'`, `version.json` excluded from precache & routed `NetworkOnly`, `.m4a` excluded from precache & routed `CacheFirst` (`helio-terrarium-audio`), and `scripts/check-bundle-size.mjs` audits bundle size, BGM files, and `dist/sw.js` invariants.

## 4. Verification Ladder (Auto-Push & Deploy)
1. **Sync before edits & push**: Run `git pull --rebase` before starting edits and again before pushing.
2. **Batch fast local checks**: Run in one shell call before committing:
   `npm run typecheck && npm run lint && npm run test -- --reporter=dot && npm run build && npm run check:bundle`
   Then run `npm run test:e2e`.
3. **Auto-commit, push & verify Pages (Mandatory)**: After local checks pass, automatically commit and push all completed changes to `main` without asking. For changes affecting code, assets, build, or workflows, run `gh run watch --exit-status` and confirm `.github/workflows/deploy.yml` and the GitHub Pages deployment succeed; for non-code/docs-only changes (e.g., plain-text edits to `plan.md`, `AGENTS.md`, or `.agents/`), skip monitoring deployment.

## 5. Self-Maintenance
- Keep `AGENTS.md <= 100` lines; update only when files cross 30 KB, major modules/phases land, or verification commands change.
