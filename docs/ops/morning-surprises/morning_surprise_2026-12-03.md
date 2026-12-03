# Morning surprise — 2026-12-03

Overnight Track B (mac-stats product ratchet, window 2026-12-02 20:00 → 2026-12-03 06:00) closed the notes-prune/shortlog leftover, the `git pull` network carve-out, filter-repo / credential-manager leftovers, npm start/run forever-script leftovers, Dark layout-daily opaque AI Chat chrome, then the `npx`/`npm exec` `-c`/`--call` forever-script leftover, the `npm x` / `rum` / `urn` alias leftovers, the `npm config edit` / `npm c edit` / `npm conf edit` `$EDITOR` npmrc leftover, the `python -m` ASGI/WSGI forever-server leftovers (`uvicorn` / `gunicorn` / `waitress` / `daphne` / `hypercorn` / `granian` / `flask` / `django`), and finally the classic / async Python web forever-server leftovers (`aiohttp` / `tornado` / `bottle` / `cherrypy` / `cheroot` / `sanic` / `quart` / `werkzeug` / `starlette` / `fastapi` / `twisted` / `falcon` / `litestar` / `blacksheep`) so Discord / Instant stay unwedged and the Matrix theme matches Data Poster contrast.

## Shipped (keep)

- **v0.1.3264** — reject `python -m aiohttp` / `tornado` / `bottle` / `cherrypy` / `cheroot` / `sanic` / `quart` / `werkzeug` / `starlette` / `fastapi` / `twisted` / `falcon` / `litestar` / `blacksheep` (classic / async Python web forever servers that slipped past already-blocked ASGI/WSGI binaries; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3263** — reject `python -m uvicorn` / `gunicorn` / `waitress` / `daphne` / `hypercorn` / `granian` / `flask` / `django` (ASGI/WSGI forever servers that slipped past already-blocked `http.server` / `wsgiref.simple_server` / `xmlrpc.server` / `smtpd`; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3250** — reject `git prune`, `git fsck`, and `git verify-pack` (loose-object prune walks, full connectivity checks, and thorough pack verification that slipped past already-blocked `gc` / `repack` / `prune-packed` / `index-pack` / `pack-objects`; finite `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3251** — reject `git pack-redundant`, `git fsck-objects`, `git verify-commit`, and `git verify-tag` (pack-redundancy walks, the obsolete `fsck` alias that slipped past already-blocked `fsck`, and GPG signature verification / pinentry Discord cannot drive; finite `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3252** — reject `git pack-refs`, `git update-server-info`, and `git scalar` (refs packing, dumb-HTTP server-info rewrites, and Microsoft large-repo enroll/maintenance that slipped past already-blocked `maintenance` / pack walks; finite `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3253** — reject `git refs`, `git range-diff`, and `git reflog expire` / `git reflog delete` (low-level refs migrate/verify, expensive dual-range history walks, and long reflog rewrites leftover after pack-refs/update-server-info/scalar; finite `git reflog -n 20` / `git count-objects` / `git status` / `git log` stay allowed).
- **v0.1.3254** — reject `git commit-graph write` and `git multi-pack-index write` / `expire` / `repack` (long commit-graph rewrites and multi-pack-index maintenance that slipped past already-blocked `gc` / `repack` / `pack-refs` and past the narrower `--stdin-commits` / `--stdin-packs` rejects; finite `git commit-graph verify` / `git multi-pack-index verify` / `git status` / `git log` stay allowed).
- **v0.1.3255** — reject `git notes prune` and `git shortlog` without a revision-range (notes unreachable-object walks that slipped past already-blocked `prune` / `notes merge`, and shortlog stdin summary mode that hangs on EOF-less pipes or silently returns empty with null stdin instead of HEAD; finite `git notes list` / `git notes get-ref` / `git shortlog -sn HEAD` stay allowed).
- **v0.1.3256** — reject `git pull` in any form, including `--ff-only` / `--no-edit` (unbounded remote waits leftover after clone/fetch/push — the old editor-only carve-out still hung Discord on the network; finite `git status` / `git log -n 20` / `git remote -v` stay allowed).
- **v0.1.3257** — reject `git filter-repo`, `git credential-manager`, and `git credential-manager-core` (modern history-rewrite and GCM OAuth/GUI auth that slipped past already-blocked `filter-branch` / credential helpers after pull-network; finite `git status` / `git log -n 20` / `git remote -v` stay allowed).
- **v0.1.3258** — reject `npm start`, `npm stop`, `npm restart`, `npm run`, and `npm run-script` (forever package lifecycle / script servers leftover after create/exec/publish/explore; same forever-server hang class as `python -m http.server` / `git daemon`; finite `npm view` / `npm ls` / `npm pack` / `npm test` stay allowed).
- **v0.1.3262** — reject `npm config edit` / `npm c edit` / `npm conf edit` (and `-e` / `--edit`) so Discord cannot hang on `$EDITOR` npmrc leftovers that slipped past already-blocked `npm edit` / `git config edit` after npm-x-rum-urn; finite `npm config list` / `npm config get <key>` / `npm view` / `npm ls` / `npm pack` / `npm test` stay allowed.
- **v0.1.3261** — reject `npm x` (exec alias) and `npm rum` / `npm urn` (run-script aliases) so Discord cannot hang on forever package-script leftovers that slipped past already-blocked `npm exec` / `npm run` after npx-call; finite `npm exec -y cowsay -- hi` / `npm view` / `npm ls` / `npm pack` / `npm test` stay allowed.
- **v0.1.3260** — reject `npx -c` / `npx --call` and `npm exec -c` / `npm exec --call` (forever package-script runners leftover after already-blocked `npm run` / `npm start`; same forever-server hang class; finite `npx -y cowsay hi` / `npm exec -y cowsay -- hi` / `npm view` / `npm ls` / `npm pack` / `npm test` stay allowed).
- **v0.1.3259** — Dark layout-daily (AI Chat + Monitors): offline connection-indicator hover uses opaque red mix on `#0a0a0a` (was opacity 0.8 glass); chat-input focus hairline mixes Matrix `--accent` on the CRT shell (was bare `#00cc66`); seeded `docs/screens/theme-dark.png`.

## Tried / context

- Digester open empty (create-tool/time/prior Slowest filtered as shipped noise).
- Design-review grace (Screen Recording TCC / Display Shield; surfaces ~1.15d).
- Layout-daily Dark marked 2026-12-03 (Neon / Futuristic still DUE next calendar days — day quota used).
- Install/kickstart v0.1.3264; Discord Bot connected after restart.

## Next

- Layout-daily Neon (due; remaps empty — need visible polish or `theme-neon.png` when TCC allows).
- Mac feature-* window-only recapture when TCC allows.
- Forever-script leftovers only if a clear new hang class appears — not Quiet/Empty/notes-prune/pull/filter-repo/npm-start/dark-layout/npx-call/npm-x/npm-config-edit/asgi-wsgi/aiohttp clones.
