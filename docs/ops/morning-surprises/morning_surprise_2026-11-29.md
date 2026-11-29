# Morning surprise — 2026-11-29

Ralf: overnight Track B kept shipping OpenClaw host-env parity — not a quiet digester night.

## Shipped this tick (~05:40 CET)

**v0.1.3180** — host exec strips `PYTHONSTARTUP` / `OPENSSL_CONF` / `OPENSSL_ENGINES` / `PERL5DB` / `PERL5DBCMD` so RUN_CMD / agent children cannot take language or crypto startup hooks from inherited env.

- Ratchet keep @ `d3ef0d190`
- Digester open empty; design-review grace; layout-daily already marked for all themes
- Fuel: OpenClaw `blockedOverrideKeys` leftover after GIT_SSH/EDITOR strip (v0.1.3179)

## Earlier same night (already on main)

- **v0.1.3179** GIT_SSH_* / ASKPASS / EDITOR family
- **v0.1.3178** GIT_CONFIG_* / NPM_CONFIG_*
- **v0.1.3177** PIP/UV index URLs
- **v0.1.3176** curl max-time
- **v0.1.3175** cat pagers
- **v0.1.3174** ping / vm_stat hang reject
- …plus SoftDisabled pmset *log, Instant lanes, dark-theme idle remaps earlier in the window

## Next fuel

- Mac Agent Ops recapture when TCC allows
- More OpenClaw `blockedOverrideKeys` if tiny (`PROMPT_COMMAND` / `WGETRC` / `CURL_HOME` / `CLASSPATH` / gem/php/go family) — not another Quiet-*/Empty-*/pmset SoftDisabled/idle-icon/create-tool-date/logstream/ping-vmstat/pager-cat/curl-max-time/pip-uv-index/git-npm-config/git-ssh-editor/pythonstartup-openssl clone
