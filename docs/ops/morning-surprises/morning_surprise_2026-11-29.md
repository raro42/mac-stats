# Morning surprise — 2026-11-29

Ralf: overnight Track B kept shipping OpenClaw host-env parity — not a quiet digester night.

## Shipped this tick (~20:05 CET)

**v0.1.3181** — host exec strips `PROMPT_COMMAND` / `HISTFILE` / `ZDOTDIR` / `WGETRC` / `CURL_HOME` / `CLASSPATH` so RUN_CMD / agent children cannot take shell hooks, wget/curl config dirs, or a Java classpath from inherited env.

- Ratchet keep @ `a5220e1cb`
- Digester open empty; design-review grace; layout-daily already marked for all themes
- Fuel: OpenClaw `blockedOverrideKeys` leftover after PYTHONSTARTUP/OPENSSL/PERL5DB strip (v0.1.3180)

## Earlier same night (already on main)

- **v0.1.3180** PYTHONSTARTUP / OPENSSL_* / PERL5DB*
- **v0.1.3179** GIT_SSH_* / ASKPASS / EDITOR family
- **v0.1.3178** GIT_CONFIG_* / NPM_CONFIG_*
- **v0.1.3177** PIP/UV index URLs
- **v0.1.3176** curl max-time
- **v0.1.3175** cat pagers
- **v0.1.3174** ping / vm_stat hang reject
- …plus SoftDisabled pmset *log, Instant lanes, dark-theme idle remaps earlier in the window

## Next fuel

- Mac Agent Ops recapture when TCC allows
- More OpenClaw `blockedOverrideKeys` if tiny (`CGO_*` / `GOFLAGS` / `PHPRC` / `GEM_*` / `LUA_*` / `DENO_DIR` / `BUN_CONFIG_REGISTRY` / `COMPOSER_HOME` / `AWS_CONFIG_FILE` / `XDG_CONFIG_HOME` / `GRADLE_USER_HOME` / compiler keys) — not another Quiet-*/Empty-*/pmset SoftDisabled/idle-icon/create-tool-date/logstream/ping-vmstat/pager-cat/curl-max-time/pip-uv-index/git-npm-config/git-ssh-editor/pythonstartup-openssl/prompt-wget-classpath clone
