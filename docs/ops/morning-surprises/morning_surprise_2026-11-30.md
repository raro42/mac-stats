# Morning surprise — 2026-11-30

## Shipped overnight
- **v0.1.3191** — RUN_CMD rejects `dig` without `+time=` / `+timeout=` so Discord / Instant cannot hang on slow DNS retries. Tip: `dig +time=5 example.com`.
- **v0.1.3190** — RUN_CMD rejects `open -W` / `--wait-apps` (and combined `-Wn`) so Discord / Instant cannot hang until the launched app quits. Tip: `open <path>` or `open -a TextEdit` without `-W`.
- Ratchet keep @ e04f81a41 (dig) / 826989367 (open -W); install + kickstart.
- Layout daily: Data Poster remaps spot-checked + marked 2026-11-30 (no CSS gap).

## Tried / context
- Digester open empty; design-review grace (Agent Ops TCC flaky); SoftDisabled / host-env / hang-guard chain through open -W already closed.
- Fuel was the leftover named in the RUN_CMD wall-timeout comment: unbounded `dig` (slow DNS retries before the 90s backstop).

## Next
- Agent Ops window-only recapture when Screen Recording TCC allows.
- Layout Dark on the next calendar day (one layout experiment/day already used).
- Not another Quiet-*/Empty-*/open-wait-apps/dig-max-time clone.
