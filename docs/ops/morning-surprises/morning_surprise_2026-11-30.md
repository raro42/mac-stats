# Morning surprise — 2026-11-30

## Shipped overnight
- **v0.1.3196** — CPU metrics header empty chip is **None yet · chip** (was Unknown); Details collapsed waiting glance is **None yet · details** (Top Processes parity; design-review `feature-cpu-metrics`; polish-without-capture grace — TCC).
- **v0.1.3195** — Top Processes first paint and collapsed keep-header use warmer empty copy (**Nothing here yet — loads with this window** · **None yet · processes**) — Debug Log / Monitors parity (design-review `feature-processes`; polish-without-capture grace — TCC).
- **v0.1.3194** — RUN_CMD rejects interactive `npm login` / `npm adduser` / `npm init` (without `-y`) so Discord / Instant cannot hang on auth or package prompts. Tip: `npm view <pkg>`, `npm ls`, or `npm init -y`.
- **v0.1.3193** — RUN_CMD rejects `node --inspect-wait` (and `--inspect-wait=…`) so Discord / Instant cannot hang on the debugger-wait flag that slipped past the `--inspect-brk` / `--watch` reject. Tip: `node -e '…'` or `node script.js` without `--inspect-wait`.
- **v0.1.3192** — RUN_CMD rejects `node --inspect-brk` / `--watch` / `--watch-path` so Discord / Instant cannot hang on a debugger wait or forever file watcher. Tip: `node -e '…'` or `node script.js` without those flags.
- **v0.1.3191** — RUN_CMD rejects `dig` without `+time=` / `+timeout=` so Discord / Instant cannot hang on slow DNS retries. Tip: `dig +time=5 example.com`.
- **v0.1.3190** — RUN_CMD rejects `open -W` / `--wait-apps` (and combined `-Wn`) so Discord / Instant cannot hang until the launched app quits. Tip: `open <path>` or `open -a TextEdit` without `-W`.
- Ratchet keep @ d6bb00312 (cpu-metrics copy) / d1785d5c6 (processes) / f95743c02 (interactive-npm) / 0fbadcc26 (inspect-wait) / af88c2244 (node hang) / e04f81a41 (dig) / 826989367 (open -W); install + kickstart.
- Layout daily: Data Poster remaps spot-checked + marked 2026-11-30 (no CSS gap).

## Tried / context
- Digester open: design-review `feature-cpu-metrics.png` (84d stale). Window capture still TCC-blocked (`screencapture -l` could not create image); polish shipped without new PNG; grace marked.
- Hang-guard / SoftDisabled / host-env / processes-empty chain already closed earlier tonight.

## Next
- Mac window-only recapture of `feature-cpu-metrics.png` / `feature-processes.png` / Agent Ops when Screen Recording TCC allows.
- Layout Dark on the next calendar day (one layout experiment/day already used).
- Not another Quiet-*/Empty-*/interactive-npm/processes-empty/chip-unknown clone.
