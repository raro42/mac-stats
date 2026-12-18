//! RUN_CMD agent: restricted local command execution for Ollama.
//!
//! Allowlist is read from the first enabled orchestrator's skill.md (section "## RUN_CMD allowlist");
//! if missing, the default list below is used. Paths under `$HOME` (and thus `~/.mac-stats`) by default.
//! Each pipeline stage is executed via `sh -c`; stages are split only at top-level `|`.
//! Compound shell in one stage (`;`, `&&`, nested `|`, command substitution, etc.) is rejected
//! fail-closed. See docs/011_local_cmd_agent.md.

use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::Duration;
use tracing::{info, warn};

/// Default allowlist when orchestrator skill.md has no "## RUN_CMD allowlist" section.
/// Permissive by default (common read / network / dev CLIs). Shells and destructive admin
/// first-tokens stay blocked via [`BLOCKED_FIRST_COMMANDS`].
/// Security: cursor-agent is an exception — it runs user/agent-controlled prompts in the user
/// environment and receives args without path validation; treat it as a privileged capability.
const DEFAULT_ALLOWED_COMMANDS: &[&str] = &[
    // files / text
    "cat",
    "head",
    "tail",
    "ls",
    "grep",
    "egrep",
    "fgrep",
    "rg",
    "find",
    "wc",
    "sort",
    "uniq",
    "cut",
    "tr",
    "sed",
    "awk",
    "jq",
    "file",
    "stat",
    "basename",
    "dirname",
    "realpath",
    "pwd",
    "echo",
    "printf",
    // system info
    "date",
    "cal",
    "whoami",
    "id",
    "groups",
    "ps",
    "uptime",
    "uname",
    "hostname",
    "printenv",
    "df",
    "du",
    "which",
    "type",
    "sw_vers",
    "sysctl",
    "vm_stat",
    "md5",
    "shasum",
    "checksum",
    // network (read-ish)
    "curl",
    "dig",
    "ping",
    "host",
    "nslookup",
    // dev
    "git",
    "python3",
    "python",
    "node",
    "npm",
    "npx",
    "open",
    "cursor-agent",
];

/// Commands that always require a path (under `$HOME`). Others may run with no path args.
const PATH_REQUIRED_COMMANDS: &[&str] = &["cat", "head", "tail"];

/// First token cannot be a nested shell / env wrapper / destructive admin even if listed in skill.md.
const BLOCKED_FIRST_COMMANDS: &[&str] = &[
    "sh",
    "bash",
    "zsh",
    "dash",
    "fish",
    "ksh",
    "csh",
    "tcsh",
    "pwsh",
    "powershell",
    "env",
    "exec",
    "nix-shell",
    "sudo",
    "doas",
    "su",
    "rm",
    "rmdir",
    "chmod",
    "chown",
    "chgrp",
    "mkfs",
    "dd",
    "launchctl",
    "kill",
    "killall",
    "reboot",
    "shutdown",
    "passwd",
];

#[derive(Clone, Copy, PartialEq, Eq)]
enum RunCmdQuote {
    None,
    Single,
    Double,
}

/// Fail-closed validation for one pipeline stage before `sh -c`.
/// Quote-aware (`'` / `"`). Allows redirects such as `>`, `>>`, `<`, `2>`, `2>&1`, `&>`.
/// Rejects command chaining and nested composition inside the stage; use top-level `|` or separate RUN_CMD lines.
pub(crate) fn validate_run_cmd_stage_shape(stage: &str) -> Result<(), String> {
    let s = stage.trim();
    if s.is_empty() {
        return Err("RUN_CMD: empty command.".to_string());
    }
    if s.contains('\n') || s.contains('\r') {
        return Err(
            "RUN_CMD: newlines are not allowed inside a command stage; use separate RUN_CMD lines."
                .to_string(),
        );
    }
    if s.trim_start().starts_with('(') {
        return Err(
            "RUN_CMD: a leading subshell '(' is not allowed in one stage; use separate RUN_CMD lines."
                .to_string(),
        );
    }

    let chars: Vec<char> = s.chars().collect();
    let mut i = 0usize;
    let mut quote = RunCmdQuote::None;

    while i < chars.len() {
        let c = chars[i];
        match quote {
            RunCmdQuote::None => {
                if c == '\'' {
                    quote = RunCmdQuote::Single;
                    i += 1;
                    continue;
                }
                if c == '"' {
                    quote = RunCmdQuote::Double;
                    i += 1;
                    continue;
                }
                if c == '\\' {
                    i += 1;
                    if i < chars.len() {
                        i += 1;
                    }
                    continue;
                }
                if c == '$' && i + 1 < chars.len() && chars[i + 1] == '(' {
                    return Err(
                        "RUN_CMD: command substitution $(...) is not allowed; use a pipeline stage or another RUN_CMD."
                            .to_string(),
                    );
                }
                if c == '`' {
                    return Err(
                        "RUN_CMD: backticks are not allowed; use a pipeline or another RUN_CMD."
                            .to_string(),
                    );
                }
                if c == '<' && i + 1 < chars.len() && chars[i + 1] == '(' {
                    return Err("RUN_CMD: process substitution <(...) is not allowed.".to_string());
                }
                if c == '>' && i + 1 < chars.len() && chars[i + 1] == '(' {
                    return Err("RUN_CMD: process substitution >(...) is not allowed.".to_string());
                }
                if c == ';' {
                    return Err(
                        "RUN_CMD: ';' is not allowed in one stage; use top-level '|' between commands or separate RUN_CMD lines."
                            .to_string(),
                    );
                }
                if c == '|' {
                    if i + 1 < chars.len() && chars[i + 1] == '|' {
                        return Err(
                            "RUN_CMD: '||' is not allowed in one stage; use separate RUN_CMD lines."
                                .to_string(),
                        );
                    }
                    return Err(
                        "RUN_CMD: '|' inside a stage is not allowed; split pipelines only at the top level (e.g. RUN_CMD: cmd1 | cmd2)."
                            .to_string(),
                    );
                }
                if c == '&' {
                    if i + 1 < chars.len() && chars[i + 1] == '&' {
                        return Err(
                            "RUN_CMD: '&&' is not allowed in one stage; use separate RUN_CMD lines."
                                .to_string(),
                        );
                    }
                    if i + 1 < chars.len() && chars[i + 1] == '>' {
                        // &>word
                        i += 2;
                        continue;
                    }
                    if i > 0 && chars[i - 1] == '>' {
                        // >&, 2>&
                        i += 1;
                        continue;
                    }
                    return Err(
                        "RUN_CMD: '&' is not allowed here (no background jobs); use separate RUN_CMD lines or '|' between whole stages."
                            .to_string(),
                    );
                }
                i += 1;
            }
            RunCmdQuote::Single => {
                if c == '\'' {
                    quote = RunCmdQuote::None;
                }
                i += 1;
            }
            RunCmdQuote::Double => {
                if c == '\\' && i + 1 < chars.len() {
                    i += 2;
                    continue;
                }
                if c == '"' {
                    quote = RunCmdQuote::None;
                }
                i += 1;
            }
        }
    }
    Ok(())
}

pub(crate) fn reject_nested_interpreter(first: &str) -> Result<(), String> {
    if BLOCKED_FIRST_COMMANDS.contains(&first) {
        return Err(
            "RUN_CMD: nested shells and env wrappers (sh, bash, env, …) are not allowed; run an allowlisted command directly."
                .to_string(),
        );
    }
    Ok(())
}

/// Return the current allowlist (from orchestrator skill.md or default). Used by the tool loop for retry prompts.
pub fn allowed_commands() -> Vec<String> {
    crate::agents::get_run_cmd_allowlist().unwrap_or_else(|| {
        DEFAULT_ALLOWED_COMMANDS
            .iter()
            .map(|s| (*s).to_string())
            .collect()
    })
}

fn get_allowed_commands() -> Vec<String> {
    allowed_commands()
}

/// Read ALLOW_LOCAL_CMD from env or .config.env. "0", "false", "no" => false; default true.
fn allow_local_cmd_from_config_env_file(path: &Path) -> Option<bool> {
    // Do not log file content or path; file may contain secrets.
    let content = std::fs::read_to_string(path).ok()?;
    let line = content.lines().find(|l| {
        let t = l.trim();
        t.starts_with("ALLOW_LOCAL_CMD=") || t.starts_with("ALLOW-LOCAL-CMD=")
    })?;
    let (_, v) = line.split_once('=')?;
    let v = v.trim().to_lowercase();
    Some(!matches!(v.as_str(), "0" | "false" | "no" | "off"))
}

/// Whether RUN_CMD agent is enabled. Default true; set ALLOW_LOCAL_CMD=0 to disable.
pub fn is_local_cmd_allowed() -> bool {
    if let Ok(v) = std::env::var("ALLOW_LOCAL_CMD") {
        let v = v.trim().to_lowercase();
        if matches!(v.as_str(), "0" | "false" | "no" | "off") {
            return false;
        }
        return true;
    }
    if let Ok(cwd) = std::env::current_dir() {
        let p = cwd.join(".config.env");
        if p.is_file() {
            if let Some(allowed) = allow_local_cmd_from_config_env_file(&p) {
                return allowed;
            }
        }
        let p_src = cwd.join("src-tauri").join(".config.env");
        if p_src.is_file() {
            if let Some(allowed) = allow_local_cmd_from_config_env_file(&p_src) {
                return allowed;
            }
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        let p = Path::new(&home).join(".mac-stats").join(".config.env");
        if p.is_file() {
            if let Some(allowed) = allow_local_cmd_from_config_env_file(&p) {
                return allowed;
            }
        }
    }
    true
}

/// Permitted base directory for path arguments (~/.mac-stats or temp fallback).
fn permitted_base_dir() -> Result<PathBuf, String> {
    let base = crate::config::Config::schedules_file_path();
    let parent = base
        .parent()
        .ok_or_else(|| "No parent for schedules path".to_string())?
        .to_path_buf();
    if parent.exists() {
        parent
            .canonicalize()
            .map_err(|e| format!("Canonicalize base dir: {}", e))
    } else {
        Ok(parent)
    }
}

/// `$HOME` as the default path sandbox (permissive). Falls back to ~/.mac-stats base.
fn permitted_home_dir() -> Result<PathBuf, String> {
    if let Ok(home) = std::env::var("HOME") {
        let p = PathBuf::from(home);
        if p.exists() {
            return p
                .canonicalize()
                .map_err(|e| format!("Canonicalize home dir: {}", e));
        }
        return Ok(p);
    }
    permitted_base_dir()
}

/// Expand leading ~ in path using HOME.
fn expand_tilde(path: &str) -> String {
    if path.starts_with("~/") {
        if let Ok(home) = std::env::var("HOME") {
            return format!("{}{}", home, &path[1..]);
        }
    }
    if path == "~" {
        if let Ok(home) = std::env::var("HOME") {
            return home;
        }
    }
    path.to_string()
}

/// Working directory for RUN_CMD children.
///
/// LaunchAgent starts `mac_stats` with cwd `/`, so relative skill commands like
/// `python3 scripts/scan_repo_quality.py` resolve to `/scripts/...` and fail.
/// Prefer the Cursor Agent / config workspace (usually `~/projects/mac-stats`).
fn run_cmd_working_dir() -> Option<PathBuf> {
    let ws = crate::commands::cursor_agent::cursor_agent_workspace();
    let p = PathBuf::from(ws.trim());
    if p.is_dir() {
        let looks_like_repo = p.join("scripts").is_dir()
            || p.join("src-tauri").is_dir()
            || p.join("Cargo.toml").is_file();
        if looks_like_repo {
            if let Ok(canon) = p.canonicalize() {
                if canon != Path::new("/") {
                    return Some(p);
                }
            } else if p != Path::new("/") {
                return Some(p);
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        if cwd != Path::new("/") && cwd.is_dir() {
            return Some(cwd);
        }
    }
    None
}

fn apply_run_cmd_working_dir(cmd: &mut Command) {
    if let Some(dir) = run_cmd_working_dir() {
        info!(
            "RUN_CMD: cwd {}",
            crate::logging::ellipse(&dir.display().to_string(), 120)
        );
        cmd.current_dir(dir);
    }
}

/// Check that canonical path is under permitted base.
fn path_under_base(path: &Path, base: &Path) -> Result<bool, String> {
    let canonical = path
        .canonicalize()
        .map_err(|e| format!("Path not found or not accessible: {}", e))?;
    Ok(canonical.starts_with(base))
}

/// Parse RUN_CMD argument into tokens (whitespace split). Used for allowlist and path validation.
fn parse_arg(arg: &str) -> Vec<String> {
    arg.split_whitespace()
        .map(|s| s.to_string())
        .collect::<Vec<_>>()
}

/// First token (command name) from a stage string, ignoring redirects for the purpose of allowlist.
fn first_command_token(stage: &str) -> Option<String> {
    parse_arg(stage)
        .into_iter()
        .next()
        .map(|s| s.to_lowercase())
}

/// True when a `tail` stage asks for endless follow (`-f` / `-F` / `--follow`).
/// Discord / Instant cannot hold a live stream — SoftDisabled tip points at `/logs`.
pub(crate) fn stage_requests_tail_follow(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("tail") {
        return false;
    }
    for t in tokens.iter().skip(1) {
        let t = t.as_str();
        if t == "-f" || t == "-F" || t == "--follow" || t.starts_with("--follow=") {
            return true;
        }
        // Combined short opts: `-fn20`, `-fF`, `-F` already matched above.
        if t.starts_with('-') && !t.starts_with("--") {
            let letters: String = t
                .chars()
                .skip(1)
                .take_while(|c| c.is_ascii_alphabetic())
                .collect();
            if letters.contains('f') || letters.contains('F') {
                return true;
            }
        }
    }
    false
}

/// True when `ping` has no finite count (`-c` / `--count`) — ICMP would run forever.
/// Discord / Instant cannot hold an unbounded ping (same hang class as `tail -f`).
pub(crate) fn stage_requests_unbounded_ping(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("ping") {
        return false;
    }
    let mut i = 1usize;
    while i < tokens.len() {
        let t = tokens[i].as_str();
        if t == "-c" || t == "--count" {
            // Next token should be the count; either way the stage asked for a bound.
            return false;
        }
        if let Some(rest) = t.strip_prefix("-c") {
            if !rest.is_empty() && rest.chars().all(|c| c.is_ascii_digit()) {
                return false;
            }
        }
        if let Some(rest) = t.strip_prefix("--count=") {
            if !rest.is_empty() {
                return false;
            }
        }
        i += 1;
    }
    true
}

/// True when `host` asks to wait forever (`-w`).
/// Discord / Instant cannot hold that DNS wait (same hang class as unbounded `ping`).
/// Capital `-W <secs>` is a finite timeout and stays allowed.
pub(crate) fn stage_requests_host_wait_forever(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("host") {
        return false;
    }
    for t in tokens.iter().skip(1) {
        let t = t.as_str();
        if t == "-w" {
            return true;
        }
        // Combined short opts: `-vw`, `-aw` — lowercase `w` means wait forever.
        // Do not treat capital `-W` / `-W5` (finite timeout) as forever.
        if t.starts_with('-') && !t.starts_with("--") {
            let letters: String = t
                .chars()
                .skip(1)
                .take_while(|c| c.is_ascii_alphabetic())
                .collect();
            if letters.contains('w') {
                return true;
            }
        }
    }
    false
}

/// True when `open` asks to wait until the launched app exits (`-W` / `--wait-apps`).
/// Discord / Instant cannot hold that wait (same hang class as `host -w` / unbounded `ping`).
/// Ordinary `open <path>` / `open -a <App>` without `-W` stays allowed.
pub(crate) fn stage_requests_open_wait_forever(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("open") {
        return false;
    }
    for t in tokens.iter().skip(1) {
        let t = t.as_str();
        // Everything after `--` / `--args` is passed to the app — stop scanning flags.
        if t == "--" || t == "--args" {
            break;
        }
        if t == "-W" || t == "--wait-apps" {
            return true;
        }
        // Combined short opts: `-Wn`, `-nW`, `-WFg` — capital `W` means wait-apps.
        if t.starts_with('-') && !t.starts_with("--") {
            let letters: String = t
                .chars()
                .skip(1)
                .take_while(|c| c.is_ascii_alphabetic())
                .collect();
            if letters.contains('W') {
                return true;
            }
        }
    }
    false
}

/// True when `curl` has no total time bound (`-m` / `--max-time`) — network wait can hang forever.
/// Discord / Instant cannot hold an unbounded fetch (same hang class as `tail -f` / unbounded ping).
/// `--connect-timeout` alone does not count: transfer can still stall after connect.
pub(crate) fn stage_requests_unbounded_curl(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("curl") {
        return false;
    }
    let mut i = 1usize;
    while i < tokens.len() {
        let t = tokens[i].as_str();
        if t == "-m" || t == "--max-time" {
            return false;
        }
        if let Some(rest) = t.strip_prefix("-m") {
            // Combined short form: `-m30` (curl accepts this).
            if !rest.is_empty()
                && rest
                    .chars()
                    .all(|c| c.is_ascii_digit() || c == '.')
            {
                return false;
            }
        }
        if let Some(rest) = t.strip_prefix("--max-time=") {
            if !rest.is_empty() {
                return false;
            }
        }
        i += 1;
    }
    true
}

/// True when `dig` has no per-try time bound (`+time=` / `+timeout=`).
/// Default dig still retries on dead DNS (~15s+) and `+tries=N` can push past Discord comfort
/// before the 90s wall backstop — same hang class as `curl` without `--max-time`.
pub(crate) fn stage_requests_unbounded_dig(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("dig") {
        return false;
    }
    for t in tokens.iter().skip(1) {
        let lower = t.to_ascii_lowercase();
        if let Some(rest) = lower.strip_prefix("+time=") {
            if !rest.is_empty() {
                return false;
            }
        }
        if let Some(rest) = lower.strip_prefix("+timeout=") {
            if !rest.is_empty() {
                return false;
            }
        }
    }
    true
}

/// True when `nslookup` has no host/name operand — bare `nslookup` opens an interactive prompt.
/// Discord / Instant cannot hold that REPL (same hang class as `tail -f` / unbounded ping).
pub(crate) fn stage_requests_interactive_nslookup(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("nslookup") {
        return false;
    }
    // Any non-flag token is a query name / server — finite lookup.
    for t in tokens.iter().skip(1) {
        let t = t.as_str();
        if t == "--" {
            continue;
        }
        if t.starts_with('-') {
            continue;
        }
        return false;
    }
    true
}

/// Strip a trailing `@version` from an npm package token (`serve@14`, `@scope/pkg@1`).
fn npm_package_basename(pkg: &str) -> String {
    let p = pkg.trim().to_ascii_lowercase();
    if p.is_empty() {
        return p;
    }
    if p.starts_with('@') {
        // Scoped: keep `@scope/name`; drop only a second `@version` suffix.
        if p.matches('@').count() >= 2 {
            if let Some((name, _)) = p.rsplit_once('@') {
                return name.to_string();
            }
        }
        return p;
    }
    p.split('@').next().unwrap_or(&p).to_string()
}

/// Forever-server / forever-dev / forever-test / forever-studio packages commonly launched
/// via `npx` / `npm exec`.
/// Leftover after already-blocked `npm start` / `npm run` / `node --run` — Discord cannot
/// drive these static/dev servers (same forever-server hang class as `python -m http.server`).
/// Test/studio/mobile leftovers after serve/vite/next (`vitest`, `jest`, `cypress`,
/// `playwright`, `prisma`, `expo`, `gatsby`, …) hang the same way.
/// Finite CLIs (`cowsay`, `prettier`, `eslint`, `tsc`, …) stay allowed unless they also
/// request `--watch` / `--ui` (see [`tokens_request_forever_watch_or_ui`]).
fn is_hanging_npx_forever_server_package(pkg: &str) -> bool {
    let name = npm_package_basename(pkg);
    matches!(
        name.as_str(),
        "serve"
            | "http-server"
            | "live-server"
            | "local-web-server"
            | "static-server"
            | "lite-server"
            | "polyserve"
            | "sirv"
            | "sirv-cli"
            | "vite"
            | "webpack"
            | "webpack-dev-server"
            | "webpack-cli"
            | "next"
            | "nuxt"
            | "nuxi"
            | "remix"
            | "astro"
            | "parcel"
            | "parcel-bundler"
            | "snowpack"
            | "browser-sync"
            | "json-server"
            | "nodemon"
            | "pm2"
            | "forever"
            | "storybook"
            | "turbo"
            | "nx"
            | "wrangler"
            | "vercel"
            | "netlify"
            | "netlify-cli"
            | "@storybook/cli"
            | "@vue/cli"
            | "@angular/cli"
            // Forever-test / forever-studio / forever-mobile leftovers after serve/vite/next.
            | "vitest"
            | "jest"
            | "mocha"
            | "karma"
            | "cypress"
            | "playwright"
            | "@playwright/test"
            | "puppeteer"
            | "ava"
            | "prisma"
            | "drizzle-kit"
            | "expo"
            | "expo-cli"
            | "@expo/cli"
            | "gatsby"
            | "gatsby-cli"
            | "react-scripts"
            | "react-native"
            | "@react-native-community/cli"
            | "metro"
            | "electron"
            | "electron-forge"
            | "tauri"
            | "@tauri-apps/cli"
            | "ts-node-dev"
            | "node-dev"
            | "supervisor"
            | "concurrently"
            | "@web/dev-server"
            | "wds"
    )
}

/// True when remaining `npx` / `npm exec` args ask for a forever watch / UI mode.
/// Leftover after forever-server package names: finite CLIs like `tsc` / `eslint` still hang
/// under Discord when invoked with `--watch` / `--watchAll` / `--ui`.
fn tokens_request_forever_watch_or_ui(tokens: &[String]) -> bool {
    for t in tokens {
        let lower = t.to_ascii_lowercase();
        if lower == "--watch"
            || lower == "--watchall"
            || lower == "--watch-all"
            || lower == "--watch-path"
            || lower.starts_with("--watch-path=")
            || lower.starts_with("--watch=")
            || lower == "--ui"
            || lower.starts_with("--ui=")
            || lower == "--headed"
        {
            return true;
        }
    }
    false
}

/// True when bare `npx` (or only install flags like `-y`) would open an interactive npm shell,
/// when `npx -c` / `--call` would run a package script (forever-server leftover after
/// already-blocked `npm run` / `npm start`), or when the package is a forever-server /
/// forever-dev binary (`serve`, `vite`, `http-server`, …) leftover after `node --run`.
/// With a TTY, `npx` / `npx -y` prints “Entering npm script environment” and waits for `exit`.
/// Discord / Instant cannot hold that shell (same hang class as interactive `nslookup` / REPL).
/// One-shot forms with a finite package stay allowed (`npx cowsay hi`, `npx -y cowsay hi`).
pub(crate) fn stage_requests_interactive_npx(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("npx") {
        return false;
    }
    // Flags that take a following value but do not themselves run a command
    // (`-p cowsay` alone still opens the interactive npm shell).
    const PACKAGE_VALUE_FLAGS: &[&str] = &["-p", "--package"];
    const META_VALUE_FLAGS: &[&str] = &[
        "--registry",
        "--cache",
        "--userconfig",
        "--shell",
        "--node-options",
    ];
    let mut i = 1usize;
    while i < tokens.len() {
        let t = tokens[i].as_str();
        if t == "--" {
            // Command must follow `--`; forever-server packages / `--watch` after `--` still hang.
            if i + 1 >= tokens.len() {
                return true;
            }
            if is_hanging_npx_forever_server_package(tokens[i + 1].as_str()) {
                return true;
            }
            return tokens_request_forever_watch_or_ui(&tokens[i + 2..]);
        }
        // `npx -c` / `--call` runs package scripts the same forever-server way as
        // already-blocked `npm run` / `npm start` (leftover after npm-start-run).
        // Discord cannot drive those — reject always; tip `npx -y cowsay hi`.
        if t.eq_ignore_ascii_case("-c") || t.eq_ignore_ascii_case("--call") {
            return true;
        }
        if let Some(rest) = t.strip_prefix("--call=") {
            if !rest.is_empty() {
                return true;
            }
        }
        if PACKAGE_VALUE_FLAGS
            .iter()
            .any(|f| t.eq_ignore_ascii_case(f))
        {
            // Consume package name; forever-server `-p serve` hangs even with a command.
            if i + 1 < tokens.len() && !tokens[i + 1].starts_with('-') {
                if is_hanging_npx_forever_server_package(tokens[i + 1].as_str()) {
                    return true;
                }
                i += 2;
            } else {
                i += 1;
            }
            continue;
        }
        if let Some(rest) = t.strip_prefix("--package=") {
            if !rest.is_empty() {
                if is_hanging_npx_forever_server_package(rest) {
                    return true;
                }
                i += 1;
                continue;
            }
        }
        if META_VALUE_FLAGS.iter().any(|f| t.eq_ignore_ascii_case(f)) {
            if i + 1 < tokens.len() && !tokens[i + 1].starts_with('-') {
                i += 2;
            } else {
                i += 1;
            }
            continue;
        }
        if let Some(rest) = t.strip_prefix("--registry=") {
            if !rest.is_empty() {
                i += 1;
                continue;
            }
        }
        if let Some(rest) = t.strip_prefix("--node-options=") {
            if !rest.is_empty() {
                i += 1;
                continue;
            }
        }
        if t.starts_with('-') {
            // Boolean / unknown flags (`-y`, `--yes`, `--no-install`, …) — keep scanning.
            // Forever-watch/UI flags before a package still hang (`npx --watch tsc`).
            if tokens_request_forever_watch_or_ui(std::slice::from_ref(&tokens[i])) {
                return true;
            }
            i += 1;
            continue;
        }
        // Positional package or command → finite one-shot unless forever-server package
        // or leftover `--watch` / `--ui` on an otherwise-finite CLI.
        if is_hanging_npx_forever_server_package(t) {
            return true;
        }
        return tokens_request_forever_watch_or_ui(&tokens[i + 1..]);
    }
    true
}

/// True when a token is npm's non-interactive yes flag (`-y` / `--yes`).
fn npm_token_is_yes(t: &str) -> bool {
    t == "-y"
        || t == "--yes"
        || t.eq_ignore_ascii_case("--yes=true")
        || t.eq_ignore_ascii_case("-y=true")
}

/// True when `npm exec` has no package / command (bare or flag-only) — same hang as bare `npx` —
/// when `-c` / `--call` runs a package script (forever-script leftover after `npm run`),
/// or when the package is a forever-server / forever-dev binary leftover after `node --run`.
/// One-shot forms with a finite package stay allowed (`npm exec cowsay -- hi`, `npm exec -y cowsay`).
fn npm_exec_is_interactive(rest: &[String]) -> bool {
    const PACKAGE_VALUE_FLAGS: &[&str] = &["-p", "--package"];
    const META_VALUE_FLAGS: &[&str] = &[
        "--registry",
        "--cache",
        "--userconfig",
        "--shell",
        "--node-options",
        "--prefix",
        "-C",
        "-w",
        "--workspace",
    ];
    let mut i = 0usize;
    while i < rest.len() {
        let t = rest[i].as_str();
        if t == "--" {
            // Command must follow `--`; forever-server packages / `--watch` after `--` still hang.
            if i + 1 >= rest.len() {
                return true;
            }
            if is_hanging_npx_forever_server_package(rest[i + 1].as_str()) {
                return true;
            }
            return tokens_request_forever_watch_or_ui(&rest[i + 2..]);
        }
        // `npm exec -c` / `--call` is the same forever-script leftover as `npm run`
        // (and as `npx -c`) after npm-start-run — reject always.
        if t.eq_ignore_ascii_case("-c") || t.eq_ignore_ascii_case("--call") {
            return true;
        }
        if let Some(call) = t.strip_prefix("--call=") {
            if !call.is_empty() {
                return true;
            }
        }
        if PACKAGE_VALUE_FLAGS
            .iter()
            .any(|f| t.eq_ignore_ascii_case(f))
        {
            // Consume package name; forever-server `-p serve` hangs even with a command.
            if i + 1 < rest.len() && !rest[i + 1].starts_with('-') {
                if is_hanging_npx_forever_server_package(rest[i + 1].as_str()) {
                    return true;
                }
                i += 2;
            } else {
                i += 1;
            }
            continue;
        }
        if let Some(pkg) = t.strip_prefix("--package=") {
            if !pkg.is_empty() {
                if is_hanging_npx_forever_server_package(pkg) {
                    return true;
                }
                i += 1;
                continue;
            }
        }
        if META_VALUE_FLAGS.iter().any(|f| t.eq_ignore_ascii_case(f)) {
            if i + 1 < rest.len() && !rest[i + 1].starts_with('-') {
                i += 2;
            } else {
                i += 1;
            }
            continue;
        }
        if let Some(rest_v) = t.strip_prefix("--registry=") {
            if !rest_v.is_empty() {
                i += 1;
                continue;
            }
        }
        if let Some(rest_v) = t.strip_prefix("--node-options=") {
            if !rest_v.is_empty() {
                i += 1;
                continue;
            }
        }
        if t.starts_with('-') {
            // Boolean / unknown flags (`-y`, `--yes`, `--no-install`, …) — keep scanning.
            // Forever-watch/UI flags before a package still hang (`npm exec --watch tsc`).
            if tokens_request_forever_watch_or_ui(std::slice::from_ref(&rest[i])) {
                return true;
            }
            i += 1;
            continue;
        }
        // Positional package or command → finite one-shot unless forever-server package
        // or leftover `--watch` / `--ui` on an otherwise-finite CLI.
        if is_hanging_npx_forever_server_package(t) {
            return true;
        }
        return tokens_request_forever_watch_or_ui(&rest[i + 1..]);
    }
    true
}

/// True when `npm` would open an interactive auth / init / create / exec / publish /
/// explore / edit flow that never ends under Discord.
/// `npm login` / `npm adduser` wait for browser or credentials.
/// `npm init` / `npm create` without `-y` / `--yes` prompts for package fields on stdin.
/// Bare / flag-only `npm exec` opens the interactive npm script shell (same hang as bare `npx`).
/// `npm exec -c` / `--call` is the forever-script leftover after already-blocked `npm run`
/// (same class as `npx -c`).
/// `npm publish` waits for OTP / credentials on stdin; `npm unpublish` without `-y` prompts.
/// `npm edit` opens `$EDITOR` on a package folder.
/// `npm explore` without `-- <cmd>` spawns an interactive subshell in the package dir.
/// `npm start` / `stop` / `restart` / `run` / `run-script` / aliases `rum` / `urn` are leftovers
/// after create/exec/publish/explore: package lifecycle / script servers Discord cannot drive
/// (same forever-server hang class as `python -m http.server` / `git daemon`).
/// `npm x` is the `exec` alias — same bare/`-c`/`--call` hang leftover after npx-call.
/// `npm exec serve` / `vite` / `http-server` / kin are forever-server leftovers after
/// already-blocked `npm start` / `node --run` (same class as `npx serve`).
/// `npm config edit` / `npm c edit` / `npm conf edit` open `$EDITOR` on the npmrc (same
/// editor hang leftover as already-blocked `git config edit` / `npm edit`).
/// `npm docs` / `home` / `bugs` / `repo` open the default browser (same browser hang leftover
/// as already-blocked `git help --web` / `git web--browse` after python-gui-tk — Discord
/// cannot drive a browser tab). Finite `npm fund` (funding tree on stdout) stays allowed.
/// Finite one-shots (`npm install`, `npm view`, `npm init -y`, `npm create -y …`,
/// `npm exec cowsay -- hi`, `npm explore lodash -- ls`, `npm ls`, `npm test`, `npm pack`,
/// `npm config list`, `npm config get <key>`) stay allowed — unless leftover `--watch` /
/// `--watchAll` / `--ui` / `--headed` on those tip carve-outs (`npm test -- --watch` hung
/// after forever-test package rejects already blocked `npx vitest` / `npx tsc --watch`).
/// Distinct from interactive `npx` (no package) — `npm` is its own allowlisted first token.
pub(crate) fn stage_requests_interactive_npm(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("npm") {
        return false;
    }
    // Find the npm subcommand (skip global flags like `--registry=…` before it).
    let mut i = 1usize;
    while i < tokens.len() {
        let t = tokens[i].as_str();
        if t == "--" {
            return false;
        }
        if t.starts_with('-') {
            // Flag before subcommand (`npm --registry=… login`) — keep scanning.
            if matches!(
                t,
                "-C" | "--prefix" | "--userconfig" | "--cache" | "--shell" | "-w" | "--workspace"
            ) && i + 1 < tokens.len()
                && !tokens[i + 1].starts_with('-')
            {
                i += 2;
            } else {
                i += 1;
            }
            continue;
        }
        let sub = t.to_ascii_lowercase();
        if sub == "login" || sub == "adduser" || sub == "add-user" {
            return true;
        }
        // `npm publish` / `unpublish` wait for OTP / registry credentials (or a confirm prompt).
        // Discord cannot type an OTP — reject always; tip finite `npm view` / `npm pack` / `npm ls`.
        if sub == "publish" || sub == "unpublish" {
            return true;
        }
        // `npm edit` always opens the configured editor on a package folder.
        if sub == "edit" {
            return true;
        }
        // `npm explore <pkg>` opens a subshell; `npm explore <pkg> -- <cmd>` runs cmd and exits.
        if sub == "explore" {
            let rest: Vec<&str> = tokens.iter().skip(i + 1).map(|s| s.as_str()).collect();
            if let Some(dash) = rest.iter().position(|&t| t == "--") {
                // `--` with no following command still leaves an empty subshell hang.
                return dash + 1 >= rest.len();
            }
            return true;
        }
        if sub == "init" || sub == "create" {
            // `npm init -y` / `npm create -y …` is finite; bare create/init prompts forever.
            // (`npm create` is the create-<pkg> alias — same prompt hang as bare `npm init`.)
            for rest in tokens.iter().skip(i + 1) {
                if npm_token_is_yes(rest.as_str()) {
                    return false;
                }
            }
            return true;
        }
        // `npm x` is the documented alias for `npm exec` — same interactive / `-c` hang.
        if sub == "exec" || sub == "x" {
            // Bare / flag-only `npm exec` / `npm x` opens the interactive npm script shell.
            return npm_exec_is_interactive(&tokens[i + 1..]);
        }
        // `npm start` / `stop` / `restart` / `run` / `run-script` / aliases `rum` / `urn`
        // never end under Discord (leftover after create/exec/publish/explore + npx-call):
        // package start servers and arbitrary lifecycle scripts. Reject always; tip
        // `npm view` / `npm ls` / `npm pack` / `npm test`.
        if matches!(
            sub.as_str(),
            "start" | "stop" | "restart" | "run" | "run-script" | "rum" | "urn"
        ) {
            return true;
        }
        // `npm config edit` (aliases `c` / `conf`) opens `$EDITOR` on the npmrc — same
        // editor hang leftover as already-blocked `git config edit` / `npm edit` after
        // npm-x-rum-urn. Finite `npm config list` / `get` / `set` / `delete` stay allowed.
        if matches!(sub.as_str(), "config" | "c" | "conf") {
            let rest: Vec<&str> = tokens.iter().skip(i + 1).map(|s| s.as_str()).collect();
            for t in &rest {
                if matches!(*t, "-e" | "--edit") || t.eq_ignore_ascii_case("edit") {
                    return true;
                }
                // First non-flag config action decides; only `edit` hangs.
                if !t.starts_with('-') {
                    break;
                }
            }
            return false;
        }
        // `npm docs` / `home` / `bugs` / `repo` open the default browser — same browser hang
        // leftover as already-blocked `git help --web` / `web--browse` after python-gui-tk.
        // Discord cannot drive a browser tab; tip `npm view` / `npm ls`. Finite `npm fund`
        // (funding tree on stdout) stays allowed.
        if matches!(sub.as_str(), "docs" | "home" | "bugs" | "repo") {
            return true;
        }
        // Any other subcommand (`install`, `view`, `ls`, `test`, …) is treated as finite here —
        // unless leftover `--watch` / `--watchAll` / `--ui` / `--headed` (tip carve-out hole
        // after forever-test package rejects: `npm test -- --watch` still hung Discord).
        return tokens_request_forever_watch_or_ui(&tokens[i + 1..]);
    }
    // Bare `npm` prints help and exits — allow.
    false
}

/// True when `git commit` supplies a non-editor message (`-m` / `-F` / `-C` / long forms).
/// Bare `git commit` / `--amend` without those opens `$EDITOR` and hangs Discord.
fn git_commit_has_non_editor_message<'a, I>(rest: I) -> bool
where
    I: IntoIterator<Item = &'a str>,
{
    for t in rest {
        if t == "-m"
            || t == "--message"
            || t == "-F"
            || t == "--file"
            || t == "-C"
            || t == "--reuse-message"
        {
            return true;
        }
        if t.starts_with("--message=")
            || t.starts_with("--file=")
            || t.starts_with("--reuse-message=")
        {
            return true;
        }
        // Combined short opts: `-am`, `-qm` carry a message (`m`); `-a` alone does not.
        // `-F` / `-C` may appear alone or combined (`-aF`, rare).
        if t.starts_with('-') && !t.starts_with("--") {
            let letters: String = t
                .chars()
                .skip(1)
                .take_while(|c| c.is_ascii_alphabetic())
                .collect();
            if letters.contains('m') || letters.contains('F') || letters.contains('C') {
                return true;
            }
        }
    }
    false
}

/// True when merge / tag supplies a non-editor message (`-m` / `-F` / long forms).
/// Note: cherry-pick / revert `-m` is `--mainline` (parent number), not a message — do not use here.
fn git_message_flag_present<'a, I>(rest: I) -> bool
where
    I: IntoIterator<Item = &'a str>,
{
    for t in rest {
        if t == "-m" || t == "--message" || t == "-F" || t == "--file" {
            return true;
        }
        if t.starts_with("--message=") || t.starts_with("--file=") {
            return true;
        }
        if t.starts_with('-') && !t.starts_with("--") {
            let letters: String = t
                .chars()
                .skip(1)
                .take_while(|c| c.is_ascii_alphabetic())
                .collect();
            if letters.contains('m') || letters.contains('F') {
                return true;
            }
        }
    }
    false
}

/// True when merge / cherry-pick / revert skips the editor (no commit or reuse message).
fn git_skip_editor_or_no_commit<'a, I>(rest: I) -> bool
where
    I: IntoIterator<Item = &'a str>,
{
    for t in rest {
        if t == "--no-edit"
            || t == "-n"
            || t == "--no-commit"
            || t == "--ff-only"
            || t == "--squash"
            || t == "--abort"
            || t == "--quit"
        {
            return true;
        }
    }
    false
}

/// True when `git tag` asks for an annotated / signed tag (editor unless `-m` / `-F`).
fn git_tag_is_annotated<'a, I>(rest: I) -> bool
where
    I: IntoIterator<Item = &'a str>,
{
    for t in rest {
        if t == "-a"
            || t == "--annotate"
            || t == "-s"
            || t == "--sign"
            || t == "-u"
            || t == "--local-user"
        {
            return true;
        }
        if t.starts_with("--local-user=") {
            return true;
        }
        if t.starts_with('-') && !t.starts_with("--") {
            let letters: String = t
                .chars()
                .skip(1)
                .take_while(|c| c.is_ascii_alphabetic())
                .collect();
            if letters.contains('a') || letters.contains('s') || letters.contains('u') {
                return true;
            }
        }
    }
    false
}

/// True when `git` asks for an interactive patch / menu / editor flow Discord cannot drive.
/// `git add -p` / `-i`, `git rebase -i`, and kin dump hunk menus (and hang on a TTY).
/// Bare `git commit` (no `-m` / `-F` / `-C`) opens an editor — same hang class.
/// `git merge` / `cherry-pick` / `revert` / annotated `tag` without `--no-edit` / `-m` also open `$EDITOR`.
/// `git pull` (any form, including `--ff-only` / `--no-edit`) is an unbounded network wait —
/// same leftover hang class as already-blocked `clone` / `fetch` / `push` (the old editor-only
/// carve-out still hung Discord on the remote).
/// `git rebase --continue` / `--reword` / `--edit-todo` open the editor / todo list.
/// `git notes add` / `append` without `-m`/`-F`, `git notes edit`, `git config --edit`, and
/// `git branch --edit-description` also open `$EDITOR` (leftover after pull/rebase guards).
/// `git daemon` is a forever TCP server (same hang class as `python -m http.server`).
/// `git upload-pack` / `receive-pack` / `send-pack` / `fetch-pack` wait forever on pack-protocol stdin.
/// `git http-backend` / `upload-archive` / `cvsserver` are forever protocol helpers (daemon leftover).
/// `git instaweb` starts a local web server that never ends (same forever-server hang class).
/// `git shell` opens a restricted interactive shell Discord cannot drive.
/// `git credential` / `credential-cache` wait on credential-helper stdin or a cache daemon.
/// `git credential-store` / `credential-osxkeychain` / `credential-cache--daemon` are the same
/// hang class (helper stdin or a forever cache daemon).
/// `git send-email` / `imap-send` / `web--browse` open mail / browser flows Discord cannot drive.
/// `git fast-import` waits on stdin forever; `git fsmonitor--daemon` is a forever daemon.
/// `git remote-http` / `remote-https` / `remote-ftp` / `remote-ftps` / `remote-fd` / `remote-ext`
/// and `git http-fetch` / `http-push` talk to remotes / fds and can burn Discord on network waits
/// (leftover after credential-helper / mail / daemon).
/// `git filter-branch` rewrites history with `$FILTER_BRANCH_SQUELCH_WARNING` / editor hooks and
/// can burn Discord for minutes (or hang on prompts).
/// `git gui--askpass` opens a password GUI Discord cannot type into.
/// `git p4` talks to Perforce and can hang on network / auth (same leftover hang class).
/// `git quiltimport` / `fast-export` / `archimport` / `cvsexportcommit` are leftovers after
/// filter-branch / askpass / p4: patch series / stream export / foreign VCS bridges that can
/// hang on missing series files, stdin/stdout pipes, or network checkouts Discord cannot drive.
/// `git request-pull` / `bundle` are leftovers after quilt/fast-export: pull-summary can wait on
/// remote URLs, and bundle create/unbundle can dump huge streams or wait on stdin Discord cannot drive.
/// `git cvsimport` / `svn` are leftovers after request-pull/bundle: foreign VCS bridges that can
/// hang on network checkouts, auth prompts, or long import streams Discord cannot drive.
/// `git maintenance` / `bisect` / `am` are leftovers after cvsimport/svn: background scheduler /
/// interactive bisect / mailbox-or-stdin apply that Discord cannot drive.
/// `git difftool--helper` / `hook` / `for-each-repo` are leftovers after maintenance/bisect/am:
/// GUI helper wait, hook runner wait, or multi-repo command fan-out Discord cannot drive.
/// `git submodule` / `cat-file --batch*` / `hash-object --stdin` / `--stdin-paths` are leftovers
/// after difftool--helper/hook/for-each-repo: nested clone/update waits, or stdin batch/hash
/// pipes Discord cannot drive.
/// `git update-index --stdin` / `check-attr --stdin` / `check-ignore --stdin` / `column` are
/// leftovers after submodule/cat-file/hash-object: stdin index/attr/ignore pipes or column
/// formatter that Discord cannot drive.
/// `git stripspace` / `mktree` / `index-pack` / `unpack-objects` / `apply --cached` (no patch
/// path) are leftovers after update-index/check-attr/check-ignore/column: stdin strip/tree/pack
/// pipes or cached apply-from-stdin Discord cannot drive.
/// `git apply` (any, no patch path) / `pack-objects` / `show-index` / `fmt-merge-msg` /
/// `interpret-trailers` / `commit-tree` (no `-m`/`-F`) / `update-ref --stdin` /
/// `rev-list --stdin` / `name-rev --stdin` / `check-mailmap --stdin` are leftovers after
/// stripspace/mktree/index-pack/unpack/apply-cached: bare apply-from-stdin, pack/show-index
/// stdin, merge-msg/trailer stdin, commit-tree message stdin, or --stdin plumbers Discord
/// cannot drive.
/// `git clone` / `fetch` / `push` / `ls-remote` / `remote update` are leftovers after those
/// stdin plumbers: unbounded network waits Discord cannot drive (distinct from already-blocked
/// `remote-http` helpers). `git pull` (any form, including `--ff-only` / `--no-edit`) is the
/// leftover after that carve-out: still an unbounded network wait Discord cannot drive.
/// `git archive --remote` / `backfill` are leftovers after clone/fetch/push/ls-remote/remote-update:
/// remote archive fetch and partial-clone backfill wait on the network Discord cannot drive.
/// Local `git archive HEAD` stays allowed.
/// `git add -e` / `--edit` and `git commit --edit` / `-e` are leftovers after archive-remote/backfill:
/// they open `$EDITOR` on a patch / message Discord cannot drive (distinct from `-p`/`-i` hunk menus).
/// `git stage` is the `add` synonym — same `-e`/`-p`/`-i` hang hole after add-edit (finite
/// `git stage <path>` stays allowed).
/// `git lfs` / `subtree` are leftovers after add-edit: LFS / subtree network waits Discord cannot
/// drive (distinct from already-blocked `clone`/`fetch`/`push` / `archive --remote` / `backfill`).
/// `git mktag` / `get-tar-commit-id` / `patch-id` / `mailinfo` / `mailsplit` are leftovers after
/// lfs/subtree/stage: tag/tar/patch/mail stdin plumbers Discord cannot drive (EOF-less pipes hang).
/// `git checkout-index --stdin` / `diff-tree --stdin` / `update-index --index-info` /
/// `for-each-ref --stdin` / `commit-graph write` (any form) /
/// `multi-pack-index write|expire|repack` are leftovers after mktag-tar-patch-mail / later
/// refs-range-diff: path-list / tree-diff / index-info / ref-list plumbers plus long
/// commit-graph / multi-pack-index maintenance Discord cannot drive. Finite
/// `git checkout-index -a` / `git diff-tree HEAD` / `git for-each-ref` /
/// `git update-index --refresh` / `git commit-graph verify` / `git multi-pack-index verify`
/// stay allowed.
/// `git sparse-checkout set|add --stdin` / `check-ref-format --stdin` / `replace --edit` /
/// `notes add|append -e` (even with `-m`) are leftovers after checkout-index/graph stdin:
/// sparse pattern / ref-format stdin plumbers and force-editor replace/notes Discord cannot drive.
/// Finite `git sparse-checkout list` / `git check-ref-format refs/heads/main` /
/// `git replace -l` / `git notes add -m "…"` stay allowed.
/// `git merge-tree --stdin` / `show-ref --exclude-existing` / `diff-pairs` /
/// `sh-i18n--envsubst` are leftovers after sparse-checkout/check-ref-format/replace/notes-e:
/// merge-batch / exclude-existing / pair-diff / envsubst stdin plumbers Discord cannot drive
/// (EOF-less pipes hang). Finite `git merge-tree --write-tree a b` / `git show-ref` stay allowed.
/// `git log --stdin` / `whatchanged --stdin` / `show --stdin` / `format-patch --stdin` /
/// `diff --stdin` / `name-rev --annotate-stdin` / `notes copy --stdin` are leftovers after
/// merge-tree/show-ref/diff-pairs/envsubst: rev-list-family / annotate-stdin / notes-copy
/// stdin plumbers Discord cannot drive (EOF-less pipes hang). Finite `git log -n 20` /
/// `git show HEAD` / `git format-patch -1 HEAD` / `git diff HEAD~1 HEAD` / `git name-rev HEAD` /
/// `git notes list` stay allowed.
/// `git notes remove --stdin` / `blame|annotate --contents -` are leftovers after
/// log/show/diff/format-patch/whatchanged/annotate-stdin/notes-copy: notes-remove stdin and
/// blame/annotate contents-from-stdin plumbers Discord cannot drive (EOF-less pipes hang).
/// Finite `git notes remove <object>` / `git blame HEAD -- <file>` / `git annotate <file>` stay
/// allowed.
/// `git bugreport` / `diagnose` are leftovers after notes-remove/blame-contents: bugreport opens
/// `$EDITOR` for the report template and diagnose builds a heavy diagnostics archive Discord
/// cannot drive. Finite `git status` / `git log -n 20` stay allowed.
/// `git remote show` (without `-n`) / `remote prune` / `remote set-head -a|--auto` are leftovers
/// after bugreport/diagnose: they query remotes on the network Discord cannot drive (distinct
/// from already-blocked `remote update` / `ls-remote` / `fetch`). Finite `git remote -v` /
/// `git remote show -n <name>` / `git remote get-url` / `git remote set-head <name> <branch>`
/// stay allowed.
/// `gitk` / `git help --web` / `help -w` are leftovers after remote-show/prune/set-head-auto:
/// Tk GUI and browser-help that slipped past already-blocked `gui` / `citool` / `web--browse`.
/// `git ls-files --stdin` / `rev-parse --stdin` / `grep -O|--open-files-in-pager` are leftovers
/// after gitk/help-web: path/rev stdin plumbers and pager-open that slipped past the other
/// `--stdin` / browser guards. Finite `git ls-files` / `git rev-parse HEAD` / `git grep pattern`
/// / `git help status` / `git help daemon` stay allowed.
/// `git config edit` / `notes merge` are leftovers after ls-files/rev-parse/grep-O: the modern
/// `config edit` subcommand opens `$EDITOR` (slipped past `--edit`/`-e`), and `notes merge`
/// drops into a manual conflict worktree Discord cannot drive. Finite `git config --get` /
/// `git config list` / `git notes list` / `git notes add -m` stay allowed.
/// `git submodule--helper` is leftover after config-edit/notes-merge: the internal submodule
/// plumbing that slipped past already-blocked `submodule` (same helper-bypass class as
/// `difftool--helper`). Finite `git status` / `git log` stay allowed.
/// `git merge-index` / `merge-one-file` are leftovers after submodule--helper: merge-program
/// plumbing that invokes an external merge driver / per-path merge helper Discord cannot drive
/// (distinct from already-blocked `mergetool` / `merge-tree --stdin`). Finite
/// `git merge --no-edit` stays allowed.
/// `git merge-file` / `merge-recursive` / `merge-octopus` / `merge-ours` / `merge-resolve` /
/// `merge-subtree` are leftovers after merge-index/merge-one-file: 3-way file merge + merge
/// strategy backends Discord cannot drive (conflicted trees / recursive merges; distinct from
/// already-blocked `mergetool` / `merge-tree --stdin` / `merge-index` / `merge-one-file`). Finite
/// `git merge --no-edit` / `git status` / `git log` stay allowed.
/// `git merge-recursive-ours` / `merge-recursive-theirs` are leftovers after merge-file/strategy:
/// named recursive-strategy variants that slipped past already-blocked `merge-recursive` /
/// `merge-ours` (same conflicted-tree hang class).
/// `git worktree` / `replay` are leftovers after merge-recursive-ours/theirs: linked worktree
/// add/remove/lock waits and experimental history-replay Discord cannot drive (distinct from
/// already-blocked `submodule` / `filter-branch` / merge strategy backends).
/// `git gc` / `repack` / `prune-packed` are leftovers after worktree/replay: long pack/GC
/// maintenance that slipped past already-blocked `maintenance` (Discord cannot drive multi-minute
/// rewrite / prune). Finite `git count-objects` / `git status` / `git log` stay allowed.
/// `git prune` / `fsck` / `verify-pack` are leftovers after gc/repack/prune-packed: loose-object
/// prune walks, full connectivity checks, and thorough pack verification Discord cannot drive
/// (distinct from already-blocked `gc` / `repack` / `prune-packed` / `index-pack` / `pack-objects`).
/// `git pack-redundant` / `fsck-objects` / `verify-commit` / `verify-tag` are leftovers after
/// prune/fsck/verify-pack: pack-redundancy walks, the obsolete `fsck` alias that slipped past
/// already-blocked `fsck`, and GPG signature verification that can hang on pinentry Discord
/// cannot drive.
/// `git pack-refs` / `update-server-info` / `scalar` are leftovers after pack-redundant /
/// fsck-objects / verify-commit / verify-tag: refs packing, dumb-HTTP server-info rewrites, and
/// Microsoft large-repo enroll/maintenance that slipped past already-blocked `maintenance` /
/// pack walks Discord cannot drive.
/// `git refs` / `range-diff` / `reflog expire|delete` are leftovers after pack-refs /
/// update-server-info / scalar: low-level refs migrate/verify, expensive dual-range history
/// walks, and long reflog rewrites Discord cannot drive. Finite `git reflog` / `git reflog -n 20`
/// / `git count-objects` / `git status` / `git log` stay allowed.
/// `git commit-graph write` / `multi-pack-index write|expire|repack` are leftovers after
/// refs/range-diff/reflog expire-delete: long commit-graph rewrites and multi-pack-index
/// maintenance that slipped past already-blocked `gc` / `repack` / `pack-refs` (and past the
/// narrower `--stdin-commits` / `--stdin-packs` rejects). Finite `git commit-graph verify` /
/// `git multi-pack-index verify` stay allowed.
/// `git notes prune` / `shortlog` (no revision-range) are leftovers after commit-graph /
/// multi-pack-index: notes unreachable-object walks (slipped past already-blocked `prune` /
/// `notes merge`), and shortlog's stdin summary mode (EOF-less pipe hang; with null stdin it
/// silently returns empty instead of HEAD). Finite `git notes list` / `git notes get-ref` /
/// `git shortlog -sn HEAD` stay allowed.
/// `git pull` (any form) is leftover after notes-prune/shortlog + earlier clone/fetch/push:
/// the `--ff-only` / `--no-edit` editor carve-out still did unbounded remote waits Discord
/// cannot drive (same network hang class as already-blocked `fetch` / `push`).
/// `git filter-repo` / `credential-manager` / `credential-manager-core` are leftovers after
/// pull-network + already-blocked `filter-branch` / credential helpers: modern history-rewrite
/// and GCM OAuth/GUI auth Discord cannot drive.
/// Finite `git add <path>` / `git commit -m` stay allowed.
/// `git difftool` / `mergetool` / `gui` / `citool` / `gitk` open GUIs Discord cannot drive.
/// Finite one-shots (`git status`, `git log`, `git add file`, `git stage file`, `git commit -m`,
/// `git tag v1`, `git rebase HEAD~1`, `git notes add -m`, `git config --get`, `git remote -v`,
/// `git cat-file -t HEAD`, `git hash-object file`, `git update-index --refresh`,
/// `git check-attr attr -- path`, `git check-ignore path`, `git apply file.patch`,
/// `git commit-tree <tree> -m msg`, `git rev-list HEAD`, `git remote -v`, `git archive HEAD`)
/// stay allowed.
/// Distinct from interactive `npm` / REPL — `git` is its own allowlisted first token.
pub(crate) fn stage_requests_interactive_git(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("git") {
        return false;
    }
    // Find the git subcommand (skip global flags like `-C` / `--git-dir` before it).
    let mut i = 1usize;
    while i < tokens.len() {
        let t = tokens[i].as_str();
        if t == "--" {
            return false;
        }
        if t.starts_with('-') {
            // Flag before subcommand (`git -C ~/repo add -p`) — keep scanning.
            if matches!(
                t,
                "-C" | "--git-dir"
                    | "--work-tree"
                    | "--namespace"
                    | "-c"
                    | "--config-env"
            ) && i + 1 < tokens.len()
                && !tokens[i + 1].starts_with('-')
            {
                i += 2;
            } else if t.starts_with("--git-dir=")
                || t.starts_with("--work-tree=")
                || t.starts_with("--namespace=")
                || t.starts_with("-c")
                || t.starts_with("--config-env=")
            {
                i += 1;
            } else {
                i += 1;
            }
            continue;
        }
        let sub = t.to_ascii_lowercase();
        let rest_iter = || tokens.iter().skip(i + 1).map(|s| s.as_str());
        // Interactive rebase / continue / reword / edit-todo open an editor or todo list.
        // Plain `git rebase HEAD~1` (no those flags) stays finite when it can fast-forward.
        if sub == "rebase" {
            for rest in tokens.iter().skip(i + 1) {
                let r = rest.as_str();
                if r == "-i"
                    || r == "--interactive"
                    || r == "--continue"
                    || r == "--reword"
                    || r == "--edit-todo"
                {
                    return true;
                }
                if r.starts_with('-') && !r.starts_with("--") {
                    let letters: String = r
                        .chars()
                        .skip(1)
                        .take_while(|c| c.is_ascii_alphabetic())
                        .collect();
                    if letters.contains('i') {
                        return true;
                    }
                }
            }
            return false;
        }
        // `git pull` (any form) waits on the remote forever (leftover after clone/fetch/push /
        // notes-prune/shortlog): the old `--ff-only` / `--no-edit` carve-out only skipped
        // $EDITOR — network wait still hung Discord. Reject always; tip `git status` /
        // `git log -n 20` / `git remote -v` / `git help daemon`.
        if sub == "pull" {
            return true;
        }
        // Commit without a non-editor message opens $EDITOR (hang); -p/-i still patch menus.
        // `--edit` / `-e` forces the editor even when `-m`/`-F`/`-C` is present (leftover after
        // archive-remote/backfill — same editor hang class as `git add -e`).
        if sub == "commit" {
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if r == "-p"
                    || r == "--patch"
                    || r == "-i"
                    || r == "--interactive"
                    || r == "-e"
                    || r == "--edit"
                {
                    return true;
                }
                if r.starts_with('-') && !r.starts_with("--") {
                    let letters: String = r
                        .chars()
                        .skip(1)
                        .take_while(|c| c.is_ascii_alphabetic())
                        .collect();
                    if letters.contains('p') || letters.contains('i') || letters.contains('e') {
                        return true;
                    }
                }
            }
            return !git_commit_has_non_editor_message(rest_iter());
        }
        // Merge opens $EDITOR for the merge message unless skipped / messaged / no-commit.
        // `merge --continue` always wants an editor for the leftover merge.
        if sub == "merge" {
            for r in tokens.iter().skip(i + 1) {
                if r.as_str() == "--continue" {
                    return true;
                }
            }
            if git_skip_editor_or_no_commit(rest_iter()) || git_message_flag_present(rest_iter()) {
                return false;
            }
            // Bare `git merge` prints help / usage and exits — allow.
            // A merge with a revision operand (or only flags that still commit) opens editor.
            let has_rev = tokens.iter().skip(i + 1).any(|s| !s.starts_with('-'));
            return has_rev;
        }
        // cherry-pick / revert: default opens editor; `--no-edit` / `-n` stay finite.
        // `-m` here is --mainline (parent), not a message — never treat as skip.
        if sub == "cherry-pick" || sub == "revert" {
            for r in tokens.iter().skip(i + 1) {
                if r.as_str() == "--continue" {
                    return true;
                }
            }
            if git_skip_editor_or_no_commit(rest_iter()) {
                return false;
            }
            let has_rev = tokens.iter().skip(i + 1).any(|s| !s.starts_with('-'));
            return has_rev;
        }
        // Annotated / signed tag without `-m` / `-F` opens $EDITOR.
        if sub == "tag" {
            if !git_tag_is_annotated(rest_iter()) {
                return false;
            }
            return !git_message_flag_present(rest_iter());
        }
        // `git notes add` / `append` without `-m`/`-F` open $EDITOR; `edit` always does.
        // `-e` / `--edit` forces the editor even when `-m`/`-F` is present (leftover after
        // checkout-index/graph stdin plumbers — same force-editor hang as `git commit -e`).
        // `git notes copy --stdin` waits on object-id stdin forever (leftover after
        // merge-tree/show-ref/diff-pairs/envsubst — same stdin plumber class as log --stdin).
        // `git notes remove --stdin` waits on object-id stdin forever (leftover after
        // log/show/diff/format-patch/whatchanged/annotate-stdin/notes-copy — same class).
        // `git notes merge` drops into a manual conflict worktree Discord cannot drive
        // (leftover after ls-files/rev-parse/grep-O).
        // `git notes prune` walks notes for unreachable objects (leftover after
        // commit-graph/multi-pack-index — slipped past already-blocked `prune` / `notes merge`).
        if sub == "notes" {
            let mut note_sub: Option<&str> = None;
            let mut after_note_sub = false;
            let mut msg = false;
            let mut force_edit = false;
            let mut stdin = false;
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if !after_note_sub {
                    if r.starts_with('-') {
                        continue;
                    }
                    note_sub = Some(r);
                    after_note_sub = true;
                    continue;
                }
                if r == "-e" || r == "--edit" {
                    force_edit = true;
                } else if r == "--stdin" {
                    stdin = true;
                } else if r == "-m"
                    || r == "--message"
                    || r == "-F"
                    || r == "--file"
                    || r.starts_with("--message=")
                    || r.starts_with("--file=")
                {
                    msg = true;
                } else if r.starts_with('-') && !r.starts_with("--") {
                    let letters: String = r
                        .chars()
                        .skip(1)
                        .take_while(|c| c.is_ascii_alphabetic())
                        .collect();
                    if letters.contains('e') {
                        force_edit = true;
                    }
                    if letters.contains('m') || letters.contains('F') {
                        msg = true;
                    }
                }
            }
            return match note_sub.map(|s| s.to_ascii_lowercase()).as_deref() {
                Some("edit") | Some("merge") | Some("prune") => true,
                Some("add") | Some("append") => force_edit || !msg,
                Some("copy") | Some("remove") => stdin,
                _ => false,
            };
        }
        // `git shortlog` without a revision-range reads log summary from stdin (leftover after
        // commit-graph/multi-pack-index / log --stdin family): EOF-less pipes hang; with
        // RUN_CMD's null stdin it silently returns empty instead of HEAD. Finite
        // `git shortlog -sn HEAD` / `git shortlog main` stay allowed.
        if sub == "shortlog" {
            let rest: Vec<&str> = tokens.iter().skip(i + 1).map(|s| s.as_str()).collect();
            let mut saw_rev = false;
            for r in &rest {
                let r = *r;
                if r == "--" {
                    break;
                }
                if r.starts_with('-') {
                    continue;
                }
                saw_rev = true;
                break;
            }
            return !saw_rev;
        }
        // `git config --edit` / `-e` / modern `config edit` subcommand open $EDITOR
        // (`edit` slipped past the flag-only guard after ls-files/rev-parse/grep-O).
        // Finite `--get` / `list` / `get` stay allowed (`git config get edit` is a key name).
        if sub == "config" {
            let mut after_sub = false;
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if !after_sub {
                    if r.starts_with('-') {
                        if r == "-e" || r == "--edit" {
                            return true;
                        }
                        if r.starts_with('-') && !r.starts_with("--") {
                            let letters: String = r
                                .chars()
                                .skip(1)
                                .take_while(|c| c.is_ascii_alphabetic())
                                .collect();
                            if letters.contains('e') {
                                return true;
                            }
                        }
                        continue;
                    }
                    // First non-flag token: modern subcommand (`edit` / `get` / `list` / …).
                    after_sub = true;
                    if r.eq_ignore_ascii_case("edit") {
                        return true;
                    }
                    continue;
                }
                if r == "-e" || r == "--edit" {
                    return true;
                }
                if r.starts_with('-') && !r.starts_with("--") {
                    let letters: String = r
                        .chars()
                        .skip(1)
                        .take_while(|c| c.is_ascii_alphabetic())
                        .collect();
                    if letters.contains('e') {
                        return true;
                    }
                }
            }
            return false;
        }
        // `git branch --edit-description` opens $EDITOR for the branch description.
        if sub == "branch" {
            for r in tokens.iter().skip(i + 1) {
                if r.as_str() == "--edit-description" {
                    return true;
                }
            }
            return false;
        }
        // `git daemon` is a forever TCP server (same hang class as `python -m http.server`).
        // `--help` / `-h` still exit, but Discord has no use for a local git protocol daemon —
        // reject always; tip `git help daemon` / finite `git status` / `git log`.
        if sub == "daemon" {
            return true;
        }
        // Pack-protocol / CGI / archive helpers wait on stdin forever (same hang class as `git daemon`).
        // `git instaweb` starts a local HTTP viewer that never ends.
        // `git shell` is a restricted interactive shell (Discord cannot type into it).
        // `git credential` / `credential-cache` wait on helper protocol stdin or a cache daemon.
        // `git credential-store` / `credential-osxkeychain` / `credential-cache--daemon` are leftovers
        // of the same helper/daemon hang class.
        // `git send-email` / `imap-send` / `web--browse` open mail / browser Discord cannot drive.
        // `git fast-import` waits on stdin forever; `git fsmonitor--daemon` never exits.
        // `git remote-http` / `remote-https` / `remote-ftp` / `remote-ftps` / `remote-fd` /
        // `remote-ext` and `http-fetch` / `http-push` burn Discord on remote / fd / network waits.
        // `git filter-branch` / `gui--askpass` / `p4` are leftovers after remote-http: history
        // rewrite / password GUI / Perforce bridge Discord cannot drive.
        // `git quiltimport` / `fast-export` / `archimport` / `cvsexportcommit` are leftovers after
        // filter-branch / askpass / p4: quilt series / stream export / Arch / CVS bridges.
        // `git request-pull` / `bundle` are leftovers after quilt/fast-export: remote pull-summary
        // waits and huge/stdin bundle streams Discord cannot drive.
        // `git cvsimport` / `svn` are leftovers after request-pull/bundle: CVS/SVN bridges hang on
        // network / auth / long import streams Discord cannot drive.
        // `git maintenance` / `bisect` / `am` are leftovers after cvsimport/svn: background
        // scheduler / interactive bisect / mailbox-or-stdin apply Discord cannot drive.
        // `git difftool--helper` / `hook` / `for-each-repo` are leftovers after
        // maintenance/bisect/am: GUI helper wait, hook runner wait, or multi-repo fan-out.
        // `git submodule` is leftover after those: nested clone/update/network waits Discord
        // cannot drive.
        // `git submodule--helper` is leftover after config-edit/notes-merge: internal submodule
        // plumbing that slipped past already-blocked `submodule` (same helper-bypass class as
        // `difftool--helper`).
        // `git merge-index` / `merge-one-file` are leftovers after submodule--helper: merge-program
        // plumbing that invokes an external merge driver / per-path merge helper Discord cannot
        // drive (distinct from already-blocked `mergetool` / `merge-tree --stdin`).
        // `git merge-file` / `merge-recursive` / `merge-octopus` / `merge-ours` / `merge-resolve` /
        // `merge-subtree` are leftovers after merge-index/merge-one-file: 3-way file merge + merge
        // strategy backends Discord cannot drive (conflicted trees / recursive merges).
        // `git merge-recursive-ours` / `merge-recursive-theirs` are leftovers after
        // merge-file/strategy: named recursive-strategy variants that slipped past already-blocked
        // `merge-recursive` / `merge-ours` (same conflicted-tree hang class).
        // `git worktree` / `replay` are leftovers after merge-recursive-ours/theirs: linked
        // worktree add/remove/lock waits and experimental history-replay Discord cannot drive
        // (distinct from already-blocked `submodule` / `filter-branch` / merge strategy backends).
        // `git gc` / `repack` / `prune-packed` are leftovers after worktree/replay: long pack/GC
        // maintenance that slipped past already-blocked `maintenance` (Discord cannot drive).
        // `git prune` / `fsck` / `verify-pack` are leftovers after gc/repack/prune-packed:
        // loose-object prune walks, full connectivity checks, and thorough pack verification
        // Discord cannot drive (distinct from already-blocked `gc` / `repack` / `prune-packed` /
        // `index-pack` / `pack-objects`).
        // `git pack-redundant` / `fsck-objects` / `verify-commit` / `verify-tag` are leftovers
        // after prune/fsck/verify-pack: pack-redundancy walks, the obsolete `fsck` alias that
        // slipped past already-blocked `fsck`, and GPG signature verification that can hang on
        // pinentry Discord cannot drive.
        // `git pack-refs` / `update-server-info` / `scalar` are leftovers after pack-redundant /
        // fsck-objects / verify-commit / verify-tag: refs packing, dumb-HTTP server-info rewrites,
        // and Microsoft large-repo enroll/maintenance that slipped past already-blocked
        // `maintenance` / pack walks Discord cannot drive.
        // `git refs` / `range-diff` are leftovers after pack-refs / update-server-info / scalar:
        // low-level refs migrate/verify and expensive dual-range history walks Discord cannot
        // drive (`reflog expire|delete` is handled in the `reflog` branch below).
        // `git commit-graph write` / `multi-pack-index write|expire|repack` are leftovers after
        // refs/range-diff/reflog expire-delete (handled in their branches below — not the
        // always-reject list): long graph/pack-index maintenance Discord cannot drive.
        // `git notes prune` / `shortlog` (no revision-range) are leftovers after
        // commit-graph/multi-pack-index (handled in the `notes` / `shortlog` branches above):
        // notes unreachable-object walks and shortlog stdin summary mode Discord cannot drive.
        // `git pull` (any form) is leftover after notes-prune/shortlog + clone/fetch/push
        // (handled in the `pull` branch above): the `--ff-only` / `--no-edit` carve-out still
        // did unbounded remote waits Discord cannot drive.
        // `git filter-repo` / `credential-manager` / `credential-manager-core` are leftovers
        // after pull-network + already-blocked `filter-branch` / credential helpers: modern
        // history-rewrite and GCM OAuth/GUI auth Discord cannot drive.
        // `git column` is leftover after submodule/cat-file/hash-object: column formatter that
        // often waits on stdin Discord cannot drive.
        // `git stripspace` / `mktree` / `index-pack` / `unpack-objects` are leftovers after
        // update-index/check-attr/check-ignore/column: stdin strip/tree/pack pipes Discord
        // cannot drive.
        // `git pack-objects` / `show-index` / `fmt-merge-msg` / `interpret-trailers` are
        // leftovers after stripspace/mktree/index-pack/unpack/apply-cached: pack/show-index
        // stdin or merge-msg/trailer stdin Discord cannot drive.
        // `git clone` / `fetch` / `push` / `ls-remote` are leftovers after those stdin plumbers:
        // unbounded network waits Discord cannot drive (distinct from `remote-http` helpers).
        // `git backfill` is leftover after clone/fetch/push/ls-remote/remote-update: partial-clone
        // network backfill Discord cannot drive.
        // `git lfs` / `subtree` are leftovers after add-edit: LFS / subtree network waits Discord
        // cannot drive (distinct from clone/fetch/push / archive --remote / backfill).
        // `git mktag` / `get-tar-commit-id` / `patch-id` / `mailinfo` / `mailsplit` are leftovers
        // after lfs/subtree/stage: tag/tar/patch/mail stdin plumbers Discord cannot drive.
        // `git bugreport` / `diagnose` are leftovers after notes-remove/blame-contents: bugreport
        // opens `$EDITOR` for the report template; diagnose builds a heavy diagnostics archive
        // Discord cannot drive.
        // `git remote show` (no `-n`) / `prune` / `set-head -a|--auto` are leftovers after
        // bugreport/diagnose: remote-query network waits Discord cannot drive (handled in the
        // `remote` branch below — not the always-reject list).
        // `gitk` is leftover after remote-show/prune/set-head-auto: Tk GUI that slipped past
        // `gui` / `citool` (handled here; `help --web`/`-w` is in the `help` branch below).
        // `git ls-files --stdin` / `rev-parse --stdin` / `grep -O` are leftovers after
        // gitk/help-web (handled in their branches below — not the always-reject list).
        // `git difftool` / `mergetool` / `gui` / `citool` / `gitk` open GUIs Discord cannot drive.
        // Reject always; tip `git help upload-pack` / finite `git status` / `git log`.
        if matches!(
            sub.as_str(),
            "upload-pack"
                | "receive-pack"
                | "send-pack"
                | "fetch-pack"
                | "http-backend"
                | "upload-archive"
                | "cvsserver"
                | "instaweb"
                | "shell"
                | "credential"
                | "credential-cache"
                | "credential-cache--daemon"
                | "credential-store"
                | "credential-osxkeychain"
                | "credential-manager"
                | "credential-manager-core"
                | "filter-repo"
                | "send-email"
                | "imap-send"
                | "web--browse"
                | "fast-import"
                | "fsmonitor--daemon"
                | "remote-http"
                | "remote-https"
                | "remote-ftp"
                | "remote-ftps"
                | "remote-fd"
                | "remote-ext"
                | "http-fetch"
                | "http-push"
                | "filter-branch"
                | "gui--askpass"
                | "p4"
                | "quiltimport"
                | "fast-export"
                | "archimport"
                | "cvsexportcommit"
                | "request-pull"
                | "bundle"
                | "cvsimport"
                | "svn"
                | "maintenance"
                | "bisect"
                | "am"
                | "difftool--helper"
                | "hook"
                | "for-each-repo"
                | "submodule"
                | "submodule--helper"
                | "merge-index"
                | "merge-one-file"
                | "merge-file"
                | "merge-recursive"
                | "merge-recursive-ours"
                | "merge-recursive-theirs"
                | "merge-octopus"
                | "merge-ours"
                | "merge-resolve"
                | "merge-subtree"
                | "worktree"
                | "replay"
                | "gc"
                | "repack"
                | "prune-packed"
                | "prune"
                | "fsck"
                | "verify-pack"
                | "pack-redundant"
                | "fsck-objects"
                | "verify-commit"
                | "verify-tag"
                | "pack-refs"
                | "update-server-info"
                | "scalar"
                | "refs"
                | "range-diff"
                | "column"
                | "stripspace"
                | "mktree"
                | "index-pack"
                | "unpack-objects"
                | "pack-objects"
                | "show-index"
                | "fmt-merge-msg"
                | "interpret-trailers"
                | "clone"
                | "fetch"
                | "push"
                | "ls-remote"
                | "backfill"
                | "lfs"
                | "subtree"
                | "mktag"
                | "get-tar-commit-id"
                | "patch-id"
                | "mailinfo"
                | "mailsplit"
                | "bugreport"
                | "diagnose"
                | "difftool"
                | "mergetool"
                | "gui"
                | "citool"
                | "gitk"
        ) {
            return true;
        }
        // `git reflog expire` / `delete` are leftovers after pack-refs / update-server-info /
        // scalar: long reflog rewrites Discord cannot drive. Finite `git reflog` /
        // `git reflog show` / `git reflog -n 20` stay allowed.
        if sub == "reflog" {
            let rest: Vec<&str> = tokens.iter().skip(i + 1).map(|s| s.as_str()).collect();
            let mut reflog_sub: Option<&str> = None;
            for r in &rest {
                let r = *r;
                if r.starts_with('-') {
                    // `git reflog -n 20` / `git reflog --date=iso` — flags before optional
                    // subcommand; show stays the default and is finite.
                    continue;
                }
                reflog_sub = Some(r);
                break;
            }
            return match reflog_sub.map(|s| s.to_ascii_lowercase()).as_deref() {
                Some("expire") | Some("delete") => true,
                _ => false,
            };
        }
        // `git help --web` / `-w` opens a browser (leftover after remote-show: same browser class
        // as already-blocked `web--browse`). Finite `git help status` / `git help daemon` stay.
        if sub == "help" {
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if r == "-w" || r == "--web" {
                    return true;
                }
                if r.starts_with('-') && !r.starts_with("--") {
                    let letters: String = r
                        .chars()
                        .skip(1)
                        .take_while(|c| c.is_ascii_alphabetic())
                        .collect();
                    if letters.contains('w') {
                        return true;
                    }
                }
            }
            return false;
        }
        // `git checkout-index --stdin` / `diff-tree --stdin` / `for-each-ref --stdin` wait on
        // stdin forever (leftover after mktag-tar-patch-mail: path-list / tree-diff / ref-list
        // plumbers). Finite `git checkout-index -a` / `git diff-tree HEAD` / `git for-each-ref`
        // stay allowed.
        if matches!(
            sub.as_str(),
            "checkout-index" | "diff-tree" | "for-each-ref"
        ) {
            for r in tokens.iter().skip(i + 1) {
                if r.as_str() == "--stdin" {
                    return true;
                }
            }
            return false;
        }
        // `git commit-graph write` (any form, including --stdin-commits) and
        // `multi-pack-index write|expire|repack` are leftovers after refs/range-diff/reflog
        // expire-delete: long commit-graph rewrites and multi-pack-index maintenance that
        // slipped past already-blocked `gc` / `repack` / `pack-refs` Discord cannot drive.
        // Finite `git commit-graph verify` / `git multi-pack-index verify` stay allowed.
        if sub == "commit-graph" {
            let rest: Vec<&str> = tokens.iter().skip(i + 1).map(|s| s.as_str()).collect();
            return rest.iter().any(|r| r.eq_ignore_ascii_case("write"));
        }
        if sub == "multi-pack-index" {
            let rest: Vec<&str> = tokens.iter().skip(i + 1).map(|s| s.as_str()).collect();
            return rest.iter().any(|r| {
                r.eq_ignore_ascii_case("write")
                    || r.eq_ignore_ascii_case("expire")
                    || r.eq_ignore_ascii_case("repack")
            });
        }
        // `git sparse-checkout set|add --stdin` waits on pattern stdin forever (leftover after
        // checkout-index/graph stdin plumbers). Finite `list` / `set <path>` / `add <path>` stay.
        if sub == "sparse-checkout" {
            let rest: Vec<&str> = tokens.iter().skip(i + 1).map(|s| s.as_str()).collect();
            let set_or_add = rest.iter().any(|r| {
                r.eq_ignore_ascii_case("set") || r.eq_ignore_ascii_case("add")
            });
            let stdin = rest.iter().any(|r| *r == "--stdin");
            if set_or_add && stdin {
                return true;
            }
            return false;
        }
        // `git check-ref-format --stdin` waits on ref-name stdin forever (same leftover class).
        // Finite `git check-ref-format refs/heads/main` stays allowed.
        if sub == "check-ref-format" {
            for r in tokens.iter().skip(i + 1) {
                if r.as_str() == "--stdin" {
                    return true;
                }
            }
            return false;
        }
        // `git replace --edit` / `-e` opens $EDITOR on the object (same leftover force-editor
        // class as `commit -e` / `notes add -e`). Finite `git replace -l` stays allowed.
        if sub == "replace" {
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if r == "-e" || r == "--edit" {
                    return true;
                }
                if r.starts_with('-') && !r.starts_with("--") {
                    let letters: String = r
                        .chars()
                        .skip(1)
                        .take_while(|c| c.is_ascii_alphabetic())
                        .collect();
                    if letters.contains('e') {
                        return true;
                    }
                }
            }
            return false;
        }
        // `git merge-tree --stdin` waits on merge-spec stdin forever (leftover after
        // sparse-checkout/check-ref-format/replace/notes-e). Finite
        // `git merge-tree --write-tree a b` stays allowed.
        if sub == "merge-tree" {
            for r in tokens.iter().skip(i + 1) {
                if r.as_str() == "--stdin" {
                    return true;
                }
            }
            return false;
        }
        // `git show-ref --exclude-existing` reads refs from stdin forever (same leftover class).
        // Finite `git show-ref` / `git show-ref --heads` stay allowed.
        if sub == "show-ref" {
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if r == "--exclude-existing" || r.starts_with("--exclude-existing=") {
                    return true;
                }
            }
            return false;
        }
        // `git diff-pairs` / `sh-i18n--envsubst` always wait on stdin (pair-diff / envsubst
        // plumbers Discord cannot drive). Reject always; tip finite `git show-ref` / `git status`.
        if matches!(sub.as_str(), "diff-pairs" | "sh-i18n--envsubst") {
            return true;
        }
        // `git log --stdin` / `whatchanged --stdin` / `show --stdin` / `format-patch --stdin` /
        // `diff --stdin` wait on rev-list stdin forever (leftover after merge-tree/show-ref/
        // diff-pairs/envsubst). Finite `git log -n 20` / `git show HEAD` /
        // `git format-patch -1 HEAD` / `git diff HEAD~1 HEAD` stay allowed.
        if matches!(
            sub.as_str(),
            "log" | "whatchanged" | "show" | "format-patch" | "diff"
        ) {
            for r in tokens.iter().skip(i + 1) {
                if r.as_str() == "--stdin" {
                    return true;
                }
            }
            return false;
        }
        // `git archive --remote` / `--remote=<url>` waits on a remote forever (network leftover
        // after clone/fetch/push/ls-remote/remote-update). Local `git archive HEAD` stays allowed.
        if sub == "archive" {
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if r == "--remote" || r.starts_with("--remote=") {
                    return true;
                }
            }
            return false;
        }
        // `git remote update` waits on remotes forever (same network hang class as clone/fetch).
        // `git remote show` without `-n` / `prune` / `set-head -a|--auto` are leftovers after
        // bugreport/diagnose: they query remotes on the network Discord cannot drive.
        // Finite `git remote -v` / `git remote show -n <name>` / `git remote get-url` /
        // `git remote set-head <name> <branch>` / `set-head -d` stay allowed.
        if sub == "remote" {
            let rest: Vec<&str> = tokens.iter().skip(i + 1).map(|s| s.as_str()).collect();
            let mut remote_sub: Option<&str> = None;
            let mut after_sub = false;
            let mut show_no_query = false;
            let mut set_head_auto = false;
            for r in &rest {
                let r = *r;
                if !after_sub {
                    if r.starts_with('-') {
                        // `git remote -v show …` — verbose flag before subcommand.
                        continue;
                    }
                    remote_sub = Some(r);
                    after_sub = true;
                    continue;
                }
                if r == "-n" {
                    // `show -n` = do not query remotes. (`prune -n` is dry-run but still
                    // contacts the remote — prune stays rejected regardless.)
                    show_no_query = true;
                } else if r == "-a" || r == "--auto" {
                    set_head_auto = true;
                } else if r.starts_with('-') && !r.starts_with("--") {
                    let letters: String = r
                        .chars()
                        .skip(1)
                        .take_while(|c| c.is_ascii_alphabetic())
                        .collect();
                    if letters.contains('n') {
                        show_no_query = true;
                    }
                    if letters.contains('a') {
                        set_head_auto = true;
                    }
                }
            }
            return match remote_sub.map(|s| s.to_ascii_lowercase()).as_deref() {
                Some("update") | Some("prune") => true,
                Some("show") => !show_no_query,
                Some("set-head") => set_head_auto,
                _ => false,
            };
        }
        // `git cat-file --batch` / `--batch-check` / `--batch-command` wait on stdin forever
        // (leftover after difftool--helper/hook/for-each-repo). Finite `-t` / `-p` stay allowed.
        if sub == "cat-file" {
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if r == "--batch"
                    || r == "--batch-check"
                    || r == "--batch-command"
                    || r.starts_with("--batch=")
                    || r.starts_with("--batch-check=")
                    || r.starts_with("--batch-command=")
                {
                    return true;
                }
            }
            return false;
        }
        // `git hash-object --stdin` / `--stdin-paths` wait on stdin forever (same leftover).
        // Finite `git hash-object file` stays allowed.
        if sub == "hash-object" {
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if r == "--stdin" || r == "--stdin-paths" {
                    return true;
                }
            }
            return false;
        }
        // `git update-index --stdin` / `--index-info` / `check-attr --stdin` /
        // `check-ignore --stdin` wait on stdin forever (leftover after submodule/cat-file/
        // hash-object; `--index-info` is the mktag-era hole beside `--stdin`). Finite path
        // forms stay allowed (`update-index --refresh`, `check-attr attr -- path`,
        // `check-ignore path`).
        if matches!(sub.as_str(), "update-index" | "check-attr" | "check-ignore") {
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if r == "--stdin" || (sub == "update-index" && r == "--index-info") {
                    return true;
                }
            }
            return false;
        }
        // `git apply` with no patch path waits on stdin forever (leftover after
        // stripspace/mktree/index-pack/unpack/apply-cached — covers bare apply and
        // `--cached` / `--reverse` forms). Finite `git apply file.patch` stays allowed.
        if sub == "apply" {
            let rest: Vec<&str> = tokens.iter().skip(i + 1).map(|s| s.as_str()).collect();
            let has_patch_path = rest.iter().any(|r| {
                let r = *r;
                !r.starts_with('-') && r != "--"
            });
            if !has_patch_path {
                return true;
            }
            return false;
        }
        // `git commit-tree` without `-m`/`-F` waits on commit-message stdin forever
        // (same leftover class). Finite `git commit-tree <tree> -m msg` stays allowed.
        if sub == "commit-tree" {
            return !git_message_flag_present(rest_iter());
        }
        // `git update-ref --stdin` / `rev-list --stdin` / `name-rev --stdin` /
        // `name-rev --annotate-stdin` / `check-mailmap --stdin` wait on stdin forever
        // (same leftover class; `--annotate-stdin` is the name-rev hole after merge-tree).
        // Finite path/rev forms stay allowed (`git rev-list HEAD`, `git name-rev HEAD`,
        // `git update-ref ref sha`).
        if matches!(
            sub.as_str(),
            "update-ref" | "rev-list" | "name-rev" | "check-mailmap"
        ) {
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if r == "--stdin"
                    || (sub == "name-rev"
                        && (r == "--annotate-stdin" || r.starts_with("--annotate-stdin=")))
                {
                    return true;
                }
            }
            return false;
        }
        // Patch / interactive staging for add / stage / checkout / reset / restore / stash / clean.
        // `git add -e` / `--edit` opens $EDITOR on a patch (leftover after archive-remote/backfill;
        // distinct from `-p`/`-i` hunk menus). `git stage` is the add synonym — same hole after
        // add-edit. Other subs here do not take `--edit`.
        if matches!(
            sub.as_str(),
            "add" | "stage" | "checkout" | "reset" | "restore" | "stash" | "clean"
        ) {
            let add_edit = sub == "add" || sub == "stage";
            for rest in tokens.iter().skip(i + 1) {
                let r = rest.as_str();
                if r == "-p"
                    || r == "--patch"
                    || r == "-i"
                    || r == "--interactive"
                    || (add_edit && (r == "-e" || r == "--edit"))
                {
                    return true;
                }
                if r.starts_with('-') && !r.starts_with("--") {
                    let letters: String = r
                        .chars()
                        .skip(1)
                        .take_while(|c| c.is_ascii_alphabetic())
                        .collect();
                    if letters.contains('p')
                        || letters.contains('i')
                        || (add_edit && letters.contains('e'))
                    {
                        return true;
                    }
                }
            }
            return false;
        }
        // `git blame --contents -` / `annotate --contents -` (or `--contents=-`) wait on file
        // contents from stdin forever (leftover after log/show/diff/format-patch/whatchanged/
        // annotate-stdin/notes-copy). Finite `git blame HEAD -- file` / `git annotate file` stay
        // allowed (`--contents <path>` with a real path is finite).
        if matches!(sub.as_str(), "blame" | "annotate") {
            let rest: Vec<&str> = tokens.iter().skip(i + 1).map(|s| s.as_str()).collect();
            let mut i_rest = 0usize;
            while i_rest < rest.len() {
                let r = rest[i_rest];
                if r == "--contents" {
                    let next = rest.get(i_rest + 1).copied().unwrap_or("");
                    if next == "-" {
                        return true;
                    }
                    i_rest += 2;
                    continue;
                }
                if r.strip_prefix("--contents=") == Some("-") {
                    return true;
                }
                i_rest += 1;
            }
            return false;
        }
        // `git ls-files --stdin` / `rev-parse --stdin` wait on path/rev stdin forever (leftover
        // after gitk/help-web: slipped past the other `--stdin` plumber guards). Finite
        // `git ls-files` / `git rev-parse HEAD` stay allowed.
        if matches!(sub.as_str(), "ls-files" | "rev-parse") {
            for r in tokens.iter().skip(i + 1) {
                if r.as_str() == "--stdin" {
                    return true;
                }
            }
            return false;
        }
        // `git grep -O` / `--open-files-in-pager` opens matched paths in `$GIT_PAGER` (leftover
        // after gitk/help-web: pager-open that slipped past browser-help). Finite `git grep pat`
        // stays allowed.
        if sub == "grep" {
            for r in tokens.iter().skip(i + 1) {
                let r = r.as_str();
                if r == "-O"
                    || r == "--open-files-in-pager"
                    || r.starts_with("--open-files-in-pager=")
                {
                    return true;
                }
                if r.starts_with('-') && !r.starts_with("--") {
                    let letters: String = r
                        .chars()
                        .skip(1)
                        .take_while(|c| c.is_ascii_alphabetic())
                        .collect();
                    if letters.contains('O') {
                        return true;
                    }
                }
            }
            return false;
        }
        // Any other subcommand (`status`, `log`, `diff`, …) is treated as finite here.
        return false;
    }
    // Bare `git` prints help and exits — allow.
    false
}

/// True when `node` asks for a forever hang that slips past the bare-REPL check.
/// `--inspect-brk` / `--inspect-wait` pause until a debugger attaches (even with `-e` / a script).
/// `--watch` / `--watch-path` keeps the process alive after the script finishes.
/// `--run` / `--run=<script>` runs a `package.json` script (same forever-script leftover as
/// already-blocked `npm run` / `npm start` after notebook-data-app-python — Discord cannot drive).
/// Discord / Instant cannot hold that wait (same hang class as interactive REPL / `npx`).
/// Plain `--inspect` without `-brk` / `-wait` does not pause — finite `-e` / script stays allowed.
pub(crate) fn stage_requests_hanging_node(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("node") {
        return false;
    }
    for t in tokens.iter().skip(1) {
        let lower = t.to_ascii_lowercase();
        if lower == "--inspect-brk"
            || lower.starts_with("--inspect-brk=")
            || lower == "--inspect-wait"
            || lower.starts_with("--inspect-wait=")
        {
            return true;
        }
        if lower == "--watch"
            || lower == "--watch-path"
            || lower.starts_with("--watch-path=")
        {
            return true;
        }
        // `node --run <script>` / `node --run=<script>` is the package.json forever-script
        // leftover that slipped past already-blocked `npm run` / `npm start` (different binary).
        if lower == "--run" || lower.starts_with("--run=") {
            return true;
        }
    }
    false
}

/// Python `-m` modules that never exit under Discord / Instant (REPL or forever-server).
/// Ordinary finite modules (`json.tool`, `venv`, `http.client` helpers, …) stay allowed.
fn is_hanging_python_module(module: &str) -> bool {
    let full = module.trim().to_ascii_lowercase();
    if full.is_empty() {
        return false;
    }
    // Top-level REPL / debugger entry points.
    matches!(
        full.as_str(),
        "code"
            | "asyncio"
            | "idlelib"
            | "pdb"
            | "cmd"
            | "ptpython"
            | "ipython"
            | "smtpd"
            | "socketserver"
            // ASGI/WSGI forever servers leftover after already-blocked http.server /
            // wsgiref.simple_server / xmlrpc.server / smtpd (Discord cannot drive).
            | "uvicorn"
            | "gunicorn"
            | "waitress"
            | "daphne"
            | "hypercorn"
            | "granian"
            | "flask"
            | "django"
            // Classic / async Python web forever-servers leftover after ASGI/WSGI
            // binaries (uvicorn/gunicorn/flask/django) — Discord cannot drive.
            | "aiohttp"
            | "tornado"
            | "bottle"
            | "cherrypy"
            | "cheroot"
            | "sanic"
            | "quart"
            | "werkzeug"
            | "starlette"
            | "fastapi"
            | "twisted"
            | "falcon"
            | "litestar"
            | "blacksheep"
            // Notebook / data-app forever-servers leftover after classic/async web
            // (aiohttp/tornado/fastapi/…) — Discord cannot drive.
            | "streamlit"
            | "gradio"
            | "dash"
            | "jupyter"
            | "jupyterlab"
            | "notebook"
            | "jupyter_server"
            | "bokeh"
            | "panel"
            | "nicegui"
            | "reflex"
            | "tensorboard"
            | "mlflow"
            | "marimo"
            | "flet"
            | "voila"
            | "pydoc"
            // GUI / Tk event-loop leftovers after notebook/data-app — Discord cannot drive
            // a desktop window mainloop (distinct from forever web/notebook servers).
            | "tkinter"
            | "turtle"
            | "turtledemo"
            // Desktop GUI frameworks (same event-loop hang class as tkinter/turtle).
            | "pygame"
            | "arcade"
            | "pyglet"
            | "wx"
            | "kivy"
            | "pyqt5"
            | "pyqt6"
            | "pyside2"
            | "pyside6"
            | "dearpygui"
            | "customtkinter"
            // Multiprocessing forever helpers leftover after REPL / notebook rejects.
            | "multiprocessing.forkserver"
            | "multiprocessing.resource_tracker"
            // Browser-open leftovers after npm docs/home/bugs/repo — Discord cannot drive
            // a default-browser tab (same browser hang class as already-blocked `npm docs`
            // / `git help --web`, via `python -m`).
            | "webbrowser"
            | "antigravity"
            // Extra REPL leftover after already-blocked ipython / ptpython / code.
            | "bpython"
            // Forever task-queue workers + file watchers leftover after webbrowser/bpython —
            // Discord cannot drive Celery/RQ/Dramatiq/Huey/Arq workers or watchfiles/watchdog
            // loops (distinct from already-blocked web/notebook/GUI/REPL hangs).
            | "celery"
            | "rq"
            | "dramatiq"
            | "huey"
            | "arq"
            | "watchfiles"
            | "watchdog"
            // Workflow-orchestrator / load-test / MITM-proxy / Procfile leftovers after
            // celery/watchfiles — Discord cannot drive Flower dashboards, Prefect/Airflow/
            // Dagster/Luigi schedulers, Locust UIs, mitmproxy listeners, Scrapy shell, or
            // honcho/foreman process managers (distinct from already-blocked workers/watchers).
            | "flower"
            | "prefect"
            | "airflow"
            | "dagster"
            | "luigi"
            | "locust"
            | "mitmproxy"
            | "mitmdump"
            | "mitmweb"
            | "scrapy"
            | "honcho"
            | "foreman"
            // Distributed-compute / process-supervisor leftovers after flower/honcho —
            // Discord cannot drive Ray/Dask/PySpark/IPyParallel clusters or
            // supervisord/circus control daemons (distinct from already-blocked
            // workflow orchestrators / Procfile managers).
            | "ray"
            | "dask"
            | "pyspark"
            | "ipyparallel"
            | "supervisor"
            | "supervisord"
            | "circus"
            // ML model-serving leftovers after ray/dask/supervisor — Discord cannot
            // drive local LLM/HTTP inference daemons (distinct from already-blocked
            // distributed-compute clusters / process supervisors).
            | "vllm"
            | "sglang"
            | "llama_cpp"
            | "bentoml"
            | "mlserver"
            | "mosec"
            | "torchserve"
            | "text_generation_server"
            | "lmdeploy"
            | "openllm"
            | "infinity"
            | "infinity_emb"
            | "tensorrt_llm"
            | "trtllm"
            // Vector-DB / embedding-index HTTP leftovers after vllm/sglang/bentoml —
            // Discord cannot drive Chroma/Qdrant/Milvus/Weaviate/txtai/LanceDB/
            // Deep Lake index servers (distinct from already-blocked LLM inference
            // / model-serving daemons).
            | "chromadb"
            | "chroma"
            | "qdrant"
            | "milvus"
            | "weaviate"
            | "txtai"
            | "lancedb"
            | "deeplake"
            // Remote/IDE debugger attach + extra interactive debuggers leftover after
            // chromadb/vector-DB — Discord cannot drive debugpy/ptvsd listen waits or
            // full-screen pudb/ipdb sessions (distinct from already-blocked pdb / code /
            // ipython / bpython and from embedding-index HTTP daemons).
            | "debugpy"
            | "ptvsd"
            | "pydevd"
            | "remote_pdb"
            | "web_pdb"
            | "pudb"
            | "ipdb"
            | "wdb"
            | "rpdb"
            // Docs / static-site live-reload leftovers after debugpy — Discord cannot
            // drive mkdocs/sphinx-autobuild/livereload/pelican/lektor/nikola/grip
            // preview servers (distinct from already-blocked notebook/data-app /
            // classic-web forever servers and from IDE debugger attach waits).
            | "mkdocs"
            | "sphinx_autobuild"
            | "livereload"
            | "pelican"
            | "lektor"
            | "nikola"
            | "grip"
            // API-mock / cloud-emulator / reverse-tunnel leftovers after mkdocs —
            // Discord cannot drive httpbin/moto/localstack/minio stub servers or
            // pyngrok/sshtunnel forever tunnels (distinct from already-blocked docs
            // live-reload, classic-web, MITM-proxy, and vector-DB daemons).
            | "httpbin"
            | "moto"
            | "moto_server"
            | "localstack"
            | "localstack_core"
            | "minio"
            | "pyngrok"
            | "sshtunnel"
            | "pytest_httpserver"
            | "wiremock"
            // Local HTTP/SOCKS proxy leftovers after pyngrok/sshtunnel —
            // Discord cannot drive proxy.py / pproxy / shadowsocks forward
            // listeners (distinct from already-blocked reverse tunnels,
            // MITM mitmproxy, and API-mock stub servers).
            | "proxy"
            | "pproxy"
            | "shadowsocks"
            | "sslocal"
            | "ssserver"
            // Non-HTTP protocol servers leftover after HTTP/SOCKS proxies —
            // Discord cannot drive aiosmtpd/pyftpdlib/MQTT/DNS listeners
            // (distinct from already-blocked stdlib smtpd/socketserver,
            // HTTP proxies, and API-mock stubs).
            | "aiosmtpd"
            | "pyftpdlib"
            | "amqtt"
            | "hbmqtt"
            | "gmqtt"
            | "dnslib"
            // RPC / remote-object forever-servers leftover after protocol-servers —
            // Discord cannot drive RPyC/Pyro/ZeroRPC/Nameko/gRPC listeners
            // (distinct from already-blocked SMTP/FTP/MQTT/DNS and stdlib
            // xmlrpc.server — these are remote-call daemons, not HTTP stubs).
            | "rpyc"
            | "pyro4"
            | "pyro5"
            | "zerorpc"
            | "nameko"
            | "grpclib"
            | "aiogrpc"
            | "grpc_tools"
            | "thriftpy2"
            | "jsonrpclib"
            | "jsonrpclib_pelix"
            // AMQP / Kafka / Redis broker-consumer leftovers after RPC remoting —
            // Discord cannot drive raw broker wait loops (distinct from already-blocked
            // Celery/RQ/Dramatiq task workers and RPyC/gRPC remote-object daemons).
            | "pika"
            | "kombu"
            | "aio_pika"
            | "aiokafka"
            | "kafka"
            | "redis"
            | "aredis"
            | "aioredis"
            // Alt-messaging / memcache / coordination leftovers after Redis/Kafka/AMQP —
            // Discord cannot drive NATS/Pulsar wait loops, Memcached clients, or
            // etcd/Consul/ZooKeeper (kazoo) coordination watches (distinct from
            // already-blocked Redis/Kafka/AMQP brokers and Celery task workers).
            | "nats"
            | "pulsar"
            | "memcached"
            | "pymemcache"
            | "etcd3"
            | "consul"
            | "kazoo"
            // WebSocket / Socket.IO forever listeners leftover after NATS/Pulsar —
            // Discord cannot drive `websockets` / `socketio` / `engineio` event loops
            // (distinct from already-blocked HTTP ASGI/WSGI servers like aiohttp/
            // uvicorn/tornado — these are persistent bidirectional socket daemons,
            // not request/response HTTP stubs or broker-consumer wait loops).
            | "websockets"
            | "websocket"
            | "socketio"
            | "python_socketio"
            | "engineio"
            | "python_engineio"
            // ZeroMQ / nanomsg brokerless messaging leftovers after WebSocket /
            // Socket.IO — Discord cannot drive `zmq` / `pyzmq` / `nng` / `pynng`
            // / `nanomsg` socket event loops (distinct from already-blocked
            // Redis/Kafka/AMQP/NATS broker-consumers and WebSocket/Socket.IO
            // daemons — these are brokerless messaging sockets that wait forever).
            | "zmq"
            | "pyzmq"
            | "nng"
            | "pynng"
            | "nanomsg"
            // Interactive DB / TTY client shells leftover after ZeroMQ/nanomsg —
            // Discord cannot drive pgcli/mycli/litecli/iredis/mssql_cli SQL/Redis
            // TUIs (distinct from already-blocked python REPL code/ipython/bpython
            // and Redis broker-consumer wait loops — these are interactive client
            // shells waiting on keyboard input forever).
            | "pgcli"
            | "mycli"
            | "litecli"
            | "iredis"
            | "mssql_cli"
            | "sqlcl"
            // Interactive data-explorer / embedded-SQL TUI leftovers after remote
            // DB client shells (pgcli/…) — Discord cannot drive duckdb's embedded
            // SQL REPL, Harlequin's SQL IDE TUI, or VisiData's spreadsheet TUI
            // (distinct from already-blocked remote DB client shells and python
            // REPL — these explore local data / embedded engines forever).
            | "duckdb"
            | "harlequin"
            | "visidata"
            // General TUI app frameworks / interactive console frontends leftover
            // after data-explorer TUIs — Discord cannot drive Textual/Urwid/
            // Asciimatics/npyscreen event loops, Jupyter Console, or xonsh
            // (distinct from already-blocked duckdb/harlequin/visidata data
            // explorers and python REPL code/ipython/bpython — these are
            // general TUI frameworks / shell frontends that wait forever).
            | "textual"
            | "urwid"
            | "asciimatics"
            | "npyscreen"
            | "jupyter_console"
            | "xonsh"
            // Embedded desktop webview / CEF wrappers leftover after TUI
            // frameworks — Discord cannot drive native windows that host an
            // embedded browser (distinct from already-blocked tkinter/PyQt
            // native widget GUIs and from classic-web HTTP servers — these
            // open a desktop webview / CEF chrome Discord cannot click).
            | "pywebview"
            | "webview"
            | "eel"
            | "cefpython3"
            | "flaskwebgui"
            // Menu-bar / status-item tray leftovers after desktop webview —
            // Discord cannot drive rumps/pystray menu-bar apps that sit in the
            // status item with no window Discord can click (distinct from
            // already-blocked tkinter/PyQt windows and pywebview/CEF chrome —
            // these are tray-only event loops that wait forever).
            | "rumps"
            | "pystray"
            // Global input / hotkey listener leftovers after menu-bar tray —
            // Discord cannot drive pynput/keyboard/mouse OS-level listeners
            // that sit forever waiting for key/mouse events with no Discord-
            // visible UI (distinct from already-blocked rumps/pystray tray
            // apps and tkinter/PyQt windows — these are headless input hooks).
            | "pynput"
            | "keyboard"
            | "mouse"
            // Desktop automation / screen-control leftovers after pynput —
            // Discord cannot drive pyautogui/pydirectinput/mouseinfo/atomacos
            // loops that sit forever waiting on screen coords / accessibility
            // (distinct from already-blocked pynput raw input listeners and
            // tkinter/PyQt windows — these are GUI automation drivers).
            | "pyautogui"
            | "pydirectinput"
            | "mouseinfo"
            | "pywinauto"
            | "atomacos"
            | "atomac"
            | "autopy"
            // Voice / mic forever-listener leftovers after desktop automation —
            // Discord cannot drive speech_recognition/vosk/sounddevice/pyaudio
            // streams that sit forever waiting on microphone / wake-word audio
            // (distinct from already-blocked pyautogui screen-control loops and
            // pynput raw input hooks — these are audio I/O event loops).
            | "speech_recognition"
            | "vosk"
            | "sounddevice"
            | "pyaudio"
            | "pvporcupine"
            | "pvrecorder"
            | "pyttsx3"
            // BLE / mDNS device-discovery forever-scanner leftovers after voice/mic —
            // Discord cannot drive bleak/zeroconf/netdisco/… listeners that sit forever
            // waiting on radio advertisements or service browse (distinct from already-
            // blocked audio I/O event loops and WebSocket/broker consumers — these are
            // local device-discovery scanners).
            | "bleak"
            | "bluepy"
            | "pybluez"
            | "bleson"
            | "adafruit_ble"
            | "zeroconf"
            | "netdisco"
            | "pybonjour"
            // USB / HID forever device-I/O leftovers after BLE/mDNS discovery —
            // Discord cannot drive pyusb/hidapi/… listeners that sit forever
            // waiting on USB endpoints or HID reports (distinct from already-
            // blocked radio device-discovery scanners — these are wired bus
            // I/O event loops).
            | "pyusb"
            | "usb"
            | "usb1"
            | "libusb1"
            | "hid"
            | "hidapi"
            | "easyhid"
            | "cython_hidapi"
            // Packet-capture / sniff forever leftovers after USB/HID —
            // Discord cannot drive scapy/pyshark/pcapy/… that sit forever
            // waiting on live frames (distinct from already-blocked USB/HID
            // bus I/O — these are network capture event loops).
            | "scapy"
            | "pyshark"
            | "pcapy"
            | "pcapyplus"
            | "pypcap"
            | "netfilterqueue"
            | "nflog"
            // Browser-automation forever leftovers after packet-capture —
            // Discord cannot drive selenium/playwright/… that sit forever
            // waiting on a headed browser / WebDriver / CDP session
            // (distinct from already-blocked npx playwright/puppeteer,
            // pywebview/CEF desktop shells, and packet sniff — these are
            // remote browser-control event loops).
            | "selenium"
            | "playwright"
            | "splinter"
            | "pyppeteer"
            | "seleniumwire"
            | "helium"
            // Screen-capture / framebuffer-grab forever leftovers after browser-
            // automation — Discord cannot drive mss/dxcam/… that sit forever
            // pumping screen frames (distinct from already-blocked selenium
            // WebDriver sessions and pyautogui input injection — these are
            // continuous framebuffer capture loops).
            | "mss"
            | "dxcam"
            | "bettercam"
            | "pyscreenshot"
            | "desktopmagic"
            | "python_mss"
            // Camera / webcam capture forever leftovers after screen-capture —
            // Discord cannot drive cv2/opencv/picamera/… that sit forever
            // pumping camera device frames (distinct from already-blocked
            // mss/dxcam display framebuffer grabs and speech_recognition mic
            // audio — these are continuous video-device capture loops).
            | "cv2"
            | "opencv"
            | "picamera"
            | "picamera2"
            | "pygrabber"
            | "v4l2capture"
            | "simplecv"
            // Video / media demux-encode forever leftovers after camera/webcam —
            // Discord cannot drive moviepy/imageio/av/… that sit forever on
            // decode/encode/pipe pipelines (distinct from already-blocked
            // cv2/opencv device capture and speech_recognition mic audio —
            // these are continuous A/V demux/encode/stream loops).
            | "moviepy"
            | "imageio"
            | "imageio_ffmpeg"
            | "av"
            | "skvideo"
            | "vidgear"
            | "decord"
            | "ffmpeg"
            | "pyffmpeg"
            // Media download / live-stream capture forever leftovers after
            // video demux-encode — Discord cannot drive yt_dlp/streamlink/…
            // that sit forever on network download or live-record pipes
            // (distinct from already-blocked moviepy/imageio local demux
            // and cv2 device capture — these are continuous remote fetch /
            // live-stream capture loops).
            | "yt_dlp"
            | "youtube_dl"
            | "pytube"
            | "you_get"
            | "streamlink"
            | "gallery_dl"
            // Torrent / P2P swarm forever leftovers after media-download —
            // Discord cannot drive libtorrent/aria2p/… that sit forever on
            // magnet leech/seed or swarm wait loops (distinct from already-
            // blocked yt_dlp/streamlink HTTP/live fetch — these are continuous
            // BitTorrent / P2P client loops).
            | "libtorrent"
            | "python_libtorrent"
            | "aria2p"
            | "transmission_rpc"
            | "transmissionrpc"
            | "qbittorrentapi"
            | "deluge"
            | "deluge_client"
            // Usenet / NZB download forever leftovers after torrent/P2P swarm —
            // Discord cannot drive sabnzbd/nzbhydra/… that sit forever on NNTP
            // article fetch / queue / indexer web loops (distinct from already-
            // blocked BitTorrent magnet/swarm clients — these are continuous
            // Usenet / NZB client loops).
            | "sabnzbd"
            | "nzbget"
            | "nzbhydra"
            | "nzbhydra2"
            | "pynewsreader"
            | "sabnzbdapi"
            // Chat / IM protocol forever leftovers after Usenet/NZB —
            // Discord cannot drive irc/pydle/sopel/slixmpp/… that sit forever on
            // IRC/XMPP connect / bot event loops (distinct from already-blocked
            // Usenet NNTP download queues and WebSocket/Socket.IO listeners —
            // these are continuous chat-protocol client / bot loops).
            | "irc"
            | "pydle"
            | "sopel"
            | "limnoria"
            | "slixmpp"
            | "sleekxmpp"
            // Email sync / IMAP forever leftovers after chat/IM protocol —
            // Discord cannot drive offlineimap/getmail/mailpile/… that sit forever
            // on IMAP IDLE / mailbox poll / webmail loops (distinct from already-
            // blocked IRC/XMPP chat bots and aiosmtpd/smtpd SMTP listeners —
            // these are continuous mailbox sync / email-client loops).
            | "offlineimap"
            | "getmail"
            | "mailpile"
            | "imapclient"
            | "imapfw"
            | "alot"
            // Calendar / contacts sync (CalDAV / CardDAV) forever leftovers after
            // email IMAP — Discord cannot drive vdirsyncer/caldav/khal/… that sit
            // forever on calendar/contacts poll or CalDAV server loops (distinct
            // from already-blocked IMAP mailbox sync — these are continuous
            // calendar / address-book sync loops).
            | "vdirsyncer"
            | "caldav"
            | "carddav"
            | "khal"
            | "todoman"
            | "radicale"
            // Cloud file sync / WebDAV forever leftovers after calendar/contacts —
            // Discord cannot drive wsgidav/nextcloud/dropbox/… that sit forever on
            // file sync or WebDAV server/client loops (distinct from already-blocked
            // CalDAV/CardDAV calendar sync — these are continuous cloud-file /
            // WebDAV file sync loops).
            | "wsgidav"
            | "webdav3"
            | "webdavclient3"
            | "pywebdav"
            | "pywebdav3"
            | "nextcloud"
            | "nextcloud_client"
            | "owncloud"
            | "owncloud_client"
            | "dropbox"
            | "seafile"
            // Backup / archive sync forever leftovers after cloud file sync /
            // WebDAV — Discord cannot drive duplicity/borg/rdiff-backup/… that
            // sit forever on backup, dedup archive, or restore loops (distinct
            // from already-blocked Dropbox/Nextcloud/WebDAV live file sync —
            // these are continuous backup / archive jobs).
            | "duplicity"
            | "borgbackup"
            | "borg"
            | "rdiff_backup"
            | "bup"
            | "attic"
            // Peer continuous file mirror / bidirectional sync forever leftovers
            // after backup/archive — Discord cannot drive syncthing/dirsync/
            // git-annex/… that sit forever on peer fold sync, mirror watch, or
            // annex content loops (distinct from already-blocked duplicity/borg
            // one-way archive jobs and Dropbox/Nextcloud cloud API sync —
            // these are continuous peer / local bidirectional mirror loops).
            | "syncthing"
            | "pysyncthing"
            | "dirsync"
            | "gitannex"
            | "git_annex"
            | "foldersync"
            // FUSE / remote network mount forever leftovers after peer file
            // mirror — Discord cannot drive fusepy/pyfuse3/s3fs/… that sit
            // forever on a userspace filesystem mount or remote cloud FS
            // attach (distinct from already-blocked syncthing/dirsync peer
            // fold sync and Dropbox/Nextcloud cloud API sync — these are
            // continuous FUSE / remote mount hold loops).
            | "fusepy"
            | "pyfuse3"
            | "llfuse"
            | "fuse"
            | "s3fs"
            | "gcsfs"
            | "sshfs"
            // Remote desktop / VNC / RDP session forever leftovers after FUSE
            // mounts — Discord cannot drive rdpy/vncdotool/novnc/… that sit
            // forever on a remote display, VNC, or RDP session (distinct from
            // already-blocked FUSE / remote FS mounts and from selenium/
            // playwright browser automation — these are continuous remote
            // desktop / display protocol sessions).
            | "rdpy"
            | "pyrdp"
            | "vncdotool"
            | "pyvnc"
            | "pyvnc2swf"
            | "novnc"
            | "xpra"
            // VPN / network tunnel forever leftovers after remote desktop —
            // Discord cannot drive openvpn/sshuttle/openconnect/… that sit
            // forever on a VPN session or poor-man's tunnel (distinct from
            // already-blocked VNC/RDP display sessions and from shadowsocks/
            // proxy.py local SOCKS listeners — these are continuous VPN /
            // network-tunnel hold loops).
            | "openvpn"
            | "openvpn3"
            | "openconnect"
            | "sshuttle"
            | "softether"
            | "softether_vpn"
            | "pritunl"
            | "outline_vpn"
            // Tor / onion routing forever leftovers after VPN / network tunnel —
            // Discord cannot drive stem/txtorcon/nyx/torpy/… that sit forever on
            // Tor control, circuit build, or onion-proxy loops (distinct from
            // already-blocked openvpn/sshuttle VPN tunnels and from
            // shadowsocks/proxy.py local SOCKS listeners — these are continuous
            // Tor / onion-routing hold loops).
            | "tor"
            | "stem"
            | "txtorcon"
            | "nyx"
            | "onionbalance"
            | "torsocks"
            | "torpy"
            | "pytor"
            // I2P / Freenet / IPFS / Hypercore overlay forever leftovers after Tor /
            // onion routing — Discord cannot drive i2plib/ipfshttpclient/aioipfs/…
            // that sit forever on anonymous-network routers, content-addressed
            // daemons, or hypercore swarm loops (distinct from already-blocked
            // Tor/stem onion clients and from openvpn/sshuttle VPN tunnels —
            // these are continuous distributed-overlay hold loops).
            | "i2p"
            | "i2plib"
            | "pyi2p"
            | "freenet"
            | "ipfs"
            | "ipfshttpclient"
            | "ipfsapi"
            | "aioipfs"
            | "kubo"
            | "hypercore"
            | "hyperdrive"
            | "dat"
            // Blockchain / crypto P2P node forever leftovers after I2P / Freenet /
            // IPFS / Hypercore overlay — Discord cannot drive bitcoin/web3/geth/…
            // that sit forever on ledger sync, JSON-RPC node loops, or chain
            // daemons (distinct from already-blocked IPFS/kubo content-addressed
            // overlays and from libtorrent swarm downloads — these are continuous
            // consensus / chain-node hold loops).
            | "bitcoin"
            | "bitcoinrpc"
            | "bitcoinlib"
            | "bitcoind"
            | "ethereum"
            | "web3"
            | "geth"
            | "ganache"
            | "ganache_cli"
            | "brownie"
            | "solana"
            | "substrate"
            // Crypto mining / hashrate worker forever leftovers after blockchain /
            // crypto P2P node — Discord cannot drive xmrig/ethminer/minerd/… that
            // sit forever on hashrate loops or pool stratum sessions (distinct from
            // already-blocked bitcoin/web3/geth ledger sync and JSON-RPC chain
            // daemons — these are continuous mining-worker hold loops).
            | "xmrig"
            | "ethminer"
            | "minerd"
            | "cpuminer"
            | "cgminer"
            | "bfgminer"
            | "nbminer"
            | "nicehash"
            | "mining"
            | "pyminers"
            // Volunteer / distributed scientific compute forever leftovers after
            // crypto mining — Discord cannot drive boinc/fahclient/… that sit
            // forever on work-unit fetch / slot worker loops (distinct from
            // already-blocked xmrig/ethminer hashrate mining and blockchain
            // P2P nodes — these are continuous volunteer-compute hold loops).
            | "boinc"
            | "pyboinc"
            | "boinc_client"
            | "boinccmd"
            | "foldingathome"
            | "fahclient"
            | "fah"
            | "worldcommunitygrid"
            | "gridrepublic"
            | "charityengine"
            // HPC / batch cluster scheduler forever leftovers after volunteer /
            // distributed scientific compute — Discord cannot drive
            // htcondor/slurm/pbs/… that sit forever on job-queue / slot daemon
            // loops (distinct from already-blocked BOINC/FAH volunteer work-unit
            // clients and ray/dask Python cluster frameworks — these are
            // continuous batch-scheduler hold loops).
            | "htcondor"
            | "condor"
            | "pyslurm"
            | "slurm"
            | "pbs"
            | "torque"
            | "pbspro"
            | "sge"
            | "gridscheduler"
            | "drmaa"
            | "lsf"
            | "openlava"
            // Scientific workflow / pipeline engine forever leftovers after HPC /
            // batch cluster schedulers — Discord cannot drive snakemake/nextflow/
            // cromwell/flyte/… that sit forever on DAG watch / executor daemon
            // loops (distinct from already-blocked htcondor/slurm batch queues
            // and prefect/airflow/dagster/luigi Python orchestrators — these are
            // continuous scientific-pipeline hold loops).
            | "snakemake"
            | "nextflow"
            | "cromwell"
            | "flyte"
            | "flytekit"
            | "kedro"
            | "cwltool"
            | "toil"
            | "pegasus"
            | "bpipe"
            // ML experiment tracking / hyperparameter-search forever leftovers after
            // scientific workflow engines — Discord cannot drive wandb/neptune/aim/
            // clearml/optuna/… that sit forever on run-sync / dashboard / study
            // server loops (distinct from already-blocked snakemake/nextflow
            // pipelines and mlflow/tensorboard UIs — these are continuous
            // experiment-tracker hold loops).
            | "wandb"
            | "neptune"
            | "neptune_client"
            | "aim"
            | "sacred"
            | "sacredboard"
            | "clearml"
            | "clearml_agent"
            | "comet_ml"
            | "comet"
            | "optuna"
            | "optuna_dashboard"
            | "guildai"
            | "determined"
            // AutoML / neural-architecture-search forever leftovers after ML
            // experiment trackers — Discord cannot drive autosklearn/tpot/nni/
            // autogluon/… that sit forever on search / trial / dashboard loops
            // (distinct from already-blocked wandb/optuna experiment trackers
            // and ray/vllm training/serving daemons — these are continuous
            // AutoML hold loops).
            | "autosklearn"
            | "tpot"
            | "nni"
            | "nnictl"
            | "flaml"
            | "autogluon"
            | "hyperopt"
            | "h2o"
            | "pycaret"
            | "ludwig"
            | "keras_tuner"
            | "kerastuner"
            // Distributed deep-learning trainer / launcher forever leftovers after
            // AutoML/NAS — Discord cannot drive deepspeed/horovod/lightning/
            // accelerate/… that sit forever on multi-GPU train / elastic / launch
            // loops (distinct from already-blocked autosklearn/autogluon AutoML
            // search and ray/vllm training/serving daemons — these are continuous
            // distributed-trainer hold loops).
            | "deepspeed"
            | "horovod"
            | "lightning"
            | "pytorch_lightning"
            | "accelerate"
            | "fairscale"
            | "megatron"
            | "megatron_lm"
            | "colossalai"
            | "composer"
            | "torchelastic"
            // LLM fine-tuning / SFT forever leftovers after distributed DL trainers —
            // Discord cannot drive axolotl/unsloth/trl/peft/llamafactory/… that sit
            // forever on instruct-tune / LoRA / RLHF train loops (distinct from
            // already-blocked deepspeed/accelerate distributed launchers and
            // ray/vllm training/serving daemons — these are continuous SFT hold
            // loops).
            | "axolotl"
            | "unsloth"
            | "trl"
            | "peft"
            | "llamafactory"
            | "llama_factory"
            | "torchtune"
            | "litgpt"
            | "openrlhf"
            | "lmflow"
            | "skypilot"
            // Local LLM chat UI / GGUF runner forever leftovers after LLM fine-tune/SFT —
            // Discord cannot drive ollama/gpt4all/kobold*/exllama*/ctransformers/
            // text_generation_webui/fastchat that sit forever on local chat / GGUF
            // load loops (distinct from already-blocked vllm/llama_cpp inference
            // daemons and axolotl/SFT trainers — these are continuous local-chat
            // hold loops).
            | "ollama"
            | "gpt4all"
            | "koboldai"
            | "koboldcpp"
            | "exllama"
            | "exllamav2"
            | "ctransformers"
            | "text_generation_webui"
            | "textgen"
            | "fastchat"
            | "fschat"
            // Local image / diffusion UI forever leftovers after local LLM chat/GGUF —
            // Discord cannot drive comfyui/invokeai/fooocus/a1111/… that sit forever
            // on Stable Diffusion / Comfy web UIs (distinct from already-blocked
            // ollama/textgen text-chat runners and gradio/streamlit generic UIs —
            // these are continuous local image-gen hold loops).
            | "comfyui"
            | "comfy_ui"
            | "comfy"
            | "invokeai"
            | "fooocus"
            | "stable_diffusion_webui"
            | "sd_webui"
            | "sdwebui"
            | "a1111"
            | "automatic1111"
            | "webui"
            // Local neural TTS / speech-synthesis forever leftovers after local
            // image/diffusion UI — Discord cannot drive Coqui TTS/piper/bark/
            // tortoise/… that sit forever on neural speech-synth serve or
            // generate loops (distinct from already-blocked pyttsx3 OS TTS and
            // speech_recognition mic listeners, and from comfyui image UIs —
            // these are continuous local neural-TTS hold loops).
            | "tts"
            | "coqui"
            | "coqui_tts"
            | "piper"
            | "bark"
            | "tortoise"
            | "tortoise_tts"
            | "melotts"
            | "melo"
            | "styletts"
            | "styletts2"
            | "openvoice"
            | "xtts"
            | "silero"
            | "silero_tts"
            // Voice conversion / singing-voice conversion forever leftovers after
            // local neural TTS — Discord cannot drive RVC / so-vits-svc / SoftVC /
            // DDSP-SVC / … that sit forever on VC train or infer serve loops
            // (distinct from already-blocked coqui/piper neural TTS and
            // speech_recognition mic listeners — these are continuous local
            // voice-conversion hold loops).
            | "rvc"
            | "rvc_python"
            | "so_vits_svc"
            | "so_vits"
            | "sovits"
            | "softvc"
            | "ddsp_svc"
            | "retrieval_based_vc"
            | "voice_conversion"
            | "seed_vc"
            | "openvpi"
            // Audio source separation / stem-split forever leftovers after voice
            // conversion — Discord cannot drive Demucs / Spleeter / UVR /
            // audio-separator / … that sit forever on separate/serve or batch
            // stem loops (distinct from already-blocked RVC/so-vits VC and
            // coqui/piper neural TTS — these are continuous local source-
            // separation hold loops).
            | "demucs"
            | "spleeter"
            | "uvr"
            | "uvr5"
            | "audio_separator"
            | "openunmix"
            | "sepformer"
            | "asteroid"
            | "lasaft"
            | "htdemucs"
            | "mdxnet"
            // Music generation / generative-audio forever leftovers after audio
            // source separation — Discord cannot drive MusicGen / AudioCraft /
            // Stable Audio / Riffusion / … that sit forever on generate/serve
            // or batch synth loops (distinct from already-blocked Demucs/UVR
            // stem-split and coqui/piper neural TTS — these are continuous
            // local music-generation hold loops).
            | "musicgen"
            | "audiocraft"
            | "stable_audio"
            | "stable_audio_tools"
            | "riffusion"
            | "audioldm"
            | "audioldm2"
            | "musiclm"
            | "jukebox"
            | "harmonai"
            | "dance_diffusion"
            | "moshi"
            // ASR / speech-to-text / Whisper transcription forever leftovers after
            // music generation — Discord cannot drive Whisper / faster-whisper /
            // WhisperX / pyannote / … that sit forever on transcribe/diarize or
            // model-download loops (distinct from already-blocked speech_recognition
            // / vosk mic listeners and MusicGen synth — these are continuous local
            // ASR / transcription hold loops).
            | "whisper"
            | "openai_whisper"
            | "faster_whisper"
            | "whisperx"
            | "insanely_fast_whisper"
            | "whisper_timestamped"
            | "stable_whisper"
            | "whisper_ctranslate2"
            | "whisper_cpp"
            | "whispercpp"
            | "pyannote"
            | "deepspeech"
            // OCR / document-vision forever leftovers after ASR / Whisper —
            // Discord cannot drive EasyOCR / PaddleOCR / docTR / Surya / … that
            // sit forever on model-download, batch OCR, or local serve loops
            // (distinct from already-blocked Whisper transcription and
            // speech_recognition / vosk mic listeners — these are continuous
            // local OCR / document-vision hold loops).
            | "easyocr"
            | "paddleocr"
            | "paddle_ocr"
            | "doctr"
            | "surya"
            | "marker"
            | "marker_pdf"
            | "keras_ocr"
            | "mmocr"
            | "rapidocr"
            | "cnocr"
            | "chineseocr"
            // Face recognition / biometric vision forever leftovers after OCR /
            // document-vision — Discord cannot drive face_recognition / DeepFace /
            // InsightFace / RetinaFace / … that sit forever on model-download,
            // webcam enroll, or local verify/serve loops (distinct from already-
            // blocked EasyOCR document OCR and cv2/mss screen capture — these are
            // continuous local face-ID / biometric hold loops).
            | "face_recognition"
            | "deepface"
            | "deep_face"
            | "insightface"
            | "insight_face"
            | "retinaface"
            | "retina_face"
            | "mtcnn"
            | "facenet"
            | "facenet_pytorch"
            | "face_rec"
            | "openface"
            // Object detection / YOLO / pose forever leftovers after face
            // recognition / biometric vision — Discord cannot drive Ultralytics /
            // YOLOv5/v8 / Detectron2 / MediaPipe / MMDet / MMPose / … that sit
            // forever on model-download, webcam infer, or local detect/serve
            // loops (distinct from already-blocked face_recognition biometric
            // ID and cv2/mss screen capture — these are continuous local
            // detect / pose / segment hold loops).
            | "ultralytics"
            | "yolo"
            | "yolov5"
            | "yolov8"
            | "yolov9"
            | "yolov10"
            | "yolox"
            | "detectron2"
            | "detectron"
            | "mediapipe"
            | "mmdet"
            | "mmpose"
            | "mmcv"
            | "openpose"
            | "supervision"
            | "groundingdino"
            | "segment_anything"
            | "sam2"
            // Image restoration / super-resolution forever leftovers after
            // object detection / YOLO / pose — Discord cannot drive Real-ESRGAN /
            // GFPGAN / CodeFormer / BasicSR / … that sit forever on
            // model-download, batch upscale, or local restore/serve loops
            // (distinct from already-blocked Ultralytics detect/pose and
            // face_recognition biometric ID — these are continuous local
            // enhance / upscale / face-restore hold loops).
            | "realesrgan"
            | "real_esrgan"
            | "gfpgan"
            | "codeformer"
            | "esrgan"
            | "basicvsr"
            | "basicvsrpp"
            | "restoreformer"
            | "facexlib"
            | "swinir"
            | "basicsr"
            | "mmedit"
            | "mmagic"
            // Video generation / text-to-video forever leftovers after image
            // restoration / super-resolution — Discord cannot drive AnimateDiff /
            // CogVideo / Open-Sora / SVD / … that sit forever on model-download,
            // long T2V/I2V renders, or local video-gen serve loops (distinct from
            // already-blocked Real-ESRGAN still-frame upscale and ComfyUI diffusion
            // UIs — these are continuous local text-to-video / image-to-video hold
            // loops).
            | "animatediff"
            | "animate_diff"
            | "cogvideo"
            | "cogvideox"
            | "opensora"
            | "open_sora"
            | "zeroscope"
            | "i2vgen"
            | "lavie"
            | "videocrafter"
            | "video_crafter"
            | "dynamicrafter"
            | "dynami_crafter"
            | "stable_video_diffusion"
            | "stable_video"
            | "hunyuanvideo"
            | "hunyuan_video"
            | "ltx_video"
            | "ltxvideo"
            | "text2video_zero"
            // 3D generation / NeRF / Gaussian splat forever leftovers after
            // video generation / text-to-video — Discord cannot drive
            // Nerfstudio / threestudio / gsplat / Zero123 / … that sit forever
            // on model-download, multi-hour NeRF/GS fits, or local 3D-gen
            // serve loops (distinct from already-blocked AnimateDiff/CogVideo
            // T2V and ComfyUI diffusion UIs — these are continuous local
            // novel-view / mesh / splat hold loops).
            | "nerfstudio"
            | "nerf"
            | "gaussian_splatting"
            | "gaussiansplatting"
            | "gsplat"
            | "threestudio"
            | "three_studio"
            | "shap_e"
            | "shape_e"
            | "dreamfusion"
            | "dream_fusion"
            | "instant_ngp"
            | "instantngp"
            | "zero123"
            | "zero123plus"
            | "wonder3d"
            | "triposr"
            | "openlrm"
            | "lrm"
            // Mesh / point-cloud / CAD processing forever leftovers after 3D
            // generation / NeRF / Gaussian splat — Discord cannot drive
            // Open3D / trimesh / PyMeshLab / Blender / PyVista / … that sit
            // forever on interactive viewers, mesh-repair GUIs, or local
            // CAD/point-cloud serve loops (distinct from already-blocked
            // Nerfstudio/threestudio generation and pygame/Qt GUI modules —
            // these are continuous local geometry / mesh / point-cloud hold
            // loops).
            | "open3d"
            | "trimesh"
            | "pymeshlab"
            | "meshlab"
            | "blender"
            | "bpy"
            | "pyrender"
            | "kaolin"
            | "pytorch3d"
            | "pytorch_3d"
            | "polyscope"
            | "vedo"
            | "pyvista"
            | "mayavi"
            | "libigl"
            | "pymesher"
            | "meshroom"
            | "alicevision"
            // Robotics / physics / RL simulator forever leftovers after mesh /
            // point-cloud / CAD — Discord cannot drive Gymnasium / MuJoCo /
            // PyBullet / Isaac / Habitat / … that sit forever on sim viewers,
            // env step loops, or local RL train hold loops (distinct from
            // already-blocked Open3D/Blender mesh tools and distributed DL
            // trainers — these are continuous local robotics / physics /
            // RL-env hold loops).
            | "gym"
            | "gymnasium"
            | "mujoco"
            | "pybullet"
            | "isaacgym"
            | "isaac_gym"
            | "isaaclab"
            | "isaac_lab"
            | "isaacsim"
            | "isaac_sim"
            | "habitat"
            | "habitat_sim"
            | "dm_control"
            | "robosuite"
            | "mani_skill"
            | "maniskill"
            | "panda_gym"
            | "stable_baselines3"
            | "stable_baselines"
            | "sb3"
            | "mlagents"
            | "mlagents_envs"
            // Quantum computing / quantum circuit simulator forever leftovers
            // after robotics / physics / RL — Discord cannot drive Qiskit /
            // Cirq / PennyLane / QuTiP / Braket / … that sit forever on local
            // simulators, cloud job waits, or quantum dashboard loops
            // (distinct from already-blocked Gymnasium/MuJoCo RL envs and
            // distributed DL trainers — these are continuous local quantum /
            // circuit-sim hold loops).
            | "qiskit"
            | "cirq"
            | "pennylane"
            | "qutip"
            | "braket"
            | "amazon_braket"
            | "pyquil"
            | "strawberryfields"
            | "qibo"
            | "projectq"
            | "qulacs"
            | "bluequbit"
            | "qsharp"
            | "pytket"
            | "stim"
            // Finite-element / CFD solver forever leftovers after quantum
            // circuit-sim — Discord cannot drive FEniCS / Firedrake /
            // OpenFOAM / SU2 / … that sit forever on mesh solve, timestep,
            // or solver dashboard loops (distinct from already-blocked
            // Qiskit/Cirq circuit sims and Gymnasium/MuJoCo RL envs — these
            // are continuous local FEM / CFD hold loops).
            | "fenics"
            | "fenicsx"
            | "dolfin"
            | "dolfinx"
            | "firedrake"
            | "sfepy"
            | "ngsolve"
            | "openfoam"
            | "pyopenfoam"
            | "su2"
            | "pyansys"
            | "ansys"
            | "calculix"
            | "getfem"
            | "fipy"
            // Molecular dynamics / computational chemistry forever leftovers
            // after FEM / CFD — Discord cannot drive GROMACS / LAMMPS /
            // OpenMM / ASE / HOOMD / Psi4 / PySCF / … that sit forever on
            // MD timestep, energy minimization, or QC SCF loops (distinct
            // from already-blocked FEniCS/OpenFOAM continuum solvers and
            // Gymnasium/MuJoCo RL envs — these are continuous local MD /
            // quantum-chemistry hold loops).
            | "gromacs"
            | "pygromacs"
            | "lammps"
            | "pylammps"
            | "openmm"
            | "mdanalysis"
            | "mdtraj"
            | "hoomd"
            | "hoomd_blue"
            | "ase"
            | "amber"
            | "ambertools"
            | "pytraj"
            | "namd"
            | "cp2k"
            | "psi4"
            | "pyscf"
            | "nwchem"
            // Bioinformatics / single-cell / genomics forever leftovers after
            // MD / chem — Discord cannot drive Scanpy / cellxgene / Squidpy /
            // scvi-tools / QIIME 2 / … that sit forever on interactive
            // viewers, AnnData pipelines, or local cell-browser serve loops
            // (distinct from already-blocked GROMACS/LAMMPS MD sims and
            // snakemake/nextflow workflow engines — these are continuous
            // local single-cell / genomics hold loops).
            | "scanpy"
            | "anndata"
            | "cellxgene"
            | "cellxgene_census"
            | "squidpy"
            | "scvi"
            | "scvi_tools"
            | "muon"
            | "cellrank"
            | "scvelo"
            | "pyscenic"
            | "scanorama"
            | "scrublet"
            | "qiime"
            | "qiime2"
            | "multiqc"
            | "biopython"
            | "bio"
            // Geospatial / GIS / earth-observation forever leftovers after
            // bioinformatics — Discord cannot drive GeoPandas / geemap /
            // leafmap / OSMnx / Earth Engine / QGIS / … that sit forever on
            // interactive map viewers, tile downloads, or local GIS serve
            // loops (distinct from already-blocked Scanpy/QIIME genomics and
            // Open3D/Blender mesh tools — these are continuous local GIS /
            // earth-observation hold loops).
            | "geopandas"
            | "geemap"
            | "leafmap"
            | "folium"
            | "osmnx"
            | "rasterio"
            | "fiona"
            | "cartopy"
            | "qgis"
            | "arcgis"
            | "earthengine"
            | "ee"
            | "planetary_computer"
            | "stackstac"
            | "rioxarray"
            | "keplergl"
            | "pydeck"
            | "gdal"
            | "osgeo"
            // Astronomy / astrophysics forever leftovers after geospatial —
            // Discord cannot drive Astropy / SunPy / lightkurve / Ginga /
            // yt / CASA / … that sit forever on interactive FITS viewers,
            // catalog browsers, or local observatory-pipeline serve loops
            // (distinct from already-blocked GeoPandas/Earth Engine GIS and
            // Scanpy/QIIME genomics — these are continuous local astronomy /
            // astrophysics hold loops).
            | "astropy"
            | "sunpy"
            | "lightkurve"
            | "ginga"
            | "glue"
            | "glueviz"
            | "yt"
            | "pynbody"
            | "healpy"
            | "ccdproc"
            | "photutils"
            | "regions"
            | "reproject"
            | "casa"
            | "casatools"
            | "casatasks"
            | "poliastro"
            | "astroquery"
            | "astroplan"
            // Climate / meteorology forever leftovers after astronomy —
            // Discord cannot drive MetPy / Iris / cfgrib / cdsapi / xclim /
            // Siphon / WRF / … that sit forever on interactive weather
            // viewers, reanalysis downloads, or local climate-pipeline
            // serve loops (distinct from already-blocked Astropy/CASA
            // astronomy and GeoPandas/Earth Engine GIS — these are
            // continuous local climate / meteorology hold loops).
            | "metpy"
            | "iris"
            | "cfgrib"
            | "cdsapi"
            | "climlab"
            | "siphon"
            | "wrf"
            | "wrf_python"
            | "wrfpython"
            | "pycontrails"
            | "xclim"
            | "climpred"
            | "intake_esm"
            | "pygrib"
            | "eccodes"
            | "herbie"
            | "wetterdienst"
            | "meteostat"
            | "pvlib"
            | "earthkit"
            | "earthkit_data"
            | "earthkit_meteo"
            // Oceanography / marine forever leftovers after climate —
            // Discord cannot drive OceanSpy / argopy / erddapy /
            // Copernicus Marine / Parcels / … that sit forever on
            // interactive ocean viewers, Argo/CMEMS downloads, or
            // local particle-tracking / ROMS hold loops (distinct from
            // already-blocked MetPy/Iris climate and GeoPandas/Earth
            // Engine GIS — these are continuous local oceanography /
            // marine hold loops).
            | "oceanspy"
            | "gsw"
            | "seawater"
            | "argopy"
            | "erddapy"
            | "copernicusmarine"
            | "motuclient"
            | "motu"
            | "wavespectra"
            | "parcels"
            | "oceanparcels"
            | "pyroms"
            | "croco"
            | "croco_tools"
            | "hycom"
            | "oceancolor"
            | "pyoos"
            | "pocean"
            | "pocean_core"
            | "ioos"
            | "ioos_qc"
            | "oceanlyz"
            // Seismology / geophysics forever leftovers after oceanography —
            // Discord cannot drive ObsPy / Pyrocko / SeisBench / EQcorrscan /
            // Snuffler / … that sit forever on interactive waveform viewers,
            // SeedLink streams, or local earthquake-catalog hold loops
            // (distinct from already-blocked OceanSpy marine and
            // GeoPandas/Earth Engine GIS — these are continuous local
            // seismology / geophysics hold loops).
            | "obspy"
            | "pyrocko"
            | "seispy"
            | "seisbench"
            | "eqcorrscan"
            | "snuffler"
            | "msnoise"
            | "pyasdf"
            | "redpy"
            | "hvsrpy"
            | "mtpy"
            | "gemlog"
            | "obspyck"
            | "pysep"
            | "rfpy"
            | "pyfk"
            | "disba"
            | "swprocess"
            | "geopsy"
            | "nsls1d"
            // Materials science / crystallography forever leftovers after
            // seismology — Discord cannot drive pymatgen / matminer /
            // phonopy / mp_api / … that sit forever on Materials Project
            // API polls, structure-viewer GUIs, or local phonon/DFT hold
            // loops (distinct from already-blocked ObsPy seismology and
            // GROMACS/LAMMPS/ASE MD/chem — these are continuous local
            // materials / crystallography hold loops).
            | "pymatgen"
            | "matminer"
            | "atomate"
            | "atomate2"
            | "custodian"
            | "pyxtal"
            | "phonopy"
            | "phono3py"
            | "mp_api"
            | "maggma"
            | "emmet"
            | "jarvis"
            | "jarvis_tools"
            | "sumo"
            | "hiphive"
            | "amset"
            | "gemmi"
            | "cctbx"
            | "dials"
            | "seekpath"
            // Cheminformatics / drug discovery forever leftovers after
            // materials — Discord cannot drive RDKit / Open Babel /
            // DeepChem / AutoDock Vina / … that sit forever on docking
            // jobs, fingerprint screens, or molecule-viewer GUIs
            // (distinct from already-blocked pymatgen crystallography and
            // GROMACS/LAMMPS/ASE MD/chem — these are continuous local
            // cheminformatics / drug-discovery hold loops).
            | "rdkit"
            | "openbabel"
            | "pybel"
            | "deepchem"
            | "mordred"
            | "datamol"
            | "meeko"
            | "oddt"
            | "chembl"
            | "chembl_webresource_client"
            | "pubchepy"
            | "pubchempy"
            | "padelpy"
            | "indigo"
            | "moleculekit"
            | "prolif"
            | "torchdrug"
            | "dgllife"
            | "chemprop"
            | "molvs"
            | "autodock"
            | "vina"
            | "smina"
            | "gnina"
            // Structural biology / protein structure forever leftovers after
            // cheminformatics — Discord cannot drive AlphaFold / ColabFold /
            // OpenFold / PyRosetta / PyMOL / ChimeraX / … that sit forever on
            // folding jobs, design loops, or molecule-viewer GUIs
            // (distinct from already-blocked rdkit cheminformatics and
            // GROMACS/LAMMPS/ASE MD/chem — these are continuous local
            // structural-biology / protein-structure hold loops).
            | "alphafold"
            | "colabfold"
            | "openfold"
            | "esmfold"
            | "omegafold"
            | "helixfold"
            | "rosettafold"
            | "pyrosetta"
            | "rosetta"
            | "modeller"
            | "pymol"
            | "chimerax"
            | "chimera"
            | "nglview"
            | "biotite"
            | "prody"
            | "proteinmpnn"
            | "rfdiffusion"
            | "colabdesign"
            | "immunebuilder"
            | "foldseek"
            | "cryosparc"
            | "relion"
            // Neuroimaging / EEG-MEG / MRI forever leftovers after structural
            // biology — Discord cannot drive Nilearn / NiBabel / DIPY / MNE /
            // fMRIPrep / FreeSurfer / … that sit forever on interactive brain
            // viewers, BIDS pipelines, or local MRI/EEG hold loops
            // (distinct from already-blocked alphafold protein structure and
            // Scanpy/QIIME genomics — these are continuous local neuroimaging /
            // electrophysiology hold loops).
            | "nilearn"
            | "nibabel"
            | "dipy"
            | "fmriprep"
            | "ants"
            | "antspyx"
            | "freesurfer"
            | "mne"
            | "mne_bids"
            | "nipype"
            | "nipy"
            | "brainiak"
            | "mriqc"
            | "qsiprep"
            | "smriprep"
            | "heudiconv"
            | "pybids"
            | "nipreps"
            | "deepmeg"
            | "mne_connectivity"
            | "mne_nirs"
            | "totalspineseg"
            | "spinalcordtoolbox"
            | "sct"
            // NLP / computational linguistics forever leftovers after
            // neuroimaging — Discord cannot drive spaCy / Stanza / AllenNLP /
            // Fairseq / Flair / NLTK / … that sit forever on model downloads,
            // interactive annotation UIs, or local training/eval hold loops
            // (distinct from already-blocked nilearn neuroimaging and
            // torchtune/ctransformers LLM trainers — these are continuous
            // classical NLP / linguistics hold loops).
            | "spacy"
            | "stanza"
            | "allennlp"
            | "fairseq"
            | "flair"
            | "gensim"
            | "nltk"
            | "textblob"
            | "polyglot"
            | "udpipe"
            | "trankit"
            | "conllu"
            | "coreferee"
            | "neuralcoref"
            | "spacy_transformers"
            | "prodigy"
            | "thinc"
            | "weasel"
            | "sacremoses"
            | "sentence_transformers"
            | "haystack"
            | "farm"
            | "spacy_legacy"
            | "spacy_lookups_data"
            // Time-series / forecasting forever leftovers after NLP —
            // Discord cannot drive Prophet / NeuralProphet / sktime / Darts /
            // GluonTS / … that sit forever on model downloads, AutoML
            // forecast search, or local training/eval hold loops (distinct
            // from already-blocked spaCy NLP and torchtune/ctransformers LLM
            // trainers — these are continuous classical time-series /
            // forecasting hold loops).
            | "prophet"
            | "neuralprophet"
            | "sktime"
            | "darts"
            | "gluonts"
            | "pmdarima"
            | "tsfresh"
            | "kats"
            | "orbit"
            | "merlion"
            | "autots"
            | "greykite"
            | "statsforecast"
            | "mlforecast"
            | "hierarchicalforecast"
            | "neuralforecast"
            | "tslearn"
            | "stumpy"
            | "pytorch_forecasting"
            | "pytorchforecasting"
            | "flow_forecast"
            | "adtk"
            | "ruptures"
            // Probabilistic programming / Bayesian MCMC forever leftovers after
            // time-series / forecasting — Discord cannot drive PyMC / Pyro /
            // NumPyro / CmdStanPy / … that sit forever on MCMC sampling,
            // NUTS warm-up, or variational inference hold loops (distinct from
            // already-blocked Prophet/sktime forecasting and
            // torchtune/ctransformers LLM trainers — these are continuous
            // Bayesian / probabilistic-programming hold loops).
            | "pymc"
            | "pymc3"
            | "pymc4"
            | "pyro"
            | "pyro_ppl"
            | "numpyro"
            | "cmdstan"
            | "cmdstanpy"
            | "pystan"
            | "arviz"
            | "bambi"
            | "aesara"
            | "pytensor"
            | "beanmachine"
            | "edward2"
            | "edward"
            | "tensorflow_probability"
            | "tfp"
            | "blackjax"
            | "nutpie"
            | "emcee"
            | "dynesty"
            | "nestle"
            | "ultranest"
            // Mathematical optimization / MIP / SDP forever leftovers after
            // probabilistic programming / Bayesian MCMC — Discord cannot drive
            // CVXPY / PuLP / OR-Tools / Gurobi / … that sit forever on large
            // convex / mixed-integer / SDP solve hold loops (distinct from
            // already-blocked PyMC/Pyro MCMC samplers and
            // torchtune/ctransformers LLM trainers — these are continuous
            // mathematical-optimization hold loops).
            | "cvxpy"
            | "cvxopt"
            | "pulp"
            | "ortools"
            | "gurobipy"
            | "mosek"
            | "casadi"
            | "pyomo"
            | "gekko"
            | "cylp"
            | "pyscipopt"
            | "mip"
            | "python_mip"
            | "highspy"
            | "highs"
            | "coptpy"
            | "xpress"
            | "docplex"
            | "amplpy"
            | "optlang"
            | "osqp"
            | "ecos"
            | "scs"
            | "clarabel"
            | "qpsolvers"
            | "rsome"
            | "picos"
            // SAT / SMT / constraint programming forever leftovers after
            // mathematical optimization / MIP / SDP — Discord cannot drive
            // Z3 / CVC5 / PySAT / MiniZinc / Clingo / … that sit forever on
            // large SAT / SMT / ASP / CSP solve hold loops (distinct from
            // already-blocked CVXPY/PuLP/OR-Tools MIP/SDP solvers and
            // PyMC/Pyro MCMC samplers — these are continuous
            // SAT/SMT/constraint-programming hold loops).
            | "z3"
            | "z3solver"
            | "z3_solver"
            | "cvc5"
            | "yices"
            | "yices2"
            | "pysat"
            | "python_sat"
            | "minizinc"
            | "pymzn"
            | "numberjack"
            | "python_constraint"
            | "constraint"
            | "clingo"
            | "clingcon"
            | "potassco"
            | "pycosat"
            | "pysmt"
            | "bitwuzla"
            | "boolector"
            | "mathsat"
            | "glucose"
            | "kissat"
            | "cadical"
            | "minisat"
            | "clasp"
            | "gringo"
            | "sugar"
            // Formal verification / theorem proving / model checking forever
            // leftovers after SAT / SMT / constraint programming — Discord
            // cannot drive Lean / Coq / Isabelle / TLA+ / Alloy / SPIN / …
            // that sit forever on interactive proof search or model-check
            // state exploration (distinct from already-blocked Z3/CVC5/PySAT
            // SAT/SMT solvers and CVXPY MIP/SDP — these are continuous
            // theorem-proving / model-checking hold loops).
            | "lean"
            | "lean4"
            | "leanprover"
            | "lean_dojo"
            | "coq"
            | "coqide"
            | "rocq"
            | "isabelle"
            | "isabelle_client"
            | "tla"
            | "tlaplus"
            | "tlaps"
            | "tlc"
            | "pytla"
            | "alloy"
            | "alloy4"
            | "spin"
            | "pyspin"
            | "cbmc"
            | "esbmc"
            | "why3"
            | "frama_c"
            | "framac"
            | "dafny"
            | "klee"
            | "vampire"
            | "eprover"
            | "prover9"
            | "spass"
            | "cvc4"
            | "alectryon"
            | "mathlib"
            // Computer algebra / symbolic mathematics forever leftovers after
            // formal verification / theorem proving — Discord cannot drive
            // SymPy / Sage / GAP / Singular / Maxima / PARI / … that sit
            // forever on interactive CAS sessions or hard symbolic search
            // (distinct from already-blocked Lean/Coq/Isabelle theorem
            // provers and Z3/CVC5 SAT/SMT — these are continuous symbolic
            // algebra / Gröbner / integral hold loops).
            | "sympy"
            | "sage"
            | "sagemath"
            | "sage_all"
            | "gap"
            | "gappy"
            | "libgap"
            | "singular"
            | "pysingular"
            | "maxima"
            | "pymaxima"
            | "giac"
            | "giacpy"
            | "pari"
            | "cypari"
            | "cypari2"
            | "flint"
            | "python_flint"
            | "pyflint"
            | "macaulay2"
            | "macaulay"
            | "cadabra"
            | "cadabra2"
            | "polymake"
            | "pypolymake"
            | "normaliz"
            | "pynormaliz"
            | "wolfram"
            | "wolframclient"
            | "mathematica"
            | "octave"
            | "oct2py"
            | "fricas"
            | "openaxiom"
            // Control systems / dynamical systems / ODE-DAE forever leftovers
            // after computer algebra / symbolic mathematics — Discord cannot
            // drive python-control / slycot / do-mpc / acados / Assimulo /
            // FMU / Modelica / … that sit forever on interactive LTI sessions,
            // MPC horizons, or stiff ODE-DAE integrators (distinct from
            // already-blocked SymPy/Sage CAS and CVXPY/CasADi MIP — these are
            // continuous plant / controller / simulator hold loops).
            | "control"
            | "python_control"
            | "pythoncontrol"
            | "slycot"
            | "harold"
            | "do_mpc"
            | "dompc"
            | "acados"
            | "acados_template"
            | "rockit"
            | "mpcpy"
            | "matlab"
            | "matlab_engine"
            | "matlabengine"
            | "underactuated"
            | "pydy"
            | "pydae"
            | "assimulo"
            | "sundials"
            | "scikits_odes"
            | "odespy"
            | "diffeqpy"
            | "jitcdde"
            | "jitcode"
            | "pydelay"
            | "pyodesys"
            | "pyfmi"
            | "fmpy"
            | "omc"
            | "ompython"
            | "modelica"
            | "dymola"
            // Circuit SPICE / EDA / HDL forever leftovers after control
            // systems / dynamical ODE-DAE — Discord cannot drive PySpice /
            // ngspice / Ahkab / SKiDL / GDSFactory / cocotb / Amaranth / …
            // that sit forever on transient SPICE sims, layout DRC, or HDL
            // testbench event loops (distinct from already-blocked
            // python-control / Assimulo plant sims and Qiskit quantum
            // circuit sims — these are classical electronics netlist /
            // PCB / silicon hold loops).
            | "pyspice"
            | "spice"
            | "spiceypy"
            | "ngspice"
            | "pyngspice"
            | "ahkab"
            | "lcapy"
            | "skidl"
            | "pyeda"
            | "gdsfactory"
            | "gdstk"
            | "gdspy"
            | "phidl"
            | "kicad"
            | "pcbnew"
            | "eeschema"
            | "pykicad"
            | "skrf"
            | "scikit_rf"
            | "qucs"
            | "qucsator"
            | "xyce"
            | "pyxyce"
            | "ltspice"
            | "pyltspice"
            | "hspice"
            | "myhdl"
            | "cocotb"
            | "amaranth"
            | "nmigen"
            | "pyrtl"
            | "pyverilog"
            | "siliconcompiler"
            | "openlane"
            | "openroad"
            | "yosys"
            // Parametric CAD / mechanical design forever leftovers after
            // circuit SPICE / EDA / HDL — Discord cannot drive FreeCAD /
            // CadQuery / build123d / pythonOCC / Rhino / … that sit forever
            // on interactive CAD documents, GUI/document servers, or
            // parametric rebuild hold loops (distinct from already-blocked
            // KiCad/GDSFactory electronics layout and Blender/trimesh mesh
            // tools — these are continuous mechanical CAD / BREP hold loops).
            | "freecad"
            | "cadquery"
            | "build123d"
            | "solidpython"
            | "solidpython2"
            | "pythonocc"
            | "pythonocc_core"
            | "occ"
            | "ocp"
            | "cq_editor"
            | "cqgi"
            | "cqparts"
            | "cqmore"
            | "jupyter_cadquery"
            | "cadquery_ocp"
            | "pyocct"
            | "rhino3dm"
            | "rhinoscriptsyntax"
            | "rhino"
            | "ghpython"
            | "compas"
            | "compas_cad"
            | "specklepy"
            | "speckle"
            | "ifcopenshell"
            | "ifc"
            | "ezdxf"
            | "pymadcad"
            | "madcad"
            | "pya"
            | "klayout"
            // Power systems / electrical grid forever leftovers after
            // parametric CAD / mechanical design — Discord cannot drive
            // pandapower / PyPSA / Grid2Op / OpenDSS / … that sit forever
            // on power-flow solves, contingency scans, or grid RL env
            // step loops (distinct from already-blocked KiCad/SPICE
            // circuit EDA and FreeCAD/CadQuery mechanical CAD — these are
            // continuous transmission / distribution grid hold loops).
            | "pandapower"
            | "pypower"
            | "pypsa"
            | "grid2op"
            | "grid2op_env"
            | "powergridmodel"
            | "power_grid_model"
            | "opendssdirect"
            | "opendss"
            | "dss"
            | "pydss"
            | "pandapipes"
            | "andes"
            | "gridlabd"
            | "gridlab_d"
            | "psst"
            | "cimpy"
            | "powerfactory"
            | "digsilent"
            | "matpower"
            | "oct2matpower"
            | "entsoe"
            | "entsoe_py"
            | "electricitymap"
            | "pypsa_eur"
            | "pypsa_earth"
            // Network simulation / SDN / network emulator forever leftovers
            // after power systems / electrical grid — Discord cannot drive
            // Mininet / ns-3 / OMNeT++ / Ryu / … that sit forever on
            // topology emulators, SDN controller event loops, or packet
            // discrete-event sims (distinct from already-blocked
            // pandapower electrical grids and scapy/pyshark packet
            // capture — these are continuous network-emu / SDN hold
            // loops).
            | "mininet"
            | "mininet_wifi"
            | "containernet"
            | "comnetsemu"
            | "ns3"
            | "ns"
            | "nsnam"
            | "omnetpp"
            | "omnet"
            | "inet"
            | "ryu"
            | "ryu_manager"
            | "pox"
            | "faucet"
            | "os_ken"
            | "osken"
            | "p4runtime"
            | "bmv2"
            | "behavioral_model"
            | "simple_switch"
            | "simple_switch_grpc"
            | "gns3"
            | "gns3server"
            | "core_emu"
            | "coreemu"
            | "imunes"
            | "kathara"
            | "netkit"
            | "vnx"
            | "dynamips"
            | "iouyap"
            | "vpcs"
            | "unetlab"
            | "eve_ng"
            | "eveng"
            // Software-defined radio / wireless PHY / RF forever leftovers
            // after network simulation / SDN — Discord cannot drive
            // GNU Radio / SoapySDR / RTL-SDR / UHD / … that sit forever on
            // IQ capture loops, flowgraph runtimes, or RF GUI front-ends
            // (distinct from already-blocked mininet/ns-3 network emulators
            // and scapy/pyshark packet capture — these are continuous
            // SDR / wireless-PHY hold loops).
            | "gnuradio"
            | "gnuradio_core"
            | "gnuradio_runtime"
            | "gnuradio_qtgui"
            | "gnuradio_companion"
            | "grc"
            | "osmosdr"
            | "gr_osmosdr"
            | "soapysdr"
            | "soapy"
            | "pyrtlsdr"
            | "rtlsdr"
            | "rtl_sdr"
            | "hackrf"
            | "pyhackrf"
            | "uhd"
            | "usrp"
            | "bladerf"
            | "pybladerf"
            | "limesdr"
            | "limesuite"
            | "lime"
            | "sigmf"
            | "inspectrum"
            | "gqrx"
            | "cubicsdr"
            | "sdrangel"
            | "sdrpp"
            | "redhawk"
            | "pyadi"
            | "pyadi_iio"
            | "adi"
            | "iio"
            | "libiio"
            | "pysdr"
            | "digital_rf"
            | "radioconda"
            // Robotics middleware / ROS forever leftovers after SDR /
            // wireless PHY / RF — Discord cannot drive rospy / rclpy /
            // Gazebo / RViz / MoveIt / Nav2 / Webots / … that sit forever
            // on ROS node spin, launch graphs, or robot-sim GUI loops
            // (distinct from already-blocked Gymnasium/MuJoCo RL envs and
            // GNU Radio / SoapySDR RF capture — these are continuous ROS /
            // robot-middleware hold loops).
            | "ros"
            | "rospy"
            | "rclpy"
            | "ros2"
            | "roscore"
            | "roslaunch"
            | "rosservice"
            | "rosbag"
            | "rosbag2"
            | "gazebo"
            | "gazebo_ros"
            | "gz_sim"
            | "ignition"
            | "ign_gazebo"
            | "moveit"
            | "moveit2"
            | "nav2"
            | "navigation2"
            | "webots"
            | "controller_manager"
            | "robot_state_publisher"
            | "joint_state_publisher"
            | "tf2_ros"
            | "rviz"
            | "rviz2"
            | "rqt"
            | "roslib"
            | "launch_ros"
            | "actionlib"
            | "smach"
            | "py_trees"
            | "flexbe"
            // UAV / drone / autopilot / MAVLink forever leftovers after
            // robotics middleware / ROS — Discord cannot drive pymavlink /
            // dronekit / MAVSDK / ArduPilot SITL / PX4 / AirSim / Tello /
            // Crazyflie / … that sit forever on telemetry loops, SITL
            // processes, or GCS hold loops (distinct from already-blocked
            // Gymnasium/MuJoCo RL envs and ROS / Gazebo robot middleware —
            // these are continuous UAV / autopilot / MAVLink hold loops).
            | "pymavlink"
            | "mavlink"
            | "dronekit"
            | "dronekit_sitl"
            | "mavsdk"
            | "mavsdk_server"
            | "ardupilot"
            | "ardupilotmega"
            | "px4"
            | "pypx4"
            | "mavproxy"
            | "qgroundcontrol"
            | "qgc"
            | "jmavsim"
            | "airsim"
            | "jsbsim"
            | "pyjsbsim"
            | "tellopy"
            | "djitellopy"
            | "tello"
            | "olympe"
            | "pyparrot"
            | "cflib"
            | "crazyflie"
            | "crazyflie_lib"
            | "uavcan"
            | "pycyphal"
            | "cyphal"
            | "dronecan"
            | "paparazzi"
            | "betaflight"
            | "inav"
            // automotive / CAN / traffic sim forever leftovers after
            // UAV / drone / autopilot / MAVLink — Discord cannot drive
            // python-can / cantools / CARLA / Scenic / SUMO / BeamNG /
            // OpenCDA / MetaDrive / … that sit forever on bus sniffers,
            // SITL traffic loops, or driving-sim hold loops (distinct from
            // already-blocked Gymnasium/MuJoCo RL envs, ROS / Gazebo robot
            // middleware, and UAV / MAVLink autopilot hold loops —
            // these are continuous automotive / CAN / traffic-sim hold loops).
            | "can"
            | "python_can"
            | "cantools"
            | "canmatrix"
            | "isotp"
            | "udsoncan"
            | "doipclient"
            | "doip"
            | "canopen"
            | "carla"
            | "scenic"
            | "sumo"
            | "traci"
            | "libsumo"
            | "sumolib"
            | "opencda"
            | "beamngpy"
            | "beamng"
            | "donkeycar"
            | "picarx"
            | "deepdrive"
            | "cityflow"
            | "metadrive"
            | "lgsvl"
            | "svl"
            | "nuplan"
            | "waymax"
            | "obd"
            | "python_obd"
            | "elm327"
            // industrial PLC / SCADA / building automation forever leftovers
            // after automotive / CAN / traffic sim — Discord cannot drive
            // pymodbus / OPC-UA / snap7 / BACnet / KNX / Home Assistant /
            // zigpy / pyADS / pylogix / … that sit forever on PLC polls,
            // SCADA hold loops, or home-automation event buses (distinct
            // from already-blocked Gymnasium/MuJoCo RL envs, ROS / Gazebo
            // robot middleware, UAV / MAVLink autopilot hold loops, and
            // automotive / CAN / traffic-sim hold loops — these are
            // continuous industrial / building-automation hold loops).
            | "pymodbus"
            | "modbus"
            | "modbus_tk"
            | "minimalmodbus"
            | "umodbus"
            | "opcua"
            | "asyncua"
            | "opcua_asyncio"
            | "snap7"
            | "python_snap7"
            | "pyads"
            | "bacnet"
            | "bac0"
            | "bacpypes"
            | "bacpypes3"
            | "knx"
            | "xknx"
            | "knxproj"
            | "homeassistant"
            | "home_assistant"
            | "hass"
            | "hassapi"
            | "zigpy"
            | "zha"
            | "zigbee"
            | "zwave"
            | "zwave_js"
            | "python_openzwave"
            | "openzwave"
            | "openhab"
            | "pylogix"
            | "pycomm3"
            | "cpppo"
            | "etherip"
            | "pyfirmata"
            | "firmata"
            // lab instrumentation / DAQ / T&M forever leftovers after
            // industrial PLC / SCADA / building automation — Discord cannot
            // drive PyVISA / NI-DAQmx / QCoDeS / PyMeasure / Opentrons / …
            // that sit forever on scope capture, DAQ sample loops, VISA
            // polls, or lab-robot protocol runs (distinct from already-
            // blocked pyusb/hidapi USB I/O, Firmata GPIO, and pymodbus /
            // OPC-UA PLC hold loops — these are continuous bench-instrument
            // / DAQ / lab-automation hold loops).
            | "pyvisa"
            | "pyvisa_py"
            | "pyvisa_sim"
            | "pyvisa_shell"
            | "pyvxi11"
            | "vxi11"
            | "linuxgpib"
            | "usbtmc"
            | "nidaqmx"
            | "nidaq"
            | "daqmx"
            | "nidcpower"
            | "niswitch"
            | "nifgen"
            | "pymeasure"
            | "qcodes"
            | "zhinst"
            | "labjack"
            | "pydwf"
            | "picoscope"
            | "picotech"
            | "pymoku"
            | "pyrpl"
            | "pysigrok"
            | "sigrok"
            | "opentrons"
            | "pylabrobot"
            | "pyhamilton"
            | "redpitaya"
            // CNC / 3D-print / CAM / laser forever leftovers after
            // lab instrumentation / DAQ / T&M — Discord cannot
            // drive OctoPrint / Klipper / Moonraker / GRBL / Cura /
            // PrusaSlicer / LinuxCNC / MeerK40t / … that sit forever on
            // printer-host servers, firmware loops, slicer GUIs, or CNC
            // motion hold loops (distinct from already-blocked
            // parametric CAD, Firmata GPIO, and lab-automation
            // protocol runs — these are continuous fabrication hold
            // loops).
            | "octoprint"
            | "octolapse"
            | "moonraker"
            | "klipper"
            | "klippy"
            | "klipperscreen"
            | "mainsail"
            | "fluidd"
            | "fluidnc"
            | "marlin"
            | "repetier"
            | "repetierhost"
            | "repetierserver"
            | "pronterface"
            | "pronsole"
            | "printrun"
            | "printcore"
            | "slic3r"
            | "cura"
            | "curaengine"
            | "prusaslicer"
            | "prusa_slicer"
            | "superslicer"
            | "orcaslicer"
            | "orca_slicer"
            | "bambustudio"
            | "bambu_studio"
            | "ideamaker"
            | "simplify3d"
            | "kisslicer"
            | "mattercontrol"
            | "linuxcnc"
            | "machinekit"
            | "pathpilot"
            | "grbl"
            | "grblhal"
            | "cncjs"
            | "bcnc"
            | "chilipeppr"
            | "pygcode"
            | "pycam"
            | "camotics"
            | "opencamlib"
            | "gcoordinator"
            | "fullcontrol"
            | "meerk40t"
            | "visicut"
            | "laserweb"
            | "prusalink"
            | "prusa_connect"
            | "octoeverywhere"
            | "obico"
            | "thespaghettidetective"
            | "spaghetti_detective"
            | "simplyprint"
            | "astroprint"
            // Algorithmic trading / crypto-bot forever leftovers after
            // CNC / 3D-print / CAM / laser — Discord cannot drive
            // Freqtrade / Hummingbot / Jesse / OctoBot / vn.py / …
            // that sit forever on live trade loops, exchange websocket
            // feeds, or broker hold sessions (distinct from already-blocked
            // CNC printer hosts and lab-automation protocol runs — these
            // are continuous market / order-loop hold loops).
            | "freqtrade"
            | "hummingbot"
            | "jesse"
            | "octobot"
            | "passivbot"
            | "cryptofeed"
            | "ib_insync"
            | "ibapi"
            | "vnpy"
            | "rqalpha"
            | "blankly"
            | "tensortrade"
            | "qlib"
            | "nautilus_trader"
            | "nautilus"
            | "enigma_catalyst"
            | "quantconnect"
            | "lean_cli"
            | "alpaca_trade_api"
            | "python_binance"
            | "binance"
            | "unicorn_binance_websocket_api"
            | "kucoin"
            | "krakenex"
            | "easytrader"
            | "futu"
            // Modern chat / social bot SDK forever leftovers after
            // algorithmic trading / crypto-bot — Discord cannot drive
            // discord.py / Telegram / Slack / Matrix / Twitch bots that
            // sit forever on gateway websocket, long-poll, or stream
            // hold loops (distinct from already-blocked IRC/XMPP chat
            // bots and Freqtrade/Hummingbot market loops — these are
            // continuous modern IM / social-bot event loops).
            | "discord"
            | "discord_py"
            | "nextcord"
            | "disnake"
            | "hikari"
            | "interactions"
            | "pycord"
            | "telegram"
            | "telebot"
            | "aiogram"
            | "pyrogram"
            | "hydrogram"
            | "telethon"
            | "slack_bolt"
            | "slack_sdk"
            | "twitchio"
            | "nonebot"
            | "nonebot2"
            | "nio"
            | "matrix_nio"
            | "mautrix"
            | "mastodon"
            | "tweepy"
            | "praw"
            | "asyncpraw"
    ) || // Forever servers (exact or submodules).
        full == "http.server"
        || full.starts_with("http.server.")
        || full == "xmlrpc.server"
        || full.starts_with("xmlrpc.server.")
        || full == "wsgiref.simple_server"
        || full.starts_with("wsgiref.simple_server.")
        || full.starts_with("idlelib.")
        || full.starts_with("uvicorn.")
        || full.starts_with("gunicorn.")
        || full.starts_with("waitress.")
        || full.starts_with("daphne.")
        || full.starts_with("hypercorn.")
        || full.starts_with("granian.")
        || full.starts_with("flask.")
        || full.starts_with("django.")
        || full.starts_with("aiohttp.")
        || full.starts_with("tornado.")
        || full.starts_with("bottle.")
        || full.starts_with("cherrypy.")
        || full.starts_with("cheroot.")
        || full.starts_with("sanic.")
        || full.starts_with("quart.")
        || full.starts_with("werkzeug.")
        || full.starts_with("starlette.")
        || full.starts_with("fastapi.")
        || full.starts_with("twisted.")
        || full.starts_with("falcon.")
        || full.starts_with("litestar.")
        || full.starts_with("blacksheep.")
        || full.starts_with("streamlit.")
        || full.starts_with("gradio.")
        || full.starts_with("dash.")
        || full.starts_with("jupyter.")
        || full.starts_with("jupyterlab.")
        || full.starts_with("notebook.")
        || full.starts_with("jupyter_server.")
        || full.starts_with("bokeh.")
        || full.starts_with("panel.")
        || full.starts_with("nicegui.")
        || full.starts_with("reflex.")
        || full.starts_with("tensorboard.")
        || full.starts_with("mlflow.")
        || full.starts_with("marimo.")
        || full.starts_with("flet.")
        || full.starts_with("voila.")
        || full.starts_with("pydoc.")
        || full.starts_with("tkinter.")
        || full.starts_with("turtle.")
        || full.starts_with("turtledemo.")
        || full.starts_with("pygame.")
        || full.starts_with("arcade.")
        || full.starts_with("pyglet.")
        || full.starts_with("wx.")
        || full.starts_with("kivy.")
        || full.starts_with("pyqt5.")
        || full.starts_with("pyqt6.")
        || full.starts_with("pyside2.")
        || full.starts_with("pyside6.")
        || full.starts_with("dearpygui.")
        || full.starts_with("customtkinter.")
        || full.starts_with("multiprocessing.forkserver.")
        || full.starts_with("multiprocessing.resource_tracker.")
        || full.starts_with("webbrowser.")
        || full.starts_with("antigravity.")
        || full.starts_with("bpython.")
        || full.starts_with("celery.")
        || full.starts_with("rq.")
        || full.starts_with("dramatiq.")
        || full.starts_with("huey.")
        || full.starts_with("arq.")
        || full.starts_with("watchfiles.")
        || full.starts_with("watchdog.")
        || full.starts_with("flower.")
        || full.starts_with("prefect.")
        || full.starts_with("airflow.")
        || full.starts_with("dagster.")
        || full.starts_with("luigi.")
        || full.starts_with("locust.")
        || full.starts_with("mitmproxy.")
        || full.starts_with("mitmdump.")
        || full.starts_with("mitmweb.")
        || full.starts_with("scrapy.")
        || full.starts_with("honcho.")
        || full.starts_with("foreman.")
        || full.starts_with("ray.")
        || full.starts_with("dask.")
        || full.starts_with("pyspark.")
        || full.starts_with("ipyparallel.")
        || full.starts_with("supervisor.")
        || full.starts_with("supervisord.")
        || full.starts_with("circus.")
        || full.starts_with("vllm.")
        || full.starts_with("sglang.")
        || full.starts_with("llama_cpp.")
        || full.starts_with("bentoml.")
        || full.starts_with("mlserver.")
        || full.starts_with("mosec.")
        || full.starts_with("torchserve.")
        || full.starts_with("text_generation_server.")
        || full.starts_with("lmdeploy.")
        || full.starts_with("openllm.")
        || full.starts_with("infinity.")
        || full.starts_with("infinity_emb.")
        || full.starts_with("tensorrt_llm.")
        || full.starts_with("trtllm.")
        || full.starts_with("chromadb.")
        || full.starts_with("chroma.")
        || full.starts_with("qdrant.")
        || full.starts_with("milvus.")
        || full.starts_with("weaviate.")
        || full.starts_with("txtai.")
        || full.starts_with("lancedb.")
        || full.starts_with("deeplake.")
        || full.starts_with("debugpy.")
        || full.starts_with("ptvsd.")
        || full.starts_with("pydevd.")
        || full.starts_with("remote_pdb.")
        || full.starts_with("web_pdb.")
        || full.starts_with("pudb.")
        || full.starts_with("ipdb.")
        || full.starts_with("wdb.")
        || full.starts_with("rpdb.")
        || full.starts_with("mkdocs.")
        || full.starts_with("sphinx_autobuild.")
        || full.starts_with("livereload.")
        || full.starts_with("pelican.")
        || full.starts_with("lektor.")
        || full.starts_with("nikola.")
        || full.starts_with("grip.")
        || full.starts_with("httpbin.")
        || full.starts_with("moto.")
        || full.starts_with("moto_server.")
        || full.starts_with("localstack.")
        || full.starts_with("localstack_core.")
        || full.starts_with("minio.")
        || full.starts_with("pyngrok.")
        || full.starts_with("sshtunnel.")
        || full.starts_with("pytest_httpserver.")
        || full.starts_with("wiremock.")
        || full.starts_with("proxy.")
        || full.starts_with("pproxy.")
        || full.starts_with("shadowsocks.")
        || full.starts_with("sslocal.")
        || full.starts_with("ssserver.")
        || full.starts_with("aiosmtpd.")
        || full.starts_with("pyftpdlib.")
        || full.starts_with("amqtt.")
        || full.starts_with("hbmqtt.")
        || full.starts_with("gmqtt.")
        || full.starts_with("dnslib.")
        || full.starts_with("rpyc.")
        || full.starts_with("pyro4.")
        || full.starts_with("pyro5.")
        || full.starts_with("zerorpc.")
        || full.starts_with("nameko.")
        || full.starts_with("grpclib.")
        || full.starts_with("aiogrpc.")
        || full.starts_with("grpc_tools.")
        || full.starts_with("thriftpy2.")
        || full.starts_with("jsonrpclib.")
        || full.starts_with("jsonrpclib_pelix.")
        || full.starts_with("pika.")
        || full.starts_with("kombu.")
        || full.starts_with("aio_pika.")
        || full.starts_with("aiokafka.")
        || full.starts_with("kafka.")
        || full.starts_with("redis.")
        || full.starts_with("aredis.")
        || full.starts_with("aioredis.")
        || full.starts_with("nats.")
        || full.starts_with("pulsar.")
        || full.starts_with("memcached.")
        || full.starts_with("pymemcache.")
        || full.starts_with("etcd3.")
        || full.starts_with("consul.")
        || full.starts_with("kazoo.")
        || full.starts_with("websockets.")
        || full.starts_with("websocket.")
        || full.starts_with("socketio.")
        || full.starts_with("python_socketio.")
        || full.starts_with("engineio.")
        || full.starts_with("python_engineio.")
        || full.starts_with("zmq.")
        || full.starts_with("pyzmq.")
        || full.starts_with("nng.")
        || full.starts_with("pynng.")
        || full.starts_with("nanomsg.")
        || full.starts_with("pgcli.")
        || full.starts_with("mycli.")
        || full.starts_with("litecli.")
        || full.starts_with("iredis.")
        || full.starts_with("mssql_cli.")
        || full.starts_with("sqlcl.")
        // pyserial miniterm: forever serial-port monitor leftover after DB TUIs —
        // Discord cannot drive a TTY that waits on serial I/O forever.
        || full == "serial.tools.miniterm"
        || full.starts_with("serial.tools.miniterm.")
        || full.starts_with("duckdb.")
        || full.starts_with("harlequin.")
        || full.starts_with("visidata.")
        || full.starts_with("textual.")
        || full.starts_with("urwid.")
        || full.starts_with("asciimatics.")
        || full.starts_with("npyscreen.")
        || full.starts_with("jupyter_console.")
        || full.starts_with("xonsh.")
        || full.starts_with("pywebview.")
        || full.starts_with("webview.")
        || full.starts_with("eel.")
        || full.starts_with("cefpython3.")
        || full.starts_with("flaskwebgui.")
        || full.starts_with("rumps.")
        || full.starts_with("pystray.")
        || full.starts_with("pynput.")
        || full.starts_with("keyboard.")
        || full.starts_with("mouse.")
        || full.starts_with("pyautogui.")
        || full.starts_with("pydirectinput.")
        || full.starts_with("mouseinfo.")
        || full.starts_with("pywinauto.")
        || full.starts_with("atomacos.")
        || full.starts_with("atomac.")
        || full.starts_with("autopy.")
        || full.starts_with("speech_recognition.")
        || full.starts_with("vosk.")
        || full.starts_with("sounddevice.")
        || full.starts_with("pyaudio.")
        || full.starts_with("pvporcupine.")
        || full.starts_with("pvrecorder.")
        || full.starts_with("pyttsx3.")
        || full.starts_with("bleak.")
        || full.starts_with("bluepy.")
        || full.starts_with("pybluez.")
        || full.starts_with("bleson.")
        || full.starts_with("adafruit_ble.")
        || full.starts_with("zeroconf.")
        || full.starts_with("netdisco.")
        || full.starts_with("pybonjour.")
        || full.starts_with("pyusb.")
        || full.starts_with("usb.")
        || full.starts_with("usb1.")
        || full.starts_with("libusb1.")
        || full.starts_with("hid.")
        || full.starts_with("hidapi.")
        || full.starts_with("easyhid.")
        || full.starts_with("cython_hidapi.")
        || full.starts_with("scapy.")
        || full.starts_with("pyshark.")
        || full.starts_with("pcapy.")
        || full.starts_with("pcapyplus.")
        || full.starts_with("pypcap.")
        || full.starts_with("netfilterqueue.")
        || full.starts_with("nflog.")
        || full.starts_with("selenium.")
        || full.starts_with("playwright.")
        || full.starts_with("splinter.")
        || full.starts_with("pyppeteer.")
        || full.starts_with("seleniumwire.")
        || full.starts_with("helium.")
        || full.starts_with("mss.")
        || full.starts_with("dxcam.")
        || full.starts_with("bettercam.")
        || full.starts_with("pyscreenshot.")
        || full.starts_with("desktopmagic.")
        || full.starts_with("python_mss.")
        || full.starts_with("cv2.")
        || full.starts_with("opencv.")
        || full.starts_with("picamera.")
        || full.starts_with("picamera2.")
        || full.starts_with("pygrabber.")
        || full.starts_with("v4l2capture.")
        || full.starts_with("simplecv.")
        || full.starts_with("moviepy.")
        || full.starts_with("imageio.")
        || full.starts_with("imageio_ffmpeg.")
        || full.starts_with("av.")
        || full.starts_with("skvideo.")
        || full.starts_with("vidgear.")
        || full.starts_with("decord.")
        || full.starts_with("ffmpeg.")
        || full.starts_with("pyffmpeg.")
        || full.starts_with("yt_dlp.")
        || full.starts_with("youtube_dl.")
        || full.starts_with("pytube.")
        || full.starts_with("you_get.")
        || full.starts_with("streamlink.")
        || full.starts_with("gallery_dl.")
        || full.starts_with("libtorrent.")
        || full.starts_with("python_libtorrent.")
        || full.starts_with("aria2p.")
        || full.starts_with("transmission_rpc.")
        || full.starts_with("transmissionrpc.")
        || full.starts_with("qbittorrentapi.")
        || full.starts_with("deluge.")
        || full.starts_with("deluge_client.")
        || full.starts_with("sabnzbd.")
        || full.starts_with("nzbget.")
        || full.starts_with("nzbhydra.")
        || full.starts_with("nzbhydra2.")
        || full.starts_with("pynewsreader.")
        || full.starts_with("sabnzbdapi.")
        || full.starts_with("irc.")
        || full.starts_with("pydle.")
        || full.starts_with("sopel.")
        || full.starts_with("limnoria.")
        || full.starts_with("slixmpp.")
        || full.starts_with("sleekxmpp.")
        || full.starts_with("offlineimap.")
        || full.starts_with("getmail.")
        || full.starts_with("mailpile.")
        || full.starts_with("imapclient.")
        || full.starts_with("imapfw.")
        || full.starts_with("alot.")
        || full.starts_with("vdirsyncer.")
        || full.starts_with("caldav.")
        || full.starts_with("carddav.")
        || full.starts_with("khal.")
        || full.starts_with("todoman.")
        || full.starts_with("radicale.")
        || full.starts_with("wsgidav.")
        || full.starts_with("webdav3.")
        || full.starts_with("webdavclient3.")
        || full.starts_with("pywebdav.")
        || full.starts_with("pywebdav3.")
        || full.starts_with("nextcloud.")
        || full.starts_with("nextcloud_client.")
        || full.starts_with("owncloud.")
        || full.starts_with("owncloud_client.")
        || full.starts_with("dropbox.")
        || full.starts_with("seafile.")
        || full.starts_with("duplicity.")
        || full.starts_with("borgbackup.")
        || full.starts_with("borg.")
        || full.starts_with("rdiff_backup.")
        || full.starts_with("bup.")
        || full.starts_with("attic.")
        || full.starts_with("syncthing.")
        || full.starts_with("pysyncthing.")
        || full.starts_with("dirsync.")
        || full.starts_with("gitannex.")
        || full.starts_with("git_annex.")
        || full.starts_with("foldersync.")
        || full.starts_with("fusepy.")
        || full.starts_with("pyfuse3.")
        || full.starts_with("llfuse.")
        || full.starts_with("fuse.")
        || full.starts_with("s3fs.")
        || full.starts_with("gcsfs.")
        || full.starts_with("sshfs.")
        || full.starts_with("rdpy.")
        || full.starts_with("pyrdp.")
        || full.starts_with("vncdotool.")
        || full.starts_with("pyvnc.")
        || full.starts_with("pyvnc2swf.")
        || full.starts_with("novnc.")
        || full.starts_with("xpra.")
        || full.starts_with("openvpn.")
        || full.starts_with("openvpn3.")
        || full.starts_with("openconnect.")
        || full.starts_with("sshuttle.")
        || full.starts_with("softether.")
        || full.starts_with("softether_vpn.")
        || full.starts_with("pritunl.")
        || full.starts_with("outline_vpn.")
        || full.starts_with("tor.")
        || full.starts_with("stem.")
        || full.starts_with("txtorcon.")
        || full.starts_with("nyx.")
        || full.starts_with("onionbalance.")
        || full.starts_with("torsocks.")
        || full.starts_with("torpy.")
        || full.starts_with("pytor.")
        || full.starts_with("i2p.")
        || full.starts_with("i2plib.")
        || full.starts_with("pyi2p.")
        || full.starts_with("freenet.")
        || full.starts_with("ipfs.")
        || full.starts_with("ipfshttpclient.")
        || full.starts_with("ipfsapi.")
        || full.starts_with("aioipfs.")
        || full.starts_with("kubo.")
        || full.starts_with("hypercore.")
        || full.starts_with("hyperdrive.")
        || full.starts_with("dat.")
        || full.starts_with("bitcoin.")
        || full.starts_with("bitcoinrpc.")
        || full.starts_with("bitcoinlib.")
        || full.starts_with("bitcoind.")
        || full.starts_with("ethereum.")
        || full.starts_with("web3.")
        || full.starts_with("geth.")
        || full.starts_with("ganache.")
        || full.starts_with("ganache_cli.")
        || full.starts_with("brownie.")
        || full.starts_with("solana.")
        || full.starts_with("substrate.")
        || full.starts_with("xmrig.")
        || full.starts_with("ethminer.")
        || full.starts_with("minerd.")
        || full.starts_with("cpuminer.")
        || full.starts_with("cgminer.")
        || full.starts_with("bfgminer.")
        || full.starts_with("nbminer.")
        || full.starts_with("nicehash.")
        || full.starts_with("mining.")
        || full.starts_with("pyminers.")
        || full.starts_with("boinc.")
        || full.starts_with("pyboinc.")
        || full.starts_with("boinc_client.")
        || full.starts_with("boinccmd.")
        || full.starts_with("foldingathome.")
        || full.starts_with("fahclient.")
        || full.starts_with("fah.")
        || full.starts_with("worldcommunitygrid.")
        || full.starts_with("gridrepublic.")
        || full.starts_with("charityengine.")
        || full.starts_with("htcondor.")
        || full.starts_with("condor.")
        || full.starts_with("pyslurm.")
        || full.starts_with("slurm.")
        || full.starts_with("pbs.")
        || full.starts_with("torque.")
        || full.starts_with("pbspro.")
        || full.starts_with("sge.")
        || full.starts_with("gridscheduler.")
        || full.starts_with("drmaa.")
        || full.starts_with("lsf.")
        || full.starts_with("openlava.")
        || full.starts_with("snakemake.")
        || full.starts_with("nextflow.")
        || full.starts_with("cromwell.")
        || full.starts_with("flyte.")
        || full.starts_with("flytekit.")
        || full.starts_with("kedro.")
        || full.starts_with("cwltool.")
        || full.starts_with("toil.")
        || full.starts_with("pegasus.")
        || full.starts_with("bpipe.")
        || full.starts_with("wandb.")
        || full.starts_with("neptune.")
        || full.starts_with("neptune_client.")
        || full.starts_with("aim.")
        || full.starts_with("sacred.")
        || full.starts_with("sacredboard.")
        || full.starts_with("clearml.")
        || full.starts_with("clearml_agent.")
        || full.starts_with("comet_ml.")
        || full.starts_with("comet.")
        || full.starts_with("optuna.")
        || full.starts_with("optuna_dashboard.")
        || full.starts_with("guildai.")
        || full.starts_with("determined.")
        || full.starts_with("autosklearn.")
        || full.starts_with("tpot.")
        || full.starts_with("nni.")
        || full.starts_with("nnictl.")
        || full.starts_with("flaml.")
        || full.starts_with("autogluon.")
        || full.starts_with("hyperopt.")
        || full.starts_with("h2o.")
        || full.starts_with("pycaret.")
        || full.starts_with("ludwig.")
        || full.starts_with("keras_tuner.")
        || full.starts_with("kerastuner.")
        || full.starts_with("deepspeed.")
        || full.starts_with("horovod.")
        || full.starts_with("lightning.")
        || full.starts_with("pytorch_lightning.")
        || full.starts_with("accelerate.")
        || full.starts_with("fairscale.")
        || full.starts_with("megatron.")
        || full.starts_with("megatron_lm.")
        || full.starts_with("colossalai.")
        || full.starts_with("composer.")
        || full.starts_with("torchelastic.")
        || full.starts_with("axolotl.")
        || full.starts_with("unsloth.")
        || full.starts_with("trl.")
        || full.starts_with("peft.")
        || full.starts_with("llamafactory.")
        || full.starts_with("llama_factory.")
        || full.starts_with("torchtune.")
        || full.starts_with("litgpt.")
        || full.starts_with("openrlhf.")
        || full.starts_with("lmflow.")
        || full.starts_with("skypilot.")
        || full.starts_with("ollama.")
        || full.starts_with("gpt4all.")
        || full.starts_with("koboldai.")
        || full.starts_with("koboldcpp.")
        || full.starts_with("exllama.")
        || full.starts_with("exllamav2.")
        || full.starts_with("ctransformers.")
        || full.starts_with("text_generation_webui.")
        || full.starts_with("textgen.")
        || full.starts_with("fastchat.")
        || full.starts_with("fschat.")
        || full.starts_with("comfyui.")
        || full.starts_with("comfy_ui.")
        || full.starts_with("comfy.")
        || full.starts_with("invokeai.")
        || full.starts_with("fooocus.")
        || full.starts_with("stable_diffusion_webui.")
        || full.starts_with("sd_webui.")
        || full.starts_with("sdwebui.")
        || full.starts_with("a1111.")
        || full.starts_with("automatic1111.")
        || full.starts_with("webui.")
        || full.starts_with("tts.")
        || full.starts_with("coqui.")
        || full.starts_with("coqui_tts.")
        || full.starts_with("piper.")
        || full.starts_with("bark.")
        || full.starts_with("tortoise.")
        || full.starts_with("tortoise_tts.")
        || full.starts_with("melotts.")
        || full.starts_with("melo.")
        || full.starts_with("styletts.")
        || full.starts_with("styletts2.")
        || full.starts_with("openvoice.")
        || full.starts_with("xtts.")
        || full.starts_with("silero.")
        || full.starts_with("silero_tts.")
        || full.starts_with("rvc.")
        || full.starts_with("rvc_python.")
        || full.starts_with("so_vits_svc.")
        || full.starts_with("so_vits.")
        || full.starts_with("sovits.")
        || full.starts_with("softvc.")
        || full.starts_with("ddsp_svc.")
        || full.starts_with("retrieval_based_vc.")
        || full.starts_with("voice_conversion.")
        || full.starts_with("seed_vc.")
        || full.starts_with("openvpi.")
        || full.starts_with("demucs.")
        || full.starts_with("spleeter.")
        || full.starts_with("uvr.")
        || full.starts_with("uvr5.")
        || full.starts_with("audio_separator.")
        || full.starts_with("openunmix.")
        || full.starts_with("sepformer.")
        || full.starts_with("asteroid.")
        || full.starts_with("lasaft.")
        || full.starts_with("htdemucs.")
        || full.starts_with("mdxnet.")
        || full.starts_with("musicgen.")
        || full.starts_with("audiocraft.")
        || full.starts_with("stable_audio.")
        || full.starts_with("stable_audio_tools.")
        || full.starts_with("riffusion.")
        || full.starts_with("audioldm.")
        || full.starts_with("audioldm2.")
        || full.starts_with("musiclm.")
        || full.starts_with("jukebox.")
        || full.starts_with("harmonai.")
        || full.starts_with("dance_diffusion.")
        || full.starts_with("moshi.")
        || full.starts_with("whisper.")
        || full.starts_with("openai_whisper.")
        || full.starts_with("faster_whisper.")
        || full.starts_with("whisperx.")
        || full.starts_with("insanely_fast_whisper.")
        || full.starts_with("whisper_timestamped.")
        || full.starts_with("stable_whisper.")
        || full.starts_with("whisper_ctranslate2.")
        || full.starts_with("whisper_cpp.")
        || full.starts_with("whispercpp.")
        || full.starts_with("pyannote.")
        || full.starts_with("deepspeech.")
        || full.starts_with("easyocr.")
        || full.starts_with("paddleocr.")
        || full.starts_with("paddle_ocr.")
        || full.starts_with("doctr.")
        || full.starts_with("surya.")
        || full.starts_with("marker.")
        || full.starts_with("marker_pdf.")
        || full.starts_with("keras_ocr.")
        || full.starts_with("mmocr.")
        || full.starts_with("rapidocr.")
        || full.starts_with("cnocr.")
        || full.starts_with("chineseocr.")
        || full.starts_with("face_recognition.")
        || full.starts_with("deepface.")
        || full.starts_with("deep_face.")
        || full.starts_with("insightface.")
        || full.starts_with("insight_face.")
        || full.starts_with("retinaface.")
        || full.starts_with("retina_face.")
        || full.starts_with("mtcnn.")
        || full.starts_with("facenet.")
        || full.starts_with("facenet_pytorch.")
        || full.starts_with("face_rec.")
        || full.starts_with("openface.")
        || full.starts_with("ultralytics.")
        || full.starts_with("yolo.")
        || full.starts_with("yolov5.")
        || full.starts_with("yolov8.")
        || full.starts_with("yolov9.")
        || full.starts_with("yolov10.")
        || full.starts_with("yolox.")
        || full.starts_with("detectron2.")
        || full.starts_with("detectron.")
        || full.starts_with("mediapipe.")
        || full.starts_with("mmdet.")
        || full.starts_with("mmpose.")
        || full.starts_with("mmcv.")
        || full.starts_with("openpose.")
        || full.starts_with("supervision.")
        || full.starts_with("groundingdino.")
        || full.starts_with("segment_anything.")
        || full.starts_with("sam2.")
        || full.starts_with("realesrgan.")
        || full.starts_with("real_esrgan.")
        || full.starts_with("gfpgan.")
        || full.starts_with("codeformer.")
        || full.starts_with("esrgan.")
        || full.starts_with("basicvsr.")
        || full.starts_with("basicvsrpp.")
        || full.starts_with("restoreformer.")
        || full.starts_with("facexlib.")
        || full.starts_with("swinir.")
        || full.starts_with("basicsr.")
        || full.starts_with("mmedit.")
        || full.starts_with("mmagic.")
        || full.starts_with("animatediff.")
        || full.starts_with("animate_diff.")
        || full.starts_with("cogvideo.")
        || full.starts_with("cogvideox.")
        || full.starts_with("opensora.")
        || full.starts_with("open_sora.")
        || full.starts_with("zeroscope.")
        || full.starts_with("i2vgen.")
        || full.starts_with("lavie.")
        || full.starts_with("videocrafter.")
        || full.starts_with("video_crafter.")
        || full.starts_with("dynamicrafter.")
        || full.starts_with("dynami_crafter.")
        || full.starts_with("stable_video_diffusion.")
        || full.starts_with("stable_video.")
        || full.starts_with("hunyuanvideo.")
        || full.starts_with("hunyuan_video.")
        || full.starts_with("ltx_video.")
        || full.starts_with("ltxvideo.")
        || full.starts_with("text2video_zero.")
        || full.starts_with("nerfstudio.")
        || full.starts_with("nerf.")
        || full.starts_with("gaussian_splatting.")
        || full.starts_with("gaussiansplatting.")
        || full.starts_with("gsplat.")
        || full.starts_with("threestudio.")
        || full.starts_with("three_studio.")
        || full.starts_with("shap_e.")
        || full.starts_with("shape_e.")
        || full.starts_with("dreamfusion.")
        || full.starts_with("dream_fusion.")
        || full.starts_with("instant_ngp.")
        || full.starts_with("instantngp.")
        || full.starts_with("zero123.")
        || full.starts_with("zero123plus.")
        || full.starts_with("wonder3d.")
        || full.starts_with("triposr.")
        || full.starts_with("openlrm.")
        || full.starts_with("lrm.")
        || full.starts_with("open3d.")
        || full.starts_with("trimesh.")
        || full.starts_with("pymeshlab.")
        || full.starts_with("meshlab.")
        || full.starts_with("blender.")
        || full.starts_with("bpy.")
        || full.starts_with("pyrender.")
        || full.starts_with("kaolin.")
        || full.starts_with("pytorch3d.")
        || full.starts_with("pytorch_3d.")
        || full.starts_with("polyscope.")
        || full.starts_with("vedo.")
        || full.starts_with("pyvista.")
        || full.starts_with("mayavi.")
        || full.starts_with("libigl.")
        || full.starts_with("pymesher.")
        || full.starts_with("meshroom.")
        || full.starts_with("alicevision.")
        || full.starts_with("gym.")
        || full.starts_with("gymnasium.")
        || full.starts_with("mujoco.")
        || full.starts_with("pybullet.")
        || full.starts_with("isaacgym.")
        || full.starts_with("isaac_gym.")
        || full.starts_with("isaaclab.")
        || full.starts_with("isaac_lab.")
        || full.starts_with("isaacsim.")
        || full.starts_with("isaac_sim.")
        || full.starts_with("habitat.")
        || full.starts_with("habitat_sim.")
        || full.starts_with("dm_control.")
        || full.starts_with("robosuite.")
        || full.starts_with("mani_skill.")
        || full.starts_with("maniskill.")
        || full.starts_with("panda_gym.")
        || full.starts_with("stable_baselines3.")
        || full.starts_with("stable_baselines.")
        || full.starts_with("sb3.")
        || full.starts_with("mlagents.")
        || full.starts_with("mlagents_envs.")
        || full.starts_with("qiskit.")
        || full.starts_with("cirq.")
        || full.starts_with("pennylane.")
        || full.starts_with("qutip.")
        || full.starts_with("braket.")
        || full.starts_with("amazon_braket.")
        || full.starts_with("pyquil.")
        || full.starts_with("strawberryfields.")
        || full.starts_with("qibo.")
        || full.starts_with("projectq.")
        || full.starts_with("qulacs.")
        || full.starts_with("bluequbit.")
        || full.starts_with("qsharp.")
        || full.starts_with("pytket.")
        || full.starts_with("stim.")
        || full.starts_with("fenics.")
        || full.starts_with("fenicsx.")
        || full.starts_with("dolfin.")
        || full.starts_with("dolfinx.")
        || full.starts_with("firedrake.")
        || full.starts_with("sfepy.")
        || full.starts_with("ngsolve.")
        || full.starts_with("openfoam.")
        || full.starts_with("pyopenfoam.")
        || full.starts_with("su2.")
        || full.starts_with("pyansys.")
        || full.starts_with("ansys.")
        || full.starts_with("calculix.")
        || full.starts_with("getfem.")
        || full.starts_with("fipy.")
        || full.starts_with("gromacs.")
        || full.starts_with("pygromacs.")
        || full.starts_with("lammps.")
        || full.starts_with("pylammps.")
        || full.starts_with("openmm.")
        || full.starts_with("mdanalysis.")
        || full.starts_with("mdtraj.")
        || full.starts_with("hoomd.")
        || full.starts_with("hoomd_blue.")
        || full.starts_with("ase.")
        || full.starts_with("amber.")
        || full.starts_with("ambertools.")
        || full.starts_with("pytraj.")
        || full.starts_with("namd.")
        || full.starts_with("cp2k.")
        || full.starts_with("psi4.")
        || full.starts_with("pyscf.")
        || full.starts_with("nwchem.")
        || full.starts_with("scanpy.")
        || full.starts_with("anndata.")
        || full.starts_with("cellxgene.")
        || full.starts_with("cellxgene_census.")
        || full.starts_with("squidpy.")
        || full.starts_with("scvi.")
        || full.starts_with("scvi_tools.")
        || full.starts_with("muon.")
        || full.starts_with("cellrank.")
        || full.starts_with("scvelo.")
        || full.starts_with("pyscenic.")
        || full.starts_with("scanorama.")
        || full.starts_with("scrublet.")
        || full.starts_with("qiime.")
        || full.starts_with("qiime2.")
        || full.starts_with("multiqc.")
        || full.starts_with("biopython.")
        || full.starts_with("bio.")
        || full.starts_with("geopandas.")
        || full.starts_with("geemap.")
        || full.starts_with("leafmap.")
        || full.starts_with("folium.")
        || full.starts_with("osmnx.")
        || full.starts_with("rasterio.")
        || full.starts_with("fiona.")
        || full.starts_with("cartopy.")
        || full.starts_with("qgis.")
        || full.starts_with("arcgis.")
        || full.starts_with("earthengine.")
        || full.starts_with("ee.")
        || full.starts_with("planetary_computer.")
        || full.starts_with("stackstac.")
        || full.starts_with("rioxarray.")
        || full.starts_with("keplergl.")
        || full.starts_with("pydeck.")
        || full.starts_with("gdal.")
        || full.starts_with("osgeo.")
        || full.starts_with("astropy.")
        || full.starts_with("sunpy.")
        || full.starts_with("lightkurve.")
        || full.starts_with("ginga.")
        || full.starts_with("glue.")
        || full.starts_with("glueviz.")
        || full.starts_with("yt.")
        || full.starts_with("pynbody.")
        || full.starts_with("healpy.")
        || full.starts_with("ccdproc.")
        || full.starts_with("photutils.")
        || full.starts_with("regions.")
        || full.starts_with("reproject.")
        || full.starts_with("casa.")
        || full.starts_with("casatools.")
        || full.starts_with("casatasks.")
        || full.starts_with("poliastro.")
        || full.starts_with("astroquery.")
        || full.starts_with("astroplan.")
        || full.starts_with("metpy.")
        || full.starts_with("iris.")
        || full.starts_with("cfgrib.")
        || full.starts_with("cdsapi.")
        || full.starts_with("climlab.")
        || full.starts_with("siphon.")
        || full.starts_with("wrf.")
        || full.starts_with("wrf_python.")
        || full.starts_with("wrfpython.")
        || full.starts_with("pycontrails.")
        || full.starts_with("xclim.")
        || full.starts_with("climpred.")
        || full.starts_with("intake_esm.")
        || full.starts_with("pygrib.")
        || full.starts_with("eccodes.")
        || full.starts_with("herbie.")
        || full.starts_with("wetterdienst.")
        || full.starts_with("meteostat.")
        || full.starts_with("pvlib.")
        || full.starts_with("earthkit.")
        || full.starts_with("earthkit_data.")
        || full.starts_with("earthkit_meteo.")
        || full.starts_with("oceanspy.")
        || full.starts_with("gsw.")
        || full.starts_with("seawater.")
        || full.starts_with("argopy.")
        || full.starts_with("erddapy.")
        || full.starts_with("copernicusmarine.")
        || full.starts_with("motuclient.")
        || full.starts_with("motu.")
        || full.starts_with("wavespectra.")
        || full.starts_with("parcels.")
        || full.starts_with("oceanparcels.")
        || full.starts_with("pyroms.")
        || full.starts_with("croco.")
        || full.starts_with("croco_tools.")
        || full.starts_with("hycom.")
        || full.starts_with("oceancolor.")
        || full.starts_with("pyoos.")
        || full.starts_with("pocean.")
        || full.starts_with("pocean_core.")
        || full.starts_with("ioos.")
        || full.starts_with("ioos_qc.")
        || full.starts_with("oceanlyz.")
        || full.starts_with("obspy.")
        || full.starts_with("pyrocko.")
        || full.starts_with("seispy.")
        || full.starts_with("seisbench.")
        || full.starts_with("eqcorrscan.")
        || full.starts_with("snuffler.")
        || full.starts_with("msnoise.")
        || full.starts_with("pyasdf.")
        || full.starts_with("redpy.")
        || full.starts_with("hvsrpy.")
        || full.starts_with("mtpy.")
        || full.starts_with("gemlog.")
        || full.starts_with("obspyck.")
        || full.starts_with("pysep.")
        || full.starts_with("rfpy.")
        || full.starts_with("pyfk.")
        || full.starts_with("disba.")
        || full.starts_with("swprocess.")
        || full.starts_with("geopsy.")
        || full.starts_with("nsls1d.")
        || full.starts_with("pymatgen.")
        || full.starts_with("matminer.")
        || full.starts_with("atomate.")
        || full.starts_with("atomate2.")
        || full.starts_with("custodian.")
        || full.starts_with("pyxtal.")
        || full.starts_with("phonopy.")
        || full.starts_with("phono3py.")
        || full.starts_with("mp_api.")
        || full.starts_with("maggma.")
        || full.starts_with("emmet.")
        || full.starts_with("jarvis.")
        || full.starts_with("jarvis_tools.")
        || full.starts_with("sumo.")
        || full.starts_with("hiphive.")
        || full.starts_with("amset.")
        || full.starts_with("gemmi.")
        || full.starts_with("cctbx.")
        || full.starts_with("dials.")
        || full.starts_with("seekpath.")
        || full.starts_with("rdkit.")
        || full.starts_with("openbabel.")
        || full.starts_with("pybel.")
        || full.starts_with("deepchem.")
        || full.starts_with("mordred.")
        || full.starts_with("datamol.")
        || full.starts_with("meeko.")
        || full.starts_with("oddt.")
        || full.starts_with("chembl.")
        || full.starts_with("chembl_webresource_client.")
        || full.starts_with("pubchepy.")
        || full.starts_with("pubchempy.")
        || full.starts_with("padelpy.")
        || full.starts_with("indigo.")
        || full.starts_with("moleculekit.")
        || full.starts_with("prolif.")
        || full.starts_with("torchdrug.")
        || full.starts_with("dgllife.")
        || full.starts_with("chemprop.")
        || full.starts_with("molvs.")
        || full.starts_with("autodock.")
        || full.starts_with("vina.")
        || full.starts_with("smina.")
        || full.starts_with("gnina.")
        || full.starts_with("alphafold.")
        || full.starts_with("colabfold.")
        || full.starts_with("openfold.")
        || full.starts_with("esmfold.")
        || full.starts_with("omegafold.")
        || full.starts_with("helixfold.")
        || full.starts_with("rosettafold.")
        || full.starts_with("pyrosetta.")
        || full.starts_with("rosetta.")
        || full.starts_with("modeller.")
        || full.starts_with("pymol.")
        || full.starts_with("chimerax.")
        || full.starts_with("chimera.")
        || full.starts_with("nglview.")
        || full.starts_with("biotite.")
        || full.starts_with("prody.")
        || full.starts_with("proteinmpnn.")
        || full.starts_with("rfdiffusion.")
        || full.starts_with("colabdesign.")
        || full.starts_with("immunebuilder.")
        || full.starts_with("foldseek.")
        || full.starts_with("cryosparc.")
        || full.starts_with("relion.")
        || full.starts_with("nilearn.")
        || full.starts_with("nibabel.")
        || full.starts_with("dipy.")
        || full.starts_with("fmriprep.")
        || full.starts_with("ants.")
        || full.starts_with("antspyx.")
        || full.starts_with("freesurfer.")
        || full.starts_with("mne.")
        || full.starts_with("mne_bids.")
        || full.starts_with("nipype.")
        || full.starts_with("nipy.")
        || full.starts_with("brainiak.")
        || full.starts_with("mriqc.")
        || full.starts_with("qsiprep.")
        || full.starts_with("smriprep.")
        || full.starts_with("heudiconv.")
        || full.starts_with("pybids.")
        || full.starts_with("nipreps.")
        || full.starts_with("deepmeg.")
        || full.starts_with("mne_connectivity.")
        || full.starts_with("mne_nirs.")
        || full.starts_with("totalspineseg.")
        || full.starts_with("spinalcordtoolbox.")
        || full.starts_with("sct.")
        || full.starts_with("spacy.")
        || full.starts_with("stanza.")
        || full.starts_with("allennlp.")
        || full.starts_with("fairseq.")
        || full.starts_with("flair.")
        || full.starts_with("gensim.")
        || full.starts_with("nltk.")
        || full.starts_with("textblob.")
        || full.starts_with("polyglot.")
        || full.starts_with("udpipe.")
        || full.starts_with("trankit.")
        || full.starts_with("conllu.")
        || full.starts_with("coreferee.")
        || full.starts_with("neuralcoref.")
        || full.starts_with("spacy_transformers.")
        || full.starts_with("prodigy.")
        || full.starts_with("thinc.")
        || full.starts_with("weasel.")
        || full.starts_with("sacremoses.")
        || full.starts_with("sentence_transformers.")
        || full.starts_with("haystack.")
        || full.starts_with("farm.")
        || full.starts_with("spacy_legacy.")
        || full.starts_with("spacy_lookups_data.")
        || full.starts_with("prophet.")
        || full.starts_with("neuralprophet.")
        || full.starts_with("sktime.")
        || full.starts_with("darts.")
        || full.starts_with("gluonts.")
        || full.starts_with("pmdarima.")
        || full.starts_with("tsfresh.")
        || full.starts_with("kats.")
        || full.starts_with("orbit.")
        || full.starts_with("merlion.")
        || full.starts_with("autots.")
        || full.starts_with("greykite.")
        || full.starts_with("statsforecast.")
        || full.starts_with("mlforecast.")
        || full.starts_with("hierarchicalforecast.")
        || full.starts_with("neuralforecast.")
        || full.starts_with("tslearn.")
        || full.starts_with("stumpy.")
        || full.starts_with("pytorch_forecasting.")
        || full.starts_with("pytorchforecasting.")
        || full.starts_with("flow_forecast.")
        || full.starts_with("adtk.")
        || full.starts_with("ruptures.")
        || full.starts_with("pymc.")
        || full.starts_with("pymc3.")
        || full.starts_with("pymc4.")
        || full.starts_with("pyro.")
        || full.starts_with("pyro_ppl.")
        || full.starts_with("numpyro.")
        || full.starts_with("cmdstan.")
        || full.starts_with("cmdstanpy.")
        || full.starts_with("pystan.")
        || full.starts_with("arviz.")
        || full.starts_with("bambi.")
        || full.starts_with("aesara.")
        || full.starts_with("pytensor.")
        || full.starts_with("beanmachine.")
        || full.starts_with("edward2.")
        || full.starts_with("edward.")
        || full.starts_with("tensorflow_probability.")
        || full.starts_with("tfp.")
        || full.starts_with("blackjax.")
        || full.starts_with("nutpie.")
        || full.starts_with("emcee.")
        || full.starts_with("dynesty.")
        || full.starts_with("nestle.")
        || full.starts_with("ultranest.")
        || full.starts_with("cvxpy.")
        || full.starts_with("cvxopt.")
        || full.starts_with("pulp.")
        || full.starts_with("ortools.")
        || full.starts_with("gurobipy.")
        || full.starts_with("mosek.")
        || full.starts_with("casadi.")
        || full.starts_with("pyomo.")
        || full.starts_with("gekko.")
        || full.starts_with("cylp.")
        || full.starts_with("pyscipopt.")
        || full.starts_with("mip.")
        || full.starts_with("python_mip.")
        || full.starts_with("highspy.")
        || full.starts_with("highs.")
        || full.starts_with("coptpy.")
        || full.starts_with("xpress.")
        || full.starts_with("docplex.")
        || full.starts_with("amplpy.")
        || full.starts_with("optlang.")
        || full.starts_with("osqp.")
        || full.starts_with("ecos.")
        || full.starts_with("scs.")
        || full.starts_with("clarabel.")
        || full.starts_with("qpsolvers.")
        || full.starts_with("rsome.")
        || full.starts_with("picos.")
        || full.starts_with("z3.")
        || full.starts_with("z3solver.")
        || full.starts_with("z3_solver.")
        || full.starts_with("cvc5.")
        || full.starts_with("yices.")
        || full.starts_with("yices2.")
        || full.starts_with("pysat.")
        || full.starts_with("python_sat.")
        || full.starts_with("minizinc.")
        || full.starts_with("pymzn.")
        || full.starts_with("numberjack.")
        || full.starts_with("python_constraint.")
        || full.starts_with("constraint.")
        || full.starts_with("clingo.")
        || full.starts_with("clingcon.")
        || full.starts_with("potassco.")
        || full.starts_with("pycosat.")
        || full.starts_with("pysmt.")
        || full.starts_with("bitwuzla.")
        || full.starts_with("boolector.")
        || full.starts_with("mathsat.")
        || full.starts_with("glucose.")
        || full.starts_with("kissat.")
        || full.starts_with("cadical.")
        || full.starts_with("minisat.")
        || full.starts_with("clasp.")
        || full.starts_with("gringo.")
        || full.starts_with("sugar.")
        || full.starts_with("lean.")
        || full.starts_with("lean4.")
        || full.starts_with("leanprover.")
        || full.starts_with("lean_dojo.")
        || full.starts_with("coq.")
        || full.starts_with("coqide.")
        || full.starts_with("rocq.")
        || full.starts_with("isabelle.")
        || full.starts_with("isabelle_client.")
        || full.starts_with("tla.")
        || full.starts_with("tlaplus.")
        || full.starts_with("tlaps.")
        || full.starts_with("tlc.")
        || full.starts_with("pytla.")
        || full.starts_with("alloy.")
        || full.starts_with("alloy4.")
        || full.starts_with("spin.")
        || full.starts_with("pyspin.")
        || full.starts_with("cbmc.")
        || full.starts_with("esbmc.")
        || full.starts_with("why3.")
        || full.starts_with("frama_c.")
        || full.starts_with("framac.")
        || full.starts_with("dafny.")
        || full.starts_with("klee.")
        || full.starts_with("vampire.")
        || full.starts_with("eprover.")
        || full.starts_with("prover9.")
        || full.starts_with("spass.")
        || full.starts_with("cvc4.")
        || full.starts_with("alectryon.")
        || full.starts_with("mathlib.")
        || full.starts_with("sympy.")
        || full.starts_with("sage.")
        || full.starts_with("sagemath.")
        || full.starts_with("sage_all.")
        || full.starts_with("gap.")
        || full.starts_with("gappy.")
        || full.starts_with("libgap.")
        || full.starts_with("singular.")
        || full.starts_with("pysingular.")
        || full.starts_with("maxima.")
        || full.starts_with("pymaxima.")
        || full.starts_with("giac.")
        || full.starts_with("giacpy.")
        || full.starts_with("pari.")
        || full.starts_with("cypari.")
        || full.starts_with("cypari2.")
        || full.starts_with("flint.")
        || full.starts_with("python_flint.")
        || full.starts_with("pyflint.")
        || full.starts_with("macaulay2.")
        || full.starts_with("macaulay.")
        || full.starts_with("cadabra.")
        || full.starts_with("cadabra2.")
        || full.starts_with("polymake.")
        || full.starts_with("pypolymake.")
        || full.starts_with("normaliz.")
        || full.starts_with("pynormaliz.")
        || full.starts_with("wolfram.")
        || full.starts_with("wolframclient.")
        || full.starts_with("mathematica.")
        || full.starts_with("octave.")
        || full.starts_with("oct2py.")
        || full.starts_with("fricas.")
        || full.starts_with("openaxiom.")
        || full.starts_with("control.")
        || full.starts_with("python_control.")
        || full.starts_with("pythoncontrol.")
        || full.starts_with("slycot.")
        || full.starts_with("harold.")
        || full.starts_with("do_mpc.")
        || full.starts_with("dompc.")
        || full.starts_with("acados.")
        || full.starts_with("acados_template.")
        || full.starts_with("rockit.")
        || full.starts_with("mpcpy.")
        || full.starts_with("matlab.")
        || full.starts_with("matlab_engine.")
        || full.starts_with("matlabengine.")
        || full.starts_with("underactuated.")
        || full.starts_with("pydy.")
        || full.starts_with("pydae.")
        || full.starts_with("assimulo.")
        || full.starts_with("sundials.")
        || full.starts_with("scikits_odes.")
        || full.starts_with("odespy.")
        || full.starts_with("diffeqpy.")
        || full.starts_with("jitcdde.")
        || full.starts_with("jitcode.")
        || full.starts_with("pydelay.")
        || full.starts_with("pyodesys.")
        || full.starts_with("pyfmi.")
        || full.starts_with("fmpy.")
        || full.starts_with("omc.")
        || full.starts_with("ompython.")
        || full.starts_with("modelica.")
        || full.starts_with("dymola.")
        || full.starts_with("pyspice.")
        || full.starts_with("spice.")
        || full.starts_with("spiceypy.")
        || full.starts_with("ngspice.")
        || full.starts_with("pyngspice.")
        || full.starts_with("ahkab.")
        || full.starts_with("lcapy.")
        || full.starts_with("skidl.")
        || full.starts_with("pyeda.")
        || full.starts_with("gdsfactory.")
        || full.starts_with("gdstk.")
        || full.starts_with("gdspy.")
        || full.starts_with("phidl.")
        || full.starts_with("kicad.")
        || full.starts_with("pcbnew.")
        || full.starts_with("eeschema.")
        || full.starts_with("pykicad.")
        || full.starts_with("skrf.")
        || full.starts_with("scikit_rf.")
        || full.starts_with("qucs.")
        || full.starts_with("qucsator.")
        || full.starts_with("xyce.")
        || full.starts_with("pyxyce.")
        || full.starts_with("ltspice.")
        || full.starts_with("pyltspice.")
        || full.starts_with("hspice.")
        || full.starts_with("myhdl.")
        || full.starts_with("cocotb.")
        || full.starts_with("amaranth.")
        || full.starts_with("nmigen.")
        || full.starts_with("pyrtl.")
        || full.starts_with("pyverilog.")
        || full.starts_with("siliconcompiler.")
        || full.starts_with("openlane.")
        || full.starts_with("openroad.")
        || full.starts_with("yosys.")
        || full.starts_with("freecad.")
        || full.starts_with("cadquery.")
        || full.starts_with("build123d.")
        || full.starts_with("solidpython.")
        || full.starts_with("solidpython2.")
        || full.starts_with("pythonocc.")
        || full.starts_with("pythonocc_core.")
        || full.starts_with("occ.")
        || full.starts_with("ocp.")
        || full.starts_with("cq_editor.")
        || full.starts_with("cqgi.")
        || full.starts_with("cqparts.")
        || full.starts_with("cqmore.")
        || full.starts_with("jupyter_cadquery.")
        || full.starts_with("cadquery_ocp.")
        || full.starts_with("pyocct.")
        || full.starts_with("rhino3dm.")
        || full.starts_with("rhinoscriptsyntax.")
        || full.starts_with("rhino.")
        || full.starts_with("ghpython.")
        || full.starts_with("compas.")
        || full.starts_with("compas_cad.")
        || full.starts_with("specklepy.")
        || full.starts_with("speckle.")
        || full.starts_with("ifcopenshell.")
        || full.starts_with("ifc.")
        || full.starts_with("ezdxf.")
        || full.starts_with("pymadcad.")
        || full.starts_with("madcad.")
        || full.starts_with("pya.")
        || full.starts_with("klayout.")
        || full.starts_with("pandapower.")
        || full.starts_with("pypower.")
        || full.starts_with("pypsa.")
        || full.starts_with("grid2op.")
        || full.starts_with("grid2op_env.")
        || full.starts_with("powergridmodel.")
        || full.starts_with("power_grid_model.")
        || full.starts_with("opendssdirect.")
        || full.starts_with("opendss.")
        || full.starts_with("dss.")
        || full.starts_with("pydss.")
        || full.starts_with("pandapipes.")
        || full.starts_with("andes.")
        || full.starts_with("gridlabd.")
        || full.starts_with("gridlab_d.")
        || full.starts_with("psst.")
        || full.starts_with("cimpy.")
        || full.starts_with("powerfactory.")
        || full.starts_with("digsilent.")
        || full.starts_with("matpower.")
        || full.starts_with("oct2matpower.")
        || full.starts_with("entsoe.")
        || full.starts_with("entsoe_py.")
        || full.starts_with("electricitymap.")
        || full.starts_with("pypsa_eur.")
        || full.starts_with("pypsa_earth.")
        || full.starts_with("mininet.")
        || full.starts_with("mininet_wifi.")
        || full.starts_with("containernet.")
        || full.starts_with("comnetsemu.")
        || full.starts_with("ns3.")
        || full.starts_with("ns.")
        || full.starts_with("nsnam.")
        || full.starts_with("omnetpp.")
        || full.starts_with("omnet.")
        || full.starts_with("inet.")
        || full.starts_with("ryu.")
        || full.starts_with("ryu_manager.")
        || full.starts_with("pox.")
        || full.starts_with("faucet.")
        || full.starts_with("os_ken.")
        || full.starts_with("osken.")
        || full.starts_with("p4runtime.")
        || full.starts_with("bmv2.")
        || full.starts_with("behavioral_model.")
        || full.starts_with("simple_switch.")
        || full.starts_with("simple_switch_grpc.")
        || full.starts_with("gns3.")
        || full.starts_with("gns3server.")
        || full.starts_with("core_emu.")
        || full.starts_with("coreemu.")
        || full.starts_with("imunes.")
        || full.starts_with("kathara.")
        || full.starts_with("netkit.")
        || full.starts_with("vnx.")
        || full.starts_with("dynamips.")
        || full.starts_with("iouyap.")
        || full.starts_with("vpcs.")
        || full.starts_with("unetlab.")
        || full.starts_with("eve_ng.")
        || full.starts_with("eveng.")
        || full.starts_with("gnuradio.")
        || full.starts_with("gnuradio_core.")
        || full.starts_with("gnuradio_runtime.")
        || full.starts_with("gnuradio_qtgui.")
        || full.starts_with("gnuradio_companion.")
        || full.starts_with("grc.")
        || full.starts_with("osmosdr.")
        || full.starts_with("gr_osmosdr.")
        || full.starts_with("soapysdr.")
        || full.starts_with("soapy.")
        || full.starts_with("pyrtlsdr.")
        || full.starts_with("rtlsdr.")
        || full.starts_with("rtl_sdr.")
        || full.starts_with("hackrf.")
        || full.starts_with("pyhackrf.")
        || full.starts_with("uhd.")
        || full.starts_with("usrp.")
        || full.starts_with("bladerf.")
        || full.starts_with("pybladerf.")
        || full.starts_with("limesdr.")
        || full.starts_with("limesuite.")
        || full.starts_with("lime.")
        || full.starts_with("sigmf.")
        || full.starts_with("inspectrum.")
        || full.starts_with("gqrx.")
        || full.starts_with("cubicsdr.")
        || full.starts_with("sdrangel.")
        || full.starts_with("sdrpp.")
        || full.starts_with("redhawk.")
        || full.starts_with("pyadi.")
        || full.starts_with("pyadi_iio.")
        || full.starts_with("adi.")
        || full.starts_with("iio.")
        || full.starts_with("libiio.")
        || full.starts_with("pysdr.")
        || full.starts_with("digital_rf.")
        || full.starts_with("radioconda.")
        || full.starts_with("ros.")
        || full.starts_with("rospy.")
        || full.starts_with("rclpy.")
        || full.starts_with("ros2.")
        || full.starts_with("roscore.")
        || full.starts_with("roslaunch.")
        || full.starts_with("rosservice.")
        || full.starts_with("rosbag.")
        || full.starts_with("rosbag2.")
        || full.starts_with("gazebo.")
        || full.starts_with("gazebo_ros.")
        || full.starts_with("gz_sim.")
        || full.starts_with("ignition.")
        || full.starts_with("ign_gazebo.")
        || full.starts_with("moveit.")
        || full.starts_with("moveit2.")
        || full.starts_with("nav2.")
        || full.starts_with("navigation2.")
        || full.starts_with("webots.")
        || full.starts_with("controller_manager.")
        || full.starts_with("robot_state_publisher.")
        || full.starts_with("joint_state_publisher.")
        || full.starts_with("tf2_ros.")
        || full.starts_with("rviz.")
        || full.starts_with("rviz2.")
        || full.starts_with("rqt.")
        || full.starts_with("roslib.")
        || full.starts_with("launch_ros.")
        || full.starts_with("actionlib.")
        || full.starts_with("smach.")
        || full.starts_with("py_trees.")
        || full.starts_with("flexbe.")
        || full.starts_with("pymavlink.")
        || full.starts_with("mavlink.")
        || full.starts_with("dronekit.")
        || full.starts_with("dronekit_sitl.")
        || full.starts_with("mavsdk.")
        || full.starts_with("mavsdk_server.")
        || full.starts_with("ardupilot.")
        || full.starts_with("ardupilotmega.")
        || full.starts_with("px4.")
        || full.starts_with("pypx4.")
        || full.starts_with("mavproxy.")
        || full.starts_with("qgroundcontrol.")
        || full.starts_with("qgc.")
        || full.starts_with("jmavsim.")
        || full.starts_with("airsim.")
        || full.starts_with("jsbsim.")
        || full.starts_with("pyjsbsim.")
        || full.starts_with("tellopy.")
        || full.starts_with("djitellopy.")
        || full.starts_with("tello.")
        || full.starts_with("olympe.")
        || full.starts_with("pyparrot.")
        || full.starts_with("cflib.")
        || full.starts_with("crazyflie.")
        || full.starts_with("crazyflie_lib.")
        || full.starts_with("uavcan.")
        || full.starts_with("pycyphal.")
        || full.starts_with("cyphal.")
        || full.starts_with("dronecan.")
        || full.starts_with("paparazzi.")
        || full.starts_with("betaflight.")
        || full.starts_with("inav.")
        || full.starts_with("can.")
        || full.starts_with("python_can.")
        || full.starts_with("cantools.")
        || full.starts_with("canmatrix.")
        || full.starts_with("isotp.")
        || full.starts_with("udsoncan.")
        || full.starts_with("doipclient.")
        || full.starts_with("doip.")
        || full.starts_with("canopen.")
        || full.starts_with("carla.")
        || full.starts_with("scenic.")
        || full.starts_with("sumo.")
        || full.starts_with("traci.")
        || full.starts_with("libsumo.")
        || full.starts_with("sumolib.")
        || full.starts_with("opencda.")
        || full.starts_with("beamngpy.")
        || full.starts_with("beamng.")
        || full.starts_with("donkeycar.")
        || full.starts_with("picarx.")
        || full.starts_with("deepdrive.")
        || full.starts_with("cityflow.")
        || full.starts_with("metadrive.")
        || full.starts_with("lgsvl.")
        || full.starts_with("svl.")
        || full.starts_with("nuplan.")
        || full.starts_with("waymax.")
        || full.starts_with("obd.")
        || full.starts_with("python_obd.")
        || full.starts_with("elm327.")
        || full.starts_with("pymodbus.")
        || full.starts_with("modbus.")
        || full.starts_with("modbus_tk.")
        || full.starts_with("minimalmodbus.")
        || full.starts_with("umodbus.")
        || full.starts_with("opcua.")
        || full.starts_with("asyncua.")
        || full.starts_with("opcua_asyncio.")
        || full.starts_with("snap7.")
        || full.starts_with("python_snap7.")
        || full.starts_with("pyads.")
        || full.starts_with("bacnet.")
        || full.starts_with("bac0.")
        || full.starts_with("bacpypes.")
        || full.starts_with("bacpypes3.")
        || full.starts_with("knx.")
        || full.starts_with("xknx.")
        || full.starts_with("knxproj.")
        || full.starts_with("homeassistant.")
        || full.starts_with("home_assistant.")
        || full.starts_with("hass.")
        || full.starts_with("hassapi.")
        || full.starts_with("zigpy.")
        || full.starts_with("zha.")
        || full.starts_with("zigbee.")
        || full.starts_with("zwave.")
        || full.starts_with("zwave_js.")
        || full.starts_with("python_openzwave.")
        || full.starts_with("openzwave.")
        || full.starts_with("openhab.")
        || full.starts_with("pylogix.")
        || full.starts_with("pycomm3.")
        || full.starts_with("cpppo.")
        || full.starts_with("etherip.")
        || full.starts_with("pyfirmata.")
        || full.starts_with("firmata.")
        || full.starts_with("pyvisa.")
        || full.starts_with("pyvisa_py.")
        || full.starts_with("pyvisa_sim.")
        || full.starts_with("pyvisa_shell.")
        || full.starts_with("pyvxi11.")
        || full.starts_with("vxi11.")
        || full.starts_with("linuxgpib.")
        || full.starts_with("usbtmc.")
        || full.starts_with("nidaqmx.")
        || full.starts_with("nidaq.")
        || full.starts_with("daqmx.")
        || full.starts_with("nidcpower.")
        || full.starts_with("niswitch.")
        || full.starts_with("nifgen.")
        || full.starts_with("pymeasure.")
        || full.starts_with("qcodes.")
        || full.starts_with("zhinst.")
        || full.starts_with("labjack.")
        || full.starts_with("pydwf.")
        || full.starts_with("picoscope.")
        || full.starts_with("picotech.")
        || full.starts_with("pymoku.")
        || full.starts_with("pyrpl.")
        || full.starts_with("pysigrok.")
        || full.starts_with("sigrok.")
        || full.starts_with("opentrons.")
        || full.starts_with("pylabrobot.")
        || full.starts_with("pyhamilton.")
        || full.starts_with("redpitaya.")
        || full.starts_with("octoprint.")
        || full.starts_with("octolapse.")
        || full.starts_with("moonraker.")
        || full.starts_with("klipper.")
        || full.starts_with("klippy.")
        || full.starts_with("klipperscreen.")
        || full.starts_with("mainsail.")
        || full.starts_with("fluidd.")
        || full.starts_with("fluidnc.")
        || full.starts_with("marlin.")
        || full.starts_with("repetier.")
        || full.starts_with("repetierhost.")
        || full.starts_with("repetierserver.")
        || full.starts_with("pronterface.")
        || full.starts_with("pronsole.")
        || full.starts_with("printrun.")
        || full.starts_with("printcore.")
        || full.starts_with("slic3r.")
        || full.starts_with("cura.")
        || full.starts_with("curaengine.")
        || full.starts_with("prusaslicer.")
        || full.starts_with("prusa_slicer.")
        || full.starts_with("superslicer.")
        || full.starts_with("orcaslicer.")
        || full.starts_with("orca_slicer.")
        || full.starts_with("bambustudio.")
        || full.starts_with("bambu_studio.")
        || full.starts_with("ideamaker.")
        || full.starts_with("simplify3d.")
        || full.starts_with("kisslicer.")
        || full.starts_with("mattercontrol.")
        || full.starts_with("linuxcnc.")
        || full.starts_with("machinekit.")
        || full.starts_with("pathpilot.")
        || full.starts_with("grbl.")
        || full.starts_with("grblhal.")
        || full.starts_with("cncjs.")
        || full.starts_with("bcnc.")
        || full.starts_with("chilipeppr.")
        || full.starts_with("pygcode.")
        || full.starts_with("pycam.")
        || full.starts_with("camotics.")
        || full.starts_with("opencamlib.")
        || full.starts_with("gcoordinator.")
        || full.starts_with("fullcontrol.")
        || full.starts_with("meerk40t.")
        || full.starts_with("visicut.")
        || full.starts_with("laserweb.")
        || full.starts_with("prusalink.")
        || full.starts_with("prusa_connect.")
        || full.starts_with("octoeverywhere.")
        || full.starts_with("obico.")
        || full.starts_with("thespaghettidetective.")
        || full.starts_with("spaghetti_detective.")
        || full.starts_with("simplyprint.")
        || full.starts_with("astroprint.")
        || full.starts_with("freqtrade.")
        || full.starts_with("hummingbot.")
        || full.starts_with("jesse.")
        || full.starts_with("octobot.")
        || full.starts_with("passivbot.")
        || full.starts_with("cryptofeed.")
        || full.starts_with("ib_insync.")
        || full.starts_with("ibapi.")
        || full.starts_with("vnpy.")
        || full.starts_with("rqalpha.")
        || full.starts_with("blankly.")
        || full.starts_with("tensortrade.")
        || full.starts_with("qlib.")
        || full.starts_with("nautilus_trader.")
        || full.starts_with("nautilus.")
        || full.starts_with("enigma_catalyst.")
        || full.starts_with("quantconnect.")
        || full.starts_with("lean_cli.")
        || full.starts_with("alpaca_trade_api.")
        || full.starts_with("python_binance.")
        || full.starts_with("binance.")
        || full.starts_with("unicorn_binance_websocket_api.")
        || full.starts_with("kucoin.")
        || full.starts_with("krakenex.")
        || full.starts_with("easytrader.")
        || full.starts_with("futu.")
        || full.starts_with("discord.")
        || full.starts_with("discord_py.")
        || full.starts_with("nextcord.")
        || full.starts_with("disnake.")
        || full.starts_with("hikari.")
        || full.starts_with("interactions.")
        || full.starts_with("pycord.")
        || full.starts_with("telegram.")
        || full.starts_with("telebot.")
        || full.starts_with("aiogram.")
        || full.starts_with("pyrogram.")
        || full.starts_with("hydrogram.")
        || full.starts_with("telethon.")
        || full.starts_with("slack_bolt.")
        || full.starts_with("slack_sdk.")
        || full.starts_with("twitchio.")
        || full.starts_with("nonebot.")
        || full.starts_with("nonebot2.")
        || full.starts_with("nio.")
        || full.starts_with("matrix_nio.")
        || full.starts_with("mautrix.")
        || full.starts_with("mastodon.")
        || full.starts_with("tweepy.")
        || full.starts_with("praw.")
        || full.starts_with("asyncpraw.")
}

/// True when `python` / `python3` asks for a hanging `-m` module (REPL or forever-server).
/// Checked even with piped stdin — `http.server` ignores stdin and never ends.
pub(crate) fn stage_requests_hanging_python_module(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !(first.eq_ignore_ascii_case("python") || first.eq_ignore_ascii_case("python3")) {
        return false;
    }
    let mut i = 1usize;
    while i < tokens.len() {
        let t = tokens[i].as_str();
        if t == "--" {
            break;
        }
        if t == "-m" {
            if let Some(module) = tokens.get(i + 1) {
                return is_hanging_python_module(module);
            }
            return false;
        }
        if let Some(rest) = t.strip_prefix("-m") {
            if !rest.is_empty() {
                return is_hanging_python_module(rest);
            }
        }
        i += 1;
    }
    false
}

/// True when `python` / `python3` / `node` would open an interactive REPL (no script / -c / -e / -m).
/// Discord / Instant cannot hold a REPL (same hang class as interactive `nslookup`).
/// Piped stdin (`cmd | python3`) stays allowed — the interpreter reads the script and exits.
/// Hanging `-m` modules (`http.server`, `code`, …) use [`stage_requests_hanging_python_module`].
pub(crate) fn stage_requests_interactive_repl(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    let cmd = first.as_str();
    let is_python = cmd.eq_ignore_ascii_case("python") || cmd.eq_ignore_ascii_case("python3");
    let is_node = cmd.eq_ignore_ascii_case("node");
    if !is_python && !is_node {
        return false;
    }
    let mut i = 1usize;
    while i < tokens.len() {
        let t = tokens[i].as_str();
        if t == "--" {
            // Positional script path may follow.
            return i + 1 >= tokens.len();
        }
        if is_python {
            // Finite one-shots: -c code, -m module (non-hanging), - (stdin when piped).
            // Hanging modules are rejected separately via stage_requests_hanging_python_module.
            if t == "-c" {
                return false;
            }
            if t == "-m" {
                if let Some(module) = tokens.get(i + 1) {
                    if is_hanging_python_module(module) {
                        return true;
                    }
                }
                return false;
            }
            if let Some(rest) = t.strip_prefix("-c") {
                if !rest.is_empty() {
                    return false;
                }
            }
            if let Some(rest) = t.strip_prefix("-m") {
                if !rest.is_empty() {
                    return is_hanging_python_module(rest);
                }
            }
            // Explicit interactive flag → always a hang without a bound script.
            if t == "-i" || t == "--interactive" {
                // Keep scanning: `python3 -i -c 'print(1)'` still exits after -c.
                i += 1;
                continue;
            }
        }
        if is_node {
            if t == "-e"
                || t == "--eval"
                || t == "-p"
                || t == "--print"
                || t == "-c"
                || t == "--check"
            {
                return false;
            }
            if let Some(rest) = t.strip_prefix("--eval=") {
                if !rest.is_empty() {
                    return false;
                }
            }
            if let Some(rest) = t.strip_prefix("--print=") {
                if !rest.is_empty() {
                    return false;
                }
            }
            // `--run` / `--watch` / inspect-brk|wait are forever hangs handled by
            // [`stage_requests_hanging_node`] — not a bare REPL (incl. `--run=dev` with no positional).
            if t == "--run"
                || t.starts_with("--run=")
                || t == "--watch"
                || t == "--watch-path"
                || t.starts_with("--watch-path=")
                || t == "--inspect-brk"
                || t.starts_with("--inspect-brk=")
                || t == "--inspect-wait"
                || t.starts_with("--inspect-wait=")
            {
                return false;
            }
            if t == "-i" || t == "--interactive" {
                i += 1;
                continue;
            }
        }
        // Combined short opts that are only flags (no script path yet).
        if t.starts_with('-') && !t.starts_with("--") {
            // `-cCODE` / `-mMOD` already handled for python; node rarely uses combined -eCODE.
            if is_node {
                if let Some(rest) = t.strip_prefix("-e") {
                    if !rest.is_empty() {
                        return false;
                    }
                }
                if let Some(rest) = t.strip_prefix("-p") {
                    if !rest.is_empty() {
                        return false;
                    }
                }
            }
            i += 1;
            continue;
        }
        if t.starts_with("--") {
            // Long flag with optional `=value` already handled; bare `--flag` may take a value.
            // Treat unknown long flags as non-script; only a non-flag token ends the REPL risk.
            i += 1;
            continue;
        }
        // Positional path / arg → not a bare REPL.
        return false;
    }
    true
}

/// True when `vm_stat` asks for a repeating interval without `-c count` — never ends.
/// One-shot `vm_stat` stays allowed; `vm_stat -c 5 1` stays allowed.
pub(crate) fn stage_requests_unbounded_vm_stat(stage: &str) -> bool {
    let tokens = parse_arg(stage);
    let Some(first) = tokens.first() else {
        return false;
    };
    if !first.eq_ignore_ascii_case("vm_stat") {
        return false;
    }
    let mut has_count = false;
    let mut has_interval = false;
    let mut i = 1usize;
    while i < tokens.len() {
        let t = tokens[i].as_str();
        if t == "-c" {
            has_count = true;
            // Skip optional count value.
            if i + 1 < tokens.len() && tokens[i + 1].chars().all(|c| c.is_ascii_digit()) {
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }
        if let Some(rest) = t.strip_prefix("-c") {
            if !rest.is_empty() && rest.chars().all(|c| c.is_ascii_digit()) {
                has_count = true;
                i += 1;
                continue;
            }
        }
        if t.starts_with('-') {
            i += 1;
            continue;
        }
        // Positional interval (seconds).
        if t.chars().all(|c| c.is_ascii_digit()) {
            has_interval = true;
        }
        i += 1;
    }
    has_interval && !has_count
}

/// Run a single pipeline stage via shell so redirects (e.g. `>`, `2>&1`) are interpreted. Returns stdout bytes.
/// Validates: stage shape (no compound shell inside the stage); first token not a blocked interpreter; allowlist; paths.
fn run_single_command_shell(
    stage: &str,
    base: &Path,
    stdin_data: Option<&[u8]>,
) -> Result<Vec<u8>, String> {
    use std::process::Stdio;

    if let Err(e) = validate_run_cmd_stage_shape(stage) {
        warn!(
            "RUN_CMD: rejected stage (shape): {} — {}",
            crate::logging::ellipse(stage, 120),
            e
        );
        return Err(e);
    }

    let allowed = get_allowed_commands();
    let first = first_command_token(stage).ok_or_else(|| "RUN_CMD: empty command.".to_string())?;
    if let Err(e) = reject_nested_interpreter(&first) {
        warn!(
            "RUN_CMD: rejected stage (interpreter): {} — {}",
            crate::logging::ellipse(stage, 120),
            e
        );
        return Err(e);
    }
    if !allowed.contains(&first) {
        return Err(format!(
            "Command not allowed (allowed: {}).",
            allowed.join(", ")
        ));
    }
    if first == "cursor-agent" {
        // cursor-agent: no path validation; run as-is via shell (args are prompt/CLI).
        info!(
            "RUN_CMD: executing via shell: {}",
            crate::logging::ellipse(stage, 120)
        );
        let mut cmd = Command::new("sh");
        crate::security::host_exec_env::apply_host_exec_env_hardening(&mut cmd);
        apply_run_cmd_working_dir(&mut cmd);
        let mut child = cmd
            .args(["-c", stage])
            .stdin(if stdin_data.is_some() {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Command failed: {}", e))?;
        if let Some(data) = stdin_data {
            use std::io::Write;
            if let Some(ref mut stdin) = child.stdin {
                let _ = stdin.write_all(data);
            }
            drop(child.stdin.take());
        }
        // cursor-agent can run for minutes — interrupt-only, no wall budget.
        let output = wait_child_interruptible(child, None)?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            if !stderr.trim().is_empty() {
                return Err(format!("Command failed: {}", stderr.trim()));
            }
        }
        return Ok(output.stdout);
    }
    // Validate path-like tokens (contain / or start with ~) are under $HOME (permissive default).
    let home_base = permitted_home_dir()?;
    let tokens = parse_arg(stage);
    for t in &tokens {
        let looks_like_path = t.contains('/') || t.starts_with('~');
        if looks_like_path && !t.starts_with('-') {
            let expanded = expand_tilde(t);
            let path = Path::new(&expanded);
            if path.exists() {
                if !path_under_base(path, &home_base)? {
                    return Err("Path not allowed (must be under your home directory).".to_string());
                }
            } else if let Some(parent) = path.parent() {
                if parent.exists() && !path_under_base(parent, &home_base)? {
                    return Err("Path not allowed (must be under your home directory).".to_string());
                }
            }
        }
    }
    let _ = base; // retained for API compatibility / future mac-stats-only mode
    info!(
        "RUN_CMD: executing via shell: {}",
        crate::logging::ellipse(stage, 120)
    );
    let mut cmd = Command::new("sh");
    crate::security::host_exec_env::apply_host_exec_env_hardening(&mut cmd);
    apply_run_cmd_working_dir(&mut cmd);
    let mut child = cmd
        .args(["-c", stage])
        .stdin(if stdin_data.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Command failed: {}", e))?;
    if let Some(data) = stdin_data {
        use std::io::Write;
        if let Some(ref mut stdin) = child.stdin {
            let _ = stdin.write_all(data);
        }
        drop(child.stdin.take());
    }
    let output = wait_child_interruptible(child, Some(RUN_CMD_WALL_TIMEOUT))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        if !stderr.trim().is_empty() {
            return Err(format!("Command failed: {}", stderr.trim()));
        }
    }
    Ok(output.stdout)
}

/// Wall-clock budget for ordinary RUN_CMD stages (Discord / Instant cannot hold forever).
/// `cursor-agent` uses interrupt-only wait (no wall budget) — see call site.
const RUN_CMD_WALL_TIMEOUT: Duration = Duration::from_secs(90);

/// Poll `try_wait` so Discord `stop`/`cancel` can kill a stuck RUN_CMD (Hermes interrupt).
/// When `wall` is `Some`, kill the child after that budget — backstop for hangers that
/// slip past allowlist rejects (`http.server`, …). Unbounded `dig` is rejected early via
/// [`stage_requests_unbounded_dig`]. `node --inspect-brk` / `--inspect-wait` / `--watch` /
/// `--run` via [`stage_requests_hanging_node`]. Interactive `npm login` / `adduser` / `init` / `create` /
/// bare `exec` / `publish` / `unpublish` / `edit` / bare `explore` via [`stage_requests_interactive_npm`]. Interactive
/// `git add -p` / `rebase -i` / notes / `config --edit` / `branch --edit-description` via
/// [`stage_requests_interactive_git`].
fn wait_child_interruptible(
    mut child: Child,
    wall: Option<Duration>,
) -> Result<std::process::Output, String> {
    use std::io::Read;
    use std::time::Instant;
    let started = Instant::now();
    let mut stdout_pipe = child.stdout.take();
    let mut stderr_pipe = child.stderr.take();
    loop {
        if crate::commands::turn_interrupt::is_interrupted_for_poll() {
            let _ = child.kill();
            let _ = child.wait();
            return Err("[interrupted] RUN_CMD killed after user stop/cancel.".to_string());
        }
        if let Some(limit) = wall {
            if started.elapsed() >= limit {
                let _ = child.kill();
                let _ = child.wait();
                let secs = limit.as_secs().max(1);
                return Err(format!(
                    "RUN_CMD: timed out after {secs}s (Discord / Instant cannot hold a forever command). \
                     Prefer a short one-shot, or stop/cancel sooner."
                ));
            }
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                let mut stdout = Vec::new();
                let mut stderr = Vec::new();
                if let Some(ref mut p) = stdout_pipe {
                    let _ = p.read_to_end(&mut stdout);
                }
                if let Some(ref mut p) = stderr_pipe {
                    let _ = p.read_to_end(&mut stderr);
                }
                return Ok(std::process::Output {
                    status,
                    stdout,
                    stderr,
                });
            }
            Ok(None) => {
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(e) => return Err(format!("Command failed: {}", e)),
        }
    }
}

/// Run a restricted local command. Stages are split at top-level `|` only; each stage runs via `sh -c`.
/// Allowlist from orchestrator skill.md "## RUN_CMD allowlist" or the permissive default (see DEFAULT_ALLOWED_COMMANDS).
/// cursor-agent runs user/agent-controlled prompts and is not path-bound; document or restrict via skill.md if locking down.
/// Compound shell inside a stage (`;`, `&&`, inner `|`, command substitution, …) is rejected.
/// Path-like arguments must be under `$HOME` where applicable (includes ~/.mac-stats).
pub fn run_local_command(arg: &str) -> Result<String, String> {
    info!("RUN_CMD: exact command: {}", arg);
    let stages: Vec<&str> = arg
        .split('|')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if stages.is_empty() {
        return Err("RUN_CMD requires: RUN_CMD: <command> [args] (e.g. RUN_CMD: cat ~/.mac-stats/schedules.json).".to_string());
    }

    let base = permitted_base_dir()?;
    let mut prev_stdout: Option<Vec<u8>> = None;

    for (i, stage) in stages.iter().enumerate() {
        let cmd = first_command_token(stage)
            .ok_or_else(|| format!("Empty command in pipeline stage {}", i + 1))?;
        let allowed = get_allowed_commands();
        if !allowed.contains(&cmd) {
            return Err(format!(
                "Command not allowed (allowed: {}).",
                allowed.join(", ")
            ));
        }
        let no_path_needed = !PATH_REQUIRED_COMMANDS.contains(&cmd.as_str());
        let has_stdin = prev_stdout.is_some();
        if cmd != "cursor-agent" && cmd != "grep" && !no_path_needed && !has_stdin {
            // ls with no args is allowed (we run the stage as-is; shell will get ls from PATH).
            let tokens = parse_arg(stage);
            if tokens.len() <= 1 && !has_stdin {
                return Err("RUN_CMD: command requires a path (e.g. RUN_CMD: cat ~/.mac-stats/schedules.json). Use date, whoami, ps, wc, or uptime with no path for system info.".to_string());
            }
        }
        if cmd == "grep" && !has_stdin {
            let tokens = parse_arg(stage);
            if tokens.len() < 2 {
                return Err("RUN_CMD: grep requires pattern and path, or pipe input (e.g. RUN_CMD: ps aux | grep tail).".to_string());
            }
        }
        if cmd == "tail" && stage_requests_tail_follow(stage) {
            return Err(
                "RUN_CMD: live `tail -f` / `--follow` stays out of Discord (it never ends). \
                 Try `/logs` for the latest debug.log tail, or `tail -n 80 ~/.mac-stats/debug.log`."
                    .to_string(),
            );
        }
        if cmd == "ping" && stage_requests_unbounded_ping(stage) {
            return Err(
                "RUN_CMD: unbounded `ping` stays out of Discord (it never ends). \
                 Try `ping -c 4 <host>` for a short sample."
                    .to_string(),
            );
        }
        if cmd == "vm_stat" && stage_requests_unbounded_vm_stat(stage) {
            return Err(
                "RUN_CMD: interval `vm_stat` without `-c` stays out of Discord (it never ends). \
                 Try `vm_stat` once, or `vm_stat -c 5 1` for five samples."
                    .to_string(),
            );
        }
        if cmd == "curl" && stage_requests_unbounded_curl(stage) {
            return Err(
                "RUN_CMD: `curl` without `--max-time` / `-m` stays out of Discord (it can hang). \
                 Try `curl --max-time 20 <url>` (or `-m 20`)."
                    .to_string(),
            );
        }
        if cmd == "dig" && stage_requests_unbounded_dig(stage) {
            return Err(
                "RUN_CMD: `dig` without `+time=` / `+timeout=` stays out of Discord (slow DNS \
                 retries can hang). Try `dig +time=5 example.com`."
                    .to_string(),
            );
        }
        if cmd == "host" && stage_requests_host_wait_forever(stage) {
            return Err(
                "RUN_CMD: `host -w` (wait forever) stays out of Discord (it never ends). \
                 Try `host -W 5 example.com` for a bounded lookup."
                    .to_string(),
            );
        }
        if cmd == "open" && stage_requests_open_wait_forever(stage) {
            return Err(
                "RUN_CMD: `open -W` / `--wait-apps` stays out of Discord (it waits until the app \
                 quits). Try `open <path>` or `open -a TextEdit` without `-W`."
                    .to_string(),
            );
        }
        if cmd == "nslookup" && stage_requests_interactive_nslookup(stage) {
            return Err(
                "RUN_CMD: interactive `nslookup` stays out of Discord (it never ends). \
                 Try `nslookup example.com` for a one-shot lookup."
                    .to_string(),
            );
        }
        if matches!(cmd.as_str(), "python" | "python3")
            && stage_requests_hanging_python_module(stage)
        {
            return Err(
                "RUN_CMD: hanging `python -m` modules (`http.server`, `uvicorn`, `gunicorn`, \
                 `flask`, `django`, `aiohttp`, `tornado`, `streamlit`, `gradio`, `jupyter`, \
                 `notebook`, `tensorboard`, `tkinter`, `turtle`, `pygame`, `webbrowser`, \
                 `antigravity`, `bpython`, `celery`, `rq`, `dramatiq`, `huey`, `arq`, \
                 `watchfiles`, `watchdog`, `flower`, `prefect`, `airflow`, `dagster`, `luigi`, \
                 `locust`, `mitmproxy`, `mitmdump`, `mitmweb`, `scrapy`, `honcho`, `foreman`, \
                 `ray`, `dask`, `pyspark`, `ipyparallel`, `supervisor`, `supervisord`, `circus`, \
                 `vllm`, `sglang`, `llama_cpp`, `bentoml`, `mlserver`, `mosec`, `torchserve`, \
                 `text_generation_server`, `lmdeploy`, `openllm`, `infinity`, `infinity_emb`, \
                 `tensorrt_llm`, `trtllm`, `chromadb`, `chroma`, `qdrant`, `milvus`, `weaviate`, \
                 `txtai`, `lancedb`, `deeplake`, `debugpy`, `ptvsd`, `pydevd`, `remote_pdb`, \
                 `web_pdb`, `pudb`, `ipdb`, `wdb`, `rpdb`, `mkdocs`, `sphinx_autobuild`, \
                 `livereload`, `pelican`, `lektor`, `nikola`, `grip`, `httpbin`, `moto`, \
                 `moto_server`, `localstack`, `localstack_core`, `minio`, `pyngrok`, \
                 `sshtunnel`, `pytest_httpserver`, `wiremock`, `proxy`, `pproxy`, \
                 `shadowsocks`, `sslocal`, `ssserver`, `aiosmtpd`, `pyftpdlib`, \
                 `amqtt`, `hbmqtt`, `gmqtt`, `dnslib`, `rpyc`, `pyro4`, `pyro5`, \
                 `zerorpc`, `nameko`, `grpclib`, `aiogrpc`, `grpc_tools`, `thriftpy2`, \
                 `jsonrpclib`, `jsonrpclib_pelix`, `pika`, `kombu`, `aio_pika`, \
                 `aiokafka`, `kafka`, `redis`, `aredis`, `aioredis`, `nats`, `pulsar`, \
                 `memcached`, `pymemcache`, `etcd3`, `consul`, `kazoo`, `websockets`, \
                 `websocket`, `socketio`, `python_socketio`, `engineio`, `python_engineio`, \
                 `zmq`, `pyzmq`, `nng`, `pynng`, `nanomsg`, `pgcli`, `mycli`, `litecli`, \
                 `iredis`, `mssql_cli`, `sqlcl`, `serial.tools.miniterm`, `duckdb`, \
                 `harlequin`, `visidata`, `textual`, `urwid`, `asciimatics`, \
                 `npyscreen`, `jupyter_console`, `xonsh`, `pywebview`, \
                 `webview`, `eel`, `cefpython3`, `flaskwebgui`, `rumps`, \
                 `pystray`, `pynput`, `keyboard`, `mouse`, `pyautogui`, \
                 `pydirectinput`, `mouseinfo`, `pywinauto`, `atomacos`, \
                 `atomac`, `autopy`, `speech_recognition`, `vosk`, \
                 `sounddevice`, `pyaudio`, `pvporcupine`, `pvrecorder`, \
                 `pyttsx3`, `bleak`, `bluepy`, `pybluez`, `bleson`, \
                 `adafruit_ble`, `zeroconf`, `netdisco`, `pybonjour`, \
                 `pyusb`, `usb`, `usb1`, `libusb1`, `hid`, `hidapi`, \
                 `easyhid`, `cython_hidapi`, `scapy`, `pyshark`, `pcapy`, \
                 `pcapyplus`, `pypcap`, `netfilterqueue`, `nflog`, \
                 `selenium`, `playwright`, `splinter`, `pyppeteer`, \
                 `seleniumwire`, `helium`, `mss`, `dxcam`, `bettercam`, \
                 `pyscreenshot`, `desktopmagic`, `python_mss`, `cv2`, \
                 `opencv`, `picamera`, `picamera2`, `pygrabber`, \
                 `v4l2capture`, `simplecv`, `moviepy`, `imageio`, \
                 `imageio_ffmpeg`, `av`, `skvideo`, `vidgear`, `decord`, \
                 `ffmpeg`, `pyffmpeg`, `yt_dlp`, `youtube_dl`, `pytube`, \
                 `you_get`, `streamlink`, `gallery_dl`, `libtorrent`, \
                 `python_libtorrent`, `aria2p`, `transmission_rpc`, \
                 `transmissionrpc`, `qbittorrentapi`, `deluge`, \
                 `deluge_client`, `sabnzbd`, `nzbget`, `nzbhydra`, \
                 `nzbhydra2`, `pynewsreader`, `sabnzbdapi`, `irc`, \
                 `pydle`, `sopel`, `limnoria`, `slixmpp`, `sleekxmpp`, \
                 `offlineimap`, `getmail`, `mailpile`, `imapclient`, \
                 `imapfw`, `alot`, `vdirsyncer`, `caldav`, `carddav`, \
                 `khal`, `todoman`, `radicale`, `wsgidav`, `webdav3`, \
                 `webdavclient3`, `pywebdav`, `pywebdav3`, `nextcloud`, \
                 `nextcloud_client`, `owncloud`, `owncloud_client`, \
                 `dropbox`, `seafile`, `duplicity`, `borgbackup`, `borg`, \
                 `rdiff_backup`, `bup`, `attic`, `syncthing`, `pysyncthing`, \
                 `dirsync`, `gitannex`, `git_annex`, `foldersync`, `fusepy`, \
                 `pyfuse3`, `llfuse`, `fuse`, `s3fs`, `gcsfs`, `sshfs`, \
                 `rdpy`, `pyrdp`, `vncdotool`, `pyvnc`, `pyvnc2swf`, `novnc`, \
                 `xpra`, `openvpn`, `openvpn3`, `openconnect`, `sshuttle`, \
                 `softether`, `softether_vpn`, `pritunl`, `outline_vpn`, \
                 `tor`, `stem`, `txtorcon`, `nyx`, `onionbalance`, `torsocks`, \
                 `torpy`, `pytor`, `i2p`, `i2plib`, `pyi2p`, `freenet`, `ipfs`, \
                 `ipfshttpclient`, `ipfsapi`, `aioipfs`, `kubo`, `hypercore`, \
                 `hyperdrive`, `dat`, `bitcoin`, `bitcoinrpc`, `bitcoinlib`, \
                 `bitcoind`, `ethereum`, `web3`, `geth`, `ganache`, \
                 `ganache_cli`, `brownie`, `solana`, `substrate`, \
                 `xmrig`, `ethminer`, `minerd`, `cpuminer`, `cgminer`, \
                 `bfgminer`, `nbminer`, `nicehash`, `mining`, `pyminers`, \
                 `boinc`, `pyboinc`, `boinc_client`, `boinccmd`, \
                 `foldingathome`, `fahclient`, `fah`, `worldcommunitygrid`, \
                 `gridrepublic`, `charityengine`, `htcondor`, `condor`, \
                 `pyslurm`, `slurm`, `pbs`, `torque`, `pbspro`, `sge`, \
                 `gridscheduler`, `drmaa`, `lsf`, `openlava`, \
                 `snakemake`, `nextflow`, `cromwell`, `flyte`, `flytekit`, \
                 `kedro`, `cwltool`, `toil`, `pegasus`, `bpipe`, \
                 `wandb`, `neptune`, `neptune_client`, `aim`, `sacred`, \
                 `sacredboard`, `clearml`, `clearml_agent`, `comet_ml`, \
                 `comet`, `optuna`, `optuna_dashboard`, `guildai`, \
                 `determined`, `autosklearn`, `tpot`, `nni`, `nnictl`, \
                 `flaml`, `autogluon`, `hyperopt`, `h2o`, `pycaret`, \
                 `ludwig`, `keras_tuner`, `kerastuner`, \
                 `deepspeed`, `horovod`, `lightning`, `pytorch_lightning`, \
                 `accelerate`, `fairscale`, `megatron`, `megatron_lm`, \
                 `colossalai`, `composer`, `torchelastic`, \
                 `axolotl`, `unsloth`, `trl`, `peft`, `llamafactory`, \
                 `llama_factory`, `torchtune`, `litgpt`, `openrlhf`, \
                 `lmflow`, `skypilot`, \
                 `ollama`, `gpt4all`, `koboldai`, `koboldcpp`, `exllama`, \
                 `exllamav2`, `ctransformers`, `text_generation_webui`, \
                 `textgen`, `fastchat`, `fschat`, \
                 `comfyui`, `comfy_ui`, `comfy`, `invokeai`, `fooocus`, \
                 `stable_diffusion_webui`, `sd_webui`, `sdwebui`, `a1111`, \
                 `automatic1111`, `webui`, \
                 `tts`, `coqui`, `coqui_tts`, `piper`, `bark`, `tortoise`, \
                 `tortoise_tts`, `melotts`, `melo`, `styletts`, `styletts2`, \
                 `openvoice`, `xtts`, `silero`, `silero_tts`, \
                 `rvc`, `rvc_python`, `so_vits_svc`, `so_vits`, `sovits`, \
                 `softvc`, `ddsp_svc`, `retrieval_based_vc`, `voice_conversion`, \
                 `seed_vc`, `openvpi`, \
                 `demucs`, `spleeter`, `uvr`, `uvr5`, `audio_separator`, \
                 `openunmix`, `sepformer`, `asteroid`, `lasaft`, `htdemucs`, \
                 `mdxnet`, \
                 `musicgen`, `audiocraft`, `stable_audio`, `stable_audio_tools`, \
                 `riffusion`, `audioldm`, `audioldm2`, `musiclm`, `jukebox`, \
                 `harmonai`, `dance_diffusion`, `moshi`, \
                 `whisper`, `openai_whisper`, `faster_whisper`, `whisperx`, \
                 `insanely_fast_whisper`, `whisper_timestamped`, `stable_whisper`, \
                 `whisper_ctranslate2`, `whisper_cpp`, `whispercpp`, `pyannote`, \
                 `deepspeech`, \
                 `easyocr`, `paddleocr`, `paddle_ocr`, `doctr`, `surya`, \
                 `marker`, `marker_pdf`, `keras_ocr`, `mmocr`, `rapidocr`, \
                 `cnocr`, `chineseocr`, \
                 `face_recognition`, `deepface`, `deep_face`, `insightface`, \
                 `insight_face`, `retinaface`, `retina_face`, `mtcnn`, \
                 `facenet`, `facenet_pytorch`, `face_rec`, `openface`, \
                 `ultralytics`, `yolo`, `yolov5`, `yolov8`, `yolov9`, \
                 `yolov10`, `yolox`, `detectron2`, `detectron`, `mediapipe`, \
                 `mmdet`, `mmpose`, `mmcv`, `openpose`, `supervision`, \
                 `groundingdino`, `segment_anything`, `sam2`, \
                 `realesrgan`, `real_esrgan`, `gfpgan`, `codeformer`, \
                 `esrgan`, `basicvsr`, `basicvsrpp`, `restoreformer`, \
                 `facexlib`, `swinir`, `basicsr`, `mmedit`, `mmagic`, \
                 `animatediff`, `animate_diff`, `cogvideo`, `cogvideox`, \
                 `opensora`, `open_sora`, `zeroscope`, `i2vgen`, `lavie`, \
                 `videocrafter`, `video_crafter`, `dynamicrafter`, \
                 `dynami_crafter`, `stable_video_diffusion`, `stable_video`, \
                 `hunyuanvideo`, `hunyuan_video`, `ltx_video`, `ltxvideo`, \
                 `text2video_zero`, \
                 `nerfstudio`, `nerf`, `gaussian_splatting`, `gaussiansplatting`, \
                 `gsplat`, `threestudio`, `three_studio`, `shap_e`, `shape_e`, \
                 `dreamfusion`, `dream_fusion`, `instant_ngp`, `instantngp`, \
                 `zero123`, `zero123plus`, `wonder3d`, `triposr`, `openlrm`, \
                 `lrm`, \
                 `open3d`, `trimesh`, `pymeshlab`, `meshlab`, `blender`, `bpy`, \
                 `pyrender`, `kaolin`, `pytorch3d`, `pytorch_3d`, `polyscope`, \
                 `vedo`, `pyvista`, `mayavi`, `libigl`, `pymesher`, `meshroom`, \
                 `alicevision`, \
                 `gym`, `gymnasium`, `mujoco`, `pybullet`, `isaacgym`, \
                 `isaac_gym`, `isaaclab`, `isaac_lab`, `isaacsim`, `isaac_sim`, \
                 `habitat`, `habitat_sim`, `dm_control`, `robosuite`, \
                 `mani_skill`, `maniskill`, `panda_gym`, `stable_baselines3`, \
                 `stable_baselines`, `sb3`, `mlagents`, `mlagents_envs`, \
                 `qiskit`, `cirq`, `pennylane`, `qutip`, `braket`, \
                 `amazon_braket`, `pyquil`, `strawberryfields`, `qibo`, \
                 `projectq`, `qulacs`, `bluequbit`, `qsharp`, `pytket`, \
                 `stim`, \
                 `fenics`, `fenicsx`, `dolfin`, `dolfinx`, `firedrake`, \
                 `sfepy`, `ngsolve`, `openfoam`, `pyopenfoam`, `su2`, \
                 `pyansys`, `ansys`, `calculix`, `getfem`, `fipy`, \
                 `gromacs`, `pygromacs`, `lammps`, `pylammps`, `openmm`, \
                 `mdanalysis`, `mdtraj`, `hoomd`, `hoomd_blue`, `ase`, \
                 `amber`, `ambertools`, `pytraj`, `namd`, `cp2k`, `psi4`, \
                 `pyscf`, `nwchem`, \
                 `scanpy`, `anndata`, `cellxgene`, `cellxgene_census`, \
                 `squidpy`, `scvi`, `scvi_tools`, `muon`, `cellrank`, \
                 `scvelo`, `pyscenic`, `scanorama`, `scrublet`, `qiime`, \
                 `qiime2`, `multiqc`, `biopython`, `bio`, \
                 `geopandas`, `geemap`, `leafmap`, `folium`, `osmnx`, \
                 `rasterio`, `fiona`, `cartopy`, `qgis`, `arcgis`, \
                 `earthengine`, `ee`, `planetary_computer`, `stackstac`, \
                 `rioxarray`, `keplergl`, `pydeck`, `gdal`, `osgeo`, \
                 `astropy`, `sunpy`, `lightkurve`, `ginga`, `glue`, \
                 `glueviz`, `yt`, `pynbody`, `healpy`, `ccdproc`, \
                 `photutils`, `regions`, `reproject`, `casa`, `casatools`, \
                 `casatasks`, `poliastro`, `astroquery`, `astroplan`, \
                 `metpy`, `iris`, `cfgrib`, `cdsapi`, `climlab`, `siphon`, \
                 `wrf`, `wrf_python`, `wrfpython`, `pycontrails`, `xclim`, \
                 `climpred`, `intake_esm`, `pygrib`, `eccodes`, `herbie`, \
                 `wetterdienst`, `meteostat`, `pvlib`, `earthkit`, \
                 `earthkit_data`, `earthkit_meteo`, \
                 `oceanspy`, `gsw`, `seawater`, `argopy`, `erddapy`, \
                 `copernicusmarine`, `motuclient`, `motu`, `wavespectra`, \
                 `parcels`, `oceanparcels`, `pyroms`, `croco`, `croco_tools`, \
                 `hycom`, `oceancolor`, `pyoos`, `pocean`, `pocean_core`, \
                 `ioos`, `ioos_qc`, `oceanlyz`, \
                 `obspy`, `pyrocko`, `seispy`, `seisbench`, `eqcorrscan`, \
                 `snuffler`, `msnoise`, `pyasdf`, `redpy`, `hvsrpy`, `mtpy`, \
                 `gemlog`, `obspyck`, `pysep`, `rfpy`, `pyfk`, `disba`, \
                 `swprocess`, `geopsy`, `nsls1d`, \
                 `pymatgen`, `matminer`, `atomate`, `atomate2`, `custodian`, \
                 `pyxtal`, `phonopy`, `phono3py`, `mp_api`, `maggma`, `emmet`, \
                 `jarvis`, `jarvis_tools`, `sumo`, `hiphive`, `amset`, \
                 `gemmi`, `cctbx`, `dials`, `seekpath`, \
                 `rdkit`, `openbabel`, `pybel`, `deepchem`, `mordred`, \
                 `datamol`, `meeko`, `oddt`, `chembl`, \
                 `chembl_webresource_client`, `pubchepy`, `pubchempy`, \
                 `padelpy`, `indigo`, `moleculekit`, `prolif`, `torchdrug`, \
                 `dgllife`, `chemprop`, `molvs`, `autodock`, `vina`, `smina`, \
                 `gnina`, \
                 `alphafold`, `colabfold`, `openfold`, `esmfold`, `omegafold`, \
                 `helixfold`, `rosettafold`, `pyrosetta`, `rosetta`, \
                 `modeller`, `pymol`, `chimerax`, `chimera`, `nglview`, \
                 `biotite`, `prody`, `proteinmpnn`, `rfdiffusion`, \
                 `colabdesign`, `immunebuilder`, `foldseek`, `cryosparc`, \
                 `relion`, \
                 `nilearn`, `nibabel`, `dipy`, `fmriprep`, `ants`, `antspyx`, \
                 `freesurfer`, `mne`, `mne_bids`, `nipype`, `nipy`, `brainiak`, \
                 `mriqc`, `qsiprep`, `smriprep`, `heudiconv`, `pybids`, \
                 `nipreps`, `deepmeg`, `mne_connectivity`, `mne_nirs`, \
                 `totalspineseg`, `spinalcordtoolbox`, `sct`, \
                 `spacy`, `stanza`, `allennlp`, `fairseq`, `flair`, `gensim`, \
                 `nltk`, `textblob`, `polyglot`, `udpipe`, `trankit`, `conllu`, \
                 `coreferee`, `neuralcoref`, `spacy_transformers`, `prodigy`, \
                 `thinc`, `weasel`, `sacremoses`, `sentence_transformers`, \
                 `haystack`, `farm`, `spacy_legacy`, `spacy_lookups_data`, \
                 `prophet`, `neuralprophet`, `sktime`, `darts`, `gluonts`, \
                 `pmdarima`, `tsfresh`, `kats`, `orbit`, `merlion`, `autots`, \
                 `greykite`, `statsforecast`, `mlforecast`, \
                 `hierarchicalforecast`, `neuralforecast`, `tslearn`, `stumpy`, \
                 `pytorch_forecasting`, `pytorchforecasting`, `flow_forecast`, \
                 `adtk`, `ruptures`, \
                 `pymc`, `pymc3`, `pymc4`, `pyro`, `pyro_ppl`, `numpyro`, \
                 `cmdstan`, `cmdstanpy`, `pystan`, `arviz`, `bambi`, `aesara`, \
                 `pytensor`, `beanmachine`, `edward2`, `edward`, \
                 `tensorflow_probability`, `tfp`, `blackjax`, `nutpie`, \
                 `emcee`, `dynesty`, `nestle`, `ultranest`, \
                 `cvxpy`, `cvxopt`, `pulp`, `ortools`, `gurobipy`, `mosek`, \
                 `casadi`, `pyomo`, `gekko`, `cylp`, `pyscipopt`, `mip`, \
                 `python_mip`, `highspy`, `highs`, `coptpy`, `xpress`, \
                 `docplex`, `amplpy`, `optlang`, `osqp`, `ecos`, `scs`, \
                 `clarabel`, `qpsolvers`, `rsome`, `picos`, \
                 `z3`, `z3solver`, `z3_solver`, `cvc5`, `yices`, `yices2`, \
                 `pysat`, `python_sat`, `minizinc`, `pymzn`, `numberjack`, \
                 `python_constraint`, `constraint`, `clingo`, `clingcon`, \
                 `potassco`, `pycosat`, `pysmt`, `bitwuzla`, `boolector`, \
                 `mathsat`, `glucose`, `kissat`, `cadical`, `minisat`, \
                 `clasp`, `gringo`, `sugar`, \
                 `lean`, `lean4`, `leanprover`, `lean_dojo`, `coq`, `coqide`, \
                 `rocq`, `isabelle`, `isabelle_client`, `tla`, `tlaplus`, \
                 `tlaps`, `tlc`, `pytla`, `alloy`, `alloy4`, `spin`, `pyspin`, \
                 `cbmc`, `esbmc`, `why3`, `frama_c`, `framac`, `dafny`, \
                 `klee`, `vampire`, `eprover`, `prover9`, `spass`, `cvc4`, \
                 `alectryon`, `mathlib`, \
                 `sympy`, `sage`, `sagemath`, `sage_all`, `gap`, `gappy`, \
                 `libgap`, `singular`, `pysingular`, `maxima`, `pymaxima`, \
                 `giac`, `giacpy`, `pari`, `cypari`, `cypari2`, `flint`, \
                 `python_flint`, `pyflint`, `macaulay2`, `macaulay`, \
                 `cadabra`, `cadabra2`, `polymake`, `pypolymake`, `normaliz`, \
                 `pynormaliz`, `wolfram`, `wolframclient`, `mathematica`, \
                 `octave`, `oct2py`, `fricas`, `openaxiom`, \
                 `control`, `python_control`, `pythoncontrol`, `slycot`, \
                 `harold`, `do_mpc`, `dompc`, `acados`, `acados_template`, \
                 `rockit`, `mpcpy`, `matlab`, `matlab_engine`, `matlabengine`, \
                 `underactuated`, `pydy`, `pydae`, `assimulo`, `sundials`, \
                 `scikits_odes`, `odespy`, `diffeqpy`, `jitcdde`, `jitcode`, \
                 `pydelay`, `pyodesys`, `pyfmi`, `fmpy`, `omc`, `ompython`, \
                 `modelica`, `dymola`, \
                 `pyspice`, `spice`, `spiceypy`, `ngspice`, `pyngspice`, \
                 `ahkab`, `lcapy`, `skidl`, `pyeda`, `gdsfactory`, `gdstk`, \
                 `gdspy`, `phidl`, `kicad`, `pcbnew`, `eeschema`, `pykicad`, \
                 `skrf`, `scikit_rf`, `qucs`, `qucsator`, `xyce`, `pyxyce`, \
                 `ltspice`, `pyltspice`, `hspice`, `myhdl`, `cocotb`, \
                 `amaranth`, `nmigen`, `pyrtl`, `pyverilog`, \
                 `siliconcompiler`, `openlane`, `openroad`, `yosys`, \
                 `freecad`, `cadquery`, `build123d`, `solidpython`, \
                 `solidpython2`, `pythonocc`, `pythonocc_core`, `occ`, `ocp`, \
                 `cq_editor`, `cqgi`, `cqparts`, `cqmore`, `jupyter_cadquery`, \
                 `cadquery_ocp`, `pyocct`, `rhino3dm`, `rhinoscriptsyntax`, \
                 `rhino`, `ghpython`, `compas`, `compas_cad`, `specklepy`, \
                 `speckle`, `ifcopenshell`, `ifc`, `ezdxf`, `pymadcad`, \
                 `madcad`, `pya`, `klayout`, \
                 `pandapower`, `pypower`, `pypsa`, `grid2op`, `grid2op_env`, \
                 `powergridmodel`, `power_grid_model`, `opendssdirect`, \
                 `opendss`, `dss`, `pydss`, `pandapipes`, `andes`, `gridlabd`, \
                 `gridlab_d`, `psst`, `cimpy`, `powerfactory`, `digsilent`, \
                 `matpower`, `oct2matpower`, `entsoe`, `entsoe_py`, \
                 `electricitymap`, `pypsa_eur`, `pypsa_earth`, \
                 `mininet`, `mininet_wifi`, `containernet`, `comnetsemu`, \
                 `ns3`, `ns`, `nsnam`, `omnetpp`, `omnet`, `inet`, `ryu`, \
                 `ryu_manager`, `pox`, `faucet`, `os_ken`, `osken`, \
                 `p4runtime`, `bmv2`, `behavioral_model`, `simple_switch`, \
                 `simple_switch_grpc`, `gns3`, `gns3server`, `core_emu`, \
                 `coreemu`, `imunes`, `kathara`, `netkit`, `vnx`, \
                 `dynamips`, `iouyap`, `vpcs`, `unetlab`, `eve_ng`, `eveng`, \
                 `gnuradio`, `gnuradio_core`, `gnuradio_runtime`, \
                 `gnuradio_qtgui`, `gnuradio_companion`, `grc`, `osmosdr`, \
                 `gr_osmosdr`, `soapysdr`, `soapy`, `pyrtlsdr`, `rtlsdr`, \
                 `rtl_sdr`, `hackrf`, `pyhackrf`, `uhd`, `usrp`, `bladerf`, \
                 `pybladerf`, `limesdr`, `limesuite`, `lime`, `sigmf`, \
                 `inspectrum`, `gqrx`, `cubicsdr`, `sdrangel`, `sdrpp`, \
                 `redhawk`, `pyadi`, `pyadi_iio`, `adi`, `iio`, `libiio`, \
                 `pysdr`, `digital_rf`, `radioconda`, \
                 `ros`, `rospy`, `rclpy`, `ros2`, `roscore`, `roslaunch`, \
                 `rosservice`, `rosbag`, `rosbag2`, `gazebo`, `gazebo_ros`, \
                 `gz_sim`, `ignition`, `ign_gazebo`, `moveit`, `moveit2`, \
                 `nav2`, `navigation2`, `webots`, `controller_manager`, \
                 `robot_state_publisher`, `joint_state_publisher`, `tf2_ros`, \
                 `rviz`, `rviz2`, `rqt`, `roslib`, `launch_ros`, `actionlib`, \
                 `smach`, `py_trees`, `flexbe`, \
                 `pymavlink`, `mavlink`, `dronekit`, `dronekit_sitl`, \
                 `mavsdk`, `mavsdk_server`, `ardupilot`, `ardupilotmega`, \
                 `px4`, `pypx4`, `mavproxy`, `qgroundcontrol`, `qgc`, \
                 `jmavsim`, `airsim`, `jsbsim`, `pyjsbsim`, `tellopy`, \
                 `djitellopy`, `tello`, `olympe`, `pyparrot`, `cflib`, \
                 `crazyflie`, `crazyflie_lib`, `uavcan`, `pycyphal`, \
                 `cyphal`, `dronecan`, `paparazzi`, `betaflight`, `inav`, \
                 `can`, `python_can`, `cantools`, `canmatrix`, `isotp`, \
                 `udsoncan`, `doipclient`, `doip`, `canopen`, `carla`, \
                 `scenic`, `sumo`, `traci`, `libsumo`, `sumolib`, `opencda`, \
                 `beamngpy`, `beamng`, `donkeycar`, `picarx`, `deepdrive`, \
                 `cityflow`, `metadrive`, `lgsvl`, `svl`, `nuplan`, \
                 `waymax`, `obd`, `python_obd`, `elm327`, \
                 `pymodbus`, `modbus`, `modbus_tk`, `minimalmodbus`, \
                 `umodbus`, `opcua`, `asyncua`, `opcua_asyncio`, `snap7`, \
                 `python_snap7`, `pyads`, `bacnet`, `bac0`, `bacpypes`, \
                 `bacpypes3`, `knx`, `xknx`, `knxproj`, `homeassistant`, \
                 `home_assistant`, `hass`, `hassapi`, `zigpy`, `zha`, \
                 `zigbee`, `zwave`, `zwave_js`, `python_openzwave`, \
                 `openzwave`, `openhab`, `pylogix`, `pycomm3`, `cpppo`, \
                 `etherip`, `pyfirmata`, `firmata`, \
                 `pyvisa`, `pyvisa_py`, `pyvisa_sim`, `pyvisa_shell`, \
                 `pyvxi11`, `vxi11`, `linuxgpib`, `usbtmc`, `nidaqmx`, \
                 `nidaq`, `daqmx`, `nidcpower`, `niswitch`, `nifgen`, \
                 `pymeasure`, `qcodes`, `zhinst`, `labjack`, `pydwf`, \
                 `picoscope`, `picotech`, `pymoku`, `pyrpl`, `pysigrok`, \
                 `sigrok`, `opentrons`, `pylabrobot`, `pyhamilton`, \
                 `redpitaya`, \
                 `octoprint`, `octolapse`, `moonraker`, `klipper`, \
                 `klippy`, `klipperscreen`, `mainsail`, `fluidd`, \
                 `fluidnc`, `marlin`, `repetier`, `repetierhost`, \
                 `repetierserver`, `pronterface`, `pronsole`, `printrun`, \
                 `printcore`, `slic3r`, `cura`, `curaengine`, \
                 `prusaslicer`, `prusa_slicer`, `superslicer`, \
                 `orcaslicer`, `orca_slicer`, `bambustudio`, \
                 `bambu_studio`, `ideamaker`, `simplify3d`, `kisslicer`, \
                 `mattercontrol`, `linuxcnc`, `machinekit`, `pathpilot`, \
                 `grbl`, `grblhal`, `cncjs`, `bcnc`, `chilipeppr`, \
                 `pygcode`, `pycam`, `camotics`, `opencamlib`, \
                 `gcoordinator`, `fullcontrol`, `meerk40t`, `visicut`, \
                 `laserweb`, `prusalink`, `prusa_connect`, \
                 `octoeverywhere`, `obico`, `thespaghettidetective`, \
                 `spaghetti_detective`, `simplyprint`, `astroprint`, \
                 `freqtrade`, `hummingbot`, `jesse`, `octobot`, \
                 `passivbot`, `cryptofeed`, `ib_insync`, `ibapi`, \
                 `vnpy`, `rqalpha`, `blankly`, `tensortrade`, `qlib`, \
                 `nautilus_trader`, `nautilus`, `enigma_catalyst`, \
                 `quantconnect`, `lean_cli`, `alpaca_trade_api`, \
                 `python_binance`, `binance`, \
                 `unicorn_binance_websocket_api`, `kucoin`, `krakenex`, \
                 `easytrader`, `futu`, \
                 `discord`, `discord_py`, `nextcord`, `disnake`, \
                 `hikari`, `interactions`, `pycord`, `telegram`, \
                 `telebot`, `aiogram`, `pyrogram`, `hydrogram`, \
                 `telethon`, `slack_bolt`, `slack_sdk`, `twitchio`, \
                 `nonebot`, `nonebot2`, `nio`, `matrix_nio`, `mautrix`, \
                 `mastodon`, `tweepy`, `praw`, `asyncpraw`, \
                 `code`, `asyncio`, \
                 `pdb`, …) \
                 stay out of Discord (they never end / open a browser Discord cannot drive). Try \
                 `python3 -c 'print(1)'`, `python3 -m json.tool`, or a short script path."
                    .to_string(),
            );
        }
        // Before bare-REPL: `node --run=dev` looks flag-only to the REPL heuristic (no positional),
        // same as `--watch` without a path — hang-specific tip must win.
        if cmd == "node" && stage_requests_hanging_node(stage) {
            return Err(
                "RUN_CMD: `node --inspect-brk` / `--inspect-wait` / `--watch` / `--run` stays out of Discord \
                 (debugger wait, file watch, or package.json script server never ends). Try `node -e 'console.log(1)'` or \
                 `node script.js` without `--inspect-brk` / `--inspect-wait` / `--watch` / `--run`."
                    .to_string(),
            );
        }
        if matches!(cmd.as_str(), "python" | "python3" | "node")
            && !has_stdin
            && stage_requests_interactive_repl(stage)
        {
            return Err(
                "RUN_CMD: interactive `python` / `python3` / `node` REPL stays out of Discord \
                 (it never ends). Try `python3 -c 'print(1)'`, `python3 script.py`, \
                 or `node -e 'console.log(1)'`."
                    .to_string(),
            );
        }
        if cmd == "npx" && stage_requests_interactive_npx(stage) {
            return Err(
                "RUN_CMD: interactive `npx` (no package) / `npx -c` / `npx --call` / forever-server \
                 packages (`serve`, `http-server`, `vite`, `next`, `nodemon`, `vitest`, `jest`, \
                 `cypress`, `playwright`, `prisma`, `expo`, …) / `--watch` / `--watchAll` / `--ui` \
                 stay out of Discord (interactive shell or forever script/dev/test/studio never ends). \
                 Try `npx -y cowsay hi` or `npx --yes <finite-pkg> <args>` without `--watch` / `--ui`."
                    .to_string(),
            );
        }
        if cmd == "npm" && stage_requests_interactive_npm(stage) {
            return Err(
                "RUN_CMD: interactive `npm login` / `npm adduser` / `npm init` / `npm create` / \
                 bare `npm exec` / `npm x` / `npm exec -c` / `npm x -c` / `npm exec --call` / \
                 `npm exec` forever-server packages (`serve`, `vite`, `http-server`, `vitest`, \
                 `jest`, `cypress`, `playwright`, `prisma`, …) / `--watch` / `--ui` / \
                 `npm publish` / `npm unpublish` / `npm edit` / bare `npm explore` / \
                 `npm start` / `npm stop` / `npm restart` / `npm run` / `npm run-script` / \
                 `npm rum` / `npm urn` / `npm config edit` / `npm c edit` / `npm conf edit` / \
                 `npm docs` / `npm home` / `npm bugs` / `npm repo` \
                 stays out of Discord (auth, OTP, prompts, editor, browser, subshell, forever \
                 script server, or `--watch` / `--ui` on tip carve-outs like `npm test` never \
                 end). Try `npm view <pkg>`, `npm ls`, `npm pack`, `npm fund`, `npm test` \
                 (without `--watch` / `--ui`), `npm config list`, `npm init -y`, \
                 `npm create -y <pkg>`, `npm exec -y cowsay -- hi`, or `npm explore <pkg> -- ls`."
                    .to_string(),
            );
        }
        if cmd == "git" && stage_requests_interactive_git(stage) {
            return Err(
                "RUN_CMD: interactive `git` (`add -p` / `-i` / `-e`/`--edit`, `stage -p` / `-i` / `-e`/`--edit`, \
                 `rebase -i`/`--continue`, patch modes, \
                 commit/merge/cherry-pick/revert/annotated-tag/notes without `-m`/`--no-edit`, \
                 `commit -e`/`--edit`, \
                 `pull` (any, incl. `--ff-only`/`--no-edit`), `config --edit`/`config edit`, \
                 `branch --edit-description`, `notes merge`, `notes prune`, \
                 `shortlog` (no revision-range) / \
                 `daemon` / `upload-pack` / `receive-pack` / `send-pack` / `fetch-pack` / \
                 `http-backend` / `upload-archive` / `cvsserver` / `instaweb` / `shell` / \
                 `credential` / `credential-cache` / `credential-cache--daemon` / `credential-store` / \
                 `credential-osxkeychain` / `credential-manager` / `credential-manager-core` / \
                 `filter-repo` / `send-email` / `imap-send` / `web--browse` / \
                 `fast-import` / `fsmonitor--daemon` / `remote-http` / `remote-https` / `remote-ftp` / \
                 `remote-ftps` / `remote-fd` / `remote-ext` / `http-fetch` / `http-push` / \
                 `filter-branch` / `gui--askpass` / `p4` / `quiltimport` / `fast-export` / \
                 `archimport` / `cvsexportcommit` / `request-pull` / `bundle` / `cvsimport` / \
                 `svn` / `maintenance` / `bisect` / `am` / `difftool--helper` / `hook` / \
                 `for-each-repo` / `submodule` / `submodule--helper` / `merge-index` / `merge-one-file` / \
                 `merge-file` / `merge-recursive` / `merge-recursive-ours` / `merge-recursive-theirs` / \
                 `merge-octopus` / `merge-ours` / `merge-resolve` / \
                 `merge-subtree` / `worktree` / `replay` / `gc` / `repack` / `prune-packed` / \
                 `prune` / `fsck` / `verify-pack` / `pack-redundant` / `fsck-objects` / \
                 `verify-commit` / `verify-tag` / `pack-refs` / `update-server-info` / `scalar` / \
                 `refs` / `range-diff` / `reflog expire` / `reflog delete` / \
                 `commit-graph write` / `multi-pack-index write|expire|repack` / \
                 `notes prune` / `shortlog` (no revision-range) / `pull` / \
                 `filter-repo` / `credential-manager` / `credential-manager-core` / \
                 `cat-file --batch*` / `hash-object --stdin` / \
                 `hash-object --stdin-paths` / `update-index --stdin` / `update-index --index-info` / \
                 `check-attr --stdin` / \
                 `check-ignore --stdin` / `column` / `stripspace` / `mktree` / `index-pack` / \
                 `unpack-objects` / `apply` (no patch path) / `pack-objects` / `show-index` / \
                 `fmt-merge-msg` / `interpret-trailers` / `commit-tree` (no `-m`/`-F`) / \
                 `update-ref --stdin` / `rev-list --stdin` / `name-rev --stdin` / \
                 `check-mailmap --stdin` / `clone` / `fetch` / `push` / `ls-remote` / \
                 `remote update` / `remote show` (no `-n`) / `remote prune` / \
                 `remote set-head -a|--auto` / `archive --remote` / `backfill` / `lfs` / `subtree` / \
                 `mktag` / `get-tar-commit-id` / `patch-id` / `mailinfo` / `mailsplit` / \
                 `checkout-index --stdin` / `diff-tree --stdin` / `for-each-ref --stdin` / \
                 `commit-graph write --stdin-commits` / `multi-pack-index write --stdin-packs` / \
                 `sparse-checkout set|add --stdin` / `check-ref-format --stdin` / \
                 `replace --edit` / `notes add|append -e` / \
                 `merge-tree --stdin` / `show-ref --exclude-existing` / `diff-pairs` / \
                 `sh-i18n--envsubst` / \
                 `log --stdin` / `whatchanged --stdin` / `show --stdin` / `format-patch --stdin` / \
                 `diff --stdin` / `name-rev --annotate-stdin` / `notes copy --stdin` / \
                 `notes remove --stdin` / `blame|annotate --contents -` / \
                 `bugreport` / `diagnose` / \
                 `difftool` / `mergetool` / `gui` / `citool` / `gitk` / \
                 `help --web` / `help -w` / `ls-files --stdin` / `rev-parse --stdin` / \
                 `grep -O|--open-files-in-pager` / `config edit` / `notes merge` / \
                 `submodule--helper` / `merge-index` / `merge-one-file` / `merge-file` / \
                 `merge-recursive` / `merge-recursive-ours` / `merge-recursive-theirs` / \
                 `merge-octopus` / `merge-ours` / `merge-resolve` / \
                 `merge-subtree` / `worktree` / `replay` / `gc` / `repack` / `prune-packed` / \
                 `prune` / `fsck` / `verify-pack` / `pack-redundant` / `fsck-objects` / \
                 `verify-commit` / `verify-tag` / `pack-refs` / `update-server-info` / `scalar` / \
                 `refs` / `range-diff` / `reflog expire` / `reflog delete` / \
                 `commit-graph write` / `multi-pack-index write|expire|repack` / \
                 `notes prune` / `shortlog` (no revision-range) / `pull` / \
                 `filter-repo` / `credential-manager` / `credential-manager-core`) \
                 stays out of Discord \
                 (hunk menus / editor / forever server / credential stdin / mail / browser / \
                 remote-http / network wait / filter-branch / filter-repo / credential-manager / \
                 askpass / p4 / quilt / fast-export / \
                 Arch / CVS / request-pull / bundle / cvsimport / svn / maintenance / bisect / \
                 am / difftool--helper / hook / for-each-repo / submodule / submodule--helper / \
                 merge-index / merge-one-file / merge-file / merge-recursive / \
                 merge-recursive-ours / merge-recursive-theirs / merge-octopus / \
                 merge-ours / merge-resolve / merge-subtree / worktree / replay / \
                 gc / repack / prune-packed / prune / fsck / verify-pack / \
                 pack-redundant / fsck-objects / verify-commit / verify-tag / \
                 pack-refs / update-server-info / scalar / \
                 refs migrate/verify / range-diff / reflog expire/delete / \
                 commit-graph write / multi-pack-index write|expire|repack / \
                 notes prune / shortlog stdin summary / pull network / \
                 cat-file batch / \
                 hash-object stdin / update-index stdin / update-index --index-info / \
                 check-attr stdin / check-ignore stdin / \
                 column / stripspace / mktree / index-pack / unpack-objects / apply stdin / \
                 pack-objects / show-index / fmt-merge-msg / interpret-trailers / commit-tree \
                 stdin / update-ref stdin / rev-list stdin / name-rev stdin / check-mailmap stdin / \
                 clone / fetch / push / ls-remote / remote update / remote show / remote prune / \
                 remote set-head --auto / archive --remote / backfill / \
                 lfs / subtree / mktag / get-tar-commit-id / patch-id / mailinfo / mailsplit / \
                 checkout-index stdin / diff-tree stdin / for-each-ref stdin / \
                 commit-graph --stdin-commits / multi-pack-index --stdin-packs / \
                 sparse-checkout stdin / check-ref-format stdin / replace --edit / notes -e / \
                 merge-tree stdin / show-ref --exclude-existing / diff-pairs / \
                 sh-i18n--envsubst / log --stdin / whatchanged --stdin / show --stdin / \
                 format-patch --stdin / diff --stdin / name-rev --annotate-stdin / \
                 notes copy --stdin / notes remove --stdin / blame|annotate --contents - / \
                 bugreport editor / diagnose archive / remote-query network / \
                 gitk GUI / help --web browser / ls-files stdin / rev-parse stdin / \
                 grep pager-open / config edit editor / notes merge conflict worktree / \
                 submodule--helper network / merge-index merge-program / merge-one-file helper / \
                 merge-file 3-way / merge strategy backends / \
                 merge-recursive-ours / merge-recursive-theirs / \
                 worktree linked-checkout / replay history-rewrite / \
                 gc pack rewrite / repack / prune-packed / \
                 prune loose objects / fsck connectivity / verify-pack / \
                 pack-redundant / fsck-objects alias / verify-commit pinentry / \
                 verify-tag pinentry / \
                 pack-refs / update-server-info / scalar enroll / \
                 refs migrate/verify / range-diff history walk / reflog expire/delete / \
                 commit-graph write / multi-pack-index write|expire|repack / \
                 notes prune / shortlog stdin summary / pull network / \
                 filter-repo history rewrite / credential-manager OAuth/GUI / \
                 GUI never end). \
                 Try `git status`, `git log -n 20`, `git reflog -n 20`, `git add <path>`, `git stage <path>`, \
                 `git commit -m \"…\"`, \
                 `git merge --no-edit <branch>`, `git notes add -m \"…\"`, \
                 `git config --get user.name`, `git config list`, `git tag -a v1 -m \"…\"`, \
                 `git cat-file -t HEAD`, \
                 `git hash-object <file>`, `git update-index --refresh`, \
                 `git check-attr attr -- <path>`, `git check-ignore <path>`, \
                 `git apply <patch>`, `git commit-tree <tree> -m \"…\"`, `git rev-list HEAD`, \
                 `git remote -v`, `git remote show -n <name>`, `git remote get-url <name>`, \
                 `git archive HEAD`, `git checkout-index -a`, `git diff-tree HEAD`, \
                 `git for-each-ref`, `git commit-graph verify`, `git multi-pack-index verify`, \
                 `git sparse-checkout list`, `git check-ref-format refs/heads/main`, \
                 `git replace -l`, `git merge-tree --write-tree <a> <b>`, `git show-ref`, \
                 `git show HEAD`, `git format-patch -1 HEAD`, `git diff HEAD~1 HEAD`, \
                 `git name-rev HEAD`, `git notes list`, `git notes get-ref`, `git notes remove <object>`, \
                 `git shortlog -sn HEAD`, \
                 `git blame HEAD -- <file>`, `git annotate <file>`, \
                 `git ls-files`, `git rev-parse HEAD`, `git grep <pattern>`, \
                 `git help status`, `git help daemon`, or `git help upload-pack`."
                    .to_string(),
            );
        }

        let stdin_data = prev_stdout.as_deref();
        prev_stdout = Some(run_single_command_shell(stage, &base, stdin_data)?);
    }

    let stdout = prev_stdout.unwrap_or_default();
    let out = String::from_utf8_lossy(&stdout);
    Ok(out.trim().to_string())
}

#[cfg(test)]
mod run_cmd_stage_validate_tests {
    use super::{reject_nested_interpreter, validate_run_cmd_stage_shape};

    #[test]
    fn shape_rejects_semicolon_chain() {
        assert!(validate_run_cmd_stage_shape("cat ~/.mac-stats/foo; ps").is_err());
    }

    #[test]
    fn shape_rejects_and_and() {
        assert!(validate_run_cmd_stage_shape("date && date").is_err());
    }

    #[test]
    fn shape_rejects_or_or() {
        assert!(validate_run_cmd_stage_shape("date || date").is_err());
    }

    #[test]
    fn shape_rejects_inner_pipe() {
        assert!(validate_run_cmd_stage_shape("cat a | wc").is_err());
    }

    #[test]
    fn shape_allows_top_level_split_only_in_runner() {
        // Validator is per-stage; inner | must fail.
        assert!(validate_run_cmd_stage_shape("date").is_ok());
        assert!(validate_run_cmd_stage_shape("wc -c").is_ok());
    }

    #[test]
    fn shape_rejects_command_substitution() {
        assert!(validate_run_cmd_stage_shape("echo $(whoami)").is_err());
    }

    #[test]
    fn shape_rejects_backticks() {
        assert!(validate_run_cmd_stage_shape("echo `whoami`").is_err());
    }

    #[test]
    fn shape_rejects_leading_subshell() {
        assert!(validate_run_cmd_stage_shape("( date )").is_err());
    }

    #[test]
    fn shape_allows_redir_merge() {
        assert!(validate_run_cmd_stage_shape("date 2>&1").is_ok());
    }

    #[test]
    fn shape_allows_amp_redirect() {
        assert!(validate_run_cmd_stage_shape("date &> /dev/null").is_ok());
    }

    #[test]
    fn shape_ignores_metachars_in_single_quotes() {
        assert!(validate_run_cmd_stage_shape("grep ';' ~/.mac-stats/schedules.json").is_ok());
    }

    #[test]
    fn nested_interpreter_rejects_sh() {
        assert!(reject_nested_interpreter("sh").is_err());
    }

    #[test]
    fn nested_interpreter_rejects_env() {
        assert!(reject_nested_interpreter("env").is_err());
    }

    #[test]
    fn pipeline_date_wc_integration() {
        let out = super::run_local_command("date | wc -c").expect("legal pipeline");
        assert!(!out.is_empty());
    }

    #[test]
    fn working_dir_prefers_repo_when_available() {
        // On maintainer machines cursor_agent_workspace points at mac-stats; otherwise None is ok.
        if let Some(dir) = super::run_cmd_working_dir() {
            assert!(dir.join("scripts").is_dir() || dir != std::path::Path::new("/"));
        }
    }

    #[test]
    fn pipeline_rejects_injected_second_command() {
        let err = super::run_local_command("date; wc").expect_err("compound should fail");
        assert!(
            err.contains(';') || err.contains("not allowed"),
            "unexpected err: {}",
            err
        );
    }

    #[test]
    fn tail_follow_detects_short_and_long_flags() {
        assert!(super::stage_requests_tail_follow(
            "tail -f ~/.mac-stats/debug.log"
        ));
        assert!(super::stage_requests_tail_follow(
            "tail -F ~/.mac-stats/debug.log"
        ));
        assert!(super::stage_requests_tail_follow(
            "tail --follow ~/.mac-stats/debug.log"
        ));
        assert!(super::stage_requests_tail_follow(
            "tail -fn80 ~/.mac-stats/debug.log"
        ));
        assert!(!super::stage_requests_tail_follow(
            "tail -n 80 ~/.mac-stats/debug.log"
        ));
        assert!(!super::stage_requests_tail_follow("date"));
    }

    #[test]
    fn tail_follow_rejected_by_run_local_command() {
        let err = super::run_local_command("tail -f ~/.mac-stats/debug.log")
            .expect_err("follow must SoftDisable");
        assert!(
            err.contains("tail -f") && err.contains("/logs"),
            "unexpected err: {err}"
        );
    }

    #[test]
    fn unbounded_ping_detects_missing_count() {
        assert!(super::stage_requests_unbounded_ping("ping 8.8.8.8"));
        assert!(super::stage_requests_unbounded_ping("ping -n google.com"));
        assert!(!super::stage_requests_unbounded_ping("ping -c 4 8.8.8.8"));
        assert!(!super::stage_requests_unbounded_ping("ping -c4 127.0.0.1"));
        assert!(!super::stage_requests_unbounded_ping("ping --count=3 example.com"));
        assert!(!super::stage_requests_unbounded_ping("date"));
    }

    #[test]
    fn unbounded_ping_rejected_by_run_local_command() {
        let err = super::run_local_command("ping 127.0.0.1").expect_err("unbounded ping");
        assert!(
            err.contains("ping") && err.contains("-c"),
            "unexpected err: {err}"
        );
    }

    #[test]
    fn unbounded_vm_stat_detects_interval_without_count() {
        assert!(super::stage_requests_unbounded_vm_stat("vm_stat 1"));
        assert!(super::stage_requests_unbounded_vm_stat("vm_stat 5"));
        assert!(!super::stage_requests_unbounded_vm_stat("vm_stat"));
        assert!(!super::stage_requests_unbounded_vm_stat("vm_stat -c 5 1"));
        assert!(!super::stage_requests_unbounded_vm_stat("vm_stat -c5 1"));
        assert!(!super::stage_requests_unbounded_vm_stat("date"));
    }

    #[test]
    fn unbounded_vm_stat_rejected_by_run_local_command() {
        let err = super::run_local_command("vm_stat 1").expect_err("interval vm_stat");
        assert!(
            err.contains("vm_stat") && err.contains("-c"),
            "unexpected err: {err}"
        );
    }

    #[test]
    fn unbounded_curl_detects_missing_max_time() {
        assert!(super::stage_requests_unbounded_curl(
            "curl https://example.com"
        ));
        assert!(super::stage_requests_unbounded_curl(
            "curl --connect-timeout 5 https://example.com"
        ));
        assert!(!super::stage_requests_unbounded_curl(
            "curl --max-time 20 https://example.com"
        ));
        assert!(!super::stage_requests_unbounded_curl(
            "curl -m 20 https://example.com"
        ));
        assert!(!super::stage_requests_unbounded_curl(
            "curl -m20 https://example.com"
        ));
        assert!(!super::stage_requests_unbounded_curl(
            "curl --max-time=15 https://example.com"
        ));
        assert!(!super::stage_requests_unbounded_curl("date"));
    }

    #[test]
    fn host_wait_forever_detects_w_flag() {
        assert!(super::stage_requests_host_wait_forever("host -w example.com"));
        assert!(super::stage_requests_host_wait_forever("host -vw example.com"));
        assert!(super::stage_requests_host_wait_forever(
            "host -w example.com 8.8.8.8"
        ));
        assert!(!super::stage_requests_host_wait_forever(
            "host example.com"
        ));
        assert!(!super::stage_requests_host_wait_forever(
            "host -W 5 example.com"
        ));
        assert!(!super::stage_requests_host_wait_forever(
            "host -W5 example.com"
        ));
        assert!(!super::stage_requests_host_wait_forever("date"));
    }

    #[test]
    fn host_wait_forever_rejected_by_run_local_command() {
        let err = super::run_local_command("host -w example.com").expect_err("host -w");
        assert!(
            err.contains("wait forever") || err.contains("never ends"),
            "unexpected: {err}"
        );
        // Finite -W stays allowed (may fail DNS — must not be forever reject).
        let ok_or_dns = super::run_local_command("host -W 2 example.com");
        if let Err(e) = ok_or_dns {
            assert!(
                !e.contains("wait forever") && !e.contains("never ends"),
                "host -W must not hit forever reject: {e}"
            );
        }
    }

    #[test]
    fn open_wait_forever_detects_w_flag() {
        assert!(super::stage_requests_open_wait_forever("open -W /tmp"));
        assert!(super::stage_requests_open_wait_forever("open -Wn -a TextEdit"));
        assert!(super::stage_requests_open_wait_forever(
            "open --wait-apps -a TextEdit"
        ));
        assert!(super::stage_requests_open_wait_forever("open -nW /tmp/x.txt"));
        assert!(!super::stage_requests_open_wait_forever("open /tmp"));
        assert!(!super::stage_requests_open_wait_forever("open -a TextEdit"));
        assert!(!super::stage_requests_open_wait_forever(
            "open -n -a TextEdit"
        ));
        // `--args` payload must not fake a wait flag.
        assert!(!super::stage_requests_open_wait_forever(
            "open -a TextEdit --args -W"
        ));
        assert!(!super::stage_requests_open_wait_forever("date"));
    }

    #[test]
    fn open_wait_forever_rejected_by_run_local_command() {
        let err = super::run_local_command("open -W /tmp").expect_err("open -W");
        assert!(
            err.contains("wait-apps") || err.contains("never ends") || err.contains("-W"),
            "unexpected: {err}"
        );
        // Non-wait open stays allowed (may fail path — must not be wait reject).
        let ok_or_path = super::run_local_command("open /tmp");
        if let Err(e) = ok_or_path {
            assert!(
                !e.contains("wait-apps") && !e.contains("quits"),
                "open without -W must not hit wait reject: {e}"
            );
        }
    }

    #[test]
    fn unbounded_curl_rejected_by_run_local_command() {
        let err = super::run_local_command("curl https://example.com").expect_err("unbounded curl");
        assert!(
            err.contains("curl") && err.contains("max-time"),
            "unexpected err: {err}"
        );
    }

    #[test]
    fn unbounded_dig_detects_missing_time() {
        assert!(super::stage_requests_unbounded_dig("dig example.com"));
        assert!(super::stage_requests_unbounded_dig(
            "dig @8.8.8.8 example.com +short"
        ));
        assert!(super::stage_requests_unbounded_dig(
            "dig example.com +tries=3"
        ));
        assert!(!super::stage_requests_unbounded_dig(
            "dig +time=5 example.com"
        ));
        assert!(!super::stage_requests_unbounded_dig(
            "dig +timeout=3 @8.8.8.8 example.com"
        ));
        assert!(!super::stage_requests_unbounded_dig(
            "dig EXAMPLE.COM +TIME=5"
        ));
        assert!(!super::stage_requests_unbounded_dig("date"));
    }

    #[test]
    fn unbounded_dig_rejected_by_run_local_command() {
        let err = super::run_local_command("dig example.com").expect_err("unbounded dig");
        assert!(
            err.contains("dig") && (err.contains("+time") || err.contains("timeout")),
            "unexpected err: {err}"
        );
        // Bounded dig stays allowed (may fail DNS — must not be unbounded reject).
        let ok_or_dns = super::run_local_command("dig +time=2 example.com");
        if let Err(e) = ok_or_dns {
            assert!(
                !e.contains("+time=") && !e.contains("slow DNS"),
                "dig +time= must not hit unbounded reject: {e}"
            );
        }
    }

    #[test]
    fn interactive_nslookup_detects_bare_prompt() {
        assert!(super::stage_requests_interactive_nslookup("nslookup"));
        assert!(super::stage_requests_interactive_nslookup("nslookup -type=MX"));
        assert!(!super::stage_requests_interactive_nslookup(
            "nslookup example.com"
        ));
        assert!(!super::stage_requests_interactive_nslookup(
            "nslookup -type=MX example.com"
        ));
        assert!(!super::stage_requests_interactive_nslookup("date"));
    }

    #[test]
    fn interactive_nslookup_rejected_by_run_local_command() {
        let err = super::run_local_command("nslookup").expect_err("interactive nslookup");
        assert!(
            err.contains("nslookup") && err.contains("example.com"),
            "unexpected err: {err}"
        );
    }

    #[test]
    fn interactive_repl_detects_bare_python_node() {
        assert!(super::stage_requests_interactive_repl("python3"));
        assert!(super::stage_requests_interactive_repl("python"));
        assert!(super::stage_requests_interactive_repl("node"));
        assert!(super::stage_requests_interactive_repl("python3 -i"));
        assert!(!super::stage_requests_interactive_repl(
            "python3 -c 'print(1)'"
        ));
        assert!(!super::stage_requests_interactive_repl(
            "python3 -m json.tool"
        ));
        assert!(!super::stage_requests_interactive_repl(
            "python3 script.py"
        ));
        assert!(!super::stage_requests_interactive_repl(
            "node -e 'console.log(1)'"
        ));
        assert!(!super::stage_requests_interactive_repl("node app.js"));
        assert!(!super::stage_requests_interactive_repl("date"));
    }

    #[test]
    fn hanging_python_module_detects_server_and_repl() {
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m http.server"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m http.server 8000"
        ));
        assert!(super::stage_requests_hanging_python_module("python -m code"));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m asyncio"
        ));
        assert!(super::stage_requests_hanging_python_module("python3 -m pdb"));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mhttp.server"
        ));
        // ASGI/WSGI forever servers leftover after stdlib http.server / wsgiref.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m uvicorn app:app"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gunicorn app:app"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m waitress --listen=127.0.0.1:8080 app"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m daphne app.asgi:application"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hypercorn app:app"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m granian app:app"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flask run"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m django runserver"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -muvicorn app:app"
        ));
        // Classic / async Python web leftovers after ASGI/WSGI binaries.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aiohttp.web"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tornado.httpserver"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bottle"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cherrypy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cheroot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sanic server.app"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m quart run"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m werkzeug.serving"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m starlette"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fastapi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m twisted"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m falcon"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m litestar"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m blacksheep"
        ));
        // Notebook / data-app forever-servers leftover after classic/async web.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m streamlit run app.py"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gradio app.py"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jupyter notebook"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jupyterlab"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m notebook"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dash"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bokeh serve app.py"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m panel serve app.py"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nicegui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m reflex run"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tensorboard --logdir=logs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mlflow ui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m marimo run app.py"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flet run app.py"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m voila notebook.ipynb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pydoc -p 8080"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mstreamlit run app.py"
        ));
        // GUI / Tk event-loop leftovers after notebook/data-app (desktop mainloop hang).
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tkinter"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tkinter.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m turtle"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m turtledemo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pygame"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m arcade"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyqt5"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyside6"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kivy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m customtkinter"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m multiprocessing.forkserver"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m multiprocessing.resource_tracker"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mtkinter"
        ));
        // Browser-open / extra REPL leftovers after npm-docs-browser + ipython/ptpython.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m webbrowser"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m webbrowser https://example.com"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m antigravity"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bpython"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mwebbrowser"
        ));
        // Forever task-queue / file-watcher leftovers after webbrowser/bpython.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m celery"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m celery worker -A app"
        ));
        assert!(super::stage_requests_hanging_python_module("python3 -m rq"));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rq worker"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dramatiq app"
        ));
        assert!(super::stage_requests_hanging_python_module("python3 -m huey"));
        assert!(super::stage_requests_hanging_python_module("python3 -m arq"));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m watchfiles ."
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m watchdog"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mcelery"
        ));
        // Workflow-orchestrator / load-test / MITM-proxy / Procfile leftovers after celery/watchfiles.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flower"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flower --port=5555"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prefect"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prefect server start"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m airflow"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m airflow webserver"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dagster"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dagster dev"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m luigi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m locust"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mitmproxy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mitmdump"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mitmweb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scrapy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scrapy shell"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m honcho start"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m foreman start"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mflower"
        ));
        // Distributed-compute / process-supervisor leftovers after flower/honcho.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ray"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ray start --head"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dask"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dask.distributed"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyspark"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ipyparallel"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m supervisor"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m supervisord"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m circus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mray"
        ));
        // ML model-serving leftovers after ray/dask/supervisor.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vllm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vllm.entrypoints.openai.api_server"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sglang"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m llama_cpp.server"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bentoml"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mlserver"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mosec"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m torchserve"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m text_generation_server"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lmdeploy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openllm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m infinity"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m infinity_emb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tensorrt_llm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m trtllm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mvllm"
        ));
        // Vector-DB / embedding-index leftovers after vllm/sglang/bentoml.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m chromadb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m chromadb.app"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m chroma run"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qdrant"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m milvus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m weaviate"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m txtai"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lancedb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m deeplake"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mchromadb"
        ));
        // Remote/IDE debugger attach leftovers after chromadb/vector-DB.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m debugpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m debugpy --listen 5678"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ptvsd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pydevd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m remote_pdb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m web_pdb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pudb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ipdb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wdb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rpdb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mdebugpy"
        ));
        // Docs / static-site live-reload leftovers after debugpy.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mkdocs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mkdocs serve"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sphinx_autobuild"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sphinx_autobuild docs docs/_build/html"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m livereload"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pelican"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pelican --listen"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lektor"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lektor server"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nikola"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nikola auto"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m grip"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m grip README.md"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mmkdocs"
        ));
        // API-mock / cloud-emulator / reverse-tunnel leftovers after mkdocs.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m httpbin"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m moto"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m moto_server"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m moto.server"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m localstack"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m localstack_core"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m minio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyngrok"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sshtunnel"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytest_httpserver"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wiremock"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mhttpbin"
        ));
        // Local HTTP/SOCKS proxy leftovers after pyngrok/sshtunnel.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m proxy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m proxy --hostname 127.0.0.1 --port 8899"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pproxy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pproxy -l http://:8080"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m shadowsocks"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sslocal"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ssserver"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mproxy"
        ));
        // Non-HTTP protocol servers leftover after HTTP/SOCKS proxies.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aiosmtpd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aiosmtpd -n -l localhost:8025"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyftpdlib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyftpdlib -p 2121"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m amqtt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hbmqtt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gmqtt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dnslib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -maiosmtpd"
        ));
        // RPC / remote-object forever-servers leftover after protocol-servers.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rpyc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rpyc.servers.classic_server"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyro4"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyro5"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zerorpc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nameko"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m grpclib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aiogrpc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m grpc_tools"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m thriftpy2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jsonrpclib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jsonrpclib_pelix"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mrpyc"
        ));
        // AMQP / Kafka / Redis broker-consumer leftovers after RPC remoting.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pika"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pika.adapters.blocking_connection"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kombu"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aio_pika"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aiokafka"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kafka"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m redis"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aredis"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aioredis"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpika"
        ));
        // Alt-messaging / memcache / coordination leftovers after Redis/Kafka/AMQP.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nats"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nats.aio.client"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pulsar"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m memcached"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymemcache"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m etcd3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m consul"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kazoo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mnats"
        ));
        // WebSocket / Socket.IO leftovers after NATS/Pulsar / HTTP ASGI.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m websockets"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m websockets.legacy.server"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m websocket"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m socketio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_socketio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m engineio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_engineio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mwebsockets"
        ));
        // ZeroMQ / nanomsg leftovers after WebSocket / Socket.IO.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zmq"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zmq.devices"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyzmq"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nng"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pynng"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nanomsg"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mzmq"
        ));
        // Interactive DB / TTY client shells leftover after ZeroMQ / nanomsg.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pgcli"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mycli"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m litecli"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m iredis"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mssql_cli"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sqlcl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m serial.tools.miniterm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpgcli"
        ));
        // Interactive data-explorer / embedded-SQL TUI leftovers after remote DB shells.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m duckdb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m harlequin"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m visidata"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mduckdb"
        ));
        // General TUI / console-frontend leftovers after data-explorer TUIs.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m textual"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m textual.app"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m urwid"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m asciimatics"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m npyscreen"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jupyter_console"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m xonsh"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mtextual"
        ));
        // Embedded desktop webview / CEF leftovers after TUI frameworks.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pywebview"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m webview"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m webview.start"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m eel"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cefpython3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flaskwebgui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpywebview"
        ));
        // Menu-bar / status-item tray leftovers after desktop webview.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rumps"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rumps.events"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pystray"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mrumps"
        ));
        // Global input / hotkey listener leftovers after menu-bar tray.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pynput"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pynput.keyboard"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m keyboard"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mouse"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpynput"
        ));
        // Desktop automation / screen-control leftovers after pynput.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyautogui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyautogui.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pydirectinput"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mouseinfo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pywinauto"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m atomacos"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m atomac"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m autopy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpyautogui"
        ));
        // Voice / mic forever-listener leftovers after desktop automation.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m speech_recognition"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m speech_recognition.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vosk"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sounddevice"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyaudio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pvporcupine"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pvrecorder"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyttsx3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mspeech_recognition"
        ));
        // BLE / mDNS device-discovery forever-scanner leftovers after voice/mic.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bleak"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bleak.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bluepy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pybluez"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bleson"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m adafruit_ble"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zeroconf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m netdisco"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pybonjour"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mbleak"
        ));
        // USB / HID forever device-I/O leftovers after BLE/mDNS discovery.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyusb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyusb.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m usb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m usb1"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m libusb1"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hid"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hidapi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m easyhid"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cython_hidapi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpyusb"
        ));
        // Packet-capture / sniff forever leftovers after USB/HID.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scapy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scapy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyshark"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pcapy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pcapyplus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pypcap"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m netfilterqueue"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nflog"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mscapy"
        ));
        // Browser-automation forever leftovers after packet-capture.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m selenium"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m selenium.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m playwright"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m splinter"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyppeteer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m seleniumwire"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m helium"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mselenium"
        ));
        // Screen-capture / framebuffer-grab forever leftovers after browser-automation.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mss"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mss.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dxcam"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bettercam"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyscreenshot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m desktopmagic"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_mss"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mmss"
        ));
        // Camera / webcam capture forever leftovers after screen-capture.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cv2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cv2.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m opencv"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m picamera"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m picamera2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pygrabber"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m v4l2capture"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m simplecv"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mcv2"
        ));
        // Video / media demux-encode forever leftovers after camera/webcam.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m moviepy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m moviepy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m imageio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m imageio_ffmpeg"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m av"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m skvideo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vidgear"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m decord"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ffmpeg"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyffmpeg"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mmoviepy"
        ));
        // Media download / live-stream capture forever leftovers after demux.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yt_dlp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yt_dlp.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m youtube_dl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytube"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m you_get"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m streamlink"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gallery_dl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -myt_dlp"
        ));
        // Torrent / P2P swarm forever leftovers after media-download.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m libtorrent"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m libtorrent.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aria2p"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m transmission_rpc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qbittorrentapi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m deluge"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mlibtorrent"
        ));
        // Usenet / NZB download forever leftovers after torrent/P2P swarm.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sabnzbd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sabnzbd.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nzbget"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nzbhydra"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nzbhydra2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pynewsreader"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -msabnzbd"
        ));
        // Chat / IM protocol forever leftovers after Usenet/NZB.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m irc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m irc.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pydle"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sopel"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m limnoria"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m slixmpp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sleekxmpp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mirc"
        ));
        // Email sync / IMAP forever leftovers after chat/IM protocol.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m offlineimap"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m offlineimap.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m getmail"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mailpile"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m imapclient"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m imapfw"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m alot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mofflineimap"
        ));
        // Calendar / contacts sync forever leftovers after email IMAP.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vdirsyncer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vdirsyncer.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m caldav"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m carddav"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m khal"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m todoman"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m radicale"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mvdirsyncer"
        ));
        // Cloud file sync / WebDAV forever leftovers after calendar/contacts.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wsgidav"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wsgidav.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m webdav3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m webdavclient3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pywebdav"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nextcloud"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nextcloud_client"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m owncloud"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dropbox"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m seafile"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mwsgidav"
        ));
        // Backup / archive sync forever leftovers after cloud file sync / WebDAV.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m duplicity"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m duplicity.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m borgbackup"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m borg"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rdiff_backup"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bup"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m attic"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mduplicity"
        ));
        // Peer continuous file mirror forever leftovers after backup/archive.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m syncthing"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m syncthing.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pysyncthing"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dirsync"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gitannex"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m git_annex"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m foldersync"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -msyncthing"
        ));
        // FUSE / remote network mount forever leftovers after peer file mirror.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fusepy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fusepy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyfuse3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m llfuse"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fuse"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m s3fs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gcsfs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sshfs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mfusepy"
        ));
        // Remote desktop / VNC / RDP session forever leftovers after FUSE mounts.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rdpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rdpy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyrdp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vncdotool"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyvnc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyvnc2swf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m novnc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m xpra"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mrdpy"
        ));
        // VPN / network tunnel forever leftovers after remote desktop.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openvpn"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openvpn.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openvpn3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openconnect"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sshuttle"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m softether"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m softether_vpn"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pritunl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m outline_vpn"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mopenvpn"
        ));
        // Tor / onion routing forever leftovers after VPN / network tunnel.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tor"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stem"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stem.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m txtorcon"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nyx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m onionbalance"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m torsocks"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m torpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytor"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mtor"
        ));
        // I2P / Freenet / IPFS / Hypercore overlay forever leftovers after Tor.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m i2p"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m i2plib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m i2plib.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyi2p"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m freenet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ipfs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ipfshttpclient"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ipfsapi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aioipfs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kubo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hypercore"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hyperdrive"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mipfs"
        ));
        // Blockchain / crypto P2P node forever leftovers after I2P/IPFS overlay.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bitcoin"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bitcoinrpc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bitcoinlib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bitcoinlib.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bitcoind"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ethereum"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m web3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m geth"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ganache"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ganache_cli"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m brownie"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m solana"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m substrate"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mweb3"
        ));
        // Crypto mining / hashrate worker forever leftovers after blockchain nodes.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m xmrig"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ethminer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m minerd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cpuminer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cgminer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bfgminer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nbminer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nicehash"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mining"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mining.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyminers"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mxmrig"
        ));
        // Volunteer / distributed scientific compute forever leftovers after mining.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m boinc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyboinc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m boinc_client"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m boinccmd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m foldingathome"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fahclient"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fah"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fah.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m worldcommunitygrid"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gridrepublic"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m charityengine"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mboinc"
        ));
        // HPC / batch cluster scheduler forever leftovers after volunteer compute.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m htcondor"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m condor"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyslurm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m slurm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pbs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m torque"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pbspro"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sge"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gridscheduler"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m drmaa"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lsf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openlava"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m htcondor.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mhtcondor"
        ));
        // Scientific workflow / pipeline engine forever leftovers after HPC/batch.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m snakemake"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nextflow"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cromwell"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flyte"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flytekit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kedro"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cwltool"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m toil"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pegasus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bpipe"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m snakemake.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -msnakemake"
        ));
        // ML experiment tracking / hyperparameter-search forever leftovers after
        // scientific workflow engines.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wandb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m neptune"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m neptune_client"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sacred"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sacredboard"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m clearml"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m clearml_agent"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m comet_ml"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m comet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m optuna"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m optuna_dashboard"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m guildai"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m determined"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wandb.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mwandb"
        ));
        // AutoML / NAS forever leftovers after ML experiment trackers.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m autosklearn"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tpot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nni"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nnictl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flaml"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m autogluon"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hyperopt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m h2o"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pycaret"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ludwig"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m keras_tuner"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kerastuner"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m autosklearn.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mautosklearn"
        ));
        // Distributed DL trainer / launcher forever leftovers after AutoML/NAS.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m deepspeed"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m horovod"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lightning"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytorch_lightning"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m accelerate"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fairscale"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m megatron"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m megatron_lm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m colossalai"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m composer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m torchelastic"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m deepspeed.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mdeepspeed"
        ));
        // LLM fine-tuning / SFT forever leftovers after distributed DL trainers.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m axolotl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m unsloth"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m trl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m peft"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m llamafactory"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m llama_factory"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m torchtune"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m litgpt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openrlhf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lmflow"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m skypilot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m axolotl.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -maxolotl"
        ));
        // Local LLM chat UI / GGUF runner forever leftovers after LLM fine-tune/SFT.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ollama"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gpt4all"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m koboldai"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m koboldcpp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m exllama"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m exllamav2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ctransformers"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m text_generation_webui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m textgen"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fastchat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fschat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ollama.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mollama"
        ));
        // Local image / diffusion UI forever leftovers after local LLM chat/GGUF.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m comfyui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m comfy_ui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m comfy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m invokeai"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fooocus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stable_diffusion_webui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sd_webui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sdwebui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m a1111"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m automatic1111"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m webui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m comfyui.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mcomfyui"
        ));
        // Local neural TTS / speech-synthesis forever leftovers after local image/diffusion UI.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tts"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m coqui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m coqui_tts"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m piper"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bark"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tortoise"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tortoise_tts"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m melotts"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m melo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m styletts"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m styletts2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openvoice"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m xtts"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m silero"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m silero_tts"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tts.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mtts"
        ));
        // Voice conversion / singing-voice conversion forever leftovers after local neural TTS.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rvc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rvc_python"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m so_vits_svc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m so_vits"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sovits"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m softvc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ddsp_svc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m retrieval_based_vc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m voice_conversion"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m seed_vc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openvpi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rvc.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mrvc"
        ));
        // Audio source separation / stem-split forever leftovers after voice conversion.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m demucs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spleeter"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m uvr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m uvr5"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m audio_separator"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openunmix"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sepformer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m asteroid"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lasaft"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m htdemucs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mdxnet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m demucs.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mdemucs"
        ));
        // Music generation / generative-audio forever leftovers after stem-split.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m musicgen"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m audiocraft"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stable_audio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stable_audio_tools"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m riffusion"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m audioldm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m audioldm2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m musiclm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jukebox"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m harmonai"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dance_diffusion"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m moshi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m musicgen.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mmusicgen"
        ));
        // ASR / speech-to-text / Whisper transcription forever leftovers after musicgen.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m whisper"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openai_whisper"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m faster_whisper"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m whisperx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m insanely_fast_whisper"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m whisper_timestamped"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stable_whisper"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m whisper_ctranslate2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m whisper_cpp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m whispercpp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyannote"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m deepspeech"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m whisper.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mwhisper"
        ));
        // OCR / document-vision forever leftovers after Whisper ASR.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m easyocr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m paddleocr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m paddle_ocr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m doctr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m surya"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m marker"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m marker_pdf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m keras_ocr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mmocr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rapidocr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cnocr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m chineseocr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m easyocr.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -measyocr"
        ));
        // Face recognition / biometric vision forever leftovers after OCR.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m face_recognition"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m deepface"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m deep_face"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m insightface"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m insight_face"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m retinaface"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m retina_face"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mtcnn"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m facenet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m facenet_pytorch"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m face_rec"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openface"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m face_recognition.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mface_recognition"
        ));
        // Object detection / YOLO / pose forever leftovers after face recognition.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ultralytics"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yolo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yolov5"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yolov8"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yolov9"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yolov10"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yolox"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m detectron2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m detectron"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mediapipe"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mmdet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mmpose"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mmcv"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openpose"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m supervision"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m groundingdino"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m segment_anything"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sam2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ultralytics.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -multralytics"
        ));
        // Image restoration / super-resolution forever leftovers after YOLO/pose.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m realesrgan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m real_esrgan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gfpgan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m codeformer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m esrgan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m basicvsr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m basicvsrpp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m restoreformer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m facexlib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m swinir"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m basicsr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mmedit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mmagic"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m realesrgan.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mrealesrgan"
        ));
        // Video generation / text-to-video forever leftovers after image restoration/SR.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m animatediff"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m animate_diff"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cogvideo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cogvideox"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m opensora"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m open_sora"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zeroscope"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m i2vgen"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lavie"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m videocrafter"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m video_crafter"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dynamicrafter"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dynami_crafter"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stable_video_diffusion"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stable_video"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hunyuanvideo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hunyuan_video"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ltx_video"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ltxvideo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m text2video_zero"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m animatediff.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -manimatediff"
        ));
        // 3D generation / NeRF / Gaussian splat forever leftovers after T2V.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nerfstudio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nerf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gaussian_splatting"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gaussiansplatting"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gsplat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m threestudio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m three_studio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m shap_e"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m shape_e"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dreamfusion"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dream_fusion"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m instant_ngp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m instantngp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zero123"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zero123plus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wonder3d"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m triposr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openlrm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lrm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nerfstudio.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mnerfstudio"
        ));
        // Mesh / point-cloud / CAD processing forever leftovers after 3D/NeRF.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m open3d"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m trimesh"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymeshlab"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m meshlab"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m blender"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyrender"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kaolin"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytorch3d"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytorch_3d"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m polyscope"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vedo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyvista"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mayavi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m libigl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymesher"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m meshroom"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m alicevision"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m open3d.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mopen3d"
        ));
        // Robotics / physics / RL simulator forever leftovers after mesh/CAD.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gym"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gymnasium"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mujoco"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pybullet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m isaacgym"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m isaac_gym"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m isaaclab"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m isaac_lab"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m isaacsim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m isaac_sim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m habitat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m habitat_sim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dm_control"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m robosuite"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mani_skill"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m maniskill"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m panda_gym"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stable_baselines3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stable_baselines"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sb3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mlagents"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mlagents_envs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gym.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mgymnasium"
        ));
        // Quantum computing / circuit simulator forever leftovers after robotics/RL.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qiskit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cirq"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pennylane"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qutip"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m braket"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m amazon_braket"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyquil"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m strawberryfields"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qibo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m projectq"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qulacs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bluequbit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qsharp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytket"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qiskit.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mqiskit"
        ));
        // Finite-element / CFD solver forever leftovers after quantum circuit-sim.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fenics"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fenicsx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dolfin"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dolfinx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m firedrake"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sfepy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ngsolve"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openfoam"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyopenfoam"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m su2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyansys"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ansys"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m calculix"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m getfem"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fipy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fenics.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mfenics"
        ));
        // Molecular dynamics / computational chemistry forever leftovers after FEM/CFD.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gromacs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pygromacs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lammps"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pylammps"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openmm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mdanalysis"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mdtraj"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hoomd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hoomd_blue"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ase"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m amber"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ambertools"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytraj"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m namd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cp2k"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m psi4"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyscf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nwchem"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gromacs.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mgromacs"
        ));
        // Bioinformatics / single-cell / genomics forever leftovers after MD/chem.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scanpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m anndata"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cellxgene"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cellxgene_census"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m squidpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scvi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scvi_tools"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m muon"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cellrank"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scvelo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyscenic"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scanorama"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scrublet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qiime"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qiime2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m multiqc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m biopython"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scanpy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mscanpy"
        ));
        // Geospatial / GIS / earth-observation forever leftovers after bioinformatics.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m geopandas"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m geemap"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m leafmap"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m folium"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m osmnx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rasterio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fiona"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cartopy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qgis"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m arcgis"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m earthengine"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ee"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m planetary_computer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stackstac"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rioxarray"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m keplergl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pydeck"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gdal"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m osgeo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m geopandas.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mgeopandas"
        ));
        // Astronomy / astrophysics forever leftovers after geospatial.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m astropy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sunpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lightkurve"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ginga"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m glue"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m glueviz"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pynbody"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m healpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ccdproc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m photutils"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m regions"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m reproject"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m casa"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m casatools"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m casatasks"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m poliastro"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m astroquery"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m astroplan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m astropy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mastropy"
        ));
        // Climate / meteorology forever leftovers after astronomy.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m metpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m iris"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cfgrib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cdsapi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m climlab"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m siphon"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wrf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wrf_python"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wrfpython"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pycontrails"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m xclim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m climpred"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m intake_esm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pygrib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m eccodes"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m herbie"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wetterdienst"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m meteostat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pvlib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m earthkit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m earthkit_data"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m earthkit_meteo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m metpy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mmetpy"
        ));
        // Oceanography / marine forever leftovers after climate.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m oceanspy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gsw"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m seawater"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m argopy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m erddapy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m copernicusmarine"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m motuclient"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m motu"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wavespectra"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m parcels"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m oceanparcels"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyroms"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m croco"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m croco_tools"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hycom"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m oceancolor"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyoos"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pocean"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pocean_core"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ioos"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ioos_qc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m oceanlyz"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m oceanspy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -moceanspy"
        ));
        // Seismology / geophysics forever leftovers after oceanography.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m obspy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyrocko"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m seispy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m seisbench"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m eqcorrscan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m snuffler"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m msnoise"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyasdf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m redpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hvsrpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mtpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gemlog"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m obspyck"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pysep"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rfpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyfk"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m disba"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m swprocess"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m geopsy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nsls1d"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m obspy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mobspy"
        ));
        // Materials science / crystallography forever leftovers after seismology.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymatgen"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m matminer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m atomate"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m atomate2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m custodian"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyxtal"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m phonopy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m phono3py"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mp_api"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m maggma"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m emmet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jarvis"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jarvis_tools"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sumo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hiphive"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m amset"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gemmi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cctbx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dials"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m seekpath"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymatgen.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpymatgen"
        ));
        // Cheminformatics / drug discovery forever leftovers after materials.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rdkit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openbabel"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pybel"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m deepchem"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mordred"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m datamol"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m meeko"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m oddt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m chembl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m chembl_webresource_client"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pubchepy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pubchempy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m padelpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m indigo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m moleculekit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prolif"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m torchdrug"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dgllife"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m chemprop"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m molvs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m autodock"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vina"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m smina"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gnina"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rdkit.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mrdkit"
        ));
        // Structural biology / protein structure forever leftovers after cheminformatics.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m alphafold"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m colabfold"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openfold"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m esmfold"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m omegafold"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m helixfold"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rosettafold"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyrosetta"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rosetta"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m modeller"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymol"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m chimerax"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m chimera"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nglview"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m biotite"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prody"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m proteinmpnn"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rfdiffusion"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m colabdesign"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m immunebuilder"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m foldseek"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cryosparc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m relion"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m alphafold.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -malphafold"
        ));
        // Neuroimaging / EEG-MEG / MRI forever leftovers after structural biology.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nilearn"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nibabel"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dipy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fmriprep"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ants"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m antspyx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m freesurfer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mne"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mne_bids"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nipype"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nipy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m brainiak"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mriqc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qsiprep"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m smriprep"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m heudiconv"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pybids"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nipreps"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m deepmeg"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mne_connectivity"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mne_nirs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m totalspineseg"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spinalcordtoolbox"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sct"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nilearn.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mnilearn"
        ));
        // NLP / computational linguistics forever leftovers after neuroimaging.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spacy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stanza"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m allennlp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fairseq"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flair"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gensim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nltk"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m textblob"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m polyglot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m udpipe"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m trankit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m conllu"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m coreferee"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m neuralcoref"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spacy_transformers"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prodigy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m thinc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m weasel"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sacremoses"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sentence_transformers"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m haystack"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m farm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spacy_legacy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spacy_lookups_data"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spacy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mspacy"
        ));
        // Time-series / forecasting forever leftovers after NLP.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prophet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m neuralprophet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sktime"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m darts"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gluonts"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pmdarima"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tsfresh"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kats"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m orbit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m merlion"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m autots"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m greykite"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m statsforecast"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mlforecast"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hierarchicalforecast"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m neuralforecast"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tslearn"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m stumpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytorch_forecasting"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytorchforecasting"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flow_forecast"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m adtk"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ruptures"
        ));
        // Probabilistic programming / Bayesian MCMC forever leftovers after
        // time-series / forecasting.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymc3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymc4"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyro"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyro_ppl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m numpyro"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cmdstan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cmdstanpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pystan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m arviz"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bambi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aesara"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytensor"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m beanmachine"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m edward2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m edward"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tensorflow_probability"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tfp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m blackjax"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nutpie"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m emcee"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dynesty"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nestle"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ultranest"
        ));
        // Mathematical optimization / MIP / SDP forever leftovers after
        // probabilistic programming / Bayesian MCMC.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cvxpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cvxopt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pulp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ortools"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gurobipy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mosek"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m casadi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyomo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gekko"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cylp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyscipopt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mip"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_mip"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m highspy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m highs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m coptpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m xpress"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m docplex"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m amplpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m optlang"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m osqp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ecos"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m clarabel"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qpsolvers"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rsome"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m picos"
        ));
        // SAT / SMT / constraint programming forever leftovers after
        // mathematical optimization / MIP / SDP.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m z3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m z3solver"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m z3_solver"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cvc5"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yices"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yices2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pysat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_sat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m minizinc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymzn"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m numberjack"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_constraint"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m constraint"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m clingo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m clingcon"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m potassco"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pycosat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pysmt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bitwuzla"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m boolector"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mathsat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m glucose"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kissat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cadical"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m minisat"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m clasp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gringo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sugar"
        ));
        // Formal verification / theorem proving / model checking forever
        // leftovers after SAT / SMT / constraint programming.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lean"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lean4"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m leanprover"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lean_dojo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m coq"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m coqide"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rocq"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m isabelle"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m isabelle_client"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tla"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tlaplus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tlaps"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tlc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pytla"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m alloy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m alloy4"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spin"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyspin"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cbmc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m esbmc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m why3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m frama_c"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m framac"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dafny"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m klee"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vampire"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m eprover"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prover9"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spass"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cvc4"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m alectryon"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mathlib"
        ));
        // Computer algebra / symbolic mathematics forever leftovers after
        // formal verification / theorem proving.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sympy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sage"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sagemath"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sage_all"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gap"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gappy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m libgap"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m singular"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pysingular"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m maxima"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymaxima"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m giac"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m giacpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pari"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cypari"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cypari2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flint"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_flint"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyflint"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m macaulay2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m macaulay"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cadabra"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cadabra2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m polymake"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pypolymake"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m normaliz"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pynormaliz"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wolfram"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m wolframclient"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mathematica"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m octave"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m oct2py"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fricas"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openaxiom"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sympy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -msympy"
        ));
        // Control systems / dynamical systems / ODE-DAE forever leftovers after
        // computer algebra / symbolic mathematics.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m control"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_control"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pythoncontrol"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m slycot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m harold"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m do_mpc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dompc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m acados"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m acados_template"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rockit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mpcpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m matlab"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m matlab_engine"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m matlabengine"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m underactuated"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pydy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pydae"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m assimulo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sundials"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scikits_odes"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m odespy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m diffeqpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jitcdde"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jitcode"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pydelay"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyodesys"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyfmi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fmpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m omc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ompython"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m modelica"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dymola"
        ));
        // Circuit SPICE / EDA / HDL forever leftovers after control systems /
        // dynamical ODE-DAE.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyspice"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spice"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spiceypy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ngspice"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyngspice"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ahkab"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lcapy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m skidl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyeda"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gdsfactory"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gdstk"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gdspy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m phidl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kicad"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pcbnew"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m eeschema"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pykicad"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m skrf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scikit_rf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qucs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qucsator"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m xyce"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyxyce"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ltspice"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyltspice"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hspice"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m myhdl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cocotb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m amaranth"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nmigen"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyrtl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyverilog"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m siliconcompiler"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openlane"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openroad"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m yosys"
        ));
        // Parametric CAD / mechanical design forever leftovers after circuit
        // SPICE / EDA / HDL.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m freecad"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cadquery"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m build123d"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m solidpython"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m solidpython2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pythonocc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pythonocc_core"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m occ"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ocp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cq_editor"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cqgi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cqparts"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cqmore"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jupyter_cadquery"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cadquery_ocp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyocct"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rhino3dm"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rhinoscriptsyntax"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rhino"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ghpython"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m compas"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m compas_cad"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m specklepy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m speckle"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ifcopenshell"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ifc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ezdxf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymadcad"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m madcad"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pya"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m klayout"
        ));
        // Power systems / electrical grid forever leftovers after parametric
        // CAD / mechanical design.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pandapower"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pypower"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pypsa"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m grid2op"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m grid2op_env"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m powergridmodel"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m power_grid_model"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m opendssdirect"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m opendss"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dss"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pydss"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pandapipes"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m andes"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gridlabd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gridlab_d"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m psst"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cimpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m powerfactory"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m digsilent"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m matpower"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m oct2matpower"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m entsoe"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m entsoe_py"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m electricitymap"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pypsa_eur"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pypsa_earth"
        ));
        // Network simulation / SDN / network emulator forever leftovers
        // after power systems / electrical grid.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mininet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mininet_wifi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m containernet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m comnetsemu"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ns3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ns"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nsnam"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m omnetpp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m omnet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m inet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ryu"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ryu_manager"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pox"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m faucet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m os_ken"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m osken"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m p4runtime"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bmv2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m behavioral_model"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m simple_switch"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m simple_switch_grpc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gns3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gns3server"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m core_emu"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m coreemu"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m imunes"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kathara"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m netkit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vnx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dynamips"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m iouyap"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vpcs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m unetlab"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m eve_ng"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m eveng"
        ));
        // Software-defined radio / wireless PHY / RF forever leftovers
        // after network simulation / SDN.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gnuradio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gnuradio_core"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gnuradio_runtime"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gnuradio_qtgui"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gnuradio_companion"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m grc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m osmosdr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gr_osmosdr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m soapysdr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m soapy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyrtlsdr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rtlsdr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rtl_sdr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hackrf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyhackrf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m uhd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m usrp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bladerf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pybladerf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m limesdr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m limesuite"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lime"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sigmf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m inspectrum"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gqrx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cubicsdr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sdrangel"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sdrpp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m redhawk"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyadi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyadi_iio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m adi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m iio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m libiio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pysdr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m digital_rf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m radioconda"
        ));
        // Robotics middleware / ROS forever leftovers after SDR /
        // wireless PHY / RF.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ros"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rospy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rclpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ros2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m roscore"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m roslaunch"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rosservice"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rosbag"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rosbag2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gazebo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gazebo_ros"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gz_sim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ignition"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ign_gazebo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m moveit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m moveit2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nav2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m navigation2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m webots"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m controller_manager"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m robot_state_publisher"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m joint_state_publisher"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tf2_ros"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rviz"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rviz2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rqt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m roslib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m launch_ros"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m actionlib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m smach"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m py_trees"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m flexbe"
        ));
        // UAV / drone / autopilot / MAVLink forever leftovers after
        // robotics middleware / ROS.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymavlink"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mavlink"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dronekit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dronekit_sitl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mavsdk"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mavsdk_server"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ardupilot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ardupilotmega"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m px4"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pypx4"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mavproxy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qgroundcontrol"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qgc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jmavsim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m airsim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jsbsim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyjsbsim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tellopy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m djitellopy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tello"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m olympe"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyparrot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cflib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m crazyflie"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m crazyflie_lib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m uavcan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pycyphal"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cyphal"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dronecan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m paparazzi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m betaflight"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m inav"
        ));
        // automotive / CAN / traffic sim forever leftovers after
        // UAV / drone / autopilot / MAVLink.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m can"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_can"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cantools"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m canmatrix"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m isotp"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m udsoncan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m doipclient"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m doip"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m canopen"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m carla"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m scenic"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sumo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m traci"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m libsumo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sumolib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m opencda"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m beamngpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m beamng"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m donkeycar"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m picarx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m deepdrive"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cityflow"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m metadrive"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lgsvl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m svl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nuplan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m waymax"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m obd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_obd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m elm327"
        ));
        // industrial PLC / SCADA / building automation forever leftovers
        // after automotive / CAN / traffic sim.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymodbus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m modbus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m modbus_tk"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m minimalmodbus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m umodbus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m opcua"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m asyncua"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m opcua_asyncio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m snap7"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_snap7"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyads"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bacnet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bac0"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bacpypes"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bacpypes3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m knx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m xknx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m knxproj"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m homeassistant"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m home_assistant"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hass"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hassapi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zigpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zha"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zigbee"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zwave"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zwave_js"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_openzwave"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openzwave"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m openhab"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pylogix"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pycomm3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cpppo"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m etherip"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyfirmata"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m firmata"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymodbus.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpymodbus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m homeassistant.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mhomeassistant"
        ));
        // lab instrumentation / DAQ / T&M forever leftovers after
        // industrial PLC / SCADA / building automation.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyvisa"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyvisa_py"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyvisa_sim"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyvisa_shell"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyvxi11"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vxi11"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m linuxgpib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m usbtmc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nidaqmx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nidaq"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m daqmx"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nidcpower"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m niswitch"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nifgen"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymeasure"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qcodes"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m zhinst"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m labjack"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pydwf"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m picoscope"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m picotech"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymoku"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyrpl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pysigrok"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m sigrok"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m opentrons"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pylabrobot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyhamilton"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m redpitaya"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyvisa.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpyvisa"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m opentrons.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mopentrons"
        ));
        // CNC / 3D-print / CAM / laser forever leftovers after
        // lab instrumentation / DAQ / T&M.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m octoprint"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m octolapse"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m moonraker"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m klipper"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m klippy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m klipperscreen"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mainsail"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fluidd"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fluidnc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m marlin"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m repetier"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m repetierhost"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m repetierserver"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pronterface"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pronsole"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m printrun"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m printcore"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m slic3r"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cura"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m curaengine"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prusaslicer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prusa_slicer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m superslicer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m orcaslicer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m orca_slicer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bambustudio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bambu_studio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ideamaker"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m simplify3d"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kisslicer"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mattercontrol"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m linuxcnc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m machinekit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pathpilot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m grbl"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m grblhal"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cncjs"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m bcnc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m chilipeppr"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pygcode"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pycam"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m camotics"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m opencamlib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gcoordinator"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m fullcontrol"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m meerk40t"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m visicut"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m laserweb"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prusalink"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prusa_connect"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m octoeverywhere"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m obico"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m thespaghettidetective"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m spaghetti_detective"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m simplyprint"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m astroprint"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m octoprint.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -moctoprint"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m klippy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mklippy"
        ));
        // Algorithmic trading / crypto-bot forever leftovers after
        // CNC / 3D-print / CAM / laser.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m freqtrade"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hummingbot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m jesse"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m octobot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m passivbot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cryptofeed"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ib_insync"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ibapi"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m vnpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rqalpha"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m blankly"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tensortrade"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m qlib"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nautilus_trader"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nautilus"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m enigma_catalyst"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m quantconnect"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lean_cli"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m alpaca_trade_api"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m python_binance"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m binance"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m unicorn_binance_websocket_api"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m kucoin"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m krakenex"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m easytrader"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m futu"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m freqtrade.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mfreqtrade"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hummingbot.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mhummingbot"
        ));
        // Modern chat / social bot SDK forever leftovers after
        // algorithmic trading / crypto-bot.
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m discord"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m discord_py"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nextcord"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m disnake"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hikari"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m interactions"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pycord"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m telegram"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m telebot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m aiogram"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyrogram"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m hydrogram"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m telethon"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m slack_bolt"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m slack_sdk"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m twitchio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nonebot"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nonebot2"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m nio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m matrix_nio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mautrix"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mastodon"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m tweepy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m praw"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m asyncpraw"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m discord.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mdiscord"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m telegram.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mtelegram"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pandapower.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpandapower"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m mininet.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mmininet"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m gnuradio.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mgnuradio"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m ros.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mros"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m rospy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mrospy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymavlink.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpymavlink"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m dronekit.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mdronekit"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m can.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mcan"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m carla.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mcarla"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m freecad.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mfreecad"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pyspice.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpyspice"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m control.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mcontrol"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m lean.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mlean"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m z3.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mz3"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m cvxpy.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mcvxpy"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m pymc.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mpymc"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -m prophet.__main__"
        ));
        assert!(super::stage_requests_hanging_python_module(
            "python3 -mprophet"
        ));
        assert!(!super::stage_requests_hanging_python_module(
            "python3 -m json.tool"
        ));
        assert!(!super::stage_requests_hanging_python_module(
            "python3 -c 'print(1)'"
        ));
        assert!(!super::stage_requests_hanging_python_module(
            "python3 -m multiprocessing"
        ));
        assert!(!super::stage_requests_hanging_python_module("node"));
        assert!(!super::stage_requests_hanging_python_module("date"));
    }

    #[test]
    fn hanging_python_module_rejected_by_run_local_command() {
        let err = super::run_local_command("python3 -m http.server")
            .expect_err("hanging http.server");
        assert!(
            err.contains("http.server") || err.contains("never end"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m code").expect_err("hanging code");
        assert!(
            err.contains("code") || err.contains("never end"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m uvicorn app:app")
            .expect_err("hanging uvicorn");
        assert!(
            err.contains("uvicorn") || err.contains("never end") || err.contains("gunicorn"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m flask run").expect_err("hanging flask");
        assert!(
            err.contains("flask") || err.contains("never end") || err.contains("uvicorn"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m aiohttp.web")
            .expect_err("hanging aiohttp");
        assert!(
            err.contains("aiohttp")
                || err.contains("tornado")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m tornado")
            .expect_err("hanging tornado");
        assert!(
            err.contains("tornado")
                || err.contains("aiohttp")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m streamlit run app.py")
            .expect_err("hanging streamlit");
        assert!(
            err.contains("streamlit")
                || err.contains("jupyter")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m jupyter notebook")
            .expect_err("hanging jupyter");
        assert!(
            err.contains("jupyter")
                || err.contains("streamlit")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pydoc -p 8080")
            .expect_err("hanging pydoc");
        assert!(
            err.contains("pydoc")
                || err.contains("streamlit")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m tkinter").expect_err("hanging tkinter");
        assert!(
            err.contains("tkinter")
                || err.contains("turtle")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m turtle").expect_err("hanging turtle");
        assert!(
            err.contains("turtle")
                || err.contains("tkinter")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m multiprocessing.forkserver")
            .expect_err("hanging forkserver");
        assert!(
            err.contains("multiprocessing")
                || err.contains("tkinter")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Browser-open leftovers after npm-docs-browser — Discord cannot drive a browser tab.
        let err = super::run_local_command("python3 -m webbrowser https://example.com")
            .expect_err("hanging webbrowser");
        assert!(
            err.contains("webbrowser")
                || err.contains("antigravity")
                || err.contains("browser")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m antigravity")
            .expect_err("hanging antigravity");
        assert!(
            err.contains("antigravity")
                || err.contains("webbrowser")
                || err.contains("browser")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m bpython").expect_err("hanging bpython");
        assert!(
            err.contains("bpython")
                || err.contains("webbrowser")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Forever task-queue / file-watcher leftovers after webbrowser/bpython.
        let err = super::run_local_command("python3 -m celery worker -A app")
            .expect_err("hanging celery");
        assert!(
            err.contains("celery")
                || err.contains("rq")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m rq worker").expect_err("hanging rq");
        assert!(
            err.contains("rq")
                || err.contains("celery")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m watchfiles .")
            .expect_err("hanging watchfiles");
        assert!(
            err.contains("watchfiles")
                || err.contains("watchdog")
                || err.contains("celery")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Workflow-orchestrator / load-test / MITM-proxy leftovers after celery/watchfiles.
        let err = super::run_local_command("python3 -m flower --port=5555")
            .expect_err("hanging flower");
        assert!(
            err.contains("flower")
                || err.contains("prefect")
                || err.contains("celery")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m prefect server start")
            .expect_err("hanging prefect");
        assert!(
            err.contains("prefect")
                || err.contains("airflow")
                || err.contains("flower")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m mitmproxy")
            .expect_err("hanging mitmproxy");
        assert!(
            err.contains("mitmproxy")
                || err.contains("mitmdump")
                || err.contains("mitmweb")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m locust").expect_err("hanging locust");
        assert!(
            err.contains("locust")
                || err.contains("flower")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m honcho start")
            .expect_err("hanging honcho");
        assert!(
            err.contains("honcho")
                || err.contains("foreman")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Distributed-compute / process-supervisor leftovers after flower/honcho.
        let err = super::run_local_command("python3 -m ray start --head")
            .expect_err("hanging ray");
        assert!(
            err.contains("ray")
                || err.contains("dask")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m dask.distributed")
            .expect_err("hanging dask");
        assert!(
            err.contains("dask")
                || err.contains("ray")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m supervisord")
            .expect_err("hanging supervisord");
        assert!(
            err.contains("supervisor")
                || err.contains("circus")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m circus")
            .expect_err("hanging circus");
        assert!(
            err.contains("circus")
                || err.contains("supervisor")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // ML model-serving leftovers after ray/dask/supervisor.
        let err = super::run_local_command("python3 -m vllm.entrypoints.openai.api_server")
            .expect_err("hanging vllm");
        assert!(
            err.contains("vllm")
                || err.contains("sglang")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m llama_cpp.server")
            .expect_err("hanging llama_cpp");
        assert!(
            err.contains("llama_cpp")
                || err.contains("vllm")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m bentoml serve")
            .expect_err("hanging bentoml");
        assert!(
            err.contains("bentoml")
                || err.contains("mlserver")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m torchserve")
            .expect_err("hanging torchserve");
        assert!(
            err.contains("torchserve")
                || err.contains("vllm")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Vector-DB / embedding-index leftovers after vllm/sglang/bentoml.
        let err = super::run_local_command("python3 -m chromadb.app")
            .expect_err("hanging chromadb");
        assert!(
            err.contains("chromadb")
                || err.contains("chroma")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m qdrant")
            .expect_err("hanging qdrant");
        assert!(
            err.contains("qdrant")
                || err.contains("chromadb")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m weaviate")
            .expect_err("hanging weaviate");
        assert!(
            err.contains("weaviate")
                || err.contains("milvus")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m lancedb")
            .expect_err("hanging lancedb");
        assert!(
            err.contains("lancedb")
                || err.contains("deeplake")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Remote/IDE debugger attach leftovers after chromadb/vector-DB.
        let err = super::run_local_command("python3 -m debugpy --listen 5678")
            .expect_err("hanging debugpy");
        assert!(
            err.contains("debugpy")
                || err.contains("ptvsd")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pudb")
            .expect_err("hanging pudb");
        assert!(
            err.contains("pudb")
                || err.contains("ipdb")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m remote_pdb")
            .expect_err("hanging remote_pdb");
        assert!(
            err.contains("remote_pdb")
                || err.contains("web_pdb")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Docs / static-site live-reload leftovers after debugpy.
        let err = super::run_local_command("python3 -m mkdocs serve")
            .expect_err("hanging mkdocs");
        assert!(
            err.contains("mkdocs")
                || err.contains("sphinx_autobuild")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m sphinx_autobuild docs out")
            .expect_err("hanging sphinx_autobuild");
        assert!(
            err.contains("sphinx_autobuild")
                || err.contains("mkdocs")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m grip README.md")
            .expect_err("hanging grip");
        assert!(
            err.contains("grip")
                || err.contains("livereload")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // API-mock / cloud-emulator / reverse-tunnel leftovers after mkdocs.
        let err = super::run_local_command("python3 -m httpbin")
            .expect_err("hanging httpbin");
        assert!(
            err.contains("httpbin")
                || err.contains("moto")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m moto_server")
            .expect_err("hanging moto_server");
        assert!(
            err.contains("moto")
                || err.contains("localstack")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m localstack")
            .expect_err("hanging localstack");
        assert!(
            err.contains("localstack")
                || err.contains("minio")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pyngrok")
            .expect_err("hanging pyngrok");
        assert!(
            err.contains("pyngrok")
                || err.contains("sshtunnel")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Local HTTP/SOCKS proxy leftovers after pyngrok/sshtunnel.
        let err = super::run_local_command("python3 -m proxy")
            .expect_err("hanging proxy");
        assert!(
            err.contains("proxy")
                || err.contains("pproxy")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pproxy -l http://:8080")
            .expect_err("hanging pproxy");
        assert!(
            err.contains("pproxy")
                || err.contains("shadowsocks")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m ssserver")
            .expect_err("hanging ssserver");
        assert!(
            err.contains("ssserver")
                || err.contains("sslocal")
                || err.contains("shadowsocks")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Non-HTTP protocol servers leftover after HTTP/SOCKS proxies.
        let err = super::run_local_command("python3 -m aiosmtpd")
            .expect_err("hanging aiosmtpd");
        assert!(
            err.contains("aiosmtpd")
                || err.contains("pyftpdlib")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pyftpdlib -p 2121")
            .expect_err("hanging pyftpdlib");
        assert!(
            err.contains("pyftpdlib")
                || err.contains("aiosmtpd")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m amqtt")
            .expect_err("hanging amqtt");
        assert!(
            err.contains("amqtt")
                || err.contains("hbmqtt")
                || err.contains("dnslib")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m dnslib")
            .expect_err("hanging dnslib");
        assert!(
            err.contains("dnslib")
                || err.contains("amqtt")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // RPC / remote-object forever-servers leftover after protocol-servers.
        let err = super::run_local_command("python3 -m rpyc")
            .expect_err("hanging rpyc");
        assert!(
            err.contains("rpyc")
                || err.contains("pyro4")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m rpyc.servers.classic_server")
            .expect_err("hanging rpyc.servers");
        assert!(
            err.contains("rpyc")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pyro5")
            .expect_err("hanging pyro5");
        assert!(
            err.contains("pyro5")
                || err.contains("rpyc")
                || err.contains("zerorpc")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m nameko")
            .expect_err("hanging nameko");
        assert!(
            err.contains("nameko")
                || err.contains("grpclib")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m grpclib")
            .expect_err("hanging grpclib");
        assert!(
            err.contains("grpclib")
                || err.contains("nameko")
                || err.contains("jsonrpclib")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // AMQP / Kafka / Redis broker-consumer leftovers after RPC remoting.
        let err = super::run_local_command("python3 -m pika")
            .expect_err("hanging pika");
        assert!(
            err.contains("pika")
                || err.contains("kombu")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pika.adapters.blocking_connection")
            .expect_err("hanging pika.adapters");
        assert!(
            err.contains("pika")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m kafka")
            .expect_err("hanging kafka");
        assert!(
            err.contains("kafka")
                || err.contains("aiokafka")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m redis")
            .expect_err("hanging redis");
        assert!(
            err.contains("redis")
                || err.contains("aioredis")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Alt-messaging / memcache / coordination leftovers after Redis/Kafka/AMQP.
        let err = super::run_local_command("python3 -m nats")
            .expect_err("hanging nats");
        assert!(
            err.contains("nats")
                || err.contains("pulsar")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m nats.aio.client")
            .expect_err("hanging nats.aio");
        assert!(
            err.contains("nats")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m memcached")
            .expect_err("hanging memcached");
        assert!(
            err.contains("memcached")
                || err.contains("pymemcache")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m etcd3")
            .expect_err("hanging etcd3");
        assert!(
            err.contains("etcd3")
                || err.contains("consul")
                || err.contains("kazoo")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m kazoo")
            .expect_err("hanging kazoo");
        assert!(
            err.contains("kazoo")
                || err.contains("consul")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // WebSocket / Socket.IO leftovers after NATS/Pulsar / HTTP ASGI.
        let err = super::run_local_command("python3 -m websockets")
            .expect_err("hanging websockets");
        assert!(
            err.contains("websockets")
                || err.contains("socketio")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m websockets.legacy.server")
            .expect_err("hanging websockets.legacy");
        assert!(
            err.contains("websockets")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m socketio")
            .expect_err("hanging socketio");
        assert!(
            err.contains("socketio")
                || err.contains("engineio")
                || err.contains("websockets")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m engineio")
            .expect_err("hanging engineio");
        assert!(
            err.contains("engineio")
                || err.contains("socketio")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // ZeroMQ / nanomsg leftovers after WebSocket / Socket.IO.
        let err = super::run_local_command("python3 -m zmq")
            .expect_err("hanging zmq");
        assert!(
            err.contains("zmq")
                || err.contains("pyzmq")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m zmq.devices")
            .expect_err("hanging zmq.devices");
        assert!(
            err.contains("zmq")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pynng")
            .expect_err("hanging pynng");
        assert!(
            err.contains("pynng")
                || err.contains("nng")
                || err.contains("nanomsg")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m nanomsg")
            .expect_err("hanging nanomsg");
        assert!(
            err.contains("nanomsg")
                || err.contains("nng")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Interactive DB / TTY client shells leftover after ZeroMQ / nanomsg.
        let err = super::run_local_command("python3 -m pgcli")
            .expect_err("hanging pgcli");
        assert!(
            err.contains("pgcli")
                || err.contains("mycli")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m iredis")
            .expect_err("hanging iredis");
        assert!(
            err.contains("iredis")
                || err.contains("pgcli")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m serial.tools.miniterm")
            .expect_err("hanging miniterm");
        assert!(
            err.contains("serial.tools.miniterm")
                || err.contains("miniterm")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Interactive data-explorer / embedded-SQL TUI leftovers after remote DB shells.
        let err = super::run_local_command("python3 -m duckdb")
            .expect_err("hanging duckdb");
        assert!(
            err.contains("duckdb")
                || err.contains("harlequin")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m visidata")
            .expect_err("hanging visidata");
        assert!(
            err.contains("visidata")
                || err.contains("duckdb")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // General TUI / console-frontend leftovers after data-explorer TUIs.
        let err = super::run_local_command("python3 -m textual")
            .expect_err("hanging textual");
        assert!(
            err.contains("textual")
                || err.contains("urwid")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m jupyter_console")
            .expect_err("hanging jupyter_console");
        assert!(
            err.contains("jupyter_console")
                || err.contains("textual")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m xonsh")
            .expect_err("hanging xonsh");
        assert!(
            err.contains("xonsh")
                || err.contains("textual")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Embedded desktop webview / CEF leftovers after TUI frameworks.
        let err = super::run_local_command("python3 -m pywebview")
            .expect_err("hanging pywebview");
        assert!(
            err.contains("pywebview")
                || err.contains("webview")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m eel")
            .expect_err("hanging eel");
        assert!(
            err.contains("eel")
                || err.contains("pywebview")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m flaskwebgui")
            .expect_err("hanging flaskwebgui");
        assert!(
            err.contains("flaskwebgui")
                || err.contains("pywebview")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Menu-bar / status-item tray leftovers after desktop webview.
        let err = super::run_local_command("python3 -m rumps")
            .expect_err("hanging rumps");
        assert!(
            err.contains("rumps")
                || err.contains("pystray")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pystray")
            .expect_err("hanging pystray");
        assert!(
            err.contains("pystray")
                || err.contains("rumps")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Global input / hotkey listener leftovers after menu-bar tray.
        let err = super::run_local_command("python3 -m pynput")
            .expect_err("hanging pynput");
        assert!(
            err.contains("pynput")
                || err.contains("keyboard")
                || err.contains("mouse")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m keyboard")
            .expect_err("hanging keyboard");
        assert!(
            err.contains("keyboard")
                || err.contains("pynput")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m mouse")
            .expect_err("hanging mouse");
        assert!(
            err.contains("mouse")
                || err.contains("pynput")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Desktop automation / screen-control leftovers after pynput.
        let err = super::run_local_command("python3 -m pyautogui")
            .expect_err("hanging pyautogui");
        assert!(
            err.contains("pyautogui")
                || err.contains("pydirectinput")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m mouseinfo")
            .expect_err("hanging mouseinfo");
        assert!(
            err.contains("mouseinfo")
                || err.contains("pyautogui")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m atomacos")
            .expect_err("hanging atomacos");
        assert!(
            err.contains("atomacos")
                || err.contains("pyautogui")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Voice / mic forever-listener leftovers after desktop automation.
        let err = super::run_local_command("python3 -m speech_recognition")
            .expect_err("hanging speech_recognition");
        assert!(
            err.contains("speech_recognition")
                || err.contains("vosk")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m sounddevice")
            .expect_err("hanging sounddevice");
        assert!(
            err.contains("sounddevice")
                || err.contains("pyaudio")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pyaudio")
            .expect_err("hanging pyaudio");
        assert!(
            err.contains("pyaudio")
                || err.contains("sounddevice")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // BLE / mDNS device-discovery forever-scanner leftovers after voice/mic.
        let err = super::run_local_command("python3 -m bleak")
            .expect_err("hanging bleak");
        assert!(
            err.contains("bleak")
                || err.contains("zeroconf")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m zeroconf")
            .expect_err("hanging zeroconf");
        assert!(
            err.contains("zeroconf")
                || err.contains("bleak")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m netdisco")
            .expect_err("hanging netdisco");
        assert!(
            err.contains("netdisco")
                || err.contains("zeroconf")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // USB / HID forever device-I/O leftovers after BLE/mDNS discovery.
        let err = super::run_local_command("python3 -m pyusb")
            .expect_err("hanging pyusb");
        assert!(
            err.contains("pyusb")
                || err.contains("hidapi")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m hid")
            .expect_err("hanging hid");
        assert!(
            err.contains("hid")
                || err.contains("pyusb")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m usb1")
            .expect_err("hanging usb1");
        assert!(
            err.contains("usb1")
                || err.contains("pyusb")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Packet-capture / sniff forever leftovers after USB/HID.
        let err = super::run_local_command("python3 -m scapy")
            .expect_err("hanging scapy");
        assert!(
            err.contains("scapy")
                || err.contains("pyshark")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pyshark")
            .expect_err("hanging pyshark");
        assert!(
            err.contains("pyshark")
                || err.contains("scapy")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pcapy")
            .expect_err("hanging pcapy");
        assert!(
            err.contains("pcapy")
                || err.contains("scapy")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Browser-automation forever leftovers after packet-capture.
        let err = super::run_local_command("python3 -m selenium")
            .expect_err("hanging selenium");
        assert!(
            err.contains("selenium")
                || err.contains("playwright")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m playwright")
            .expect_err("hanging playwright");
        assert!(
            err.contains("playwright")
                || err.contains("selenium")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pyppeteer")
            .expect_err("hanging pyppeteer");
        assert!(
            err.contains("pyppeteer")
                || err.contains("selenium")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Screen-capture / framebuffer-grab forever leftovers after browser-automation.
        let err = super::run_local_command("python3 -m mss")
            .expect_err("hanging mss");
        assert!(
            err.contains("mss")
                || err.contains("dxcam")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m dxcam")
            .expect_err("hanging dxcam");
        assert!(
            err.contains("dxcam")
                || err.contains("mss")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pyscreenshot")
            .expect_err("hanging pyscreenshot");
        assert!(
            err.contains("pyscreenshot")
                || err.contains("mss")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Camera / webcam capture forever leftovers after screen-capture.
        let err = super::run_local_command("python3 -m cv2")
            .expect_err("hanging cv2");
        assert!(
            err.contains("cv2")
                || err.contains("opencv")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m picamera2")
            .expect_err("hanging picamera2");
        assert!(
            err.contains("picamera2")
                || err.contains("cv2")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pygrabber")
            .expect_err("hanging pygrabber");
        assert!(
            err.contains("pygrabber")
                || err.contains("cv2")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Video / media demux-encode forever leftovers after camera/webcam.
        let err = super::run_local_command("python3 -m moviepy")
            .expect_err("hanging moviepy");
        assert!(
            err.contains("moviepy")
                || err.contains("imageio")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m imageio")
            .expect_err("hanging imageio");
        assert!(
            err.contains("imageio")
                || err.contains("moviepy")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m av")
            .expect_err("hanging av");
        assert!(
            err.contains("av")
                || err.contains("moviepy")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m vidgear")
            .expect_err("hanging vidgear");
        assert!(
            err.contains("vidgear")
                || err.contains("moviepy")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Media download / live-stream capture forever leftovers after demux.
        let err = super::run_local_command("python3 -m yt_dlp")
            .expect_err("hanging yt_dlp");
        assert!(
            err.contains("yt_dlp")
                || err.contains("streamlink")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m streamlink")
            .expect_err("hanging streamlink");
        assert!(
            err.contains("streamlink")
                || err.contains("yt_dlp")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m gallery_dl")
            .expect_err("hanging gallery_dl");
        assert!(
            err.contains("gallery_dl")
                || err.contains("yt_dlp")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Torrent / P2P swarm forever leftovers after media-download.
        let err = super::run_local_command("python3 -m libtorrent")
            .expect_err("hanging libtorrent");
        assert!(
            err.contains("libtorrent")
                || err.contains("aria2p")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m aria2p")
            .expect_err("hanging aria2p");
        assert!(
            err.contains("aria2p")
                || err.contains("libtorrent")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m deluge")
            .expect_err("hanging deluge");
        assert!(
            err.contains("deluge")
                || err.contains("libtorrent")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Usenet / NZB download forever leftovers after torrent/P2P swarm.
        let err = super::run_local_command("python3 -m sabnzbd")
            .expect_err("hanging sabnzbd");
        assert!(
            err.contains("sabnzbd")
                || err.contains("nzbhydra")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m nzbhydra2")
            .expect_err("hanging nzbhydra2");
        assert!(
            err.contains("nzbhydra")
                || err.contains("sabnzbd")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pynewsreader")
            .expect_err("hanging pynewsreader");
        assert!(
            err.contains("pynewsreader")
                || err.contains("sabnzbd")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Chat / IM protocol forever leftovers after Usenet/NZB.
        let err = super::run_local_command("python3 -m irc")
            .expect_err("hanging irc");
        assert!(
            err.contains("irc")
                || err.contains("sopel")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m sopel")
            .expect_err("hanging sopel");
        assert!(
            err.contains("sopel")
                || err.contains("irc")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m slixmpp")
            .expect_err("hanging slixmpp");
        assert!(
            err.contains("slixmpp")
                || err.contains("irc")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Email sync / IMAP forever leftovers after chat/IM protocol.
        let err = super::run_local_command("python3 -m offlineimap")
            .expect_err("hanging offlineimap");
        assert!(
            err.contains("offlineimap")
                || err.contains("getmail")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m getmail")
            .expect_err("hanging getmail");
        assert!(
            err.contains("getmail")
                || err.contains("offlineimap")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m mailpile")
            .expect_err("hanging mailpile");
        assert!(
            err.contains("mailpile")
                || err.contains("offlineimap")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Calendar / contacts sync forever leftovers after email IMAP.
        let err = super::run_local_command("python3 -m vdirsyncer")
            .expect_err("hanging vdirsyncer");
        assert!(
            err.contains("vdirsyncer")
                || err.contains("caldav")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m caldav")
            .expect_err("hanging caldav");
        assert!(
            err.contains("caldav")
                || err.contains("vdirsyncer")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m radicale")
            .expect_err("hanging radicale");
        assert!(
            err.contains("radicale")
                || err.contains("vdirsyncer")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Cloud file sync / WebDAV forever leftovers after calendar/contacts.
        let err = super::run_local_command("python3 -m wsgidav")
            .expect_err("hanging wsgidav");
        assert!(
            err.contains("wsgidav")
                || err.contains("webdav")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m nextcloud")
            .expect_err("hanging nextcloud");
        assert!(
            err.contains("nextcloud")
                || err.contains("wsgidav")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m dropbox")
            .expect_err("hanging dropbox");
        assert!(
            err.contains("dropbox")
                || err.contains("wsgidav")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Backup / archive sync forever leftovers after cloud file sync / WebDAV.
        let err = super::run_local_command("python3 -m duplicity")
            .expect_err("hanging duplicity");
        assert!(
            err.contains("duplicity")
                || err.contains("borg")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m borgbackup")
            .expect_err("hanging borgbackup");
        assert!(
            err.contains("borg")
                || err.contains("duplicity")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m rdiff_backup")
            .expect_err("hanging rdiff_backup");
        assert!(
            err.contains("rdiff_backup")
                || err.contains("duplicity")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Peer continuous file mirror forever leftovers after backup/archive.
        let err = super::run_local_command("python3 -m syncthing")
            .expect_err("hanging syncthing");
        assert!(
            err.contains("syncthing")
                || err.contains("dirsync")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m dirsync")
            .expect_err("hanging dirsync");
        assert!(
            err.contains("dirsync")
                || err.contains("syncthing")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m git_annex")
            .expect_err("hanging git_annex");
        assert!(
            err.contains("git_annex")
                || err.contains("gitannex")
                || err.contains("syncthing")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // FUSE / remote network mount forever leftovers after peer file mirror.
        let err = super::run_local_command("python3 -m fusepy")
            .expect_err("hanging fusepy");
        assert!(
            err.contains("fusepy")
                || err.contains("s3fs")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m s3fs")
            .expect_err("hanging s3fs");
        assert!(
            err.contains("s3fs")
                || err.contains("fusepy")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m gcsfs")
            .expect_err("hanging gcsfs");
        assert!(
            err.contains("gcsfs")
                || err.contains("s3fs")
                || err.contains("fusepy")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Remote desktop / VNC / RDP session forever leftovers after FUSE mounts.
        let err = super::run_local_command("python3 -m rdpy")
            .expect_err("hanging rdpy");
        assert!(
            err.contains("rdpy")
                || err.contains("novnc")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m vncdotool")
            .expect_err("hanging vncdotool");
        assert!(
            err.contains("vncdotool")
                || err.contains("rdpy")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m novnc")
            .expect_err("hanging novnc");
        assert!(
            err.contains("novnc")
                || err.contains("xpra")
                || err.contains("rdpy")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // VPN / network tunnel forever leftovers after remote desktop.
        let err = super::run_local_command("python3 -m openvpn")
            .expect_err("hanging openvpn");
        assert!(
            err.contains("openvpn")
                || err.contains("sshuttle")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m sshuttle")
            .expect_err("hanging sshuttle");
        assert!(
            err.contains("sshuttle")
                || err.contains("openvpn")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m openconnect")
            .expect_err("hanging openconnect");
        assert!(
            err.contains("openconnect")
                || err.contains("openvpn")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Tor / onion routing forever leftovers after VPN / network tunnel.
        let err = super::run_local_command("python3 -m stem")
            .expect_err("hanging stem");
        assert!(
            err.contains("stem")
                || err.contains("tor")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m nyx")
            .expect_err("hanging nyx");
        assert!(
            err.contains("nyx")
                || err.contains("stem")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m torpy")
            .expect_err("hanging torpy");
        assert!(
            err.contains("torpy")
                || err.contains("tor")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // I2P / Freenet / IPFS / Hypercore overlay forever leftovers after Tor.
        let err = super::run_local_command("python3 -m i2plib")
            .expect_err("hanging i2plib");
        assert!(
            err.contains("i2plib")
                || err.contains("i2p")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m ipfshttpclient")
            .expect_err("hanging ipfshttpclient");
        assert!(
            err.contains("ipfshttpclient")
                || err.contains("ipfs")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m hypercore")
            .expect_err("hanging hypercore");
        assert!(
            err.contains("hypercore")
                || err.contains("ipfs")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Blockchain / crypto P2P node forever leftovers after I2P/IPFS overlay.
        let err = super::run_local_command("python3 -m web3")
            .expect_err("hanging web3");
        assert!(
            err.contains("web3")
                || err.contains("bitcoin")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m bitcoinrpc")
            .expect_err("hanging bitcoinrpc");
        assert!(
            err.contains("bitcoinrpc")
                || err.contains("bitcoin")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m ganache")
            .expect_err("hanging ganache");
        assert!(
            err.contains("ganache")
                || err.contains("web3")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Crypto mining / hashrate worker forever leftovers after blockchain nodes.
        let err = super::run_local_command("python3 -m xmrig")
            .expect_err("hanging xmrig");
        assert!(
            err.contains("xmrig")
                || err.contains("mining")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m ethminer")
            .expect_err("hanging ethminer");
        assert!(
            err.contains("ethminer")
                || err.contains("mining")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m nicehash")
            .expect_err("hanging nicehash");
        assert!(
            err.contains("nicehash")
                || err.contains("mining")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Volunteer / distributed scientific compute forever leftovers after mining.
        let err = super::run_local_command("python3 -m boinc")
            .expect_err("hanging boinc");
        assert!(
            err.contains("boinc")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m fahclient")
            .expect_err("hanging fahclient");
        assert!(
            err.contains("fahclient")
                || err.contains("fah")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m worldcommunitygrid")
            .expect_err("hanging worldcommunitygrid");
        assert!(
            err.contains("worldcommunitygrid")
                || err.contains("boinc")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // HPC / batch cluster scheduler forever leftovers after volunteer compute.
        let err = super::run_local_command("python3 -m htcondor")
            .expect_err("hanging htcondor");
        assert!(
            err.contains("htcondor")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m slurm")
            .expect_err("hanging slurm");
        assert!(
            err.contains("slurm")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pbs")
            .expect_err("hanging pbs");
        assert!(
            err.contains("pbs")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Scientific workflow / pipeline engine forever leftovers after HPC/batch.
        let err = super::run_local_command("python3 -m snakemake")
            .expect_err("hanging snakemake");
        assert!(
            err.contains("snakemake")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m nextflow")
            .expect_err("hanging nextflow");
        assert!(
            err.contains("nextflow")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m flytekit")
            .expect_err("hanging flytekit");
        assert!(
            err.contains("flytekit")
                || err.contains("flyte")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // ML experiment tracking / hyperparameter-search forever leftovers after
        // scientific workflow engines.
        let err = super::run_local_command("python3 -m wandb")
            .expect_err("hanging wandb");
        assert!(
            err.contains("wandb")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m optuna_dashboard")
            .expect_err("hanging optuna_dashboard");
        assert!(
            err.contains("optuna")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m clearml_agent")
            .expect_err("hanging clearml_agent");
        assert!(
            err.contains("clearml")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // AutoML / NAS forever leftovers after ML experiment trackers.
        let err = super::run_local_command("python3 -m autosklearn")
            .expect_err("hanging autosklearn");
        assert!(
            err.contains("autosklearn")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m nnictl")
            .expect_err("hanging nnictl");
        assert!(
            err.contains("nnictl")
                || err.contains("nni")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m autogluon")
            .expect_err("hanging autogluon");
        assert!(
            err.contains("autogluon")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Distributed DL trainer / launcher forever leftovers after AutoML/NAS.
        let err = super::run_local_command("python3 -m deepspeed")
            .expect_err("hanging deepspeed");
        assert!(
            err.contains("deepspeed")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m accelerate")
            .expect_err("hanging accelerate");
        assert!(
            err.contains("accelerate")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m pytorch_lightning")
            .expect_err("hanging pytorch_lightning");
        assert!(
            err.contains("pytorch_lightning")
                || err.contains("lightning")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // LLM fine-tuning / SFT forever leftovers after distributed DL trainers.
        let err = super::run_local_command("python3 -m axolotl")
            .expect_err("hanging axolotl");
        assert!(
            err.contains("axolotl")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m llamafactory")
            .expect_err("hanging llamafactory");
        assert!(
            err.contains("llamafactory")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m torchtune")
            .expect_err("hanging torchtune");
        assert!(
            err.contains("torchtune")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Local LLM chat UI / GGUF runner forever leftovers after LLM fine-tune/SFT.
        let err = super::run_local_command("python3 -m ollama")
            .expect_err("hanging ollama");
        assert!(
            err.contains("ollama")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m text_generation_webui")
            .expect_err("hanging text_generation_webui");
        assert!(
            err.contains("text_generation_webui")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m fastchat")
            .expect_err("hanging fastchat");
        assert!(
            err.contains("fastchat")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Local image / diffusion UI forever leftovers after local LLM chat/GGUF.
        let err = super::run_local_command("python3 -m comfyui")
            .expect_err("hanging comfyui");
        assert!(
            err.contains("comfyui")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m invokeai")
            .expect_err("hanging invokeai");
        assert!(
            err.contains("invokeai")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m automatic1111")
            .expect_err("hanging automatic1111");
        assert!(
            err.contains("automatic1111")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Local neural TTS / speech-synthesis forever leftovers after local image/diffusion UI.
        let err = super::run_local_command("python3 -m tts")
            .expect_err("hanging tts");
        assert!(
            err.contains("tts")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m piper")
            .expect_err("hanging piper");
        assert!(
            err.contains("piper")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m tortoise_tts")
            .expect_err("hanging tortoise_tts");
        assert!(
            err.contains("tortoise_tts")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Algorithmic trading / crypto-bot forever leftovers after CNC / 3D-print.
        let err = super::run_local_command("python3 -m freqtrade")
            .expect_err("hanging freqtrade");
        assert!(
            err.contains("freqtrade")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m hummingbot")
            .expect_err("hanging hummingbot");
        assert!(
            err.contains("hummingbot")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Modern chat / social bot SDK forever leftovers after algorithmic trading.
        let err = super::run_local_command("python3 -m discord")
            .expect_err("hanging discord");
        assert!(
            err.contains("discord")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m telegram")
            .expect_err("hanging telegram");
        assert!(
            err.contains("telegram")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("python3 -m aiogram")
            .expect_err("hanging aiogram");
        assert!(
            err.contains("aiogram")
                || err.contains("never end")
                || err.contains("hanging"),
            "unexpected err: {err}"
        );
        // Finite -m stays allowed (may fail on missing stdin JSON — must not be hang reject).
        let finite = super::run_local_command("python3 -m json.tool");
        if let Err(e) = finite {
            assert!(
                !e.contains("hanging") && !e.contains("never end"),
                "json.tool must not hit hang reject: {e}"
            );
        }
    }

    #[test]
    fn interactive_repl_rejected_by_run_local_command() {
        let err = super::run_local_command("python3").expect_err("interactive python3");
        assert!(
            err.contains("python") && err.contains("-c"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("node").expect_err("interactive node");
        assert!(
            err.contains("node") && err.contains("-e"),
            "unexpected err: {err}"
        );
    }

    #[test]
    fn interactive_npx_detects_bare_shell() {
        assert!(super::stage_requests_interactive_npx("npx"));
        assert!(super::stage_requests_interactive_npx("npx -y"));
        assert!(super::stage_requests_interactive_npx("npx --yes"));
        assert!(super::stage_requests_interactive_npx("npx -p cowsay"));
        assert!(!super::stage_requests_interactive_npx("npx cowsay hi"));
        assert!(!super::stage_requests_interactive_npx("npx -y cowsay hi"));
        assert!(!super::stage_requests_interactive_npx(
            "npx -p cowsay cowsay hi"
        ));
        assert!(!super::stage_requests_interactive_npx(
            "npx --package=cowsay cowsay hi"
        ));
        // -c / --call forever-script leftovers after npm start/run (same hang class).
        assert!(super::stage_requests_interactive_npx("npx -c test"));
        assert!(super::stage_requests_interactive_npx("npx -c \"vite\""));
        assert!(super::stage_requests_interactive_npx("npx --call=test"));
        assert!(super::stage_requests_interactive_npx("npx --call start"));
        assert!(super::stage_requests_interactive_npx("npx -y -c test"));
        assert!(!super::stage_requests_interactive_npx(
            "npx -y -- cowsay hi"
        ));
        // Forever-server packages leftover after node --run / npm start/run.
        assert!(super::stage_requests_interactive_npx("npx serve"));
        assert!(super::stage_requests_interactive_npx("npx -y serve ."));
        assert!(super::stage_requests_interactive_npx("npx serve@14"));
        assert!(super::stage_requests_interactive_npx("npx vite"));
        assert!(super::stage_requests_interactive_npx("npx http-server"));
        assert!(super::stage_requests_interactive_npx("npx -y next"));
        assert!(super::stage_requests_interactive_npx("npx nodemon app.js"));
        assert!(super::stage_requests_interactive_npx(
            "npx --package=vite vite"
        ));
        assert!(super::stage_requests_interactive_npx("npx -p serve serve"));
        assert!(super::stage_requests_interactive_npx("npx -- serve"));
        // Forever-test / forever-studio leftovers after serve/vite/next.
        assert!(super::stage_requests_interactive_npx("npx vitest"));
        assert!(super::stage_requests_interactive_npx("npx -y jest"));
        assert!(super::stage_requests_interactive_npx("npx cypress"));
        assert!(super::stage_requests_interactive_npx("npx playwright"));
        assert!(super::stage_requests_interactive_npx("npx prisma"));
        assert!(super::stage_requests_interactive_npx("npx expo"));
        assert!(super::stage_requests_interactive_npx("npx gatsby"));
        // `--watch` / `--ui` leftovers on otherwise-finite CLIs after forever-server names.
        assert!(super::stage_requests_interactive_npx("npx tsc --watch"));
        assert!(super::stage_requests_interactive_npx(
            "npx -y eslint . --watch"
        ));
        assert!(super::stage_requests_interactive_npx(
            "npx prettier --watchAll"
        ));
        assert!(super::stage_requests_interactive_npx(
            "npx --yes cowsay --ui"
        ));
        assert!(super::stage_requests_interactive_npx("npx --watch tsc"));
        assert!(super::stage_requests_interactive_npx(
            "npx -y -- tsc --watch"
        ));
        assert!(!super::stage_requests_interactive_npx("npx -y tsc --noEmit"));
        assert!(!super::stage_requests_interactive_npx("date"));
    }

    #[test]
    fn hanging_node_detects_inspect_brk_and_watch() {
        assert!(super::stage_requests_hanging_node(
            "node --inspect-brk -e 'console.log(1)'"
        ));
        assert!(super::stage_requests_hanging_node(
            "node --inspect-brk=9229 script.js"
        ));
        assert!(super::stage_requests_hanging_node(
            "node --inspect-wait -e 'console.log(1)'"
        ));
        assert!(super::stage_requests_hanging_node(
            "node --inspect-wait=9229 script.js"
        ));
        assert!(super::stage_requests_hanging_node("node --watch /tmp/x.js"));
        assert!(super::stage_requests_hanging_node(
            "node --watch-path=/tmp script.js"
        ));
        // `node --run` forever-script leftover after already-blocked npm run/start.
        assert!(super::stage_requests_hanging_node("node --run start"));
        assert!(super::stage_requests_hanging_node("node --run=dev"));
        assert!(super::stage_requests_hanging_node(
            "node --run test"
        ));
        assert!(!super::stage_requests_hanging_node(
            "node --inspect -e 'console.log(1)'"
        ));
        assert!(!super::stage_requests_hanging_node(
            "node -e 'console.log(1)'"
        ));
        assert!(!super::stage_requests_hanging_node("node script.js"));
        assert!(!super::stage_requests_hanging_node("date"));
    }

    #[test]
    fn hanging_node_rejected_by_run_local_command() {
        let err = super::run_local_command("node --inspect-brk -e 'console.log(1)'")
            .expect_err("inspect-brk");
        assert!(
            err.contains("inspect-brk")
                || err.contains("inspect-wait")
                || err.contains("watch")
                || err.contains("--run"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("node --inspect-wait -e 'console.log(1)'")
            .expect_err("inspect-wait");
        assert!(
            err.contains("inspect-wait")
                || err.contains("inspect-brk")
                || err.contains("watch")
                || err.contains("--run"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("node --watch /tmp/x.js").expect_err("watch");
        assert!(
            err.contains("watch")
                || err.contains("inspect-brk")
                || err.contains("inspect-wait")
                || err.contains("--run"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("node --run start").expect_err("node --run");
        assert!(
            err.contains("--run")
                || err.contains("inspect-brk")
                || err.contains("watch"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("node --run=dev").expect_err("node --run=");
        assert!(
            err.contains("--run")
                || err.contains("inspect-brk")
                || err.contains("watch"),
            "unexpected err: {err}"
        );
        // Finite node stays allowed (may fail missing script — must not be hang reject).
        let ok_or_missing = super::run_local_command("node -e 'console.log(1)'");
        if let Err(e) = ok_or_missing {
            assert!(
                !e.contains("inspect-brk")
                    && !e.contains("inspect-wait")
                    && !e.contains("--watch")
                    && !e.contains("--run"),
                "finite node -e must not hit hang reject: {e}"
            );
        }
    }

    #[test]
    fn interactive_npx_rejected_by_run_local_command() {
        let err = super::run_local_command("npx").expect_err("interactive npx");
        assert!(
            err.contains("npx") && err.contains("cowsay"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npx -y").expect_err("interactive npx -y");
        assert!(
            err.contains("npx") && err.contains("never ends"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npx -c test").expect_err("hanging npx -c");
        assert!(
            err.contains("npx")
                && (err.contains("-c") || err.contains("call") || err.contains("forever")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npx --call=start").expect_err("hanging npx --call");
        assert!(
            err.contains("npx")
                && (err.contains("call") || err.contains("-c") || err.contains("forever")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npx -y serve .").expect_err("hanging npx serve");
        assert!(
            err.contains("npx")
                && (err.contains("serve")
                    || err.contains("forever")
                    || err.contains("vite")
                    || err.contains("http-server")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npx vite").expect_err("hanging npx vite");
        assert!(
            err.contains("npx")
                && (err.contains("vite")
                    || err.contains("serve")
                    || err.contains("forever")
                    || err.contains("http-server")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npx vitest").expect_err("hanging npx vitest");
        assert!(
            err.contains("npx")
                && (err.contains("vitest")
                    || err.contains("forever")
                    || err.contains("watch")
                    || err.contains("jest")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npx tsc --watch").expect_err("hanging npx tsc --watch");
        assert!(
            err.contains("npx")
                && (err.contains("watch")
                    || err.contains("forever")
                    || err.contains("vitest")
                    || err.contains("ui")),
            "unexpected err: {err}"
        );
        // Finite npx stays allowed (may fail missing package — must not be hang reject).
        let ok_or_missing = super::run_local_command("npx -y cowsay hi");
        if let Err(e) = ok_or_missing {
            assert!(
                !e.contains("serve")
                    && !e.contains("vite")
                    && !e.contains("http-server")
                    && !e.contains("forever-server")
                    && !e.contains("vitest")
                    && !e.contains("--watch"),
                "finite npx cowsay must not hit forever-server reject: {e}"
            );
        }
    }

    #[test]
    fn interactive_npm_detects_login_adduser_init() {
        assert!(super::stage_requests_interactive_npm("npm login"));
        assert!(super::stage_requests_interactive_npm("npm adduser"));
        assert!(super::stage_requests_interactive_npm("npm add-user"));
        assert!(super::stage_requests_interactive_npm(
            "npm --registry=https://registry.npmjs.org/ login"
        ));
        assert!(super::stage_requests_interactive_npm("npm init"));
        assert!(super::stage_requests_interactive_npm("npm init @scope"));
        assert!(!super::stage_requests_interactive_npm("npm init -y"));
        assert!(!super::stage_requests_interactive_npm("npm init --yes"));
        // create / bare exec hang leftovers after login/init guard.
        assert!(super::stage_requests_interactive_npm("npm create"));
        assert!(super::stage_requests_interactive_npm("npm create vite@latest"));
        assert!(super::stage_requests_interactive_npm("npm exec"));
        assert!(super::stage_requests_interactive_npm("npm exec -y"));
        assert!(super::stage_requests_interactive_npm("npm exec -p cowsay"));
        // exec -c / --call forever-script leftover after npm start/run.
        assert!(super::stage_requests_interactive_npm("npm exec -c test"));
        assert!(super::stage_requests_interactive_npm("npm exec --call=start"));
        assert!(super::stage_requests_interactive_npm(
            "npm exec -y -c \"vite\""
        ));
        assert!(!super::stage_requests_interactive_npm(
            "npm create -y vite@latest"
        ));
        assert!(!super::stage_requests_interactive_npm(
            "npm create vite@latest --yes"
        ));
        assert!(!super::stage_requests_interactive_npm("npm exec cowsay -- hi"));
        assert!(!super::stage_requests_interactive_npm(
            "npm exec -y cowsay -- hi"
        ));
        // Forever-server packages via npm exec / npm x leftover after node --run.
        assert!(super::stage_requests_interactive_npm("npm exec serve"));
        assert!(super::stage_requests_interactive_npm("npm exec -y vite"));
        assert!(super::stage_requests_interactive_npm(
            "npm exec http-server -- ."
        ));
        assert!(super::stage_requests_interactive_npm("npm x -y next"));
        assert!(super::stage_requests_interactive_npm(
            "npm exec --package=serve serve"
        ));
        // Forever-test / forever-studio / --watch leftovers after serve/vite/next.
        assert!(super::stage_requests_interactive_npm("npm exec vitest"));
        assert!(super::stage_requests_interactive_npm("npm x -y jest"));
        assert!(super::stage_requests_interactive_npm("npm exec prisma"));
        assert!(super::stage_requests_interactive_npm(
            "npm exec -y tsc -- --watch"
        ));
        assert!(super::stage_requests_interactive_npm(
            "npm exec eslint -- --watch"
        ));
        assert!(!super::stage_requests_interactive_npm(
            "npm exec -y tsc -- --noEmit"
        ));
        // publish / unpublish wait for OTP / confirm (create/exec leftover).
        assert!(super::stage_requests_interactive_npm("npm publish"));
        assert!(super::stage_requests_interactive_npm("npm publish ./pkg"));
        assert!(super::stage_requests_interactive_npm("npm unpublish left-pad"));
        assert!(super::stage_requests_interactive_npm(
            "npm unpublish left-pad --yes"
        ));
        // edit / bare explore open editor or subshell (publish leftover).
        assert!(super::stage_requests_interactive_npm("npm edit"));
        assert!(super::stage_requests_interactive_npm("npm edit lodash"));
        assert!(super::stage_requests_interactive_npm("npm explore"));
        assert!(super::stage_requests_interactive_npm("npm explore lodash"));
        assert!(super::stage_requests_interactive_npm("npm explore lodash --"));
        assert!(!super::stage_requests_interactive_npm(
            "npm explore lodash -- ls"
        ));
        assert!(!super::stage_requests_interactive_npm(
            "npm explore lodash -- cat package.json"
        ));
        // start / stop / restart / run / run-script forever-script leftovers after
        // create/exec/publish/explore (same forever-server hang class as http.server).
        assert!(super::stage_requests_interactive_npm("npm start"));
        assert!(super::stage_requests_interactive_npm("npm stop"));
        assert!(super::stage_requests_interactive_npm("npm restart"));
        assert!(super::stage_requests_interactive_npm("npm run"));
        assert!(super::stage_requests_interactive_npm("npm run dev"));
        assert!(super::stage_requests_interactive_npm("npm run build"));
        assert!(super::stage_requests_interactive_npm("npm run-script start"));
        // rum / urn are npm run-script aliases — same forever-script leftover after npx-call.
        assert!(super::stage_requests_interactive_npm("npm rum"));
        assert!(super::stage_requests_interactive_npm("npm rum dev"));
        assert!(super::stage_requests_interactive_npm("npm urn start"));
        // x is the npm exec alias — bare / -c hang leftover after npx-call.
        assert!(super::stage_requests_interactive_npm("npm x"));
        assert!(super::stage_requests_interactive_npm("npm x -y"));
        assert!(super::stage_requests_interactive_npm("npm x -c test"));
        assert!(super::stage_requests_interactive_npm("npm x --call=start"));
        assert!(!super::stage_requests_interactive_npm("npm x cowsay -- hi"));
        assert!(!super::stage_requests_interactive_npm(
            "npm x -y cowsay -- hi"
        ));
        assert!(super::stage_requests_interactive_npm(
            "npm --prefix /tmp start"
        ));
        // config edit leftover after npm-x-rum-urn — same $EDITOR hang as git config edit.
        assert!(super::stage_requests_interactive_npm("npm config edit"));
        assert!(super::stage_requests_interactive_npm(
            "npm config --global edit"
        ));
        assert!(super::stage_requests_interactive_npm("npm c edit"));
        assert!(super::stage_requests_interactive_npm("npm conf edit"));
        assert!(super::stage_requests_interactive_npm("npm config --edit"));
        assert!(super::stage_requests_interactive_npm("npm config -e"));
        assert!(!super::stage_requests_interactive_npm("npm config list"));
        assert!(!super::stage_requests_interactive_npm(
            "npm config get registry"
        ));
        assert!(!super::stage_requests_interactive_npm(
            "npm config set fund=false"
        ));
        assert!(!super::stage_requests_interactive_npm("npm c list"));
        // Browser-open leftovers after python-gui-tk — same class as git help --web.
        assert!(super::stage_requests_interactive_npm("npm docs"));
        assert!(super::stage_requests_interactive_npm("npm docs lodash"));
        assert!(super::stage_requests_interactive_npm("npm home express"));
        assert!(super::stage_requests_interactive_npm("npm bugs left-pad"));
        assert!(super::stage_requests_interactive_npm("npm repo lodash"));
        // `npm fund` prints a funding tree on stdout — finite; stay allowed.
        assert!(!super::stage_requests_interactive_npm("npm fund"));
        assert!(!super::stage_requests_interactive_npm("npm fund lodash"));
        assert!(!super::stage_requests_interactive_npm("npm install lodash"));
        assert!(!super::stage_requests_interactive_npm("npm view lodash version"));
        assert!(!super::stage_requests_interactive_npm("npm ls"));
        assert!(!super::stage_requests_interactive_npm("npm pack"));
        assert!(!super::stage_requests_interactive_npm("npm test"));
        // Tip carve-out leftover after forever-test/watch rejects: finite `npm test` / `ls`
        // still hung Discord under `--watch` / `--watchAll` / `--ui`.
        assert!(super::stage_requests_interactive_npm("npm test -- --watch"));
        assert!(super::stage_requests_interactive_npm("npm test --watch"));
        assert!(super::stage_requests_interactive_npm("npm test --watchAll"));
        assert!(super::stage_requests_interactive_npm("npm test -- --ui"));
        assert!(super::stage_requests_interactive_npm("npm ls -- --headed"));
        assert!(!super::stage_requests_interactive_npm("npm"));
        assert!(!super::stage_requests_interactive_npm("npx"));
        assert!(!super::stage_requests_interactive_npm("date"));
    }

    #[test]
    fn interactive_npm_rejected_by_run_local_command() {
        let err = super::run_local_command("npm login").expect_err("interactive npm login");
        assert!(
            err.contains("npm") && (err.contains("login") || err.contains("init")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm init").expect_err("interactive npm init");
        assert!(
            err.contains("npm") && err.contains("init"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm create vite@latest")
            .expect_err("interactive npm create");
        assert!(
            err.contains("npm") && (err.contains("create") || err.contains("init")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm exec").expect_err("interactive npm exec");
        assert!(
            err.contains("npm") && err.contains("exec"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm exec -c test").expect_err("hanging npm exec -c");
        assert!(
            err.contains("npm")
                && (err.contains("exec") || err.contains("-c") || err.contains("call")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm exec --call=start")
            .expect_err("hanging npm exec --call");
        assert!(
            err.contains("npm")
                && (err.contains("exec") || err.contains("call") || err.contains("-c")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm publish").expect_err("interactive npm publish");
        assert!(
            err.contains("npm") && err.contains("publish"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm unpublish left-pad")
            .expect_err("interactive npm unpublish");
        assert!(
            err.contains("npm") && err.contains("unpublish"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm edit lodash").expect_err("interactive npm edit");
        assert!(
            err.contains("npm") && err.contains("edit"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm explore lodash")
            .expect_err("interactive npm explore");
        assert!(
            err.contains("npm") && err.contains("explore"),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm start").expect_err("hanging npm start");
        assert!(
            err.contains("npm")
                && (err.contains("start") || err.contains("run") || err.contains("forever")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm run dev").expect_err("hanging npm run");
        assert!(
            err.contains("npm") && (err.contains("run") || err.contains("start")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm stop").expect_err("hanging npm stop");
        assert!(
            err.contains("npm") && (err.contains("stop") || err.contains("restart")),
            "unexpected err: {err}"
        );
        // Alias leftovers after npx-call: `npm x` == exec, `npm rum`/`urn` == run.
        let err = super::run_local_command("npm x").expect_err("interactive npm x");
        assert!(
            err.contains("npm") && (err.contains("exec") || err.contains("`npm x")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm x -c test").expect_err("hanging npm x -c");
        assert!(
            err.contains("npm")
                && (err.contains("exec")
                    || err.contains("-c")
                    || err.contains("call")
                    || err.contains("`npm x")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm rum dev").expect_err("hanging npm rum");
        assert!(
            err.contains("npm")
                && (err.contains("run") || err.contains("rum") || err.contains("urn")),
            "unexpected err: {err}"
        );
        // Tip carve-out leftover: `npm test -- --watch` hung after forever-test rejects.
        let err = super::run_local_command("npm test -- --watch")
            .expect_err("hanging npm test --watch");
        assert!(
            err.contains("npm")
                && (err.contains("watch")
                    || err.contains("test")
                    || err.contains("--ui")
                    || err.contains("forever")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm urn start").expect_err("hanging npm urn");
        assert!(
            err.contains("npm")
                && (err.contains("run") || err.contains("rum") || err.contains("urn")),
            "unexpected err: {err}"
        );
        // config edit leftover after npm-x-rum-urn — opens $EDITOR on npmrc.
        let err = super::run_local_command("npm config edit")
            .expect_err("hanging npm config edit");
        assert!(
            err.contains("npm")
                && (err.contains("config edit")
                    || err.contains("`npm c edit")
                    || err.contains("edit")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm c edit").expect_err("hanging npm c edit");
        assert!(
            err.contains("npm")
                && (err.contains("config edit")
                    || err.contains("`npm c edit")
                    || err.contains("edit")),
            "unexpected err: {err}"
        );
        // Browser-open leftovers after python-gui-tk — Discord cannot drive a browser tab.
        let err = super::run_local_command("npm docs lodash").expect_err("hanging npm docs");
        assert!(
            err.contains("npm")
                && (err.contains("docs")
                    || err.contains("home")
                    || err.contains("bugs")
                    || err.contains("repo")
                    || err.contains("browser")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm home").expect_err("hanging npm home");
        assert!(
            err.contains("npm")
                && (err.contains("docs")
                    || err.contains("home")
                    || err.contains("bugs")
                    || err.contains("repo")
                    || err.contains("browser")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("npm repo lodash").expect_err("hanging npm repo");
        assert!(
            err.contains("npm")
                && (err.contains("docs")
                    || err.contains("home")
                    || err.contains("bugs")
                    || err.contains("repo")
                    || err.contains("browser")),
            "unexpected err: {err}"
        );
        // Finite forms must not trip the interactive reject (may still fail for other reasons).
        if let Err(e) = super::run_local_command("npm view lodash version") {
            assert!(
                !e.contains("login")
                    && !e.contains("adduser")
                    && !e.contains("create")
                    && !e.contains("exec")
                    && !e.contains("publish")
                    && !e.contains("unpublish")
                    && !e.contains("edit")
                    && !e.contains("explore")
                    && !e.contains("start")
                    && !e.contains("stop")
                    && !e.contains("restart")
                    && !e.contains("`npm run")
                    && !e.contains("run-script")
                    && !e.contains("`npm rum")
                    && !e.contains("`npm urn")
                    && !e.contains("`npm x")
                    && !e.contains("config edit")
                    && !e.contains("interactive `npm"),
                "finite npm view should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("npm config list") {
            assert!(
                !e.contains("config edit")
                    && !e.contains("interactive `npm")
                    && !e.contains("`npm c edit"),
                "finite npm config list should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("npm explore lodash -- ls") {
            // Missing package is fine; must not be the interactive-subshell reject.
            assert!(
                !e.contains("interactive `npm") && !e.contains("subshell never end"),
                "finite npm explore -- cmd should not hit interactive reject: {e}"
            );
        }
    }

    #[test]
    fn interactive_git_detects_patch_and_rebase_i() {
        assert!(super::stage_requests_interactive_git("git add -p"));
        assert!(super::stage_requests_interactive_git("git add --patch"));
        assert!(super::stage_requests_interactive_git("git add -i"));
        assert!(super::stage_requests_interactive_git("git add --interactive"));
        assert!(super::stage_requests_interactive_git("git add -ip"));
        // add -e / --edit opens $EDITOR on a patch (leftover after archive-remote/backfill).
        assert!(super::stage_requests_interactive_git("git add -e"));
        assert!(super::stage_requests_interactive_git("git add --edit"));
        assert!(super::stage_requests_interactive_git("git add -e README.md"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp add --edit path"
        ));
        // stage is the add synonym — same -e/-p/-i hole after add-edit.
        assert!(super::stage_requests_interactive_git("git stage -e"));
        assert!(super::stage_requests_interactive_git("git stage --edit"));
        assert!(super::stage_requests_interactive_git("git stage -p"));
        assert!(super::stage_requests_interactive_git("git stage -i"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp stage --edit path"
        ));
        assert!(!super::stage_requests_interactive_git("git stage README.md"));
        assert!(super::stage_requests_interactive_git("git checkout -p HEAD"));
        assert!(super::stage_requests_interactive_git("git reset -p"));
        assert!(super::stage_requests_interactive_git("git restore -p"));
        assert!(super::stage_requests_interactive_git("git stash -p"));
        assert!(super::stage_requests_interactive_git("git clean -i"));
        assert!(super::stage_requests_interactive_git("git commit -p"));
        assert!(super::stage_requests_interactive_git("git commit"));
        assert!(super::stage_requests_interactive_git("git commit --amend"));
        assert!(super::stage_requests_interactive_git("git commit -a"));
        // commit --edit / -e forces $EDITOR even with -m (same leftover editor hang class).
        assert!(super::stage_requests_interactive_git(
            "git commit -m ship --edit"
        ));
        assert!(super::stage_requests_interactive_git("git commit -em ship"));
        assert!(super::stage_requests_interactive_git("git rebase -i HEAD~1"));
        assert!(super::stage_requests_interactive_git(
            "git rebase --interactive HEAD~1"
        ));
        assert!(super::stage_requests_interactive_git(
            "git rebase --continue"
        ));
        assert!(super::stage_requests_interactive_git("git rebase --reword"));
        assert!(super::stage_requests_interactive_git(
            "git rebase --edit-todo"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp/repo add -p"
        ));
        // merge / cherry-pick / revert / annotated tag without skip → editor hang.
        assert!(super::stage_requests_interactive_git("git merge feature"));
        assert!(super::stage_requests_interactive_git("git merge --continue"));
        assert!(super::stage_requests_interactive_git(
            "git cherry-pick abc123"
        ));
        assert!(super::stage_requests_interactive_git(
            "git cherry-pick --continue"
        ));
        assert!(super::stage_requests_interactive_git("git revert abc123"));
        assert!(super::stage_requests_interactive_git("git tag -a v1.0.0"));
        assert!(super::stage_requests_interactive_git("git tag -s v1.0.0"));
        // pull (any form) is unbounded network leftover after clone/fetch/push —
        // including the old `--ff-only` / `--no-edit` editor carve-out.
        assert!(super::stage_requests_interactive_git("git pull"));
        assert!(super::stage_requests_interactive_git("git pull origin main"));
        assert!(super::stage_requests_interactive_git(
            "git pull --rebase origin main"
        ));
        assert!(super::stage_requests_interactive_git("git pull --ff-only"));
        assert!(super::stage_requests_interactive_git(
            "git pull --ff-only origin main"
        ));
        assert!(super::stage_requests_interactive_git(
            "git pull --no-edit origin main"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp pull --ff-only"
        ));
        assert!(!super::stage_requests_interactive_git("git status"));
        assert!(!super::stage_requests_interactive_git("git log -n 5"));
        assert!(!super::stage_requests_interactive_git("git add README.md"));
        assert!(!super::stage_requests_interactive_git(
            "git commit -m ship"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git commit --message=ship"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git commit -am ship"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git commit -F /tmp/msg.txt"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git commit -C HEAD"
        ));
        assert!(!super::stage_requests_interactive_git("git rebase HEAD~1"));
        assert!(!super::stage_requests_interactive_git("git merge"));
        assert!(!super::stage_requests_interactive_git(
            "git merge --no-edit feature"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git merge -m ship feature"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git merge --ff-only feature"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git cherry-pick --no-edit abc123"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git cherry-pick -n abc123"
        ));
        // cherry-pick -m is --mainline (parent), not a message — still editor without --no-edit.
        assert!(super::stage_requests_interactive_git(
            "git cherry-pick -m 1 abc123"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git revert --no-edit abc123"
        ));
        assert!(!super::stage_requests_interactive_git("git tag v1.0.0"));
        assert!(!super::stage_requests_interactive_git(
            "git tag -a v1.0.0 -m ship"
        ));
        // notes / config --edit / branch --edit-description open $EDITOR (leftover).
        assert!(super::stage_requests_interactive_git("git notes add"));
        assert!(super::stage_requests_interactive_git("git notes append HEAD"));
        assert!(super::stage_requests_interactive_git("git notes edit"));
        assert!(super::stage_requests_interactive_git("git config --edit"));
        assert!(super::stage_requests_interactive_git("git config -e"));
        assert!(super::stage_requests_interactive_git(
            "git branch --edit-description"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git notes add -m ship"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git notes list"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git config --get user.name"
        ));
        assert!(!super::stage_requests_interactive_git("git branch -a"));
        // `git daemon` is a forever TCP server (http.server hang class).
        assert!(super::stage_requests_interactive_git("git daemon"));
        assert!(super::stage_requests_interactive_git(
            "git daemon --listen=127.0.0.1 --port=9418"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp daemon --export-all"
        ));
        // Pack-protocol / instaweb forever leftovers after daemon.
        assert!(super::stage_requests_interactive_git("git upload-pack"));
        assert!(super::stage_requests_interactive_git(
            "git upload-pack /tmp/repo.git"
        ));
        assert!(super::stage_requests_interactive_git(
            "git receive-pack /tmp/repo.git"
        ));
        assert!(super::stage_requests_interactive_git("git instaweb"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp instaweb --httpd=webrick"
        ));
        // Pack/server/shell leftovers after upload-pack / receive-pack / instaweb.
        assert!(super::stage_requests_interactive_git(
            "git send-pack origin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git fetch-pack origin refs/heads/main"
        ));
        assert!(super::stage_requests_interactive_git("git http-backend"));
        assert!(super::stage_requests_interactive_git(
            "git upload-archive HEAD"
        ));
        assert!(super::stage_requests_interactive_git("git cvsserver"));
        assert!(super::stage_requests_interactive_git("git shell"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp shell -c id"
        ));
        // Credential / GUI leftovers after pack-protocol / shell.
        assert!(super::stage_requests_interactive_git("git credential fill"));
        assert!(super::stage_requests_interactive_git(
            "git credential approve"
        ));
        assert!(super::stage_requests_interactive_git("git credential-cache"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp credential-cache --timeout=3600"
        ));
        assert!(super::stage_requests_interactive_git("git difftool"));
        assert!(super::stage_requests_interactive_git(
            "git difftool HEAD~1"
        ));
        assert!(super::stage_requests_interactive_git("git mergetool"));
        assert!(super::stage_requests_interactive_git("git gui"));
        assert!(super::stage_requests_interactive_git("git citool"));
        // Helper / mail / browser / daemon leftovers after credential / GUI.
        assert!(super::stage_requests_interactive_git(
            "git credential-store"
        ));
        assert!(super::stage_requests_interactive_git(
            "git credential-osxkeychain get"
        ));
        assert!(super::stage_requests_interactive_git(
            "git credential-cache--daemon"
        ));
        // filter-repo / credential-manager leftovers after pull-network + filter-branch /
        // credential helpers.
        assert!(super::stage_requests_interactive_git("git filter-repo"));
        assert!(super::stage_requests_interactive_git(
            "git filter-repo --path src/ --invert-paths"
        ));
        assert!(super::stage_requests_interactive_git(
            "git credential-manager"
        ));
        assert!(super::stage_requests_interactive_git(
            "git credential-manager get"
        ));
        assert!(super::stage_requests_interactive_git(
            "git credential-manager-core"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp credential-manager-core erase"
        ));
        assert!(super::stage_requests_interactive_git("git send-email"));
        assert!(super::stage_requests_interactive_git("git imap-send"));
        assert!(super::stage_requests_interactive_git("git web--browse"));
        assert!(super::stage_requests_interactive_git("git fast-import"));
        assert!(super::stage_requests_interactive_git(
            "git fsmonitor--daemon run"
        ));
        // Remote-http helpers leftover after credential-helper / mail / daemon.
        assert!(super::stage_requests_interactive_git("git remote-http"));
        assert!(super::stage_requests_interactive_git(
            "git remote-https origin https://example.com/repo.git"
        ));
        assert!(super::stage_requests_interactive_git("git remote-ftp"));
        assert!(super::stage_requests_interactive_git("git remote-ftps"));
        assert!(super::stage_requests_interactive_git(
            "git remote-fd origin 3,4"
        ));
        assert!(super::stage_requests_interactive_git(
            "git remote-ext origin \"ssh host %S /path\""
        ));
        assert!(super::stage_requests_interactive_git("git http-fetch"));
        assert!(super::stage_requests_interactive_git(
            "git http-push https://example.com/repo.git HEAD"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp remote-http origin https://example.com/"
        ));
        // filter-branch / askpass / p4 leftovers after remote-http helpers.
        assert!(super::stage_requests_interactive_git("git filter-branch"));
        assert!(super::stage_requests_interactive_git(
            "git filter-branch --env-filter 'export GIT_AUTHOR_NAME=x' HEAD"
        ));
        assert!(super::stage_requests_interactive_git("git gui--askpass"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp gui--askpass 'Password:'"
        ));
        assert!(super::stage_requests_interactive_git("git p4 clone //depot"));
        assert!(super::stage_requests_interactive_git("git -C /tmp p4 rebase"));
        // quiltimport / fast-export / archimport / cvsexportcommit leftovers after filter-branch.
        assert!(super::stage_requests_interactive_git("git quiltimport"));
        assert!(super::stage_requests_interactive_git(
            "git quiltimport --patches patches"
        ));
        assert!(super::stage_requests_interactive_git("git fast-export HEAD"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp fast-export --all"
        ));
        assert!(super::stage_requests_interactive_git(
            "git archimport me@host--2005"
        ));
        assert!(super::stage_requests_interactive_git(
            "git cvsexportcommit -c -p -v HEAD"
        ));
        // request-pull / bundle leftovers after quilt/fast-export.
        assert!(super::stage_requests_interactive_git(
            "git request-pull origin/main https://example.com/repo.git"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp request-pull v1.0 https://example.com/repo.git master"
        ));
        assert!(super::stage_requests_interactive_git(
            "git bundle create /tmp/x.bundle --all"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp bundle unbundle -"
        ));
        // cvsimport / svn leftovers after request-pull/bundle.
        assert!(super::stage_requests_interactive_git(
            "git cvsimport -v -d :pserver:anon@example.com:/cvs"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp cvsimport -k module"
        ));
        assert!(super::stage_requests_interactive_git(
            "git svn clone https://svn.example.com/repo"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp svn fetch"
        ));
        // maintenance / bisect / am leftovers after cvsimport/svn.
        assert!(super::stage_requests_interactive_git(
            "git maintenance start"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp maintenance run --task=gc"
        ));
        assert!(super::stage_requests_interactive_git("git bisect start"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp bisect run ./test.sh"
        ));
        assert!(super::stage_requests_interactive_git("git am"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp am --3way /tmp/series.mbox"
        ));
        // difftool--helper / hook / for-each-repo leftovers after maintenance/bisect/am.
        assert!(super::stage_requests_interactive_git(
            "git difftool--helper"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp difftool--helper -g -x vimdiff"
        ));
        assert!(super::stage_requests_interactive_git("git hook run pre-commit"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp hook list"
        ));
        assert!(super::stage_requests_interactive_git(
            "git for-each-repo --config=maintenance.repo status"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp for-each-repo --config=maintenance.repo gc"
        ));
        // submodule / cat-file --batch / hash-object --stdin leftovers after
        // difftool--helper/hook/for-each-repo.
        assert!(super::stage_requests_interactive_git("git submodule update --init"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp submodule status"
        ));
        assert!(super::stage_requests_interactive_git("git cat-file --batch"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp cat-file --batch-check=%(objectname)"
        ));
        assert!(super::stage_requests_interactive_git(
            "git cat-file --batch-command"
        ));
        assert!(super::stage_requests_interactive_git(
            "git hash-object --stdin-paths"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp hash-object --stdin"
        ));
        assert!(!super::stage_requests_interactive_git("git cat-file -t HEAD"));
        assert!(!super::stage_requests_interactive_git(
            "git hash-object README.md"
        ));
        // update-index/check-attr/check-ignore --stdin + column leftovers after
        // submodule/cat-file/hash-object.
        assert!(super::stage_requests_interactive_git(
            "git update-index --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp update-index --add --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git check-attr --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp check-attr -a --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git check-ignore --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp check-ignore -v --stdin"
        ));
        assert!(super::stage_requests_interactive_git("git column"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp column --mode=dense"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git update-index --refresh"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git check-attr text -- README.md"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git check-ignore README.md"
        ));
        // stripspace/mktree/index-pack/unpack-objects + apply --cached (no path) leftovers after
        // update-index/check-attr/check-ignore/column.
        assert!(super::stage_requests_interactive_git("git stripspace"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp stripspace -s"
        ));
        assert!(super::stage_requests_interactive_git("git mktree"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp mktree -z"
        ));
        assert!(super::stage_requests_interactive_git("git index-pack"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp index-pack --stdin"
        ));
        assert!(super::stage_requests_interactive_git("git unpack-objects"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp unpack-objects -q"
        ));
        assert!(super::stage_requests_interactive_git("git apply --cached"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp apply --cached -p1"
        ));
        assert!(super::stage_requests_interactive_git("git apply"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp apply -p0 --reverse"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git apply --cached patch.diff"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git apply patch.diff"
        ));
        // pack-objects/show-index/fmt-merge-msg/interpret-trailers + commit-tree (no -m/-F) +
        // update-ref/rev-list/name-rev/check-mailmap --stdin leftovers after
        // stripspace/mktree/index-pack/unpack/apply-cached.
        assert!(super::stage_requests_interactive_git("git pack-objects"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp pack-objects --stdout"
        ));
        assert!(super::stage_requests_interactive_git("git show-index"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp show-index"
        ));
        assert!(super::stage_requests_interactive_git("git fmt-merge-msg"));
        assert!(super::stage_requests_interactive_git(
            "git interpret-trailers"
        ));
        assert!(super::stage_requests_interactive_git(
            "git commit-tree HEAD^{tree}"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp commit-tree deadbeef"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git commit-tree HEAD^{tree} -m ship"
        ));
        assert!(super::stage_requests_interactive_git(
            "git update-ref --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp update-ref --stdin"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git update-ref refs/heads/tmp HEAD"
        ));
        assert!(super::stage_requests_interactive_git("git rev-list --stdin"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp rev-list --stdin --all"
        ));
        assert!(!super::stage_requests_interactive_git("git rev-list HEAD"));
        assert!(super::stage_requests_interactive_git("git name-rev --stdin"));
        assert!(super::stage_requests_interactive_git(
            "git check-mailmap --stdin"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git name-rev HEAD"
        ));
        // clone/fetch/push/ls-remote + remote update leftovers after stdin plumbers:
        // unbounded network waits (distinct from remote-http helpers).
        assert!(super::stage_requests_interactive_git("git clone"));
        assert!(super::stage_requests_interactive_git(
            "git clone https://example.com/repo.git"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp clone --depth 1 https://example.com/r.git"
        ));
        assert!(super::stage_requests_interactive_git("git fetch"));
        assert!(super::stage_requests_interactive_git(
            "git fetch origin main"
        ));
        assert!(super::stage_requests_interactive_git("git push"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp push origin HEAD"
        ));
        assert!(super::stage_requests_interactive_git("git ls-remote"));
        assert!(super::stage_requests_interactive_git(
            "git ls-remote --heads origin"
        ));
        assert!(super::stage_requests_interactive_git("git remote update"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp remote update --prune"
        ));
        assert!(!super::stage_requests_interactive_git("git remote -v"));
        // archive --remote / backfill leftovers after clone/fetch/push/ls-remote/remote-update:
        // remote archive fetch + partial-clone network backfill.
        assert!(super::stage_requests_interactive_git(
            "git archive --remote=origin HEAD"
        ));
        assert!(super::stage_requests_interactive_git(
            "git archive --remote origin HEAD:path"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp archive --remote=git@example.com:r.git HEAD"
        ));
        assert!(!super::stage_requests_interactive_git("git archive HEAD"));
        assert!(!super::stage_requests_interactive_git(
            "git archive --format=tar HEAD"
        ));
        assert!(super::stage_requests_interactive_git("git backfill"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp backfill --min-size=100k"
        ));
        // lfs / subtree leftovers after add-edit: network waits Discord cannot drive.
        assert!(super::stage_requests_interactive_git("git lfs pull"));
        assert!(super::stage_requests_interactive_git("git lfs fetch"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp lfs install"
        ));
        assert!(super::stage_requests_interactive_git(
            "git subtree pull --prefix=vendor origin main"
        ));
        assert!(super::stage_requests_interactive_git(
            "git subtree push --prefix=lib origin subtree-branch"
        ));
        // mktag / get-tar-commit-id / patch-id / mailinfo / mailsplit leftovers after
        // lfs/subtree/stage: tag/tar/patch/mail stdin plumbers Discord cannot drive.
        assert!(super::stage_requests_interactive_git("git mktag"));
        assert!(super::stage_requests_interactive_git("git get-tar-commit-id"));
        assert!(super::stage_requests_interactive_git("git patch-id"));
        assert!(super::stage_requests_interactive_git("git patch-id --stable"));
        assert!(super::stage_requests_interactive_git(
            "git mailinfo /tmp/msg /tmp/patch"
        ));
        assert!(super::stage_requests_interactive_git(
            "git mailsplit -o /tmp/out"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp mktag"
        ));
        // checkout-index / diff-tree / update-index --index-info / for-each-ref /
        // commit-graph --stdin-commits / multi-pack-index --stdin-packs leftovers after
        // mktag-tar-patch-mail: path-list / tree-diff / index-info / ref-list / graph stdin.
        assert!(super::stage_requests_interactive_git(
            "git checkout-index --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git checkout-index -z --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp checkout-index --stdin"
        ));
        assert!(!super::stage_requests_interactive_git("git checkout-index -a"));
        assert!(super::stage_requests_interactive_git("git diff-tree --stdin"));
        assert!(super::stage_requests_interactive_git(
            "git diff-tree -r --stdin"
        ));
        assert!(!super::stage_requests_interactive_git("git diff-tree HEAD"));
        assert!(super::stage_requests_interactive_git(
            "git update-index --index-info"
        ));
        assert!(super::stage_requests_interactive_git(
            "git update-index -z --index-info"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git update-index --refresh"
        ));
        assert!(super::stage_requests_interactive_git(
            "git for-each-ref --stdin"
        ));
        assert!(!super::stage_requests_interactive_git("git for-each-ref"));
        assert!(super::stage_requests_interactive_git(
            "git commit-graph write --stdin-commits"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp commit-graph write --stdin-commits"
        ));
        // commit-graph write / multi-pack-index write|expire|repack leftover after
        // refs/range-diff/reflog expire-delete: long graph/pack-index maintenance.
        // Finite verify stays allowed.
        assert!(super::stage_requests_interactive_git(
            "git commit-graph write"
        ));
        assert!(super::stage_requests_interactive_git(
            "git commit-graph write --reachable"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp commit-graph write"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git commit-graph verify"
        ));
        assert!(super::stage_requests_interactive_git(
            "git multi-pack-index write --stdin-packs"
        ));
        assert!(super::stage_requests_interactive_git(
            "git multi-pack-index write"
        ));
        assert!(super::stage_requests_interactive_git(
            "git multi-pack-index expire"
        ));
        assert!(super::stage_requests_interactive_git(
            "git multi-pack-index repack"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp multi-pack-index write"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git multi-pack-index verify"
        ));
        // sparse-checkout --stdin / check-ref-format --stdin / replace --edit /
        // notes add|append -e leftovers after checkout-index/graph stdin.
        assert!(super::stage_requests_interactive_git(
            "git sparse-checkout set --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git sparse-checkout add --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp sparse-checkout set --cone --stdin"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git sparse-checkout list"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git sparse-checkout set src/"
        ));
        assert!(super::stage_requests_interactive_git(
            "git check-ref-format --stdin"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git check-ref-format refs/heads/main"
        ));
        assert!(super::stage_requests_interactive_git(
            "git replace --edit HEAD"
        ));
        assert!(super::stage_requests_interactive_git(
            "git replace -e HEAD"
        ));
        assert!(!super::stage_requests_interactive_git("git replace -l"));
        assert!(super::stage_requests_interactive_git(
            "git notes add -e -m x HEAD"
        ));
        assert!(super::stage_requests_interactive_git(
            "git notes append --edit -m x HEAD"
        ));
        assert!(super::stage_requests_interactive_git(
            "git notes add -em x HEAD"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git notes add -m x HEAD"
        ));
        // merge-tree --stdin / show-ref --exclude-existing / diff-pairs /
        // sh-i18n--envsubst leftovers after sparse-checkout/check-ref-format/replace/notes-e.
        assert!(super::stage_requests_interactive_git(
            "git merge-tree --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp merge-tree --write-tree --stdin"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git merge-tree --write-tree main feature"
        ));
        assert!(super::stage_requests_interactive_git(
            "git show-ref --exclude-existing"
        ));
        assert!(super::stage_requests_interactive_git(
            "git show-ref --exclude-existing=refs/heads/*"
        ));
        assert!(!super::stage_requests_interactive_git("git show-ref"));
        assert!(!super::stage_requests_interactive_git(
            "git show-ref --heads"
        ));
        assert!(super::stage_requests_interactive_git("git diff-pairs"));
        assert!(super::stage_requests_interactive_git("git diff-pairs -z"));
        assert!(super::stage_requests_interactive_git(
            "git sh-i18n--envsubst"
        ));
        assert!(super::stage_requests_interactive_git(
            "git sh-i18n--envsubst '$1'"
        ));
        // log/whatchanged/show/format-patch/diff --stdin + name-rev --annotate-stdin +
        // notes copy --stdin leftovers after merge-tree/show-ref/diff-pairs/envsubst.
        assert!(super::stage_requests_interactive_git("git log --stdin"));
        assert!(super::stage_requests_interactive_git(
            "git log --stdin -n 1"
        ));
        assert!(super::stage_requests_interactive_git(
            "git whatchanged --stdin"
        ));
        assert!(super::stage_requests_interactive_git("git show --stdin"));
        assert!(super::stage_requests_interactive_git(
            "git format-patch --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git format-patch --stdout --stdin"
        ));
        assert!(super::stage_requests_interactive_git("git diff --stdin"));
        assert!(!super::stage_requests_interactive_git("git log -n 20"));
        assert!(!super::stage_requests_interactive_git("git show HEAD"));
        assert!(!super::stage_requests_interactive_git(
            "git format-patch -1 HEAD"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git diff HEAD~1 HEAD"
        ));
        assert!(super::stage_requests_interactive_git(
            "git name-rev --annotate-stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git name-rev --stdin"
        ));
        assert!(!super::stage_requests_interactive_git("git name-rev HEAD"));
        assert!(super::stage_requests_interactive_git(
            "git notes copy --stdin"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git notes copy abc def"
        ));
        assert!(!super::stage_requests_interactive_git("git notes list"));
        // notes remove --stdin + blame/annotate --contents - leftovers after
        // log/show/diff/format-patch/whatchanged/annotate-stdin/notes-copy.
        assert!(super::stage_requests_interactive_git(
            "git notes remove --stdin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git notes remove -f --stdin"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git notes remove abcdef"
        ));
        assert!(super::stage_requests_interactive_git(
            "git blame --contents - -- README.md"
        ));
        assert!(super::stage_requests_interactive_git(
            "git blame --contents=- -- README.md"
        ));
        assert!(super::stage_requests_interactive_git(
            "git annotate --contents - -- README.md"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git blame HEAD -- README.md"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git blame --contents /tmp/x -- README.md"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git annotate README.md"
        ));
        // bugreport / diagnose leftovers after notes-remove/blame-contents: editor /
        // heavy diagnostics archive Discord cannot drive.
        assert!(super::stage_requests_interactive_git("git bugreport"));
        assert!(super::stage_requests_interactive_git(
            "git bugreport -o /tmp"
        ));
        assert!(super::stage_requests_interactive_git("git diagnose"));
        assert!(super::stage_requests_interactive_git(
            "git diagnose --mode=stats"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp bugreport"
        ));
        // remote show (no -n) / prune / set-head --auto leftovers after bugreport/diagnose:
        // remote-query network waits Discord cannot drive.
        assert!(super::stage_requests_interactive_git(
            "git remote show origin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp remote show origin"
        ));
        assert!(super::stage_requests_interactive_git("git remote prune origin"));
        assert!(super::stage_requests_interactive_git(
            "git remote prune -n origin"
        ));
        assert!(super::stage_requests_interactive_git(
            "git remote set-head origin -a"
        ));
        assert!(super::stage_requests_interactive_git(
            "git remote set-head origin --auto"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git remote show -n origin"
        ));
        assert!(!super::stage_requests_interactive_git("git remote -v"));
        assert!(!super::stage_requests_interactive_git(
            "git remote get-url origin"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git remote set-head origin main"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git remote set-head origin -d"
        ));
        // gitk / help --web|-w leftovers after remote-show/prune/set-head-auto:
        // Tk GUI / browser-help that slipped past gui/citool/web--browse.
        assert!(super::stage_requests_interactive_git("git gitk"));
        assert!(super::stage_requests_interactive_git("git -C /tmp gitk"));
        assert!(super::stage_requests_interactive_git("git help --web status"));
        assert!(super::stage_requests_interactive_git("git help -w status"));
        assert!(super::stage_requests_interactive_git("git help -w"));
        assert!(!super::stage_requests_interactive_git("git help status"));
        assert!(!super::stage_requests_interactive_git("git help daemon"));
        // ls-files --stdin / rev-parse --stdin / grep -O leftovers after gitk/help-web:
        // path/rev stdin plumbers + pager-open that slipped past other --stdin / browser guards.
        assert!(super::stage_requests_interactive_git("git ls-files --stdin"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp ls-files --stdin"
        ));
        assert!(super::stage_requests_interactive_git("git rev-parse --stdin"));
        assert!(super::stage_requests_interactive_git(
            "git rev-parse --stdin --symbolic"
        ));
        assert!(super::stage_requests_interactive_git("git grep -O pattern"));
        assert!(super::stage_requests_interactive_git(
            "git grep --open-files-in-pager pattern"
        ));
        assert!(super::stage_requests_interactive_git("git grep -nO pattern"));
        assert!(!super::stage_requests_interactive_git("git ls-files"));
        assert!(!super::stage_requests_interactive_git("git ls-files src"));
        assert!(!super::stage_requests_interactive_git("git rev-parse HEAD"));
        assert!(!super::stage_requests_interactive_git("git grep pattern"));
        assert!(!super::stage_requests_interactive_git("git grep -n pattern"));
        // config edit / notes merge leftovers after ls-files/rev-parse/grep-O:
        // modern config subcommand editor + notes conflict worktree Discord cannot drive.
        assert!(super::stage_requests_interactive_git("git config edit"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp config edit"
        ));
        assert!(super::stage_requests_interactive_git(
            "git config --global edit"
        ));
        assert!(super::stage_requests_interactive_git("git notes merge"));
        assert!(super::stage_requests_interactive_git(
            "git notes merge refs/notes/other"
        ));
        assert!(super::stage_requests_interactive_git(
            "git notes merge --commit"
        ));
        assert!(super::stage_requests_interactive_git(
            "git notes merge --abort"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git config --get user.name"
        ));
        assert!(!super::stage_requests_interactive_git("git config list"));
        assert!(!super::stage_requests_interactive_git(
            "git config get user.name"
        ));
        // Key named `edit` after `get` must not trip the subcommand guard.
        assert!(!super::stage_requests_interactive_git("git config get edit"));
        assert!(!super::stage_requests_interactive_git("git notes list"));
        // submodule--helper leftover after config-edit/notes-merge:
        // internal submodule plumbing that slipped past already-blocked `submodule`.
        assert!(super::stage_requests_interactive_git("git submodule--helper"));
        assert!(super::stage_requests_interactive_git(
            "git submodule--helper update"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp submodule--helper clone"
        ));
        // merge-index / merge-one-file leftover after submodule--helper:
        // merge-program plumbing Discord cannot drive.
        assert!(super::stage_requests_interactive_git("git merge-index"));
        assert!(super::stage_requests_interactive_git(
            "git merge-index -a /bin/true"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp merge-one-file"
        ));
        assert!(super::stage_requests_interactive_git("git merge-one-file"));
        // merge-file + merge strategy backends leftover after merge-index/merge-one-file:
        // 3-way file merge / recursive-octopus-ours-resolve-subtree Discord cannot drive.
        assert!(super::stage_requests_interactive_git("git merge-file"));
        assert!(super::stage_requests_interactive_git(
            "git merge-file -p a b c"
        ));
        assert!(super::stage_requests_interactive_git("git merge-recursive"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp merge-octopus"
        ));
        assert!(super::stage_requests_interactive_git("git merge-ours"));
        assert!(super::stage_requests_interactive_git("git merge-resolve"));
        assert!(super::stage_requests_interactive_git("git merge-subtree"));
        // merge-recursive-ours / merge-recursive-theirs leftover after merge-file/strategy:
        // named recursive-strategy variants that slipped past merge-recursive / merge-ours.
        assert!(super::stage_requests_interactive_git("git merge-recursive-ours"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp merge-recursive-ours base -- head remote"
        ));
        assert!(super::stage_requests_interactive_git(
            "git merge-recursive-theirs"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp merge-recursive-theirs base -- head remote"
        ));
        // worktree / replay leftover after merge-recursive-ours/theirs:
        // linked worktree add/remove/lock waits + experimental history-replay.
        assert!(super::stage_requests_interactive_git("git worktree"));
        assert!(super::stage_requests_interactive_git("git worktree list"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp worktree add ../other HEAD"
        ));
        assert!(super::stage_requests_interactive_git("git replay"));
        assert!(super::stage_requests_interactive_git(
            "git replay --onto main topic~3..topic"
        ));
        // gc / repack / prune-packed leftover after worktree/replay:
        // long pack/GC maintenance that slipped past already-blocked `maintenance`.
        assert!(super::stage_requests_interactive_git("git gc"));
        assert!(super::stage_requests_interactive_git("git gc --prune=now"));
        assert!(super::stage_requests_interactive_git("git -C /tmp gc --auto"));
        assert!(super::stage_requests_interactive_git("git repack"));
        assert!(super::stage_requests_interactive_git("git repack -Ad"));
        assert!(super::stage_requests_interactive_git("git prune-packed"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp prune-packed -n"
        ));
        // prune / fsck / verify-pack leftover after gc/repack/prune-packed:
        // loose-object prune walks, full connectivity checks, thorough pack verification.
        assert!(super::stage_requests_interactive_git("git prune"));
        assert!(super::stage_requests_interactive_git("git prune --expire=now"));
        assert!(super::stage_requests_interactive_git("git -C /tmp prune -n"));
        assert!(super::stage_requests_interactive_git("git fsck"));
        assert!(super::stage_requests_interactive_git("git fsck --full"));
        assert!(super::stage_requests_interactive_git("git verify-pack"));
        assert!(super::stage_requests_interactive_git(
            "git verify-pack -v .git/objects/pack/pack-abc.idx"
        ));
        // pack-redundant / fsck-objects / verify-commit / verify-tag leftover after
        // prune/fsck/verify-pack: pack-redundancy walks, obsolete fsck alias, GPG pinentry.
        assert!(super::stage_requests_interactive_git("git pack-redundant"));
        assert!(super::stage_requests_interactive_git("git pack-redundant --all"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp pack-redundant --all"
        ));
        assert!(super::stage_requests_interactive_git("git fsck-objects"));
        assert!(super::stage_requests_interactive_git("git fsck-objects --full"));
        assert!(super::stage_requests_interactive_git("git verify-commit"));
        assert!(super::stage_requests_interactive_git(
            "git verify-commit HEAD"
        ));
        assert!(super::stage_requests_interactive_git("git verify-tag"));
        assert!(super::stage_requests_interactive_git("git verify-tag v1.0.0"));
        // pack-refs / update-server-info / scalar leftover after pack-redundant /
        // fsck-objects / verify-commit / verify-tag: refs packing, dumb-HTTP server-info,
        // Microsoft large-repo enroll/maintenance.
        assert!(super::stage_requests_interactive_git("git pack-refs"));
        assert!(super::stage_requests_interactive_git("git pack-refs --all --prune"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp pack-refs --all"
        ));
        assert!(super::stage_requests_interactive_git("git update-server-info"));
        assert!(super::stage_requests_interactive_git(
            "git update-server-info --force"
        ));
        assert!(super::stage_requests_interactive_git("git scalar"));
        assert!(super::stage_requests_interactive_git("git scalar register"));
        assert!(super::stage_requests_interactive_git(
            "git scalar clone https://example.com/repo.git"
        ));
        // refs / range-diff / reflog expire|delete leftover after pack-refs /
        // update-server-info / scalar: low-level refs migrate/verify, expensive dual-range
        // walks, long reflog rewrites. Finite `git reflog` / `git reflog -n 20` stay.
        assert!(super::stage_requests_interactive_git("git refs"));
        assert!(super::stage_requests_interactive_git("git refs migrate --ref-format=reftable"));
        assert!(super::stage_requests_interactive_git("git -C /tmp refs verify"));
        assert!(super::stage_requests_interactive_git("git range-diff"));
        assert!(super::stage_requests_interactive_git(
            "git range-diff main...feature"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp range-diff A...B"
        ));
        assert!(super::stage_requests_interactive_git("git reflog expire"));
        assert!(super::stage_requests_interactive_git(
            "git reflog expire --expire=all --all"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp reflog delete HEAD@{1}"
        ));
        assert!(!super::stage_requests_interactive_git("git reflog"));
        assert!(!super::stage_requests_interactive_git("git reflog -n 20"));
        assert!(!super::stage_requests_interactive_git("git reflog show"));
        // commit-graph write / multi-pack-index write|expire|repack leftover after
        // refs/range-diff/reflog expire-delete: long graph/pack-index maintenance.
        // Finite verify stays.
        assert!(super::stage_requests_interactive_git("git commit-graph write"));
        assert!(super::stage_requests_interactive_git(
            "git commit-graph write --reachable"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp commit-graph write"
        ));
        assert!(!super::stage_requests_interactive_git("git commit-graph verify"));
        assert!(super::stage_requests_interactive_git("git multi-pack-index write"));
        assert!(super::stage_requests_interactive_git(
            "git multi-pack-index expire"
        ));
        assert!(super::stage_requests_interactive_git(
            "git multi-pack-index repack"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp multi-pack-index write"
        ));
        assert!(!super::stage_requests_interactive_git(
            "git multi-pack-index verify"
        ));
        // notes prune / shortlog (no revision-range) leftover after
        // commit-graph/multi-pack-index: notes unreachable walks + stdin summary mode.
        // Finite notes list/get-ref and shortlog with an explicit rev stay.
        assert!(super::stage_requests_interactive_git("git notes prune"));
        assert!(super::stage_requests_interactive_git("git notes prune -n"));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp notes prune --dry-run"
        ));
        assert!(!super::stage_requests_interactive_git("git notes list"));
        assert!(!super::stage_requests_interactive_git("git notes get-ref"));
        assert!(super::stage_requests_interactive_git("git shortlog"));
        assert!(super::stage_requests_interactive_git("git shortlog -sn"));
        assert!(super::stage_requests_interactive_git(
            "git shortlog -sn -- README.md"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp shortlog -sn"
        ));
        assert!(!super::stage_requests_interactive_git("git shortlog -sn HEAD"));
        assert!(!super::stage_requests_interactive_git("git shortlog main"));
        // pull (any form) leftover after notes-prune/shortlog + clone/fetch/push:
        // `--ff-only` / `--no-edit` still did unbounded remote waits.
        assert!(super::stage_requests_interactive_git("git pull --ff-only"));
        assert!(super::stage_requests_interactive_git(
            "git pull --no-edit origin main"
        ));
        assert!(super::stage_requests_interactive_git(
            "git -C /tmp pull --ff-only"
        ));
        assert!(!super::stage_requests_interactive_git("npm login"));
        assert!(!super::stage_requests_interactive_git("date"));
    }

    #[test]
    fn interactive_git_rejected_by_run_local_command() {
        let err = super::run_local_command("git add -p").expect_err("interactive git add -p");
        assert!(
            err.contains("git") && (err.contains("add -p") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git rebase -i HEAD~1")
            .expect_err("interactive git rebase -i");
        assert!(
            err.contains("git") && (err.contains("rebase") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git commit").expect_err("editor git commit");
        assert!(
            err.contains("git")
                && (err.contains("commit") || err.contains("editor") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git commit --amend")
            .expect_err("editor git commit --amend");
        assert!(
            err.contains("git")
                && (err.contains("commit") || err.contains("editor") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git merge feature").expect_err("editor git merge");
        assert!(
            err.contains("git")
                && (err.contains("merge") || err.contains("editor") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git tag -a v1").expect_err("editor git tag -a");
        assert!(
            err.contains("git")
                && (err.contains("tag") || err.contains("editor") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git pull").expect_err("editor git pull");
        assert!(
            err.contains("git")
                && (err.contains("pull") || err.contains("editor") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git notes add").expect_err("editor git notes add");
        assert!(
            err.contains("git")
                && (err.contains("notes") || err.contains("editor") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git config --edit")
            .expect_err("editor git config --edit");
        assert!(
            err.contains("git")
                && (err.contains("config") || err.contains("editor") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git branch --edit-description")
            .expect_err("editor git branch --edit-description");
        assert!(
            err.contains("git")
                && (err.contains("branch") || err.contains("editor") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git rebase --continue")
            .expect_err("editor git rebase --continue");
        assert!(
            err.contains("git")
                && (err.contains("rebase") || err.contains("editor") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git daemon").expect_err("hanging git daemon");
        assert!(
            err.contains("git")
                && (err.contains("daemon") || err.contains("forever") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git upload-pack .")
            .expect_err("hanging git upload-pack");
        assert!(
            err.contains("git")
                && (err.contains("upload-pack")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git receive-pack .")
            .expect_err("hanging git receive-pack");
        assert!(
            err.contains("git")
                && (err.contains("receive-pack")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git instaweb").expect_err("hanging git instaweb");
        assert!(
            err.contains("git")
                && (err.contains("instaweb")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git send-pack origin")
            .expect_err("hanging git send-pack");
        assert!(
            err.contains("git")
                && (err.contains("send-pack")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git http-backend")
            .expect_err("hanging git http-backend");
        assert!(
            err.contains("git")
                && (err.contains("http-backend")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git shell").expect_err("hanging git shell");
        assert!(
            err.contains("git")
                && (err.contains("shell")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git credential fill")
            .expect_err("hanging git credential");
        assert!(
            err.contains("git")
                && (err.contains("credential")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("GUI")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git difftool")
            .expect_err("hanging git difftool");
        assert!(
            err.contains("git")
                && (err.contains("difftool")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("GUI")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git mergetool")
            .expect_err("hanging git mergetool");
        assert!(
            err.contains("git")
                && (err.contains("mergetool")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("GUI")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git gui").expect_err("hanging git gui");
        assert!(
            err.contains("git")
                && (err.contains("gui")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("GUI")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git credential-store")
            .expect_err("hanging git credential-store");
        assert!(
            err.contains("git")
                && (err.contains("credential")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("mail")
                    || err.contains("browser")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git send-email HEAD~1")
            .expect_err("hanging git send-email");
        assert!(
            err.contains("git")
                && (err.contains("send-email")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("mail")
                    || err.contains("browser")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git web--browse")
            .expect_err("hanging git web--browse");
        assert!(
            err.contains("git")
                && (err.contains("web--browse")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("mail")
                    || err.contains("browser")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git fast-import")
            .expect_err("hanging git fast-import");
        assert!(
            err.contains("git")
                && (err.contains("fast-import")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("mail")
                    || err.contains("browser")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git fsmonitor--daemon run")
            .expect_err("hanging git fsmonitor--daemon");
        assert!(
            err.contains("git")
                && (err.contains("fsmonitor")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("mail")
                    || err.contains("browser")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git remote-https origin https://example.com/")
            .expect_err("hanging git remote-https");
        assert!(
            err.contains("git")
                && (err.contains("remote-http")
                    || err.contains("http-fetch")
                    || err.contains("http-push")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("network")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git http-push https://example.com/ HEAD")
            .expect_err("hanging git http-push");
        assert!(
            err.contains("git")
                && (err.contains("remote-http")
                    || err.contains("http-fetch")
                    || err.contains("http-push")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("network")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git remote-fd origin 3,4")
            .expect_err("hanging git remote-fd");
        assert!(
            err.contains("git")
                && (err.contains("remote-http")
                    || err.contains("remote-fd")
                    || err.contains("forever")
                    || err.contains("interactive")
                    || err.contains("network")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git filter-branch HEAD")
            .expect_err("hanging git filter-branch");
        assert!(
            err.contains("git")
                && (err.contains("filter-branch")
                    || err.contains("askpass")
                    || err.contains("p4")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git gui--askpass Password:")
            .expect_err("hanging git gui--askpass");
        assert!(
            err.contains("git")
                && (err.contains("filter-branch")
                    || err.contains("askpass")
                    || err.contains("gui--askpass")
                    || err.contains("p4")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git p4 clone //depot")
            .expect_err("hanging git p4");
        assert!(
            err.contains("git")
                && (err.contains("filter-branch")
                    || err.contains("askpass")
                    || err.contains("p4")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git quiltimport --patches patches")
            .expect_err("hanging git quiltimport");
        assert!(
            err.contains("git")
                && (err.contains("quiltimport")
                    || err.contains("fast-export")
                    || err.contains("archimport")
                    || err.contains("cvsexportcommit")
                    || err.contains("quilt")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git fast-export HEAD")
            .expect_err("hanging git fast-export");
        assert!(
            err.contains("git")
                && (err.contains("quiltimport")
                    || err.contains("fast-export")
                    || err.contains("archimport")
                    || err.contains("cvsexportcommit")
                    || err.contains("quilt")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git archimport me@host--2005")
            .expect_err("hanging git archimport");
        assert!(
            err.contains("git")
                && (err.contains("quiltimport")
                    || err.contains("fast-export")
                    || err.contains("archimport")
                    || err.contains("cvsexportcommit")
                    || err.contains("quilt")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git cvsexportcommit -c -p -v HEAD")
            .expect_err("hanging git cvsexportcommit");
        assert!(
            err.contains("git")
                && (err.contains("quiltimport")
                    || err.contains("fast-export")
                    || err.contains("archimport")
                    || err.contains("cvsexportcommit")
                    || err.contains("quilt")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command(
            "git request-pull origin/main https://example.com/repo.git",
        )
        .expect_err("hanging git request-pull");
        assert!(
            err.contains("git")
                && (err.contains("request-pull")
                    || err.contains("bundle")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git bundle create /tmp/x.bundle --all")
            .expect_err("hanging git bundle");
        assert!(
            err.contains("git")
                && (err.contains("request-pull")
                    || err.contains("bundle")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command(
            "git cvsimport -v -d :pserver:anon@example.com:/cvs",
        )
        .expect_err("hanging git cvsimport");
        assert!(
            err.contains("git")
                && (err.contains("cvsimport")
                    || err.contains("svn")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git svn clone https://svn.example.com/repo")
            .expect_err("hanging git svn");
        assert!(
            err.contains("git")
                && (err.contains("cvsimport")
                    || err.contains("svn")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git maintenance start")
            .expect_err("hanging git maintenance");
        assert!(
            err.contains("git")
                && (err.contains("maintenance")
                    || err.contains("bisect")
                    || err.contains("am")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git bisect start")
            .expect_err("hanging git bisect");
        assert!(
            err.contains("git")
                && (err.contains("maintenance")
                    || err.contains("bisect")
                    || err.contains("am")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git am").expect_err("hanging git am");
        assert!(
            err.contains("git")
                && (err.contains("maintenance")
                    || err.contains("bisect")
                    || err.contains("am")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git difftool--helper")
            .expect_err("hanging git difftool--helper");
        assert!(
            err.contains("git")
                && (err.contains("difftool--helper")
                    || err.contains("hook")
                    || err.contains("for-each-repo")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git hook run pre-commit")
            .expect_err("hanging git hook");
        assert!(
            err.contains("git")
                && (err.contains("difftool--helper")
                    || err.contains("hook")
                    || err.contains("for-each-repo")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command(
            "git for-each-repo --config=maintenance.repo status",
        )
        .expect_err("hanging git for-each-repo");
        assert!(
            err.contains("git")
                && (err.contains("difftool--helper")
                    || err.contains("hook")
                    || err.contains("for-each-repo")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git submodule update --init")
            .expect_err("hanging git submodule");
        assert!(
            err.contains("git")
                && (err.contains("submodule")
                    || err.contains("cat-file")
                    || err.contains("hash-object")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git cat-file --batch")
            .expect_err("hanging git cat-file --batch");
        assert!(
            err.contains("git")
                && (err.contains("submodule")
                    || err.contains("cat-file")
                    || err.contains("hash-object")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git hash-object --stdin-paths")
            .expect_err("hanging git hash-object --stdin-paths");
        assert!(
            err.contains("git")
                && (err.contains("submodule")
                    || err.contains("cat-file")
                    || err.contains("hash-object")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git update-index --stdin")
            .expect_err("hanging git update-index --stdin");
        assert!(
            err.contains("git")
                && (err.contains("update-index")
                    || err.contains("check-attr")
                    || err.contains("check-ignore")
                    || err.contains("column")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git check-attr --stdin")
            .expect_err("hanging git check-attr --stdin");
        assert!(
            err.contains("git")
                && (err.contains("update-index")
                    || err.contains("check-attr")
                    || err.contains("check-ignore")
                    || err.contains("column")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git check-ignore --stdin")
            .expect_err("hanging git check-ignore --stdin");
        assert!(
            err.contains("git")
                && (err.contains("update-index")
                    || err.contains("check-attr")
                    || err.contains("check-ignore")
                    || err.contains("column")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git column").expect_err("hanging git column");
        assert!(
            err.contains("git")
                && (err.contains("update-index")
                    || err.contains("check-attr")
                    || err.contains("check-ignore")
                    || err.contains("column")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git stripspace").expect_err("hanging git stripspace");
        assert!(
            err.contains("git")
                && (err.contains("stripspace")
                    || err.contains("mktree")
                    || err.contains("index-pack")
                    || err.contains("unpack-objects")
                    || err.contains("apply --cached")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git mktree").expect_err("hanging git mktree");
        assert!(
            err.contains("git")
                && (err.contains("stripspace")
                    || err.contains("mktree")
                    || err.contains("index-pack")
                    || err.contains("unpack-objects")
                    || err.contains("apply --cached")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git index-pack").expect_err("hanging git index-pack");
        assert!(
            err.contains("git")
                && (err.contains("stripspace")
                    || err.contains("mktree")
                    || err.contains("index-pack")
                    || err.contains("unpack-objects")
                    || err.contains("apply --cached")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err =
            super::run_local_command("git unpack-objects").expect_err("hanging git unpack-objects");
        assert!(
            err.contains("git")
                && (err.contains("stripspace")
                    || err.contains("mktree")
                    || err.contains("index-pack")
                    || err.contains("unpack-objects")
                    || err.contains("apply --cached")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err =
            super::run_local_command("git apply --cached").expect_err("hanging git apply --cached");
        assert!(
            err.contains("git")
                && (err.contains("stripspace")
                    || err.contains("mktree")
                    || err.contains("index-pack")
                    || err.contains("unpack-objects")
                    || err.contains("apply")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git apply").expect_err("hanging git apply");
        assert!(
            err.contains("git")
                && (err.contains("apply")
                    || err.contains("pack-objects")
                    || err.contains("show-index")
                    || err.contains("fmt-merge-msg")
                    || err.contains("interpret-trailers")
                    || err.contains("commit-tree")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err =
            super::run_local_command("git pack-objects").expect_err("hanging git pack-objects");
        assert!(
            err.contains("git")
                && (err.contains("pack-objects")
                    || err.contains("show-index")
                    || err.contains("fmt-merge-msg")
                    || err.contains("interpret-trailers")
                    || err.contains("apply")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git show-index").expect_err("hanging git show-index");
        assert!(
            err.contains("git")
                && (err.contains("show-index")
                    || err.contains("pack-objects")
                    || err.contains("fmt-merge-msg")
                    || err.contains("interpret-trailers")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err =
            super::run_local_command("git fmt-merge-msg").expect_err("hanging git fmt-merge-msg");
        assert!(
            err.contains("git")
                && (err.contains("fmt-merge-msg")
                    || err.contains("interpret-trailers")
                    || err.contains("pack-objects")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git interpret-trailers")
            .expect_err("hanging git interpret-trailers");
        assert!(
            err.contains("git")
                && (err.contains("interpret-trailers")
                    || err.contains("fmt-merge-msg")
                    || err.contains("pack-objects")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git commit-tree HEAD^{tree}")
            .expect_err("hanging git commit-tree");
        assert!(
            err.contains("git")
                && (err.contains("commit-tree")
                    || err.contains("apply")
                    || err.contains("pack-objects")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git update-ref --stdin")
            .expect_err("hanging git update-ref --stdin");
        assert!(
            err.contains("git")
                && (err.contains("update-ref")
                    || err.contains("rev-list")
                    || err.contains("name-rev")
                    || err.contains("check-mailmap")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err =
            super::run_local_command("git rev-list --stdin").expect_err("hanging git rev-list --stdin");
        assert!(
            err.contains("git")
                && (err.contains("rev-list")
                    || err.contains("update-ref")
                    || err.contains("name-rev")
                    || err.contains("check-mailmap")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err =
            super::run_local_command("git name-rev --stdin").expect_err("hanging git name-rev --stdin");
        assert!(
            err.contains("git")
                && (err.contains("name-rev")
                    || err.contains("rev-list")
                    || err.contains("update-ref")
                    || err.contains("check-mailmap")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git check-mailmap --stdin")
            .expect_err("hanging git check-mailmap --stdin");
        assert!(
            err.contains("git")
                && (err.contains("check-mailmap")
                    || err.contains("name-rev")
                    || err.contains("rev-list")
                    || err.contains("update-ref")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git clone https://example.com/r.git")
            .expect_err("hanging git clone");
        assert!(
            err.contains("git")
                && (err.contains("clone")
                    || err.contains("fetch")
                    || err.contains("push")
                    || err.contains("ls-remote")
                    || err.contains("remote update")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git fetch origin").expect_err("hanging git fetch");
        assert!(
            err.contains("git")
                && (err.contains("fetch")
                    || err.contains("clone")
                    || err.contains("push")
                    || err.contains("ls-remote")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git push origin HEAD").expect_err("hanging git push");
        assert!(
            err.contains("git")
                && (err.contains("push")
                    || err.contains("fetch")
                    || err.contains("clone")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git ls-remote origin")
            .expect_err("hanging git ls-remote");
        assert!(
            err.contains("git")
                && (err.contains("ls-remote")
                    || err.contains("clone")
                    || err.contains("fetch")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err =
            super::run_local_command("git remote update").expect_err("hanging git remote update");
        assert!(
            err.contains("git")
                && (err.contains("remote update")
                    || err.contains("clone")
                    || err.contains("fetch")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git archive --remote=origin HEAD")
            .expect_err("hanging git archive --remote");
        assert!(
            err.contains("git")
                && (err.contains("archive --remote")
                    || err.contains("backfill")
                    || err.contains("clone")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git backfill").expect_err("hanging git backfill");
        assert!(
            err.contains("git")
                && (err.contains("backfill")
                    || err.contains("archive --remote")
                    || err.contains("clone")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // add -e / --edit and commit --edit leftovers after archive-remote/backfill.
        let err = super::run_local_command("git add -e README.md").expect_err("hanging git add -e");
        assert!(
            err.contains("git")
                && (err.contains("add -e")
                    || err.contains("--edit")
                    || err.contains("editor")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git add --edit")
            .expect_err("hanging git add --edit");
        assert!(
            err.contains("git")
                && (err.contains("add -e")
                    || err.contains("--edit")
                    || err.contains("editor")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git commit -m ship --edit")
            .expect_err("hanging git commit --edit");
        assert!(
            err.contains("git")
                && (err.contains("commit -e")
                    || err.contains("--edit")
                    || err.contains("editor")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // stage / lfs / subtree leftovers after add-edit.
        let err = super::run_local_command("git stage -e README.md")
            .expect_err("hanging git stage -e");
        assert!(
            err.contains("git")
                && (err.contains("stage")
                    || err.contains("add -e")
                    || err.contains("--edit")
                    || err.contains("editor")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git lfs pull").expect_err("hanging git lfs");
        assert!(
            err.contains("git")
                && (err.contains("lfs")
                    || err.contains("subtree")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git subtree pull --prefix=vendor origin main")
            .expect_err("hanging git subtree");
        assert!(
            err.contains("git")
                && (err.contains("subtree")
                    || err.contains("lfs")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // mktag / get-tar-commit-id / patch-id / mailinfo / mailsplit leftovers after
        // lfs/subtree/stage: tag/tar/patch/mail stdin plumbers.
        let err = super::run_local_command("git mktag").expect_err("hanging git mktag");
        assert!(
            err.contains("git")
                && (err.contains("mktag")
                    || err.contains("patch-id")
                    || err.contains("mailinfo")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git get-tar-commit-id")
            .expect_err("hanging git get-tar-commit-id");
        assert!(
            err.contains("git")
                && (err.contains("get-tar-commit-id")
                    || err.contains("mktag")
                    || err.contains("patch-id")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git patch-id").expect_err("hanging git patch-id");
        assert!(
            err.contains("git")
                && (err.contains("patch-id")
                    || err.contains("mktag")
                    || err.contains("mailinfo")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git mailinfo /tmp/msg /tmp/patch")
            .expect_err("hanging git mailinfo");
        assert!(
            err.contains("git")
                && (err.contains("mailinfo")
                    || err.contains("mailsplit")
                    || err.contains("mktag")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git mailsplit -o /tmp/out")
            .expect_err("hanging git mailsplit");
        assert!(
            err.contains("git")
                && (err.contains("mailsplit")
                    || err.contains("mailinfo")
                    || err.contains("mktag")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // checkout-index / diff-tree / update-index --index-info / for-each-ref /
        // commit-graph --stdin-commits / multi-pack-index --stdin-packs leftovers after
        // mktag-tar-patch-mail.
        let err = super::run_local_command("git checkout-index --stdin")
            .expect_err("hanging git checkout-index --stdin");
        assert!(
            err.contains("git")
                && (err.contains("checkout-index")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git diff-tree --stdin")
            .expect_err("hanging git diff-tree --stdin");
        assert!(
            err.contains("git")
                && (err.contains("diff-tree")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git update-index --index-info")
            .expect_err("hanging git update-index --index-info");
        assert!(
            err.contains("git")
                && (err.contains("index-info")
                    || err.contains("update-index")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git for-each-ref --stdin")
            .expect_err("hanging git for-each-ref --stdin");
        assert!(
            err.contains("git")
                && (err.contains("for-each-ref")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git commit-graph write --stdin-commits")
            .expect_err("hanging git commit-graph --stdin-commits");
        assert!(
            err.contains("git")
                && (err.contains("commit-graph")
                    || err.contains("stdin-commits")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git multi-pack-index write --stdin-packs")
            .expect_err("hanging git multi-pack-index --stdin-packs");
        assert!(
            err.contains("git")
                && (err.contains("multi-pack-index")
                    || err.contains("stdin-packs")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // sparse-checkout --stdin / check-ref-format --stdin / replace --edit /
        // notes add -e leftovers after checkout-index/graph stdin.
        let err = super::run_local_command("git sparse-checkout set --stdin")
            .expect_err("hanging git sparse-checkout set --stdin");
        assert!(
            err.contains("git")
                && (err.contains("sparse-checkout")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git sparse-checkout add --stdin")
            .expect_err("hanging git sparse-checkout add --stdin");
        assert!(
            err.contains("git")
                && (err.contains("sparse-checkout")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git check-ref-format --stdin")
            .expect_err("hanging git check-ref-format --stdin");
        assert!(
            err.contains("git")
                && (err.contains("check-ref-format")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git replace --edit HEAD")
            .expect_err("hanging git replace --edit");
        assert!(
            err.contains("git")
                && (err.contains("replace")
                    || err.contains("edit")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git notes add -e -m x HEAD")
            .expect_err("hanging git notes add -e");
        assert!(
            err.contains("git")
                && (err.contains("notes")
                    || err.contains("edit")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // merge-tree --stdin / show-ref --exclude-existing / diff-pairs /
        // sh-i18n--envsubst leftovers after sparse-checkout/check-ref-format/replace/notes-e.
        let err = super::run_local_command("git merge-tree --stdin")
            .expect_err("hanging git merge-tree --stdin");
        assert!(
            err.contains("git")
                && (err.contains("merge-tree")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git show-ref --exclude-existing")
            .expect_err("hanging git show-ref --exclude-existing");
        assert!(
            err.contains("git")
                && (err.contains("show-ref")
                    || err.contains("exclude-existing")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git diff-pairs -z")
            .expect_err("hanging git diff-pairs");
        assert!(
            err.contains("git")
                && (err.contains("diff-pairs")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git sh-i18n--envsubst '$1'")
            .expect_err("hanging git sh-i18n--envsubst");
        assert!(
            err.contains("git")
                && (err.contains("sh-i18n--envsubst")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // log/whatchanged/show/format-patch/diff --stdin + name-rev --annotate-stdin +
        // notes copy --stdin leftovers after merge-tree/show-ref/diff-pairs/envsubst.
        let err = super::run_local_command("git log --stdin")
            .expect_err("hanging git log --stdin");
        assert!(
            err.contains("git")
                && (err.contains("log --stdin")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git format-patch --stdin")
            .expect_err("hanging git format-patch --stdin");
        assert!(
            err.contains("git")
                && (err.contains("format-patch")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git show --stdin")
            .expect_err("hanging git show --stdin");
        assert!(
            err.contains("git")
                && (err.contains("show --stdin")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git diff --stdin")
            .expect_err("hanging git diff --stdin");
        assert!(
            err.contains("git")
                && (err.contains("diff --stdin")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git whatchanged --stdin")
            .expect_err("hanging git whatchanged --stdin");
        assert!(
            err.contains("git")
                && (err.contains("whatchanged")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git name-rev --annotate-stdin")
            .expect_err("hanging git name-rev --annotate-stdin");
        assert!(
            err.contains("git")
                && (err.contains("name-rev")
                    || err.contains("annotate-stdin")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git notes copy --stdin")
            .expect_err("hanging git notes copy --stdin");
        assert!(
            err.contains("git")
                && (err.contains("notes")
                    || err.contains("copy")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // notes remove --stdin + blame/annotate --contents - leftovers after
        // log/show/diff/format-patch/whatchanged/annotate-stdin/notes-copy.
        let err = super::run_local_command("git notes remove --stdin")
            .expect_err("hanging git notes remove --stdin");
        assert!(
            err.contains("git")
                && (err.contains("notes")
                    || err.contains("remove")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git blame --contents - -- README.md")
            .expect_err("hanging git blame --contents -");
        assert!(
            err.contains("git")
                && (err.contains("blame")
                    || err.contains("contents")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git annotate --contents=- -- README.md")
            .expect_err("hanging git annotate --contents=-");
        assert!(
            err.contains("git")
                && (err.contains("annotate")
                    || err.contains("blame")
                    || err.contains("contents")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // bugreport / diagnose leftovers after notes-remove/blame-contents.
        let err = super::run_local_command("git bugreport").expect_err("hanging git bugreport");
        assert!(
            err.contains("git")
                && (err.contains("bugreport")
                    || err.contains("diagnose")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git diagnose").expect_err("hanging git diagnose");
        assert!(
            err.contains("git")
                && (err.contains("diagnose")
                    || err.contains("bugreport")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // remote show / prune / set-head --auto leftovers after bugreport/diagnose.
        let err = super::run_local_command("git remote show origin")
            .expect_err("hanging git remote show");
        assert!(
            err.contains("git")
                && (err.contains("remote show")
                    || err.contains("remote prune")
                    || err.contains("set-head")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git remote prune origin")
            .expect_err("hanging git remote prune");
        assert!(
            err.contains("git")
                && (err.contains("remote prune")
                    || err.contains("remote show")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git remote set-head origin --auto")
            .expect_err("hanging git remote set-head --auto");
        assert!(
            err.contains("git")
                && (err.contains("set-head")
                    || err.contains("remote show")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // gitk / help --web leftovers after remote-show/prune/set-head-auto.
        let err = super::run_local_command("git gitk").expect_err("hanging git gitk");
        assert!(
            err.contains("git")
                && (err.contains("gitk")
                    || err.contains("gui")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git help --web status")
            .expect_err("hanging git help --web");
        assert!(
            err.contains("git")
                && (err.contains("help --web")
                    || err.contains("help -w")
                    || err.contains("web")
                    || err.contains("browser")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git help -w status")
            .expect_err("hanging git help -w");
        assert!(
            err.contains("git")
                && (err.contains("help -w")
                    || err.contains("help --web")
                    || err.contains("web")
                    || err.contains("browser")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // ls-files --stdin / rev-parse --stdin / grep -O leftovers after gitk/help-web.
        let err = super::run_local_command("git ls-files --stdin")
            .expect_err("hanging git ls-files --stdin");
        assert!(
            err.contains("git")
                && (err.contains("ls-files")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git rev-parse --stdin")
            .expect_err("hanging git rev-parse --stdin");
        assert!(
            err.contains("git")
                && (err.contains("rev-parse")
                    || err.contains("stdin")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git grep -O pattern")
            .expect_err("hanging git grep -O");
        assert!(
            err.contains("git")
                && (err.contains("grep")
                    || err.contains("open-files")
                    || err.contains("pager")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // config edit / notes merge leftovers after ls-files/rev-parse/grep-O.
        let err = super::run_local_command("git config edit")
            .expect_err("hanging git config edit");
        assert!(
            err.contains("git")
                && (err.contains("config edit")
                    || err.contains("config --edit")
                    || err.contains("editor")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git notes merge refs/notes/other")
            .expect_err("hanging git notes merge");
        assert!(
            err.contains("git")
                && (err.contains("notes merge")
                    || err.contains("merge")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // submodule--helper leftover after config-edit/notes-merge.
        let err = super::run_local_command("git submodule--helper update")
            .expect_err("hanging git submodule--helper");
        assert!(
            err.contains("git")
                && (err.contains("submodule--helper")
                    || err.contains("submodule")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // merge-index / merge-one-file leftover after submodule--helper.
        let err = super::run_local_command("git merge-index -a /bin/true")
            .expect_err("hanging git merge-index");
        assert!(
            err.contains("git")
                && (err.contains("merge-index")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git merge-one-file")
            .expect_err("hanging git merge-one-file");
        assert!(
            err.contains("git")
                && (err.contains("merge-one-file")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // merge-file + merge strategy backends leftover after merge-index/merge-one-file.
        let err = super::run_local_command("git merge-file -p a b c")
            .expect_err("hanging git merge-file");
        assert!(
            err.contains("git")
                && (err.contains("merge-file")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git merge-recursive")
            .expect_err("hanging git merge-recursive");
        assert!(
            err.contains("git")
                && (err.contains("merge-recursive")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git merge-octopus")
            .expect_err("hanging git merge-octopus");
        assert!(
            err.contains("git")
                && (err.contains("merge-octopus")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // merge-recursive-ours / merge-recursive-theirs leftover after merge-file/strategy.
        let err = super::run_local_command("git merge-recursive-ours")
            .expect_err("hanging git merge-recursive-ours");
        assert!(
            err.contains("git")
                && (err.contains("merge-recursive-ours")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git merge-recursive-theirs")
            .expect_err("hanging git merge-recursive-theirs");
        assert!(
            err.contains("git")
                && (err.contains("merge-recursive-theirs")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // worktree / replay leftover after merge-recursive-ours/theirs.
        let err = super::run_local_command("git worktree list")
            .expect_err("hanging git worktree");
        assert!(
            err.contains("git")
                && (err.contains("worktree")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git replay --onto main topic~3..topic")
            .expect_err("hanging git replay");
        assert!(
            err.contains("git")
                && (err.contains("replay")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // gc / repack / prune-packed leftover after worktree/replay.
        let err = super::run_local_command("git gc").expect_err("hanging git gc");
        assert!(
            err.contains("git")
                && (err.contains("gc") || err.contains("forever") || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git repack -Ad").expect_err("hanging git repack");
        assert!(
            err.contains("git")
                && (err.contains("repack")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git prune-packed")
            .expect_err("hanging git prune-packed");
        assert!(
            err.contains("git")
                && (err.contains("prune-packed")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // prune / fsck / verify-pack leftover after gc/repack/prune-packed.
        let err = super::run_local_command("git prune").expect_err("hanging git prune");
        assert!(
            err.contains("git")
                && (err.contains("prune")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git fsck --full").expect_err("hanging git fsck");
        assert!(
            err.contains("git")
                && (err.contains("fsck")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git verify-pack")
            .expect_err("hanging git verify-pack");
        assert!(
            err.contains("git")
                && (err.contains("verify-pack")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // pack-redundant / fsck-objects / verify-commit / verify-tag leftover after
        // prune/fsck/verify-pack.
        let err = super::run_local_command("git pack-redundant --all")
            .expect_err("hanging git pack-redundant");
        assert!(
            err.contains("git")
                && (err.contains("pack-redundant")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git fsck-objects")
            .expect_err("hanging git fsck-objects");
        assert!(
            err.contains("git")
                && (err.contains("fsck-objects")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git verify-commit HEAD")
            .expect_err("hanging git verify-commit");
        assert!(
            err.contains("git")
                && (err.contains("verify-commit")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git verify-tag v1.0.0")
            .expect_err("hanging git verify-tag");
        assert!(
            err.contains("git")
                && (err.contains("verify-tag")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // pack-refs / update-server-info / scalar leftover after pack-redundant /
        // fsck-objects / verify-commit / verify-tag.
        let err = super::run_local_command("git pack-refs --all --prune")
            .expect_err("hanging git pack-refs");
        assert!(
            err.contains("git")
                && (err.contains("pack-refs")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git update-server-info")
            .expect_err("hanging git update-server-info");
        assert!(
            err.contains("git")
                && (err.contains("update-server-info")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git scalar register")
            .expect_err("hanging git scalar");
        assert!(
            err.contains("git")
                && (err.contains("scalar")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // refs / range-diff / reflog expire|delete leftover after pack-refs /
        // update-server-info / scalar.
        let err = super::run_local_command("git refs migrate --ref-format=reftable")
            .expect_err("hanging git refs");
        assert!(
            err.contains("git")
                && (err.contains("refs")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git range-diff main...feature")
            .expect_err("hanging git range-diff");
        assert!(
            err.contains("git")
                && (err.contains("range-diff")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git reflog expire --expire=all --all")
            .expect_err("hanging git reflog expire");
        assert!(
            err.contains("git")
                && (err.contains("reflog")
                    || err.contains("expire")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git reflog delete HEAD@{1}")
            .expect_err("hanging git reflog delete");
        assert!(
            err.contains("git")
                && (err.contains("reflog")
                    || err.contains("delete")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // commit-graph write / multi-pack-index write|expire|repack leftover after
        // refs/range-diff/reflog expire-delete.
        let err = super::run_local_command("git commit-graph write")
            .expect_err("hanging git commit-graph write");
        assert!(
            err.contains("git")
                && (err.contains("commit-graph")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git multi-pack-index write")
            .expect_err("hanging git multi-pack-index write");
        assert!(
            err.contains("git")
                && (err.contains("multi-pack-index")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git multi-pack-index expire")
            .expect_err("hanging git multi-pack-index expire");
        assert!(
            err.contains("git")
                && (err.contains("multi-pack-index")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git multi-pack-index repack")
            .expect_err("hanging git multi-pack-index repack");
        assert!(
            err.contains("git")
                && (err.contains("multi-pack-index")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // notes prune / shortlog (no revision-range) leftover after
        // commit-graph/multi-pack-index.
        let err = super::run_local_command("git notes prune")
            .expect_err("hanging git notes prune");
        assert!(
            err.contains("git")
                && (err.contains("notes prune")
                    || err.contains("prune")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git shortlog -sn")
            .expect_err("hanging git shortlog without rev");
        assert!(
            err.contains("git")
                && (err.contains("shortlog")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // pull (any form) leftover after notes-prune/shortlog + clone/fetch/push.
        let err = super::run_local_command("git pull --ff-only")
            .expect_err("hanging git pull --ff-only");
        assert!(
            err.contains("git")
                && (err.contains("pull")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git pull --no-edit origin main")
            .expect_err("hanging git pull --no-edit");
        assert!(
            err.contains("git")
                && (err.contains("pull")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // filter-repo / credential-manager leftovers after pull-network + filter-branch /
        // credential helpers.
        let err = super::run_local_command("git filter-repo --path src/ --invert-paths")
            .expect_err("hanging git filter-repo");
        assert!(
            err.contains("git")
                && (err.contains("filter-repo")
                    || err.contains("credential-manager")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git credential-manager get")
            .expect_err("hanging git credential-manager");
        assert!(
            err.contains("git")
                && (err.contains("filter-repo")
                    || err.contains("credential-manager")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        let err = super::run_local_command("git credential-manager-core erase")
            .expect_err("hanging git credential-manager-core");
        assert!(
            err.contains("git")
                && (err.contains("filter-repo")
                    || err.contains("credential-manager")
                    || err.contains("forever")
                    || err.contains("interactive")),
            "unexpected err: {err}"
        );
        // Finite forms must not trip the interactive reject (may still fail for other reasons).
        if let Err(e) = super::run_local_command("git status") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor"),
                "finite git status should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git commit -m ship") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor"),
                "finite git commit -m should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git merge --no-edit feature") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor"),
                "finite git merge --no-edit should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git tag v1.0.0") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor"),
                "finite lightweight tag should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git remote -v") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("clone")
                    && !e.contains("remote update")
                    && !e.contains("remote show")
                    && !e.contains("remote prune"),
                "finite git remote -v should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git remote show -n origin") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("remote show")
                    && !e.contains("remote prune")
                    && !e.contains("set-head"),
                "finite git remote show -n should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git remote get-url origin") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("remote show")
                    && !e.contains("remote prune"),
                "finite git remote get-url should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git reflog -n 20") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("reflog expire")
                    && !e.contains("reflog delete")
                    && !e.contains("refs")
                    && !e.contains("range-diff"),
                "finite git reflog -n 20 should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git help status") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("help --web")
                    && !e.contains("help -w")
                    && !e.contains("gitk"),
                "finite git help status should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git archive HEAD") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("archive --remote")
                    && !e.contains("backfill"),
                "finite git archive HEAD should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git stage README.md") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("lfs")
                    && !e.contains("subtree")
                    && !e.contains("stage -p"),
                "finite git stage path should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git cat-file -t HEAD") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor")
                    && !e.contains("cat-file --batch"),
                "finite git cat-file -t should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git hash-object Cargo.toml") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor")
                    && !e.contains("hash-object --stdin"),
                "finite git hash-object file should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git update-index --refresh") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor")
                    && !e.contains("update-index --stdin")
                    && !e.contains("index-info"),
                "finite git update-index --refresh should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git checkout-index -a") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("checkout-index --stdin"),
                "finite git checkout-index -a should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git diff-tree HEAD") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("diff-tree --stdin"),
                "finite git diff-tree HEAD should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git for-each-ref") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("for-each-ref --stdin"),
                "finite git for-each-ref should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git commit-graph verify") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("stdin-commits")
                    && !e.contains("commit-graph write"),
                "finite git commit-graph verify should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git multi-pack-index verify") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("stdin-packs"),
                "finite git multi-pack-index verify should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git notes list") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("notes prune"),
                "finite git notes list should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git notes get-ref") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("notes prune"),
                "finite git notes get-ref should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git shortlog -sn HEAD") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("shortlog"),
                "finite git shortlog -sn HEAD should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git sparse-checkout list") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("sparse-checkout set|add --stdin")
                    && !e.contains("sparse-checkout stdin"),
                "finite git sparse-checkout list should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git check-ref-format refs/heads/main") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("check-ref-format --stdin"),
                "finite git check-ref-format refs/heads/main should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git replace -l") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("replace --edit"),
                "finite git replace -l should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git notes add -m x HEAD") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("notes add|append -e"),
                "finite git notes add -m should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git merge-tree --write-tree HEAD HEAD") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("merge-tree --stdin")
                    && !e.contains("merge-tree stdin"),
                "finite git merge-tree --write-tree should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git show-ref") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("show-ref --exclude-existing"),
                "finite git show-ref should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git log -n 1") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("log --stdin"),
                "finite git log -n should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git show HEAD") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("show --stdin"),
                "finite git show HEAD should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git format-patch -1 HEAD") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("format-patch --stdin"),
                "finite git format-patch -1 should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git diff HEAD~1 HEAD") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("diff --stdin"),
                "finite git diff revs should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git name-rev HEAD") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("annotate-stdin")
                    && !e.contains("name-rev --stdin"),
                "finite git name-rev HEAD should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git notes list") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("notes copy --stdin")
                    && !e.contains("notes remove --stdin")
                    && !e.contains("notes merge"),
                "finite git notes list should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git config list") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("config edit")
                    && !e.contains("config --edit"),
                "finite git config list should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git config get user.name") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("config edit")
                    && !e.contains("config --edit"),
                "finite git config get should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git blame HEAD -- README.md") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("blame --contents")
                    && !e.contains("--contents -"),
                "finite git blame path should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git annotate README.md") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("annotate --contents")
                    && !e.contains("--contents -"),
                "finite git annotate path should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git check-attr text -- Cargo.toml") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor")
                    && !e.contains("check-attr --stdin"),
                "finite git check-attr path should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git check-ignore Cargo.toml") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor")
                    && !e.contains("check-ignore --stdin"),
                "finite git check-ignore path should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git apply --cached /tmp/does-not-exist.patch") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor"),
                "finite git apply --cached path should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git apply /tmp/does-not-exist.patch") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor"),
                "finite git apply path should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git commit-tree HEAD^{tree} -m ship") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor")
                    && !e.contains("commit-tree"),
                "finite git commit-tree -m should not hit interactive reject: {e}"
            );
        }
        if let Err(e) = super::run_local_command("git rev-list HEAD") {
            assert!(
                !e.contains("interactive `git")
                    && !e.contains("hunk menus")
                    && !e.contains("editor")
                    && !e.contains("rev-list --stdin"),
                "finite git rev-list HEAD should not hit interactive reject: {e}"
            );
        }
    }

    #[test]
    fn wait_child_wall_timeout_kills_sleeper() {
        use std::process::{Command, Stdio};
        use std::time::Duration;
        let child = Command::new("python3")
            .args(["-c", "import time; time.sleep(30)"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("spawn sleeper");
        let err = super::wait_child_interruptible(child, Some(Duration::from_millis(400)))
            .expect_err("wall timeout");
        assert!(err.contains("timed out"), "unexpected err: {err}");
    }

    #[test]
    fn wait_child_no_wall_finishes_quick() {
        use std::process::{Command, Stdio};
        let child = Command::new("python3")
            .args(["-c", "print('ok')"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("spawn quick");
        let out = super::wait_child_interruptible(child, None).expect("no wall");
        assert!(out.status.success());
        assert!(String::from_utf8_lossy(&out.stdout).contains("ok"));
    }
}
