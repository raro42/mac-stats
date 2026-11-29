# Morning surprise — 2026-11-29

Overnight Track B (mac-stats product ratchet). Digester open stayed empty most of the night; design-review stayed in grace; layout-daily marked all themes. The night still shipped hang / Instant / theme / host-env polish:

## Shipped tonight (keep)

| Version | What |
|---------|------|
| **v0.1.3179** | Host exec strips `GIT_SSH_COMMAND` / `GIT_SSH` / `GIT_PROXY_COMMAND` / `GIT_ASKPASS` / `SSH_ASKPASS` + `EDITOR` / `VISUAL` / `FCEDIT` / `SUDO_EDITOR` (OpenClaw `blockedOverrideKeys`) — agent git/ssh/editor cannot smuggle helpers via inherited env. |
| **v0.1.3178** | Host exec strips `GIT_CONFIG_*` / `NPM_CONFIG_*` (OpenClaw `blockedOverridePrefixes`) — agent git/npm cannot redirect config or registry via inherited env. |
| **v0.1.3177** | Host exec strips PIP/UV package-index redirect env vars (OpenClaw #58011) — agent `python`/`pip`/`uv` cannot fetch from a hijacked index. |
| **v0.1.3176** | RUN_CMD rejects `curl` without `--max-time` / `-m` — Discord hang class after ping / vm_stat / pager. |
| **v0.1.3175** | Host exec env forces `PAGER`/`GIT_PAGER`/`MANPAGER=cat` and strips `LESSOPEN`/`LESSCLOSE` — `git log` / `git diff` no longer hang Discord on `less` (OpenClaw pager parity). |
| **v0.1.3174** | RUN_CMD rejects unbounded `ping` (needs `-c`) and interval `vm_stat` without `-c`. |
| **v0.1.3173** | SoftDisabled `/logstream` + RUN_CMD `tail -f` reject → `/logs` snapshot tip. |
| **v0.1.3172** | Instant create-tool date tip → `/date` / `/time` / what day is today? |
| **v0.1.3171** | Futuristic idle + status-good icon chips (readable on Futuristic field). |
| **v0.1.3170** | Neon idle + status-good icon chips. |
| **v0.1.3169** | Dark layout-daily idle + status-good icon chips. |
| **v0.1.3168** | SoftDisabled `/useractivitylog` → User activity snapshot tip. |

## Tried / context

- Digester Slowest (create-tool / prior-answer / day-date / tool-nudge) already Instant or stale — not open fuel.
- Agent Ops recapture still needs Mac TCC screen capture.
- Swiss Apple-blue remaps already closed (comments only; no bare `#007aff` values left).

## Next fuel

Mac Agent Ops recapture when TCC allows · OpenClaw leftover if tiny (e.g. `PYTHONSTARTUP` / `OPENSSL_CONF` / other `blockedOverrideKeys`) — SoftDisabled pmset / idle / create-tool / logstream / ping-vmstat / pager-cat / curl-max-time / pip-uv-index / git-npm-config / git-ssh-editor closed; not another Quiet-*/Empty-*/pmset SoftDisabled/idle-icon/create-tool-date/logstream/ping-vmstat/pager-cat/curl-max-time/pip-uv-index/git-npm-config/git-ssh-editor clone.
