# Morning surprise — 2026-11-29

Ralf: overnight Track B kept shipping OpenClaw host-env parity — not a quiet digester night.

## Shipped this tick (~20:30 CET)

**v0.1.3182** — host exec strips toolchain / language-home / config-path hijacks (`CGO_*` / `GOFLAGS` / `PHPRC` / `GEM_*` / `LUA_*` / `DENO_DIR` / `BUN_CONFIG_REGISTRY` / `COMPOSER_HOME` / `AWS_CONFIG_FILE` / `XDG_CONFIG_HOME` / `GRADLE_USER_HOME` / `CORECLR_PROFILER_PATH` / `BUNDLE_GEMFILE` / `PHP_INI_SCAN_DIR`) plus compiler redirects (`CC` / `CXX` / `CARGO_BUILD_RUSTC` / `CMAKE_*_COMPILER`). Skips `HOME`.

- Ratchet keep @ `8582c213d` (logged mid-amend as `605774b`)
- Digester open empty; design-review grace; layout-daily already marked for all themes
- Fuel: OpenClaw `blockedOverrideKeys` leftover after PROMPT_COMMAND/WGETRC/CLASSPATH strip (v0.1.3181)
- Install/kickstart → `/Applications` `0.1.3182`

## Earlier same night (already on main)

- **v0.1.3181** PROMPT_COMMAND / HISTFILE / ZDOTDIR / WGETRC / CURL_HOME / CLASSPATH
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
- OpenClaw leftover if any tiny gap remains (`HOME` intentionally skipped) — not another Quiet-*/Empty-*/pmset SoftDisabled/idle-icon/create-tool-date/logstream/ping-vmstat/pager-cat/curl-max-time/pip-uv-index/git-npm-config/git-ssh-editor/pythonstartup-openssl/prompt-wget-classpath/toolchain-home clone
