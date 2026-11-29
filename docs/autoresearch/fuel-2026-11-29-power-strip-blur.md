# Overnight fuel pick — 2026-11-29 ~21:00 CET

Digester open empty · design-review due=false (grace) · layout-daily all themes marked today.
OpenClaw host-env parity closed (HOME skipped intentionally). Agent Ops TCC now allows capture.

## Why this tick

Standing next fuel said Agent Ops recapture when TCC allows. Window capture works, but the
metrics surface showed a clearer bug: **Power: None yet** while Freq/Temp were filled.

Root cause: `cpu_window_active_for_metrics()` is focus-gated. Blur entered the “window closed”
path and **cleared the IOReport power subscription**, so the strip never got a second sample
(delta) and stayed on None yet. Discord still showed last-known watts from earlier focus.

## Experiment

- Add `cpu_window_is_visible()` (on-screen, ignore focus).
- Keep temp/freq focus-gated (#14).
- Create/read power while on-screen; do **not** tear power sub on blur.
- Unfocused warm interval 15s; focused 5s.

## Keep if

Power strip shows watts with the window open even when another app is focused.
