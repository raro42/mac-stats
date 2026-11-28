# Overnight fuel pick — 2026-11-28 ~22:40 CET

Digester open empty · design-review due=false · layout-daily data-poster marked today · rawlog SoftDisabled shipped (v0.1.3163).

## Chosen experiment

**SoftDisabled `/assertionslog` → Sleep assertions snapshot**

## Why

- `pmset -g assertionslog` is an ongoing assertion create/release stream (same SoftDisabled class as `uuidlog` / `thermlog` / `pslog` / `rawlog`).
- Discord cannot hold never-ending streams; Instant should return `/assertions` · `/sleep-preventers` snapshot + System Sleep tip.
- Not a Quiet-*/Empty-*/uuidlog/thermlog/pslog/rawlog/instant-day-date/prior-answer clone.
- Next SoftDisabled stream still open later: `sysloadlog`.

## Files

- `src-tauri/src/commands/harness_ops/inventory.inc.rs` — matcher + SoftDisabled report
- `src-tauri/src/commands/harness_ops/router.inc.rs` — route before `/assertions`
- `src-tauri/src/commands/harness_ops/status_chips.inc.rs` — help lines
- `src-tauri/src/commands/harness_ops/mod.rs` — unit tests

## Fitness

Keep if `/assertionslog` · `view assertionslog` return SoftDisabled Sleep assertions snapshot without LLM, bare `assertionslog` stays with the agent, and `/assertions` · `/sleep-preventers` stay the plain snapshot.
