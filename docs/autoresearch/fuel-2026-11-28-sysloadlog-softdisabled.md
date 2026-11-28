# Overnight fuel pick — 2026-11-28 ~23:10 CET

Digester open empty · design-review due=false · layout-daily data-poster marked today · assertionslog SoftDisabled shipped (v0.1.3164).

## Chosen experiment

**SoftDisabled `/sysloadlog` → System load snapshot**

## Why

- `pmset -g sysloadlog` is an ongoing system-load stream (same SoftDisabled class as `uuidlog` / `thermlog` / `pslog` / `rawlog` / `assertionslog`).
- Discord cannot hold never-ending streams; Instant should return `/sysload` · `/load-level` snapshot + Details/Heat tip.
- Not a Quiet-*/Empty-*/uuidlog/thermlog/pslog/rawlog/assertionslog/instant-day-date/prior-answer clone.
- Closes the SoftDisabled sysloadlog stream block.

## Files

- `src-tauri/src/commands/harness_ops/inventory.inc.rs` — matcher + SoftDisabled report
- `src-tauri/src/commands/harness_ops/router.inc.rs` — route before `/sysload`
- `src-tauri/src/commands/harness_ops/status_chips.inc.rs` — help lines
- `src-tauri/src/commands/harness_ops/mod.rs` — unit tests

## Fitness

Keep if `/sysloadlog` · `view sysloadlog` return SoftDisabled System load snapshot without LLM, bare `sysloadlog` stays with the agent, and `/sysload` · `/load-level` stay the plain snapshot.
