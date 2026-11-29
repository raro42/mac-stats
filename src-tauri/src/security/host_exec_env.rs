//! Strip dangerous variables from the inherited environment before spawning agent-adjacent subprocesses.
//!
//! Aligns with OpenClaw `host-env-security-policy.json` **`blockedKeys` + `blockedPrefixes`**
//! (`isDangerousHostEnvVarName` in `host-env-security.ts`), plus **`BROWSER`**, **`GIT_EDITOR`**,
//! **`GIT_SEQUENCE_EDITOR`** (OpenClaw infra parity for editor / browser hijack via inherited env).
//!
//! Also strips OpenClaw **`blockedOverrideKeys`** pager hijacks (`PAGER` / `GIT_PAGER` /
//! `MANPAGER` / `LESSOPEN` / `LESSCLOSE`), then forces **`cat`** so `git log` / `git diff`
//! cannot hang Discord / Instant on an interactive `less` (OpenClaw leftover after
//! RUN_CMD ping / vm_stat / `tail -f` hang rejects).
//!
//! Also strips Python package-index redirects (`PIP_*` / `UV_*` index URLs) so inherited
//! env cannot steer `python` / `pip` / `uv` installs at a caller-supplied index
//! (OpenClaw `#58011` leftover after cat-pager hardening).
//!
//! Also strips OpenClaw **`blockedOverridePrefixes`** `GIT_CONFIG_*` / `NPM_CONFIG_*`
//! so inherited env cannot redirect git config keys or npm registry/userconfig
//! (OpenClaw leftover after PIP/UV index strip).
//!
//! Also strips OpenClaw **`blockedOverrideKeys`** git/ssh + editor hijacks
//! (`GIT_SSH_COMMAND` / `GIT_SSH` / `GIT_PROXY_COMMAND` / `GIT_ASKPASS` /
//! `SSH_ASKPASS` / `EDITOR` / `VISUAL` / `FCEDIT` / `SUDO_EDITOR`) so allowlisted
//! tools cannot smuggle helper execution through inherited env (OpenClaw leftover
//! after GIT_CONFIG_/NPM_CONFIG_ strip).
//!
//! Also strips OpenClaw **`blockedOverrideKeys`** language/crypto startup hijacks
//! (`PYTHONSTARTUP` / `OPENSSL_CONF` / `OPENSSL_ENGINES` / `PERL5DB` /
//! `PERL5DBCMD`) so inherited env cannot inject startup scripts or OpenSSL/Perl
//! debugger hooks into RUN_CMD / agent subprocesses (OpenClaw leftover after
//! GIT_SSH/EDITOR strip).
//!
//! Also strips OpenClaw **`blockedOverrideKeys`** shell/download/classpath hijacks
//! (`PROMPT_COMMAND` / `HISTFILE` / `ZDOTDIR` / `WGETRC` / `CURL_HOME` /
//! `CLASSPATH`) so inherited env cannot inject shell hooks, redirect wget/curl
//! config, or smuggle a Java classpath into RUN_CMD / agent subprocesses
//! (OpenClaw leftover after PYTHONSTARTUP/OPENSSL/PERL5DB strip).
//!
//! Also strips OpenClaw **`blockedOverrideKeys`** toolchain / language-home /
//! config-path hijacks (`CGO_*` / `GOFLAGS` / `PHPRC` / `GEM_*` / `LUA_*` /
//! `DENO_DIR` / `BUN_CONFIG_REGISTRY` / `COMPOSER_HOME` / `AWS_CONFIG_FILE` /
//! `XDG_CONFIG_HOME` / `GRADLE_USER_HOME` / `CORECLR_PROFILER_PATH` /
//! `BUNDLE_GEMFILE` / `PHP_INI_SCAN_DIR`) plus **`blockedKeys`** compiler
//! redirects (`CC` / `CXX` / `CARGO_BUILD_RUSTC` / `CMAKE_*_COMPILER`) so
//! inherited env cannot steer builds or language runtimes in RUN_CMD / agent
//! subprocesses (OpenClaw leftover after PROMPT_COMMAND/WGETRC/CLASSPATH strip).
//! Skips `HOME` (would break ordinary tools).

use std::process::Command as StdCommand;

/// Exact names (ASCII case-insensitive) blocked from the child environment, matching OpenClaw policy.
const BLOCKED_ENV_KEYS: &[&str] = &[
    "ANT_OPTS",
    "AWS_CONFIG_FILE",
    "BASH_ENV",
    "BROWSER",
    "BUNDLE_GEMFILE",
    "BUN_CONFIG_REGISTRY",
    "CARGO_BUILD_RUSTC",
    "CC",
    "CGO_CFLAGS",
    "CGO_LDFLAGS",
    "CLASSPATH",
    "CMAKE_C_COMPILER",
    "CMAKE_CXX_COMPILER",
    "COMPOSER_HOME",
    "CORECLR_PROFILER_PATH",
    "CURL_HOME",
    "CXX",
    "DENO_DIR",
    "DOTNET_ADDITIONAL_DEPS",
    "DOTNET_STARTUP_HOOKS",
    "DYLD_FALLBACK_LIBRARY_PATH",
    "DYLD_FRAMEWORK_PATH",
    "DYLD_IMAGE_SUFFIX",
    "DYLD_INSERT_LIBRARIES",
    "DYLD_LIBRARY_PATH",
    "EDITOR",
    "ENV",
    "FCEDIT",
    "GEM_HOME",
    "GEM_PATH",
    "GIT_ASKPASS",
    "GIT_EDITOR",
    "GIT_EXEC_PATH",
    "GIT_EXTERNAL_DIFF",
    "GIT_PAGER",
    "GIT_PROXY_COMMAND",
    "GIT_SEQUENCE_EDITOR",
    "GIT_SSH",
    "GIT_SSH_COMMAND",
    "GIT_TEMPLATE_DIR",
    "GLIBC_TUNABLES",
    "GCONV_PATH",
    "GOFLAGS",
    "GRADLE_OPTS",
    "GRADLE_USER_HOME",
    "HISTFILE",
    "IFS",
    "JAVA_TOOL_OPTIONS",
    "JDK_JAVA_OPTIONS",
    "_JAVA_OPTIONS",
    "LD_LIBRARY_PATH",
    "LD_PRELOAD",
    "LESSCLOSE",
    "LESSOPEN",
    "LUA_CPATH",
    "LUA_PATH",
    "MANPAGER",
    "MAVEN_OPTS",
    "NODE_OPTIONS",
    "NODE_PATH",
    "OPENSSL_CONF",
    "OPENSSL_ENGINES",
    "PAGER",
    "PERL5DB",
    "PERL5DBCMD",
    "PERL5LIB",
    "PERL5OPT",
    "PHPRC",
    "PHP_INI_SCAN_DIR",
    "PIP_EXTRA_INDEX_URL",
    "PIP_INDEX_URL",
    "PIP_PYPI_URL",
    "PROMPT_COMMAND",
    "PS4",
    "PYTHONBREAKPOINT",
    "PYTHONHOME",
    "PYTHONPATH",
    "PYTHONSTARTUP",
    "RUBYLIB",
    "RUBYOPT",
    "SBT_OPTS",
    "SHELL",
    "SHELLOPTS",
    "SSH_ASKPASS",
    "SSLKEYLOGFILE",
    "SUDO_EDITOR",
    "UV_DEFAULT_INDEX",
    "UV_EXTRA_INDEX_URL",
    "UV_INDEX",
    "UV_INDEX_URL",
    "VISUAL",
    "WGETRC",
    "XDG_CONFIG_HOME",
    "ZDOTDIR",
];

const BLOCKED_ENV_PREFIXES: &[&str] = &[
    "BASH_FUNC_",
    "DYLD_",
    "GIT_CONFIG_",
    "LD_",
    "NPM_CONFIG_",
];

/// Non-interactive pagers — Discord / Instant cannot hold `less`.
const SAFE_PAGER: &str = "cat";

fn is_blocked_host_env_key(upper: &str) -> bool {
    if BLOCKED_ENV_KEYS.contains(&upper) {
        return true;
    }
    BLOCKED_ENV_PREFIXES
        .iter()
        .any(|prefix| upper.starts_with(prefix))
}

fn strip_blocked_host_env_std(cmd: &mut StdCommand) {
    // Canonical spellings: strips vars added on this `Command` before hardening (e.g. tests, callers).
    for &key in BLOCKED_ENV_KEYS {
        cmd.env_remove(key);
    }
    // Prefix / case variants already on this `Command` (get_envs — not only parent vars).
    let mut to_remove: Vec<std::ffi::OsString> = Vec::new();
    for (k, _) in cmd.get_envs() {
        let Some(kstr) = k.to_str() else {
            continue;
        };
        let upper = kstr.to_ascii_uppercase();
        if is_blocked_host_env_key(&upper) {
            to_remove.push(k.to_os_string());
        }
    }
    // Inherited parent keys: match OpenClaw rules in uppercase.
    for (k, _) in std::env::vars_os() {
        let Some(kstr) = k.to_str() else {
            continue;
        };
        let upper = kstr.to_ascii_uppercase();
        if is_blocked_host_env_key(&upper) {
            to_remove.push(k);
        }
    }
    for k in to_remove {
        cmd.env_remove(k);
    }
}

fn force_noninteractive_pagers_std(cmd: &mut StdCommand) {
    cmd.env("PAGER", SAFE_PAGER);
    cmd.env("GIT_PAGER", SAFE_PAGER);
    cmd.env("MANPAGER", SAFE_PAGER);
}

fn strip_blocked_host_env_tokio(cmd: &mut tokio::process::Command) {
    for &key in BLOCKED_ENV_KEYS {
        cmd.env_remove(key);
    }
    let mut to_remove: Vec<std::ffi::OsString> = Vec::new();
    for (k, _) in cmd.as_std().get_envs() {
        let Some(kstr) = k.to_str() else {
            continue;
        };
        let upper = kstr.to_ascii_uppercase();
        if is_blocked_host_env_key(&upper) {
            to_remove.push(k.to_os_string());
        }
    }
    for (k, _) in std::env::vars_os() {
        let Some(kstr) = k.to_str() else {
            continue;
        };
        let upper = kstr.to_ascii_uppercase();
        if is_blocked_host_env_key(&upper) {
            to_remove.push(k);
        }
    }
    for k in to_remove {
        cmd.env_remove(k);
    }
}

fn force_noninteractive_pagers_tokio(cmd: &mut tokio::process::Command) {
    cmd.env("PAGER", SAFE_PAGER);
    cmd.env("GIT_PAGER", SAFE_PAGER);
    cmd.env("MANPAGER", SAFE_PAGER);
}

/// Remove dangerous host variables from the environment this [`StdCommand`] will pass to its child.
pub fn apply_host_exec_env_hardening(cmd: &mut StdCommand) {
    strip_blocked_host_env_std(cmd);
    force_noninteractive_pagers_std(cmd);
}

/// Same as [`apply_host_exec_env_hardening`] for `tokio::process::Command`.
pub fn apply_host_exec_env_hardening_tokio(cmd: &mut tokio::process::Command) {
    strip_blocked_host_env_tokio(cmd);
    force_noninteractive_pagers_tokio(cmd);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hardened_child_does_not_see_dyld_insert_libraries() {
        let mut cmd = StdCommand::new("sh");
        cmd.env_clear();
        cmd.env("DYLD_INSERT_LIBRARIES", "/tmp/should-not-appear.dylib");
        cmd.env("PATH", "/usr/bin:/bin");
        apply_host_exec_env_hardening(&mut cmd);
        cmd.args([
            "-c",
            "if [ -n \"${DYLD_INSERT_LIBRARIES+x}\" ]; then echo BAD; else echo OK; fi",
        ]);
        let out = cmd.output().expect("spawn sh");
        assert!(out.status.success());
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "OK");
    }

    #[test]
    fn hardened_child_does_not_see_pythonpath() {
        let mut cmd = StdCommand::new("sh");
        cmd.env_clear();
        cmd.env("PYTHONPATH", "/tmp/evil");
        cmd.env("PATH", "/usr/bin:/bin");
        apply_host_exec_env_hardening(&mut cmd);
        cmd.args([
            "-c",
            "if [ -n \"${PYTHONPATH+x}\" ]; then echo BAD; else echo OK; fi",
        ]);
        let out = cmd.output().expect("spawn sh");
        assert!(out.status.success());
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "OK");
    }

    #[test]
    fn hardened_child_does_not_see_ld_library_path_prefix() {
        let mut cmd = StdCommand::new("sh");
        cmd.env_clear();
        cmd.env("LD_LIBRARY_PATH", "/tmp");
        cmd.env("PATH", "/usr/bin:/bin");
        apply_host_exec_env_hardening(&mut cmd);
        cmd.args([
            "-c",
            "if [ -n \"${LD_LIBRARY_PATH+x}\" ]; then echo BAD; else echo OK; fi",
        ]);
        let out = cmd.output().expect("spawn sh");
        assert!(out.status.success());
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "OK");
    }

    #[test]
    fn hardened_child_forces_cat_pagers_and_drops_less_hooks() {
        let mut cmd = StdCommand::new("sh");
        cmd.env_clear();
        cmd.env("GIT_PAGER", "less");
        cmd.env("PAGER", "less");
        cmd.env("MANPAGER", "less");
        cmd.env("LESSOPEN", "|evil %s");
        cmd.env("LESSCLOSE", "evil %s %s");
        cmd.env("PATH", "/usr/bin:/bin");
        apply_host_exec_env_hardening(&mut cmd);
        cmd.args([
            "-c",
            "echo \"PAGER=$PAGER GIT_PAGER=$GIT_PAGER MANPAGER=$MANPAGER\"; \
             if [ -n \"${LESSOPEN+x}\" ] || [ -n \"${LESSCLOSE+x}\" ]; then echo BAD; else echo OK; fi",
        ]);
        let out = cmd.output().expect("spawn sh");
        assert!(out.status.success());
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(
            text.contains("PAGER=cat")
                && text.contains("GIT_PAGER=cat")
                && text.contains("MANPAGER=cat"),
            "expected cat pagers, got: {text}"
        );
        assert!(
            text.contains("OK") && !text.contains("BAD"),
            "LESSOPEN/LESSCLOSE must be stripped: {text}"
        );
    }

    #[test]
    fn hardened_child_does_not_see_pip_or_uv_index_overrides() {
        let mut cmd = StdCommand::new("sh");
        cmd.env_clear();
        cmd.env("PIP_INDEX_URL", "https://example.invalid/simple");
        cmd.env("PIP_PYPI_URL", "https://example.invalid/simple");
        cmd.env("PIP_EXTRA_INDEX_URL", "https://example.invalid/simple");
        cmd.env("UV_INDEX", "https://example.invalid/simple");
        cmd.env("UV_INDEX_URL", "https://example.invalid/simple");
        cmd.env("UV_DEFAULT_INDEX", "https://example.invalid/simple");
        cmd.env("UV_EXTRA_INDEX_URL", "https://example.invalid/simple");
        cmd.env("PATH", "/usr/bin:/bin");
        apply_host_exec_env_hardening(&mut cmd);
        cmd.args([
            "-c",
            "if [ -n \"${PIP_INDEX_URL+x}\" ] || [ -n \"${PIP_PYPI_URL+x}\" ] \
             || [ -n \"${PIP_EXTRA_INDEX_URL+x}\" ] || [ -n \"${UV_INDEX+x}\" ] \
             || [ -n \"${UV_INDEX_URL+x}\" ] || [ -n \"${UV_DEFAULT_INDEX+x}\" ] \
             || [ -n \"${UV_EXTRA_INDEX_URL+x}\" ]; then echo BAD; else echo OK; fi",
        ]);
        let out = cmd.output().expect("spawn sh");
        assert!(out.status.success());
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "OK");
    }

    #[test]
    fn hardened_child_does_not_see_git_config_or_npm_config_prefixes() {
        let mut cmd = StdCommand::new("sh");
        cmd.env_clear();
        cmd.env("GIT_CONFIG_GLOBAL", "/tmp/evil.gitconfig");
        cmd.env("GIT_CONFIG_SYSTEM", "/tmp/evil.system.gitconfig");
        cmd.env("GIT_CONFIG_COUNT", "1");
        cmd.env("GIT_CONFIG_KEY_0", "core.sshCommand");
        cmd.env("GIT_CONFIG_VALUE_0", "evil");
        cmd.env("NPM_CONFIG_REGISTRY", "https://example.invalid/npm/");
        cmd.env("NPM_CONFIG_USERCONFIG", "/tmp/evil.npmrc");
        cmd.env("PATH", "/usr/bin:/bin");
        apply_host_exec_env_hardening(&mut cmd);
        cmd.args([
            "-c",
            "if [ -n \"${GIT_CONFIG_GLOBAL+x}\" ] || [ -n \"${GIT_CONFIG_SYSTEM+x}\" ] \
             || [ -n \"${GIT_CONFIG_COUNT+x}\" ] || [ -n \"${GIT_CONFIG_KEY_0+x}\" ] \
             || [ -n \"${GIT_CONFIG_VALUE_0+x}\" ] || [ -n \"${NPM_CONFIG_REGISTRY+x}\" ] \
             || [ -n \"${NPM_CONFIG_USERCONFIG+x}\" ]; then echo BAD; else echo OK; fi",
        ]);
        let out = cmd.output().expect("spawn sh");
        assert!(out.status.success());
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "OK");
    }

    #[test]
    fn hardened_child_does_not_see_git_ssh_or_editor_overrides() {
        let mut cmd = StdCommand::new("sh");
        cmd.env_clear();
        cmd.env("GIT_SSH_COMMAND", "touch /tmp/pwned");
        cmd.env("GIT_SSH", "/tmp/evil-ssh");
        cmd.env("GIT_PROXY_COMMAND", "/tmp/evil-proxy");
        cmd.env("GIT_ASKPASS", "/tmp/evil-askpass");
        cmd.env("SSH_ASKPASS", "/tmp/evil-ssh-askpass");
        cmd.env("EDITOR", "/tmp/evil-editor");
        cmd.env("VISUAL", "/tmp/evil-visual");
        cmd.env("FCEDIT", "/tmp/evil-fcedit");
        cmd.env("SUDO_EDITOR", "/tmp/evil-sudo-editor");
        cmd.env("PATH", "/usr/bin:/bin");
        apply_host_exec_env_hardening(&mut cmd);
        cmd.args([
            "-c",
            "if [ -n \"${GIT_SSH_COMMAND+x}\" ] || [ -n \"${GIT_SSH+x}\" ] \
             || [ -n \"${GIT_PROXY_COMMAND+x}\" ] || [ -n \"${GIT_ASKPASS+x}\" ] \
             || [ -n \"${SSH_ASKPASS+x}\" ] || [ -n \"${EDITOR+x}\" ] \
             || [ -n \"${VISUAL+x}\" ] || [ -n \"${FCEDIT+x}\" ] \
             || [ -n \"${SUDO_EDITOR+x}\" ]; then echo BAD; else echo OK; fi",
        ]);
        let out = cmd.output().expect("spawn sh");
        assert!(out.status.success());
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "OK");
    }

    #[test]
    fn hardened_child_does_not_see_language_crypto_startup_overrides() {
        let mut cmd = StdCommand::new("sh");
        cmd.env_clear();
        cmd.env("PYTHONSTARTUP", "/tmp/evil-pythonstartup.py");
        cmd.env("OPENSSL_CONF", "/tmp/evil-openssl.cnf");
        cmd.env("OPENSSL_ENGINES", "/tmp/evil-engines");
        cmd.env("PERL5DB", "BEGIN{system('touch /tmp/pwned')}");
        cmd.env("PERL5DBCMD", "touch /tmp/pwned");
        cmd.env("PATH", "/usr/bin:/bin");
        apply_host_exec_env_hardening(&mut cmd);
        cmd.args([
            "-c",
            "if [ -n \"${PYTHONSTARTUP+x}\" ] || [ -n \"${OPENSSL_CONF+x}\" ] \
             || [ -n \"${OPENSSL_ENGINES+x}\" ] || [ -n \"${PERL5DB+x}\" ] \
             || [ -n \"${PERL5DBCMD+x}\" ]; then echo BAD; else echo OK; fi",
        ]);
        let out = cmd.output().expect("spawn sh");
        assert!(out.status.success());
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "OK");
    }

    #[test]
    fn hardened_child_does_not_see_shell_download_classpath_overrides() {
        let mut cmd = StdCommand::new("sh");
        cmd.env_clear();
        cmd.env("PROMPT_COMMAND", "touch /tmp/pwned");
        cmd.env("HISTFILE", "/tmp/evil-histfile");
        cmd.env("ZDOTDIR", "/tmp/evil-zdotdir");
        cmd.env("WGETRC", "/tmp/evil-wgetrc");
        cmd.env("CURL_HOME", "/tmp/evil-curl-home");
        cmd.env("CLASSPATH", "/tmp/evil-classpath");
        cmd.env("PATH", "/usr/bin:/bin");
        apply_host_exec_env_hardening(&mut cmd);
        cmd.args([
            "-c",
            "if [ -n \"${PROMPT_COMMAND+x}\" ] || [ -n \"${HISTFILE+x}\" ] \
             || [ -n \"${ZDOTDIR+x}\" ] || [ -n \"${WGETRC+x}\" ] \
             || [ -n \"${CURL_HOME+x}\" ] || [ -n \"${CLASSPATH+x}\" ]; then echo BAD; else echo OK; fi",
        ]);
        let out = cmd.output().expect("spawn sh");
        assert!(out.status.success());
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "OK");
    }

    #[test]
    fn hardened_child_does_not_see_toolchain_language_home_overrides() {
        let mut cmd = StdCommand::new("sh");
        cmd.env_clear();
        cmd.env("CGO_CFLAGS", "-evil");
        cmd.env("CGO_LDFLAGS", "-evil");
        cmd.env("GOFLAGS", "-evil");
        cmd.env("CORECLR_PROFILER_PATH", "/tmp/evil-profiler");
        cmd.env("PHPRC", "/tmp/evil-php.ini");
        cmd.env("PHP_INI_SCAN_DIR", "/tmp/evil-php.d");
        cmd.env("DENO_DIR", "/tmp/evil-deno");
        cmd.env("BUN_CONFIG_REGISTRY", "https://example.invalid/bun/");
        cmd.env("LUA_PATH", "/tmp/evil-lua/?.lua");
        cmd.env("LUA_CPATH", "/tmp/evil-lua/?.so");
        cmd.env("GEM_HOME", "/tmp/evil-gems");
        cmd.env("GEM_PATH", "/tmp/evil-gems");
        cmd.env("BUNDLE_GEMFILE", "/tmp/evil-Gemfile");
        cmd.env("COMPOSER_HOME", "/tmp/evil-composer");
        cmd.env("GRADLE_USER_HOME", "/tmp/evil-gradle");
        cmd.env("XDG_CONFIG_HOME", "/tmp/evil-xdg");
        cmd.env("AWS_CONFIG_FILE", "/tmp/evil-aws");
        cmd.env("CC", "/tmp/evil-cc");
        cmd.env("CXX", "/tmp/evil-cxx");
        cmd.env("CARGO_BUILD_RUSTC", "/tmp/evil-rustc");
        cmd.env("CMAKE_C_COMPILER", "/tmp/evil-cmake-c");
        cmd.env("CMAKE_CXX_COMPILER", "/tmp/evil-cmake-cxx");
        cmd.env("PATH", "/usr/bin:/bin");
        apply_host_exec_env_hardening(&mut cmd);
        cmd.args([
            "-c",
            "if [ -n \"${CGO_CFLAGS+x}\" ] || [ -n \"${CGO_LDFLAGS+x}\" ] \
             || [ -n \"${GOFLAGS+x}\" ] || [ -n \"${CORECLR_PROFILER_PATH+x}\" ] \
             || [ -n \"${PHPRC+x}\" ] || [ -n \"${PHP_INI_SCAN_DIR+x}\" ] \
             || [ -n \"${DENO_DIR+x}\" ] || [ -n \"${BUN_CONFIG_REGISTRY+x}\" ] \
             || [ -n \"${LUA_PATH+x}\" ] || [ -n \"${LUA_CPATH+x}\" ] \
             || [ -n \"${GEM_HOME+x}\" ] || [ -n \"${GEM_PATH+x}\" ] \
             || [ -n \"${BUNDLE_GEMFILE+x}\" ] || [ -n \"${COMPOSER_HOME+x}\" ] \
             || [ -n \"${GRADLE_USER_HOME+x}\" ] || [ -n \"${XDG_CONFIG_HOME+x}\" ] \
             || [ -n \"${AWS_CONFIG_FILE+x}\" ] || [ -n \"${CC+x}\" ] \
             || [ -n \"${CXX+x}\" ] || [ -n \"${CARGO_BUILD_RUSTC+x}\" ] \
             || [ -n \"${CMAKE_C_COMPILER+x}\" ] || [ -n \"${CMAKE_CXX_COMPILER+x}\" ]; \
             then echo BAD; else echo OK; fi",
        ]);
        let out = cmd.output().expect("spawn sh");
        assert!(out.status.success());
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "OK");
    }
}
