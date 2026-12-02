# Morning surprise — 2026-12-02

Overnight Track B (mac-stats product ratchet, window 2026-12-01 20:00 → 2026-12-02 06:00) kept shipping forever-git hang guards, closed the deferred layout-daily Data Poster pass, closed the remote-query leftover, closed the Tk GUI / browser-help leftover, closed the ls-files/rev-parse stdin + grep pager-open leftover, closed the modern `config edit` subcommand + `notes merge` leftover, closed the `submodule--helper` leftover, then closed the `merge-index` / `merge-one-file` leftover, then closed the `merge-file` / merge strategy backend leftover, then closed the named `merge-recursive-ours` / `merge-recursive-theirs` leftover, then closed the `worktree` / `replay` leftover, then closed the `gc` / `repack` / `prune-packed` leftover so Discord / Instant stay unwedged and dark-shell AI Chat chrome stays opaque.

## Shipped (keep)

- **v0.1.3249** — reject `git gc`, `git repack`, and `git prune-packed` (long pack/GC maintenance that slipped past already-blocked `maintenance` leftover after worktree/replay; Discord cannot drive multi-minute rewrite / prune; finite `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3248** — reject `git worktree` and `git replay` (linked worktree add/remove/lock waits + experimental history-replay Discord cannot drive; leftover after merge-recursive-ours/theirs; distinct from already-blocked `submodule` / `filter-branch` / merge strategy backends; finite `git status` / `git log` / `git branch -a` stay allowed).
- **v0.1.3247** — reject `git merge-recursive-ours` and `git merge-recursive-theirs` (named recursive-strategy variants that slipped past already-blocked `merge-recursive` / `merge-ours` leftover after merge-file/strategy backends; finite `git merge --no-edit` / `git status` / `git log` stay allowed).
- **v0.1.3246** — reject `git merge-file`, `git merge-recursive`, `git merge-octopus`, `git merge-ours`, `git merge-resolve`, and `git merge-subtree` (3-way file merge + merge strategy backends Discord cannot drive; leftover after merge-index/merge-one-file; distinct from already-blocked `mergetool` / `merge-tree --stdin` / `merge-index` / `merge-one-file`; finite `git merge --no-edit` / `git status` / `git log` stay allowed).
- **v0.1.3245** — reject `git merge-index` and `git merge-one-file` (merge-program plumbing that invokes an external merge driver / per-path merge helper Discord cannot drive; leftover after submodule--helper; distinct from already-blocked `mergetool` / `merge-tree --stdin`; finite `git merge --no-edit` / `git status` / `git log` stay allowed).
- **v0.1.3244** — reject `git submodule--helper` (internal submodule plumbing that slipped past already-blocked `submodule`; same helper-bypass class as `difftool--helper`; leftover after config-edit/notes-merge).
- **v0.1.3243** — reject `git config edit` and `git notes merge` (modern config-editor subcommand that slipped past `--edit`/`-e`, plus notes conflict worktree Discord cannot drive, leftover after ls-files/rev-parse/grep-O; finite `git config --get` / `git config list` / `git notes list` / `git notes add -m` stay allowed).
- **v0.1.3242** — reject `git ls-files --stdin`, `git rev-parse --stdin`, and `git grep -O` / `--open-files-in-pager` (path/rev stdin plumbing + pager-open leftovers that slipped past the other `--stdin` / browser guards after gitk/help-web; finite `git ls-files` / `git rev-parse HEAD` / `git grep <pattern>` stay allowed).
- **v0.1.3241** — reject `git gitk` and `git help --web` / `git help -w` (Tk GUI / browser-help leftovers that slipped past `gui` / `citool` / `web--browse` after remote-show/prune/set-head-auto; finite `git help status` / `git help daemon` stay allowed).
- **v0.1.3240** — reject `git remote show` (without `-n`), `git remote prune`, and `git remote set-head -a|--auto` (remote-query network waits leftover after bugreport/diagnose; finite `git remote -v` / `show -n` / `get-url` stay allowed).
- **v0.1.3239** — Data Poster layout-daily: opaque AI Chat offline connection-indicator hover (was opacity 0.8 glass), icon-line hover type (was bare `#fff`), chat input focus hairline (was bare `#55c7ff`); seeded `docs/screens/theme-data-poster.png`.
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
- Layout-daily due on 2026-12-02 — **kept** Data Poster (remaps empty; screen was missing → seeded from gallery; AI Chat chrome polish). Dark / Neon / Futuristic still due next calendar days.
- ~23:00 Dec 1: overnight_git_flush clean; maybe_run_ci dispatched (≥10 patches); release already cut that calendar day.
- Install/kickstart v0.1.3249; Discord Bot connected after restart.

## Next

- Layout-daily Dark (due; remaps empty — need visible polish or `theme-dark.png` when TCC allows).
- Mac feature-* window-only recapture when TCC allows.
- New forever-git hang class only if clearly distinct (not another gc / repack / prune-packed / worktree / replay / merge-recursive-ours / merge-recursive-theirs / merge-file / merge-recursive / merge-octopus / merge-ours / merge-resolve / merge-subtree / merge-index / merge-one-file / submodule--helper / config-edit / notes-merge / ls-files/rev-parse/grep-O / gitk / help-web / remote-show / prune / set-head-auto / bugreport / diagnose / notes-remove / blame-contents / log-stdin / data-poster-layout clone).
