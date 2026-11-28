# Overnight fuel pick — 2026-11-28 ~21:21 CET

Digester open empty · design-review due=false · layout-daily data-poster marked today · uuidlog SoftDisabled shipped (v0.1.3160).

## Chosen experiment

**SoftDisabled `/thermlog` → Therm snapshot**

## Why

- `pmset -g thermlog` is an ongoing thermal-notifications stream (same SoftDisabled class as `uuidlog`).
- Discord cannot hold never-ending streams; Instant should return `/therm` snapshot + Heat tip.
- Not a Quiet-*/Empty-*/uuidlog/instant-day-date/prior-answer clone.
- Next SoftDisabled streams still open later: `pslog` · `rawlog` · `assertionslog` · `sysloadlog`.

## Files

- `src-tauri/src/commands/harness_ops/inventory.inc.rs` — matcher + SoftDisabled report
- `src-tauri/src/commands/harness_ops/router.inc.rs` — route before `/therm`
- `src-tauri/src/commands/harness_ops/status_chips.inc.rs` — help lines
- `src-tauri/src/commands/harness_ops/mod.rs` — unit tests

## Fitness

Keep if `/thermlog` · `view thermlog` return SoftDisabled Therm snapshot without LLM, bare `thermlog` stays with the agent, and `/therm` stays the plain snapshot.
