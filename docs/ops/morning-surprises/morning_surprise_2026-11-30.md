# Morning surprise — 2026-11-30

## Shipped overnight
- **v0.1.3190** — RUN_CMD rejects `open -W` / `--wait-apps` (and combined `-Wn`) so Discord / Instant cannot hang until the launched app quits. Tip: `open <path>` or `open -a TextEdit` without `-W`.
- Ratchet keep @ 826989367; install + kickstart.
- Layout daily: Data Poster remaps spot-checked + marked 2026-11-30 (no CSS gap).

## Tried / context
- Digester open empty; design-review grace (Agent Ops TCC flaky); SoftDisabled / host-env / hang-guard chain through host -w already closed.
- Fuel was the leftover allowlisted forever-waiter: `open -W` blocks until the app exits (confirmed hang).

## Next
- Agent Ops window-only recapture when Screen Recording TCC allows.
- Not another Quiet-*/Empty-*/open-wait-apps clone.
