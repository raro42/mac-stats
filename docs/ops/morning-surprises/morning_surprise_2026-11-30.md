# Morning surprise — 2026-11-30

## Shipped overnight
- **v0.1.3194** — RUN_CMD rejects interactive `npm login` / `npm adduser` / `npm init` (without `-y`) so Discord / Instant cannot hang on auth or package prompts. Tip: `npm view <pkg>`, `npm ls`, or `npm init -y`.
- **v0.1.3193** — RUN_CMD rejects `node --inspect-wait` (and `--inspect-wait=…`) so Discord / Instant cannot hang on the debugger-wait flag that slipped past the `--inspect-brk` / `--watch` reject. Tip: `node -e '…'` or `node script.js` without `--inspect-wait`.
- **v0.1.3192** — RUN_CMD rejects `node --inspect-brk` / `--watch` / `--watch-path` so Discord / Instant cannot hang on a debugger wait or forever file watcher. Tip: `node -e '…'` or `node script.js` without those flags.
- **v0.1.3191** — RUN_CMD rejects `dig` without `+time=` / `+timeout=` so Discord / Instant cannot hang on slow DNS retries. Tip: `dig +time=5 example.com`.
- **v0.1.3190** — RUN_CMD rejects `open -W` / `--wait-apps` (and combined `-Wn`) so Discord / Instant cannot hang until the launched app quits. Tip: `open <path>` or `open -a TextEdit` without `-W`.
- Ratchet keep @ f95743c02 (interactive-npm) / 0fbadcc26 (inspect-wait) / af88c2244 (node hang) / e04f81a41 (dig) / 826989367 (open -W); install + kickstart.
- Layout daily: Data Poster remaps spot-checked + marked 2026-11-30 (no CSS gap).

## Tried / context
- Digester open empty; design-review grace (Agent Ops TCC flaky); SoftDisabled / host-env / hang-guard chain through inspect-wait already closed.
- Fuel was allowlisted `npm login` / `npm init` — waits for browser auth or package-field prompts (distinct from closed interactive `npx`).

## Next
- Agent Ops window-only recapture when Screen Recording TCC allows.
- Layout Dark on the next calendar day (one layout experiment/day already used).
- Not another Quiet-*/Empty-*/inspect-wait/interactive-npm clone.
