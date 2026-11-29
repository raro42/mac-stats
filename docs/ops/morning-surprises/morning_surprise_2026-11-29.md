# Morning surprise — 2026-11-29

Overnight Track B shipped user-facing fixes (not digester-empty alone).

## Shipped tonight (keep)

- **v0.1.3189** — RUN_CMD rejects `host -w` (wait forever) so Discord / Instant cannot hang on an unbounded DNS wait. Tip: `host -W 5 example.com`. Finite `-W <secs>` stays allowed.
- **v0.1.3188** — Ordinary RUN_CMD stages die after a **90s** wall-clock budget (kill + clear tip). Backstop for hangers that slip past allowlist rejects. `cursor-agent` stays interrupt-only (no wall budget).
- **v0.1.3187** — RUN_CMD rejects hanging `python` / `python3 -m` modules (`http.server`, `code`, `asyncio`, `pdb`, `smtpd`, …) so Discord / Instant cannot hang on a forever server or REPL. Finite `-m` helpers (`json.tool`, …) stay allowed.
- **v0.1.3186** — RUN_CMD rejects bare / flag-only `npx` (and `npx -p <pkg>` without a command) so Discord / Instant cannot hang on the interactive npm script shell. Tips point at `npx -y cowsay hi`. `npx -c <script>` stays allowed.
- **v0.1.3185** — RUN_CMD rejects interactive `nslookup` (no host) and bare `python` / `python3` / `node` REPLs so Discord / Instant cannot hang on an open prompt. Tips point at one-shot forms; piped stdin into python/node stays allowed.
- **v0.1.3184** — Signal attention glances say **Not set yet · coming soon** (Agent Ops, Settings, `/signal` Instant chip, feature-health). Warmer Slack/Telegram tone; Screen Recording TCC blocked `feature-agent-ops.png` recapture (polish-without-capture grace).
- **v0.1.3183** — Power strip stays warm while the CPU window is on-screen. Blur no longer tears the IOReport power subscription (was stuck on **None yet**).
- **v0.1.3182** — Host exec strips toolchain / language-home / config-path + compiler redirects (OpenClaw; HOME skipped).
- **v0.1.3181** — Host exec strips PROMPT_COMMAND / HISTFILE / ZDOTDIR / WGETRC / CURL_HOME / CLASSPATH.
- Earlier same night: PYTHONSTARTUP/OPENSSL/PERL5DB, GIT_SSH/EDITOR, GIT_CONFIG_/NPM_CONFIG_, PIP/UV index, curl max-time, cat pagers, ping/vm_stat hang, SoftDisabled logstream, Instant create-tool date, Futuristic/Neon/Dark idle chips.

## Tried / deferred

- Digester open empty (stale Instant candidates).
- Design review due=false (grace); Agent Ops TCC still flaky.
- Layout daily: all themes already marked 2026-11-29.
- OpenClaw host-env blockedOverrideKeys closed (HOME skipped intentionally).

## Next

- Mac Agent Ops window-only recapture when Screen Recording TCC allows.
- Not another host-env / SoftDisabled / idle-icon / Power-blur / Signal-Not-wired / interactive-REPL / interactive-npx / hanging-python-m / wall-timeout / host-wait-forever clone.
