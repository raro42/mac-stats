# Morning surprise — 2026-12-03

Overnight Track B (mac-stats product ratchet, window 2026-12-02 20:00 → 2026-12-03 06:00) closed the notes-prune/shortlog leftover, the `git pull` network carve-out, filter-repo / credential-manager leftovers, and then npm start/run forever-script leftovers so Discord / Instant stay unwedged after clone/fetch/push and create/exec hang-guards.

## Shipped (keep)

- **v0.1.3250** — reject `git prune`, `git fsck`, and `git verify-pack` (loose-object prune walks, full connectivity checks, and thorough pack verification that slipped past already-blocked `gc` / `repack` / `prune-packed` / `index-pack` / `pack-objects`; finite `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3251** — reject `git pack-redundant`, `git fsck-objects`, `git verify-commit`, and `git verify-tag` (pack-redundancy walks, the obsolete `fsck` alias that slipped past already-blocked `fsck`, and GPG signature verification / pinentry Discord cannot drive; finite `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3252** — reject `git pack-refs`, `git update-server-info`, and `git scalar` (refs packing, dumb-HTTP server-info rewrites, and Microsoft large-repo enroll/maintenance that slipped past already-blocked `maintenance` / pack walks; finite `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3253** — reject `git refs`, `git range-diff`, and `git reflog expire` / `git reflog delete` (low-level refs migrate/verify, expensive dual-range history walks, and long reflog rewrites leftover after pack-refs/update-server-info/scalar; finite `git reflog -n 20` / `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3254** — reject `git commit-graph write` and `git multi-pack-index write` / `expire` / `repack` (long commit-graph rewrites and multi-pack-index maintenance that slipped past already-blocked `gc` / `repack` / `pack-refs` and past the narrower `--stdin-commits` / `--stdin-packs` rejects; finite `git commit-graph verify` / `git multi-pack-index verify` / `git status` / `git log` stay allowed).
- **v0.1.3255** — reject `git notes prune` and `git shortlog` without a revision-range (notes unreachable-object walks that slipped past already-blocked `prune` / `notes merge`, and shortlog stdin summary mode that hangs on EOF-less pipes or silently returns empty with null stdin instead of HEAD; finite `git notes list` / `git notes get-ref` / `git shortlog -sn HEAD` stay allowed).
- **v0.1.3256** — reject `git pull` in any form, including `--ff-only` / `--no-edit` (unbounded remote waits leftover after clone/fetch/push — the old editor-only carve-out still hung Discord on the network; finite `git status` / `git log -n 20` / `git remote -v` stay allowed).
- **v0.1.3257** — reject `git filter-repo`, `git credential-manager`, and `git credential-manager-core` (modern history-rewrite and GCM OAuth/GUI auth that slipped past already-blocked `filter-branch` / credential helpers after pull-network; finite `git status` / `git log -n 20` / `git remote -v` stay allowed).
- **v0.1.3258** — reject `npm start`, `npm stop`, `npm restart`, `npm run`, and `npm run-script` (forever package lifecycle / script servers leftover after create/exec/publish/explore; same forever-server hang class as `python -m http.server` / `git daemon`; finite `npm view` / `npm ls` / `npm pack` / `npm test` stay allowed).

## Tried / context

- Digester open empty (create-tool/time/prior Slowest filtered as shipped noise).
- Design-review grace (Screen Recording TCC / Display Shield; surfaces ~1.0d).
- Layout-daily due=false (data-poster marked 2026-12-02; Dark / Neon / Futuristic still DUE next calendar days).
- Install/kickstart v0.1.3258; Discord Bot connected after restart.

## Next

- Layout-daily Dark (due; remaps empty — need visible polish or `theme-dark.png` when TCC allows).
- Mac feature-* window-only recapture when TCC allows.
- Forever-script / forever-git leftovers only if a clear new hang class appears — not Quiet/Empty/notes-prune/pull/filter-repo/npm-start clones.
