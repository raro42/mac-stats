//! mac-stats Library
//!
//! A macOS system monitoring application with menu bar integration.
//!
//! ## Architecture
//!
//! The codebase is organized into modules:
//! - `logging`: Structured logging with tracing
//! - `state`: Application state management
//! - `metrics`: System metrics collection (CPU, RAM, Disk, GPU, temperature, frequency)
//! - `config`: Configuration management (paths, build info)
//! - `ffi`: Safe FFI wrappers for IOReport and Objective-C
//! - `ui`: UI components (status bar, windows)
//!
//! ## Main Entry Points
//!
//! - `run()`: Start the application without CPU window
//! - `run_with_cpu_window()`: Start the application with CPU window open

pub mod agents;
mod ai_agent_stack;
mod alerts;
pub mod browser_agent;
pub mod browser_doctor;
pub mod circuit_breaker;
mod commands;
pub mod config;
pub mod discord;
pub mod downloads_organizer;
pub mod events;
pub mod feature_health;
mod ffi;
pub mod keyed_queue;
mod logging;
mod mcp;
mod metrics;
mod monitors;
mod ollama;
mod ollama_queue;
mod operator_task_pressure;
mod perplexity;
mod plugins;
mod prompts;
pub mod redmine;
mod scheduler;
mod search_result_shaping;
pub mod security;
mod session_memory;
mod skills;
mod state;
pub mod task;
mod ui;
mod user_info;

use sysinfo::{Disks, System};

// Re-export logging functions (macros are auto-exported via #[macro_export])
pub use logging::{init_tracing, set_verbosity, sync_debug_log_best_effort};

// IOReport and SMC are macOS-only. Linux skips this block and still runs the agent UI.
#[cfg(target_os = "macos")]
use macsmc::Smc;
#[cfg(target_os = "macos")]
use std::os::raw::c_void;
#[cfg(target_os = "macos")]
use core_foundation::base::{CFTypeRef, TCFType};
#[cfg(target_os = "macos")]
use core_foundation::dictionary::{CFDictionaryRef, CFMutableDictionary, CFMutableDictionaryRef};
#[cfg(target_os = "macos")]
use core_foundation::string::{CFString, CFStringRef};

#[cfg(target_os = "macos")]
#[allow(dead_code)]
#[link(name = "IOReport", kind = "dylib")]
extern "C" {
    fn IOReportCopyAllChannels(a: u64, b: u64) -> CFDictionaryRef;
    fn IOReportCopyChannelsInGroup(
        group: CFStringRef,
        subgroup: CFStringRef,
        want_hierarchical: u64,
        want_sub_groups: u64,
        want_historical: u64,
    ) -> CFDictionaryRef;
    fn IOReportMergeChannels(dest: CFMutableDictionaryRef, src: CFDictionaryRef, nil: CFTypeRef);
    fn IOReportCreateSubscription(
        allocator: CFTypeRef,
        channels: CFMutableDictionaryRef,
        subscription: *mut CFMutableDictionaryRef,
        channel_id: u64,
        options: CFTypeRef,
    ) -> *mut c_void;
    fn IOReportCreateSamples(
        subscription: *const c_void,
        channels: CFMutableDictionaryRef,
        options: CFTypeRef,
    ) -> CFDictionaryRef;
    fn IOReportCreateSamplesDelta(
        start: CFDictionaryRef,
        end: CFDictionaryRef,
        options: CFTypeRef,
    ) -> CFDictionaryRef;
    fn IOReportChannelGetGroup(item: CFDictionaryRef) -> CFStringRef;
    fn IOReportChannelGetSubGroup(item: CFDictionaryRef) -> CFStringRef;
    fn IOReportChannelGetChannelName(item: CFDictionaryRef) -> CFStringRef;
    fn IOReportSimpleGetIntegerValue(item: CFDictionaryRef, index: i32) -> i64;
    fn IOReportChannelGetUnitLabel(item: CFDictionaryRef) -> CFStringRef;
    fn IOReportStateGetCount(item: CFDictionaryRef) -> i32;
    fn IOReportStateGetNameForIndex(item: CFDictionaryRef, index: i32) -> CFStringRef;
    fn IOReportStateGetResidency(item: CFDictionaryRef, index: i32) -> i64;
}

#[cfg(target_os = "macos")]
#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(cf: CFTypeRef);
    fn CFRetain(cf: CFTypeRef) -> CFTypeRef;
}

// IOReport helper functions removed - IOReport operations were too expensive for real-time monitoring
// If needed in the future, these can be re-implemented with proper caching
#[cfg(target_os = "macos")]
use objc2::MainThreadMarker;
use tauri::Manager;

// Use state from state module
use state::*;

// Use metrics from metrics module (only re-export what's needed)

// Re-export for Tauri commands
pub use metrics::{
    force_quit_process, get_app_version, get_changelog, get_cpu_details, get_metrics,
    get_process_details, get_window_decorations, is_homebrew_cask_install, set_window_decorations,
    CpuDetails, SystemMetrics,
};
// Re-export for CLI (e.g. discord run-ollama)
pub use commands::judge::run_judge_if_enabled;
pub use commands::ollama::{
    answer_with_ollama_and_fetch, ensure_ollama_agent_ready_at_startup, with_run_error_boundary,
    OllamaReply, OllamaRequest,
};
pub use commands::ollama_run_error::OllamaRunError;
pub use commands::suspicious_patterns::log_untrusted_suspicious_scan;
pub use commands::untrusted_content::wrap_untrusted_content;

// UI functions are now in ui module
use ui::status_bar::{build_status_text, create_cpu_window};
#[cfg(target_os = "macos")]
use ui::status_bar::{make_attributed_title, setup_status_item};

/// Set frequency logging flag for detailed debugging
pub fn set_frequency_logging(enabled: bool) {
    if let Ok(mut flag) = state::FREQUENCY_LOGGING_ENABLED.lock() {
        *flag = enabled;
        if enabled {
            debug3!("Frequency logging enabled - detailed frequency information will be logged");
        }
    }
}

/// Set power usage logging flag for detailed debugging
pub fn set_power_usage_logging(enabled: bool) {
    if let Ok(mut flag) = state::POWER_USAGE_LOGGING_ENABLED.lock() {
        *flag = enabled;
        if enabled {
            debug3!("Power usage logging enabled - detailed power and battery information will be logged");
        }
    }
}

pub fn run_with_cpu_window() {
    debug3!("Running with -cpu flag: will open CPU window after setup");
    run_internal(true)
}

pub fn run() {
    debug3!(" !! Running without -cpu flag: will not open CPU window at startup");
    run_internal(false)
}

/// Holds `~/.mac-stats/single-instance.lock` open for the process lifetime so `flock(LOCK_EX)`
/// stays acquired until exit (dropping the `File` at end of a short block would release the lock).
#[cfg(unix)]
static SINGLE_INSTANCE_LOCK_FILE: std::sync::OnceLock<std::fs::File> = std::sync::OnceLock::new();

/// LaunchAgent `KeepAlive` retries about every 10s while another instance holds the lock.
/// Emit at most one WARN per interval (stamp file); further collisions stay DEBUG.
#[cfg(unix)]
const SINGLE_INSTANCE_BUSY_WARN_INTERVAL: std::time::Duration =
    std::time::Duration::from_secs(5 * 60);

#[cfg(unix)]
fn should_warn_single_instance_busy(
    stamp_mtime: Option<std::time::SystemTime>,
    now: std::time::SystemTime,
    interval: std::time::Duration,
) -> bool {
    match stamp_mtime {
        None => true,
        Some(mtime) => now
            .duration_since(mtime)
            .map(|age| age >= interval)
            .unwrap_or(true),
    }
}

/// Rate-limit busy-lock WARN across short-lived second launches (stamp beside the flock file).
#[cfg(unix)]
fn log_single_instance_busy(lock_path: &std::path::Path) {
    let stamp_path = lock_path
        .parent()
        .map(|p| p.join("single-instance-busy.stamp"))
        .unwrap_or_else(|| std::path::PathBuf::from("single-instance-busy.stamp"));
    let now = std::time::SystemTime::now();
    let stamp_mtime = std::fs::metadata(&stamp_path)
        .and_then(|m| m.modified())
        .ok();
    let warn = should_warn_single_instance_busy(
        stamp_mtime,
        now,
        SINGLE_INSTANCE_BUSY_WARN_INTERVAL,
    );
    if warn {
        tracing::warn!(
            "mac-stats: another instance is already running (single-instance lock); exiting this launch"
        );
        let epoch = now
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let _ = std::fs::write(&stamp_path, format!("{epoch}\n"));
        eprintln!("mac-stats: already running; exiting this launch.");
    } else {
        tracing::debug!(
            target: "mac_stats::single_instance",
            "another instance is already running (single-instance lock); exiting this launch"
        );
    }
}

fn run_internal(open_cpu_window: bool) {
    // Single-instance guard (fail-fast): prevents concurrent Discord/scheduler/CDP startup that
    // would otherwise cause duplicated local I/O and confusing logs.
    #[cfg(unix)]
    {
        use std::os::unix::io::AsRawFd;

        let lock_path = crate::config::Config::log_file_path()
            .parent()
            .map(|p| p.join("single-instance.lock"))
            .unwrap_or_else(|| std::path::PathBuf::from("single-instance.lock"));

        match std::fs::OpenOptions::new()
            .create(true)
            .truncate(true)
            .read(true)
            .write(true)
            .open(&lock_path)
        {
            Ok(lock_file) => {
                let fd = lock_file.as_raw_fd();
                let res = unsafe { libc::flock(fd, libc::LOCK_EX | libc::LOCK_NB) };
                if res != 0 {
                    log_single_instance_busy(&lock_path);
                    std::process::exit(0);
                }
                match SINGLE_INSTANCE_LOCK_FILE.set(lock_file) {
                    Ok(()) => {
                        tracing::debug!(
                            target: "mac_stats::single_instance",
                            path = %lock_path.display(),
                            "single-instance lock acquired; holding until process exit"
                        );
                    }
                    Err(dup) => {
                        // Extremely rare: run_internal invoked twice in one process; release extra fd.
                        drop(dup);
                        tracing::warn!(
                            target: "mac_stats::single_instance",
                            "single-instance lock file set twice in-process; dropped duplicate handle"
                        );
                    }
                }
            }
            Err(e) => {
                // If we cannot create/take the lock, fall back to legacy behavior rather than crashing.
                // (In this case, concurrent runs are possible, but we avoid taking the entire app down.)
                tracing::warn!(
                    "mac-stats: could not open single-instance lock file at {:?} ({}); continuing without lock",
                    lock_path,
                    e
                );
            }
        };
    }

    // Menu-bar / LaunchAgent: skip macOS crash-restore modal (blocks main thread → no Discord).
    crate::ffi::objc::ignore_macos_persistent_ui_state();

    // SIGINT/SIGTERM/SIGHUP often terminate the process without Tauri emitting `RunEvent::Exit`
    // first. Register a handler so `close_browser_session()` still runs (browser-use-style safety).
    match ctrlc::set_handler(|| {
        // INFO so shutdown survives default -vv filters and hits debug.log before any session locks.
        tracing::info!(
            target: "mac_stats::browser_shutdown",
            "Signal-driven shutdown: invoking close_browser_session (SIGINT/SIGTERM/SIGHUP)"
        );
        crate::logging::sync_debug_log_best_effort();
        crate::browser_agent::close_browser_session();
        crate::logging::sync_debug_log_best_effort();
    }) {
        Ok(()) => {
            tracing::debug!(
                target: "mac_stats::browser_shutdown",
                "Registered signal handler (SIGINT/SIGTERM/SIGHUP) for browser session cleanup"
            );
        }
        Err(e) => {
            tracing::debug!(
                target: "mac_stats::browser_shutdown",
                "Could not register signal handler for browser cleanup: {}",
                e
            );
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            get_cpu_details,
            get_metrics,
            metrics::get_metrics_history,
            get_app_version,
            is_homebrew_cask_install,
            get_window_decorations,
            set_window_decorations,
            metrics::get_ai_agent_enabled,
            metrics::set_ai_agent_enabled,
            metrics::get_agent_judge_enabled,
            metrics::set_agent_judge_enabled,
            metrics::get_agent_judge_on_failure_only,
            metrics::set_agent_judge_on_failure_only,
            metrics::get_ori_lifecycle_enabled,
            metrics::set_ori_lifecycle_enabled,
            metrics::get_having_fun_enabled,
            metrics::set_having_fun_enabled,
            metrics::get_discord_voice_stt_enabled,
            metrics::set_discord_voice_stt_enabled,
            metrics::get_menu_bar_compact,
            metrics::set_menu_bar_compact,
            metrics::get_cpu_window_compact,
            metrics::set_cpu_window_compact,
            metrics::get_cpu_window_ui_state,
            metrics::set_cpu_window_ui_state,
            metrics::take_open_ui_section,
            metrics::get_processes_by_names,
            metrics::get_pinned_process_names,
            metrics::set_pinned_process_names,
            metrics::reset_config_to_monitor_defaults,
            get_process_details,
            force_quit_process,
            get_changelog,
            // Security: only store/delete exposed; never expose get_credential or list_credentials
            commands::security::store_credential,
            commands::security::delete_credential,
            // Monitor commands
            commands::monitors::add_website_monitor,
            commands::monitors::add_mastodon_monitor,
            commands::monitors::check_monitor,
            commands::monitors::list_monitors,
            commands::monitors::list_monitors_with_details,
            commands::monitors::list_monitor_statuses,
            commands::monitors::remove_monitor,
            commands::monitors::get_monitor_details,
            commands::monitors::get_monitor_status,
            commands::monitors::get_monitor_check_history,
            commands::monitors::get_all_monitor_check_histories,
            // Alert commands
            commands::alerts::add_alert,
            commands::alerts::remove_alert,
            commands::alerts::evaluate_alerts,
            commands::alerts::register_telegram_channel,
            commands::alerts::register_slack_channel,
            commands::alerts::register_mastodon_channel,
            commands::alerts::remove_alert_channel,
            commands::alerts::list_alert_channels,
            commands::alerts::get_telegram_settings_status,
            commands::alerts::save_telegram_alert_settings,
            commands::alerts::clear_telegram_alert_settings,
            commands::alerts::get_slack_settings_status,
            commands::alerts::save_slack_alert_settings,
            commands::alerts::clear_slack_alert_settings,
            // Plugin commands
            commands::plugins::add_plugin,
            commands::plugins::remove_plugin,
            commands::plugins::execute_plugin,
            commands::plugins::list_plugins,
            commands::plugins::run_due_plugins,
            // Ollama config commands
            commands::ollama_config::configure_ollama,
            commands::ollama_config::get_ollama_config,
            commands::ollama_config::list_ollama_models_at_endpoint,
            commands::ollama_config::check_ollama_connection,
            commands::ollama_config::ollama_circuit_is_open,
            commands::ollama_config::get_default_ollama_system_prompt,
            // Ollama chat commands
            commands::ollama_chat::ollama_chat,
            // Ollama model management commands
            commands::ollama_models::list_ollama_models,
            commands::ollama_models::list_ollama_models_full,
            commands::ollama_models::get_ollama_version,
            commands::ollama_models::list_ollama_running_models,
            commands::ollama_models::pull_ollama_model,
            commands::ollama_models::delete_ollama_model,
            commands::ollama_models::ollama_embeddings,
            commands::ollama_models::unload_ollama_model,
            commands::ollama_models::load_ollama_model,
            // Ollama JS execution logging commands
            commands::ollama_logging::log_ollama_js_execution,
            commands::ollama_logging::log_ollama_js_check,
            commands::ollama_logging::log_ollama_js_extraction,
            commands::ollama_logging::log_ollama_js_no_blocks,
            commands::ollama_run_error::get_ollama_run_error_metrics,
            commands::ollama_frontend_chat::ollama_chat_with_execution,
            commands::ollama_frontend_chat::ollama_chat_continue_with_result,
            // Perplexity Search
            commands::perplexity::perplexity_search,
            commands::perplexity::is_perplexity_configured,
            commands::brave::is_brave_configured,
            redmine::get_redmine_settings_status,
            commands::reply_helpers::get_mastodon_settings_status,
            mcp::get_mcp_settings_status,
            // Browser / fetch for Ollama
            commands::browser::fetch_page,
            commands::browser::get_browser_settings_status,
            commands::browser::save_browser_settings,
            commands::browser::clear_browser_settings,
            commands::cursor_agent::get_cursor_agent_settings_status,
            commands::cursor_agent::save_cursor_agent_settings,
            commands::cursor_agent::clear_cursor_agent_settings,
            // Discord commands
            commands::discord::configure_discord,
            commands::discord::is_discord_configured,
            commands::discord::is_discord_gateway_ready,
            commands::discord::set_discord_gateway_enabled,
            commands::discord::is_discord_gateway_desired_online,
            // Logging commands
            commands::logging::log_from_js,
            commands::logging::set_chat_verbosity,
            commands::logging::get_debug_log_path,
            commands::logging::read_debug_log,
            commands::logging::open_debug_log,
            // Scheduler UI commands
            commands::scheduler::list_schedules,
            commands::scheduler::get_scheduler_snapshot,
            commands::operator_task_pressure::get_operator_task_pressure_summary,
            commands::scheduler::list_scheduler_delivery_awareness,
            commands::scheduler::add_schedule,
            commands::scheduler::add_schedule_at,
            commands::scheduler::remove_schedule,
            commands::downloads_organizer::read_downloads_organizer_rules,
            commands::downloads_organizer::save_downloads_organizer_rules,
            commands::downloads_organizer::get_downloads_organizer_status,
            commands::downloads_organizer::set_downloads_organizer_settings,
            commands::downloads_organizer::run_downloads_organizer_now,
            commands::skills::list_skills,
            // Window commands (e.g. from chat reserved words)
            commands::window::toggle_cpu_window,
            commands::power::toggle_low_power_mode,
            // Agent commands
            commands::agents::list_agents,
            commands::agents::get_agent_details,
            commands::harness_ops::list_live_sessions,
            commands::harness_ops::read_live_session_messages,
            commands::harness_ops::list_session_files,
            commands::harness_ops::read_session_file,
            commands::harness_ops::read_session_file_messages,
            commands::harness_ops::list_memory_files,
            commands::harness_ops::read_memory_file,
            commands::harness_ops::get_runs_insights,
            commands::harness_ops::get_digest_summary,
            commands::harness_ops::refresh_agent_digest,
            commands::agents::update_agent_skill,
            commands::agents::update_agent_soul,
            commands::agents::update_agent_mood,
            commands::agents::update_agent_config,
            commands::agents::create_agent,
            commands::agents::delete_agent,
            commands::agents::disable_agent,
            commands::agents::enable_agent,
            // Prompt file commands
            commands::agents::list_prompt_files,
            commands::agents::save_prompt_file,
            feature_health::get_feature_health,
            commands::disk_cleanup::get_disk_cleanup_status,
            commands::disk_cleanup::run_disk_cleanup_now,
            commands::disk_cleanup::get_disk_cleanup_scopes,
            commands::disk_cleanup::set_disk_cleanup_scopes,
            commands::disk_cleanup::set_disk_cleanup_soft_delete,
        ])
        .setup(move |app| {
            crate::state::mark_process_start();
            // Write default prompt/agent files if missing (first launch or after update)
            crate::config::Config::ensure_defaults();

            crate::events::register_default_handlers();

            // Kill orphaned headless Chrome processes from previous runs or races (keeps browser usage lean)
            crate::browser_agent::kill_orphaned_browser_processes();

            // Disk cleanup off the main thread — Trash/Downloads/Temp scans can take minutes and
            // previously blocked menu bar + CPU window creation (Tauri setup hangs in collect_aged_files).
            std::thread::spawn(|| {
                let _ = crate::commands::disk_cleanup::run_now("startup");
            });

            // Load persistent monitors on startup
            use crate::commands::monitors;
            if let Err(e) = monitors::load_monitors_internal() {
                tracing::warn!("Failed to load monitors: {}", e);
            }

            // Restore Settings Telegram alert channel from Keychain (token + chat id).
            commands::alerts::restore_persisted_telegram_channel();
            // Restore Settings Slack alert channel from Keychain (webhook URL).
            commands::alerts::restore_persisted_slack_channel();

            // No default WebView in tauri.conf (windows: []). Destroy any stray ones so
            // WebKit GPU ("Graphics and Media") is not kept warm while menu-bar-only.
            for (_label, window) in app.webview_windows() {
                let _ = window.destroy();
            }

            let _ = APP_HANDLE.set(app.handle().clone());

            // Don't create CPU window at startup - create it on demand when clicked
            // This saves CPU by not having the window exist until needed
            debug3!("CPU window will be created on demand when menu bar is clicked");
            debug3!("No WebView at startup - app running in menu bar only");

            // If -cpu flag is set, create the window after a short delay (for testing only)
            // Linux has no menu bar, so the CPU window opens at startup.
            if open_cpu_window || cfg!(not(target_os = "macos")) {
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(1000));
                    debug3!("Opening CPU window (from -cpu flag)");
                    if let Some(app_handle) = APP_HANDLE.get() {
                        let app_handle = app_handle.clone();
                        let _ = app_handle.run_on_main_thread(move || {
                            debug3!("In run_on_main_thread callback for CPU window");
                            if let Some(app_handle) = APP_HANDLE.get() {
                                create_cpu_window(app_handle);
                            }
                        });
                    }
                });
            }

            #[cfg(target_os = "macos")]
            {
            setup_status_item();

            // Set placeholder text immediately (don't call get_metrics() here - it blocks)
            let placeholder_metrics = SystemMetrics {
                cpu: 0.0,
                gpu: 0.0,
                ram: 0.0,
                disk: 0.0,
            };
            let placeholder_text = build_status_text(&placeholder_metrics);
            let initial_attributed = make_attributed_title(&placeholder_text, Some(&placeholder_metrics));
            STATUS_ITEM.with(|cell| {
                if let Some(item) = cell.borrow().as_ref() {
                    let mtm = MainThreadMarker::new().unwrap();
                    if let Some(button) = item.button(mtm) {
                        button.setAttributedTitle(&initial_attributed);
                        debug3!("Initial placeholder menu bar text set");
                    }
                }
            });
            }

            // Welcome message when the app is ready (always printed, regardless of verbosity)
            println!("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
            println!("✨ Welcome to mac-stats v{}! ✨", config::Config::version());
            println!("   Logs: tail -f ~/.mac-stats/debug.log");
            println!();
            println!("We hope this app brings you joy and helps you monitor");
            println!("your Mac's performance effortlessly.");
            println!();
            println!("Application is ready and can be clicked in the menu bar.");
            println!();
            println!("💝 Love this app? Share your happiness with others!");
            println!("   • Star on GitHub: https://github.com/raro42/mac-stats");
            println!("   • Share on Mastodon and spread the word!");
            println!("   • Contributions and feedback are always welcome!");
            println!();
            println!("Happy monitoring! 🚀");
            println!("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

            // Ollama warmup / Discord / scheduler only when AI agent is enabled (opt-in).
            // DMG / Homebrew installs skip install.sh — if local Ollama is already up, enable AI once
            // so the Ollama icon and chat are usable without a Settings hunt (GitHub #11).
            // Also watch config.json so install.sh / hand-edits can enable AI without restart.
            let _ = ai_agent_stack::maybe_auto_enable_ai_from_local_ollama();
            ai_agent_stack::ensure_ai_agent_stack_started();
            if !config::Config::ai_agent_enabled() {
                tracing::info!(
                    target: "mac_stats_startup",
                    "AI agent disabled (aiAgentEnabled=false) — monitor-only mode; Discord/scheduler/Ollama warmup skipped until enabled"
                );
            }
            ai_agent_stack::spawn_config_ai_watcher();

            // Memory hygiene (cheap): drop timeout / lesson-scaffold pollution from memory*.md
            {
                let (files, removed) =
                    commands::session_search::scrub_polluted_memory_files();
                if removed > 0 {
                    tracing::info!(
                        "Memory hygiene at startup: scrubbed {} entr(y/ies) in {} file(s)",
                        removed,
                        files
                    );
                }
            }

            // Watch agent and skills directories so file edits are picked up (emit events for frontend).
            agents::watch::spawn_agents_and_skills_watcher();

            // Subsystem health report (structured probes, logged after short delay for Discord/Ollama).
            feature_health::spawn_startup_feature_health_probe();

            // Periodic operator pressure line when automation is non-trivial (queues, WIP tasks, imminent schedules).
            tauri::async_runtime::spawn(async move {
                let mut tick = tokio::time::interval(std::time::Duration::from_secs(180));
                tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
                loop {
                    tick.tick().await;
                    let summary = crate::operator_task_pressure::build_operator_task_pressure_summary()
                        .await;
                    if summary.is_non_trivial_for_periodic_log() {
                        let line = summary.compact_log_line();
                        tracing::info!(
                            target: "mac_stats::operator_task_pressure",
                            summary = %line,
                            "operator automation pressure snapshot"
                        );
                        crate::logging::sync_debug_log_best_effort();
                    }
                }
            });

            // Run website monitor checks in the background so monitors are checked even when the CPU window
            // is not open. Wakes every 60s and runs checks for any monitor that is due (by its interval).
            std::thread::spawn(|| {
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(60));
                    commands::monitors::run_due_monitor_checks();
                }
            });

            // Run alert evaluation periodically so SiteDown, BatteryLow, TemperatureHigh, CpuHigh
            // etc. can fire without user action. Wakes every 120s and evaluates all alerts against
            // current metrics and monitor statuses.
            std::thread::spawn(|| {
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(120));
                    commands::alerts::run_periodic_alert_evaluation();
                }
            });

            // Downloads organizer: every 120s, run if enabled and hourly/daily schedule is due.
            std::thread::spawn(|| {
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(120));
                    downloads_organizer::run_if_due();
                }
            });

            // Disk cleanup: every 120s, run if the periodic interval (default 24h) is due.
            std::thread::spawn(|| {
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(120));
                    commands::disk_cleanup::run_if_due();
                }
            });

            // For automatic updates, we'll use a simple approach:
            // The background update loop stores updates in MENU_BAR_TEXT
            // We'll process them in the click handler (which works)
            // To get automatic updates without clicking, we can simulate a click programmatically
            // But that's complex. Instead, let's use a simpler approach: process updates
            // directly from a background thread that can access the main thread
            // Actually, the simplest: just rely on click handler for now
            // Users can click to see updates, which is better than nothing

            // Initialize System and Disks in background thread to avoid blocking
            std::thread::spawn(move || {
                debug3!("Background thread: initializing System and Disks");
                // Create System outside the lock to avoid holding it
                let new_system = System::new();
                debug3!("Background thread: System::new() completed");
                // Use try_lock to avoid blocking - if locked, skip initialization
                if let Ok(mut sys) = SYSTEM.try_lock() {
                    if sys.is_none() {
                        *sys = Some(new_system);
                        debug3!("Background thread: System stored");
                    }
                } else {
                    debug3!("Background thread: SYSTEM lock unavailable, skipping");
                }

                // Create Disks outside the lock
                let mut new_disks = Disks::new();
                new_disks.refresh(false);
                debug3!("Background thread: Disks::new() and refresh completed");
                if let Ok(mut disks) = DISKS.try_lock() {
                    if disks.is_none() {
                        *disks = Some(new_disks);
                        debug3!("Background thread: Disks stored");
                    }
                } else {
                    debug3!("Background thread: DISKS lock unavailable, skipping");
                }
                debug3!("Background thread: initialization complete");
            });

            // Menu bar updates will be processed by the click handler
            // The background update loop stores updates in MENU_BAR_TEXT,
            // and the click handler processes them when the menu bar is clicked.
            // This ensures updates happen on the main thread without using
            // the broken run_on_main_thread mechanism.

            // Start update loop in background thread
            std::thread::spawn(move || {
                // Wait longer before first update to let background initialization complete
                std::thread::sleep(std::time::Duration::from_millis(1500));

                // Initialize history buffer (load ~/.mac-stats/history.json when present)
                if let Ok(mut history) = METRICS_HISTORY.try_lock() {
                    let loaded = metrics::history::HistoryBuffer::load_from_disk().unwrap_or_else(
                        |e| {
                            debug3!("Metrics history load failed ({}), starting empty", e);
                            metrics::history::HistoryBuffer::new()
                        },
                    );
                    let n = loaded.total_points();
                    *history = Some(loaded);
                    debug3!(
                        "Metrics history buffer ready ({} points across tiers, capacity: 26 KB)",
                        n
                    );
                } else {
                    debug3!("Warning: Could not initialize metrics history buffer - lock contention at startup");
                }

                // CRITICAL: Keep SMC connection alive in background thread (reuse for efficiency)
                // SMC connection is not Sync, so we keep it thread-local
                #[cfg(target_os = "macos")]
                let mut smc_connection: Option<Smc> = None;
                #[cfg(target_os = "macos")]
                let mut smc_temperature_reader =
                    metrics::smc_temperature::SmcTemperatureReader::default();

                loop {
                    // Focused CPU window: ~2s. Menu-bar only: ~5s.
                    // A leftover #14 ratchet slept 600s here and starved both the
                    // menu bar and get_cpu_details (which reads SYSTEM without refresh).
                    // Focused → full expensive metrics (~2s). On-screen unfocused →
                    // keep Power warm only (do not tear IOReport on blur — that left
                    // the strip on "None yet"). Closed → menu-bar cadence (~5s).
                    #[cfg(target_os = "macos")]
                    let cpu_window_focused = crate::state::cpu_window_active_for_metrics();
                    #[cfg(target_os = "macos")]
                    let cpu_window_on_screen = crate::state::cpu_window_is_visible();
                    #[cfg(target_os = "macos")]
                    let cpu_window_visible = cpu_window_focused;
                    #[cfg(not(target_os = "macos"))]
                    let cpu_window_focused = false;
                    #[cfg(not(target_os = "macos"))]
                    let cpu_window_on_screen = false;
                    #[cfg(not(target_os = "macos"))]
                    let cpu_window_visible = false;

                    debug3!("Update loop: getting metrics...");
                    let metrics = get_metrics();

                    // CRITICAL: Only update menu bar if metrics are valid
                    // Invalid metrics (all zeros) can occur during initialization or when locks are held
                    // In that case, skip this update and wait for the next cycle
                    if !metrics.is_valid() {
                        debug3!("Skipping menu bar update: invalid metrics (CPU={}%, GPU={}%, RAM={}%, DISK={}%)",
                            metrics.cpu, metrics.gpu, metrics.ram, metrics.disk);
                        let sleep_secs: u64 = if cpu_window_visible { 2 } else { 5 };
                        std::thread::sleep(std::time::Duration::from_secs(sleep_secs));
                        continue;
                    }

                    let mut text = build_status_text(&metrics);
                    if config::Config::ai_agent_enabled()
                        && ollama::ollama_http_circuit_is_open_for_menu()
                    {
                        text.push_str("\nOllama ✕");
                    }
                    // Monitor cues: red Mon ✕ when any check is down.
                    {
                        let statuses = commands::monitors::get_monitor_statuses_snapshot();
                        let any_monitor_down = statuses.iter().any(|(_, st)| !st.is_up);
                        if any_monitor_down {
                            text.push_str("\nMon ✕");
                        }
                    }
                    // Soft yellow / amber / red Heat cue when thermal pressure is
                    // Fair, Serious, or Critical (power-strip Heat parity).
                    match crate::ffi::objc::read_process_thermal_state() {
                        Some("Fair") | Some("Serious") | Some("Critical") => {
                            text.push_str("\nHeat")
                        }
                        _ => {}
                    }
                    // Green LPM cue when Apple Low Power Mode is on (power-strip parity).
                    if crate::ffi::objc::read_process_low_power_mode() {
                        text.push_str("\nLPM");
                    }

                    // Store update in static variable
                    if let Ok(mut pending) = MENU_BAR_TEXT.lock() {
                        *pending = Some(text);
                        debug3!("Menu bar update stored: CPU={}%, GPU={}%, RAM={}%, DISK={}%",
                            metrics.cpu, metrics.gpu, metrics.ram, metrics.disk);
                    }
                    if let Ok(mut pending_metrics) = MENU_BAR_METRICS.lock() {
                        *pending_metrics = Some(metrics.clone());
                    }

                    // Add to history buffer (always collect basic metrics when available)
                    // We'll enhance with temperature/frequency when CPU window is visible
                    let history_point = metrics::history::MetricPoint::from_metrics(
                        metrics.cpu,
                        metrics.gpu,
                        metrics.ram,
                        metrics.disk,
                        0.0,  // temperature (will be updated below if CPU window visible)
                        0.0,  // frequency (will be updated below if CPU window visible)
                        0.0,  // p_core_frequency
                        0.0,  // e_core_frequency
                        0.0,  // cpu_power
                        0.0,  // gpu_power
                        -1.0, // battery_level
                    );

                    // Store for later enhancement with CPU details
                    let mut final_history_point = history_point;

                    // Temp/freq: focused only (#14). Power/battery: any on-screen window
                    // so blur does not leave the Power strip on "None yet".
                    #[cfg(target_os = "macos")]
                    let should_read_temp = cpu_window_focused;
                    #[cfg(target_os = "macos")]
                    let should_warm_power = cpu_window_on_screen;

                    #[cfg(target_os = "macos")]
                    if should_read_temp || should_warm_power {
                        // Focused: full SMC / freq / power. On-screen unfocused: power only.
                        // Reuse SMC connection if available, otherwise create new one
                        if should_read_temp && smc_connection.is_none() {
                            match Smc::connect() {
                                Ok(smc) => {
                                    smc_connection = Some(smc);
                                    debug3!("SMC connection established in background thread");
                                },
                                Err(e) => {
                                    debug3!("Failed to connect to SMC: {:?}", e);
                                    // Will retry on next iteration
                                }
                            }
                        }

                        // CRITICAL: Create IOReport subscription for frequency reading (once, when focused)
                        // This is expensive to create, so we keep it alive and reuse it
                        // Implementation follows exelban/stats approach: use IOReport API directly
                        // Skip on unfocused warm-power ticks (#14).
                        if should_read_temp {
                        if let Ok(mut sub) = IOREPORT_SUBSCRIPTION.try_lock() {
                            if sub.is_none() {
                                // Create IOReport subscription for CPU frequency channels
                                // Group: "CPU Stats", SubGroup: "CPU Core Performance States"
                                unsafe {
                                    // Create CFString objects for group and subgroup
                                    let group_cf = CFString::from_static_string("CPU Stats");
                                    let subgroup_cf = CFString::from_static_string("CPU Core Performance States");

                                    // Get channels in the CPU Performance States group
                                    let channels_dict = IOReportCopyChannelsInGroup(
                                        group_cf.as_concrete_TypeRef(),
                                        subgroup_cf.as_concrete_TypeRef(),
                                        0, // want_hierarchical
                                        0, // want_sub_groups
                                        0, // want_historical
                                    );

                                    if !channels_dict.is_null() {
                                        // CRITICAL: Retain channels_dict before storing (Create/Copy rule)
                                        CFRetain(channels_dict as CFTypeRef);
                                        // Store original channels_dict for iterating channel structure
                                        if let Ok(mut orig_channels_storage) = IOREPORT_ORIGINAL_CHANNELS.try_lock() {
                                            // Release old one if it exists
                                            if let Some(old_dict_usize) = orig_channels_storage.take() {
                                                let old_dict = old_dict_usize as CFDictionaryRef;
                                                if !old_dict.is_null() {
                                                    CFRelease(old_dict as CFTypeRef);
                                                }
                                            }
                                            *orig_channels_storage = Some(channels_dict as usize);
                                        } else {
                                            // Lock failed, release the retained dict
                                            CFRelease(channels_dict as CFTypeRef);
                                        }

                                        // Create mutable dictionary for subscription
                                        // We need to merge the channels into a mutable dictionary
                                        // For IOReport, we use CFString keys and CFType values
                                        use core_foundation::base::CFType;
                                        let channels_mut: CFMutableDictionary<CFString, CFType> = CFMutableDictionary::new();

                                        // Merge channels into our mutable dictionary
                                        IOReportMergeChannels(
                                            channels_mut.as_concrete_TypeRef(),
                                            channels_dict,
                                            std::ptr::null(),
                                        );

                                        // Create subscription
                                        // IOReportCreateSubscription returns the subscription handle as *mut c_void
                                        // and also fills in subscription_dict with channel information
                                        let mut subscription_dict: CFMutableDictionaryRef = std::ptr::null_mut();

                                        let subscription_ptr = IOReportCreateSubscription(
                                            std::ptr::null(), // allocator
                                            channels_mut.as_concrete_TypeRef(),
                                            &mut subscription_dict,
                                            0, // channel_id
                                            std::ptr::null(), // options
                                        );

                                        // The subscription handle is the return value, not the dictionary
                                        if !subscription_ptr.is_null() {
                                            *sub = Some(subscription_ptr as usize);

                                            // CRITICAL: Retain subscription_dict before storing
                                            if !subscription_dict.is_null() {
                                                CFRetain(subscription_dict as CFTypeRef);
                                                // Store subscription_dict (contains channel structure we can iterate)
                                                if let Ok(mut sub_dict_storage) = IOREPORT_SUBSCRIPTION_DICT.try_lock() {
                                                    // Release old one if it exists
                                                    if let Some(old_dict_usize) = sub_dict_storage.take() {
                                                        let old_dict = old_dict_usize as CFMutableDictionaryRef;
                                                        if !old_dict.is_null() {
                                                            CFRelease(old_dict as CFTypeRef);
                                                        }
                                                    }
                                                    *sub_dict_storage = Some(subscription_dict as usize);
                                                } else {
                                                    // Lock failed, release the retained dict
                                                    CFRelease(subscription_dict as CFTypeRef);
                                                }
                                            }

                                            // Store channels dictionary for sampling (needed for IOReportCreateSamples)
                                            // CRITICAL: Retain the dictionary to avoid use-after-free crashes
                                            CFRetain(channels_mut.as_concrete_TypeRef() as CFTypeRef);
                                            if let Ok(mut channels_storage) = IOREPORT_CHANNELS.try_lock() {
                                                // Release old one if it exists
                                                if let Some(old_ptr) = channels_storage.take() {
                                                    CFRelease(old_ptr as CFTypeRef);
                                                }
                                                *channels_storage = Some(channels_mut.as_concrete_TypeRef() as usize);
                                            } else {
                                                // Lock failed, release the retained dict
                                                CFRelease(channels_mut.as_concrete_TypeRef() as CFTypeRef);
                                            }

                                            debug3!("IOReport subscription created successfully for CPU frequency (handle={:p}, dict={:p})", subscription_ptr, subscription_dict);

                                            // OPTIMIZATION Phase 3: Update OnceLock to indicate frequency reading works
                                            // OPTIMIZATION Phase 3: Update OnceLock to indicate frequency reading works
                                            if CAN_READ_FREQUENCY.set(true).is_ok() {
                                                debug3!("CAN_READ_FREQUENCY set to true (IOReport subscription created)");
                                            }
                                        } else {
                                            debug3!("Failed to create IOReport subscription: subscription_ptr is null, subscription_dict={:p}", subscription_dict);
                                        }
                                    } else {
                                        debug3!("No CPU Performance States channels found in IOReport");
                                    }
                                }
                            }
                        }
                        } // end should_read_temp (freq subscription)

                        // CRITICAL: Create IOReport subscription for power reading (once, when
                        // window is on-screen — focused or not). Blur must not tear this down
                        // or the Power strip stays on "None yet".
                        // Power channels are in groups like "CPU Stats" / "CPU Power" or "GPU Stats" / "GPU Power"
                        if let Ok(mut power_sub) = IOREPORT_POWER_SUBSCRIPTION.try_lock() {
                            if power_sub.is_none() {
                                // Try to find power channels - common groups:
                                // "CPU Stats" / "CPU Power" or "CPU Energy"
                                // "GPU Stats" / "GPU Power" or "GPU Energy"
                                unsafe {
                                    // Try multiple power channel combinations
                                    // Power channels vary by Mac model and macOS version
                                    // Based on research: "Energy Model" group is commonly used for power
                                    let mut power_channels_dict: CFDictionaryRef = std::ptr::null_mut();
                                    let mut found_channel_name = String::new();

                                    // Try "Energy Model" group first (common for power metrics)
                                    let energy_model_group_cf = CFString::from_static_string("Energy Model");
                                    let energy_model_dict = IOReportCopyChannelsInGroup(
                                        energy_model_group_cf.as_concrete_TypeRef(),
                                        std::ptr::null(), // NULL subgroup = all subgroups
                                        0, 0, 0,
                                    );
                                    if !energy_model_dict.is_null() {
                                        use core_foundation::dictionary::CFDictionaryGetCount;
                                        let count = CFDictionaryGetCount(energy_model_dict);
                                        if count > 0 {
                                            power_channels_dict = energy_model_dict;
                                            found_channel_name = "Energy Model (all subgroups)".to_string();
                                            debug3!("Found power channels: Energy Model ({} entries)", count);
                                        } else {
                                            CFRelease(energy_model_dict as CFTypeRef);
                                        }
                                    }

                                    // If Energy Model didn't work, try CPU Power
                                    if power_channels_dict.is_null() {
                                        let cpu_group_cf = CFString::from_static_string("CPU Stats");
                                        let cpu_power_subgroup_cf = CFString::from_static_string("CPU Power");
                                        let cpu_channels_dict = IOReportCopyChannelsInGroup(
                                            cpu_group_cf.as_concrete_TypeRef(),
                                            cpu_power_subgroup_cf.as_concrete_TypeRef(),
                                            0, 0, 0,
                                        );
                                        if !cpu_channels_dict.is_null() {
                                            power_channels_dict = cpu_channels_dict;
                                            found_channel_name = "CPU Stats / CPU Power".to_string();
                                            debug3!("Found power channels: CPU Stats / CPU Power");
                                        } else {
                                            // Try CPU Energy
                                            let cpu_energy_subgroup_cf = CFString::from_static_string("CPU Energy");
                                            let cpu_energy_channels_dict = IOReportCopyChannelsInGroup(
                                                cpu_group_cf.as_concrete_TypeRef(),
                                                cpu_energy_subgroup_cf.as_concrete_TypeRef(),
                                                0, 0, 0,
                                            );
                                            if !cpu_energy_channels_dict.is_null() {
                                                power_channels_dict = cpu_energy_channels_dict;
                                                found_channel_name = "CPU Stats / CPU Energy".to_string();
                                                debug3!("Found power channels: CPU Stats / CPU Energy");
                                            } else {
                                                // Try GPU Power
                                                let gpu_group_cf = CFString::from_static_string("GPU Stats");
                                                let gpu_power_subgroup_cf = CFString::from_static_string("GPU Power");
                                                let gpu_channels_dict = IOReportCopyChannelsInGroup(
                                                    gpu_group_cf.as_concrete_TypeRef(),
                                                    gpu_power_subgroup_cf.as_concrete_TypeRef(),
                                                    0, 0, 0,
                                                );
                                                if !gpu_channels_dict.is_null() {
                                                    power_channels_dict = gpu_channels_dict;
                                                    found_channel_name = "GPU Stats / GPU Power".to_string();
                                                    debug3!("Found power channels: GPU Stats / GPU Power");
                                                } else {
                                                    // Try GPU Energy
                                                    let gpu_energy_subgroup_cf = CFString::from_static_string("GPU Energy");
                                                    let gpu_energy_channels_dict = IOReportCopyChannelsInGroup(
                                                        gpu_group_cf.as_concrete_TypeRef(),
                                                        gpu_energy_subgroup_cf.as_concrete_TypeRef(),
                                                        0, 0, 0,
                                                    );
                                                    if !gpu_energy_channels_dict.is_null() {
                                                        power_channels_dict = gpu_energy_channels_dict;
                                                        found_channel_name = "GPU Stats / GPU Energy".to_string();
                                                        debug3!("Found power channels: GPU Stats / GPU Energy");
                                                    } else {
                                                        debug3!("No power channels found - tried: Energy Model, CPU Power, CPU Energy, GPU Power, GPU Energy");
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    if !power_channels_dict.is_null() {
                                        // Check channel count before proceeding
                                        use core_foundation::dictionary::CFDictionaryGetCount;
                                        let channel_count = CFDictionaryGetCount(power_channels_dict);
                                        debug3!("Power channels dictionary has {} entries", channel_count);

                                        if channel_count == 0 {
                                            debug3!("Power channels dictionary is empty - cannot create subscription");
                                            CFRelease(power_channels_dict as CFTypeRef);
                                        } else {
                                            // CRITICAL: Extract actual channels from nested structure
                                            // IOReportCopyChannelsInGroup returns a dict with "IOReportChannels" key
                                            // containing the actual channel dictionaries
                                            use core_foundation::base::CFGetTypeID;
                                            use core_foundation::dictionary::CFDictionaryGetTypeID;
                                            use core_foundation::string::CFStringGetTypeID;

                                            let actual_channels_dict = {
                                                use core_foundation::dictionary::CFDictionaryGetCount;

                                                let keys_count = CFDictionaryGetCount(power_channels_dict);
                                                let mut keys_buf: Vec<*const c_void> = vec![std::ptr::null(); keys_count as usize];
                                                let mut values_buf: Vec<*const c_void> = vec![std::ptr::null(); keys_count as usize];

                                                extern "C" {
                                                    fn CFDictionaryGetKeysAndValues(
                                                        theDict: CFDictionaryRef,
                                                        keys: *mut *const c_void,
                                                        values: *mut *const c_void,
                                                    );
                                                }

                                                CFDictionaryGetKeysAndValues(
                                                    power_channels_dict,
                                                    keys_buf.as_mut_ptr(),
                                                    values_buf.as_mut_ptr(),
                                                );

                                                // Log all keys to understand structure
                                                for i in 0..(keys_count as usize) {
                                                    let key_ref = keys_buf[i] as CFStringRef;
                                                    if !key_ref.is_null() {
                                                        let key_type_id = CFGetTypeID(key_ref as CFTypeRef);
                                                        let string_type_id = CFStringGetTypeID();
                                                        if key_type_id == string_type_id {
                                                            let key_str = CFString::wrap_under_get_rule(key_ref);
                                                            let key_name = key_str.to_string();
                                                            debug3!("Power channels dict key[{}]: '{}'", i, key_name);

                                                            let value_ptr = values_buf[i];
                                                            if !value_ptr.is_null() {
                                                                let value_type_id = CFGetTypeID(value_ptr as CFTypeRef);
                                                                let dict_type_id = CFDictionaryGetTypeID();
                                                                extern "C" {
                                                                    fn CFArrayGetTypeID() -> u64;
                                                                }
                                                                let array_type_id = CFArrayGetTypeID();
                                                                debug3!("  Value type_id={}, dict_type_id={}, array_type_id={}", value_type_id, dict_type_id, array_type_id);

                                                                if value_type_id == dict_type_id {
                                                                    let nested_dict = value_ptr as CFDictionaryRef;
                                                                    let nested_count = CFDictionaryGetCount(nested_dict);
                                                                    debug3!("  Nested dict has {} entries", nested_count);
                                                                } else if value_type_id as u64 == array_type_id {
                                                                    extern "C" {
                                                                        fn CFArrayGetCount(theArray: *const c_void) -> i32;
                                                                    }
                                                                    let array_count = CFArrayGetCount(value_ptr as *const c_void);
                                                                    debug3!("  Nested array has {} entries", array_count);
                                                                    // If this is IOReportChannels array, we need to extract it
                                                                    if key_name == "IOReportChannels" && array_count > 0 {
                                                                        // For arrays, we need to process them differently
                                                                        // The array contains channel dictionaries directly
                                                                        debug3!("  Found IOReportChannels array with {} channels", array_count);
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }

                                                // For Energy Model, IOReportChannels is an array, not a dict
                                                // We need to store the original dict (with IOReportChannels array) for channel name lookup
                                                // IOReportMergeChannels will handle the array structure when creating subscription
                                                debug3!("Using original power channels dict (contains IOReportChannels array)");
                                                CFRetain(power_channels_dict as CFTypeRef);
                                                power_channels_dict
                                            };

                                            // Retain and store original channels dict (the wrapper with IOReportChannels)
                                            // This is needed for channel name lookup during power reading
                                            // The actual_channels_dict is what we'll merge, but we store the wrapper for lookup
                                            CFRetain(power_channels_dict as CFTypeRef);
                                            if let Ok(mut orig_storage) = IOREPORT_POWER_ORIGINAL_CHANNELS.try_lock() {
                                                if let Some(old_dict) = orig_storage.take() {
                                                    CFRelease(old_dict as CFTypeRef);
                                                }
                                                // Store the wrapper dict (contains IOReportChannels array) for name lookup
                                                *orig_storage = Some(power_channels_dict as usize);
                                                debug3!("Stored original power channels dict in IOREPORT_POWER_ORIGINAL_CHANNELS");
                                            } else {
                                                CFRelease(power_channels_dict as CFTypeRef);
                                            }

                                            // Create mutable dictionary for subscription
                                            // CRITICAL: Try using the channels dict directly first, then merge if needed
                                            use core_foundation::base::CFType;
                                            let power_channels_mut: CFMutableDictionary<CFString, CFType> = CFMutableDictionary::new();

                                            debug3!("Merging power channels into mutable dictionary...");
                                            IOReportMergeChannels(
                                                power_channels_mut.as_concrete_TypeRef(),
                                                actual_channels_dict,
                                                std::ptr::null(),
                                            );

                                            // Release the extracted dict after merging (we've copied its contents)
                                            CFRelease(actual_channels_dict as CFTypeRef);

                                            // Check merged dictionary count
                                            use core_foundation::dictionary::CFDictionaryGetCount;
                                            let merged_count = CFDictionaryGetCount(power_channels_mut.as_concrete_TypeRef());
                                            debug3!("Merged power channels dictionary has {} entries", merged_count);

                                            // If merge resulted in 0 entries, try using the original dict directly
                                            // This might work if the structure is already in the correct format
                                            let channels_for_subscription = if merged_count == 0 {
                                                debug3!("Merge resulted in 0 entries, trying to use channels dict directly");
                                                // Retain the actual_channels_dict again since we'll use it directly
                                                CFRetain(actual_channels_dict as CFTypeRef);
                                                actual_channels_dict as CFMutableDictionaryRef
                                            } else {
                                                // Release the extracted channels dict (we've merged it)
                                                CFRelease(actual_channels_dict as CFTypeRef);
                                                power_channels_mut.as_concrete_TypeRef()
                                            };

                                            // Create subscription
                                            let mut power_subscription_dict: CFMutableDictionaryRef = std::ptr::null_mut();
                                            debug3!("Creating IOReport power subscription...");
                                            let power_subscription_ptr = IOReportCreateSubscription(
                                                std::ptr::null(),
                                                channels_for_subscription,
                                                &mut power_subscription_dict,
                                                0,
                                                std::ptr::null(),
                                            );

                                            // If we used the direct dict and subscription failed, release it
                                            if merged_count == 0 && power_subscription_ptr.is_null() {
                                                CFRelease(channels_for_subscription as CFTypeRef);
                                            }

                                            if !power_subscription_ptr.is_null() {
                                                debug3!("IOReport power subscription created successfully!");
                                            *power_sub = Some(power_subscription_ptr as usize);

                                            if !power_subscription_dict.is_null() {
                                                CFRetain(power_subscription_dict as CFTypeRef);
                                                if let Ok(mut sub_dict_storage) = IOREPORT_POWER_SUBSCRIPTION_DICT.try_lock() {
                                                    if let Some(old_dict) = sub_dict_storage.take() {
                                                        CFRelease(old_dict as CFTypeRef);
                                                    }
                                                    *sub_dict_storage = Some(power_subscription_dict as usize);
                                                } else {
                                                    CFRelease(power_subscription_dict as CFTypeRef);
                                                }
                                            }

                                            CFRetain(power_channels_mut.as_concrete_TypeRef() as CFTypeRef);
                                            if let Ok(mut channels_storage) = IOREPORT_POWER_CHANNELS.try_lock() {
                                                if let Some(old_ptr) = channels_storage.take() {
                                                    CFRelease(old_ptr as CFTypeRef);
                                                }
                                                *channels_storage = Some(power_channels_mut.as_concrete_TypeRef() as usize);
                                            } else {
                                                CFRelease(power_channels_mut.as_concrete_TypeRef() as CFTypeRef);
                                            }

                                            debug3!("IOReport power subscription created successfully (handle={:p}, channels={})", power_subscription_ptr, found_channel_name);

                                            if CAN_READ_CPU_POWER.set(true).is_ok() {
                                                debug3!("CAN_READ_CPU_POWER set to true");
                                            }
                                            if CAN_READ_GPU_POWER.set(true).is_ok() {
                                                debug3!("CAN_READ_GPU_POWER set to true");
                                            }
                                            } else {
                                                debug3!("Failed to create IOReport power subscription: subscription_ptr is null");
                                                debug3!("This may indicate the power channels require different handling or permissions");
                                                // Release the retained channels dict since subscription failed
                                                if let Ok(mut orig_storage) = IOREPORT_POWER_ORIGINAL_CHANNELS.try_lock() {
                                                    if let Some(dict) = orig_storage.take() {
                                                        CFRelease(dict as CFTypeRef);
                                                    }
                                                }
                                            }
                                        }
                                    } else {
                                        debug3!("No power channels found in IOReport (tried: CPU Power, CPU Energy, GPU Power, GPU Energy)");
                                        debug3!("Power consumption will show 0.0W - power channels may not be available on this Mac model");
                                    }
                                }
                            }
                        }

                        // Temp + freq samples: focused only (#14). Power warm continues below.
                        if should_read_temp {
                        // CRITICAL: Only read temperature periodically to reduce CPU usage
                        // all_data() iteration is VERY expensive - limit it as much as possible
                        // STEP 3: Temperature reading every 20s to save CPU
                        // Temperature doesn't change rapidly, so 20s is still responsive
                        let should_read_temp_now = if let Ok(mut last) = LAST_TEMP_UPDATE.lock() {
                            let should = last.as_ref()
                                .map(|t| t.elapsed() >= TEMP_READ_INTERVAL)
                                .unwrap_or(true);
                            if should {
                                *last = Some(std::time::Instant::now());
                            }
                            should
                        } else {
                            false
                        };

                        // Only actually read temperature if enough time has passed
                        if should_read_temp_now {
                            // Read temperature using existing connection
                            if let Some(ref mut smc) = smc_connection {
                                let chip_info = metrics::get_chip_info();
                                if let Some(reading) =
                                    smc_temperature_reader.read(smc, &chip_info)
                                {
                                    // Update cache with new temperature and timestamp
                                    if let Ok(mut cache) = TEMP_CACHE.try_lock() {
                                        *cache = Some((
                                            reading.value_celsius,
                                            std::time::Instant::now(),
                                        ));
                                        crate::state::TEMPERATURE_READ_OK.store(
                                            true,
                                            std::sync::atomic::Ordering::Relaxed,
                                        );
                                        debug3!(
                                            "Temperature updated in cache: {:.1}°C via {:?}",
                                            reading.value_celsius,
                                            reading.keys
                                        );
                                    } else {
                                        debug3!("Temperature cache lock failed, skipping update");
                                    }
                                } else {
                                    debug3!(
                                        "No valid CPU temperature found for chip '{}'",
                                        chip_info
                                    );
                                    // Don't update cache - keep previous value if available
                                }
                            }
                        } else {
                            // Skip temperature reading entirely - too soon since last read
                            debug3!("Skipping temperature read (too soon since last read, all_data() is expensive)");
                            // Don't call all_data() at all - just skip
                        }

                        // STEP 3: Read CPU frequency from IOReport (real-time, dynamic)
                        // This is the same approach exelban/stats uses - efficient native API
                        // CPU EFFICIENCY: Only read frequency every 30 seconds (IOReport sampling still has overhead)
                        // Threshold 30s to save CPU - frequency doesn't change that rapidly
                        let should_read_freq = if let Ok(mut last) = LAST_FREQ_READ.lock() {
                            debug3!("========> LAST_FREQ_READ: {:?}", last);
                            let should = last.as_ref()
                                .map(|t| t.elapsed().as_secs() >= 30)
                                .unwrap_or(true);
                            if should {
                                *last = Some(std::time::Instant::now());
                            }
                            should
                        } else {
                            false
                        };

                        if should_read_freq {
                            debug3!("should_read_freq=true, attempting IOReport frequency read");

                            // Check if frequency logging is enabled
                            let freq_logging = state::FREQUENCY_LOGGING_ENABLED.lock()
                                .map(|f| *f)
                                .unwrap_or(false);

                            let mut freq: f32 = 0.0;
                            let mut p_core_freq: f32 = 0.0;
                            let mut e_core_freq: f32 = 0.0;

                            // Try IOReport first (real-time frequency via native API)
                            let freq_result = if let Ok(sub) = IOREPORT_SUBSCRIPTION.try_lock() {
                                if let Some(subscription_usize) = sub.as_ref() {
                                    let subscription_ptr = *subscription_usize as *mut c_void;

                                    if subscription_ptr.is_null() {
                                        debug3!("Subscription pointer is null, cannot create sample");
                                        None
                                    } else {
                                        // Get channels dictionary for sampling
                                        let channels_ptr = if let Ok(channels_storage) = IOREPORT_CHANNELS.try_lock() {
                                            channels_storage.as_ref().map(|&usize_ptr| usize_ptr as CFMutableDictionaryRef)
                                        } else {
                                            None
                                        };

                                        let channels_ref = channels_ptr.unwrap_or(std::ptr::null_mut());
                                        if channels_ref.is_null() {
                                            debug3!("Using NULL channels for IOReportCreateSamples (may fail)");
                                        } else {
                                            debug3!("Using stored channels dictionary for IOReportCreateSamples");
                                        }

                                        // Get original channels dictionary
                                        let original_channels_dict = if let Ok(orig_channels_storage) = IOREPORT_ORIGINAL_CHANNELS.try_lock() {
                                            orig_channels_storage.as_ref().map(|&dict_usize| dict_usize as CFDictionaryRef)
                                        } else {
                                            None
                                        };

                                        // Get last sample for delta calculation
                                        let last_sample = if let Ok(last_sample_storage) = LAST_IOREPORT_SAMPLE.try_lock() {
                                            last_sample_storage.as_ref().map(|&(sample_usize, _)| sample_usize as CFDictionaryRef)
                                        } else {
                                            None
                                        };

                                        // Use the extracted frequency reading function
                                        unsafe {
                                            use ffi::ioreport::read_frequencies_from_ioreport;

                                            let (result, current_sample_opt) = read_frequencies_from_ioreport(
                                                subscription_ptr as *const c_void,
                                                channels_ref,
                                                original_channels_dict,
                                                last_sample,
                                                freq_logging,
                                            );

                                            // Store current sample for next delta calculation
                                            if let Some(current_sample) = current_sample_opt {
                                                // Retain the sample before storing (Core Foundation ownership rule)
                                                let retained_sample = CFRetain(current_sample as CFTypeRef) as CFDictionaryRef;
                                                if let Ok(mut last_sample_storage) = LAST_IOREPORT_SAMPLE.try_lock() {
                                                    // Release old sample if it exists
                                                    if let Some((old_sample_usize, _)) = last_sample_storage.take() {
                                                        let old_sample = old_sample_usize as CFDictionaryRef;
                                                        if !old_sample.is_null() {
                                                            CFRelease(old_sample as CFTypeRef);
                                                        }
                                                    }
                                                    // Store retained sample
                                                    *last_sample_storage = Some((retained_sample as usize, std::time::Instant::now()));
                                                } else {
                                                    // Lock failed, release the retained sample
                                                    CFRelease(retained_sample as CFTypeRef);
                                                }
                                                // Release the original sample (we've retained a copy)
                                                CFRelease(current_sample as CFTypeRef);
                                            }

                                            Some(result)
                                        }
                                    }
                                } else {
                                    debug3!("IOReport subscription not available");
                                    None
                                }
                            } else {
                                debug3!("IOReport subscription lock failed");
                                None
                            };

                            // Update frequency values from result
                            if let Some(freq_result) = freq_result {
                                freq = freq_result.overall;
                                p_core_freq = freq_result.p_core;
                                e_core_freq = freq_result.e_core;
                            }

                            // CRITICAL: Only use nominal frequency as fallback if IOReport completely failed
                            // If IOReport returned 0.0, it means parsing failed - don't overwrite cache with nominal
                            // Only update cache if we got a real frequency from IOReport
                            let freq_logging = state::FREQUENCY_LOGGING_ENABLED.lock()
                                .map(|f| *f)
                                .unwrap_or(false);

                            if freq > 0.0 {
                                if let Ok(mut cache) = FREQ_CACHE.try_lock() {
                                    *cache = Some((freq, std::time::Instant::now()));
                                    if freq_logging {
                                        debug3!("Overall frequency cache updated: {:.2} GHz", freq);
                                    } else {
                                        debug3!("Frequency cache updated from IOReport: {:.2} GHz", freq);
                                    }
                                }

                                // Update P-core frequency cache
                                if p_core_freq > 0.0 {
                                    if let Ok(mut cache) = P_CORE_FREQ_CACHE.try_lock() {
                                        *cache = Some((p_core_freq, std::time::Instant::now()));
                                        if freq_logging {
                                            debug3!("P-core frequency cache updated: {:.2} GHz", p_core_freq);
                                        } else {
                                            debug3!("P-core frequency cache updated: {:.2} GHz", p_core_freq);
                                        }
                                    }
                                } else if freq_logging {
                                    debug3!("P-core frequency is 0.0 - NOT updating cache");
                                }

                                // Update E-core frequency cache
                                if e_core_freq > 0.0 {
                                    if let Ok(mut cache) = E_CORE_FREQ_CACHE.try_lock() {
                                        *cache = Some((e_core_freq, std::time::Instant::now()));
                                        if freq_logging {
                                            debug3!("E-core frequency cache updated: {:.2} GHz", e_core_freq);
                                        } else {
                                            debug3!("E-core frequency cache updated: {:.2} GHz", e_core_freq);
                                        }
                                    }
                                } else if freq_logging {
                                    debug3!("E-core frequency is 0.0 - NOT updating cache");
                                }

                                // OPTIMIZATION Phase 3: Update OnceLock to indicate frequency reading works
                                if CAN_READ_FREQUENCY.set(true).is_ok() {
                                    debug3!("CAN_READ_FREQUENCY set to true (IOReport frequency read successfully)");
                                }
                            } else {
                                // This prevents overwriting a good cached value with nominal frequency
                                debug3!("IOReport frequency parsing failed (freq=0.0) - keeping existing cache value if available");

                                // Only initialize cache with nominal frequency if it's completely empty
                                if let Ok(mut cache) = FREQ_CACHE.try_lock() {
                                    if cache.is_none() {
                                        let nominal = metrics::get_nominal_frequency();
                                        *cache = Some((nominal, std::time::Instant::now()));
                                        debug3!("Using nominal frequency as initial value: {:.2} GHz (IOReport not available yet)", nominal);
                                    } else {
                                        debug3!("Keeping existing cached frequency value (IOReport parsing failed)");
                                    }
                                }
                            }
                        } else {
                            debug3!("should_read_freq=false, skipping frequency update");
                        }
                        } // end should_read_temp (temp + freq samples)

                        // Battery + power: on-screen window (focused or not). Blur keeps
                        // the subscription and continues warm reads so Power is not "None yet".
                        // Menu bar (window closed) stays lightweight — see else below.
                        let (battery_level, is_charging, has_battery) = metrics::get_battery_info();
                        let power_logging = state::POWER_USAGE_LOGGING_ENABLED.lock()
                            .map(|f| *f)
                            .unwrap_or(false);
                        if power_logging && has_battery {
                            debug3!("Battery updated: {:.1}%, charging={}", battery_level, is_charging);
                        }

                        // Read power consumption from IOReport.
                        // Focused: every 5s. On-screen unfocused: every 15s (warm only).
                        // CRITICAL: Update LAST_POWER_READ_TIME AFTER we successfully read and store the sample
                        // This ensures we always have a last_sample for delta calculation
                        let power_interval_secs: u64 = if should_read_temp { 5 } else { 15 };
                        let should_read_power = if let Ok(last) = LAST_POWER_READ_TIME.lock() {
                            last.as_ref()
                                .map(|t| t.elapsed().as_secs() >= power_interval_secs)
                                .unwrap_or(true)
                        } else {
                            false
                        };

                        if should_read_power {
                            debug3!("Reading power from IOReport (should_read_power=true)...");
                            // Read power from IOReport
                            let power_result = if let Ok(power_sub) = IOREPORT_POWER_SUBSCRIPTION.try_lock() {
                                debug3!("Power subscription lock acquired");
                                if let Some(subscription_usize) = power_sub.as_ref() {
                                    let subscription_ptr = *subscription_usize as *mut c_void;
                                    debug3!("Power subscription found: {:p}", subscription_ptr);

                                    if !subscription_ptr.is_null() {
                                        debug3!("Subscription pointer is valid, proceeding with power read...");
                                        let channels_ptr = if let Ok(channels_storage) = IOREPORT_POWER_CHANNELS.try_lock() {
                                            channels_storage.as_ref().map(|&usize_ptr| usize_ptr as CFMutableDictionaryRef)
                                        } else {
                                            None
                                        };

                                        let channels_ref = channels_ptr.unwrap_or(std::ptr::null_mut());

                                        let original_channels_dict = if let Ok(orig_storage) = IOREPORT_POWER_ORIGINAL_CHANNELS.try_lock() {
                                            orig_storage.as_ref().map(|&dict_usize| dict_usize as CFDictionaryRef)
                                        } else {
                                            None
                                        };

                                        debug3!("Power reading: original_channels_dict.is_some()={}, channels_ref.is_null()={}",
                                            original_channels_dict.is_some(), channels_ref.is_null());

                                        let last_sample = if let Ok(last_sample_storage) = LAST_IOREPORT_POWER_SAMPLE.try_lock() {
                                            last_sample_storage.as_ref().map(|&(sample_usize, _)| sample_usize as CFDictionaryRef)
                                        } else {
                                            None
                                        };

                                        let last_read_time = LAST_POWER_READ_TIME.lock()
                                            .ok()
                                            .and_then(|t| *t);

                                        unsafe {
                                            use ffi::ioreport::read_power_from_ioreport;

                                            debug3!("Calling read_power_from_ioreport...");
                                            let (result, current_sample_opt) = read_power_from_ioreport(
                                                subscription_ptr as *const c_void,
                                                channels_ref,
                                                original_channels_dict,
                                                last_sample,
                                                last_read_time,
                                                power_logging,
                                            );
                                            debug3!("read_power_from_ioreport returned: CPU={:.2}W, GPU={:.2}W", result.cpu_power, result.gpu_power);

                                            // Store current sample for next delta calculation
                                            // CRITICAL: Always store the sample, even if time_delta was 0
                                            // This ensures we have a sample for the next read
                                            if let Some(current_sample) = current_sample_opt {
                                                let retained_sample = CFRetain(current_sample as CFTypeRef) as CFDictionaryRef;
                                                if let Ok(mut last_sample_storage) = LAST_IOREPORT_POWER_SAMPLE.try_lock() {
                                                    if let Some((old_sample_usize, _)) = last_sample_storage.take() {
                                                        let old_sample = old_sample_usize as CFDictionaryRef;
                                                        if !old_sample.is_null() {
                                                            CFRelease(old_sample as CFTypeRef);
                                                        }
                                                    }
                                                    *last_sample_storage = Some((retained_sample as usize, std::time::Instant::now()));
                                                } else {
                                                    CFRelease(retained_sample as CFTypeRef);
                                                }
                                                CFRelease(current_sample as CFTypeRef);

                                                // Update LAST_POWER_READ_TIME AFTER storing the sample
                                                // This ensures next read will have a valid last_sample and last_read_time
                                                if let Ok(mut last_read_time) = LAST_POWER_READ_TIME.lock() {
                                                    *last_read_time = Some(std::time::Instant::now());
                                                }
                                            }

                                            Some(result)
                                        }
                                    } else {
                                        None
                                    }
                                } else {
                                    debug3!("Power subscription is None");
                                    None
                                }
                            } else {
                                debug3!("Power subscription lock failed");
                                None
                            };

                            if let Some(power_data) = power_result {
                                // Update cache - CRITICAL: Only update if we have at least one valid value > 0.0
                                // This prevents setting cache to (0.0, 0.0) on first read when time_delta=0
                                if power_data.cpu_power > 0.0 || power_data.gpu_power > 0.0 {
                                    if let Ok(mut cache) = POWER_CACHE.try_lock() {
                                        let (prev_cpu, prev_gpu, _) = cache.as_ref()
                                            .map(|(c, g, t)| (*c, *g, *t))
                                            .unwrap_or((0.0, 0.0, std::time::Instant::now()));

                                        // Only update values that are > 0.0
                                        // If a value is 0.0, keep the previous value to prevent flickering
                                        let new_cpu = if power_data.cpu_power > 0.0 {
                                            power_data.cpu_power
                                        } else {
                                            prev_cpu  // Keep previous value if new is 0.0
                                        };

                                        let new_gpu = if power_data.gpu_power > 0.0 {
                                            power_data.gpu_power
                                        } else {
                                            prev_gpu  // Keep previous value if new is 0.0
                                        };

                                        *cache = Some((new_cpu, new_gpu, std::time::Instant::now()));

                                        // CRITICAL: Also update LAST_SUCCESSFUL_POWER for fallback when lock fails
                                        if let Ok(mut last_successful) = crate::state::LAST_SUCCESSFUL_POWER.try_lock() {
                                            *last_successful = Some((new_cpu, new_gpu));
                                        }

                                        debug3!("Power cache updated: CPU={:.2}W, GPU={:.2}W (prev: CPU={:.2}W, GPU={:.2}W, new_cpu={:.2}W, new_gpu={:.2}W)",
                                            new_cpu, new_gpu, prev_cpu, prev_gpu, power_data.cpu_power, power_data.gpu_power);
                                    }
                                } else {
                                    // Both values are 0.0 - don't update cache to prevent overwriting good values
                                    // This happens on first read when time_delta=0
                                    debug3!("Power read returned 0.0W for both (time_delta likely 0) - not updating cache to preserve previous values");
                                }
                            } else {
                                debug3!("Power reading returned None - subscription may not be available");
                            }
                        }

                        // Get cached power values for logging
                        let (cpu_power, gpu_power) = POWER_CACHE.try_lock()
                            .ok()
                            .and_then(|c| c.as_ref().map(|(cpu, gpu, _)| (*cpu, *gpu)))
                            .unwrap_or((0.0, 0.0));

                        if power_logging && (cpu_power > 0.0 || gpu_power > 0.0) {
                            debug3!("Power: CPU={:.2}W, GPU={:.2}W", cpu_power, gpu_power);
                        }
                    } else if !cpu_window_on_screen {
                        // Window closed (not merely unfocused) — tear down expensive subs.
                        // Blur keeps power subscription so the strip can stay warm.
                        debug3!("CPU window closed - skipping battery and power reads to save CPU");
                        if smc_connection.is_some() {
                            smc_connection = None;
                            debug3!("CPU window closed, SMC connection released");
                        }

                        // CRITICAL: Clear IOReport subscriptions when window closes to save CPU
                        // Note: IOReport doesn't have an explicit destroy function in the API
                        // The subscription will be cleaned up when the process exits
                        // For now, just clear the reference
                        if let Ok(mut sub) = IOREPORT_SUBSCRIPTION.try_lock() {
                            if sub.is_some() {
                                *sub = None;
                                debug3!("CPU window closed, IOReport frequency subscription cleared");

                                // Clear channels dictionary
                                if let Ok(mut channels_storage) = IOREPORT_CHANNELS.try_lock() {
                                    if let Some(ptr) = *channels_storage {
                                        unsafe {
                                            CFRelease(ptr as CFTypeRef);
                                        }
                                    }
                                    *channels_storage = None;
                                }

                                // Clear last sample
                                if let Ok(mut last_sample) = LAST_IOREPORT_SAMPLE.try_lock() {
                                    *last_sample = None;
                                }
                            }
                        }

                        // Clear power subscription
                        if let Ok(mut power_sub) = IOREPORT_POWER_SUBSCRIPTION.try_lock() {
                            if power_sub.is_some() {
                                *power_sub = None;
                                debug3!("CPU window closed, IOReport power subscription cleared");

                                // Clear power channels dictionary
                                if let Ok(mut channels_storage) = IOREPORT_POWER_CHANNELS.try_lock() {
                                    if let Some(ptr) = *channels_storage {
                                        unsafe {
                                            CFRelease(ptr as CFTypeRef);
                                        }
                                    }
                                    *channels_storage = None;
                                }

                                // Clear last power sample
                                if let Ok(mut last_sample) = LAST_IOREPORT_POWER_SAMPLE.try_lock() {
                                    if let Some((sample_usize, _)) = last_sample.take() {
                                        let sample = sample_usize as CFDictionaryRef;
                                        if !sample.is_null() {
                                            unsafe {
                                                CFRelease(sample as CFTypeRef);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Populate metrics history buffer with current data
                    // Update final_history_point with CPU details if available from caches
                    if let Ok(cache) = TEMP_CACHE.try_lock() {
                        if let Some((temp, _)) = cache.as_ref() {
                            final_history_point.temperature = *temp;
                        }
                    }
                    if let Ok(cache) = FREQ_CACHE.try_lock() {
                        if let Some((freq, _)) = cache.as_ref() {
                            final_history_point.frequency = *freq;
                        }
                    }
                    if let Ok(cache) = P_CORE_FREQ_CACHE.try_lock() {
                        if let Some((p_freq, _)) = cache.as_ref() {
                            final_history_point.p_core_frequency = *p_freq;
                        }
                    }
                    if let Ok(cache) = E_CORE_FREQ_CACHE.try_lock() {
                        if let Some((e_freq, _)) = cache.as_ref() {
                            final_history_point.e_core_frequency = *e_freq;
                        }
                    }
                    if let Ok(cache) = POWER_CACHE.try_lock() {
                        if let Some((cpu_power, gpu_power, _)) = cache.as_ref() {
                            final_history_point.cpu_power = *cpu_power;
                            final_history_point.gpu_power = *gpu_power;
                        }
                    }
                    if let Ok(cache) = BATTERY_CACHE.try_lock() {
                        if let Some((battery_level, _, _)) = cache.as_ref() {
                            final_history_point.battery_level = *battery_level;
                        }
                    }

                    // Push to history buffer
                    if let Ok(mut history_opt) = METRICS_HISTORY.try_lock() {
                        if let Some(history) = history_opt.as_mut() {
                            history.push(final_history_point.clone());
                            debug3!("Added history point: CPU={}%, GPU={}%, RAM={}%, DISK={}%, Temp={}°C, Freq={}GHz",
                                final_history_point.cpu,
                                final_history_point.gpu,
                                final_history_point.ram,
                                final_history_point.disk,
                                final_history_point.temperature,
                                final_history_point.frequency);
                            // Persist about every 60 samples (~2–5 min) so reopen paints immediately.
                            static HISTORY_SAVE_COUNTER: std::sync::atomic::AtomicU32 =
                                std::sync::atomic::AtomicU32::new(0);
                            let n = HISTORY_SAVE_COUNTER
                                .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            if n % 60 == 0 {
                                if let Err(e) = history.save_to_disk() {
                                    debug3!("Metrics history save failed: {}", e);
                                }
                            }
                        }
                    } else {
                        debug3!("Could not lock history buffer for update (lock contention)");
                    }

                    // MENU_BAR_TEXT is drained by the status-item timer / click handler.
                    // Sleep at the end so the first sample runs immediately after startup.
                    let sleep_secs: u64 = if cpu_window_visible { 2 } else { 5 };
                    std::thread::sleep(std::time::Duration::from_secs(sleep_secs));
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app_handle, event| {
            // Menu-bar-only: destroying the CPU WebView must not quit the process.
            if let tauri::RunEvent::ExitRequested { api, .. } = &event {
                api.prevent_exit();
            }
            if matches!(event, tauri::RunEvent::Exit) {
                tracing::info!(
                    target: "mac_stats::browser_shutdown",
                    "Tauri RunEvent::Exit: closing browser session"
                );
                if let Ok(history_opt) = METRICS_HISTORY.try_lock() {
                    if let Some(history) = history_opt.as_ref() {
                        if let Err(e) = history.save_to_disk() {
                            debug3!("Metrics history save on exit failed: {}", e);
                        }
                    }
                }
                crate::logging::sync_debug_log_best_effort();
                crate::browser_agent::close_browser_session();
                crate::logging::sync_debug_log_best_effort();
            }
        });

    // Log off from Discord on app shutdown so the user appears offline.
    discord::disconnect_discord();
}

#[cfg(all(test, unix))]
mod single_instance_busy_tests {
    use super::should_warn_single_instance_busy;
    use std::time::{Duration, SystemTime};

    #[test]
    fn warn_when_no_stamp() {
        let now = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000);
        assert!(should_warn_single_instance_busy(
            None,
            now,
            Duration::from_secs(300)
        ));
    }

    #[test]
    fn debug_when_stamp_fresh() {
        let now = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000);
        let mtime = now - Duration::from_secs(60);
        assert!(!should_warn_single_instance_busy(
            Some(mtime),
            now,
            Duration::from_secs(300)
        ));
    }

    #[test]
    fn warn_when_stamp_stale() {
        let now = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000);
        let mtime = now - Duration::from_secs(301);
        assert!(should_warn_single_instance_busy(
            Some(mtime),
            now,
            Duration::from_secs(300)
        ));
    }
}
