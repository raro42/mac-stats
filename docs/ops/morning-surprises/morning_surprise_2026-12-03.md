# Morning surprise — 2026-12-03

Overnight Track B (mac-stats product ratchet, window 2026-12-02 20:00 → 2026-12-03 06:00) closed the notes prune / shortlog-no-rev leftover so Discord / Instant stay unwedged after commit-graph/multi-pack-index hang-guards.

## Shipped (keep)

- **v0.1.3250** — reject `git prune`, `git fsck`, and `git verify-pack` (loose-object prune walks, full connectivity checks, and thorough pack verification that slipped past already-blocked `gc` / `repack` / `prune-packed` / `index-pack` / `pack-objects`; finite `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3251** — reject `git pack-redundant`, `git fsck-objects`, `git verify-commit`, and `git verify-tag` (pack-redundancy walks, the obsolete `fsck` alias that slipped past already-blocked `fsck`, and GPG signature verification / pinentry Discord cannot drive; finite `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3252** — reject `git pack-refs`, `git update-server-info`, and `git scalar` (refs packing, dumb-HTTP server-info rewrites, and Microsoft large-repo enroll/maintenance that slipped past already-blocked `maintenance` / pack walks; finite `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3253** — reject `git refs`, `git range-diff`, and `git reflog expire` / `git reflog delete` (low-level refs migrate/verify, expensive dual-range history walks, and long reflog rewrites leftover after pack-refs/update-server-info/scalar; finite `git reflog -n 20` / `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3254** — reject `git commit-graph write` and `git multi-pack-index write` / `expire` / `repack` (long commit-graph rewrites and multi-pack-index maintenance that slipped past already-blocked `gc` / `repack` / `pack-refs` and past the narrower `--stdin-commits` / `--stdin-packs` rejects; finite `git commit-graph verify` / `git multi-pack-index verify` / `git status` / `git log` stay allowed).
- **v0.1.3255** — reject `git notes prune` and `git shortlog` without a revision-range (notes unreachable-object walks that slipped past already-blocked `prune` / `notes merge`, and shortlog stdin summary mode that hangs on EOF-less pipes or silently returns empty with null stdin instead of HEAD; finite `git notes list` / `git notes get-ref` / `git shortlog -sn HEAD` stay allowed).

## Tried / context

- Digester open empty (create-tool/time/prior Slowest filtered as shipped noise).
- Design-review grace (Screen Recording TCC / Display Shield; surfaces ~0.98d).
- Layout-daily due=false (data-poster marked 2026-12-02; Dark / Neon / Futuristic still DUE next calendar days).
- Install/kickstart v0.1.3255; Discord Bot connected after restart.

## Next

- Layout-daily Dark (due; remaps empty — need visible polish or `theme-dark.png` when TCC allows).
- Mac feature-* window-only recapture when TCC allows.
- Forever-git leftovers only if a clear new hang class appears — not Quiet/Empty/commit-graph/notes-prune clones.
