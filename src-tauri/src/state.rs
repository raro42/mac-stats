//! Application state management
//!
//! This module manages global application state including:
//! - System information (CPU, RAM, Disk)
//! - UI state (status bar, menu items)
//! - Caches (temperature, frequency, chip info)
//! - IOReport subscriptions
//!
//! Note: Some state remains global due to:
//! - Thread-local requirements (UI must be on main thread)
//! - Cross-thread access patterns
//! - Tauri's architecture requiring global handles
//!
//! Future improvement: Consider consolidating into AppState struct
//! and passing it through Tauri's state management.

use crate::metrics::history::HistoryBuffer;
#[cfg(target_os = "macos")]
use objc2::rc::Retained;
#[cfg(target_os = "macos")]
use objc2::runtime::AnyObject;
#[cfg(target_os = "macos")]
use objc2_app_kit::NSStatusItem;
#[cfg(target_os = "macos")]
use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use sysinfo::{Disks, System};
use tauri::{AppHandle, Manager};

// System state
pub(crate) static SYSTEM: Mutex<Option<System>> = Mutex::new(None);
pub(crate) static DISKS: Mutex<Option<Disks>> = Mutex::new(None);
pub(crate) static LAST_SYSTEM_REFRESH: Mutex<Option<Instant>> = Mutex::new(None);

// UI state (macOS menu bar). Linux has no status item; the CPU window is the UI.
// Note: Thread-local is required for UI elements that must be accessed from main thread
#[cfg(target_os = "macos")]
thread_local! {
    pub(crate) static STATUS_ITEM: RefCell<Option<Retained<NSStatusItem>>> = const { RefCell::new(None) };
    pub(crate) static CLICK_HANDLER: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
}
pub(crate) static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

/// True while the CPU window is focused. Visible-but-unfocused still kept
/// SMC / process work hot for Graphics and Media (#14).
pub(crate) static CPU_WINDOW_FOCUSED: AtomicBool = AtomicBool::new(false);

/// CPU window exists and is on-screen (focused or not).
///
/// Use this to keep IOReport power subscriptions alive and warm the Power
/// strip. Do **not** use it to gate temp/freq/process work — that stays
/// [`cpu_window_active_for_metrics`] (focused) so unfocused glass stays cheap (#14).
pub(crate) fn cpu_window_is_visible() -> bool {
    APP_HANDLE
        .get()
        .and_then(|app_handle| {
            app_handle
                .get_webview_window("cpu")
                .and_then(|window| window.is_visible().ok().filter(|&visible| visible))
        })
        .is_some()
}

/// Expensive CPU-window metrics (temp/freq/processes) only when focused + visible.
pub(crate) fn cpu_window_active_for_metrics() -> bool {
    if !CPU_WINDOW_FOCUSED.load(Ordering::Relaxed) {
        return false;
    }
    cpu_window_is_visible()
}

pub(crate) static MENU_BAR_TEXT: Mutex<Option<String>> = Mutex::new(None);
/// Latest metrics paired with the pending menu-bar title (for per-value coloring).
pub(crate) static MENU_BAR_METRICS: Mutex<Option<crate::metrics::SystemMetrics>> =
    Mutex::new(None);

/// Process start time (for Agent Ops uptime). Set once during Tauri setup.
pub(crate) static PROCESS_START: OnceLock<Instant> = OnceLock::new();

/// Record process start (best-effort; first call wins).
pub(crate) fn mark_process_start() {
    let _ = PROCESS_START.set(Instant::now());
}

/// Seconds since process start (0 if not marked yet).
pub(crate) fn process_uptime_secs() -> u64 {
    PROCESS_START
        .get()
        .map(|t| t.elapsed().as_secs())
        .unwrap_or(0)
}

/// Human-readable process uptime (e.g. `3m`, `2h 15m`).
pub(crate) fn format_process_uptime() -> String {
    let s = process_uptime_secs();
    if s < 60 {
        return format!("{s}s");
    }
    let m = s / 60;
    if m < 60 {
        return format!("{m}m");
    }
    let h = m / 60;
    let rm = m % 60;
    if h < 48 {
        if rm == 0 {
            format!("{h}h")
        } else {
            format!("{h}h {rm}m")
        }
    } else {
        format!("{}d", h / 24)
    }
}

// Caches
pub(crate) static CHIP_INFO_CACHE: OnceLock<String> = OnceLock::new();
/// Cached `sw_vers` ProductName · ProductVersion · BuildVersion (instant `/macos` lane).
pub(crate) static MACOS_VERSION_CACHE: OnceLock<String> = OnceLock::new();
/// Cached ComputerName · LocalHostName (instant `/hostname` · `/computer-name` lane).
pub(crate) static HOSTNAME_CACHE: OnceLock<String> = OnceLock::new();
/// Cached Mac marketing name · machine model (instant `/mac-model` · `/hardware-model` lane).
pub(crate) static MAC_MODEL_CACHE: OnceLock<String> = OnceLock::new();
/// Cached login username (`$USER` / `id -un` / `whoami`; instant `/username` · `/whoami` lane).
pub(crate) static USERNAME_CACHE: OnceLock<String> = OnceLock::new();
/// Cached hardware serial (`system_profiler` / `ioreg` / DMI; instant `/serial` lane).
pub(crate) static SERIAL_NUMBER_CACHE: OnceLock<String> = OnceLock::new();
/// Cached hardware UUID (`system_profiler` platform_UUID / `ioreg` IOPlatformUUID; instant `/uuid` lane).
pub(crate) static HARDWARE_UUID_CACHE: OnceLock<String> = OnceLock::new();
/// Cached boot volume / startup disk name (`diskutil info /` Volume Name; instant `/boot-volume` lane).
pub(crate) static BOOT_VOLUME_CACHE: OnceLock<String> = OnceLock::new();
/// Cached machine arch (`uname -m` / `std::env::consts::ARCH`; instant `/arch` lane).
pub(crate) static ARCHITECTURE_CACHE: OnceLock<String> = OnceLock::new();
/// Cached AppleLocale / LANG (instant `/locale` · `/language` lane).
pub(crate) static LOCALE_CACHE: OnceLock<String> = OnceLock::new();
/// Cached kernel release (`uname -r`; instant `/kernel` · `/uname-r` lane).
pub(crate) static KERNEL_RELEASE_CACHE: OnceLock<String> = OnceLock::new();
/// Cached CPU core count (`sysctl` / `system_profiler`; instant `/cores` · `/ncpu` lane).
pub(crate) static CPU_CORES_CACHE: OnceLock<String> = OnceLock::new();

pub(crate) static CAN_READ_FREQUENCY: OnceLock<bool> = OnceLock::new();
pub(crate) static CAN_READ_CPU_POWER: OnceLock<bool> = OnceLock::new();
pub(crate) static CAN_READ_GPU_POWER: OnceLock<bool> = OnceLock::new();

/// SMC temperature when the CPU window is focused (~20s; matches AGENTS.md).
pub(crate) const TEMP_READ_INTERVAL: Duration = Duration::from_secs(20);
/// Keep a warm °C sample long enough to bridge short focus gaps.
pub(crate) const TEMP_CACHE_MAX_AGE: Duration = Duration::from_secs(60);

/// Sticky: set true after any successful CPU temperature sample (survives cache age gaps).
pub(crate) static TEMPERATURE_READ_OK: AtomicBool = AtomicBool::new(false);

// Temperature cache: (temperature_value, last_update_timestamp)
pub(crate) static TEMP_CACHE: Mutex<Option<(f32, Instant)>> = Mutex::new(None);

// Frequency cache: (frequency_value_ghz, last_update_timestamp)
pub(crate) static FREQ_CACHE: Mutex<Option<(f32, Instant)>> = Mutex::new(None);

// Process list cache: (process_list, last_update_timestamp)
// Cache processes for 30 seconds to avoid expensive refresh on every call
pub(crate) static PROCESS_CACHE: Mutex<Option<(Vec<crate::metrics::ProcessUsage>, Instant)>> =
    Mutex::new(None);
// P-core and E-core frequency caches: (frequency_value_ghz, last_update_timestamp)
pub(crate) static P_CORE_FREQ_CACHE: Mutex<Option<(f32, Instant)>> = Mutex::new(None);
pub(crate) static E_CORE_FREQ_CACHE: Mutex<Option<(f32, Instant)>> = Mutex::new(None);
#[allow(dead_code)]
pub(crate) static M3_FREQ_KEY: Mutex<Option<String>> = Mutex::new(None);
pub(crate) static NOMINAL_FREQ: OnceLock<f32> = OnceLock::new();
pub(crate) static LAST_FREQ_READ: Mutex<Option<Instant>> = Mutex::new(None);
pub(crate) static LAST_TEMP_UPDATE: Mutex<Option<Instant>> = Mutex::new(None);

// Rate limiting for get_cpu_details() - prevent excessive calls
pub(crate) static LAST_CPU_DETAILS_CALL: Mutex<Option<Instant>> = Mutex::new(None);

// IOReport state (frequency)
pub(crate) static IOREPORT_SUBSCRIPTION: Mutex<Option<usize>> = Mutex::new(None);
pub(crate) static IOREPORT_CHANNELS: Mutex<Option<usize>> = Mutex::new(None);
pub(crate) static IOREPORT_SUBSCRIPTION_DICT: Mutex<Option<usize>> = Mutex::new(None);
pub(crate) static IOREPORT_ORIGINAL_CHANNELS: Mutex<Option<usize>> = Mutex::new(None);
pub(crate) static LAST_IOREPORT_SAMPLE: Mutex<Option<(usize, Instant)>> = Mutex::new(None);

// IOReport state (power)
pub(crate) static IOREPORT_POWER_SUBSCRIPTION: Mutex<Option<usize>> = Mutex::new(None);
pub(crate) static IOREPORT_POWER_CHANNELS: Mutex<Option<usize>> = Mutex::new(None);
pub(crate) static IOREPORT_POWER_SUBSCRIPTION_DICT: Mutex<Option<usize>> = Mutex::new(None);
pub(crate) static IOREPORT_POWER_ORIGINAL_CHANNELS: Mutex<Option<usize>> = Mutex::new(None);
pub(crate) static LAST_IOREPORT_POWER_SAMPLE: Mutex<Option<(usize, Instant)>> = Mutex::new(None);
pub(crate) static LAST_POWER_READ_TIME: Mutex<Option<Instant>> = Mutex::new(None);
// Flag to enable detailed frequency logging
pub(crate) static FREQUENCY_LOGGING_ENABLED: Mutex<bool> = Mutex::new(false);
// Flag to enable detailed power usage logging
pub(crate) static POWER_USAGE_LOGGING_ENABLED: Mutex<bool> = Mutex::new(false);

// Window decorations preference (true = show decorations, false = frameless)
// Default to true (show decorations) for better UX
pub(crate) static WINDOW_DECORATIONS: Mutex<bool> = Mutex::new(true);

// Power and battery caches
// CPU/GPU power cache: (cpu_power_watts, gpu_power_watts, last_update_timestamp)
pub(crate) static POWER_CACHE: Mutex<Option<(f32, f32, Instant)>> = Mutex::new(None);
// Last successful power reading (cpu_power_watts, gpu_power_watts)
// This is used as a fallback when POWER_CACHE is locked, to prevent flickering to 0.0
// CRITICAL: Only updated when we successfully read from POWER_CACHE
pub(crate) static LAST_SUCCESSFUL_POWER: Mutex<Option<(f32, f32)>> = Mutex::new(None);
// Battery cache: (battery_level_percent, is_charging, last_update_timestamp)
// Battery is read every second in background thread (IOKit is lightweight)
pub(crate) static BATTERY_CACHE: Mutex<Option<(f32, bool, Instant)>> = Mutex::new(None);
// GPU usage cache: (gpu_usage_percent, last_update_timestamp)
// GPU usage reading is expensive, so we cache it for 2 seconds
pub(crate) static GPU_USAGE_CACHE: Mutex<Option<(f32, Instant)>> = Mutex::new(None);
// Reserved for future rate limiting when IOReport power reading is implemented
#[allow(dead_code)]
pub(crate) static LAST_POWER_READ: Mutex<Option<Instant>> = Mutex::new(None);
#[allow(dead_code)]
pub(crate) static LAST_BATTERY_READ: Mutex<Option<Instant>> = Mutex::new(None);

// Metrics history buffer for adaptive tiered history storage
pub(crate) static METRICS_HISTORY: Mutex<Option<HistoryBuffer>> = Mutex::new(None);

/// Application state structure (future refactoring target)
///
/// This struct represents the ideal state organization.
/// Currently, state is stored in global statics for compatibility
/// with existing code and Tauri's architecture.
///
/// Future work: Migrate global statics to this struct and pass
/// it through Tauri's state management system.
#[allow(dead_code)]
pub struct AppState {
    // System information
    pub system: Option<System>,
    pub disks: Option<Disks>,
    pub last_system_refresh: Option<Instant>,

    // Caches
    pub chip_info: Option<String>,
    pub access_flags: Option<(bool, bool, bool, bool)>, // temp, freq, cpu_power, gpu_power
    pub temp_cache: Option<(f32, Instant)>,
    pub freq_cache: Option<(f32, Instant)>,
    pub nominal_freq: Option<f32>,

    // IOReport
    pub ioreport_subscription: Option<usize>,
    pub ioreport_channels: Option<usize>,
}

impl AppState {
    /// Create a new AppState instance
    #[allow(dead_code)]
    pub fn new() -> Self {
        Self {
            system: None,
            disks: None,
            last_system_refresh: None,
            chip_info: None,
            access_flags: None,
            temp_cache: None,
            freq_cache: None,
            nominal_freq: None,
            ioreport_subscription: None,
            ioreport_channels: None,
        }
    }
}
