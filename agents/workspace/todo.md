# WIP-31 Kitchen SLAs

## Plan
- [x] Read issue #31 from the public title and the task summary
- [x] Confirm kitchen SLAs / stations are a POS feature (already shipped elsewhere), not mac-stats metrics UI
- [x] Do not add a kitchen SLA board, stations, or prep timers
- [x] Refuse schedules that ask to run kitchen SLA / station board ops
- [x] `cargo check` in `src-tauri/`
- [x] Rename `WIP-31-…` to `UNTESTED-31-…` with tester steps
- [x] Comment on issue #31 via `./scripts/gh-safe.sh` (leave it open)
- [x] Commit and push `origin/main`

## Review
- #31 asks about Kitchen SLAs / stations. That board (placed clock, SLA badge, age colors, urgent toggle, expected prep) is already marked shipped on the other product.
- mac-stats has no kitchen stations or SLA board. No UI was added.
- A matching schedule is refused before Ollama. `cargo test kitchen_sla_ops_is_refused` passed. `cargo check` passed. Issue stays open for 004.
