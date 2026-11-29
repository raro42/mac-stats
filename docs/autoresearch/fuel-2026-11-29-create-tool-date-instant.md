# Overnight fuel pick — 2026-11-29 ~02:05 CET

Digester open empty (create-tool marked stale as time/date promo) · design-review due=false · layout-daily dark-ink marked 2026-11-29 · SoftDisabled *log + idle remaps closed.

## Chosen experiment

**Instant create-tool date tip** (digester Slowest #1 — ~15s direct)

## Why

- `Can you create a tool that can extract today date?` still burned a full direct turn (~15s).
- Instant clock and tool-nudge correctly exclude create-tool; users still need a fast tip.
- Standing backlog said not another idle-icon clone after Futuristic v0.1.3171.

## Files

- `src-tauri/src/commands/fast_lane.rs` — `is_create_tool_date_ask` + Instant tip; `/date` · `/time` · `/clock` · `/today` · `/day` on Instant clock
- `CHANGELOG.md` + `Cargo.toml` patch bump

## Fitness

Keep if create-tool date asks return Instant tip (no UTC clock reply; no tool-nudge “Fair —”), and real date asks still Instant clock.
