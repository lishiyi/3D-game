# lishiyi-project-template

GitHub template repository pre-configured for low-token, high-efficiency local and cloud Google Antigravity workflows.

## Included Files
- `AGENTS.md` — Lean (<= 100 lines) token guardrails, architecture map template, test hygiene, and verification ladder.
- `.agents/environment.json` — Cloud Remote Agents auto-setup (detects lockfile for clean install + installs Linux `rtk` non-fatally).
- `.gitignore` — Standard ignores for dependencies, build artifacts, secrets, test reports, and OS files.

## After Creating a Repo from This Template
1. Replace `<project-name>` and `<!-- TODO -->` sections in `AGENTS.md` once your stack and scripts are in place (or run the `init-project-opt` skill).
2. Remove or adjust `.agents/environment.json` if using a non-Node toolchain (e.g. Python/Rust/Go).
