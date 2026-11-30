# Overnight fuel pick — 2026-11-30 ~21:20 CET

Digester open empty · design-review due=false (grace; Agent Ops TCC) · layout-daily data-poster marked 2026-11-30 · hang-guards through interactive-npm / git editors closed.

## Chosen experiment

**RUN_CMD reject interactive `npm create` / bare `npm exec`**

## Why

- `npm login` / `adduser` / `init` (no `-y`) already SoftDisabled for Discord hangs (v0.1.3194).
- Allowlisted `npm create …` still opens create-package prompts (and bare `npm exec` opens the npm script shell like bare `npx`).
- Distinct leftover — not another Quiet/Empty/ops-run-meta / git-editor clone.

## Fitness

Keep if `npm create` without `-y`/`--yes` and bare/flag-only `npm exec` reject with tip; `npm create -y` / `npm exec -- <cmd>` / `npm view` stay allowed.
