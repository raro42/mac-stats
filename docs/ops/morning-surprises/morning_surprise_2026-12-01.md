# Morning surprise — 2026-12-01

## Shipped overnight
- **v0.1.3232** (21:58 CET) — RUN_CMD rejects `git mktag` / `git get-tar-commit-id` / `git patch-id` / `git mailinfo` / `git mailsplit` so Discord / Instant cannot hang on tag/tar/patch/mail stdin plumbing leftover after lfs/subtree/stage. Tip: `git status`, `git log -n 20`, `git add <path>`, `git commit -m "…"`.
- **v0.1.3231** (21:31 CET) — RUN_CMD rejects `git lfs` / `git subtree` and `git stage -e`/`-p`/`-i` so Discord / Instant cannot hang on LFS/subtree network waits or the `stage` (add synonym) editor/hunk leftover after add-edit. Tip: `git stage <path>`, `git add <path>`, `git commit -m "…"`, `git status`, `git log -n 20`.
- **v0.1.3230** (21:02 CET) — RUN_CMD rejects `git add -e` / `--edit` and `git commit -e` / `--edit` so Discord / Instant cannot hang on `$EDITOR` patch/message leftover after archive-remote/backfill. Tip: `git add <path>`, `git commit -m "…"`, `git status`, `git log -n 20`.
- **v0.1.3229** (20:35 CET) — RUN_CMD rejects `git archive --remote` / `--remote=<url>` and `git backfill`.
- **v0.1.3228** (new 20:00 window) — RUN_CMD rejects `git clone` / `fetch` / `push` / `ls-remote` / `remote update`.
- Earlier same calendar night (pre-06:00 window): **v0.1.3227** bare apply / pack-objects / show-index / fmt-merge-msg / interpret-trailers / commit-tree / --stdin plumbers; plus v0.1.3216–v0.1.3226 hang-guard chain.

## Tried / context
- Digester open empty (create-tool/time/prior Slowest filtered as shipped).
- Design-review grace (Screen Recording TCC / Display Shield); CPU window was closed at tick — Agent Ops still recommended when capture works.
- Layout-daily: data-poster marked 2026-12-01; Dark / neon / futuristic still DUE next calendar day.

## Next fuel
- Mac feature-* window-only recapture when TCC allows.
- Layout Dark next calendar day.
- Forever-git leftovers only if a clear new hang class appears — SoftDisabled/host-env/hang-guards through mktag-tar-patch-mail closed; not Quiet / Empty / lfs / mktag clones.
