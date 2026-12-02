# Morning surprise — 2026-12-02

Overnight Track B (mac-stats product ratchet, window 2026-12-01 20:00 → 2026-12-02 06:00) kept shipping forever-git hang guards so Discord / Instant RUN_CMD cannot wedge on EOF-less stdin / editor leftovers.

## Shipped (keep)

- **v0.1.3238** — reject `git bugreport` and `git diagnose` (bugreport `$EDITOR` template / heavy diagnostics archive).
- **v0.1.3237** — reject `git notes remove --stdin` and `git blame|annotate --contents -` / `--contents=-` (notes-remove stdin / blame contents-from-stdin).
- **v0.1.3236** — reject `git log --stdin` / `whatchanged --stdin` / `show --stdin` / `format-patch --stdin` / `diff --stdin` / `name-rev --annotate-stdin` / `notes copy --stdin` (rev-list-family / annotate-stdin / notes-copy stdin).
- **v0.1.3235** — reject `git merge-tree --stdin` / `show-ref --exclude-existing` / `diff-pairs` / `sh-i18n--envsubst`.
- **v0.1.3234** — reject `git sparse-checkout set|add --stdin` / `check-ref-format --stdin` / `replace --edit` / `notes add|append -e`.
- **v0.1.3233** — reject `checkout-index` / `diff-tree` / `for-each-ref --stdin` / `update-index --index-info` / `commit-graph`/`midx` stdin-write.
- Earlier same night: mktag/tar/patch/mail → lfs/subtree/stage → add-edit → archive-remote/backfill → clone/fetch/push/ls-remote/remote-update → stdin plumbers chain (see CHANGELOG 0.1.3227–3232).

## Tried / context

- Digester open stayed empty (create-tool/time/prior Slowest filtered as shipped noise).
- Design-review grace (Screen Recording TCC / Display Shield).
- Layout-daily due on 2026-12-02 (data-poster recommended; tracked remaps empty / theme screens missing) — deferred again this tick for the clear forever-git hang class (`bugreport`/`diagnose`); still open for Werner ~10:30 / a later layout tick.
- ~23:00 Dec 1: overnight_git_flush clean; maybe_run_ci dispatched (≥10 patches); release already cut that calendar day.
- Install/kickstart v0.1.3238; Discord Bot connected after restart.

## Next

- Layout-daily data-poster or Dark (due; remaps empty — need visible polish or window-only theme screen when TCC allows).
- Mac feature-* window-only recapture when TCC allows.
- New forever-git hang class only if clearly distinct (not another bugreport / diagnose / notes-remove / blame-contents / log-stdin clone).
