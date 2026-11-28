# Overnight fuel pick — 2026-11-28 ~22:15 CET

Digester open empty · design-review due=false · layout-daily data-poster marked today · pslog SoftDisabled shipped (v0.1.3162).

## Chosen experiment

**SoftDisabled `/rawlog` → Raw battery snapshot**

## Why

- `pmset -g rawlog` is an ongoing raw-battery stream (same SoftDisabled class as `uuidlog` / `thermlog` / `pslog`).
- Discord cannot hold never-ending streams; Instant should return `/rawbatt` · `/battery-raw` snapshot + Bat tip.
- Not a Quiet-*/Empty-*/uuidlog/thermlog/pslog/instant-day-date/prior-answer clone.
- Next SoftDisabled streams still open later: `assertionslog` · `sysloadlog`.

## Files

- `src-tauri/src/commands/harness_ops/inventory.inc.rs` — matcher + SoftDisabled report
- `src-tauri/src/commands/harness_ops/router.inc.rs` — route before `/rawbatt`
- `src-tauri/src/commands/harness_ops/status_chips.inc.rs` — help lines
- `src-tauri/src/commands/harness_ops/mod.rs` — unit tests

## Fitness

Keep if `/rawlog` · `view rawlog` return SoftDisabled Raw battery snapshot without LLM, bare `rawlog` stays with the agent, and `/rawbatt` · `/battery-raw` stay the plain snapshot.
