# Overnight fuel pick — 2026-11-29 ~23:48 CET

Digester empty · design-review due=false (grace) · layout-daily marked today.

## Fuel

Allowlisted `host -w` waits forever for DNS (macOS `host` man: “wait forever”). Discord / Instant cannot hold that. Wall-clock 90s is a backstop; early reject matches ping/curl hang guards.

## Shipped (v0.1.3189)

RUN_CMD rejects `host -w` / combined short opts with lowercase `w` (e.g. `-vw`). Tip: `host -W 5 example.com`. Capital `-W <secs>` stays allowed.

## Closed

- SoftDisabled pmset *log + Instant + hang guards + host-env + Power blur + Signal + REPL + npx + hanging python -m + wall-timeout + **host -w**

## Next

- Mac Agent Ops window-only recapture when Screen Recording TCC allows.
- Not another Quiet-*/Empty-*/wall-timeout/host-wait-forever clone.
