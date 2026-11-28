# Overnight fuel pick — 2026-11-28 ~21:50 CET

Digester open empty · design-review due=false · layout-daily data-poster marked today · thermlog SoftDisabled shipped (v0.1.3161).

## Chosen experiment

**SoftDisabled `/pslog` → Power source snapshot**

## Why

- `pmset -g pslog` is an ongoing power-source stream (same SoftDisabled class as `uuidlog` / `thermlog`).
- Discord cannot hold never-ending streams; Instant should return `/pmps` · `/ps` snapshot + Bat tip.
- Not a Quiet-*/Empty-*/uuidlog/thermlog/instant-day-date/prior-answer clone.
- Next SoftDisabled streams still open later: `rawlog` · `assertionslog` · `sysloadlog`.

## Files

- `src-tauri/src/commands/harness_ops/inventory.inc.rs` — matcher + SoftDisabled report
- `src-tauri/src/commands/harness_ops/router.inc.rs` — route before `/pmps`
- `src-tauri/src/commands/harness_ops/status_chips.inc.rs` — help lines
- `src-tauri/src/commands/harness_ops/mod.rs` — unit tests

## Fitness

Keep if `/pslog` · `view pslog` return SoftDisabled Power source snapshot without LLM, bare `pslog` stays with the agent, and `/pmps` · `/ps` stay the plain snapshot.
