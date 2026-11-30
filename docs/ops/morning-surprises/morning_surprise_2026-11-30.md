# Morning surprise — 2026-11-30

## Shipped overnight
- **v0.1.3193** — RUN_CMD rejects `node --inspect-wait` (and `--inspect-wait=…`) so Discord / Instant cannot hang on the debugger-wait flag that slipped past the `--inspect-brk` / `--watch` reject. Tip: `node -e '…'` or `node script.js` without `--inspect-wait`.
- **v0.1.3192** — RUN_CMD rejects `node --inspect-brk` / `--watch` / `--watch-path` so Discord / Instant cannot hang on a debugger wait or forever file watcher. Tip: `node -e '…'` or `node script.js` without those flags.
- **v0.1.3191** — RUN_CMD rejects `dig` without `+time=` / `+timeout=` so Discord / Instant cannot hang on slow DNS retries. Tip: `dig +time=5 example.com`.
- **v0.1.3190** — RUN_CMD rejects `open -W` / `--wait-apps` (and combined `-Wn`) so Discord / Instant cannot hang until the launched app quits. Tip: `open <path>` or `open -a TextEdit` without `-W`.
- Ratchet keep @ 0fbadcc26 (inspect-wait) / af88c2244 (node hang) / e04f81a41 (dig) / 826989367 (open -W); install + kickstart.
- Layout daily: Data Poster remaps spot-checked + marked 2026-11-30 (no CSS gap).

## Tried / context
- Digester open empty; design-review grace (Agent Ops TCC flaky); SoftDisabled / host-env / hang-guard chain through hanging-node already closed.
- Fuel was `node --inspect-wait` — pauses until a debugger attaches (same hang class as `--inspect-brk`, missed by the earlier reject).

## Next
- Agent Ops window-only recapture when Screen Recording TCC allows.
- Layout Dark on the next calendar day (one layout experiment/day already used).
- Not another Quiet-*/Empty-*/dig-max-time/hanging-node/inspect-wait clone.
