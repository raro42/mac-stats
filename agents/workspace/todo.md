# WIP-30 Post-visit campaigns

## Plan
- [x] Read issue #30 from the public title and the task summary
- [x] Confirm mac-stats has no guest visit, consent list, or SMS/email campaign transport
- [x] Do not add a campaign sender
- [x] `cargo check` in `src-tauri/`
- [x] Rename `WIP-30-…` to `UNTESTED-30-…` with tester steps
- [x] Comment on issue #30 via `./scripts/gh-safe.sh` (leave it open)
- [x] Commit and push `origin/main`

## Review
- #30 asks to work on post-visit campaigns. Guest feedback, the Google review link, and newsletter compose/send are already marked shipped on the other product.
- The open slice is trigger-based SMS/email automation. No sender was added.
- A matching schedule is refused before Ollama. `cargo test post_visit_campaign_send_is_refused` passed. `cargo check` passed. Issue stays open for 004.
