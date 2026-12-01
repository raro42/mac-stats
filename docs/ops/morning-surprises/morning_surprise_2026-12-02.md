# Morning surprise — 2026-12-02

Overnight Track B (mac-stats product ratchet, window 2026-12-01 20:00 → 2026-12-02 06:00) kept shipping forever-git hang guards so Discord / Instant RUN_CMD cannot wedge on EOF-less stdin / editor leftovers.

## Shipped (keep)

- **v0.1.3236** — reject `git log --stdin` / `whatchanged --stdin` / `show --stdin` / `format-patch --stdin` / `diff --stdin` / `name-rev --annotate-stdin` / `notes copy --stdin` (rev-list-family / annotate-stdin / notes-copy stdin).
- **v0.1.3235** — reject `git merge-tree --stdin` / `show-ref --exclude-existing` / `diff-pairs` / `sh-i18n--envsubst`.
- **v0.1.3234** — reject `git sparse-checkout set|add --stdin` / `check-ref-format --stdin` / `replace --edit` / `notes add|append -e`.
- **v0.1.3233** — reject `checkout-index` / `diff-tree` / `for-each-ref --stdin` / `update-index --index-info` / `commit-graph`/`midx` stdin-write.
- Earlier same night: mktag/tar/patch/mail → lfs/subtree/stage → add-edit → archive-remote/backfill → clone/fetch/push/ls-remote/remote-update → stdin plumbers chain (see CHANGELOG 0.1.3227–3232).

## Tried / context

- Digester open stayed empty (create-tool/time/prior Slowest filtered as shipped noise).
- Design-review grace (Screen Recording TCC / Display Shield); layout-daily data-poster already marked for 2026-12-01 (Dark still due next calendar day).
- ~23:00 Dec 1: overnight_git_flush clean; maybe_run_ci dispatched (≥10 patches); release already cut that calendar day.
- Install/kickstart v0.1.3236; Discord Bot connected after restart.

## Next

- Mac feature-* window-only recapture when TCC allows.
- Layout Dark on the next calendar day.
- New forever-git hang class only if clearly distinct (e.g. `remote prune` / `remote set-head --auto` network leftovers).
