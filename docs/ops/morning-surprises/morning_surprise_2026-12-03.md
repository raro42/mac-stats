# Morning surprise — 2026-12-03

Overnight Track B (mac-stats product ratchet, window 2026-12-02 20:00 → 2026-12-03 06:00) closed the pack-redundancy / obsolete-fsck-alias / GPG-pinentry leftover so Discord / Instant stay unwedged after prune/fsck/verify-pack hang-guards.

## Shipped (keep)

- **v0.1.3250** — reject `git prune`, `git fsck`, and `git verify-pack` (loose-object prune walks, full connectivity checks, and thorough pack verification that slipped past already-blocked `gc` / `repack` / `prune-packed` / `index-pack` / `pack-objects`; finite `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3251** — reject `git pack-redundant`, `git fsck-objects`, `git verify-commit`, and `git verify-tag` (pack-redundancy walks, the obsolete `fsck` alias that slipped past already-blocked `fsck`, and GPG signature verification / pinentry Discord cannot drive; finite `git count-objects` / `git status` / `git log` stay allowed).

## Tried / context

- Digester open empty (create-tool/time/prior Slowest filtered as shipped noise).
- Design-review grace (Screen Recording TCC / Display Shield; surfaces ~0.9d).
- Layout-daily due=false (data-poster marked 2026-12-02; Dark / Neon / Futuristic still DUE next calendar days).
- Install/kickstart v0.1.3251; Discord Bot connected after restart.

## Next

- Layout-daily Dark (due; remaps empty — need visible polish or `theme-dark.png` when TCC allows).
- Mac feature-* window-only recapture when TCC allows.
- New forever-git hang class only if clearly distinct (not another pack-redundant / fsck-objects / verify-commit / verify-tag / prune / fsck / verify-pack / gc / repack / prune-packed clone).
