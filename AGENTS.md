# AGENTS.md — <project-name>

## 1. Token & Scope Guardrails (Mandatory)
- **Never scan or read**: `node_modules/`, `dist/`, `build/`, `.next/`, `coverage/`, `public/assets/`, `public/icons/`, lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`), and binary/media files unless explicitly requested.
- **Large-file rule**: Never whole-file read any source file > 30 KB unless explicitly scoped to split it. Use symbol outline/targeted search + line ranges (±60 lines).
  <!-- TODO: list project files > 30 KB here as the codebase grows -->
- **Surgical edits only**: Touch only files in the task's scope. Do not reformat untouched lines, rename unrelated symbols, or refactor outside scope.
- **Concise output**: Summarize changes in <= 8 bullets. Never paste long raw test or build logs.
- **Media & screenshot hygiene**: Delegate bulk screenshot/QA checks to a read-only subagent returning text-only findings; compact context before switching from visual review back to heavy coding.

## 2. Architecture Map
<!-- TODO: replace with 5–10 terse bullets once directories exist -->
- `src/` — Application source code.
- `public/` — Static assets (excluded from scans).
- `e2e/` — End-to-end tests (if applicable).

## 3. Test & Code Hygiene
- **No hardcoded tunable numbers in tests**: Import shared balance/config constants from source modules instead of duplicating magic values.
- **Deterministic tests**: Seed or mock RNG (`Math.random`) and clocks/timers when asserting probabilistic or time-sensitive behavior.
- **UI & E2E sync**: When changing UI flows, modals, or `data-testid` / text selectors, inspect and update matching E2E assertions in the same change.

## 4. Verification Ladder
1. **Sync before edits & push**: Run `git pull --rebase` before starting edits and again before pushing.
2. **Batch fast local checks**: Run typecheck, lint on changed files, and the full unit test suite with a concise reporter before committing (run independent checks concurrently when supported):
   <!-- TODO: update commands to match package.json / toolchain -->
   - Typecheck: `npm run typecheck` (or `npx tsc --noEmit`)
   - Lint: `npm run lint`
   - Unit tests: `npm run test -- --reporter=dot`
3. **UI / E2E checks**: When modifying UI or E2E files, run the matching E2E spec(s).
4. **CI confirmation**: If `.github/workflows/` exists, check the triggered workflow after pushing (`gh run watch --exit-status`) and inspect `--log-failed` on failure.

## 5. Self-Maintenance
- Update `AGENTS.md` only when adding/splitting large files (> 30 KB) or changing verification commands; keep this file <= 100 lines.
