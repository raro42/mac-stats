# Fuel — 2026-11-29 ~04:55 CET — GIT_CONFIG_ / NPM_CONFIG_ host-env strip

## Context

- Digester open: empty
- Design review: due=false (grace)
- Layout daily: due=false (all themes marked 2026-11-29)
- Prior keep: v0.1.3177 PIP/UV index strip

## Experiment

Port OpenClaw `blockedOverridePrefixes` (`GIT_CONFIG_`, `NPM_CONFIG_`) into `host_exec_env.rs`.

Also fixed prefix stripping for vars set on the `Command` itself (`get_envs()`), not only parent `vars_os()`.

## Outcome

- **keep** v0.1.3178 @ `369816de3`
- verify: `cargo check` + `host_exec_env` tests OK
- install + restart Applications binary
