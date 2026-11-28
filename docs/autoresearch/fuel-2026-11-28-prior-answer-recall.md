# Overnight fuel pick — 2026-11-28 ~20:30 CET

Digester open: create-tool date mis-hint + Slowest `Do you remember what you answered before?` · design-review due=false · layout-daily data-poster marked today · Instant day/date shipped v0.1.3158.

## Chosen experiment

**Instant prior-answer recall**

## Why

- Slowest leftover: `Do you remember what you answered before?` (direct, ~12.7s, zero tools).
- Create-tool date asks stay on **direct** (v0.1.3158 fitness) — digester Python was still labeling them Instant time/date; skip toolish + bump time cutoff.
- Not Quiet-*/Empty-*/instant-day-date clone.

## Files

- `src-tauri/src/commands/fast_lane.rs` — `is_prior_answer_recall` + Instant reply + unit test
- `scripts/digest_agent_runs.py` — toolish skip, `SHIPPED_INSTANT_TIME` / prior-recall cutoffs

## Fitness

Keep if “Do you remember what you answered before?” is Instant and create-tool date asks stay off Instant clock.
