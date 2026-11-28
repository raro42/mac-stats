# Overnight fuel pick — 2026-11-28 ~20:05 CET

Digester open: Promote to INSTANT time/date lane · design-review due=false · layout-daily data-poster marked today · Discord runs Empty ledger closed (v0.1.3157).

## Chosen experiment

**Instant time/date lane — What day is today?**

## Why

- Slowest leftovers: `What day is today?` (lite + direct, 10–12s) and long “we are in 2026” follow-on; digester hinted INSTANT time/date.
- Matcher already covered `what date is it` / `current date` but missed **day** phrasing.
- Create-tool date asks (`Can you create a tool that can extract today date?`) stay on direct — not clock fuel.
- uuidlog / SoftDisabled pmset streams remain block.

## Files

- `src-tauri/src/commands/fast_lane.rs` — `is_time_question` day/date starts + create-tool exclusion + unit test
- `src-tauri/src/commands/harness_ops/agent_ops.inc.rs` — digester time/date cutoff + toolish hint skip

## Fitness

Keep if “What day is today?” answers from the clock on Instant and create-tool date asks stay off Instant.
