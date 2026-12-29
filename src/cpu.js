// Try multiple ways to get invoke function for Tauri v1
function getInvoke() {
  if (typeof window.__TAURI_INVOKE__ !== 'undefined') {
    return window.__TAURI_INVOKE__;
  }
  if (window.__TAURI__?.core?.invoke) {
    return window.__TAURI__.core.invoke;
  }
  if (window.__TAURI__?.tauri?.invoke) {
    return window.__TAURI__.tauri.invoke;
  }
  if (window.__TAURI__?.invoke) {
    return window.__TAURI__.invoke;
  }
  const internals = window.__TAURI_INTERNALS__;
  if (internals && typeof internals.invoke === 'function') {
    return internals.invoke.bind(internals);
  }
  return null;
}

/** Section open/closed state — config.json (survives WebView destroy) + localStorage mirror. */
const CPU_UI_SECTION_DEFAULTS = {
  monitors_collapsed: true,
  ollama_collapsed: true,
  perplexity_collapsed: true,
  agent_ops_collapsed: true,
  logs_collapsed: true,
  disk_cleanup_collapsed: true,
  details_processes_collapsed: true,
};

let cpuUiSectionsCache = null;
let cpuUiSectionsPersistTimer = null;

function readCpuUiSectionFromLocalStorage(key, defaultCollapsed) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return defaultCollapsed;
    return raw === 'true';
  } catch (_) {
    return defaultCollapsed;
  }
}

function seedCpuUiSectionsFromLocalStorage() {
  const seeded = { ...CPU_UI_SECTION_DEFAULTS };
  for (const key of Object.keys(CPU_UI_SECTION_DEFAULTS)) {
    seeded[key] = readCpuUiSectionFromLocalStorage(key, CPU_UI_SECTION_DEFAULTS[key]);
  }
  try {
    const tab = localStorage.getItem('agent_ops_tab');
    if (tab) seeded.agent_ops_tab = tab;
  } catch (_) {}
  return seeded;
}

async function loadCpuUiSections() {
  // localStorage is SoT on the common open path — skip get_cpu_window_ui_state
  // (that invoke + retry loop woke tauri://localhost on monitoring idle, #14).
  // Toggles still persist to config.json via set_cpu_window_ui_state.
  if (!cpuUiSectionsCache) {
    cpuUiSectionsCache = seedCpuUiSectionsFromLocalStorage();
  }
  return cpuUiSectionsCache;
}

function getSectionCollapsed(key) {
  const def = Object.prototype.hasOwnProperty.call(CPU_UI_SECTION_DEFAULTS, key)
    ? CPU_UI_SECTION_DEFAULTS[key]
    : true;
  if (cpuUiSectionsCache && Object.prototype.hasOwnProperty.call(cpuUiSectionsCache, key)) {
    return !!cpuUiSectionsCache[key];
  }
  return readCpuUiSectionFromLocalStorage(key, def);
}

function setSectionCollapsed(key, collapsed) {
  const value = !!collapsed;
  if (!cpuUiSectionsCache) cpuUiSectionsCache = seedCpuUiSectionsFromLocalStorage();
  const prev = cpuUiSectionsCache[key];
  cpuUiSectionsCache[key] = value;
  try {
    localStorage.setItem(key, value ? 'true' : 'false');
  } catch (_) {}
  // Restore on open already matches localStorage — skip set_cpu_window_ui_state (#14).
  if (prev === value) return;
  schedulePersistCpuUiSections();
}

function setCpuUiSectionValue(key, value) {
  if (!cpuUiSectionsCache) cpuUiSectionsCache = seedCpuUiSectionsFromLocalStorage();
  const prev = cpuUiSectionsCache[key];
  cpuUiSectionsCache[key] = value;
  try {
    if (typeof value === 'boolean') {
      localStorage.setItem(key, value ? 'true' : 'false');
    } else if (typeof value === 'string') {
      localStorage.setItem(key, value);
    }
  } catch (_) {}
  if (prev === value) return;
  schedulePersistCpuUiSections();
}

function getCpuUiSectionValue(key, fallback = null) {
  if (cpuUiSectionsCache && Object.prototype.hasOwnProperty.call(cpuUiSectionsCache, key)) {
    const v = cpuUiSectionsCache[key];
    return v == null ? fallback : v;
  }
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : raw;
  } catch (_) {
    return fallback;
  }
}

function schedulePersistCpuUiSections() {
  if (cpuUiSectionsPersistTimer) clearTimeout(cpuUiSectionsPersistTimer);
  cpuUiSectionsPersistTimer = setTimeout(() => {
    cpuUiSectionsPersistTimer = null;
    void persistCpuUiSectionsNow();
  }, 120);
}

async function persistCpuUiSectionsNow() {
  const inv = getInvoke();
  if (!inv || !cpuUiSectionsCache) return;
  try {
    await inv('set_cpu_window_ui_state', { state: cpuUiSectionsCache });
  } catch (e) {
    console.warn('cpuWindowUi save failed', e);
  }
}

window.getSectionCollapsed = getSectionCollapsed;
window.setSectionCollapsed = setSectionCollapsed;
window.setCpuUiSectionValue = setCpuUiSectionValue;
window.getCpuUiSectionValue = getCpuUiSectionValue;
window.loadCpuUiSections = loadCpuUiSections;
/** Highlight icon when its section is open; fade when closed. */
window.syncSectionIcon = function syncSectionIcon(iconId, isOpen) {
  const icon = document.getElementById(iconId);
  if (!icon) return;
  icon.classList.toggle('section-open', !!isOpen);
  icon.setAttribute('aria-pressed', isOpen ? 'true' : 'false');
};

/** Fully hide or show an icon-line pane (no keep-header / collapsed glance). */
function setIconPaneVisibility(section, content, hidden, divider) {
  if (section) {
    section.style.display = hidden ? 'none' : '';
    section.classList.toggle('collapsed', hidden);
    if (hidden) section.setAttribute('aria-hidden', 'true');
    else section.removeAttribute('aria-hidden');
  }
  if (divider) divider.style.display = hidden ? 'none' : '';
  if (content) {
    content.classList.toggle('collapsed', hidden);
    if (!hidden) content.style.display = '';
  }
}
window.setIconPaneVisibility = setIconPaneVisibility;

/** Icon-line panes that theme HTML paints open with empty shells (#24). */
const ICON_PANE_LOCAL_SPECS = [
  {
    sectionSel: '.monitors-section',
    contentId: 'monitors-content',
    dividerId: 'monitors-ollama-divider',
    collapsedKey: 'monitors_collapsed',
    iconId: 'icon-monitors',
  },
  {
    sectionSel: '.ollama-section',
    contentId: 'ollama-content',
    dividerId: 'monitors-ollama-divider',
    collapsedKey: 'ollama_collapsed',
    iconId: 'icon-ollama',
  },
  {
    sectionSel: '.perplexity-section',
    contentId: 'perplexity-content',
    dividerId: 'perplexity-details-divider',
    collapsedKey: 'perplexity_collapsed',
    iconId: 'icon-perplexity',
  },
  {
    sectionSel: '.logs-section',
    contentId: 'logs-content',
    dividerId: 'logs-details-divider',
    collapsedKey: 'logs_collapsed',
    iconId: 'icon-logs',
  },
  {
    sectionSel: '.disk-cleanup-section',
    contentId: 'disk-cleanup-content',
    dividerId: null,
    collapsedKey: 'disk_cleanup_collapsed',
    iconId: 'icon-disk-cleanup',
  },
  {
    sectionSel: '.agent-ops-section',
    contentId: 'agent-ops-content',
    dividerId: null,
    collapsedKey: 'agent_ops_collapsed',
    iconId: 'icon-agent-ops',
  },
];

/** True when any icon-line pane is saved expanded (needs open-path hydrate, #24). */
function anySavedIconPaneExpanded() {
  return ICON_PANE_LOCAL_SPECS.some((spec) => !getSectionCollapsed(spec.collapsedKey));
}

/**
 * Hide collapsed icon panes before monitoring intent (#24 / #14).
 * Theme HTML paints Monitors (and peers) open with empty shells; without this,
 * a fresh window shows "Nothing watching yet" until the icon is toggled.
 * localStorage only — no list_monitor_statuses / section IPC.
 * Expanded Monitors: seed last-known rows so configured sites do not flash empty (#26).
 */
function applyIconPaneVisibilityFromLocalEarly() {
  if (window.__macStatsIconPanesLocalApplied) return;
  window.__macStatsIconPanesLocalApplied = true;
  if (!cpuUiSectionsCache) {
    cpuUiSectionsCache = seedCpuUiSectionsFromLocalStorage();
  }
  for (const spec of ICON_PANE_LOCAL_SPECS) {
    const collapsed = getSectionCollapsed(spec.collapsedKey);
    const section = document.querySelector(spec.sectionSel);
    const content = document.getElementById(spec.contentId);
    const divider = spec.dividerId
      ? document.getElementById(spec.dividerId)
      : null;
    // Shared monitors↔ollama divider: hide only when that pane is collapsed.
    setIconPaneVisibility(section, content, collapsed, divider);
    syncSectionIcon(spec.iconId, !collapsed);
  }
  // Replace first-paint empty shell before list_monitor_statuses returns (#26).
  if (!getSectionCollapsed('monitors_collapsed')) {
    paintMonitorsListFromLocal();
  }
}
window.applyIconPaneVisibilityFromLocalEarly = applyIconPaneVisibilityFromLocalEarly;
// Seed from localStorage only — do not IPC get_cpu_window_ui_state on parse,
// monitoring idle, or focus resume (#14). Persist still writes config.json.
window.cpuUiSectionsReady = Promise.resolve().then(() => {
  const seeded = seedCpuUiSectionsFromLocalStorage();
  cpuUiSectionsCache = { ...seeded };
  return cpuUiSectionsCache;
});

// Flush section state before WebView destroy (menu-bar toggle / title-bar close).
window.addEventListener('pagehide', () => {
  if (cpuUiSectionsPersistTimer) {
    clearTimeout(cpuUiSectionsPersistTimer);
    cpuUiSectionsPersistTimer = null;
  }
  void persistCpuUiSectionsNow();
});

function formatUptime(seconds) {
  const hours = Math.floor(seconds / 3600);
  const days = Math.floor(hours / 24);
  if (days > 0) {
    return `${days}d ${hours % 24}h`;
  }
  return `${hours}h`;
}

// Store previous values for smooth transitions
let previousValues = {
  temperature: 0,
  usage: 0,
  gpuUsage: 0,
  ramUsage: 0,
  frequency: 0,
  cpuPower: 0,
  gpuPower: 0,
  load1: 0,
  load5: 0,
  load15: 0,
  totalPower: 0  // CRITICAL: Cache total power to prevent flickering in updateBatteryPower()
};

/**
 * Prefer Apple NSProcessInfo.thermalState; else coarse °C bands for the subtext.
 * Missing this helper left refresh throwing after a good °C sample — subtext stuck
 * on the old "SMC: No data" path.
 */
function thermalLevelFromCpuDetails(data) {
  const fromOs =
    typeof data?.thermal_state === "string" ? data.thermal_state.trim() : "";
  if (["Nominal", "Fair", "Serious", "Critical"].includes(fromOs)) {
    return fromOs;
  }
  const t =
    typeof data?.temperature === "number" && Number.isFinite(data.temperature)
      ? data.temperature
      : 0;
  if (t <= 0) return null;
  if (t >= 90) return "Critical";
  if (t >= 80) return "Serious";
  if (t >= 70) return "Fair";
  return "Nominal";
}

// STEP 7: Batch DOM updates to reduce WebKit rendering
// Collect all DOM changes and apply them in a single requestAnimationFrame
let pendingDOMUpdates = [];
let domUpdateScheduled = false;
/** Queued gauge/DOM rAF handle — cancel on blur so WebKit is not woken (#14). */
let domUpdateRafId = null;

/**
 * True when the page is not visible. Do not use document.hasFocus() here —
 * WKWebView often reports false while the window is still frontmost, which
 * starved gauges at "None yet" (#15). Blur / Focused(false) set windowPollsPaused.
 */
function windowOccluded() {
  if (typeof document === "undefined") return false;
  return !!document.hidden;
}

/** True when blur/park or page hide should drop IPC + DOM wake (#14 / #15). */
function windowWorkPaused() {
  return windowPollsPaused || windowOccluded();
}

// Agent Ops / other modules cannot see cpu.js locals — share the gate (#14).
window.__macStatsWindowWorkPaused = windowWorkPaused;
window.__macStatsWindowOccluded = windowOccluded;

/** Drive CSS paint parking for heavy layers while occluded (#14). */
function setDocumentOccluded(occluded) {
  if (typeof document === "undefined" || !document.documentElement) return;
  document.documentElement.classList.toggle("is-occluded", !!occluded);
  // Park the document root so WebKit drops compositor layers while another
  // app is frontmost (macOS often keeps visibilityState=visible).
  try {
    const root = document.documentElement;
    const body = document.body;
    if (occluded) {
      root.style.contentVisibility = "hidden";
      root.style.contain = "strict";
      root.style.pointerEvents = "none";
      if (body) {
        body.style.display = "none";
        body.style.contentVisibility = "hidden";
        body.style.contain = "strict";
      }
    } else {
      root.style.contentVisibility = "";
      root.style.contain = "";
      root.style.pointerEvents = "";
      if (body) {
        body.style.display = "";
        body.style.contentVisibility = "";
        body.style.contain = "";
      }
    }
  } catch (_) {
    /* ignore */
  }
}

/** Drop queued rAF DOM work so blur does not still paint after park (#14). */
function clearPendingDOMUpdates() {
  pendingDOMUpdates = [];
  domUpdateScheduled = false;
  if (domUpdateRafId != null) {
    try {
      cancelAnimationFrame(domUpdateRafId);
    } catch (_) {
      /* ignore */
    }
    domUpdateRafId = null;
  }
}

function scheduleDOMUpdate(updateFn) {
  // Occluded window: do not wake WebKit with rAF batches (#14).
  if (windowWorkPaused()) return;
  pendingDOMUpdates.push(updateFn);
  if (!domUpdateScheduled) {
    domUpdateScheduled = true;
    domUpdateRafId = requestAnimationFrame(() => {
      domUpdateRafId = null;
      domUpdateScheduled = false;
      // Alt-tab between schedule and rAF: drop the batch (#14).
      if (windowWorkPaused()) {
        pendingDOMUpdates = [];
        return;
      }
      // Apply all pending updates in one batch
      pendingDOMUpdates.forEach((fn) => fn());
      pendingDOMUpdates = [];
    });
  }
}

// Track failed attempts before showing "Requires root privileges" hint
const failedAttempts = {
  temperature: 0,
  frequency: 0,
  cpuPower: 0,
  gpuPower: 0
};

// Number of consecutive failures before showing the hint
const FAILED_ATTEMPTS_THRESHOLD = 3;

// Match main metrics poll while the window is focused (#15 restores live cadence).
const TEMPERATURE_UPDATE_INTERVAL_MS = 2000;
let lastTemperatureUpdateMs = 0;

// SVG Ring Gauge Animation
const ringAnimations = new Map();
const CIRCUMFERENCE = 2 * Math.PI * 42; // radius = 42

function updateRingGauge(ringId, percent, key) {
  // Parked / Focused(false): skip SVG invalidation (#14 / #15).
  if (windowWorkPaused()) return;
  const clamped = Math.max(0, Math.min(100, percent));
  const progressEl = document.getElementById(ringId);
  if (!progressEl) return;

  const targetOffset = CIRCUMFERENCE - (clamped / 100) * CIRCUMFERENCE;
  const prev = ringAnimations.get(key);

  if (!prev) {
    ringAnimations.set(key, { current: targetOffset });
    progressEl.style.strokeDashoffset = targetOffset;
    return;
  }

  const diff = Math.abs(prev.current - targetOffset);
  // Skip paints under ~5% of the ring (imperceptible; avoids WebKit invalidation).
  if (diff < CIRCUMFERENCE * 0.05 && prev.current !== CIRCUMFERENCE) {
    return;
  }

  prev.current = targetOffset;
  scheduleDOMUpdate(() => {
    progressEl.style.strokeDashoffset = targetOffset;
  });
}

// Simple value update (no tweening to save CPU)
function updateValue(element, newValue, previousValue, formatter) {
  const formatted = formatter(newValue);
  if (element.textContent !== formatted) {
    element.textContent = formatted;
    return true; // Changed
  }
  return false; // No change
}

// Update chip info from data
function updateChipInfo(chipInfo, uptimeSecs) {
  const chipInfoEl = document.getElementById('chip-info');
  if (!chipInfoEl) return;
  // Design-review feature-cpu-metrics: warm empty chip (Top Processes "None yet · …" parity).
  const chip = String(chipInfo || '').trim() || 'None yet · chip';
  let displayText = chip;
  if (uptimeSecs !== undefined && uptimeSecs > 0) {
    displayText = `${chip} · ${formatUptime(uptimeSecs)}`;
  }
  if (chipInfoEl.textContent !== displayText) {
    chipInfoEl.textContent = displayText;
  }
}

let refreshInterval = null;
/** Main CPU-window poll while focused. Blur / Focused(false) pause the interval (#14 / #15). */
const CPU_WINDOW_REFRESH_MS = 2000;
/** Top Processes list / glance cadence (match PROCESS_CACHE_TTL_SECS in metrics). */
const PROCESS_LIST_REFRESH_MS = 30000;
let discordIconStatusInterval = null;
let invoke = null;
let lastProcessUpdate = 0;
let lastProcessListKey = "";
let isWaitingForData = false; // Track if we're waiting for real data (non-zero usage)
/** Top Processes list filter: all | pinned | hot (Monitors All/Up/Down parity). */
let processesFilterMode = "all";

const PINNED_PROCESS_NAMES_KEY = "pinned_process_names";
const MAX_PINNED_PROCESSES = 6;
const PROCESS_LIST_DISPLAY_CAP = 10;
/** Amber “hot” thresholds — match Top CPU/GPU/RAM glance `.is-hot` washes. */
const PROCESS_HOT_CPU_PCT = 15;
const PROCESS_HOT_GPU_PCT = 15;
const PROCESS_HOT_RAM_BYTES = 1024 * 1024 * 1024;

function isProcessHotMetrics(cpu, gpu, memory) {
  return (
    (Number(cpu) || 0) >= PROCESS_HOT_CPU_PCT ||
    (Number(gpu) || 0) >= PROCESS_HOT_GPU_PCT ||
    (Number(memory) || 0) >= PROCESS_HOT_RAM_BYTES
  );
}

function getPinnedProcessNames() {
  try {
    const raw = localStorage.getItem(PINNED_PROCESS_NAMES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((n) => typeof n === "string" && n.trim())
      .map((n) => n.trim())
      .slice(0, MAX_PINNED_PROCESSES);
  } catch {
    return [];
  }
}

/** Persist pins to ~/.mac-stats/pinned_processes.json for Discord `/processes pinned`. */
function persistPinnedProcessNamesToDisk(names) {
  const invoke = getInvoke();
  if (!invoke) return;
  const cleaned = (names || [])
    .filter((n) => typeof n === "string" && n.trim())
    .map((n) => n.trim())
    .slice(0, MAX_PINNED_PROCESSES);
  invoke("set_pinned_process_names", { names: cleaned }).catch((e) => {
    console.warn("set_pinned_process_names failed", e);
  });
}

function setPinnedProcessNames(names) {
  const cleaned = (names || [])
    .filter((n) => typeof n === "string" && n.trim())
    .map((n) => n.trim())
    .slice(0, MAX_PINNED_PROCESSES);
  localStorage.setItem(PINNED_PROCESS_NAMES_KEY, JSON.stringify(cleaned));
  persistPinnedProcessNamesToDisk(cleaned);
  return cleaned;
}

/**
 * Sync localStorage ↔ disk: UI keeps local favorites; empty WebView hydrates from disk;
 * non-empty local always rewrites disk so Discord sees the same list.
 * Collapsed Top Processes skips this IPC (localStorage seeds pins; expand hydrates) (#14).
 */
async function hydratePinnedProcessNamesFromDisk() {
  // Parked: skip pin hydrate IPC (localStorage already seeds the list) (#14).
  if (windowWorkPaused()) return;
  const invoke = getInvoke();
  if (!invoke) return;
  let disk = [];
  try {
    const raw = await invoke("get_pinned_process_names");
    // Alt-tab during get_pinned_process_names: drop merge / persist (#14).
    if (windowWorkPaused()) return;
    if (Array.isArray(raw)) {
      disk = raw
        .filter((n) => typeof n === "string" && n.trim())
        .map((n) => n.trim())
        .slice(0, MAX_PINNED_PROCESSES);
    }
  } catch (e) {
    if (windowWorkPaused()) return;
    console.warn("get_pinned_process_names failed", e);
    return;
  }
  const local = getPinnedProcessNames();
  if (local.length === 0 && disk.length > 0) {
    localStorage.setItem(PINNED_PROCESS_NAMES_KEY, JSON.stringify(disk));
    return;
  }
  if (local.length > 0) {
    const same =
      local.length === disk.length && local.every((n, i) => n === disk[i]);
    if (!same) {
      persistPinnedProcessNamesToDisk(local);
    }
  }
}

function togglePinnedProcessName(name) {
  if (!name) return getPinnedProcessNames();
  const pins = getPinnedProcessNames();
  const idx = pins.indexOf(name);
  if (idx >= 0) {
    pins.splice(idx, 1);
  } else if (pins.length < MAX_PINNED_PROCESSES) {
    pins.push(name);
  }
  return setPinnedProcessNames(pins);
}

/** Brief ★ flash after pin/unpin (survives list rebuild). */
let processPinFlash = null; // { name, pinned }
let processPinFlashTimer = null;

function clearProcessPinFlashTimers() {
  if (processPinFlashTimer) {
    clearTimeout(processPinFlashTimer);
    processPinFlashTimer = null;
  }
}

function requestProcessPinFlash(name, pinned) {
  if (!name) return;
  processPinFlash = { name, pinned: !!pinned };
  clearProcessPinFlashTimers();
  processPinFlashTimer = setTimeout(() => {
    processPinFlash = null;
    processPinFlashTimer = null;
    document.querySelectorAll(".process-pin.is-just-saved").forEach((el) => {
      el.classList.remove("is-just-saved");
      const isPinned = el.classList.contains("is-pinned");
      el.title = isPinned ? "Unpin" : "Pin favorite";
    });
  }, 1200);
}

function applyProcessPinFlash(list) {
  if (!processPinFlash || !list) return;
  const want = processPinFlash.name;
  const btn = Array.from(list.querySelectorAll(".process-pin")).find(
    (el) => el.getAttribute("data-name") === want
  );
  if (!btn) return;
  btn.classList.add("is-just-saved");
  btn.title = processPinFlash.pinned ? "Pinned" : "Unpinned";
}

/** Brief Copied flash on process name + row wash (survives list rebuild). */
let processNameCopyFlash = null; // { name }
let processNameCopyFlashTimer = null;

function clearProcessNameCopyFlashTimers() {
  if (processNameCopyFlashTimer) {
    clearTimeout(processNameCopyFlashTimer);
    processNameCopyFlashTimer = null;
  }
}

function clearProcessRowCopiedWash(list) {
  const root = list || document.getElementById("process-list");
  if (!root) return;
  root.querySelectorAll(".process-row.is-just-copied").forEach((row) => {
    if (row._processCopiedTimer) {
      clearTimeout(row._processCopiedTimer);
      row._processCopiedTimer = null;
    }
    row.classList.remove("is-just-copied");
    row.removeAttribute("aria-label");
    const prev = row._processCopiedPrevTitle;
    if (prev) row.title = prev;
    else row.removeAttribute("title");
    row._processCopiedPrevTitle = undefined;
  });
}

/** Brief green Copied wash on process row (Disk Cleanup / Debug Log parity). */
function flashProcessRowCopied(row) {
  if (!row) return;
  if (row._processCopiedTimer) {
    clearTimeout(row._processCopiedTimer);
    row._processCopiedTimer = null;
  }
  if (!row._processCopiedPrevTitle && row.hasAttribute("title")) {
    row._processCopiedPrevTitle = row.getAttribute("title") || "";
  }
  row.classList.add("is-just-copied");
  row.title = "Copied";
  row.setAttribute("aria-label", "Copied");
  row._processCopiedTimer = setTimeout(() => {
    row.classList.remove("is-just-copied");
    row._processCopiedTimer = null;
    row.removeAttribute("aria-label");
    const prev = row._processCopiedPrevTitle;
    if (prev) row.title = prev;
    else row.removeAttribute("title");
    row._processCopiedPrevTitle = undefined;
  }, 1600);
}

function requestProcessNameCopyFlash(name) {
  if (!name) return;
  processNameCopyFlash = { name };
  clearProcessNameCopyFlashTimers();
  processNameCopyFlashTimer = setTimeout(() => {
    processNameCopyFlash = null;
    processNameCopyFlashTimer = null;
    document.querySelectorAll("button.process-name.is-just-saved").forEach((el) => {
      el.classList.remove("is-just-saved");
      const n = el.getAttribute("data-name") || "";
      el.textContent = n;
      el.title = "Click to copy name";
    });
    clearProcessRowCopiedWash();
  }, 1600);
}

function applyProcessNameCopyFlash(list) {
  if (!processNameCopyFlash || !list) return;
  const want = processNameCopyFlash.name;
  const btn = Array.from(list.querySelectorAll("button.process-name")).find(
    (el) => el.getAttribute("data-name") === want
  );
  if (!btn) return;
  btn.classList.add("is-just-saved");
  btn.textContent = "Copied";
  btn.title = "Copied";
  const row = btn.closest(".process-row");
  if (row) flashProcessRowCopied(row);
}

async function copyProcessNameFromUi(name) {
  const value = String(name || "").trim();
  if (!value) return false;
  const list = document.getElementById("process-list");
  const existingRow = list
    ? Array.from(list.querySelectorAll(".process-row")).find(
        (el) => el.getAttribute("data-name") === value
      )
    : null;
  if (
    existingRow &&
    (existingRow.classList.contains("is-just-copied") ||
      existingRow.querySelector("button.process-name.is-just-saved"))
  ) {
    return true;
  }
  const ok = await copyTextToClipboard(value);
  if (!ok) {
    alert("Could not copy process name.");
    return false;
  }
  requestProcessNameCopyFlash(value);
  applyProcessNameCopyFlash(list);
  return true;
}

function toggleProcessPinFromUi(name) {
  if (!name) return;
  if (processPinFlash && processPinFlash.name === name) return;
  const before = getPinnedProcessNames().includes(name);
  togglePinnedProcessName(name);
  const after = getPinnedProcessNames().includes(name);
  if (before === after) return;
  requestProcessPinFlash(name, after);
  window._forceProcessUpdate = true;
  if (window.refreshData) window.refreshData();
}

/** Visible process rows after All / Pinned filter. */
function visibleProcessRows(processList) {
  if (!processList) return [];
  return Array.from(processList.querySelectorAll(".process-row")).filter(
    (el) => el.style.display !== "none"
  );
}

/** Focus first visible process row (Details ↓ chain). */
function focusProcessListFirst(listbox) {
  const list = listbox || document.getElementById('process-list');
  if (!list || isProcessesSectionCollapsed()) return false;
  const rows = visibleProcessRows(list);
  if (!rows.length) return false;
  rows.forEach((r, i) => r.setAttribute('tabindex', i === 0 ? '0' : '-1'));
  rows[0].focus();
  if (typeof rows[0].scrollIntoView === 'function') {
    rows[0].scrollIntoView({ block: 'nearest' });
  }
  return true;
}

/** Open a process row + details from a Top Processes glance strip. */
function openProcessFromGlance(pid) {
  if (!pid) return;
  if (typeof window.showDetailsProcessesSections === "function") {
    window.showDetailsProcessesSections();
  }
  if (processesFilterMode !== "all") setProcessesFilterMode("all");
  const list = document.getElementById("process-list");
  if (!list) return;
  const row = list.querySelector(
    `.process-row[data-pid="${CSS.escape(String(pid))}"]`
  );
  if (!row) return;
  const visible = visibleProcessRows(list);
  visible.forEach((r) =>
    r.setAttribute("tabindex", r === row ? "0" : "-1")
  );
  row.focus();
  if (typeof row.scrollIntoView === "function") {
    row.scrollIntoView({ block: "nearest" });
  }
  showProcessDetails(parseInt(pid, 10));
}

/** Highest-GPU process in the current list (Top CPU may differ). */
function pickTopGpuProcess(processes) {
  if (!processes || processes.length === 0) return null;
  let best = null;
  let bestGpu = -1;
  for (const p of processes) {
    const g = Number(p.gpu) || 0;
    if (g > bestGpu) {
      best = p;
      bestGpu = g;
    }
  }
  return best;
}

/** Top CPU glance under Top Processes header (Monitors slowest-summary parity). */
function ensureProcessesTopGlance() {
  const header = document.getElementById("processes-header");
  if (!header) return null;
  let glance = document.getElementById("processes-top-glance");
  if (!glance) {
    glance = document.createElement("div");
    glance.id = "processes-top-glance";
    glance.className = "processes-top-glance";
    glance.hidden = true;
    glance.innerHTML = '<span id="processes-top-glance-text"></span>';
    header.insertAdjacentElement("afterend", glance);
    wireProcessesTopGlanceClick(glance);
  }
  return glance;
}

function isProcessesSectionCollapsed() {
  const section =
    document.getElementById("processes-section") ||
    document.querySelector(
      ".apple-processes, .arch-processes, .swiss-processes, .mat-processes, .cpu-processes, .poster-processes, .processes-section"
    );
  return !!(
    section &&
    (section.classList.contains("collapsed") || section.style.display === "none")
  );
}

/** First Top Processes filter chip when the section is open. */
function focusProcessesFilterChipFirst() {
  const wrap = document.getElementById('processes-filter-chips');
  if (!wrap || isProcessesSectionCollapsed() || !isFilterChipWrapVisible(wrap)) {
    return false;
  }
  const chips = getFilterChipButtons(wrap);
  if (!chips.length) return false;
  return focusFilterChipButton(chips[0]);
}

/** Top Processes filter chip first ↑ → CPU header Refresh when section is open. */
function tryChainProcessesFilterToCpuHeaderRefresh() {
  if (isProcessesSectionCollapsed()) return false;
  const items = getCpuHeaderToolbarItems();
  if (!items.length) return false;
  const target = items[0];
  refreshCpuHeaderToolbarRovingTabindex(target);
  target.focus();
  return true;
}

/** Top Processes filter chip first ↑ → last ring gauge (temperature) when section is open. */
function tryChainProcessesFilterToRingGaugeLast() {
  if (isProcessesSectionCollapsed()) return false;
  const chips = getRingGaugeChips();
  if (!chips.length) return false;
  const target = chips[chips.length - 1];
  refreshRingGaugeRovingTabindex(target);
  target.focus();
  return true;
}

/** Ring gauge last ↓ → first Top Processes filter chip when section is open. */
function tryChainRingGaugeToProcessesFilter() {
  return focusProcessesFilterChipFirst();
}

/** History sparkline last ↓ → first Top Processes filter chip when section is open. */
function tryChainSparklineToProcessesFilter() {
  return focusProcessesFilterChipFirst();
}

/** Top Processes filter chip first ↑ → last history sparkline when section is open. */
function tryChainProcessesFilterToSparklineLast() {
  if (isProcessesSectionCollapsed()) return false;
  const chips = getHistorySparklineChips();
  if (!chips.length) return false;
  const target = chips[chips.length - 1];
  refreshHistorySparklineRovingTabindex(target);
  target.focus();
  return true;
}

/** Details collapsed glance is visible (keep-header collapse; section not fully hidden). */
function isDetailsCollapsedGlanceVisible() {
  if (isDetailsSectionFullyHidden()) return false;
  if (!isDetailsSectionCollapsed()) return false;
  const glance = document.getElementById('details-collapsed-glance');
  return !!(
    glance &&
    !glance.hidden &&
    (glance.getClientRects().length > 0 || glance.offsetParent !== null)
  );
}

function focusDetailsCollapsedGlance() {
  if (!isDetailsCollapsedGlanceVisible()) return false;
  const glance = document.getElementById('details-collapsed-glance');
  glance.focus();
  return true;
}

/** Power strip last ↓ → Details collapsed glance when the grid is collapsed. */
function tryChainPowerStripToDetailsGlance() {
  return focusDetailsCollapsedGlance();
}

/** Details collapsed glance ↑ → last power-strip chip. */
function tryChainDetailsGlanceToPowerStripLast() {
  const chips = getPowerStripChips();
  if (!chips.length) return false;
  const target = chips[chips.length - 1];
  refreshPowerStripRovingTabindex(target);
  target.focus();
  return true;
}

/** Visible Top Processes collapsed glances (keep-header collapse). */
function getVisibleProcessesCollapsedGlances() {
  const out = [];
  for (const id of [
    'processes-top-glance',
    'processes-top-gpu-glance',
    'processes-top-ram-glance',
  ]) {
    const el = document.getElementById(id);
    if (
      el &&
      !el.hidden &&
      el.tabIndex >= 0 &&
      (el.getClientRects().length > 0 || el.offsetParent !== null)
    ) {
      out.push(el);
    }
  }
  return out;
}

function focusProcessesCollapsedGlanceLast() {
  const glances = getVisibleProcessesCollapsedGlances();
  if (!glances.length) return false;
  glances[glances.length - 1].focus();
  return true;
}

/** First processes collapsed glance ↑ → Details collapsed glance. */
function tryChainProcessesGlanceToDetailsGlance() {
  if (!isDetailsCollapsedGlanceVisible()) return false;
  return focusDetailsCollapsedGlance();
}

/** Last processes collapsed glance ↓ → footer toolbar. */
function tryChainProcessesGlanceToFooter() {
  return tryChainFilterChipToFooterFirst();
}

/** Details collapsed glance ↓ → Top Processes filter chips or collapsed glances. */
function tryChainDetailsGlanceToProcesses() {
  if (focusProcessesFilterChipFirst()) return true;
  const glances = getVisibleProcessesCollapsedGlances();
  if (glances.length) {
    glances[0].focus();
    return true;
  }
  return focusProcessListFirst();
}

/** Details grid last when open; collapsed glance when keep-header collapsed. */
function focusDetailsSectionKeyboardTarget() {
  if (isDetailsSectionOpen()) return focusDetailsGridLast();
  return focusDetailsCollapsedGlance();
}

/** CPU header Refresh first ← → Top Processes filter chips when section is open. */
function tryChainCpuHeaderRefreshToProcessesFilter() {
  return focusProcessesFilterChipFirst();
}

function applyProcessesTopGlanceState({ topPid, topName, topCpu, waiting }) {
  const glance = ensureProcessesTopGlance();
  if (!glance) return;
  const text = document.getElementById("processes-top-glance-text");
  if (waiting || topPid == null || !topName) {
    window.__processesTopPid = null;
    glance.classList.remove("is-hot", "is-ok");
    // Collapsed: always show a glance so keep-header is useful (Debug Log / Perplexity parity).
    if (isProcessesSectionCollapsed()) {
      glance.hidden = false;
      // Design-review feature-processes: None yet / warm keep-header (Debug Log parity).
      if (text) text.textContent = "None yet · processes";
      glance.setAttribute("role", "button");
      glance.tabIndex = 0;
      glance.title = "Show Top Processes";
      glance.setAttribute(
        "aria-label",
        "Top Processes. Nothing here yet. Click to expand"
      );
      return;
    }
    glance.hidden = true;
    return;
  }
  window.__processesTopPid = String(topPid);
  glance.hidden = false;
  const cpuStr =
    typeof topCpu === "number" && Number.isFinite(topCpu)
      ? `${topCpu.toFixed(1)}%`
      : "None yet";
  if (text) text.textContent = `Top CPU · ${topName} ${cpuStr}`;
  const cpuHot =
    typeof topCpu === "number" && topCpu >= PROCESS_HOT_CPU_PCT;
  const cpuOk =
    typeof topCpu === "number" &&
    Number.isFinite(topCpu) &&
    topCpu < PROCESS_HOT_CPU_PCT;
  glance.classList.toggle("is-hot", cpuHot);
  // Soft green when top CPU is known and below hot (Details Load/RAM parity).
  glance.classList.toggle("is-ok", cpuOk);
  glance.setAttribute("role", "button");
  glance.tabIndex = 0;
  glance.title = `Click to open ${topName} details`;
  glance.setAttribute(
    "aria-label",
    `Top CPU process ${topName} at ${cpuStr}. Click to open details`
  );
}

function wireProcessesGlanceToolbarChain(glance) {
  if (!glance || glance.dataset.processesGlanceChainWired === "1") return;
  glance.dataset.processesGlanceChainWired = "1";
  glance.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Enter" || e.key === " ") return;
    const glances = getVisibleProcessesCollapsedGlances();
    const idx = glances.indexOf(glance);
    if (idx < 0) return;
    if (e.key === "ArrowUp" || e.key === "k") {
      if (idx === 0) {
        if (tryChainProcessesGlanceToDetailsGlance()) {
          e.preventDefault();
          e.stopPropagation();
        }
      } else {
        glances[idx - 1].focus();
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "j") {
      if (idx === glances.length - 1) {
        if (tryChainProcessesGlanceToFooter()) {
          e.preventDefault();
          e.stopPropagation();
        }
      } else {
        glances[idx + 1].focus();
        e.preventDefault();
        e.stopPropagation();
      }
    }
  });
}

function wireProcessesTopGlanceClick(glance) {
  if (!glance || glance.dataset.topGlanceWired === "1") return;
  glance.dataset.topGlanceWired = "1";
  wireProcessesGlanceToolbarChain(glance);
  const activate = () => {
    if (window.__processesTopPid) {
      openProcessFromGlance(window.__processesTopPid);
      return;
    }
    if (typeof window.showDetailsProcessesSections === "function") {
      window.showDetailsProcessesSections();
    }
  };
  glance.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/** Top GPU glance under Top Processes (Top CPU / GPU-strip parity). */
function ensureProcessesTopGpuGlance() {
  ensureProcessesTopGlance();
  const anchor =
    document.getElementById("processes-top-glance") ||
    document.getElementById("processes-header");
  if (!anchor) return null;
  let glance = document.getElementById("processes-top-gpu-glance");
  if (!glance) {
    glance = document.createElement("div");
    glance.id = "processes-top-gpu-glance";
    glance.className = "processes-top-gpu-glance";
    glance.hidden = true;
    glance.innerHTML = '<span id="processes-top-gpu-glance-text"></span>';
    anchor.insertAdjacentElement("afterend", glance);
    wireProcessesTopGpuGlanceClick(glance);
  }
  return glance;
}

function applyProcessesTopGpuGlanceState({ topPid, topName, topGpu, waiting }) {
  const glance = ensureProcessesTopGpuGlance();
  if (!glance) return;
  const text = document.getElementById("processes-top-gpu-glance-text");
  if (waiting || topPid == null || !topName) {
    glance.hidden = true;
    window.__processesTopGpuPid = null;
    glance.classList.remove("is-hot", "is-ok");
    return;
  }
  window.__processesTopGpuPid = String(topPid);
  glance.hidden = false;
  const gpuNum = Number(topGpu) || 0;
  // Empty GPU: match Top CPU / Top RAM "None yet" (bare em dash reads like missing data).
  const gpuStr = gpuNum >= 0.1 ? `${gpuNum.toFixed(1)}%` : "None yet";
  if (text) text.textContent = `Top GPU · ${topName} ${gpuStr}`;
  const gpuHot = gpuNum >= PROCESS_HOT_GPU_PCT;
  glance.classList.toggle("is-hot", gpuHot);
  // Soft green when top GPU is below hot (Details / Top CPU calm parity).
  glance.classList.toggle("is-ok", !gpuHot);
  glance.setAttribute("role", "button");
  glance.tabIndex = 0;
  glance.title = `Click to open ${topName} details`;
  glance.setAttribute(
    "aria-label",
    `Top GPU process ${topName} at ${gpuStr}. Click to open details`
  );
}

function wireProcessesTopGpuGlanceClick(glance) {
  if (!glance || glance.dataset.topGpuGlanceWired === "1") return;
  glance.dataset.topGpuGlanceWired = "1";
  wireProcessesGlanceToolbarChain(glance);
  const activate = () => openProcessFromGlance(window.__processesTopGpuPid);
  glance.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/** Highest-RAM process in the current list (Top CPU / GPU may differ). */
function pickTopRamProcess(processes) {
  if (!processes || processes.length === 0) return null;
  let best = null;
  let bestMem = -1;
  for (const p of processes) {
    const m = Number(p.memory) || 0;
    if (m > bestMem) {
      best = p;
      bestMem = m;
    }
  }
  return best;
}

/** Top RAM glance under Top Processes (Top CPU / Top GPU parity). */
function ensureProcessesTopRamGlance() {
  ensureProcessesTopGpuGlance();
  const anchor =
    document.getElementById("processes-top-gpu-glance") ||
    document.getElementById("processes-top-glance") ||
    document.getElementById("processes-header");
  if (!anchor) return null;
  let glance = document.getElementById("processes-top-ram-glance");
  if (!glance) {
    glance = document.createElement("div");
    glance.id = "processes-top-ram-glance";
    glance.className = "processes-top-ram-glance";
    glance.hidden = true;
    glance.innerHTML = '<span id="processes-top-ram-glance-text"></span>';
    anchor.insertAdjacentElement("afterend", glance);
    wireProcessesTopRamGlanceClick(glance);
  }
  return glance;
}

function applyProcessesTopRamGlanceState({ topPid, topName, topMem, waiting }) {
  const glance = ensureProcessesTopRamGlance();
  if (!glance) return;
  const text = document.getElementById("processes-top-ram-glance-text");
  if (waiting || topPid == null || !topName) {
    glance.hidden = true;
    window.__processesTopRamPid = null;
    glance.classList.remove("is-hot", "is-ok");
    return;
  }
  window.__processesTopRamPid = String(topPid);
  glance.hidden = false;
  const memNum = Number(topMem) || 0;
  const memStr = memNum > 0 ? formatBytes(memNum) : "None yet";
  if (text) text.textContent = `Top RAM · ${topName} ${memStr}`;
  // Amber wash when resident ≥ 1 GiB (heavy process).
  const ramHot = memNum >= PROCESS_HOT_RAM_BYTES;
  glance.classList.toggle("is-hot", ramHot);
  // Soft green when top RAM is below hot (Details / Top CPU calm parity).
  glance.classList.toggle("is-ok", !ramHot);
  glance.setAttribute("role", "button");
  glance.tabIndex = 0;
  glance.title = `Click to open ${topName} details`;
  glance.setAttribute(
    "aria-label",
    `Top RAM process ${topName} at ${memStr}. Click to open details`
  );
}

function wireProcessesTopRamGlanceClick(glance) {
  if (!glance || glance.dataset.topRamGlanceWired === "1") return;
  glance.dataset.topRamGlanceWired = "1";
  wireProcessesGlanceToolbarChain(glance);
  const activate = () => openProcessFromGlance(window.__processesTopRamPid);
  glance.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/**
 * Hot attention glance under Top Processes (Agent Ops Runs Fail/Slow / AI Chat Errors parity).
 * Visible when the section is open and any listed process hits Hot thresholds.
 */
function ensureProcessesHotAttentionGlance() {
  ensureProcessesTopRamGlance();
  ensureProcessesFilterChips();
  const chips = document.getElementById("processes-filter-chips");
  const ram =
    document.getElementById("processes-top-ram-glance") ||
    document.getElementById("processes-top-gpu-glance") ||
    document.getElementById("processes-top-glance") ||
    document.getElementById("processes-header");
  const list = document.getElementById("process-list");
  let glance = document.getElementById("processes-hot-attention-glance");
  if (!glance) {
    glance = document.createElement("div");
    glance.id = "processes-hot-attention-glance";
    glance.className = "processes-hot-attention-glance";
    glance.hidden = true;
    glance.innerHTML = '<span id="processes-hot-attention-glance-text"></span>';
    if (chips) {
      chips.insertAdjacentElement("beforebegin", glance);
    } else if (ram) {
      ram.insertAdjacentElement("afterend", glance);
    } else if (list?.parentNode) {
      list.parentNode.insertBefore(glance, list);
    } else {
      return null;
    }
    wireProcessesHotAttentionGlanceClick(glance);
  } else if (chips && glance.nextElementSibling !== chips) {
    chips.insertAdjacentElement("beforebegin", glance);
  }
  return glance;
}

function processesFilterAttentionLabel() {
  if (processesFilterMode === "pinned") return "Pinned";
  if (processesFilterMode === "hot") return "Hot";
  return "";
}

/** Filter attention when Pinned/Hot is active (AI Chat / Perplexity Filter parity). */
function ensureProcessesFilterAttentionGlance() {
  const chips = document.getElementById("processes-filter-chips");
  const hot = document.getElementById("processes-hot-attention-glance");
  const ram = document.getElementById("processes-top-ram-glance");
  const gpu = document.getElementById("processes-top-gpu-glance");
  const top =
    document.getElementById("processes-top-glance") ||
    document.getElementById("processes-header");
  const list = document.getElementById("process-list");
  let glance = document.getElementById("processes-filter-attention-glance");
  if (!glance) {
    glance = document.createElement("div");
    glance.id = "processes-filter-attention-glance";
    glance.className = "processes-filter-attention-glance";
    glance.hidden = true;
    glance.innerHTML =
      '<span id="processes-filter-attention-glance-text"></span>';
    if (chips) {
      chips.insertAdjacentElement("beforebegin", glance);
    } else if (hot) {
      hot.insertAdjacentElement("beforebegin", glance);
    } else if (ram) {
      ram.insertAdjacentElement("afterend", glance);
    } else if (gpu) {
      gpu.insertAdjacentElement("afterend", glance);
    } else if (top) {
      top.insertAdjacentElement("afterend", glance);
    } else if (list?.parentNode) {
      list.parentNode.insertBefore(glance, list);
    } else {
      return null;
    }
    wireProcessesFilterAttentionGlanceClick(glance);
  } else if (chips && glance.nextElementSibling !== chips && glance.nextElementSibling !== hot) {
    if (hot && hot.nextElementSibling === chips) {
      hot.insertAdjacentElement("beforebegin", glance);
    } else {
      chips.insertAdjacentElement("beforebegin", glance);
    }
  }
  return glance;
}

function applyProcessesFilterAttentionGlanceState(empty) {
  const glance = ensureProcessesFilterAttentionGlance();
  if (!glance) return false;
  const text = document.getElementById("processes-filter-attention-glance-text");
  const filterLabel = processesFilterAttentionLabel();
  if (empty || !filterLabel) {
    glance.hidden = true;
    glance.classList.remove("is-filter", "is-pinned", "is-hot-filter");
    return false;
  }
  glance.hidden = false;
  glance.classList.add("is-filter");
  glance.classList.toggle("is-pinned", filterLabel === "Pinned");
  glance.classList.toggle("is-hot-filter", filterLabel === "Hot");
  if (text) text.textContent = `Filter · ${filterLabel}`;
  glance.setAttribute("role", "button");
  glance.tabIndex = 0;
  glance.title = `${filterLabel} filter active. Click to show All`;
  glance.setAttribute(
    "aria-label",
    `Top Processes ${filterLabel} filter. Click to clear`
  );
  return true;
}

function activateProcessesFilterAttentionGlance() {
  if (isProcessesSectionCollapsed()) {
    if (typeof window.showDetailsProcessesSections === "function") {
      window.showDetailsProcessesSections();
    }
  }
  setProcessesFilterMode("all");
  const chip =
    document.querySelector(
      '#processes-filter-chips [data-processes-filter="all"]'
    ) || document.getElementById("processes-filter-chips");
  chip?.focus?.();
}

function wireProcessesFilterAttentionGlanceClick(glance) {
  if (!glance || glance.dataset.processesFilterAttentionWired === "1") return;
  glance.dataset.processesFilterAttentionWired = "1";
  const activate = () => activateProcessesFilterAttentionGlance();
  glance.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

function applyProcessesHotAttentionGlanceState(hotCount, empty) {
  const glance = ensureProcessesHotAttentionGlance();
  if (!glance) return;
  const text = document.getElementById("processes-hot-attention-glance-text");
  // Filter attention wins when Pinned/Hot is already active (AI Chat Filter parity).
  if (
    isProcessesSectionCollapsed() ||
    empty ||
    hotCount <= 0 ||
    processesFilterAttentionLabel()
  ) {
    glance.hidden = true;
    glance.classList.remove("has-hot");
    return;
  }
  glance.hidden = false;
  glance.classList.add("has-hot");
  const label = hotCount === 1 ? "1 hot" : `${hotCount} hot`;
  if (text) text.textContent = `Hot · ${label}`;
  glance.setAttribute("role", "button");
  glance.tabIndex = 0;
  glance.title = "Show hot processes only (Hot filter)";
  glance.setAttribute(
    "aria-label",
    `Top Processes has ${label}. Click to open Hot filter`
  );
}

function activateProcessesHotAttentionGlance() {
  if (isProcessesSectionCollapsed()) {
    if (typeof window.showDetailsProcessesSections === "function") {
      window.showDetailsProcessesSections();
    }
  }
  setProcessesFilterMode("hot");
  const list = document.getElementById("process-list");
  const first =
    list?.querySelector(".process-row.is-hot") ||
    visibleProcessRows(list)[0];
  if (first && typeof first.scrollIntoView === "function") {
    const rows = visibleProcessRows(list);
    rows.forEach((r) =>
      r.setAttribute("tabindex", r === first ? "0" : "-1")
    );
    first.scrollIntoView({ block: "nearest" });
    if (typeof first.focus === "function") first.focus();
  } else {
    const chip =
      document.querySelector(
        '#processes-filter-chips [data-processes-filter="hot"]'
      ) || document.getElementById("processes-filter-chips");
    chip?.focus?.();
  }
}

function wireProcessesHotAttentionGlanceClick(glance) {
  if (!glance || glance.dataset.processesHotAttentionWired === "1") return;
  glance.dataset.processesHotAttentionWired = "1";
  const activate = () => activateProcessesHotAttentionGlance();
  glance.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/** Brief Clear → Cleared flash (AI Chat / Ops filter Clear parity). */
function flashProcessesFilterClearBtn(btn) {
  if (!btn) return;
  if (btn._clearFlashTimer) {
    clearTimeout(btn._clearFlashTimer);
    btn._clearFlashTimer = null;
  }
  const idle = btn.dataset.idleLabel || "Clear";
  btn.dataset.idleLabel = idle;
  btn.hidden = false;
  btn.classList.add("is-just-saved");
  btn.textContent = "Cleared";
  btn._clearFlashTimer = setTimeout(() => {
    btn.classList.remove("is-just-saved");
    btn.textContent = idle;
    btn._clearFlashTimer = null;
    syncProcessesFilterClearBtn();
  }, 1600);
}

/** Show Clear beside All·Pinned·Hot when a filter is active (AI Chat Clear parity). */
function syncProcessesFilterClearBtn() {
  const btn = document.getElementById("processes-filter-clear");
  if (!btn) return;
  if (btn._clearFlashTimer) return;
  const active = !!processesFilterAttentionLabel();
  btn.hidden = !active;
  if (!active) {
    btn.classList.remove("is-just-saved");
    btn.textContent = btn.dataset.idleLabel || "Clear";
  }
}

function ensureProcessesFilterClearBtn(wrap) {
  if (!wrap) return null;
  let btn = document.getElementById("processes-filter-clear");
  if (!btn) {
    btn = document.createElement("button");
    btn.type = "button";
    btn.id = "processes-filter-clear";
    btn.className = "processes-filter-clear";
    btn.hidden = true;
    btn.dataset.idleLabel = "Clear";
    btn.setAttribute("aria-label", "Clear filter");
    btn.textContent = "Clear";
    wrap.appendChild(btn);
  }
  btn.title = "Clear filter. Show every process (All)";
  return btn;
}

/** All / Pinned / Hot chips (Monitors All/Up/Down filter parity). */
function ensureProcessesFilterChips() {
  const list = document.getElementById("process-list");
  if (!list || !list.parentNode) return;
  let wrap = document.getElementById("processes-filter-chips");
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.id = "processes-filter-chips";
    wrap.className = "processes-filter-chips";
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "Process list filter");
    wrap.hidden = true;
    wrap.innerHTML =
      '<button type="button" class="processes-filter-chip is-active" data-processes-filter="all" aria-pressed="true" title="Show every process in the list">All</button>' +
      '<button type="button" class="processes-filter-chip" data-processes-filter="pinned" aria-pressed="false" title="Show pinned favorites only">Pinned <span class="processes-filter-count is-zero" data-processes-filter-count="pinned">None yet</span></button>' +
      '<button type="button" class="processes-filter-chip" data-processes-filter="hot" aria-pressed="false" title="Show processes that are hot (CPU ≥15%, GPU ≥15%, or RAM ≥1 GiB)">Hot <span class="processes-filter-count is-zero" data-processes-filter-count="hot">None yet</span></button>';
    list.parentNode.insertBefore(wrap, list);
  } else if (!wrap.querySelector('[data-processes-filter="hot"]')) {
    const hotBtn = document.createElement("button");
    hotBtn.type = "button";
    hotBtn.className = "processes-filter-chip";
    hotBtn.setAttribute("data-processes-filter", "hot");
    hotBtn.setAttribute("aria-pressed", "false");
    hotBtn.title =
      "Show processes that are hot (CPU ≥15%, GPU ≥15%, or RAM ≥1 GiB)";
    hotBtn.innerHTML =
      'Hot <span class="processes-filter-count is-zero" data-processes-filter-count="hot">None yet</span>';
    wrap.appendChild(hotBtn);
  }
  if (wrap.dataset.processesFilterBound !== "1") {
    wrap.dataset.processesFilterBound = "1";
    wrap.addEventListener("click", (e) => {
      const clearBtn =
        e.target &&
        e.target.closest &&
        e.target.closest("#processes-filter-clear, .processes-filter-clear");
      if (clearBtn && wrap.contains(clearBtn)) {
        e.preventDefault();
        e.stopPropagation();
        setProcessesFilterMode("all");
        flashProcessesFilterClearBtn(clearBtn);
        return;
      }
      const btn = e.target && e.target.closest && e.target.closest("[data-processes-filter]");
      if (!btn || !wrap.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      setProcessesFilterMode(btn.getAttribute("data-processes-filter") || "all");
    });
  }
  ensureProcessesFilterClearBtn(wrap);
  syncProcessesFilterClearBtn();
  wireFilterChipToolbarKeyboard(wrap);
}

function normalizeProcessesFilterMode(mode) {
  if (mode === "pinned" || mode === "hot") return mode;
  return "all";
}

function setProcessesFilterMode(mode) {
  const next = normalizeProcessesFilterMode(mode);
  processesFilterMode = next;
  document.querySelectorAll("#processes-filter-chips [data-processes-filter]").forEach((btn) => {
    const on = btn.getAttribute("data-processes-filter") === next;
    btn.classList.toggle("is-active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
  syncProcessesFilterClearBtn();
  applyProcessesListFilter();
}

function processesFilterMissHint() {
  if (processesFilterMode === "hot") {
    return "No process is hot right now (CPU ≥15%, GPU ≥15%, or RAM ≥1 GiB).";
  }
  if (processesFilterMode === "pinned") {
    return "Pin a favorite with ★ or P, or clear the filter.";
  }
  return "Clear the filter to show every process.";
}

function processesFilterMissTitle() {
  if (processesFilterMode === "hot") {
    return "Nothing here yet. Nothing hot";
  }
  if (processesFilterMode === "pinned") {
    return "Nothing here yet. No pins";
  }
  return "Nothing here yet";
}

function syncProcessesFilterMissCalmState(wrap) {
  if (!wrap) return;
  wrap.classList.remove("is-hot-empty", "is-pinned-empty");
  if (processesFilterMode === "hot") wrap.classList.add("is-hot-empty");
  else if (processesFilterMode === "pinned") wrap.classList.add("is-pinned-empty");
  const title = wrap.querySelector(".processes-filter-miss-title");
  if (title) title.textContent = processesFilterMissTitle();
  wrap.title =
    processesFilterMode === "hot"
      ? "Nothing hot. Click Clear filter for All"
      : "Nothing matches this filter. Click Clear filter for All";
}

function ensureProcessesFilterMissState(processList, show) {
  if (!processList) return;
  const existing = processList.querySelector(".processes-filter-miss");
  if (!show) {
    existing?.remove();
    return;
  }
  let wrap = existing;
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.className = "process-empty processes-filter-miss";
    wrap.setAttribute("role", "status");
    wrap.innerHTML =
      `<div class="processes-filter-miss-title"></div>` +
      `<div class="processes-filter-miss-hint"></div>` +
      `<button type="button" class="processes-filter-miss-cta processes-clear-filter">Clear filter</button>`;
    processList.appendChild(wrap);
    wrap.querySelector(".processes-clear-filter")?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      setProcessesFilterMode("all");
      flashProcessesFilterClearBtn(document.getElementById("processes-filter-clear"));
    });
  }
  syncProcessesFilterMissCalmState(wrap);
  const hint = wrap.querySelector(".processes-filter-miss-hint");
  if (hint) hint.textContent = processesFilterMissHint();
}

/** Pinned/Hot counts: zero stays None yet (Agent Ops kind-filter parity). A positive count replaces that word. */
function paintProcessesFilterCount(el, n) {
  if (!el) return;
  const v = Math.max(0, Number(n) || 0);
  el.textContent = v === 0 ? "None yet" : String(v);
  el.classList.toggle("is-zero", v === 0);
}

function applyProcessesListFilter() {
  ensureProcessesFilterChips();
  const chips = document.getElementById("processes-filter-chips");
  const processList = document.getElementById("process-list");
  if (!processList) return;

  const rows = Array.from(processList.querySelectorAll(".process-row"));
  const waiting = !!processList.querySelector(".process-empty:not(.processes-filter-miss)");
  // Stay visible on first paint (theme HTML). A waiting list still shows All · Pinned · Hot.
  if (chips) chips.hidden = false;
  syncProcessesFilterClearBtn();

  let pinnedCount = 0;
  let hotCount = 0;
  rows.forEach((el) => {
    if (el.classList.contains("is-pinned")) pinnedCount++;
    if (el.classList.contains("is-hot")) hotCount++;
  });

  paintProcessesFilterCount(
    document.querySelector('[data-processes-filter-count="pinned"]'),
    pinnedCount
  );
  paintProcessesFilterCount(
    document.querySelector('[data-processes-filter-count="hot"]'),
    hotCount
  );
  document.querySelectorAll("#processes-filter-chips [data-processes-filter]").forEach((btn) => {
    const key = btn.getAttribute("data-processes-filter");
    const hits =
      key === "pinned" ? pinnedCount > 0 : key === "hot" ? hotCount > 0 : false;
    btn.classList.toggle("has-hits", hits);
  });

  if (waiting || rows.length === 0) {
    ensureProcessesFilterMissState(processList, false);
    applyProcessesFilterAttentionGlanceState(true);
    applyProcessesHotAttentionGlanceState(0, true);
    return;
  }

  let visible = 0;
  rows.forEach((el) => {
    const isPinned = el.classList.contains("is-pinned");
    const isHot = el.classList.contains("is-hot");
    let show = true;
    if (processesFilterMode === "pinned") show = isPinned;
    else if (processesFilterMode === "hot") show = isHot;
    el.style.display = show ? "" : "none";
    if (show) visible++;
  });

  const header = processList.querySelector(".process-list-header");
  if (header) header.style.display = visible === 0 ? "none" : "";

  ensureProcessesFilterMissState(processList, visible === 0);
  ensureProcessesListKbHint(processList, visible > 0);
  applyProcessesFilterAttentionGlanceState(false);
  applyProcessesHotAttentionGlanceState(hotCount, false);

  const visibleRows = visibleProcessRows(processList);
  visibleRows.forEach((r, i) => r.setAttribute("tabindex", i === 0 ? "0" : "-1"));
  rows
    .filter((r) => r.style.display === "none")
    .forEach((r) => r.setAttribute("tabindex", "-1"));
}

function mergePinnedProcesses(pinOrder, pinnedLookup, top) {
  const pinned = [];
  const usedNames = new Set();
  for (const name of pinOrder) {
    const fromLookup = (pinnedLookup || []).find((p) => p.name === name);
    const fromTop = (top || []).find((p) => p.name === name);
    const proc = fromLookup || fromTop;
    if (proc) {
      pinned.push(proc);
      usedNames.add(name);
    }
  }
  const rest = (top || []).filter((p) => !usedNames.has(p.name));
  return [...pinned, ...rest].slice(0, PROCESS_LIST_DISPLAY_CAP);
}

// Make refresh available globally for refresh button
window.refreshData = refresh;

let lastMetricsRefreshMs = 0;

async function refresh() {
  // Blur/visibility pause clears the interval; still guard stray invokes (#14).
  if (windowWorkPaused()) return;
  if (!invoke) {
    invoke = getInvoke();
    if (!invoke) {
      console.error("Cannot refresh: Tauri invoke not available");
      return;
    }
  }
  
  try {
    // Force process update on first call (when lastProcessUpdate is 0)
    const isFirstCall = lastProcessUpdate === 0;
    if (isFirstCall && !isProcessesSectionCollapsed()) {
      window._forceProcessUpdate = true;
    }
    
    const data = await invoke("get_cpu_details");
    // Alt-tab during the IPC round-trip: drop DOM/paint so we do not wake
    // WebKit while the shell is parked (#14).
    if (windowWorkPaused()) return;
    lastMetricsRefreshMs = Date.now();
    
    // Update battery/power with the data we just fetched
    updateBatteryPower(data);
    
    // CRITICAL: If we're waiting for real data and we got it, switch to normal interval
    // Match menu bar update frequency (1 second) for consistent CPU usage display
    if (isWaitingForData && data.usage > 0.0) {
      isWaitingForData = false;
      // Clear the fast polling interval
      if (refreshInterval) {
        clearInterval(refreshInterval);
      }
      refreshInterval = setInterval(refresh, CPU_WINDOW_REFRESH_MS);
      console.log("Got real data, switched to normal metrics interval");
    }
    
    // STEP 7: Batch all DOM updates to reduce WebKit rendering
    // Collect all changes first, then apply in one batch
    
    // Update chip info with uptime
    updateChipInfo(data.chip_info, data.uptime_secs);
    
    // Update temperature (gated to TEMPERATURE_UPDATE_INTERVAL_MS; matches main poll)
    const nowMs = Date.now();
    const shouldUpdateTemperature = lastTemperatureUpdateMs === 0 || (nowMs - lastTemperatureUpdateMs >= TEMPERATURE_UPDATE_INTERVAL_MS);
    if (shouldUpdateTemperature) {
      lastTemperatureUpdateMs = nowMs;
    }
    const tempEl = document.getElementById("temperature-value");
    const tempHint = document.getElementById("temperature-hint");
    const tempSubtext = document.getElementById("temperature-subtext");
    const newTemp = Math.round(data.temperature);
    const hasFreshTemp =
      typeof data.temperature === "number" &&
      Number.isFinite(data.temperature) &&
      data.temperature > 0;
    if (hasFreshTemp) {
      previousValues.temperature = data.temperature;
    }
    const heldTemp =
      hasFreshTemp
        ? data.temperature
        : previousValues.temperature > 0
          ? previousValues.temperature
          : 0;
    
    if (shouldUpdateTemperature) {
      if (!data.can_read_temperature) {
        failedAttempts.temperature++;
        // Keep history-seeded / last-known °C — do not wipe to "None yet" on
        // the first open polls before SMC is ready.
        if (heldTemp > 0) {
          const numberText = `${Math.round(heldTemp)}`;
          scheduleDOMUpdate(() => {
            tempEl.innerHTML = `${numberText}<span class="metric-unit">°C</span>`;
            if (tempSubtext) tempSubtext.textContent = `${numberText}°C`;
          });
        } else {
          const currentDisplay = tempEl.textContent.replace(/°C/g, "").trim();
          // Empty Temp ring: match Power / Heat "None yet" (bare em dash reads like missing data).
          if (currentDisplay !== "None yet") {
            scheduleDOMUpdate(() => {
              tempEl.innerHTML = "None yet";
              if (tempSubtext) tempSubtext.textContent = "None yet";
            });
          }
        }
        // Only show hint after multiple failed attempts
        const shouldShowHint =
          heldTemp <= 0 &&
          failedAttempts.temperature >= FAILED_ATTEMPTS_THRESHOLD;
        if (tempHint && tempHint.style.display !== (shouldShowHint ? "block" : "none")) {
          scheduleDOMUpdate(() => {
            tempHint.style.display = shouldShowHint ? "block" : "none";
          });
        }
      } else {
        failedAttempts.temperature = 0;
        if (tempHint && tempHint.style.display !== "none") {
          scheduleDOMUpdate(() => {
            tempHint.style.display = "none";
          });
        }
        // can_read is true. A 0.0 sample is usually a momentary cache miss / lock —
        // not "SMC broken". Keep the last good °C; never show "SMC: No data" here.
        if (heldTemp > 0) {
          const numberText = `${Math.round(heldTemp)}`;
          const currentText = tempEl.textContent.match(/^\d+/)
            ? tempEl.textContent.match(/^\d+/)[0]
            : "";
          if (currentText !== numberText) {
            scheduleDOMUpdate(() => {
              // Only mutate in place when the first child is already a bare number
              // (empty "None yet" / em dash are text nodes too — rebuild with unit).
              const first = tempEl.firstChild;
              if (
                first &&
                first.nodeType === 3 &&
                /^\d+$/.test((first.textContent || "").trim())
              ) {
                first.textContent = numberText;
              } else {
                tempEl.innerHTML = `${numberText}<span class="metric-unit">°C</span>`;
              }
            });
          }
          const thermalLevel = thermalLevelFromCpuDetails({
            ...data,
            temperature: heldTemp,
          });
          const thermalText = thermalLevel
            ? `Thermal: ${thermalLevel}`
            : "Thermal: Nominal";
          if (tempSubtext && tempSubtext.textContent !== thermalText) {
            scheduleDOMUpdate(() => {
              tempSubtext.textContent = thermalText;
            });
          }
        } else if (tempSubtext) {
          // Capability OK but no sample yet — stay quiet, no false "SMC: No data".
          const currentDisplay = tempEl.textContent.replace(/°C/g, "").trim();
          // Empty Temp ring: match Power / Heat "None yet".
          if (currentDisplay !== "None yet") {
            scheduleDOMUpdate(() => {
              tempEl.innerHTML = "None yet";
            });
          }
          if (tempSubtext.textContent !== "None yet") {
            scheduleDOMUpdate(() => {
              tempSubtext.textContent = "None yet";
            });
          }
        }
      }
      // Ring gauge: use held °C so a cache miss does not collapse the ring to empty.
      const ringTemp = data.can_read_temperature && heldTemp > 0 ? heldTemp : 0;
      updateRingGauge("temperature-ring-progress", Math.min(100, ringTemp), 'temperature');
      
      ensureTempStrip();
      const tempStripEl = document.getElementById("temp-strip-value");
      const tempStripCell = document.getElementById("temp-strip");
      // Empty Temp: match Heat / Up "None yet" (bare em dash reads like missing data).
      let tempStripText = "None yet";
      if (data.can_read_temperature && heldTemp > 0) {
        tempStripText = `${Math.round(heldTemp)}°C`;
      }
      if (tempStripEl && tempStripEl.textContent !== tempStripText) {
        scheduleDOMUpdate(() => {
          tempStripEl.textContent = tempStripText;
        });
      }
      if (tempStripCell) {
        const hot =
          data.can_read_temperature &&
          heldTemp > 0 &&
          heldTemp >= 70;
        tempStripCell.classList.toggle("is-hot", hot);
        const title = "Show temperature ring";
        tempStripCell.title = title;
        tempStripCell.setAttribute(
          "aria-label",
          `Temperature ${tempStripText === "None yet" ? "unavailable" : tempStripText}. ${title}`
        );
      }
      // Thermal / heat band on the power strip (OS thermalState, else °C bands)
      ensureThermalStrip();
      const thermalStripEl = document.getElementById("thermal-strip-value");
      const thermalStripCell = document.getElementById("thermal-strip");
      const thermalLevel = thermalLevelFromCpuDetails(data);
      // Empty Heat: match Details glance "None yet" (bare em dash reads like missing data).
      const thermalStripText = thermalLevel || "None yet";
      if (thermalStripEl && thermalStripEl.textContent !== thermalStripText) {
        scheduleDOMUpdate(() => {
          thermalStripEl.textContent = thermalStripText;
        });
      }
      if (thermalStripCell) {
        thermalStripCell.classList.toggle("is-fair", thermalLevel === "Fair");
        thermalStripCell.classList.toggle(
          "is-hot",
          thermalLevel === "Serious" || thermalLevel === "Critical"
        );
        thermalStripCell.classList.toggle(
          "is-critical",
          thermalLevel === "Critical"
        );
        const fromOs =
          typeof data.thermal_state === "string" &&
          ["Nominal", "Fair", "Serious", "Critical"].includes(
            data.thermal_state.trim()
          );
        const title = fromOs
          ? "Apple thermal pressure. Show temperature ring"
          : "Show temperature ring";
        thermalStripCell.title = title;
        thermalStripCell.setAttribute(
          "aria-label",
          `Thermal ${thermalStripText === "None yet" ? "unavailable" : thermalStripText}. ${title}`
        );
      }
    }

    updateLpmStripFromData(data);

    // Update GPU usage (top gauge)
    const gpuUsageEl = document.getElementById("gpu-usage-value");
    const gpuUsageSubtext = document.getElementById("gpu-usage-subtext");
    if (gpuUsageEl) {
      const newGpuUsage = Math.max(0, Math.round(data.gpu_usage || 0));
      const gpuNumberText = `${newGpuUsage}`;
      const gpuCurrentText = gpuUsageEl.textContent.match(/^\d+/)
        ? gpuUsageEl.textContent.match(/^\d+/)[0]
        : "";
      if (gpuCurrentText !== gpuNumberText) {
        scheduleDOMUpdate(() => {
          if (gpuUsageEl.firstChild && gpuUsageEl.firstChild.nodeType === 3) {
            gpuUsageEl.firstChild.textContent = gpuNumberText;
          } else {
            gpuUsageEl.innerHTML = `${gpuNumberText}<span class="metric-unit">%</span>`;
          }
        });
        previousValues.gpuUsage = newGpuUsage;
      }
      if (gpuUsageSubtext) {
        const gpuSubtext = "Live";
        if (gpuUsageSubtext.textContent !== gpuSubtext) {
          scheduleDOMUpdate(() => {
            gpuUsageSubtext.textContent = gpuSubtext;
          });
        }
      }
      updateRingGauge("gpu-usage-ring-progress", data.gpu_usage || 0, "gpu");
      ensureGpuStrip();
      const gpuStripEl = document.getElementById("gpu-strip-value");
      const gpuStripCell = document.getElementById("gpu-strip");
      const gpuPctText = `${newGpuUsage}%`;
      if (gpuStripEl && gpuStripEl.textContent !== gpuPctText) {
        scheduleDOMUpdate(() => {
          gpuStripEl.textContent = gpuPctText;
        });
      }
      if (gpuStripCell) {
        gpuStripCell.classList.toggle("is-hot", newGpuUsage >= 15);
        const title = "Show GPU ring";
        gpuStripCell.title = title;
        gpuStripCell.setAttribute("aria-label", `GPU ${gpuPctText}. ${title}`);
      }
    }

    // Update RAM usage (top gauge — menu-bar / Details parity)
    const ramUsageEl = document.getElementById("ram-usage-value");
    const ramUsageSubtext = document.getElementById("ram-usage-subtext");
    if (ramUsageEl) {
      const ramPctLive =
        typeof data.ram_percent === "number" && Number.isFinite(data.ram_percent)
          ? data.ram_percent
          : null;
      const newRamUsage =
        ramPctLive != null ? Math.max(0, Math.round(ramPctLive)) : null;
      if (newRamUsage != null) {
        const ramNumberText = `${newRamUsage}`;
        const ramCurrentText = ramUsageEl.textContent.match(/^\d+/)
          ? ramUsageEl.textContent.match(/^\d+/)[0]
          : "";
        if (ramCurrentText !== ramNumberText) {
          scheduleDOMUpdate(() => {
            if (ramUsageEl.firstChild && ramUsageEl.firstChild.nodeType === 3) {
              ramUsageEl.firstChild.textContent = ramNumberText;
            } else {
              ramUsageEl.innerHTML = `${ramNumberText}<span class="metric-unit">%</span>`;
            }
          });
          previousValues.ramUsage = newRamUsage;
        }
        const usedBytes = Number(data.ram_used_bytes) || 0;
        const totalBytes = Number(data.ram_total_bytes) || 0;
        let ramSub = "Live";
        if (usedBytes > 0 && totalBytes > 0) {
          ramSub = `${formatBytes(usedBytes)} of ${formatBytes(totalBytes)}`;
        }
        if (ramUsageSubtext && ramUsageSubtext.textContent !== ramSub) {
          scheduleDOMUpdate(() => {
            ramUsageSubtext.textContent = ramSub;
          });
        }
        updateRingGauge("ram-usage-ring-progress", ramPctLive, "ram");
      }
      ensureRamStrip();
      const ramStripEl = document.getElementById("ram-strip-value");
      const ramStripCell = document.getElementById("ram-strip");
      if (ramStripEl || ramStripCell) {
        const pctText =
          newRamUsage != null ? `${newRamUsage}%` : "None yet";
        if (ramStripEl && ramStripEl.textContent !== pctText) {
          scheduleDOMUpdate(() => {
            ramStripEl.textContent = pctText;
          });
        }
        if (ramStripCell) {
          const hot = newRamUsage != null && newRamUsage >= 85;
          ramStripCell.classList.toggle("is-hot", hot);
          const title = "Show RAM ring";
          ramStripCell.title = title;
          ramStripCell.setAttribute(
            "aria-label",
            `RAM ${pctText}. ${title}`
          );
        }
      }
    }

    // Update CPU usage
    const cpuUsageEl = document.getElementById("cpu-usage-value");
    const cpuUsageSubtext = document.getElementById("cpu-usage-subtext");
    // Always show usage as percentage, even if 0 (don't show "-")
    const newUsage = Math.max(0, Math.round(data.usage || 0));
    const numberText = `${newUsage}`;
    // Check if we need to update (extract number from current content)
    const currentText = cpuUsageEl.textContent.match(/^\d+/) ? cpuUsageEl.textContent.match(/^\d+/)[0] : "";
    
    if (currentText !== numberText) {
      scheduleDOMUpdate(() => {
        // OPTIMIZATION Phase 2: Update first text node instead of innerHTML rebuild
        if (cpuUsageEl.firstChild && cpuUsageEl.firstChild.nodeType === 3) {
          cpuUsageEl.firstChild.textContent = numberText;
        } else {
          cpuUsageEl.innerHTML = `${numberText}<span class="metric-unit">%</span>`;
        }
      });
      previousValues.usage = newUsage;
    }
    // Update usage subtext to show "Avg. 10s"
    const usageSubtext = "Avg. 10s";
    if (cpuUsageSubtext.textContent !== usageSubtext) {
      scheduleDOMUpdate(() => {
        cpuUsageSubtext.textContent = usageSubtext;
      });
    }
    
    // Always update ring gauge (it handles first paint and change detection internally)
    updateRingGauge("cpu-usage-ring-progress", data.usage, 'usage');

    ensureCpuStrip();
    const cpuStripEl = document.getElementById("cpu-strip-value");
    const cpuStripCell = document.getElementById("cpu-strip");
    const cpuPctText = `${newUsage}%`;
    if (cpuStripEl && cpuStripEl.textContent !== cpuPctText) {
      scheduleDOMUpdate(() => {
        cpuStripEl.textContent = cpuPctText;
      });
    }
    if (cpuStripCell) {
      cpuStripCell.classList.toggle("is-hot", newUsage >= 50);
      const title = "Show CPU ring";
      cpuStripCell.title = title;
      cpuStripCell.setAttribute("aria-label", `CPU ${cpuPctText}. ${title}`);
    }

    // Update frequency
    const freqEl = document.getElementById("frequency-value");
    const freqHint = document.getElementById("frequency-hint");
    const freqSubtext = document.getElementById("frequency-subtext");
    
    if (!data.can_read_frequency) {
      failedAttempts.frequency++;
      // Keep history-seeded / last-known GHz until IOReport is ready.
      if (previousValues.frequency > 0) {
        const formatted = previousValues.frequency.toFixed(1);
        scheduleDOMUpdate(() => {
          freqEl.innerHTML = `${formatted}<span class="metric-unit">GHz</span>`;
          if (
            !freqSubtext.textContent ||
            freqSubtext.textContent === 'None yet'
          ) {
            freqSubtext.textContent = `${formatted} GHz`;
          }
        });
        updateRingGauge(
          'frequency-ring-progress',
          Math.min(100, (previousValues.frequency / 5.0) * 100),
          'frequency'
        );
      } else if (!freqEl.textContent.includes('None yet')) {
        // Empty Freq ring: match Temp / Power "None yet".
        scheduleDOMUpdate(() => {
          freqEl.innerHTML = 'None yet';
          freqSubtext.textContent = 'None yet';
        });
      }
      // Only show hint after multiple failed attempts
      const shouldShowHint =
        previousValues.frequency <= 0 &&
        failedAttempts.frequency >= FAILED_ATTEMPTS_THRESHOLD;
      if (freqHint.style.display !== (shouldShowHint ? "block" : "none")) {
        scheduleDOMUpdate(() => {
          freqHint.style.display = shouldShowHint ? "block" : "none";
        });
      }
    } else {
      failedAttempts.frequency = 0;
      if (freqHint.style.display !== "none") {
        scheduleDOMUpdate(() => {
          freqHint.style.display = "none";
        });
      }
      const formatted = data.frequency.toFixed(1);
      // Check if we need to update (extract number from current content)
      const currentFreqText = freqEl.textContent.match(/[\d.]+/) ? freqEl.textContent.match(/[\d.]+/)[0] : "";
      
      if (currentFreqText !== formatted) {
        scheduleDOMUpdate(() => {
          // OPTIMIZATION Phase 2: Update first text node instead of innerHTML rebuild
          // Only mutate in place when the first child is already a bare number
          // (empty "None yet" / em dash are text nodes too — rebuild with unit).
          const first = freqEl.firstChild;
          if (
            first &&
            first.nodeType === 3 &&
            /^[\d.]+$/.test((first.textContent || "").trim())
          ) {
            first.textContent = formatted;
          } else {
            freqEl.innerHTML = `${formatted}<span class="metric-unit">GHz</span>`;
          }
        });
        previousValues.frequency = data.frequency;
      }
      // Display P-core and E-core frequencies if available (removed "GHz" to prevent flickering)
      // CRITICAL: Cache last known good values to prevent flickering when values temporarily become 0
      let subtext = freqSubtext.textContent || "None yet"; // Keep current value if no new valid data
      
      // Only update if we have valid P/E core frequencies (both > 0)
      if (data.p_core_frequency && data.p_core_frequency > 0 && data.e_core_frequency && data.e_core_frequency > 0) {
        subtext = `P: ${data.p_core_frequency.toFixed(1)} • E: ${data.e_core_frequency.toFixed(1)}`;
      } else if (data.p_core_frequency && data.p_core_frequency > 0) {
        // Only P-core available
        subtext = `P: ${data.p_core_frequency.toFixed(1)}`;
      } else if (data.e_core_frequency && data.e_core_frequency > 0) {
        // Only E-core available
        subtext = `E: ${data.e_core_frequency.toFixed(1)}`;
      }
      // If neither is available, keep the last known value (don't switch to "None yet" immediately)
      // Only update if subtext actually changed to prevent flickering
      if (freqSubtext.textContent !== subtext) {
        scheduleDOMUpdate(() => {
          freqSubtext.textContent = subtext;
        });
      }
    }
    // Always update ring gauge (it handles first paint and change detection internally)
    updateRingGauge("frequency-ring-progress", Math.min(100, (data.frequency / 5.0) * 100), 'frequency');
    
      ensureFreqStrip();
      const freqStripEl = document.getElementById("freq-strip-value");
      const freqStripCell = document.getElementById("freq-strip");
      // Empty Freq: match Heat / Temp "None yet" (bare em dash reads like missing data).
      let freqStripText = "None yet";
      if (data.can_read_frequency && typeof data.frequency === "number" && data.frequency > 0) {
        freqStripText = data.frequency.toFixed(1);
      }
      if (freqStripEl && freqStripEl.textContent !== freqStripText) {
        scheduleDOMUpdate(() => {
          freqStripEl.textContent = freqStripText;
        });
      }
      if (freqStripCell) {
        const hot =
          data.can_read_frequency &&
          typeof data.frequency === "number" &&
          data.frequency >= 3.5;
        freqStripCell.classList.toggle("is-hot", hot);
        const title = "Show frequency ring";
        freqStripCell.title = title;
        freqStripCell.setAttribute(
          "aria-label",
          `CPU frequency ${freqStripText === "None yet" ? "unavailable" : freqStripText + " GHz"}. ${title}`
        );
      }

    // Update uptime — Details row + battery/power strip
    ensureUptimeStrip();
    const uptimeEl = document.getElementById("uptime-value");
    const uptimeStripEl = document.getElementById("uptime-strip-value");
    const uptimeStripCell = document.getElementById("uptime-strip");
    const uptimeSecs =
      typeof data.uptime_secs === "number" && Number.isFinite(data.uptime_secs)
        ? data.uptime_secs
        : 0;
    // Empty Up: match Details glance "None yet" (bare em dash reads like missing data).
    const uptimeFormatted = uptimeSecs > 0 ? formatUptime(uptimeSecs) : "None yet";
    if (uptimeEl && uptimeEl.textContent !== uptimeFormatted) {
      scheduleDOMUpdate(() => {
        uptimeEl.textContent = uptimeFormatted;
      });
    }
    if (uptimeStripEl && uptimeStripEl.textContent !== uptimeFormatted) {
      scheduleDOMUpdate(() => {
        uptimeStripEl.textContent = uptimeFormatted;
      });
    }
    if (uptimeStripCell) {
      // Soft wash when up ≥ 7 days (long-run awareness; SSD/CPU hot-threshold parity).
      uptimeStripCell.classList.toggle("is-long", uptimeSecs >= 7 * 24 * 3600);
      const title = "Show uptime in Details";
      uptimeStripCell.title = title;
      uptimeStripCell.setAttribute(
        "aria-label",
        `Uptime ${uptimeFormatted === "None yet" ? "unavailable" : uptimeFormatted}. ${title}`
      );
    }

    // System RAM (menu-bar parity) — Details section + battery/power strip
    ensureRamStrip();
    const ramPctEl = document.getElementById("ram-percent-value");
    const ramUsedEl = document.getElementById("ram-used-value");
    const ramTotalEl = document.getElementById("ram-total-value");
    const ramStripEl = document.getElementById("ram-strip-value");
    const ramStripCell = document.getElementById("ram-strip");
    if (ramPctEl || ramUsedEl || ramTotalEl || ramStripEl) {
      const pct =
        typeof data.ram_percent === "number" && Number.isFinite(data.ram_percent)
          ? data.ram_percent
          : null;
      const used = Number(data.ram_used_bytes) || 0;
      const total = Number(data.ram_total_bytes) || 0;
      // Empty RAM: match Details glance "None yet" (bare em dash reads like missing data).
      const pctText = pct != null ? `${pct.toFixed(0)}%` : "None yet";
      const usedText = used > 0 ? formatBytes(used) : "None yet";
      const totalText = total > 0 ? formatBytes(total) : "None yet";
      if (ramPctEl && ramPctEl.textContent !== pctText) {
        scheduleDOMUpdate(() => {
          ramPctEl.textContent = pctText;
        });
      }
      if (ramUsedEl && ramUsedEl.textContent !== usedText) {
        scheduleDOMUpdate(() => {
          ramUsedEl.textContent = usedText;
        });
      }
      if (ramTotalEl && ramTotalEl.textContent !== totalText) {
        scheduleDOMUpdate(() => {
          ramTotalEl.textContent = totalText;
        });
      }
      if (ramStripEl && ramStripEl.textContent !== pctText) {
        scheduleDOMUpdate(() => {
          ramStripEl.textContent = pctText;
        });
      }
      if (ramStripCell) {
        const hot = pct != null && pct >= 85;
        ramStripCell.classList.toggle("is-hot", hot);
        const extra =
          usedText !== "None yet" && totalText !== "None yet"
            ? ` (${usedText} of ${totalText})`
            : "";
        const title = `Show RAM ring${extra}`;
        ramStripCell.title = title;
        ramStripCell.setAttribute("aria-label", `RAM ${pctText}. ${title}`);
      }
    }

    // System SSD (menu-bar parity) — Disk Cleanup section + battery/power strip
    ensureDiskStrip();
    const diskStripEl = document.getElementById("disk-strip-value");
    const diskStripCell = document.getElementById("disk-strip");
    if (diskStripEl || diskStripCell) {
      const diskPct =
        typeof data.disk_percent === "number" && Number.isFinite(data.disk_percent)
          ? data.disk_percent
          : null;
      // Empty SSD: match Details glance "None yet" (bare em dash reads like missing data).
      const diskPctText = diskPct != null ? `${diskPct.toFixed(0)}%` : "None yet";
      if (diskStripEl && diskStripEl.textContent !== diskPctText) {
        scheduleDOMUpdate(() => {
          diskStripEl.textContent = diskPctText;
        });
      }
      if (diskStripCell) {
        const hot = diskPct != null && diskPct >= 85;
        diskStripCell.classList.toggle("is-hot", hot);
        const title = "Show Disk Cleanup";
        diskStripCell.title = title;
        diskStripCell.setAttribute(
          "aria-label",
          `SSD ${diskPctText}. ${title}`
        );
      }
    }

    // Update load averages (simple updates, no tweening)
    const load1El = document.getElementById("load-1");
    const newLoad1 = data.load_1.toFixed(2);
    if (load1El.textContent !== newLoad1) {
      scheduleDOMUpdate(() => {
        load1El.textContent = newLoad1;
      });
      previousValues.load1 = data.load_1;
    }

    const load5El = document.getElementById("load-5");
    const newLoad5 = data.load_5.toFixed(2);
    if (load5El.textContent !== newLoad5) {
      scheduleDOMUpdate(() => {
        load5El.textContent = newLoad5;
      });
      previousValues.load5 = data.load_5;
    }

    const load15El = document.getElementById("load-15");
    const newLoad15 = data.load_15.toFixed(2);
    if (load15El.textContent !== newLoad15) {
      scheduleDOMUpdate(() => {
        load15El.textContent = newLoad15;
      });
      previousValues.load15 = data.load_15;
    }

    // Details collapsed keep-header glance (Load · RAM · Up) + Hot attention when open
    {
      const glanceLoad1 =
        typeof data.load_1 === "number" && Number.isFinite(data.load_1)
          ? data.load_1
          : null;
      const glanceRam =
        typeof data.ram_percent === "number" && Number.isFinite(data.ram_percent)
          ? data.ram_percent
          : null;
      const glanceUpSecs =
        typeof data.uptime_secs === "number" && Number.isFinite(data.uptime_secs)
          ? data.uptime_secs
          : 0;
      applyDetailsCollapsedGlanceState({
        load1: glanceLoad1,
        ramPct: glanceRam,
        // Empty uptime: match Top Processes "None yet" (bare em dash reads like missing data).
        uptime: glanceUpSecs > 0 ? formatUptime(glanceUpSecs) : "None yet",
        waiting: glanceLoad1 == null && glanceRam == null && glanceUpSecs <= 0,
      });
      applyDetailsHotAttentionGlanceState({
        load1: glanceLoad1,
        ramPct: glanceRam,
      });
    }

    // Update power consumption (with caching to prevent flickering)
    const cpuPowerEl = document.getElementById("cpu-power");
    if (!data.can_read_cpu_power) {
      failedAttempts.cpuPower++;
      // Design-review feature-cpu-metrics: keep last watts or None yet.
      // Bare "--:--" after retries looked like a clock, not power (RAM / Up parity).
      const displayText =
        previousValues.cpuPower > 0
          ? `${previousValues.cpuPower.toFixed(1)} W`
          : "None yet";
      if (cpuPowerEl.textContent !== displayText) {
        scheduleDOMUpdate(() => {
          cpuPowerEl.textContent = displayText;
        });
      }
    } else {
      failedAttempts.cpuPower = 0;
      // CRITICAL: Preserve last known good value to prevent flickering
      // Strategy: Only update if backend value > 0, otherwise preserve what we have
      
      // Initialize from DOM on first call if previousValues is 0 (handles page reload)
      if (previousValues.cpuPower === 0 && cpuPowerEl && cpuPowerEl.textContent) {
        const currentText = cpuPowerEl.textContent.trim();
        const match = currentText.match(/(\d+(?:\.\d+)?)\s*W/);
        if (match) {
          const domValue = parseFloat(match[1]);
          if (domValue > 0) {
            previousValues.cpuPower = domValue;
          }
        }
      }
      
      // Use cached value as default
      let cpuPowerValue = previousValues.cpuPower || 0;
      
      // Only update if backend has a valid value > 0
      if (data.cpu_power && data.cpu_power > 0) {
        cpuPowerValue = data.cpu_power;
        previousValues.cpuPower = data.cpu_power;
      }
      // If backend value is 0 or undefined, keep using previousValues (don't reset to 0)
      
      // CRITICAL: Show 1 decimal place to prevent flickering when values are < 1W
      // Math.round() would show 0.3W as "0 W", causing flicker between 0 and actual values
      // Empty: match Details RAM "None yet" until a real sample arrives.
      const formatted =
        cpuPowerValue > 0 ? `${cpuPowerValue.toFixed(1)} W` : "None yet";
      // Only update DOM if value actually changed
      if (cpuPowerEl.textContent !== formatted) {
        scheduleDOMUpdate(() => {
          cpuPowerEl.textContent = formatted;
        });
      }
    }

    const gpuPowerEl = document.getElementById("gpu-power");
    if (!data.can_read_gpu_power) {
      failedAttempts.gpuPower++;
      // Design-review feature-cpu-metrics: keep last watts or None yet.
      // Bare "--:--" after retries looked like a clock, not power (CPU Power parity).
      const displayText =
        previousValues.gpuPower > 0
          ? `${previousValues.gpuPower.toFixed(1)} W`
          : "None yet";
      if (gpuPowerEl.textContent !== displayText) {
        scheduleDOMUpdate(() => {
          gpuPowerEl.textContent = displayText;
        });
      }
    } else {
      failedAttempts.gpuPower = 0;
      // CRITICAL: Preserve last known good value to prevent flickering
      // Strategy: Only update if backend value > 0, otherwise preserve what we have
      
      // Initialize from DOM on first call if previousValues is 0 (handles page reload)
      if (previousValues.gpuPower === 0 && gpuPowerEl && gpuPowerEl.textContent) {
        const currentText = gpuPowerEl.textContent.trim();
        const match = currentText.match(/(\d+(?:\.\d+)?)\s*W/);
        if (match) {
          const domValue = parseFloat(match[1]);
          if (domValue > 0) {
            previousValues.gpuPower = domValue;
          }
        }
      }
      
      // Use cached value as default
      let gpuPowerValue = previousValues.gpuPower || 0;
      
      // Only update if backend has a valid value > 0
      if (data.gpu_power && data.gpu_power > 0) {
        gpuPowerValue = data.gpu_power;
        previousValues.gpuPower = data.gpu_power;
      }
      // If backend value is 0 or undefined, keep using previousValues (don't reset to 0)
      
      // CRITICAL: Show 1 decimal place to prevent flickering when values are < 1W
      // Math.round() would show 0.3W as "0 W", causing flicker between 0 and actual values
      // Empty: match Details RAM "None yet" until a real sample arrives.
      const formatted =
        gpuPowerValue > 0 ? `${gpuPowerValue.toFixed(1)} W` : "None yet";
      // Only update DOM if value actually changed
      if (gpuPowerEl.textContent !== formatted) {
        scheduleDOMUpdate(() => {
          gpuPowerEl.textContent = formatted;
        });
      }
    }

    feedThemeHistoryCharts(data, shouldUpdateTemperature);
    updateRingHotStates(data);
    updatePowerStripHotAttention(data);

    // STEP 7: Update process list on a slow cadence to reduce CPU usage
    // Use document fragment to batch DOM updates and reduce WebKit reflows
    // But allow forced immediate updates when needed (e.g., after force quit, or on initial load)
    const now = Date.now();
    const forceUpdate = window._forceProcessUpdate === true;
    const isInitialLoad = lastProcessUpdate === 0;
    if (forceUpdate || isInitialLoad || now - lastProcessUpdate >= PROCESS_LIST_REFRESH_MS) {
      lastProcessUpdate = now;
      window._forceProcessUpdate = false; // Reset flag after use
      
      const list = document.getElementById("process-list");
      if (!list) return;

      // Collapsed keep-header: glance chips only — skip full list DOM + pinned lookup (#14).
      const processesCollapsed = isProcessesSectionCollapsed();
      let processes =
        data.top_processes && data.top_processes.length > 0
          ? data.top_processes.slice(0, 10)
          : [];
      if (processesCollapsed) {
        const topProc = processes.length > 0 ? processes[0] : null;
        applyProcessesTopGlanceState({
          topPid: topProc?.pid ?? null,
          topName: topProc?.name ?? null,
          topCpu: topProc?.cpu ?? null,
          waiting: processes.length === 0,
        });
        const topGpuProc = pickTopGpuProcess(processes);
        applyProcessesTopGpuGlanceState({
          topPid: topGpuProc?.pid ?? null,
          topName: topGpuProc?.name ?? null,
          topGpu: topGpuProc?.gpu ?? null,
          waiting: processes.length === 0,
        });
        const topRamProc = pickTopRamProcess(processes);
        applyProcessesTopRamGlanceState({
          topPid: topRamProc?.pid ?? null,
          topName: topRamProc?.name ?? null,
          topMem: topRamProc?.memory ?? null,
          waiting: processes.length === 0,
        });
        return;
      }
      
      // Skip DOM update when process list unchanged (avoids reflows and listener churn)
      const pinnedNames = getPinnedProcessNames();
      if (pinnedNames.length > 0) {
        let pinnedLookup = [];
        try {
          pinnedLookup = await invoke("get_processes_by_names", { names: pinnedNames });
        } catch (e) {
          console.warn("get_processes_by_names failed", e);
        }
        // Alt-tab during pinned lookup: drop process-list DOM rebuild (#14).
        if (windowWorkPaused()) return;
        processes = mergePinnedProcesses(pinnedNames, pinnedLookup, processes);
      }
      const processKey = processes.length > 0
        ? `${pinnedNames.join(",")}|` +
          processes
            .map(
              (p) =>
                `${p.pid}:${p.cpu.toFixed(1)}:${(p.gpu || 0).toFixed(1)}:${p.memory || 0}:${p.name}`
            )
            .join("|")
        : `empty|${pinnedNames.join(",")}`;
      if (!forceUpdate && !isInitialLoad && processKey === lastProcessListKey) {
        return;
      }
      lastProcessListKey = processKey;

      const activeRow = document.activeElement?.closest?.(".process-row");
      const listHadFocus = !!(activeRow && list.contains(activeRow));
      const focusPid =
        (activeRow && list.contains(activeRow) && activeRow.getAttribute("data-pid")) ||
        (currentProcessPid !== null ? String(currentProcessPid) : null);
      
      // Use document fragment to batch all DOM updates and reduce reflows
      const fragment = document.createDocumentFragment();

      const colHeader = document.createElement("div");
      colHeader.className = "process-list-header";
      colHeader.setAttribute("aria-hidden", "true");
      const colPin = document.createElement("span");
      colPin.className = "process-list-header-pin";
      colPin.textContent = "★";
      colPin.title = "Pin favorites";
      const colName = document.createElement("span");
      colName.textContent = "Process";
      const colCpu = document.createElement("span");
      colCpu.className = "process-list-header-cpu";
      colCpu.textContent = "CPU";
      const colGpu = document.createElement("span");
      colGpu.className = "process-list-header-gpu";
      colGpu.textContent = "GPU";
      colHeader.appendChild(colPin);
      colHeader.appendChild(colName);
      colHeader.appendChild(colCpu);
      colHeader.appendChild(colGpu);
      fragment.appendChild(colHeader);
      
      const topProc = processes.length > 0 ? processes[0] : null;
      applyProcessesTopGlanceState({
        topPid: topProc?.pid ?? null,
        topName: topProc?.name ?? null,
        topCpu: topProc?.cpu ?? null,
        waiting: processes.length === 0,
      });
      const topGpuProc = pickTopGpuProcess(processes);
      applyProcessesTopGpuGlanceState({
        topPid: topGpuProc?.pid ?? null,
        topName: topGpuProc?.name ?? null,
        topGpu: topGpuProc?.gpu ?? null,
        waiting: processes.length === 0,
      });
      const topRamProc = pickTopRamProcess(processes);
      applyProcessesTopRamGlanceState({
        topPid: topRamProc?.pid ?? null,
        topName: topRamProc?.name ?? null,
        topMem: topRamProc?.memory ?? null,
        waiting: processes.length === 0,
      });

      if (processes.length > 0) {
        let tabIdx = processes.findIndex(
          (p) => focusPid !== null && String(p.pid) === String(focusPid)
        );
        if (tabIdx < 0) tabIdx = 0;
        processes.forEach((proc, i) => {
          const isPinned = pinnedNames.includes(proc.name);
          const isHot = isProcessHotMetrics(proc.cpu, proc.gpu, proc.memory);
          // Empty name: match process details / Agents "Unknown" (bare blank reads like missing data).
          const procNameDisplay = String(proc.name || "").trim() || "Unknown";
          const row = document.createElement("div");
          row.className =
            "process-row" +
            (isPinned ? " is-pinned" : "") +
            (isHot ? " is-hot" : "");
          row.setAttribute("data-pid", String(proc.pid));
          row.setAttribute("data-name", proc.name);
          row.setAttribute("role", "option");
          row.setAttribute("tabindex", i === tabIdx ? "0" : "-1");
          // No row.title: keyboard tips live in #processes-kb-hint under the section title.
          const selected =
            currentProcessPid !== null && Number(proc.pid) === Number(currentProcessPid);
          row.setAttribute("aria-selected", selected ? "true" : "false");
          if (selected) {
            row.classList.add("is-selected");
            row.setAttribute("aria-current", "true");
          }

          const pinBtn = document.createElement("button");
          pinBtn.type = "button";
          pinBtn.className = "process-pin" + (isPinned ? " is-pinned" : "");
          pinBtn.setAttribute(
            "aria-label",
            isPinned ? `Unpin ${procNameDisplay}` : `Pin ${procNameDisplay}`
          );
          pinBtn.setAttribute("aria-pressed", isPinned ? "true" : "false");
          pinBtn.setAttribute("data-name", proc.name);
          pinBtn.title = isPinned ? "Unpin" : "Pin favorite";
          pinBtn.textContent = isPinned ? "★" : "☆";
          
          const name = document.createElement("button");
          name.type = "button";
          name.className = "process-name";
          name.setAttribute("data-name", proc.name);
          name.setAttribute("tabindex", "-1");
          name.title = "Click to copy name";
          name.setAttribute("aria-label", `Copy name ${procNameDisplay}`);
          name.textContent = procNameDisplay;
          
          const usage = document.createElement("div");
          usage.className = "process-usage";
          
          const bar = document.createElement("div");
          bar.className = "process-bar";
          
          const barFill = document.createElement("div");
          barFill.className = "process-bar-fill";
          barFill.style.width = `${Math.min(100, proc.cpu)}%`;
          
          const percent = document.createElement("div");
          percent.className = "process-percent";
          percent.textContent = `${proc.cpu.toFixed(1)}%`;
          
          bar.appendChild(barFill);
          usage.appendChild(bar);
          usage.appendChild(percent);

          const gpuUsage = document.createElement("div");
          gpuUsage.className = "process-usage process-usage-gpu";
          const gpuPct = Number(proc.gpu) || 0;
          const gpuBar = document.createElement("div");
          gpuBar.className = "process-bar process-bar-gpu";
          const gpuFill = document.createElement("div");
          gpuFill.className = "process-bar-fill process-bar-fill-gpu";
          gpuFill.style.width = `${Math.min(100, gpuPct)}%`;
          const gpuPercent = document.createElement("div");
          gpuPercent.className = "process-percent";
          // Empty GPU: match Top GPU glance "None yet" (bare em dash reads like missing data).
          gpuPercent.textContent =
            gpuPct >= 0.1 ? `${gpuPct.toFixed(1)}%` : "None yet";
          gpuBar.appendChild(gpuFill);
          gpuUsage.appendChild(gpuBar);
          gpuUsage.appendChild(gpuPercent);
          
          row.appendChild(pinBtn);
          row.appendChild(name);
          row.appendChild(usage);
          row.appendChild(gpuUsage);
          fragment.appendChild(row);
        });
      } else {
        const emptyMsg = document.createElement("div");
        emptyMsg.className = "process-empty";
        emptyMsg.setAttribute("role", "status");
        // Design-review feature-processes: warmer first paint (Debug Log / Monitors parity).
        emptyMsg.textContent = "Nothing here yet. Loads with this window";
        fragment.appendChild(emptyMsg);
      }
      
      // Single click listener on list (event delegation) instead of per-row listeners
      scheduleDOMUpdate(() => {
        if (!list.dataset.processClickDelegation) {
          list.dataset.processClickDelegation = "true";
          list.setAttribute("role", "listbox");
          list.setAttribute("aria-label", "Top processes");
          if (!list.hasAttribute("tabindex")) {
            list.setAttribute("tabindex", "0");
          }
          list.addEventListener("click", (e) => {
            const pinBtn = e.target.closest(".process-pin");
            if (pinBtn && list.contains(pinBtn)) {
              e.preventDefault();
              e.stopPropagation();
              toggleProcessPinFromUi(pinBtn.getAttribute("data-name"));
              return;
            }
            const nameBtn = e.target.closest("button.process-name");
            if (nameBtn && list.contains(nameBtn)) {
              e.preventDefault();
              e.stopPropagation();
              void copyProcessNameFromUi(nameBtn.getAttribute("data-name"));
              return;
            }
            const row = e.target.closest(".process-row");
            if (row) {
              const pid = row.getAttribute("data-pid");
              if (pid) showProcessDetails(parseInt(pid, 10));
            }
          });
          list.addEventListener("keydown", (e) => {
            const row = e.target.closest(".process-row");
            if (!row || !list.contains(row)) {
              // First arrow/j from listbox chrome focuses first/last row (Monitors parity).
              if (e.target !== list) return;
              if (
                (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') &&
                tryChainListboxToFilterChips(list)
              ) {
                return;
              }
              const rows = visibleProcessRows(list);
              if (!rows.length) return;
              let next = -1;
              if (e.key === "ArrowDown" || e.key === "j" || e.key === "Home") next = 0;
              else if (e.key === "ArrowUp" || e.key === "k" || e.key === "End")
                next = rows.length - 1;
              else return;
              e.preventDefault();
              rows.forEach((r, i) =>
                r.setAttribute("tabindex", i === next ? "0" : "-1")
              );
              rows[next].focus();
              if (typeof rows[next].scrollIntoView === "function") {
                rows[next].scrollIntoView({ block: "nearest" });
              }
              return;
            }
            if (row.style.display === "none") return;
            // Pin button handles its own keys; do not steal from text fields.
            if (e.target.closest && e.target.closest(".process-pin")) return;
            const rows = visibleProcessRows(list);
            const idx = rows.indexOf(row);
            if (idx < 0) return;

            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              const pid = row.getAttribute("data-pid");
              if (pid) showProcessDetails(parseInt(pid, 10));
              return;
            }

            // d opens details (Monitors muscle memory; Enter/Space still work).
            if (e.key === "d" || e.key === "D") {
              e.preventDefault();
              const pid = row.getAttribute("data-pid");
              if (pid) showProcessDetails(parseInt(pid, 10));
              return;
            }

            // P toggles pin on the focused row (mouse still uses ★).
            if (e.key === "p" || e.key === "P") {
              e.preventDefault();
              toggleProcessPinFromUi(row.getAttribute("data-name"));
              return;
            }

            // c copies the process name (PID copy lives in the details hero).
            if (
              (e.key === "c" || e.key === "C") &&
              !e.metaKey &&
              !e.ctrlKey &&
              !e.altKey
            ) {
              e.preventDefault();
              void copyProcessNameFromUi(row.getAttribute("data-name"));
              return;
            }

            // Esc: close process details first, then clear selection (Monitors parity).
            if (e.key === "Escape" || e.key === "Esc") {
              if (!row.classList.contains("is-selected") && document.activeElement !== row) {
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              const modal = document.getElementById("process-details-modal");
              if (modal && modal.style.display !== "none") {
                closeProcessDetailsModal();
                return;
              }
              if (currentProcessPid !== null) {
                currentProcessPid = null;
                syncProcessRowSelection();
              }
              rows.forEach((r) => r.setAttribute("tabindex", "-1"));
              if (rows[0]) rows[0].setAttribute("tabindex", "0");
              row.blur();
              return;
            }

            let next = -1;
            const page = 5;
            if (e.key === "ArrowDown" || e.key === "j") {
              if (
                row.classList.contains("is-selected") &&
                isProcessDetailsModalOpen() &&
                focusProcessDetailHeroFirst()
              ) {
                e.preventDefault();
                return;
              }
              if (idx === rows.length - 1 && tryChainSectionContentToFooter(list)) return;
              next = Math.min(idx + 1, rows.length - 1);
            } else if (e.key === "ArrowUp" || e.key === "k") {
              if (idx === 0 && focusDetailsSectionKeyboardTarget()) {
                e.preventDefault();
                return;
              }
              if (idx === 0 && tryChainListboxToFilterChips(list)) return;
              next = Math.max(idx - 1, 0);
            }
            else if (e.key === "PageDown") next = Math.min(idx + page, rows.length - 1);
            else if (e.key === "PageUp") next = Math.max(idx - page, 0);
            else if (e.key === "Home") next = 0;
            else if (e.key === "End") next = rows.length - 1;
            else return;
            e.preventDefault();
            if (next < 0 || next === idx) return;
            rows.forEach((r, i) => r.setAttribute("tabindex", i === next ? "0" : "-1"));
            rows[next].focus();
            if (typeof rows[next].scrollIntoView === "function") {
              rows[next].scrollIntoView({ block: "nearest" });
            }
          });
        }
        list.replaceChildren();
        list.appendChild(fragment);
        applyProcessPinFlash(list);
        applyProcessNameCopyFlash(list);
        applyProcessesListFilter();
        if (listHadFocus) {
          const visible = visibleProcessRows(list);
          const byPid =
            focusPid &&
            visible.find((r) => r.getAttribute("data-pid") === String(focusPid));
          const target =
            byPid ||
            list.querySelector('.process-row[tabindex="0"]') ||
            visible[0] ||
            null;
          target?.focus();
        }
      });
    }
  } catch (error) {
    console.error("Failed to refresh CPU details", error);
  }
}

// Wait for Tauri to be available.
// Slow polls: a 50ms/100ms loop kept waking the WebView on open (#14).
function waitForTauri(callback, maxAttempts = 40) {
  const invokeFn = getInvoke();

  if (invokeFn) {
    callback(invokeFn);
    return;
  }

  if (maxAttempts > 0) {
    setTimeout(() => waitForTauri(callback, maxAttempts - 1), 500);
  } else {
    // Rare: keep a slow retry so a late IPC bridge still arms metrics (#14).
    console.warn("Tauri API not available yet, continuing to wait...");
    setTimeout(() => waitForTauri(callback, 0), 2000);
  }
}

// Start refreshing when Tauri is ready
function startRefresh() {
  // Don't call refresh() here - it's already called in init() or visibilitychange
  if (refreshInterval) {
    clearInterval(refreshInterval);
  }

  isWaitingForData = true;
  refreshInterval = setInterval(refresh, CPU_WINDOW_REFRESH_MS);
}

function stopRefresh() {
  if (refreshInterval) {
    clearInterval(refreshInterval);
    refreshInterval = null;
  }
}

function setHistoryGpuUnparkedClass(on) {
  try {
    document.documentElement.classList.toggle("is-history-gpu-unparked", !!on);
  } catch (_) {
    /* ignore */
  }
}

/** Sparkline / data-poster GPU: unpark on resume, Refresh, or history hover — not open idle (#14). */
function unparkCpuWindowHistoryGpu() {
  if (windowOccluded() || windowPollsPaused) return;
  setHistoryGpuUnparkedClass(true);
  const hist = window.themeHistory;
  if (hist && typeof hist.unpark === "function") {
    hist.unpark();
  }
  if (typeof window.__macStatsResumeHistoryCharts === "function") {
    window.__macStatsResumeHistoryCharts();
  } else {
    const hc = window.historyCharts;
    if (hc && typeof hc.unpark === "function") hc.unpark();
  }
  window.__macStatsSparklinesUnparked = true;
  wireCpuWindowChromeOnce();
}
window.__macStatsUnparkHistoryGpu = unparkCpuWindowHistoryGpu;

function wireHistoryGpuUnparkOnHoverOnce() {
  if (window.__macStatsHistoryGpuHoverWired) return;
  window.__macStatsHistoryGpuHoverWired = true;
  const onIntent = () => {
    if (window.__macStatsSparklinesUnparked) return;
    unparkCpuWindowHistoryGpu();
  };
  const roots = [
    document.querySelector(".history-section"),
    document.querySelector(".poster-metrics"),
    document.getElementById("gpu-history-chart")?.closest(".history-chart-container"),
  ].filter(Boolean);
  const seen = new Set();
  for (const el of roots) {
    if (seen.has(el)) continue;
    seen.add(el);
    el.addEventListener("pointerenter", onIntent, { passive: true });
    el.addEventListener("focusin", onIntent);
  }
}

/** Keyboard / copy / extra GPU canvas: first Tab/focus or history unpark (#14). */
function wireCpuWindowChromeOnce() {
  if (window.__macStatsCpuChromeWired) return;
  window.__macStatsCpuChromeWired = true;
  wireMetricValueCopy();
  ensureCpuHeaderToolbarKeyboard();
  ensureRingGaugeKeyboard();
  ensureHistorySparklineKeyboard();
  ensureGpuHistoryChart();
  ensureRamHistoryChart();
  ensurePowerStripKeyboard();
}

function wireCpuWindowChromeOnIntentOnce() {
  if (window.__macStatsCpuChromeIntentWired) return;
  window.__macStatsCpuChromeIntentWired = true;
  const run = () => {
    wireCpuWindowChromeOnce();
  };
  document.addEventListener("focusin", run, true);
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Tab" || e.key === "Enter" || e.key === " ") run();
    },
    true
  );
}

/** Idempotent DOM wiring for gauges (#14). Keyboard waits for Tab/focus. */
function wireCpuWindowDomOnce() {
  if (window.__macStatsCpuDomWired) return;
  window.__macStatsCpuDomWired = true;
  initRingGauges();
  wireHistoryGpuUnparkOnHoverOnce();
  alignRingGaugeLabels();
  removeRingsFilterChips();
  ensureRamStripStyles();
  pruneMetricStripChips();
  // Collapse empty HTML shells from localStorage before section intent (#24).
  applyIconPaneVisibilityFromLocalEarly();
  wireCpuWindowChromeOnIntentOnce();
}

/** Version + update-check IPC once (focus / late fallback — not on open idle) (#14). */
function startCpuWindowVersionOnce() {
  if (window.__macStatsCpuVersionArmed) return;
  // Blur before idle fires: do not arm — focus/resume will schedule again (#14).
  if (windowOccluded() || windowPollsPaused) return;
  window.__macStatsCpuVersionArmed = true;
  fetchAppVersion().then((v) => {
    // Alt-tab during version IPC: do not mount tip/update chrome (#14).
    if (windowOccluded() || windowPollsPaused) return;
    showFirstLaunchTip();
    checkForAppUpdate(v);
  });
}

/** Pending open-path first metrics idle (cancel on blur) (#14). */
let metricsOnceIdleHandle = null;
let metricsOnceTimeoutId = null;
/** Pending late-open fallback idle (cancel on blur) (#14). */
let lateOpenIdleHandle = null;
let lateOpenTimeoutId = null;
/** Pending version/update IPC idle (cancel on blur) (#14). */
let versionOnceIdleHandle = null;
let versionOnceTimeoutId = null;
/** Pending after-first sparkline unpark idle (cancel on blur) (#14). */
let afterFirstUnparkIdleHandle = null;
let afterFirstUnparkTimeoutId = null;
/** Pending focus-resume history seed idle (cancel on blur) (#14). */
let historySeedIdleHandle = null;
let historySeedTimeoutId = null;
/** Pending monitoring-features idle (cancel on blur) (#14). */
let monitoringFeaturesIdleHandle = null;
let monitoringFeaturesTimeoutId = null;

function cancelDeferredCpuWindowMetricsOnce() {
  if (
    metricsOnceIdleHandle != null &&
    typeof window.cancelIdleCallback === "function"
  ) {
    try {
      window.cancelIdleCallback(metricsOnceIdleHandle);
    } catch (_) {
      /* ignore */
    }
  }
  metricsOnceIdleHandle = null;
  if (metricsOnceTimeoutId != null) {
    clearTimeout(metricsOnceTimeoutId);
    metricsOnceTimeoutId = null;
  }
}

function cancelDeferredLateOpenFallback() {
  if (
    lateOpenIdleHandle != null &&
    typeof window.cancelIdleCallback === "function"
  ) {
    try {
      window.cancelIdleCallback(lateOpenIdleHandle);
    } catch (_) {
      /* ignore */
    }
  }
  lateOpenIdleHandle = null;
  if (lateOpenTimeoutId != null) {
    clearTimeout(lateOpenTimeoutId);
    lateOpenTimeoutId = null;
  }
}

function cancelDeferredCpuWindowVersionOnce() {
  if (
    versionOnceIdleHandle != null &&
    typeof window.cancelIdleCallback === "function"
  ) {
    try {
      window.cancelIdleCallback(versionOnceIdleHandle);
    } catch (_) {
      /* ignore */
    }
  }
  versionOnceIdleHandle = null;
  if (versionOnceTimeoutId != null) {
    clearTimeout(versionOnceTimeoutId);
    versionOnceTimeoutId = null;
  }
}

function cancelDeferredAfterFirstUnpark() {
  if (
    afterFirstUnparkIdleHandle != null &&
    typeof window.cancelIdleCallback === "function"
  ) {
    try {
      window.cancelIdleCallback(afterFirstUnparkIdleHandle);
    } catch (_) {
      /* ignore */
    }
  }
  afterFirstUnparkIdleHandle = null;
  if (afterFirstUnparkTimeoutId != null) {
    clearTimeout(afterFirstUnparkTimeoutId);
    afterFirstUnparkTimeoutId = null;
  }
}

function cancelDeferredHistorySeed() {
  if (
    historySeedIdleHandle != null &&
    typeof window.cancelIdleCallback === "function"
  ) {
    try {
      window.cancelIdleCallback(historySeedIdleHandle);
    } catch (_) {
      /* ignore */
    }
  }
  historySeedIdleHandle = null;
  if (historySeedTimeoutId != null) {
    clearTimeout(historySeedTimeoutId);
    historySeedTimeoutId = null;
  }
}

function cancelDeferredMonitoringFeaturesOnce() {
  if (
    monitoringFeaturesIdleHandle != null &&
    typeof window.cancelIdleCallback === "function"
  ) {
    try {
      window.cancelIdleCallback(monitoringFeaturesIdleHandle);
    } catch (_) {
      /* ignore */
    }
  }
  monitoringFeaturesIdleHandle = null;
  if (monitoringFeaturesTimeoutId != null) {
    clearTimeout(monitoringFeaturesTimeoutId);
    monitoringFeaturesTimeoutId = null;
  }
  // Allow focus/resume to re-schedule after blur cancel (#14).
  if (!window.__macStatsMonitoringFeaturesArmed) {
    window.__macStatsMonitoringFeaturesScheduled = false;
  }
}

/** Idle-defer version/update IPC; cancel on blur (#14). */
function scheduleCpuWindowVersionOnce(idleTimeoutMs) {
  if (window.__macStatsCpuVersionArmed) return;
  const ms = typeof idleTimeoutMs === "number" ? idleTimeoutMs : 30000;
  cancelDeferredCpuWindowVersionOnce();
  const run = () => {
    versionOnceIdleHandle = null;
    versionOnceTimeoutId = null;
    startCpuWindowVersionOnce();
  };
  if (typeof window.requestIdleCallback === "function") {
    versionOnceIdleHandle = window.requestIdleCallback(run, { timeout: ms });
  } else {
    versionOnceTimeoutId = setTimeout(run, ms);
  }
}

/**
 * First get_cpu_details + refresh interval. Prefer focus/resume so open
 * does not stack IPC with WebView compositor work (#14). #15: do not mark
 * armed until the interval starts, and unpark sparklines after first paint.
 */
function startCpuWindowMetricsOnce() {
  if (window.__macStatsCpuMetricsArmed) return;
  // Blur before idle fires: do not arm — focus/resume will schedule again (#14).
  if (windowWorkPaused()) return;
  // Rings just before first poll — not on open paint (#14).
  wireCpuWindowDomOnce();
  // Reuse ~/.mac-stats/history.json immediately so Freq / Temp / sparklines
  // are not empty while the first live sample arrives.
  void seedThemeHistoryFromBackend();
  // Footer version is compile-time / localStorage — show it on open, not on click.
  startCpuWindowVersionOnce();
  const afterFirst = () => {
    // Parked after IPC: clear so focus can re-arm (#15).
    if (windowWorkPaused()) {
      window.__macStatsCpuMetricsArmed = false;
      return;
    }
    window.__macStatsCpuMetricsArmed = true;
    // Ensure the interval exists even when first usage sample is 0 (#14).
    if (!refreshInterval) startRefresh();
    // Focused open: show history / data-poster canvases (park again on blur) (#15).
    unparkCpuWindowHistoryGpu();
  };
  const immediateInvoke = getInvoke();
  if (immediateInvoke) {
    invoke = immediateInvoke;
    // One-shot first; interval arms after the invoke returns (#14).
    Promise.resolve(refresh()).then(afterFirst).catch(afterFirst);
  } else {
    waitForTauri((invokeFn) => {
      invoke = invokeFn;
      Promise.resolve(refresh()).then(afterFirst).catch(afterFirst);
    });
  }
}

/** Idle-defer first get_cpu_details so open paint does not stack IPC (#14 / #15). */
function scheduleCpuWindowMetricsOnce(idleTimeoutMs) {
  const ms = typeof idleTimeoutMs === "number" ? idleTimeoutMs : 500;
  cancelDeferredCpuWindowMetricsOnce();
  const run = () => {
    metricsOnceIdleHandle = null;
    metricsOnceTimeoutId = null;
    startCpuWindowMetricsOnce();
  };
  if (typeof window.requestIdleCallback === "function") {
    metricsOnceIdleHandle = window.requestIdleCallback(run, { timeout: ms });
  } else {
    metricsOnceTimeoutId = setTimeout(run, ms);
  }
}

// Initialize when DOM and Tauri are ready
function init() {
  // Focused(true) + DOMContentLoaded + load can each call init — arm once (#14).
  if (window.__macStatsCpuWindowInitStarted) return;
  window.__macStatsCpuWindowInitStarted = true;

  // Keep warm PROCESS_CACHE on open — do not force a full process refresh (#14).
  // Late fallback if Focused(true) never arrives (flaky hosts).
  const lateOpenFallback = () => {
    lateOpenIdleHandle = null;
    lateOpenTimeoutId = null;
    // Still paused: skip — focus/resume arms metrics (#14).
    if (windowWorkPaused()) return;
    wireCpuWindowDomOnce();
    startCpuWindowMetricsOnce();
    scheduleMonitoringFeaturesOnce();
  };

  // Already visible on open: arm metrics quickly. Heavy sections wait for
  // capture `?open=` or a click/Tab on section chrome (#14 / #15).
  // Keep scheduling here — Focused(true) can race past load (#14).
  if (!windowOccluded()) {
    scheduleCpuWindowMetricsOnce(500);
    scheduleMonitoringFeaturesOnce();
    return;
  }
  // Hidden at load: short real timer (not a 40-minute wait) (#15).
  lateOpenTimeoutId = setTimeout(lateOpenFallback, 5000);
}

// Initialize ring gauges
function initRingGauges() {
  const rings = ['gpu-usage-ring-progress', 'temperature-ring-progress', 'cpu-usage-ring-progress', 'frequency-ring-progress'];
  rings.forEach(ringId => {
    const el = document.getElementById(ringId);
    if (el) {
      el.style.strokeDasharray = CIRCUMFERENCE;
      el.style.strokeDashoffset = CIRCUMFERENCE;
    }
  });
}

/**
 * Ring titles match sparkline captions: CPU · GPU · FREQ · TEMP.
 * Themes ship Freq / Temp. Older shells still say Frequency / Temperature;
 * CSS uppercases those to long words that no longer line up under the gauges.
 */
function alignRingGaugeLabels() {
  const section = getRingGaugeSection();
  if (!section) return;
  const map = {
    frequency: { text: 'Freq', title: 'Frequency' },
    freq: { text: 'Freq', title: 'Frequency' },
    temperature: { text: 'Temp', title: 'Temperature' },
    temp: { text: 'Temp', title: 'Temperature' },
  };
  section.querySelectorAll('.metric-label').forEach((el) => {
    const key = (el.textContent || '').trim().toLowerCase();
    const next = map[key];
    if (!next) return;
    if (el.textContent !== next.text) el.textContent = next.text;
    if (!el.getAttribute('title')) el.title = next.title;
  });
}

/** Inject GPU sparkline when a theme shell still ships only CPU · Freq · Temp. */
function ensureGpuHistoryChart() {
  if (document.getElementById('gpu-history-chart')) return;
  const cpuCanvas = document.getElementById('usage-history-chart');
  const freqContainer = document.getElementById('frequency-history-chart')?.closest(
    '.history-chart-container'
  );
  if (!cpuCanvas || !freqContainer) return;
  const gpuContainer = document.createElement('div');
  gpuContainer.className = 'history-chart-container';
  gpuContainer.setAttribute('aria-label', 'GPU usage history');
  const caption = document.createElement('span');
  caption.className = 'history-chart-caption';
  caption.textContent = 'GPU';
  const canvas = document.createElement('canvas');
  canvas.className = 'history-chart';
  canvas.id = 'gpu-history-chart';
  canvas.width = 1;
  canvas.height = 1;
  gpuContainer.appendChild(caption);
  gpuContainer.appendChild(canvas);
  freqContainer.parentNode.insertBefore(gpuContainer, freqContainer);
  ensureHistoryFiveColStyle();
  // Do not call themeHistory.init() here — that unparks sparkline GPU
  // buffers on open. Chart-line stays parked until focus / late idle (#14).
}

/** Inject RAM sparkline when a theme shell still ships only CPU · GPU · Freq · Temp (#27). */
function ensureRamHistoryChart() {
  if (document.getElementById('ram-history-chart')) return;
  const gpuContainer = document.getElementById('gpu-history-chart')?.closest(
    '.history-chart-container'
  );
  const freqContainer = document.getElementById('frequency-history-chart')?.closest(
    '.history-chart-container'
  );
  const anchor = gpuContainer || freqContainer;
  if (!anchor || !anchor.parentNode) return;
  const ramContainer = document.createElement('div');
  ramContainer.className = 'history-chart-container';
  ramContainer.setAttribute('aria-label', 'RAM usage history');
  const caption = document.createElement('span');
  caption.className = 'history-chart-caption';
  caption.textContent = 'RAM';
  const canvas = document.createElement('canvas');
  canvas.className = 'history-chart';
  canvas.id = 'ram-history-chart';
  canvas.width = 1;
  canvas.height = 1;
  ramContainer.appendChild(caption);
  ramContainer.appendChild(canvas);
  if (gpuContainer && gpuContainer.nextSibling) {
    gpuContainer.parentNode.insertBefore(ramContainer, gpuContainer.nextSibling);
  } else if (freqContainer) {
    freqContainer.parentNode.insertBefore(ramContainer, freqContainer);
  } else {
    anchor.parentNode.appendChild(ramContainer);
  }
  ensureHistoryFiveColStyle();
}

function ensureHistoryFiveColStyle() {
  let style = document.getElementById('mac-stats-history-five-col');
  if (!style) {
    style = document.createElement('style');
    style.id = 'mac-stats-history-five-col';
    document.head.appendChild(style);
  }
  style.textContent = `
    .history-section:has(#ram-history-chart),
    .history-section:has(#gpu-history-chart) {
      grid-template-columns: repeat(5, minmax(0, 1fr)) !important;
    }
    .apple-metrics:has(#ram-usage-value),
    .cpu-metrics:has(#ram-usage-value),
    .metrics-grid:has(#ram-usage-value),
    .arch-metrics:has(#ram-usage-value),
    .swiss-metrics:has(#ram-usage-value),
    .mat-metrics:has(#ram-usage-value),
    .poster-metrics:has(#ram-usage-value) {
      grid-template-columns: repeat(5, minmax(0, 1fr)) !important;
    }
  `;
  document.getElementById('mac-stats-history-four-col')?.remove();
}

function feedThemeHistoryCharts(data, _includeTemperature) {
  if (!sparklineHistoryReady) return;
  ensureGpuHistoryChart();
  ensureRamHistoryChart();
  const usage =
    typeof data?.usage === 'number' && Number.isFinite(data.usage)
      ? data.usage
      : null;
  const gpu =
    typeof data?.gpu_usage === 'number' && Number.isFinite(data.gpu_usage)
      ? Math.max(0, data.gpu_usage)
      : null;
  const ram =
    typeof data?.ram_percent === 'number' && Number.isFinite(data.ram_percent)
      ? Math.max(0, data.ram_percent)
      : null;
  const freq =
    typeof data?.frequency === 'number' &&
    Number.isFinite(data.frequency) &&
    data.frequency > 0
      ? data.frequency
      : null;
  // Feed every refresh when we have a reading. Do not gate on the 3s DOM throttle —
  // that left the Temp sparkline empty while the gauge already showed °C.
  const temp =
    typeof data?.temperature === 'number' &&
    Number.isFinite(data.temperature) &&
    data.temperature > 0
      ? data.temperature
      : null;

  // themeHistory aliases (appleHistory, darkHistory, …) are the same object —
  // only call each API once or the buffer fills with duplicate samples.
  const seen = new Set();
  const handlers = [window.posterCharts, window.themeHistory].filter((h) => {
    if (!h || seen.has(h)) return false;
    seen.add(h);
    return true;
  });
  for (const h of handlers) {
    if (usage !== null && typeof h.updateUsage === 'function') h.updateUsage(usage);
    if (gpu !== null) {
      if (typeof h.updateGpu === 'function') h.updateGpu(gpu);
      else if (typeof h.updateGpuUsage === 'function') h.updateGpuUsage(gpu);
    }
    if (ram !== null) {
      if (typeof h.updateRam === 'function') h.updateRam(ram);
      else if (typeof h.updateRamUsage === 'function') h.updateRamUsage(ram);
    }
    if (freq !== null && typeof h.updateFrequency === 'function') {
      h.updateFrequency(freq);
    }
    if (temp !== null && typeof h.updateTemperature === 'function') {
      h.updateTemperature(temp);
    }
  }
}

/** Gauge metrics belong on the rings — not duplicated on the battery row. LPM stays on the strip. */
const METRIC_STRIP_CHIP_IDS = [
  'cpu-strip',
  'ram-strip',
  'gpu-strip',
  'temp-strip',
  'thermal-strip',
  'freq-strip',
  'disk-strip',
  'uptime-strip',
];

function pruneMetricStripChips() {
  for (const id of METRIC_STRIP_CHIP_IDS) {
    document.getElementById(id)?.remove();
  }
}

/** Inject click-to-copy styles for ring metric values + battery/power strip (all themes; flash via ::after so refresh can keep updating the number). */
function ensureMetricValueCopyStyles() {
  if (document.getElementById('mac-stats-metric-copy-styles')) return;
  const style = document.createElement('style');
  style.id = 'mac-stats-metric-copy-styles';
  style.textContent = `
    .metric-value[data-metric-copy="1"],
    .battery-level[data-metric-copy="1"],
    .power-value[data-metric-copy="1"] {
      cursor: pointer;
      border-radius: 8px;
      outline: none;
      transition: background-color 0.2s ease, box-shadow 0.2s ease;
    }
    /* Flow-layout themes (Apple rings): need a containing block for Copied ::after.
       Absolute-centered themes (data-poster, dark, …) must keep position:absolute —
       overriding to relative + top:50% shifted GPU/Freq/Temp down vs CPU. */
    .metric-card > .metric-value[data-metric-copy="1"],
    .battery-level[data-metric-copy="1"],
    .power-value[data-metric-copy="1"] {
      position: relative;
    }
    /* Accent glow on --panel — never mix into #ffffff (white slab on dark tiles, #22).
       Opaque color-mix only; flat 1px ring (no soft blur shadow — Graphics and Media, #14). */
    .metric-value[data-metric-copy="1"]:hover,
    .battery-level[data-metric-copy="1"]:hover,
    .power-value[data-metric-copy="1"]:hover {
      background-color: color-mix(in srgb, var(--accent, #0a84ff) 18%, var(--panel, var(--bg, #1c1c1e)));
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent, #0a84ff) 42%, var(--panel, var(--bg, #1c1c1e)));
    }
    .metric-value[data-metric-copy="1"]:focus-visible,
    .battery-level[data-metric-copy="1"]:focus-visible,
    .power-value[data-metric-copy="1"]:focus-visible {
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent, #0a84ff) 55%, var(--panel, var(--bg, #1c1c1e)));
    }
    /* Opaque wash — glass alpha stays in Graphics and Media (#14). */
    .metric-value[data-metric-copy="1"].is-just-copied,
    .battery-level[data-metric-copy="1"].is-just-copied,
    .power-value[data-metric-copy="1"].is-just-copied {
      background-color: color-mix(in srgb, var(--accent, #0a84ff) 24%, var(--panel, var(--bg, #1c1c1e)));
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent, #0a84ff) 48%, var(--panel, var(--bg, #1c1c1e)));
    }
    .metric-value[data-metric-copy="1"].is-just-copied::after,
    .battery-level[data-metric-copy="1"].is-just-copied::after,
    .power-value[data-metric-copy="1"].is-just-copied::after {
      content: "Copied";
      position: absolute;
      /* Center above the value. No CSS translate (#14). */
      left: 0;
      right: 0;
      bottom: calc(100% + 4px);
      width: max-content;
      margin-inline: auto;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.02em;
      line-height: 1;
      padding: 3px 7px;
      border-radius: 999px;
      white-space: nowrap;
      color: var(--text, #fff);
      background: color-mix(in srgb, var(--accent, #0a84ff) 55%, #1c1c1e);
      pointer-events: none;
      z-index: 4;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Normalize metric / battery / power text for clipboard (e.g. "42%", "3.2 GHz", "58°C", "12.3 W").
 * Skips empty / em-dash / N/A / -- placeholders.
 */
function metricValueCopyText(el) {
  if (!el) return '';
  let raw = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (!raw || raw === '—' || raw.startsWith('—')) return '';
  if (/^(N\/A|--|–|--:--|None yet)$/i.test(raw)) return '';
  if (/^--\s*W$/i.test(raw) || /^–\s*W$/i.test(raw)) return '';
  // Prefer a space before unit when the unit is a sibling span (GHz / % / °C).
  const unit = el.querySelector?.('.metric-unit');
  if (unit) {
    const unitText = (unit.textContent || '').trim();
    const num = raw.replace(unitText, '').trim();
    if (num && unitText) return `${num} ${unitText}`.replace(/\s+/g, ' ').trim();
  }
  return raw;
}

async function copyMetricValueFromUi(el) {
  if (!el || el.classList.contains('is-just-copied')) return false;
  const value = metricValueCopyText(el);
  if (!value) return false;
  const ok = await copyTextToClipboard(value);
  if (!ok) {
    alert('Could not copy metric value.');
    return false;
  }
  el.classList.add('is-just-copied');
  el.setAttribute('aria-label', 'Copied');
  const prevTitle = el.getAttribute('data-copy-title') || el.title || 'Click to copy';
  el.title = 'Copied';
  window.setTimeout(() => {
    el.classList.remove('is-just-copied');
    el.title = prevTitle;
    el.removeAttribute('aria-label');
  }, 1600);
  return true;
}

/**
 * Wire ring metric values + battery/power strip for click / Enter / Space copy.
 * Skip CPU % — `#cpu-usage-card` already toggles Details / Top Processes on click;
 * copy+stopPropagation there stole that behavior (v0.1.513).
 */
function wireMetricValueCopy() {
  ensureMetricValueCopyStyles();
  const ids = [
    'gpu-usage-value',
    'ram-usage-value',
    'frequency-value',
    'temperature-value',
    'battery-level',
    'power-value',
  ];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el || el.dataset.metricCopyWired === '1') continue;
    el.dataset.metricCopyWired = '1';
    el.dataset.metricCopy = '1';
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    const title = 'Click to copy';
    el.title = title;
    el.setAttribute('data-copy-title', title);
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      copyMetricValueFromUi(el);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      copyMetricValueFromUi(el);
    });
  }
}

/** Ring tiles clip or spill 26–48px "None yet". Shrink that empty label; restore theme size for live numbers. */
function syncMetricEmptyLabels() {
  const values = document.querySelectorAll('.metric-value');
  if (!values.length) return;
  values.forEach((el) => {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    el.classList.toggle('is-empty-label', text === 'None yet');
  });
}

function wireMetricEmptyLabels() {
  const roots = document.querySelectorAll(
    '.poster-metrics, .apple-metrics, .metrics-grid, .swiss-metrics, .mat-metrics, .cpu-metrics, .arch-metrics'
  );
  if (!roots.length) {
    syncMetricEmptyLabels();
    return;
  }
  if (document.body.dataset.metricEmptyWired === '1') {
    syncMetricEmptyLabels();
    return;
  }
  document.body.dataset.metricEmptyWired = '1';
  syncMetricEmptyLabels();
  const obs = new MutationObserver(() => syncMetricEmptyLabels());
  roots.forEach((root) => {
    obs.observe(root, { childList: true, characterData: true, subtree: true });
  });
}

/** Minimal battery/power strip layout (no duplicate CPU/RAM/GPU chips). */
function ensureRamStripStyles() {
  if (document.getElementById('mac-stats-ram-strip-styles')) return;
  const style = document.createElement('style');
  style.id = 'mac-stats-ram-strip-styles';
  style.textContent = `
    #battery-power-strip {
      flex-wrap: wrap;
      gap: 8px 12px;
    }
    /* Opaque washes — mix into --panel so Data Poster / dark shells stay dark (#23).
       Was Apple #ececf1 (reads as white pills on the poster field). */
    .battery-info.is-low {
      border-radius: 8px;
      padding: 2px 6px;
      margin: -2px -6px;
      background-color: color-mix(in srgb, #ff9f0a 16%, var(--panel, #ececf1));
      box-shadow: none;
      transition: background-color 0.2s ease, border-color 0.2s ease;
    }
    /* Healthy battery calm (Ready / Monitors all-up / ring soft 7% parity). */
    .battery-info.is-ok:not(.is-low) {
      border-radius: 8px;
      padding: 2px 6px;
      margin: -2px -6px;
      background-color: color-mix(in srgb, #34c759 7%, var(--panel, #ececf1));
      box-shadow: none;
      transition: background-color 0.2s ease, border-color 0.2s ease;
    }
    #battery-power-strip.is-lpm-highlight {
      background-color: color-mix(in srgb, #30d158 16%, var(--panel, #ececf1));
      border-radius: 10px;
      box-shadow: none;
      transition: background-color 0.2s ease, border-color 0.2s ease;
    }
    .lpm-info {
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      border-radius: 8px;
      padding: 2px 6px;
      margin: -2px -6px;
      outline: none;
      transition: background-color 0.2s ease, border-color 0.2s ease;
    }
    .lpm-info:hover {
      background-color: color-mix(in srgb, var(--accent, #0a84ff) 12%, var(--panel, #ececf1));
    }
    .lpm-info:focus-visible {
      box-shadow: none;
      outline: 2px solid color-mix(in srgb, var(--accent, #0a84ff) 55%, var(--panel, #ececf1));
      outline-offset: 2px;
    }
    /* LPM Off calm (Ready / battery / Monitors all-up soft 7% parity). */
    .lpm-info.is-ok:not(.is-on):not(.is-lpm-error) {
      background-color: color-mix(in srgb, #34c759 7%, var(--panel, #ececf1));
      box-shadow: none;
    }
    /* Power low-draw calm (Ready / battery / LPM Off soft 7% parity). */
    .power-info.is-ok:not(.is-hot) {
      border-radius: 8px;
      padding: 2px 6px;
      margin: -2px -6px;
      background-color: color-mix(in srgb, #34c759 7%, var(--panel, #ececf1));
      box-shadow: none;
      transition: background-color 0.2s ease, border-color 0.2s ease;
    }
    .power-info.is-hot {
      border-radius: 8px;
      padding: 2px 6px;
      margin: -2px -6px;
      background-color: color-mix(in srgb, #ff9f0a 16%, var(--panel, #ececf1));
      box-shadow: none;
      transition: background-color 0.2s ease, border-color 0.2s ease;
    }
    /* Time-remaining healthy calm (Ready / battery / LPM / Power soft 7% parity). */
    .time-remaining.is-ok:not(.is-low) {
      border-radius: 8px;
      padding: 2px 6px;
      margin: -2px -6px;
      background-color: color-mix(in srgb, #34c759 7%, var(--panel, #ececf1));
      box-shadow: none;
      transition: background-color 0.2s ease, border-color 0.2s ease;
      opacity: 1;
    }
    .time-remaining.is-low {
      border-radius: 8px;
      padding: 2px 6px;
      margin: -2px -6px;
      background-color: color-mix(in srgb, #ff9f0a 16%, var(--panel, #ececf1));
      box-shadow: none;
      transition: background-color 0.2s ease, border-color 0.2s ease;
      opacity: 1;
    }
    .lpm-info.is-on {
      background-color: color-mix(in srgb, #30d158 16%, var(--panel, #ececf1));
      box-shadow: none;
    }
    .lpm-info.is-on .lpm-value {
      color: #248a3d;
    }
    .lpm-toggle {
      position: relative;
      flex-shrink: 0;
      width: 34px;
      height: 18px;
      border-radius: 999px;
      /* Opaque track — mix into --panel (not Apple #ececf1) so dark themes stay dark (#23). */
      background: color-mix(in srgb, var(--muted, #888) 22%, var(--panel, #ececf1));
      border: 1px solid color-mix(in srgb, var(--muted, #888) 28%, var(--panel, #ececf1));
      box-shadow: none;
      transition: background-color 0.2s ease, border-color 0.2s ease;
    }
    .lpm-toggle::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #fff;
      box-shadow: none;
      /* No transform tween — a transform layer stays in Graphics and Media (#14). */
    }
    .lpm-info.is-on .lpm-toggle {
      background: color-mix(in srgb, #30d158 85%, #ffffff);
      border-color: color-mix(in srgb, #248a3d 40%, #ffffff);
      box-shadow: none;
    }
    .lpm-info.is-on .lpm-toggle::after {
      left: 18px;
      transform: none;
    }
    /* Opaque type — glass alpha stays in Graphics and Media (#14). */
    .lpm-info.is-busy {
      opacity: 1;
      pointer-events: none;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
    }
    .lpm-info.is-busy .lpm-label,
    .lpm-info.is-busy .lpm-value {
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
    }
    .lpm-info.is-on.is-busy .lpm-value {
      /* Was opacity 0.72 on #248a3d over the near-white wash. */
      color: color-mix(in srgb, #248a3d 72%, #ffffff);
    }
    body.theme-data-poster .lpm-info.is-busy,
    body.theme-dark .lpm-info.is-busy,
    body.theme-neon .lpm-info.is-busy,
    body.theme-futuristic .lpm-info.is-busy,
    body.theme-data-poster .lpm-info.is-busy .lpm-label,
    body.theme-dark .lpm-info.is-busy .lpm-label,
    body.theme-neon .lpm-info.is-busy .lpm-label,
    body.theme-futuristic .lpm-info.is-busy .lpm-label,
    body.theme-data-poster .lpm-info.is-busy .lpm-value,
    body.theme-dark .lpm-info.is-busy .lpm-value,
    body.theme-neon .lpm-info.is-busy .lpm-value,
    body.theme-futuristic .lpm-info.is-busy .lpm-value {
      /* Was opacity 0.72 on inherit (~92% white) → ~66% white; mix on #0b0b10 (was early #0e0e14). */
      color: color-mix(in srgb, #ffffff 66%, #0b0b10);
    }
    body.theme-data-poster .lpm-info.is-on.is-busy .lpm-value,
    body.theme-dark .lpm-info.is-on.is-busy .lpm-value,
    body.theme-neon .lpm-info.is-on.is-busy .lpm-value,
    body.theme-futuristic .lpm-info.is-on.is-busy .lpm-value {
      color: color-mix(in srgb, #248a3d 72%, #0b0b10);
    }
    .lpm-info.is-lpm-flash {
      box-shadow: none;
      outline: 2px solid color-mix(in srgb, #30d158 55%, var(--panel, #ececf1));
      outline-offset: 2px;
    }
    .lpm-info.is-lpm-error {
      background-color: color-mix(in srgb, #ff9f0a 14%, var(--panel, #ececf1));
      box-shadow: none;
    }
    .lpm-label {
      color: var(--muted);
      font-size: 11px;
      letter-spacing: -0.01em;
      white-space: nowrap;
    }
    .lpm-value {
      font-weight: 650;
      letter-spacing: -0.01em;
      color: var(--text);
    }
    /* Opaque type — glass alpha stays in Graphics and Media (#14). */
    .power-strip-kb-hint {
      display: none;
      margin: 2px 0 0;
      font-size: 11px;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
      opacity: 1;
      width: 100%;
      flex-basis: 100%;
    }
    /* Opaque flash wash — was color-mix(…, transparent) glass (#14). CRT remaps in agent-ops.css. */
    .detail-label.is-ram-highlight,
    .detail-value.is-ram-highlight {
      background-color: color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
      border-radius: 6px;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
    }
    #cpu-usage-card.is-cpu-highlight {
      background-color: color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
      border-radius: 10px;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
    }
    .metric-card.is-gpu-highlight,
    .metric-box.is-gpu-highlight,
    .metric-tile.is-gpu-highlight,
    .dial.is-gpu-highlight,
    .tile.is-gpu-highlight,
    .poster-tile.is-gpu-highlight,
    #gpu-power.is-gpu-highlight {
      background-color: color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
      border-radius: 10px;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
    }
    .metric-card.is-ram-highlight,
    .metric-box.is-ram-highlight,
    .metric-tile.is-ram-highlight,
    .dial.is-ram-highlight,
    .tile.is-ram-highlight,
    .poster-tile.is-ram-highlight {
      background-color: color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
      border-radius: 10px;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
    }
    .metric-card.is-temp-highlight,
    .metric-card.is-freq-highlight,
    .metric-box.is-temp-highlight,
    .metric-box.is-freq-highlight,
    .metric-tile.is-temp-highlight,
    .metric-tile.is-freq-highlight,
    .dial.is-temp-highlight,
    .dial.is-freq-highlight,
    .tile.is-temp-highlight,
    .tile.is-freq-highlight,
    .poster-tile.is-temp-highlight,
    .poster-tile.is-freq-highlight {
      background-color: color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
      border-radius: 10px;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
    }
    .disk-cleanup-section.is-disk-highlight {
      background-color: color-mix(in srgb, var(--accent, #0a84ff) 10%, #ffffff);
      border-radius: 12px;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent, #0a84ff) 14%, #ffffff);
    }
    .detail-label.is-uptime-highlight,
    .detail-value.is-uptime-highlight {
      background-color: color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
      border-radius: 6px;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent, #0a84ff) 16%, #ffffff);
    }
  `;
  document.head.appendChild(style);
}

function _metricStripStub() {
  pruneMetricStripChips();
  return null;
}

function flashRamDetails() {
  const ids = ['ram-percent-value', 'ram-used-value', 'ram-total-value'];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.classList.add('is-ram-highlight');
    const label = el.previousElementSibling;
    if (label && label.classList.contains('detail-label')) {
      label.classList.add('is-ram-highlight');
    }
    window.setTimeout(() => {
      el.classList.remove('is-ram-highlight');
      if (label && label.classList.contains('detail-label')) {
        label.classList.remove('is-ram-highlight');
      }
    }, 1600);
  }
}

function flashLoadDetails() {
  const ids = ['load-1', 'load-5', 'load-15'];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.classList.add('is-ram-highlight');
    const label = el.previousElementSibling;
    if (label && label.classList.contains('detail-label')) {
      label.classList.add('is-ram-highlight');
    }
    window.setTimeout(() => {
      el.classList.remove('is-ram-highlight');
      if (label && label.classList.contains('detail-label')) {
        label.classList.remove('is-ram-highlight');
      }
    }, 1600);
  }
}

function openRamDetailsFromStrip() {
  if (typeof window.showCpuDetailsSection === 'function') {
    window.showCpuDetailsSection();
  } else if (typeof window.showDetailsProcessesSections === 'function') {
    window.showDetailsProcessesSections();
  }
  const ramEl = document.getElementById('ram-percent-value');
  if (ramEl && typeof ramEl.scrollIntoView === 'function') {
    ramEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  flashRamDetails();
}

function flashUptimeDetails() {
  const el = document.getElementById('uptime-value');
  if (!el) return;
  el.classList.add('is-uptime-highlight');
  const label = el.previousElementSibling;
  if (label && label.classList.contains('detail-label')) {
    label.classList.add('is-uptime-highlight');
  }
  window.setTimeout(() => {
    el.classList.remove('is-uptime-highlight');
    if (label && label.classList.contains('detail-label')) {
      label.classList.remove('is-uptime-highlight');
    }
  }, 1600);
}

function openUptimeFromStrip() {
  if (typeof window.showCpuDetailsSection === 'function') {
    window.showCpuDetailsSection();
  } else if (typeof window.showDetailsProcessesSections === 'function') {
    window.showDetailsProcessesSections();
  }
  const uptimeEl = document.getElementById('uptime-value');
  if (uptimeEl && typeof uptimeEl.scrollIntoView === 'function') {
    uptimeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  flashUptimeDetails();
}

function flashDiskCleanupSection() {
  const section = document.querySelector('.disk-cleanup-section');
  if (!section) return;
  section.classList.add('is-disk-highlight');
  window.setTimeout(() => section.classList.remove('is-disk-highlight'), 1600);
}

function openDiskCleanupFromStrip() {
  if (typeof ensureDiskCleanupSectionExpanded === 'function') {
    ensureDiskCleanupSectionExpanded();
  }
  const header = document.getElementById('disk-cleanup-header');
  if (header && typeof header.scrollIntoView === 'function') {
    header.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  flashDiskCleanupSection();
}

function flashCpuRing() {
  const card = document.getElementById("cpu-usage-card");
  if (!card) return;
  card.classList.add("is-cpu-highlight");
  window.setTimeout(() => {
    card.classList.remove("is-cpu-highlight");
  }, 1600);
}

function openCpuRingFromStrip() {
  const cpuVal = document.getElementById("cpu-usage-value");
  if (cpuVal && typeof cpuVal.scrollIntoView === "function") {
    cpuVal.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  flashCpuRing();
}

function flashMetricRingHighlight(valueId, highlightClass) {
  const el = document.getElementById(valueId);
  const card = closestRingMetricCard(el) || el;
  if (!card) return;
  card.classList.add(highlightClass);
  window.setTimeout(() => card.classList.remove(highlightClass), 1600);
}

function openGpuRingFromStrip() {
  const el = document.getElementById("gpu-usage-value");
  if (el && typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  flashMetricRingHighlight("gpu-usage-value", "is-gpu-highlight");
}

function openFreqRingFromStrip() {
  const el = document.getElementById("frequency-value");
  if (el && typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  flashMetricRingHighlight("frequency-value", "is-freq-highlight");
}

function openTempRingFromStrip() {
  const el = document.getElementById("temperature-value");
  if (el && typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  flashMetricRingHighlight("temperature-value", "is-temp-highlight");
}

function openRamRingFromStrip() {
  const el = document.getElementById("ram-usage-value");
  if (el && typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  flashMetricRingHighlight("ram-usage-value", "is-ram-highlight");
}

function ensureCpuStrip() { return _metricStripStub(); }
function ensureRamStrip() { return _metricStripStub(); }
function ensureGpuStrip() { return _metricStripStub(); }
function ensureTempStrip() { return _metricStripStub(); }
function ensureThermalStrip() { return _metricStripStub(); }
const LPM_GUI_LABEL = 'Low Power Mode (LPM)';

function isLowPowerModeOn(data) {
  if (!data) return false;
  if (typeof data.low_power_mode === 'boolean') return data.low_power_mode;
  if (typeof data.lowPowerMode === 'boolean') return data.lowPowerMode;
  return false;
}

function updateLpmStripFromData(data, { optimisticOn } = {}) {
  ensureLowPowerStrip();
  const lpmStripEl = document.getElementById('lpm-strip-value');
  const lpmStripCell = document.getElementById('lpm-strip');
  if (!lpmStripEl || !lpmStripCell) return;
  const lpmOn =
    typeof optimisticOn === 'boolean' ? optimisticOn : isLowPowerModeOn(data);
  const lpmStripText = lpmOn ? 'On' : 'Off';
  if (lpmStripEl.textContent !== lpmStripText) {
    lpmStripEl.textContent = lpmStripText;
  }
  lpmStripCell.classList.toggle('is-on', lpmOn);
  // Soft green calm when LPM is Off (battery healthy / Details is-ok parity).
  lpmStripCell.classList.toggle('is-ok', !lpmOn);
  lpmStripCell.dataset.lpmState = lpmOn ? 'on' : 'off';
  const title = 'Toggle Low Power Mode (macOS may ask for your password)';
  lpmStripCell.title = title;
  lpmStripCell.setAttribute(
    'aria-label',
    `${LPM_GUI_LABEL} ${lpmStripText}. ${title}`
  );
  lpmStripCell.setAttribute('aria-pressed', lpmOn ? 'true' : 'false');
}

function ensureLowPowerStrip() {
  ensureRamStripStyles();
  const strip = document.getElementById('battery-power-strip');
  if (!strip) return null;
  let cell = document.getElementById('lpm-strip');
  // Theme HTML ships the chip. Create it only when an older shell omitted it.
  if (!cell) {
    cell = document.createElement('div');
    cell.id = 'lpm-strip';
    cell.className = 'lpm-info';
    cell.setAttribute('role', 'button');
    cell.tabIndex = 0;
    cell.title = 'Toggle Low Power Mode (macOS may ask for your password)';
    cell.setAttribute('aria-label', `${LPM_GUI_LABEL}. ${cell.title}`);
    cell.innerHTML =
      `<span class="lpm-label">${LPM_GUI_LABEL}</span>` +
      // Empty LPM: match Power / Heat "None yet" (bare ellipsis reads like a hang).
      '<span class="lpm-value" id="lpm-strip-value">None yet</span>' +
      '<span class="lpm-toggle" aria-hidden="true"></span>';
    const powerEl = document.getElementById('power-value');
    const timeEl = document.getElementById('time-remaining');
    if (powerEl && powerEl.parentElement) {
      powerEl.parentElement.insertAdjacentElement('afterend', cell);
    } else if (timeEl) {
      strip.insertBefore(cell, timeEl);
    } else {
      strip.appendChild(cell);
    }
  }
  const labelEl = cell.querySelector('.lpm-label');
  if (labelEl && labelEl.textContent !== LPM_GUI_LABEL) {
    labelEl.textContent = LPM_GUI_LABEL;
  }
  // Normalize prior builds that flashed "…" before On/Off arrived.
  const valueEl = cell.querySelector('#lpm-strip-value');
  if (
    valueEl &&
    (valueEl.textContent === '…' ||
      valueEl.textContent === '...' ||
      valueEl.textContent === '—' ||
      !valueEl.textContent.trim())
  ) {
    valueEl.textContent = 'None yet';
  }
  if (cell.dataset.lpmStripWired === '1') return cell;
  cell.dataset.lpmStripWired = '1';
  const onLpmActivate = (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleLowPowerModeFromStrip();
  };
  cell.addEventListener('click', onLpmActivate);
  cell.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    onLpmActivate(e);
  });
  return cell;
}

async function openBatterySettingsFromStrip() {
  const urls = [
    'x-apple.systempreferences:com.apple.Battery-Settings.extension',
    'x-apple.systempreferences:com.apple.preference.battery',
  ];
  const invokeFn = typeof getInvoke === 'function' ? getInvoke() : null;
  for (const url of urls) {
    try {
      if (invokeFn) {
        await invokeFn('plugin:shell|open', { path: url });
        return;
      }
    } catch (_) {
      /* try next */
    }
    try {
      if (window.__TAURI__?.shell?.open) {
        await window.__TAURI__.shell.open(url);
        return;
      }
    } catch (_) {
      /* try next */
    }
  }
  const strip = document.getElementById('battery-power-strip');
  if (strip) {
    strip.classList.add('is-lpm-highlight');
    window.setTimeout(() => strip.classList.remove('is-lpm-highlight'), 1600);
  }
}

async function toggleLowPowerModeFromStrip() {
  const cell = document.getElementById('lpm-strip');
  if (!cell || cell.classList.contains('is-busy')) return;
  const wasOn = cell.classList.contains('is-on');
  cell.classList.remove('is-lpm-error');
  cell.classList.add('is-busy');
  updateLpmStripFromData(null, { optimisticOn: !wasOn });
  const invokeFn = typeof getInvoke === 'function' ? getInvoke() : null;
  if (invokeFn) {
    try {
      const result = await invokeFn('toggle_low_power_mode');
      const enabled =
        result && typeof result.enabled === 'boolean'
          ? result.enabled
          : !wasOn;
      updateLpmStripFromData({ low_power_mode: enabled });
      cell.classList.add('is-lpm-flash');
      window.setTimeout(() => cell.classList.remove('is-lpm-flash'), 900);
      if (typeof refresh === 'function') refresh();
      return;
    } catch (err) {
      console.warn('[LPM] toggle failed', err);
      updateLpmStripFromData({ low_power_mode: wasOn });
      cell.classList.add('is-lpm-error');
      const msg =
        (err && (err.message || err.toString && err.toString())) ||
        'Could not toggle Low Power Mode';
      cell.title = msg;
      window.setTimeout(() => {
        cell.classList.remove('is-lpm-error');
        cell.title = 'Toggle Low Power Mode (macOS may ask for your password)';
      }, 4000);
      alert(msg);
      return;
    } finally {
      cell.classList.remove('is-busy');
    }
  }
  cell.classList.remove('is-busy');
  await openBatterySettingsFromStrip();
}
function ensureFreqStrip() { return _metricStripStub(); }
function ensureDiskStrip() { return _metricStripStub(); }
function ensureUptimeStrip() { return _metricStripStub(); }

/** Focusable chips on #battery-power-strip (DOM order). */
function getPowerStripChips() {
  const strip = document.getElementById('battery-power-strip');
  if (!strip) return [];
  const sel = ['#battery-level', '#lpm-strip', '#power-value'].join(',');
  return Array.from(strip.querySelectorAll(sel)).filter((el) => {
    if (!el || el.hidden) return false;
    // Prefer laid-out chips; keep just-created nodes before first paint.
    return el.getClientRects().length > 0 || el.offsetParent !== null || strip.contains(el);
  });
}

/** One Tab stop on the strip; arrows move focus (Details / listbox chrome parity). */
function refreshPowerStripRovingTabindex(preferred) {
  const chips = getPowerStripChips();
  if (!chips.length) return;
  const focused = chips.find((el) => el === document.activeElement);
  const current =
    (preferred && chips.includes(preferred) && preferred) ||
    focused ||
    chips.find((el) => el.tabIndex === 0) ||
    chips[0];
  for (const el of chips) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** Theme HTML ships the hint under Bat · LPM · Power. Create it only on older shells. */
function ensurePowerStripKbHint() {
  ensureRamStripStyles();
  const strip = document.getElementById('battery-power-strip');
  if (!strip) return;
  let hint = document.getElementById('power-strip-kb-hint');
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'power-strip-kb-hint';
    hint.className = 'power-strip-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    strip.appendChild(hint);
  }
  if (hint.parentElement !== strip) {
    strip.appendChild(hint);
  }
  /* Design-review feature-cpu-metrics: shorter, warmer strip hint (KISS). */
  hint.textContent =
    'Tab Bat · LPM · Power · ← → / h l · Home/End · edges jump to charts or Details · LPM may ask for a password';
}

/**
 * Power strip toolbar keyboard — focus a chip, then ←→ / h l / Home/End
 * moves across Bat · LPM · Power (Details / sparkline wrap parity).
 * Enter/Space keep existing activate/copy.
 */
function ensurePowerStripKeyboard() {
  ensureRamStripStyles();
  const strip = document.getElementById('battery-power-strip');
  if (!strip) return;
  ensurePowerStripKbHint();
  if (strip.dataset.powerStripChainKbWired !== '1') {
    strip.dataset.powerStripChainKbWired = '1';
    strip.addEventListener(
      'keydown',
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const chips = getPowerStripChips();
        if (!chips.length) return;
        const idx = chips.indexOf(document.activeElement);
        if (idx < 0) return;
        const back =
          e.key === 'ArrowLeft' ||
          e.key === 'h' ||
          e.key === 'ArrowUp' ||
          e.key === 'k';
        const forward =
          e.key === 'ArrowRight' ||
          e.key === 'l' ||
          e.key === 'ArrowDown' ||
          e.key === 'j';
        const downOnly = e.key === 'ArrowDown' || e.key === 'j';
        if (back && idx === 0) {
          if (tryChainPowerStripToSparklineLast()) {
            e.preventDefault();
            e.stopPropagation();
          }
        } else if (forward && idx === chips.length - 1) {
          if (
            downOnly &&
            isDetailsCollapsedGlanceVisible() &&
            tryChainPowerStripToDetailsGlance()
          ) {
            e.preventDefault();
            e.stopPropagation();
          } else if (tryChainPowerStripToIconLineFirst()) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      },
      true
    );
  }
  wireToolbarKeyboard(
    strip,
    () => getPowerStripChips(),
    (preferred) => refreshPowerStripRovingTabindex(preferred),
    null
  );
  if (!strip.getAttribute('aria-label')) {
    strip.setAttribute('aria-label', 'Battery and power metrics');
  }
  strip.dataset.powerStripKbWired = '1';
}

/** Metrics section that holds the ring cards (theme class varies). */
function getRingGaugeSection() {
  const cpuCard = document.getElementById('cpu-usage-card');
  if (!cpuCard) return null;
  return (
    cpuCard.closest(
      '.apple-metrics, .cpu-metrics, .metrics-grid, .arch-metrics, .swiss-metrics, .mat-metrics, .poster-metrics, section'
    ) || cpuCard.parentElement
  );
}

/** Closest ring card shell across themes (metric-card / tile / dial / poster-tile). */
function closestRingMetricCard(el) {
  return (
    el?.closest?.(
      '.metric-card, .metric-box, .metric-tile, .dial, .tile, .poster-tile'
    ) || el
  );
}

/** Ring gauges amber wash thresholds (menu-bar parity). No All/Hot chip row. */
const RING_HOT_CPU_PCT = 50;
const RING_HOT_GPU_PCT = 15;
const RING_HOT_RAM_PCT = 85;
const RING_HOT_FREQ_GHZ = 3.5;
const RING_HOT_TEMP_C = 70;

/** Power-strip Hot attention — `/strip hot` cues not covered by rings Hot. */
const STRIP_HOT_BAT_LOW_PCT = 20;
const STRIP_HOT_UPTIME_LONG_SECS = 7 * 24 * 3600;
const STRIP_HOT_RAM_PCT = 85;
const STRIP_HOT_SSD_PCT = 85;
/** Combined CPU+GPU watts — above this the Power chip uses amber (low draw stays calm). */
const STRIP_HOT_POWER_W = 20;
/** Time-remaining ≥ this many hours → soft green calm. */
const STRIP_TIME_REMAINING_OK_H = 2;
/** Time-remaining under this many hours → amber (battery low parity). */
const STRIP_TIME_REMAINING_LOW_H = 1;
const STRIP_HOT_ORDER = ['bat', 'lpm', 'heat', 'up', 'ram', 'ssd'];
const STRIP_HOT_LABELS = {
  bat: 'Bat',
  lpm: 'LPM',
  heat: 'Heat',
  up: 'Up',
  ram: 'RAM',
  ssd: 'SSD',
};

/**
 * Collect power-strip Hot keys from live metrics (`/strip hot` parity minus rings).
 * Order matches gateway strip rows: Bat · LPM · Heat · Up · RAM · SSD.
 */
function collectPowerStripHotKeys(data) {
  if (!data || typeof data !== 'object') return [];
  const hot = [];
  const hasBat = !!data.has_battery;
  const level =
    typeof data.battery_level === 'number' && Number.isFinite(data.battery_level)
      ? data.battery_level
      : null;
  if (
    hasBat &&
    level != null &&
    level <= STRIP_HOT_BAT_LOW_PCT &&
    !data.is_charging
  ) {
    hot.push('bat');
  }
  if (data.low_power_mode) hot.push('lpm');
  const heat = thermalLevelFromCpuDetails(data);
  if (heat === 'Fair' || heat === 'Serious' || heat === 'Critical') {
    hot.push('heat');
  }
  const upSecs =
    typeof data.uptime_secs === 'number' && Number.isFinite(data.uptime_secs)
      ? data.uptime_secs
      : 0;
  if (upSecs >= STRIP_HOT_UPTIME_LONG_SECS) hot.push('up');
  const ram =
    typeof data.ram_percent === 'number' && Number.isFinite(data.ram_percent)
      ? data.ram_percent
      : null;
  if (ram != null && ram >= STRIP_HOT_RAM_PCT) hot.push('ram');
  const ssd =
    typeof data.disk_percent === 'number' && Number.isFinite(data.disk_percent)
      ? data.disk_percent
      : null;
  if (ssd != null && ssd >= STRIP_HOT_SSD_PCT) hot.push('ssd');
  return STRIP_HOT_ORDER.filter((k) => hot.includes(k));
}

/**
 * Hot attention glance under the battery/power strip — removed (KISS).
 * Ring/card washes and strip cell cues stay; no full-width Hot · … bar.
 */
function removePowerStripHotAttentionGlance() {
  document.getElementById('power-strip-hot-attention-glance')?.remove();
}

function ensurePowerStripHotAttentionGlance() {
  removePowerStripHotAttentionGlance();
  return null;
}

function applyPowerStripHotAttentionGlanceState(_hotKeys) {
  removePowerStripHotAttentionGlance();
}

function activatePowerStripHotAttentionGlance() {
  /* no-op: Hot · Up chrome removed */
}

function wirePowerStripHotAttentionGlanceClick(_glance) {
  /* no-op */
}

function updatePowerStripHotAttention(data) {
  window._powerStripHotKeys = collectPowerStripHotKeys(data);
  removePowerStripHotAttentionGlance();
}

function getRingMetricCardEntries() {
  const section = getRingGaugeSection();
  if (!section) return [];
  const specs = [
    { key: 'cpu', valueId: 'cpu-usage-card', cardId: 'cpu-usage-card' },
    { key: 'gpu', valueId: 'gpu-usage-value' },
    { key: 'ram', valueId: 'ram-usage-value' },
    { key: 'freq', valueId: 'frequency-value' },
    { key: 'temp', valueId: 'temperature-value' },
  ];
  const out = [];
  for (const spec of specs) {
    const valueEl = document.getElementById(spec.valueId);
    if (!valueEl || !section.contains(valueEl)) continue;
    const card =
      (spec.cardId && document.getElementById(spec.cardId)) ||
      closestRingMetricCard(valueEl) ||
      valueEl;
    if (!card || !section.contains(card)) continue;
    out.push({ key: spec.key, card, valueEl });
  }
  return out;
}

function historyChartContainerForRingKey(key) {
  const idByKey = {
    cpu: 'usage-history-chart',
    gpu: 'gpu-history-chart',
    ram: 'ram-history-chart',
    freq: 'frequency-history-chart',
    temp: 'temperature-history-chart',
  };
  const canvas = document.getElementById(idByKey[key]);
  return canvas ? canvas.closest('.history-chart-container') : null;
}

/** Drop the old All · Hot chip row and rings hot glance if a prior build left them in the DOM. */
function removeRingsFilterChips() {
  document.getElementById('rings-filter-chips')?.remove();
  document.getElementById('rings-hot-attention-glance')?.remove();
  document.getElementById('history-hot-attention-glance')?.remove();
  document.getElementById('power-strip-hot-attention-glance')?.remove();
  document.getElementById('details-hot-attention-glance')?.remove();
  document.querySelectorAll('.rings-filter-miss').forEach((el) => el.remove());
}

/** History Hot attention labels kept for `/rings hot` / digester parity (no UI chrome). */
const HISTORY_HOT_ORDER = ['cpu', 'gpu', 'ram', 'freq', 'temp'];
const HISTORY_HOT_LABELS = {
  cpu: 'CPU',
  gpu: 'GPU',
  ram: 'RAM',
  freq: 'Freq',
  temp: 'Temp',
};

/** History Hot · … glance above sparklines — removed (KISS; card wash is enough). */
function removeHistoryHotAttentionGlance() {
  document.getElementById('history-hot-attention-glance')?.remove();
}

function ensureHistoryHotAttentionGlance() {
  removeHistoryHotAttentionGlance();
  return null;
}

function applyHistoryHotAttentionGlanceState(_hotKeys) {
  removeHistoryHotAttentionGlance();
}

function activateHistoryHotAttentionGlance() {
  /* no-op */
}

function wireHistoryHotAttentionGlanceClick(_glance) {
  /* no-op */
}

/** Last ring gauge focus (skip history Hot glance). */
function tryChainSparklineToRingLastDirect() {
  const chips = getRingGaugeChips();
  if (!chips.length) return false;
  const target = chips[chips.length - 1];
  refreshRingGaugeRovingTabindex(target);
  target.focus();
  return true;
}

/** Apply menu-bar amber hot washes on ring cards + matching history charts. */
function updateRingHotStates(data) {
  // Strip legacy Hot chrome once (not every metrics tick).
  if (!window.__macStatsRingsHotChromeCleared) {
    removeRingsFilterChips();
    window.__macStatsRingsHotChromeCleared = true;
  }
  const usage =
    typeof data?.usage === 'number' && Number.isFinite(data.usage)
      ? data.usage
      : null;
  const gpu =
    typeof data?.gpu_usage === 'number' && Number.isFinite(data.gpu_usage)
      ? data.gpu_usage
      : null;
  const ram =
    typeof data?.ram_percent === 'number' && Number.isFinite(data.ram_percent)
      ? data.ram_percent
      : null;
  const freq =
    data?.can_read_frequency &&
    typeof data?.frequency === 'number' &&
    Number.isFinite(data.frequency)
      ? data.frequency
      : null;
  const temp =
    data?.can_read_temperature &&
    typeof data?.temperature === 'number' &&
    Number.isFinite(data.temperature)
      ? data.temperature
      : null;
  // Match power-strip Heat: Nominal → soft green; Fair → soft amber; Serious/Critical → hot even below 70°C.
  const thermal = thermalLevelFromCpuDetails(data);
  const tempHotByC = temp != null && temp >= RING_HOT_TEMP_C;
  const tempHotByThermal =
    thermal === 'Serious' || thermal === 'Critical';
  const tempFair =
    thermal === 'Fair' && !tempHotByC && !tempHotByThermal;
  // Calm when Heat is Nominal (Details is-ok / Monitors all-up parity).
  const tempOk =
    thermal === 'Nominal' && !tempHotByC && !tempHotByThermal;
  const hotByKey = {
    cpu: usage != null && usage >= RING_HOT_CPU_PCT,
    gpu: gpu != null && gpu >= RING_HOT_GPU_PCT,
    ram: ram != null && ram >= RING_HOT_RAM_PCT,
    freq: freq != null && freq >= RING_HOT_FREQ_GHZ,
    temp: tempHotByC || tempHotByThermal,
  };
  // CPU · GPU · RAM · FREQ calm when below hot (Temp Nominal parity).
  const okByKey = {
    cpu: usage != null && !hotByKey.cpu,
    gpu: gpu != null && !hotByKey.gpu,
    ram: ram != null && !hotByKey.ram,
    freq: freq != null && !hotByKey.freq,
    temp: tempOk,
  };
  // Skip classList churn when hot/fair/ok signature is unchanged (#14).
  const hotSig = [
    hotByKey.cpu ? 1 : 0,
    hotByKey.gpu ? 1 : 0,
    hotByKey.ram ? 1 : 0,
    hotByKey.freq ? 1 : 0,
    hotByKey.temp ? 1 : 0,
    tempFair ? 1 : 0,
    okByKey.cpu ? 1 : 0,
    okByKey.gpu ? 1 : 0,
    okByKey.ram ? 1 : 0,
    okByKey.freq ? 1 : 0,
    okByKey.temp ? 1 : 0,
  ].join('');
  if (window.__macStatsRingHotSig === hotSig) {
    return;
  }
  window.__macStatsRingHotSig = hotSig;
  for (const entry of getRingMetricCardEntries()) {
    const hot = !!hotByKey[entry.key];
    const fair = entry.key === 'temp' && tempFair;
    const ok = !!okByKey[entry.key] && !hot && !fair;
    entry.card.classList.toggle('is-hot', hot);
    entry.card.classList.toggle('is-fair', fair);
    entry.card.classList.toggle('is-ok', ok);
    entry.card.dataset.ringsHot = hot ? '1' : '0';
    entry.card.dataset.ringsFair = fair ? '1' : '0';
    entry.card.dataset.ringsOk = ok ? '1' : '0';
    entry.card.style.display = '';
    entry.card.hidden = false;
    const chart = historyChartContainerForRingKey(entry.key);
    if (chart) {
      chart.classList.toggle('is-hot', hot);
      chart.classList.toggle('is-fair', fair);
      chart.classList.toggle('is-ok', ok);
      chart.dataset.ringsHot = hot ? '1' : '0';
      chart.dataset.ringsFair = fair ? '1' : '0';
      chart.dataset.ringsOk = ok ? '1' : '0';
      chart.style.display = '';
      chart.hidden = false;
    }
  }
  // GPU history may exist without a ring card entry in some themes — still mark it.
  const gpuChart = historyChartContainerForRingKey('gpu');
  if (gpuChart && !getRingMetricCardEntries().some((e) => e.key === 'gpu')) {
    const hot = !!hotByKey.gpu;
    const ok = !!okByKey.gpu && !hot;
    gpuChart.classList.toggle('is-hot', hot);
    gpuChart.classList.remove('is-fair');
    gpuChart.classList.toggle('is-ok', ok);
    gpuChart.dataset.ringsHot = hot ? '1' : '0';
    gpuChart.dataset.ringsFair = '0';
    gpuChart.dataset.ringsOk = ok ? '1' : '0';
  }
  window._historyHotKeys = HISTORY_HOT_ORDER.filter((k) => hotByKey[k]);
  removeHistoryHotAttentionGlance();
  refreshRingGaugeRovingTabindex();
  refreshHistorySparklineRovingTabindex();
}

/**
 * Focusable ring-gauge targets in DOM order: CPU card (toggles Details /
 * Processes) then GPU · RAM · Frequency · Temperature values (click-to-copy).
 */
function getRingGaugeChips() {
  const section = getRingGaugeSection();
  if (!section) return [];
  const ids = [
    'cpu-usage-card',
    'gpu-usage-value',
    'ram-usage-value',
    'frequency-value',
    'temperature-value',
  ];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !section.contains(el)) return false;
      if (el.hidden) return false;
      const card = closestRingMetricCard(el) || el;
      if (card.hidden || card.style.display === 'none') return false;
      return (
        el.getClientRects().length > 0 ||
        el.offsetParent !== null ||
        section.contains(el)
      );
    });
}

function refreshRingGaugeRovingTabindex(preferred) {
  const chips = getRingGaugeChips();
  if (!chips.length) return;
  const focused = chips.find((el) => el === document.activeElement);
  const current =
    (preferred && chips.includes(preferred) && preferred) ||
    focused ||
    chips.find((el) => el.tabIndex === 0) ||
    chips[0];
  for (const el of chips) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

function ensureRingGaugeKbStyles() {
  if (document.getElementById('mac-stats-ring-gauge-kb-styles')) return;
  const style = document.createElement('style');
  style.id = 'mac-stats-ring-gauge-kb-styles';
  style.textContent = `
    /* Opaque type — glass alpha stays in Graphics and Media (#14). */
    .ring-gauge-kb-hint {
      display: none;
      margin: 6px 0 0;
      font-size: 11px;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
      opacity: 1;
      width: 100%;
      flex-basis: 100%;
      grid-column: 1 / -1;
    }
  `;
  document.head.appendChild(style);
}

/** Theme HTML ships the hint under CPU · GPU · Freq · Temp. Create it only on older shells. */
function ensureRingGaugeKbHint() {
  ensureRingGaugeKbStyles();
  const section = getRingGaugeSection();
  if (!section) return;
  let hint = document.getElementById('ring-gauge-kb-hint');
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'ring-gauge-kb-hint';
    hint.className = 'ring-gauge-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    section.appendChild(hint);
  }
  if (hint.parentElement !== section) {
    section.appendChild(hint);
  }
  /* Design-review feature-cpu-metrics: shorter, warmer ring hint (KISS). */
  hint.textContent =
    'Tab a ring · ← → / h l · Home/End · Enter / Space copies · edges jump to Settings, Details, charts, or processes';
}

/**
 * Ring-gauge toolbar keyboard — click or Tab to CPU · GPU · Frequency · Temperature,
 * then ←→ / h l / Home/End. Enter/Space keeps CPU toggle and metric copy.
 */
function ensureRingGaugeKeyboard() {
  const section = getRingGaugeSection();
  if (!section) return;
  ensureRingGaugeKbHint();
  if (section.dataset.ringGaugeChainKbWired !== '1') {
    section.dataset.ringGaugeChainKbWired = '1';
    section.addEventListener(
      'keydown',
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const chips = getRingGaugeChips();
        if (!chips.length) return;
        const idx = chips.indexOf(document.activeElement);
        if (idx < 0) return;
        const upOnly = e.key === 'ArrowUp' || e.key === 'k';
        const leftOnly = e.key === 'ArrowLeft' || e.key === 'h';
        const downOnly = e.key === 'ArrowDown' || e.key === 'j';
        const rightOnly = e.key === 'ArrowRight' || e.key === 'l';
        const back =
          leftOnly || upOnly;
        const forward =
          rightOnly || downOnly;
        if (back && idx === 0) {
          if (leftOnly && tryChainRingGaugeToHeaderSettings()) {
            e.preventDefault();
            e.stopPropagation();
          } else if (
            upOnly &&
            (tryChainRingGaugeToRingsFilter() || tryChainRingGaugeToDetailsFirst())
          ) {
            e.preventDefault();
            e.stopPropagation();
          }
        } else if (forward && idx === chips.length - 1) {
          if (
            downOnly &&
            (tryChainRingGaugeToProcessesFilter() ||
              tryChainRingGaugeToDetailsFirst())
          ) {
            e.preventDefault();
            e.stopPropagation();
          } else if (rightOnly && tryChainRingGaugeToSparklineFirst()) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      },
      true
    );
  }
  wireToolbarKeyboard(
    section,
    () => getRingGaugeChips(),
    (preferred) => refreshRingGaugeRovingTabindex(preferred),
    null
  );
  if (!section.getAttribute('aria-label')) {
    section.setAttribute('aria-label', 'CPU metric rings');
  }
  section.dataset.ringGaugeKbWired = '1';
}

/** History sparklines section (CPU · Freq · Temp canvases). */
function getHistorySparklineSection() {
  const canvas =
    document.getElementById('usage-history-chart') ||
    document.getElementById('gpu-history-chart') ||
    document.getElementById('frequency-history-chart') ||
    document.getElementById('temperature-history-chart');
  if (!canvas) return null;
  return (
    canvas.closest('.history-section') ||
    canvas.closest('section') ||
    canvas.parentElement?.parentElement ||
    null
  );
}

/**
 * Focusable history sparkline containers in DOM order (CPU · Freq · Temp).
 */
function getHistorySparklineChips() {
  const section = getHistorySparklineSection();
  if (!section) return [];
  return Array.from(section.querySelectorAll('.history-chart-container')).filter(
    (el) => {
      if (!el || el.hidden || el.style.display === 'none') return false;
      return (
        el.getClientRects().length > 0 ||
        el.offsetParent !== null ||
        section.contains(el)
      );
    }
  );
}

function refreshHistorySparklineRovingTabindex(preferred) {
  const chips = getHistorySparklineChips();
  if (!chips.length) return;
  const focused = chips.find((el) => el === document.activeElement);
  const current =
    (preferred && chips.includes(preferred) && preferred) ||
    focused ||
    chips.find((el) => el.tabIndex === 0) ||
    chips[0];
  for (const el of chips) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

function ensureHistorySparklineKbStyles() {
  if (document.getElementById('mac-stats-history-sparkline-kb-styles')) return;
  const style = document.createElement('style');
  style.id = 'mac-stats-history-sparkline-kb-styles';
  style.textContent = `
    /* Opaque type — glass alpha stays in Graphics and Media (#14). */
    .history-sparkline-kb-hint {
      display: none;
      margin: 6px 0 0;
      font-size: 11px;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
      opacity: 1;
      width: 100%;
      flex-basis: 100%;
      grid-column: 1 / -1;
    }
    .history-chart-container[role="button"] {
      cursor: pointer;
      outline: none;
    }
    /* Opaque focus ring — was color-mix(…, transparent) + inset rgba glass (#14). CRT remaps in agent-ops.css. */
    .history-chart-container[role="button"]:focus-visible {
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent, #0a84ff) 55%, #ffffff);
    }
  `;
  document.head.appendChild(style);
}

/** Theme HTML ships the hint under CPU · GPU · Freq · Temp charts. Create it only on older shells. */
function ensureHistorySparklineKbHint() {
  ensureHistorySparklineKbStyles();
  const section = getHistorySparklineSection();
  if (!section) return;
  let hint = document.getElementById('history-sparkline-kb-hint');
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'history-sparkline-kb-hint';
    hint.className = 'history-sparkline-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    section.appendChild(hint);
  }
  if (hint.parentElement !== section) {
    section.appendChild(hint);
  }
  /* Design-review feature-cpu-metrics: shorter, warmer sparkline hint (KISS). */
  hint.textContent =
    'Tab a chart · ← → / h l · Home/End · Enter / Space opens the ring · edges jump to RAM, processes, or the battery strip';
}

/**
 * Jump from a history sparkline to its ring (power-strip strip parity —
 * scroll + flash; no toggle / copy steal).
 */
function activateHistorySparkline(container) {
  if (!container) return;
  const canvas = container.querySelector('canvas.history-chart');
  const id = canvas?.id || '';
  if (id === 'usage-history-chart') {
    openCpuRingFromStrip();
    return;
  }
  if (id === 'gpu-history-chart') {
    openGpuRingFromStrip();
    return;
  }
  if (id === 'ram-history-chart') {
    openRamRingFromStrip();
    return;
  }
  if (id === 'frequency-history-chart') {
    openFreqRingFromStrip();
    return;
  }
  if (id === 'temperature-history-chart') {
    openTempRingFromStrip();
  }
}

/**
 * History sparkline toolbar keyboard — focus CPU · Freq · Temp charts,
 * then ←→ / h l / Home/End (ring-gauge / power-strip parity). Enter/Space
 * jumps to the matching ring.
 */
function ensureHistorySparklineKeyboard() {
  const section = getHistorySparklineSection();
  if (!section) return;
  ensureHistorySparklineKbHint();
  const chips = getHistorySparklineChips();
  for (const el of chips) {
    if (!el.getAttribute('role')) el.setAttribute('role', 'button');
    const canvas = el.querySelector('canvas.history-chart');
    const id = canvas?.id || '';
    let title = 'Show related ring';
    if (id === 'usage-history-chart') title = 'Show CPU ring';
    else if (id === 'gpu-history-chart') title = 'Show GPU ring';
    else if (id === 'ram-history-chart') title = 'Show RAM ring';
    else if (id === 'frequency-history-chart') title = 'Show frequency ring';
    else if (id === 'temperature-history-chart') title = 'Show temperature ring';
    if (!el.title) el.title = title;
    if (!el.getAttribute('aria-label')) {
      el.setAttribute(
        'aria-label',
        el.getAttribute('aria-label') || title
      );
    }
    if (el.dataset.historySparkActivateWired !== '1') {
      el.dataset.historySparkActivateWired = '1';
      el.addEventListener('click', (e) => {
        if (e.target.closest('select, input, button, a, label')) return;
        e.preventDefault();
        activateHistorySparkline(el);
      });
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        e.stopPropagation();
        activateHistorySparkline(el);
      });
    }
  }
  refreshHistorySparklineRovingTabindex();
  if (section.dataset.historySparkChainKbWired !== '1') {
    section.dataset.historySparkChainKbWired = '1';
    section.addEventListener(
      'keydown',
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const sparkChips = getHistorySparklineChips();
        if (!sparkChips.length) return;
        const idx = sparkChips.indexOf(document.activeElement);
        if (idx < 0) return;
        const back =
          e.key === 'ArrowLeft' ||
          e.key === 'h' ||
          e.key === 'ArrowUp' ||
          e.key === 'k';
        const forward =
          e.key === 'ArrowRight' ||
          e.key === 'l' ||
          e.key === 'ArrowDown' ||
          e.key === 'j';
        const downOnly = e.key === 'ArrowDown' || e.key === 'j';
        const rightOnly = e.key === 'ArrowRight' || e.key === 'l';
        if (back && idx === 0) {
          if (tryChainSparklineToRingLast()) {
            e.preventDefault();
            e.stopPropagation();
          }
        } else if (forward && idx === sparkChips.length - 1) {
          if (downOnly && tryChainSparklineToProcessesFilter()) {
            e.preventDefault();
            e.stopPropagation();
          } else if (
            (rightOnly || downOnly) &&
            tryChainSparklineToPowerStripFirst()
          ) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      },
      true
    );
  }
  wireToolbarKeyboard(
    section,
    () => getHistorySparklineChips(),
    (preferred) => refreshHistorySparklineRovingTabindex(preferred),
    null
  );
  if (!section.getAttribute('aria-label')) {
    section.setAttribute('aria-label', 'CPU history sparklines');
  }
  section.dataset.historySparkKbWired = '1';
}

const TOOLBAR_NAV_KEYS = new Set([
  'ArrowRight',
  'ArrowLeft',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'h',
  'l',
  'j',
  'k',
]);

const TOOLBAR_VIM_NAV_KEYS = new Set(['h', 'l', 'j', 'k']);

/** True for text fields that must keep typing (not steal h/l/j/k for toolbar nav). */
function isToolbarTextField(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag !== 'INPUT') return false;
  const type = (el.type || 'text').toLowerCase();
  return (
    type === 'text' ||
    type === 'search' ||
    type === 'url' ||
    type === 'email' ||
    type === 'password' ||
    type === 'tel' ||
    type === 'number' ||
    type === ''
  );
}

/**
 * Vim letters and Home/End must never leave a text field mid-typing.
 * Arrow keys still use AtMoveBoundary checks in each toolbar handler.
 */
function blockToolbarNavInTextField(e, active) {
  if (!isToolbarTextField(active)) return false;
  if (TOOLBAR_VIM_NAV_KEYS.has(e.key)) return true;
  if (e.key === 'Home' || e.key === 'End') return true;
  return false;
}

if (typeof window !== 'undefined') {
  window.isToolbarTextField = isToolbarTextField;
  window.blockToolbarNavInTextField = blockToolbarNavInTextField;
}

/** Pick a sensible default item when the toolbar has focus but no item is focused yet. */
function seedToolbarFocusItem(items) {
  if (!items.length) return null;
  return (
    items.find(
      (el) =>
        el.classList?.contains('is-active') ||
        el.classList?.contains('section-open') ||
        el.getAttribute('aria-pressed') === 'true'
    ) || items[0]
  );
}

/**
 * Shared ←→ / h l / Home/End handler for chip toolbars (filter rows, ring gauges,
 * power strip, icon line). Uses capture so WKWebView delivers keys on <button>.
 * Returns true when the key was handled.
 */
function handleToolbarArrowKeydown(e, container, getItems, refreshRoving) {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  if (!TOOLBAR_NAV_KEYS.has(e.key)) return false;
  const items = getItems();
  if (!items.length) return false;

  const active = document.activeElement;
  if (active !== container && !container.contains(active)) return false;

  let idx = items.indexOf(active);
  if (idx < 0) {
    const seed = seedToolbarFocusItem(items);
    if (!seed) return false;
    refreshRoving(seed);
    seed.focus();
    idx = items.indexOf(document.activeElement);
    if (idx < 0) idx = items.indexOf(seed);
    if (idx < 0) return false;
  }

  // Never steal h/l/j/k / Home/End from a text field in the toolbar.
  if (blockToolbarNavInTextField(e, items[idx])) return false;

  let next = -1;
  if (
    e.key === 'ArrowRight' ||
    e.key === 'l' ||
    e.key === 'ArrowDown' ||
    e.key === 'j'
  ) {
    next = Math.min(idx + 1, items.length - 1);
  } else if (
    e.key === 'ArrowLeft' ||
    e.key === 'h' ||
    e.key === 'ArrowUp' ||
    e.key === 'k'
  ) {
    next = Math.max(idx - 1, 0);
  } else if (e.key === 'Home') {
    next = 0;
  } else if (e.key === 'End') {
    next = items.length - 1;
  } else {
    return false;
  }

  if (next === idx) {
    e.preventDefault();
    e.stopPropagation();
    return true;
  }
  refreshRoving(items[next]);
  items[next].focus();
  e.preventDefault();
  e.stopPropagation();
  return true;
}

function wireToolbarKeyboard(container, getItems, refreshRoving, hintText) {
  if (!container) return;
  refreshRoving();
  if (hintText) {
    let hint = container.querySelector(
      ':scope > .toolbar-kb-hint, :scope > .filter-chip-kb-hint'
    );
    if (!hint) {
      hint = document.createElement('div');
      hint.className = 'toolbar-kb-hint filter-chip-kb-hint';
      hint.setAttribute('aria-hidden', 'true');
      container.appendChild(hint);
    }
    hint.textContent = hintText;
  }
  if (container.dataset.toolbarKbWired === '1') return;
  container.dataset.toolbarKbWired = '1';
  if (!container.getAttribute('role')) {
    container.setAttribute('role', 'toolbar');
  }
  container.addEventListener(
    'click',
    (e) => {
      const items = getItems();
      if (!items.length) return;
      let node = e.target;
      while (node && node !== container) {
        if (items.includes(node)) {
          refreshRoving(node);
          node.focus();
          return;
        }
        node = node.parentElement;
      }
    },
    true
  );
  container.addEventListener(
    'keydown',
    (e) => {
      handleToolbarArrowKeydown(e, container, getItems, refreshRoving);
    },
    true
  );
  container.addEventListener('focusin', (e) => {
    const items = getItems();
    if (items.includes(e.target)) refreshRoving(e.target);
  });
}

/** Visible filter / kind chip buttons inside a chip row. */
function getFilterChipButtons(wrap) {
  if (!wrap) return [];
  return Array.from(wrap.querySelectorAll(':scope > button')).filter((el) => {
    if (!el || el.hidden || el.disabled) return false;
    return el.getClientRects().length > 0 || el.offsetParent !== null || wrap.contains(el);
  });
}

const FILTER_CHIP_WRAP_SELECTORS = [
  '#rings-filter-chips',
  '#monitors-filter-chips',
  '#chat-filter-chips',
  '#perplexity-filter-chips',
  '#logs-filter-chips',
  '#disk-cleanup-scope-filter-chips',
  '#disk-cleanup-filter-chips',
  '#processes-filter-chips',
  '#ops-session-kind-chips',
  '#ops-runs-lane-chips',
  '#ops-agents-enabled-chips',
  '#ops-schedules-kind-chips',
  '#ops-memory-kind-chips',
];

/** Whether a filter-chip row is visible and has focusable chips. */
function isFilterChipWrapVisible(wrap) {
  if (!wrap || wrap.hidden) return false;
  const chips = getFilterChipButtons(wrap);
  if (!chips.length) return false;
  try {
    const style = window.getComputedStyle(wrap);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  } catch (_) {
    /* ignore */
  }
  return (
    wrap.getClientRects().length > 0 ||
    chips.some((el) => el.getClientRects().length > 0)
  );
}

/** Visible filter-chip rows in document order (Monitors · Chat · Logs · …). */
function getFilterChipWraps() {
  const wraps = [];
  for (const sel of FILTER_CHIP_WRAP_SELECTORS) {
    const el = document.querySelector(sel);
    if (el && isFilterChipWrapVisible(el)) wraps.push(el);
  }
  wraps.sort((a, b) => {
    if (a === b) return 0;
    const pos = a.compareDocumentPosition(b);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  });
  return wraps;
}

/** All visible filter-chip buttons across sections (document order). */
function getAllFilterChipButtons() {
  const out = [];
  for (const wrap of getFilterChipWraps()) {
    out.push(...getFilterChipButtons(wrap));
  }
  return out;
}

function getFirstFilterChipButton() {
  const chips = getAllFilterChipButtons();
  return chips.length ? chips[0] : null;
}

function getLastFilterChipButton() {
  const chips = getAllFilterChipButtons();
  return chips.length ? chips[chips.length - 1] : null;
}

/** Primary list / listbox for a filter-chip row (section-content chain). */
function getFilterChipWrapContentListbox(wrap) {
  if (!wrap?.id) return null;
  switch (wrap.id) {
    case 'rings-filter-chips':
      return getRingGaugeSection();
    case 'processes-filter-chips':
      return document.getElementById('process-list');
    case 'monitors-filter-chips':
      return document.getElementById('monitors-list');
    case 'chat-filter-chips':
      return document.getElementById('chat-messages');
    case 'perplexity-filter-chips':
      return document.getElementById('perplexity-results');
    case 'logs-filter-chips':
      return document.getElementById('logs-viewer');
    case 'disk-cleanup-scope-filter-chips':
      return document.getElementById('disk-cleanup-scopes');
    case 'disk-cleanup-filter-chips':
      return document.getElementById('disk-cleanup-list');
    case 'ops-session-kind-chips': {
      const live = document.getElementById('ops-live-sessions');
      const files = document.getElementById('ops-session-files');
      if (live && live.style.display !== 'none' && live.offsetParent) return live;
      if (files && files.style.display !== 'none' && files.offsetParent) return files;
      return live || files;
    }
    case 'ops-runs-lane-chips':
      return document.getElementById('ops-runs-list');
    case 'ops-agents-enabled-chips':
      return document.getElementById('ops-agents-list');
    case 'ops-schedules-kind-chips':
      return document.getElementById('ops-schedules-list');
    case 'ops-memory-kind-chips':
      return document.getElementById('ops-memory-list');
    default:
      return null;
  }
}

function getFilterChipWrapForContentListbox(listbox) {
  if (!listbox?.id) return null;
  const wrapIdByListId = {
    'process-list': 'processes-filter-chips',
    'monitors-list': 'monitors-filter-chips',
    'chat-messages': 'chat-filter-chips',
    'perplexity-results': 'perplexity-filter-chips',
    'logs-viewer': 'logs-filter-chips',
    'disk-cleanup-scopes': 'disk-cleanup-scope-filter-chips',
    'disk-cleanup-list': 'disk-cleanup-filter-chips',
    'ops-live-sessions': 'ops-session-kind-chips',
    'ops-session-files': 'ops-session-kind-chips',
    'ops-runs-list': 'ops-runs-lane-chips',
    'ops-agents-list': 'ops-agents-enabled-chips',
    'ops-schedules-list': 'ops-schedules-kind-chips',
    'ops-memory-list': 'ops-memory-kind-chips',
  };
  const wrapId = wrapIdByListId[listbox.id];
  return wrapId ? document.getElementById(wrapId) : null;
}

function focusOpsListFirstRow(listEl) {
  if (!listEl || listEl.hidden) return false;
  const rows = Array.from(listEl.querySelectorAll('.ops-row')).filter(
    (el) => el.offsetParent !== null && el.style.display !== 'none'
  );
  if (!rows.length) return false;
  listEl.querySelectorAll('.ops-row.is-selected').forEach((el) => {
    el.classList.remove('is-selected');
  });
  rows[0].classList.add('is-selected');
  if (typeof rows[0].scrollIntoView === 'function') {
    rows[0].scrollIntoView({ block: 'nearest' });
  }
  return true;
}

function focusOpsListLastRow(listEl) {
  if (!listEl || listEl.hidden) return false;
  const rows = Array.from(listEl.querySelectorAll('.ops-row')).filter(
    (el) => el.offsetParent !== null && el.style.display !== 'none'
  );
  if (!rows.length) return false;
  listEl.querySelectorAll('.ops-row.is-selected').forEach((el) => {
    el.classList.remove('is-selected');
  });
  const last = rows[rows.length - 1];
  last.classList.add('is-selected');
  if (typeof last.scrollIntoView === 'function') {
    last.scrollIntoView({ block: 'nearest' });
  }
  return true;
}

function isSectionContentListboxVisible(el) {
  if (!el || el.hidden) return false;
  try {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  } catch (_) {
    /* ignore */
  }
  const section = el.closest('[class*="-section"]');
  if (section) {
    const content = section.querySelector('[id$="-content"]');
    if (
      content &&
      content.classList.contains('section-content-collapsible') &&
      content.hidden
    ) {
      return false;
    }
  }
  if (el.id === 'ops-live-sessions' || el.id === 'ops-session-files') {
    return el.style.display !== 'none' && el.offsetParent;
  }
  if (el.id === 'details-content') {
    return !isDetailsSectionCollapsed();
  }
  return el.getClientRects().length > 0 || el.offsetParent !== null;
}

const SECTION_CONTENT_LISTBOX_IDS = [
  'details-content',
  'process-list',
  'monitors-list',
  'chat-messages',
  'logs-viewer',
  'disk-cleanup-scopes',
  'disk-cleanup-list',
  'ops-live-sessions',
  'ops-session-files',
  'ops-runs-list',
  'ops-agents-list',
  'ops-schedules-list',
  'ops-memory-list',
];

function getVisibleSectionContentListboxes() {
  const out = [];
  for (const id of SECTION_CONTENT_LISTBOX_IDS) {
    const el = document.getElementById(id);
    if (el && isSectionContentListboxVisible(el)) out.push(el);
  }
  return out.sort((a, b) => {
    if (a === b) return 0;
    const pos = a.compareDocumentPosition(b);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  });
}

function focusDiskCleanupToolbarLast() {
  const wrap = document.querySelector('.disk-cleanup-toolbar');
  if (!wrap) return false;
  const items = getDiskCleanupToolbarActionItems(wrap);
  if (!items.length) return false;
  refreshDiskCleanupToolbarRovingTabindex(wrap, items[items.length - 1]);
  items[items.length - 1].focus();
  return true;
}

function focusSectionContentListboxLast(listbox) {
  if (!listbox || !isSectionContentListboxVisible(listbox)) return false;
  switch (listbox.id) {
    case 'details-content':
      return focusDetailsGridLast(listbox);
    case 'process-list': {
      if (isProcessDetailsModalOpen()) {
        if (tryChainProcessDetailsHeaderToForceQuitLast()) return true;
      }
      const rows = visibleProcessRows(listbox);
      if (!rows.length) return false;
      rows.forEach((r, i) =>
        r.setAttribute('tabindex', i === rows.length - 1 ? '0' : '-1')
      );
      rows[rows.length - 1].focus();
      if (typeof rows[rows.length - 1].scrollIntoView === 'function') {
        rows[rows.length - 1].scrollIntoView({ block: 'nearest' });
      }
      return true;
    }
    case 'monitors-list': {
      const items = visibleMonitorItems(listbox);
      if (!items.length) return false;
      const preferId = items[items.length - 1].getAttribute('data-monitor-id');
      syncMonitorsListTabOrder(listbox, preferId);
      items[items.length - 1].focus();
      if (typeof items[items.length - 1].scrollIntoView === 'function') {
        items[items.length - 1].scrollIntoView({ block: 'nearest' });
      }
      return true;
    }
    case 'chat-messages':
      if (typeof window.focusChatMessagesLast === 'function') {
        return window.focusChatMessagesLast(listbox);
      }
      return false;
    case 'logs-viewer': {
      const lines = visibleLogsLines(listbox);
      if (!lines.length) return false;
      syncLogsLinesTabOrder(listbox, lines[lines.length - 1]);
      lines[lines.length - 1].focus();
      lines[lines.length - 1].scrollIntoView({ block: 'nearest' });
      return true;
    }
    case 'disk-cleanup-scopes':
      return focusDiskCleanupScopesLast();
    case 'disk-cleanup-list':
      return focusDiskCleanupCategoriesLast();
    case 'ops-live-sessions':
    case 'ops-session-files':
    case 'ops-runs-list':
    case 'ops-agents-list':
    case 'ops-schedules-list':
    case 'ops-memory-list':
      return focusOpsListLastRow(listbox);
    default:
      return false;
  }
}

function tryChainSectionContentToFooter(listbox) {
  if (listbox?.id === 'details-content') {
    if (!isProcessesSectionCollapsed()) {
      if (focusProcessListFirst()) return true;
    }
    return tryChainFilterChipToFooterFirst();
  }
  if (listbox?.id === 'disk-cleanup-list') {
    return tryChainDiskCleanupCategoriesToToolbarFirst();
  }
  if (listbox?.id === 'logs-viewer') {
    return focusLogsToolbarFirst();
  }
  if (listbox?.id === 'monitors-list') {
    const items = visibleMonitorItems(listbox);
    if (items.length) {
      const last = items[items.length - 1];
      if (
        last.classList.contains('is-detail-open') &&
        focusMonitorDetailToolbarFirst(last)
      ) {
        return true;
      }
    }
  }
  if (listbox?.id === 'process-list' && isProcessDetailsModalOpen()) {
    if (focusProcessDetailHeroFirst()) return true;
  }
  return tryChainFilterChipToFooterFirst();
}

function tryChainDiskCleanupToolbarToFooterFirst() {
  return tryChainFilterChipToFooterFirst();
}

function tryChainFooterToSectionContentLast() {
  const diskContent = document.getElementById('disk-cleanup-content');
  const diskOpen =
    diskContent &&
    !diskContent.hidden &&
    diskContent.getClientRects().length > 0;
  if (diskOpen) {
    if (focusDiskCleanupToolbarLast()) return true;
    if (focusDiskCleanupCategoriesLast()) return true;
    if (focusDiskCleanupAddScopeLast()) return true;
    if (focusDiskCleanupScopesLast()) return true;
  }
  if (
    isDiskCleanupCollapsedGlanceVisible() &&
    focusDiskCleanupCollapsedGlance()
  ) {
    return true;
  }
  if (
    typeof window.isOpsCollapsedGlanceVisible === 'function' &&
    window.isOpsCollapsedGlanceVisible() &&
    typeof window.focusOpsCollapsedGlance === 'function' &&
    window.focusOpsCollapsedGlance()
  ) {
    return true;
  }
  if (isLogsErrorGlanceVisible() && focusLogsErrorGlance()) {
    return true;
  }
  if (
    isPerplexityCollapsedGlanceVisible() &&
    focusPerplexityCollapsedGlance()
  ) {
    return true;
  }
  if (
    typeof window.focusPerplexitySetupLast === 'function' &&
    window.focusPerplexitySetupLast()
  ) {
    return true;
  }
  if (
    typeof window.focusPerplexitySearchLast === 'function' &&
    window.focusPerplexitySearchLast()
  ) {
    return true;
  }
  if (
    typeof window.focusLogsToolbarLast === 'function' &&
    window.focusLogsToolbarLast()
  ) {
    return true;
  }
  if (isMonitorsSectionOpen()) {
    const monitorsList = document.getElementById('monitors-list');
    const monitorItems = monitorsList ? visibleMonitorItems(monitorsList) : [];
    for (let i = monitorItems.length - 1; i >= 0; i -= 1) {
      if (
        monitorItems[i].classList.contains('is-detail-open') &&
        focusMonitorDetailToolbarLast(monitorItems[i])
      ) {
        return true;
      }
    }
  }
  if (isMonitorsCollapsedGlanceVisible() && focusMonitorsCollapsedGlance()) {
    return true;
  }
  if (isProcessDetailsModalOpen()) {
    if (tryChainProcessDetailsHeaderToForceQuitLast()) return true;
  }
  if (focusProcessesCollapsedGlanceLast()) {
    return true;
  }
  if (isDetailsCollapsedGlanceVisible() && focusDetailsCollapsedGlance()) {
    return true;
  }
  if (
    isOllamaCollapsedGlanceVisible() &&
    focusOllamaCollapsedGlance()
  ) {
    return true;
  }
  if (
    typeof window.focusChatComposerLast === 'function' &&
    window.focusChatComposerLast()
  ) {
    return true;
  }
  const listboxes = getVisibleSectionContentListboxes();
  for (let i = listboxes.length - 1; i >= 0; i -= 1) {
    const id = listboxes[i].id;
    if (id === 'disk-cleanup-scopes' || id === 'disk-cleanup-list') continue;
    if (focusSectionContentListboxLast(listboxes[i])) return true;
  }
  return false;
}

function focusSectionContentListbox(el) {
  if (!el || el.hidden) return false;
  if (el.id === 'details-content') {
    return focusDetailsGridFirst(el);
  }
  if (el.id === 'process-list') {
    return focusProcessListFirst(el);
  }
  const visible =
    el.getClientRects().length > 0 ||
    el.offsetParent !== null ||
    el.classList?.contains('ops-list');
  if (!visible) return false;
  if (el.classList && el.classList.contains('ops-list')) {
    return focusOpsListFirstRow(el);
  }
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
  if (!el.getAttribute('role')) el.setAttribute('role', 'listbox');
  el.focus();
  return true;
}

function tryChainFilterChipWrapToContent(wrap) {
  const listbox = getFilterChipWrapContentListbox(wrap);
  if (wrap?.id === 'rings-filter-chips') {
    const chips = getRingGaugeChips();
    if (!chips.length) return false;
    refreshRingGaugeRovingTabindex(chips[0]);
    chips[0].focus();
    return true;
  }
  if (wrap?.id === 'disk-cleanup-scope-filter-chips') {
    const scopeRows = listbox
      ? Array.from(listbox.querySelectorAll('.disk-cleanup-scope-row')).filter(
          (el) => el.style.display !== 'none'
        )
      : [];
    if (scopeRows.length && focusSectionContentListbox(listbox)) return true;
    return focusDiskCleanupCategoriesFirst();
  }
  if (wrap?.id === 'disk-cleanup-filter-chips') {
    return focusDiskCleanupCategoriesFirst();
  }
  if (wrap?.id === 'chat-filter-chips') {
    if (
      typeof window.focusChatEmptySuggestionFirst === 'function' &&
      window.focusChatEmptySuggestionFirst()
    ) {
      return true;
    }
  }
  return focusSectionContentListbox(listbox);
}

function tryChainListboxToFilterChips(listbox) {
  const wrap = getFilterChipWrapForContentListbox(listbox);
  if (!wrap || !isFilterChipWrapVisible(wrap)) return false;
  const chips = getFilterChipButtons(wrap);
  if (!chips.length) return false;
  return focusFilterChipButton(chips[chips.length - 1]);
}

function tryListboxChainBackToFilterChips(e, listbox, idx, itemCount) {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const back =
    e.key === 'ArrowUp' ||
    e.key === 'k' ||
    e.key === 'K';
  if (!back) return false;
  if (e.target === listbox) {
    if (tryChainListboxToFilterChips(listbox)) {
      e.preventDefault();
      e.stopPropagation();
      return true;
    }
    return false;
  }
  if (idx === 0 && itemCount > 0) {
    if (tryChainListboxToFilterChips(listbox)) {
      e.preventDefault();
      e.stopPropagation();
      return true;
    }
  }
  return false;
}

window.tryChainListboxToFilterChips = tryChainListboxToFilterChips;
window.tryChainFilterChipWrapToContent = tryChainFilterChipWrapToContent;
window.tryChainSectionContentToFooter = tryChainSectionContentToFooter;
window.tryChainFilterChipToFooterFirst = tryChainFilterChipToFooterFirst;
window.tryChainFooterToSectionContentLast = tryChainFooterToSectionContentLast;

function focusFilterChipButton(btn) {
  if (!btn) return false;
  const wrap = btn.closest(
    '.rings-filter-chips, .processes-filter-chips, .monitors-filter-chips, .logs-filter-chips, .disk-cleanup-scope-filter-chips, .disk-cleanup-filter-chips, .chat-filter-chips, .perplexity-filter-chips, .ops-session-kind-chips, .ops-memory-kind-chips, .ops-runs-lane-chips, .ops-agents-enabled-chips, .ops-schedules-kind-chips'
  );
  if (wrap) refreshFilterChipRovingTabindex(wrap, btn);
  btn.focus();
  return true;
}

function refreshFilterChipRovingTabindex(wrap, preferred) {
  const chips = getFilterChipButtons(wrap);
  if (!chips.length) return;
  const focused = chips.find((el) => el === document.activeElement);
  const current =
    (preferred && chips.includes(preferred) && preferred) ||
    focused ||
    chips.find((el) => el.tabIndex === 0) ||
    chips[0];
  for (const el of chips) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

function ensureFilterChipKbStyles() {
  if (document.getElementById('mac-stats-filter-chip-kb-styles')) return;
  const style = document.createElement('style');
  style.id = 'mac-stats-filter-chip-kb-styles';
  style.textContent = `
    .filter-chip-kb-hint {
      display: none;
      margin: 2px 0 0;
      font-size: 11px;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
      opacity: 1;
      width: 100%;
      flex-basis: 100%;
    }
    body.theme-data-poster .filter-chip-kb-hint,
    body.theme-dark .filter-chip-kb-hint,
    body.theme-neon .filter-chip-kb-hint,
    body.theme-futuristic .filter-chip-kb-hint {
      /* Was opacity 0.72 on inherit (~92% white) → ~66% white; mix on #0b0b10 (was early #0e0e14). */
      color: color-mix(in srgb, #ffffff 66%, #0b0b10);
      opacity: 1;
    }
    .processes-filter-chips,
    .monitors-filter-chips,
    .logs-filter-chips,
    .disk-cleanup-scope-filter-chips,
    .disk-cleanup-filter-chips,
    .chat-filter-chips,
    .perplexity-filter-chips,
    .ops-session-kind-chips,
    .ops-memory-kind-chips,
    .ops-runs-lane-chips,
    .ops-agents-enabled-chips,
    .ops-schedules-kind-chips {
      flex-wrap: wrap;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Filter-chip toolbar keyboard — click or Tab to a chip, then ←→ / h l / Home/End.
 * Exposed on window for ollama.js / agent-ops.js.
 */
function wireFilterChipToolbarKeyboard(wrap) {
  if (!wrap) return;
  ensureFilterChipKbStyles();
  /* Standing-backlog: filter-aware chip names (Disk Cleanup list / Monitors list parity). */
  const hint =
    wrap.id === 'processes-filter-chips'
      ? 'All · Pinned · Hot · ← → / h l · Home/End · Enter / Space selects · edges jump to temperature ring or the process list'
      : wrap.id === 'rings-filter-chips'
        ? 'All · Hot · ← → / h l · Home/End · Enter / Space selects · edges jump to Details, Settings, or ring gauges'
        : wrap.id === 'monitors-filter-chips'
          ? 'All · Up · Down · Slow · ← → / h l · Home/End · Enter / Space selects · edges jump to Monitors icon or the monitor list'
          : wrap.id === 'perplexity-filter-chips'
            ? 'All · Top · Snippet · ← → / h l · Home/End · Enter / Space selects · edges jump to Perplexity icon or the result list'
            : wrap.id === 'logs-filter-chips'
              ? 'All · Error · Warn · ← → / h l · Home/End · Enter / Space selects · edges jump to Debug Log icon or the log viewer'
              : wrap.id === 'disk-cleanup-scope-filter-chips'
                ? 'All · On · Off · ← → / h l · Home/End · Enter / Space selects · edges jump to Disk Cleanup icon or the scope list'
                : wrap.id === 'disk-cleanup-filter-chips'
                  ? 'All · Reclaim · Big · Clean · ← → / h l · Home/End · Enter / Space selects · edges jump to Disk Cleanup icon or the category list'
                  : wrap.id === 'chat-filter-chips'
                    ? 'All · You · Assistant · Errors · ← → / h l · Home/End · Enter / Space selects · edges jump to AI Chat icon or the message list'
                    : wrap.id === 'ops-agents-enabled-chips'
                      ? 'All · On · Off · ← → / h l · Home/End · Enter / Space selects · edges jump to Agent Ops or the agent list'
                      : wrap.id === 'ops-session-kind-chips'
                        ? 'All · Live · Files · ← → / h l · Home/End · Enter / Space selects · edges jump to Agent Ops or the session list'
                        : wrap.id === 'ops-schedules-kind-chips'
                          ? 'All · Jobs · Deliveries · ← → / h l · Home/End · Enter / Space selects · edges jump to Agent Ops or the schedule list'
                          : wrap.id === 'ops-memory-kind-chips'
                            ? 'All · Discord · Core · ← → / h l · Home/End · Enter / Space selects · edges jump to Agent Ops or the knowledge list'
                            : wrap.id === 'ops-runs-lane-chips'
                              ? 'All · Instant · Lite · Direct · Slow · Fail · ← → / h l · Home/End · Enter / Space selects · edges jump to Agent Ops or the run list'
                              : 'All · ← → / h l · Home/End · Enter / Space selects · edges jump to section icons or the section list';
  if (wrap.dataset.filterChipChainKbWired !== '1') {
    wrap.dataset.filterChipChainKbWired = '1';
    wrap.addEventListener(
      'keydown',
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const chips = getFilterChipButtons(wrap);
        if (!chips.length) return;
        const idx = chips.indexOf(document.activeElement);
        if (idx < 0) return;
        const forward =
          e.key === 'ArrowRight' ||
          e.key === 'l' ||
          e.key === 'ArrowDown' ||
          e.key === 'j';
        const back =
          e.key === 'ArrowLeft' ||
          e.key === 'h' ||
          e.key === 'ArrowUp' ||
          e.key === 'k';
        if (back && idx === 0) {
          const wraps = getFilterChipWraps();
          const wrapIdx = wraps.indexOf(wrap);
          if (wrapIdx > 0) {
            const prev = getFilterChipButtons(wraps[wrapIdx - 1]);
            if (prev.length) {
              focusFilterChipButton(prev[prev.length - 1]);
              e.preventDefault();
              e.stopPropagation();
            }
          } else if (
            wrap.id === 'monitors-filter-chips' &&
            tryChainMonitorsSectionToIconLine()
          ) {
            e.preventDefault();
            e.stopPropagation();
          } else if (
            wrap.id === 'perplexity-filter-chips' &&
            tryChainPerplexityFilterToIconLine()
          ) {
            e.preventDefault();
            e.stopPropagation();
          } else if (
            wrap.id === 'logs-filter-chips' &&
            tryChainLogsFilterToIconLine()
          ) {
            e.preventDefault();
            e.stopPropagation();
          } else if (
            wrap.id === 'chat-filter-chips' &&
            tryChainOllamaSectionToIconLine()
          ) {
            e.preventDefault();
            e.stopPropagation();
          } else if (
            (wrap.id === 'disk-cleanup-scope-filter-chips' ||
              wrap.id === 'disk-cleanup-filter-chips') &&
            tryChainDiskCleanupSectionToIconLine()
          ) {
            e.preventDefault();
            e.stopPropagation();
          } else if (
            (wrap.id === 'ops-agents-enabled-chips' ||
              wrap.id === 'ops-session-kind-chips' ||
              wrap.id === 'ops-schedules-kind-chips' ||
              wrap.id === 'ops-memory-kind-chips' ||
              wrap.id === 'ops-runs-lane-chips') &&
            typeof window.tryChainAgentOpsSectionToIconLine === 'function' &&
            window.tryChainAgentOpsSectionToIconLine()
          ) {
            e.preventDefault();
            e.stopPropagation();
          } else if (wrap.id === 'processes-filter-chips') {
            const upOnly = e.key === 'ArrowUp' || e.key === 'k';
            const chained =
              (upOnly &&
                (tryChainProcessesFilterToSparklineLast() ||
                  tryChainProcessesFilterToRingGaugeLast() ||
                  tryChainProcessesFilterToCpuHeaderRefresh())) ||
              (!upOnly &&
                (tryChainProcessesFilterToRingGaugeLast() ||
                  tryChainProcessesFilterToSparklineLast() ||
                  tryChainProcessesFilterToCpuHeaderRefresh()));
            if (chained) {
              e.preventDefault();
              e.stopPropagation();
            }
          } else if (wrap.id === 'rings-filter-chips') {
            if (
              tryChainRingGaugeToDetailsFirst() ||
              tryChainRingGaugeToHeaderSettings()
            ) {
              e.preventDefault();
              e.stopPropagation();
            }
          } else if (tryChainFilterChipToIconLineLast()) {
            e.preventDefault();
            e.stopPropagation();
          }
        } else if (forward && idx === chips.length - 1) {
          if (tryChainFilterChipWrapToContent(wrap)) {
            e.preventDefault();
            e.stopPropagation();
          } else {
            const wraps = getFilterChipWraps();
            const wrapIdx = wraps.indexOf(wrap);
            if (wrapIdx >= 0 && wrapIdx < wraps.length - 1) {
              const next = getFilterChipButtons(wraps[wrapIdx + 1]);
              if (next.length) {
                focusFilterChipButton(next[0]);
                e.preventDefault();
                e.stopPropagation();
              }
            } else if (tryChainFilterChipToFooterFirst()) {
              e.preventDefault();
              e.stopPropagation();
            }
          }
        }
      },
      true
    );
  }
  wireToolbarKeyboard(
    wrap,
    () => getFilterChipButtons(wrap),
    (preferred) => refreshFilterChipRovingTabindex(wrap, preferred),
    hint
  );
  // Legacy flag — ensure*FilterChips checks this before re-wiring listeners.
  wrap.dataset.filterChipKbWired = '1';
}
window.wireFilterChipToolbarKeyboard = wireFilterChipToolbarKeyboard;

/** Theme name on the footer version label. First paint may say "None yet". */
function footerThemeLabel(el) {
  if (!el) return "";
  const fromData = (el.getAttribute("data-theme-label") || "").trim();
  if (fromData) return fromData;
  const text = (el.textContent || "").trim();
  const parts = text.split(" v");
  if (parts.length < 2) return "";
  const name = parts[0].trim();
  if (!name || /^none yet$/i.test(name) || /^unknown$/i.test(name)) return "";
  return name;
}
window.footerThemeLabel = footerThemeLabel;

// App version cache — compile-time string; also kept in localStorage / ?v=.
let appVersionCache = null;

/** Sync hint already on disk / in the theme URL — paint before any IPC. */
function cachedAppVersionHint() {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("v");
    if (fromUrl && /^\d+\.\d+/.test(fromUrl)) return fromUrl.replace(/^v/i, "");
  } catch (_) {
    /* ignore */
  }
  try {
    const fromAsset = localStorage.getItem("macStatsAssetVersion");
    if (fromAsset && fromAsset !== "unknown") return fromAsset.replace(/^v/i, "");
    const fromApp = localStorage.getItem("appVersion");
    if (fromApp && fromApp !== "unknown") return fromApp.replace(/^v/i, "");
  } catch (_) {
    /* ignore */
  }
  return null;
}

function paintFooterAppVersion(version) {
  if (!version || version === "unknown") return;
  const versionElements = document.querySelectorAll(
    ".app-version, .theme-version, .arch-version"
  );
  versionElements.forEach((el) => {
    const themeName = footerThemeLabel(el);
    const next = themeName ? `${themeName} v${version}` : `v${version}`;
    if (el.textContent !== next) el.textContent = next;
  });
}

/** First paint: show cached version so the footer is not "None yet". */
function paintFooterAppVersionFromCache() {
  const hint = cachedAppVersionHint();
  if (!hint) return;
  if (appVersionCache === null) appVersionCache = hint;
  paintFooterAppVersion(hint);
}

async function fetchAppVersion() {
  if (appVersionCache !== null) {
    paintFooterAppVersion(appVersionCache);
    return appVersionCache;
  }

  // Instant paint from memory / disk before the (cheap) IPC round-trip.
  paintFooterAppVersionFromCache();

  const inv = getInvoke();
  if (!inv) {
    appVersionCache = appVersionCache || "unknown";
    return appVersionCache;
  }

  try {
    appVersionCache = await inv("get_app_version");
    // Alt-tab during get_app_version: keep cache, skip DOM/reload wake (#14).
    if (windowOccluded() || windowPollsPaused) {
      return appVersionCache;
    }
    try {
      document.title = "mac-stats · glad you're here";
    } catch (_) {}
    try {
      const prev = localStorage.getItem("macStatsAssetVersion");
      if (prev !== appVersionCache) {
        localStorage.setItem("macStatsAssetVersion", appVersionCache);
        try {
          localStorage.setItem("appVersion", appVersionCache);
        } catch (_) {
          /* ignore */
        }
        // Hard reload theme shell once per version so gauge/layout HTML updates stick.
        if (prev) {
          window.location.replace(`../../cpu.html?v=${encodeURIComponent(appVersionCache)}`);
          return appVersionCache;
        }
      }
    } catch (_) {}
    paintFooterAppVersion(appVersionCache);
    return appVersionCache;
  } catch (error) {
    console.error("Error fetching app version:", error);
    appVersionCache = appVersionCache || "unknown";
    return appVersionCache;
  }
}

// Try multiple initialization strategies
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    // Footer version from localStorage / ?v= before any IPC.
    paintFooterAppVersionFromCache();
    wireMetricEmptyLabels();
    // Version / ring / monitoring arm on focus or late fallback (#14).
    init();
  });
} else {
  paintFooterAppVersionFromCache();
  wireMetricEmptyLabels();
  init();
}

/** Shared glass styles for first-launch tip + update banner. */
function ensureAppBannerStyles() {
  if (document.getElementById("mac-stats-banner-styles")) return;
  const style = document.createElement("style");
  style.id = "mac-stats-banner-styles";
  style.textContent = `
    #mac-stats-banners {
      position: fixed;
      top: 14px;
      left: 16px;
      right: 16px;
      z-index: 9999;
      display: flex;
      flex-direction: column;
      gap: 8px;
      pointer-events: none;
    }
    #mac-stats-banners > * { pointer-events: auto; }
    #mac-stats-first-launch-tip,
    #mac-stats-update-banner {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      margin: 0;
      padding: 12px 12px 12px 14px;
      border-radius: 14px;
      font: 12px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
      /* Opaque type — was rgba glass fallback (#14). CRT remaps in agent-ops.css. */
      color: var(--text, color-mix(in srgb, #0c0c10 88%, #ffffff));
      background: var(--panel, #f7f7fa);
      border: 1px solid var(--panel-border, color-mix(in srgb, #000 8%, #ffffff));
      box-shadow: none;
      /* No live backdrop-filter — keeps WebView compositor busy (#14). */
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
      animation: none;
    }
    @keyframes mac-stats-banner-in {
      from { opacity: 0; transform: translateY(-6px); }
      to { opacity: 1; transform: translateY(0); }
    }
    #mac-stats-update-banner {
      /* Opaque wash — was panel rgba(…,0.72) + transparent border glass (#14). */
      background: color-mix(in srgb, var(--accent, #8bb4e8) 22%, var(--panel, #ffffff));
      border-color: color-mix(in srgb, var(--accent, #8bb4e8) 35%, #ffffff);
    }
    #mac-stats-first-launch-tip .tip-glyph,
    #mac-stats-update-banner .tip-glyph {
      flex-shrink: 0;
      width: 28px;
      height: 28px;
      border-radius: 9px;
      display: flex;
      align-items: center;
      justify-content: center;
      /* Opaque glyph — was white rgba glass + inset (#14). */
      background: color-mix(in srgb, #ffffff 45%, #f7f7fa);
      border: 1px solid color-mix(in srgb, #ffffff 55%, #e8e8ee);
      box-shadow: none;
      color: var(--muted, color-mix(in srgb, #0c0c10 50%, #ffffff));
    }
    #mac-stats-update-banner .tip-glyph {
      color: color-mix(in srgb, var(--accent, #007aff) 70%, var(--text, #1d1d1f));
    }
    #mac-stats-first-launch-tip .tip-glyph svg,
    #mac-stats-update-banner .tip-glyph svg {
      width: 14px;
      height: 14px;
      display: block;
    }
    #mac-stats-first-launch-tip .tip-body,
    #mac-stats-update-banner .tip-body {
      flex: 1;
      min-width: 0;
      display: grid;
      gap: 3px;
      padding-top: 1px;
    }
    #mac-stats-first-launch-tip .tip-title,
    #mac-stats-update-banner .tip-title {
      font-size: 13px;
      font-weight: 650;
      letter-spacing: -0.01em;
      color: var(--text, color-mix(in srgb, #0c0c10 88%, #ffffff));
    }
    #mac-stats-first-launch-tip .tip-copy,
    #mac-stats-update-banner .tip-copy {
      font-size: 12px;
      line-height: 1.45;
      color: var(--muted, color-mix(in srgb, #0c0c10 55%, #ffffff));
    }
    #mac-stats-first-launch-tip .tip-copy strong,
    #mac-stats-update-banner .tip-copy strong {
      font-weight: 600;
      color: var(--text, color-mix(in srgb, #0c0c10 78%, #ffffff));
    }
    #mac-stats-first-launch-tip code,
    #mac-stats-update-banner code {
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 11px;
      padding: 1px 5px;
      border-radius: 5px;
      /* Opaque code chip — was rgba glass (#14). */
      background: color-mix(in srgb, #0c0c10 6%, #ffffff);
      border: 1px solid color-mix(in srgb, #0c0c10 4%, #ffffff);
      color: var(--text, color-mix(in srgb, #0c0c10 72%, #ffffff));
    }
    #mac-stats-first-launch-tip .tip-dismiss,
    #mac-stats-update-banner .tip-dismiss {
      flex-shrink: 0;
      width: 24px;
      height: 24px;
      margin-top: 2px;
      /* Opaque dismiss — was white/ink rgba glass (#14). */
      border: 1px solid color-mix(in srgb, #0c0c10 8%, #ffffff);
      border-radius: 8px;
      background: color-mix(in srgb, #ffffff 35%, #f7f7fa);
      cursor: pointer;
      font-size: 14px;
      line-height: 1;
      color: var(--muted, color-mix(in srgb, #0c0c10 45%, #ffffff));
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }
    #mac-stats-first-launch-tip .tip-dismiss:hover,
    #mac-stats-update-banner .tip-dismiss:hover {
      color: var(--text, color-mix(in srgb, #0c0c10 80%, #ffffff));
      background: color-mix(in srgb, #ffffff 55%, #f0f0f4);
      border-color: color-mix(in srgb, #0c0c10 12%, #ffffff);
    }
    #mac-stats-update-banner a {
      color: inherit;
      font-weight: 600;
      text-decoration: underline;
      /* Opaque underline — was color-mix(…, transparent) glass (#14). */
      text-decoration-color: color-mix(in srgb, currentColor 35%, #ffffff);
      text-underline-offset: 2px;
    }
    #mac-stats-update-banner a:hover {
      text-decoration-color: currentColor;
    }
  `;
  document.head.appendChild(style);
}

function getAppBannerHost() {
  ensureAppBannerStyles();
  let host = document.getElementById("mac-stats-banners");
  if (!host) {
    host = document.createElement("div");
    host.id = "mac-stats-banners";
    document.body.prepend(host);
  }
  return host;
}

/** Non-intrusive first-open tip: where config lives + Ollama requirement. */
function showFirstLaunchTip() {
  try {
    if (localStorage.getItem("mac_stats_first_launch_tip_v1") === "1") return;
  } catch (_) {
    return;
  }
  if (document.getElementById("mac-stats-first-launch-tip")) return;

  const tip = document.createElement("div");
  tip.id = "mac-stats-first-launch-tip";
  tip.setAttribute("role", "status");
  tip.innerHTML = `
    <div class="tip-glyph" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="9"></circle>
        <path d="M12 8v.01"></path>
        <path d="M11 12h1v4h1"></path>
      </svg>
    </div>
    <div class="tip-body">
      <div class="tip-title">Welcome</div>
      <div class="tip-copy">
        Settings &amp; logs live in <code>~/.mac-stats/</code>.
        AI chat needs <strong>Ollama</strong> running locally with a model
        (e.g. <code>ollama pull llama3.2</code>).
      </div>
    </div>
    <button type="button" class="tip-dismiss" title="Dismiss" aria-label="Dismiss">×</button>
  `;
  tip.querySelector("button").addEventListener("click", () => {
    try {
      localStorage.setItem("mac_stats_first_launch_tip_v1", "1");
    } catch (_) {}
    tip.remove();
    const host = document.getElementById("mac-stats-banners");
    if (host && !host.children.length) host.remove();
  });
  getAppBannerHost().prepend(tip);
}

function parseSemverParts(v) {
  const s = String(v || "").replace(/^v/i, "").split(/[+-]/)[0];
  return s.split(".").map((n) => parseInt(n, 10) || 0);
}

function isNewerVersion(latest, current) {
  const a = parseSemverParts(latest);
  const b = parseSemverParts(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}

/** Lightweight GitHub Releases check (once per day). */
async function checkForAppUpdate(currentVersion) {
  if (!currentVersion || currentVersion === "unknown") return;
  try {
    const dayKey = new Date().toISOString().slice(0, 10);
    if (localStorage.getItem("mac_stats_update_checked_day") === dayKey) return;
    localStorage.setItem("mac_stats_update_checked_day", dayKey);
  } catch (_) {
    return;
  }

  let latestTag = null;
  let htmlUrl = "https://github.com/raro42/mac-stats/releases/latest";
  try {
    const res = await fetch(
      "https://api.github.com/repos/raro42/mac-stats/releases/latest",
      { headers: { Accept: "application/vnd.github+json" } }
    );
    if (!res.ok) return;
    const data = await res.json();
    latestTag = data.tag_name || data.name;
    if (data.html_url) htmlUrl = data.html_url;
  } catch (err) {
    console.debug("Update check skipped:", err);
    return;
  }
  // Alt-tab during GitHub fetch: do not mount update chrome while parked (#14).
  if (windowWorkPaused()) return;
  if (!latestTag || !isNewerVersion(latestTag, currentVersion)) return;

  const dismissKey = `mac_stats_update_dismissed_${latestTag}`;
  try {
    if (localStorage.getItem(dismissKey) === "1") return;
  } catch (_) {}

  if (document.getElementById("mac-stats-update-banner")) return;
  if (windowWorkPaused()) return;

  // Only show brew upgrade when Caskroom has mac-stats (#21). DMG / one-liner
  // installs get "Cask not installed" if they copy a brew hint.
  let brewHint = "";
  try {
    const inv = typeof getInvoke === "function" ? getInvoke() : invoke;
    if (inv && (await inv("is_homebrew_cask_install"))) {
      brewHint =
        ' · Upgrade with Homebrew: <code>brew upgrade --cask mac-stats</code>';
    }
  } catch (_) {
    /* ignore — treat as non-Homebrew */
  }
  if (windowWorkPaused()) return;
  if (document.getElementById("mac-stats-update-banner")) return;

  const banner = document.createElement("div");
  banner.id = "mac-stats-update-banner";
  banner.setAttribute("role", "status");
  banner.innerHTML = `
    <div class="tip-glyph" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 3v12"></path>
        <path d="M8 11l4 4 4-4"></path>
        <path d="M5 19h14"></path>
      </svg>
    </div>
    <div class="tip-body">
      <div class="tip-title">Update available</div>
      <div class="tip-copy">
        <strong>${latestTag}</strong> is ready (you have v${currentVersion}).
        <a href="${htmlUrl}" target="_blank" rel="noopener">Release notes / DMG</a>${brewHint}
      </div>
    </div>
    <button type="button" class="tip-dismiss" title="Dismiss" aria-label="Dismiss">×</button>
  `;
  banner.querySelector("button").addEventListener("click", () => {
    try {
      localStorage.setItem(dismissKey, "1");
    } catch (_) {}
    banner.remove();
    const host = document.getElementById("mac-stats-banners");
    if (host && !host.children.length) host.remove();
  });
  getAppBannerHost().appendChild(banner);
}

window.addEventListener("load", () => {
  if (!invoke) {
    init();
  }
});

/** Cancel a pending idle resume so blur/focus churn does not stack work (#14). */
let resumeIdlePollsIdleHandle = null;
let resumeIdlePollsTimeoutId = null;
/** Pending idle focus get_cpu_details (cancel on blur) (#14). */
let focusRefreshIdleHandle = null;
let focusRefreshTimeoutId = null;
/** True while Focused(false) / blur has parked secondary polls (#14). */
let windowPollsPaused = false;

function cancelDeferredResumeIdleWindowPolls() {
  if (
    resumeIdlePollsIdleHandle != null &&
    typeof window.cancelIdleCallback === "function"
  ) {
    try {
      window.cancelIdleCallback(resumeIdlePollsIdleHandle);
    } catch (_) {
      /* ignore */
    }
  }
  resumeIdlePollsIdleHandle = null;
  if (resumeIdlePollsTimeoutId != null) {
    clearTimeout(resumeIdlePollsTimeoutId);
    resumeIdlePollsTimeoutId = null;
  }
}

function cancelDeferredFocusRefresh() {
  if (
    focusRefreshIdleHandle != null &&
    typeof window.cancelIdleCallback === "function"
  ) {
    try {
      window.cancelIdleCallback(focusRefreshIdleHandle);
    } catch (_) {
      /* ignore */
    }
  }
  focusRefreshIdleHandle = null;
  if (focusRefreshTimeoutId != null) {
    clearTimeout(focusRefreshTimeoutId);
    focusRefreshTimeoutId = null;
  }
}

function scheduleDeferredFocusRefresh() {
  cancelDeferredFocusRefresh();
  const run = () => {
    focusRefreshIdleHandle = null;
    focusRefreshTimeoutId = null;
    if (windowPollsPaused || windowOccluded()) return;
    // Arm slow interval here — not on the focus event (#14).
    if (!refreshInterval) startRefresh();
    if (
      lastMetricsRefreshMs &&
      Date.now() - lastMetricsRefreshMs < CPU_WINDOW_REFRESH_MS
    ) {
      return;
    }
    refresh();
  };
  // Idle-defer get_cpu_details briefly so focus does not stack with shell unpark (#14 / #15).
  if (typeof window.requestIdleCallback === "function") {
    focusRefreshIdleHandle = window.requestIdleCallback(run, {
      timeout: 100,
    });
  } else {
    focusRefreshTimeoutId = setTimeout(run, 100);
  }
}

function pauseIdleWindowPolls() {
  windowPollsPaused = true;
  cancelDeferredResumeIdleWindowPolls();
  cancelDeferredFocusRefresh();
  // Drop pending open-path / focus-resume idles so blur does not still arm
  // gauges, version IPC, sparkline GPU, history seed, or monitoring (#14).
  cancelDeferredCpuWindowMetricsOnce();
  cancelDeferredLateOpenFallback();
  cancelDeferredCpuWindowVersionOnce();
  cancelDeferredAfterFirstUnpark();
  cancelDeferredHistorySeed();
  cancelDeferredMonitoringFeaturesOnce();
  // Drop queued gauge/DOM rAF so a scheduled frame does not paint after park (#14).
  clearPendingDOMUpdates();
  setDocumentOccluded(true);
  stopRefresh();
  stopDiscordIconStatus();
  stopLogsGlancePoll();
  stopLogsAutoRefresh();
  stopDiskCleanupGlancePoll();
  // Process Details live refresh: stop while parked (#14).
  if (processDetailsRefreshInterval) {
    clearInterval(processDetailsRefreshInterval);
    processDetailsRefreshInterval = null;
  }
  if (monitorsUpdateInterval) {
    clearInterval(monitorsUpdateInterval);
    monitorsUpdateInterval = null;
  }
  if (typeof window.__macStatsPauseAgentOpsPolls === "function") {
    window.__macStatsPauseAgentOpsPolls();
  }
  // Drop sparkline GPU backing stores while occluded (#14).
  setHistoryGpuUnparkedClass(false);
  const hist = window.themeHistory;
  if (hist && typeof hist.park === "function") {
    hist.park();
  }
  // Data-poster history canvases: same park gate (not only document.hidden) (#14).
  if (typeof window.__macStatsPauseHistoryCharts === "function") {
    window.__macStatsPauseHistoryCharts();
  } else {
    const hc = window.historyCharts;
    if (hc && typeof hc.park === "function") hc.park();
  }
}

/**
 * Secondary polls + sparkline GPU after focus. Do not unpark or restart IPC
 * on the focus event itself — that undid chart-line idle unpark and stacked
 * Discord/logs/history/Agent Ops with get_cpu_details (#14).
 */
function applyDeferredResumeIdleWindowPolls() {
  // Prefer pause flag over hasFocus — macOS Focused(true) can resume while
  // document.hasFocus() is still false (#14).
  if (windowPollsPaused || document.hidden) return;
  // Arm slow metrics interval on idle — not on the focus event (#14).
  if (!refreshInterval) startRefresh();
  setHistoryGpuUnparkedClass(true);
  const hist = window.themeHistory;
  if (hist && typeof hist.unpark === "function") {
    hist.unpark();
  }
  if (typeof window.__macStatsResumeHistoryCharts === "function") {
    window.__macStatsResumeHistoryCharts();
  } else {
    const hc = window.historyCharts;
    if (hc && typeof hc.unpark === "function") hc.unpark();
  }
  // Discord icon: localStorage paint only — skip is_discord_gateway_ready (#14).
  startDiscordIconStatus();
  // Collapsed Debug Log: skip read_debug_log glance IPC (glance hidden anyway, #14).
  if (typeof logsSectionCollapsed === "undefined" || !logsSectionCollapsed) {
    startLogsGlancePoll();
  } else {
    stopLogsGlancePoll();
  }
  // Debug Log live tail — only when the section is open and auto-refresh is on.
  const logsAuto = document.getElementById("logs-autorefresh");
  if (
    typeof logsSectionCollapsed !== "undefined" &&
    !logsSectionCollapsed &&
    logsAuto &&
    logsAuto.checked
  ) {
    startLogsAutoRefresh();
  }
  // Collapsed Disk Cleanup: shallow glance poll only (no Downloads/Trash deep scan, #14).
  if (typeof diskCleanupCollapsed !== "undefined" && diskCleanupCollapsed) {
    if (typeof startDiskCleanupGlancePoll === "function") {
      startDiskCleanupGlancePoll();
    }
  } else if (typeof stopDiskCleanupGlancePoll === "function") {
    stopDiskCleanupGlancePoll();
  }
  if (typeof window.__macStatsResumeAgentOpsPolls === "function") {
    window.__macStatsResumeAgentOpsPolls();
  }
  // Ollama: recheck only when AI is on (localStorage) — avoid open-path configure (#14).
  {
    let aiOn = null;
    if (typeof window.__macStatsReadAiAgentEnabledLocal === "function") {
      aiOn = window.__macStatsReadAiAgentEnabledLocal();
    } else {
      try {
        const raw = localStorage.getItem("ai_agent_enabled");
        aiOn = raw === null ? null : raw === "true";
      } catch (_) {
        aiOn = null;
      }
    }
    if (aiOn === true && window.Ollama) {
      if (typeof window.Ollama.ensureInitialized === "function") {
        void window.Ollama.ensureInitialized();
      } else if (typeof window.Ollama.checkConnection === "function") {
        void checkOllamaConnection();
      }
    }
  }
  // Flush stream chunks buffered while the shell was parked (#14).
  if (window.Ollama && typeof window.Ollama.flushParkedStream === "function") {
    window.Ollama.flushParkedStream();
  }
  // Product toggles: re-apply AI visibility from localStorage (no IPC) (#14).
  if (typeof window.__macStatsApplyAiUiFromLocal === "function") {
    window.__macStatsApplyAiUiFromLocal();
  } else if (typeof window.__macStatsLoadProductToggleStatesAiOnly === "function") {
    void window.__macStatsLoadProductToggleStatesAiOnly();
  }
  // Monitoring idle: localStorage section cache only (no get_cpu_window_ui_state, #14).
  if (window.__macStatsMonitoringFeaturesStarted) {
    // Collapsed Top Processes: skip get_pinned_process_names (localStorage seeds) (#14).
    if (!isProcessesSectionCollapsed()) {
      void hydratePinnedProcessNamesFromDisk();
    }
    if (typeof window.__macStatsApplyCpuWindowCompactFromLocal === "function") {
      window.__macStatsApplyCpuWindowCompactFromLocal();
    }
  }
  // Settings open while away: finish full Product toggle fan-out on resume (#14).
  if (
    typeof window.isSettingsModalOpen === "function" &&
    window.isSettingsModalOpen()
  ) {
    if (typeof window.__macStatsLoadProductToggleStates === "function") {
      void window.__macStatsLoadProductToggleStates({ aiOnly: false });
    }
    // Credential / decorations status deferred from open (#14).
    if (typeof window.__macStatsEnsureSettingsCredentialWiring === "function") {
      window.__macStatsEnsureSettingsCredentialWiring();
    }
    if (typeof window.__macStatsRefreshSettingsCredentialStatuses === "function") {
      window.__macStatsRefreshSettingsCredentialStatuses();
    }
    if (typeof window.__macStatsLoadWindowDecorationsPreference === "function") {
      void window.__macStatsLoadWindowDecorationsPreference();
    }
  }
  // Monitors settings popover may have been wiped then parked mid-flight (#14).
  {
    const monitorsPopover = document.getElementById("monitors-settings-popover");
    if (
      monitorsPopover &&
      monitorsPopover.style.display !== "none" &&
      monitorsPopover.getAttribute("aria-hidden") !== "true"
    ) {
      void refreshMonitorsSettingsList();
    }
  }
  // Monitors: collapsed uses last-known icon wash + keep-header glance; expanded hydrates + list poll (#14 / #24).
  if (monitorsCollapsed) {
    if (monitorsUpdateInterval) {
      clearInterval(monitorsUpdateInterval);
      monitorsUpdateInterval = null;
    }
    paintMonitorsIconFromLocal();
    warmMonitorsCollapsedGlanceFromLocal();
  } else {
    // Focus resume used to arm only the 30s poll — empty first-paint stayed (#24).
    void ensureMonitorsListHydrated();
    updateMonitorsSummary();
    if (!monitorsUpdateInterval) {
      monitorsUpdateInterval = setInterval(() => {
        if (windowWorkPaused()) return;
        updateMonitorsSummary();
        loadMonitors().then(() => {
          if (windowWorkPaused()) return;
          updateMonitorsHeight();
        });
      }, 30000);
    }
  }
  // Process Details: blur cleared the live interval — re-arm if still open (#14).
  if (
    currentProcessPid != null &&
    processDetailsModal &&
    processDetailsModal.style.display !== "none" &&
    !processDetailsRefreshInterval
  ) {
    processDetailsRefreshInterval = setInterval(() => {
      if (windowWorkPaused()) return;
      if (
        currentProcessPid !== null &&
        processDetailsModal &&
        processDetailsModal.style.display !== "none"
      ) {
        updateProcessDetailsContent(currentProcessPid);
      } else if (processDetailsRefreshInterval) {
        clearInterval(processDetailsRefreshInterval);
        processDetailsRefreshInterval = null;
      }
    }, 2000);
  }
}

function resumeIdleWindowPolls() {
  if (document.hidden) return;
  windowPollsPaused = false;
  setDocumentOccluded(false);
  cancelDeferredResumeIdleWindowPolls();
  // Brief idle so alt-tab does not instantly reallocate canvas + secondary IPC (#14 / #15).
  const run = () => {
    resumeIdlePollsIdleHandle = null;
    resumeIdlePollsTimeoutId = null;
    applyDeferredResumeIdleWindowPolls();
  };
  if (typeof window.requestIdleCallback === "function") {
    resumeIdlePollsIdleHandle = window.requestIdleCallback(run, {
      timeout: 250,
    });
  } else {
    resumeIdlePollsTimeoutId = setTimeout(run, 250);
  }
}

function resumeVisibleWindowWork() {
  if (document.hidden) return;
  // Clear park flag before showing shell — Focused(true) may arrive while
  // document.hasFocus() is still false (#14).
  windowPollsPaused = false;
  setDocumentOccluded(false);
  // Do not force a full process-list rebuild on every focus/alt-tab (#14).
  // First refresh still forces once when lastProcessUpdate === 0.
  // Focus path: wire keyboard/copy immediately (may beat the late fallback) (#14).
  wireCpuWindowDomOnce();
  scheduleMonitoringFeaturesOnce();
  if (invoke) {
    // Skip history reseed on rapid focus churn (alt-tab) — gauges refresh below (#14).
    // Idle-defer seed so focus does not stack get_metrics_history with refresh (#14).
    if (
      !sparklineHistoryReady ||
      !lastSparklineSeedMs ||
      Date.now() - lastSparklineSeedMs >= 30000
    ) {
      cancelDeferredHistorySeed();
      const seed = () => {
        historySeedIdleHandle = null;
        historySeedTimeoutId = null;
        if (windowWorkPaused()) return;
        void seedThemeHistoryFromBackend();
      };
      if (typeof window.requestIdleCallback === "function") {
        historySeedIdleHandle = window.requestIdleCallback(seed, {
          timeout: 300,
        });
      } else {
        historySeedTimeoutId = setTimeout(seed, 300);
      }
    }
    // Idle-defer get_cpu_details / interval arm on focus — not on the focus event (#14 / #15).
    if (!window.__macStatsCpuMetricsArmed) {
      scheduleCpuWindowMetricsOnce(500);
    }
    scheduleDeferredFocusRefresh();
    // Version is cheap (cached / get_app_version) — paint on resume if still blank.
    startCpuWindowVersionOnce();
    resumeIdleWindowPolls();
  } else {
    init();
    // Defer first get_cpu_details briefly so open paint does not stack IPC (#14 / #15).
    scheduleCpuWindowMetricsOnce(500);
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pauseIdleWindowPolls();
    return;
  }
  resumeVisibleWindowWork();
});

// macOS often keeps visibilityState=visible when another app is frontmost;
// pause timers on blur so tauri://localhost does not keep polling (#14).
window.addEventListener("blur", () => {
  pauseIdleWindowPolls();
});
window.addEventListener("focus", () => {
  resumeVisibleWindowWork();
});

// Tauri WindowEvent::Focused calls these when JS blur/focus is flaky on macOS (#14).
window.__macStatsPauseIdleWindowPolls = pauseIdleWindowPolls;
window.__macStatsResumeVisibleWindowWork = resumeVisibleWindowWork;

// Process details popover
let processDetailsModal = null;
let currentProcessPid = null;
let processDetailsFocusReturn = null;

function closeProcessDetailsModal() {
  if (processDetailsRefreshInterval) {
    clearInterval(processDetailsRefreshInterval);
    processDetailsRefreshInterval = null;
  }
  currentProcessPid = null;
  syncProcessRowSelection();
  if (processDetailsModal) {
    processDetailsModal.style.display = "none";
    processDetailsModal.setAttribute("aria-hidden", "true");
  }
  const returnEl = processDetailsFocusReturn;
  processDetailsFocusReturn = null;
  if (returnEl && typeof returnEl.focus === "function") {
    try {
      returnEl.focus();
    } catch (_) {
      /* ignore */
    }
  }
}

function isProcessDetailsModalOpen() {
  if (!processDetailsModal) return false;
  return (
    processDetailsModal.style.display !== "none" &&
    processDetailsModal.getAttribute("aria-hidden") !== "true"
  );
}

/** Selected Top Processes row when the details modal is open. */
function getSelectedProcessRow() {
  if (currentProcessPid === null) return null;
  const list = document.getElementById("process-list");
  if (!list) return null;
  const row = list.querySelector(
    `.process-row[data-pid="${CSS.escape(String(currentProcessPid))}"]`
  );
  if (!row || row.hidden || row.style.display === "none") return null;
  return row;
}

function focusSelectedProcessRow() {
  const row = getSelectedProcessRow();
  if (!row) return false;
  row.focus();
  if (typeof row.scrollIntoView === "function") {
    row.scrollIntoView({ block: "nearest" });
  }
  return true;
}

/** Focus name on open process details (list row → hero toolbar chain). */
function focusProcessDetailHeroFirst() {
  if (!isProcessDetailsModalOpen()) return false;
  const body = document.getElementById("process-details-body");
  const hero = body?.querySelector(".process-detail-hero");
  if (!hero) return false;
  ensureProcessDetailHeroToolbarKeyboard(hero);
  const items = getProcessDetailHeroToolbarItems(hero);
  if (!items.length) return false;
  refreshProcessDetailHeroToolbarRovingTabindex(hero, items[0]);
  items[0].focus();
  return true;
}

function tryChainProcessDetailHeroToSelectedRow() {
  if (!isProcessDetailsModalOpen()) return false;
  return focusSelectedProcessRow();
}

window.focusProcessDetailHeroFirst = focusProcessDetailHeroFirst;
window.tryChainProcessDetailHeroToSelectedRow = tryChainProcessDetailHeroToSelectedRow;

function tryChainProcessDetailsHeaderToHero() {
  const body = document.getElementById("process-details-body");
  const hero = body?.querySelector(".process-detail-hero");
  if (!hero) return false;
  const items = getProcessDetailHeroToolbarItems(hero);
  if (!items.length) return false;
  refreshProcessDetailHeroToolbarRovingTabindex(hero, items[0]);
  items[0].focus();
  return true;
}

function tryChainProcessDetailsHeaderToForceQuitLast() {
  const body = document.getElementById("process-details-body");
  const section = body?.querySelector(".force-quit-section");
  if (!section) return false;
  const items = getForceQuitToolbarItems(section);
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshForceQuitToolbarRovingTabindex(section, target);
  target.focus();
  return true;
}

/** Process detail hero first ← footer version (full modal wrap). */
function tryChainProcessDetailsHeroToFooter() {
  if (!isProcessDetailsModalOpen()) return false;
  if (typeof window.tryChainFocusFooterVersion === "function") {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Force quit last → footer version when the modal is open. */
function tryChainForceQuitToFooter() {
  if (!isProcessDetailsModalOpen()) return false;
  if (typeof window.tryChainFocusFooterVersion === "function") {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Footer version ← force quit last when the modal is open. */
function tryChainFooterVersionToForceQuitLast() {
  if (!isProcessDetailsModalOpen()) return false;
  return tryChainProcessDetailsHeaderToForceQuitLast();
}

function tryChainProcessDetailsHeroToHeader() {
  const header = processDetailsModal?.querySelector(".settings-header");
  if (!header || typeof window.getModalHeaderToolbarItems !== "function") return false;
  const items = window.getModalHeaderToolbarItems(
    header,
    "process-details-title",
    "close-process-details"
  );
  if (!items.length) return false;
  const target = items[items.length - 1];
  if (typeof window.refreshModalHeaderRovingTabindex === "function") {
    window.refreshModalHeaderRovingTabindex(
      header,
      "process-details-title",
      "close-process-details",
      target
    );
  }
  target.focus();
  return true;
}

function tryChainProcessDetailsHeroToForceQuit() {
  const body = document.getElementById("process-details-body");
  const section = body?.querySelector(".force-quit-section");
  if (!section) return false;
  const items = getForceQuitToolbarItems(section);
  if (!items.length) return false;
  refreshForceQuitToolbarRovingTabindex(section, items[0]);
  items[0].focus();
  return true;
}

function tryChainForceQuitToHero() {
  const body = document.getElementById("process-details-body");
  const hero = body?.querySelector(".process-detail-hero");
  if (!hero) return false;
  const items = getProcessDetailHeroToolbarItems(hero);
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshProcessDetailHeroToolbarRovingTabindex(hero, target);
  target.focus();
  return true;
}

function wireProcessDetailsHeaderToolbarKeyboard(header) {
  if (!header || typeof window.wireModalHeaderToolbarKeyboard !== "function") return;
  window.wireModalHeaderToolbarKeyboard(header, {
    titleId: "process-details-title",
    closeId: "close-process-details",
    ariaLabel: "Process details header",
    wireKey: "processDetailsHeaderToolbarKbWired",
    /* Design-review feature-processes: Tab-first header tip (KISS; Settings / Ollama parity). */
    hintText:
      "Tab title · Close · ← → / h l · Home/End · Enter / Space closes · edges jump to name or Force Quit",
    chainForwardFromEnd: () => tryChainProcessDetailsHeaderToHero(),
    chainBackFromStart: () => tryChainProcessDetailsHeaderToForceQuitLast(),
  });
}

function openProcessDetailsModal() {
  if (!processDetailsModal) return;
  processDetailsFocusReturn = document.activeElement;
  processDetailsModal.style.display = "flex";
  processDetailsModal.setAttribute("aria-hidden", "false");
  processDetailsModal.setAttribute("role", "dialog");
  processDetailsModal.setAttribute("aria-modal", "true");
  if (!processDetailsModal.getAttribute("aria-labelledby")) {
    processDetailsModal.setAttribute("aria-labelledby", "process-details-title");
  }
  const header = processDetailsModal.querySelector(".settings-header");
  if (header) wireProcessDetailsHeaderToolbarKeyboard(header);
  const hero = processDetailsModal.querySelector(".process-detail-hero");
  if (hero) ensureProcessDetailHeroToolbarKbHint(hero);
  const forceQuitSection = processDetailsModal.querySelector(".force-quit-section");
  if (forceQuitSection) ensureForceQuitToolbarKbHint(forceQuitSection);
  requestAnimationFrame(() => {
    processDetailsModal.querySelector("#close-process-details")?.focus();
  });
}

function syncProcessRowSelection() {
  const list = document.getElementById("process-list");
  if (!list) return;
  list.querySelectorAll(".process-row").forEach((row) => {
    const selected =
      currentProcessPid !== null &&
      row.getAttribute("data-pid") === String(currentProcessPid);
    row.classList.toggle("is-selected", selected);
    row.setAttribute("aria-selected", selected ? "true" : "false");
    if (selected) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
  });
}
let processDetailsRefreshInterval = null;

function formatBytes(bytes) {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
}

function formatTime(seconds) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
}

function formatDate(timestamp) {
  const date = new Date(timestamp * 1000);
  const now = new Date();
  const diffMs = now - date;
  const diffSeconds = Math.floor(diffMs / 1000);
  const diffMinutes = Math.floor(diffSeconds / 60);
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);
  
  // Format the date nicely: "18th January 2026, 3:45 PM"
  const day = date.getDate();
  const daySuffix = getDaySuffix(day);
  const monthNames = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];
  const month = monthNames[date.getMonth()];
  const year = date.getFullYear();
  
  let hours = date.getHours();
  const minutes = date.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12; // the hour '0' should be '12'
  const minutesStr = minutes < 10 ? '0' + minutes : minutes;
  
  const formattedDate = `${day}${daySuffix} ${month} ${year}, ${hours}:${minutesStr} ${ampm}`;
  
  // Calculate relative time: "1 day 15h ago"
  let relativeTime = "";
  if (diffDays > 0) {
    const remainingHours = diffHours % 24;
    if (remainingHours > 0) {
      relativeTime = `${diffDays} day${diffDays > 1 ? 's' : ''} ${remainingHours}h ago`;
    } else {
      relativeTime = `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
    }
  } else if (diffHours > 0) {
    relativeTime = `${diffHours}h ago`;
  } else if (diffMinutes > 0) {
    relativeTime = `${diffMinutes}m ago`;
  } else {
    relativeTime = `${diffSeconds}s ago`;
  }
  
  return `${formattedDate} - ${relativeTime}`;
}

function getDaySuffix(day) {
  if (day > 3 && day < 21) return 'th';
  switch (day % 10) {
    case 1: return 'st';
    case 2: return 'nd';
    case 3: return 'rd';
    default: return 'th';
  }
}

async function updateProcessDetailsContent(pid) {
  // CRITICAL: Only refresh if modal is actually visible
  // This prevents unnecessary backend calls when modal is closed
  if (!processDetailsModal || processDetailsModal.style.display === "none") {
    // Modal is not visible, don't refresh
    return;
  }
  // Alt-tab with Process Details open: skip IPC + DOM while parked (#14).
  if (windowWorkPaused()) return;
  
  if (!invoke) {
    invoke = getInvoke();
    if (!invoke) {
      console.error("Cannot refresh process details: Tauri invoke not available");
      return;
    }
  }
  
  try {
    const details = await invoke("get_process_details", { pid });
    
    // Double-check modal is still visible after async call (might have been closed)
    if (!processDetailsModal || processDetailsModal.style.display === "none") {
      return;
    }
    // Alt-tab during get_process_details: do not rebuild modal DOM (#14).
    if (windowWorkPaused()) return;
    
    const body = document.getElementById("process-details-body");
    if (!body) return;
    
    populateProcessDetailsBody(body, details, pid);
  } catch (error) {
    console.error("Failed to refresh process details:", error);
    // Don't show alert on auto-refresh failures, only log
  }
}

function escapeProcessHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function snapshotCopyFlash(el) {
  if (!el) return null;
  return {
    classJustSaved: el.classList.contains("is-just-saved"),
    text: el.textContent || "",
    saveFlashOriginal: el._saveFlashOriginalLabel ?? null,
    saveFlashTimer: el._saveFlashTimer ?? null,
  };
}

function wireProcessDetailCopyButton(el, copyValue, idleLabel, prevFlash, failMsg, onOk) {
  if (!el) return;
  const idle = String(idleLabel || "");
  el._saveFlashOriginalLabel =
    (prevFlash && prevFlash.saveFlashOriginal) || idle;
  if (prevFlash && prevFlash.classJustSaved) {
    el.classList.add("is-just-saved");
    el.textContent = prevFlash.text || "Copied";
    if (prevFlash.saveFlashTimer) {
      clearTimeout(prevFlash.saveFlashTimer);
    }
    el._saveFlashTimer = setTimeout(() => {
      el.classList.remove("is-just-saved");
      el.textContent = idle;
      el._saveFlashOriginalLabel = idle;
      el._saveFlashTimer = null;
    }, 1600);
  }
  const copy = async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (el.classList.contains("is-just-saved")) return;
    const ok = await copyTextToClipboard(String(copyValue));
    if (!ok) {
      alert(failMsg || "Could not copy.");
      return;
    }
    if (typeof onOk === "function") onOk();
    if (typeof flashSaveButton === "function") {
      flashSaveButton(el, { savedLabel: "Copied", durationMs: 1600 });
    } else {
      el._saveFlashOriginalLabel = idle;
      el.classList.add("is-just-saved");
      el.textContent = "Copied";
      clearTimeout(el._saveFlashTimer);
      el._saveFlashTimer = setTimeout(() => {
        el.classList.remove("is-just-saved");
        el.textContent = idle;
        el._saveFlashOriginalLabel = null;
        el._saveFlashTimer = null;
      }, 1600);
    }
  };
  el.addEventListener("click", copy);
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      void copy(e);
    }
  });
}

/** Focusable Top Processes detail hero toolbar items (name · PID). */
function getProcessDetailHeroToolbarItems(hero) {
  const wrap = hero || document.querySelector(".process-detail-hero");
  if (!wrap) return [];
  const items = [];
  const name = wrap.querySelector(".process-detail-name");
  const pid = wrap.querySelector(".process-detail-pid");
  if (name && wrap.contains(name) && !name.hidden) items.push(name);
  if (pid && wrap.contains(pid) && !pid.hidden) items.push(pid);
  return items.filter((el) => {
    if (!el || el.hidden) return false;
    return el.getClientRects().length > 0 || wrap.contains(el);
  });
}

function refreshProcessDetailHeroToolbarRovingTabindex(hero, preferred) {
  const wrap = hero || document.querySelector(".process-detail-hero");
  const items = getProcessDetailHeroToolbarItems(wrap);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/* Design-review feature-processes: Tab-first detail hero tips (KISS; Settings / Ollama parity). */
/** Closed Process Details panel: how to move across name and PID. */
const PROCESS_DETAIL_HERO_KB_HINT_CLOSED =
  "Tab name · PID · ← → / h l · Home/End · Enter / Space copies · edges jump to Close or Force Quit";

/** Open Process Details modal: how to move across name and PID. */
const PROCESS_DETAIL_HERO_KB_HINT_OPEN =
  "Tab name · PID · ← → / h l · Home/End · Enter / Space copies · name jumps back to the row · Force Quit jumps to footer";

function processDetailHeroKbHintText() {
  return isProcessDetailsModalOpen()
    ? PROCESS_DETAIL_HERO_KB_HINT_OPEN
    : PROCESS_DETAIL_HERO_KB_HINT_CLOSED;
}

/** Theme HTML and the detail body ship the hint inside the hero. It stays hidden until name and PID are both on screen. Create it only on older shells. */
function ensureProcessDetailHeroToolbarKbHint(hero) {
  const wrap = hero || document.querySelector(".process-detail-hero");
  if (!wrap) return;
  let hint = wrap.querySelector(".process-detail-hero-toolbar-kb-hint");
  const items = getProcessDetailHeroToolbarItems(wrap);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement("div");
    hint.className = "process-detail-hero-toolbar-kb-hint";
    hint.setAttribute("aria-hidden", "true");
    hint.hidden = true;
    wrap.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = processDetailHeroKbHintText();
}

/**
 * Top Processes detail hero toolbar keyboard — focus name · PID, then ←→ / h l /
 * Home/End (Disk Cleanup add-scope / Monitors detail parity). Enter/Space keeps copy.
 */
function ensureProcessDetailHeroToolbarKeyboard(hero) {
  const wrap = hero || document.querySelector(".process-detail-hero");
  if (!wrap) return;
  ensureProcessDetailHeroToolbarKbHint(wrap);
  refreshProcessDetailHeroToolbarRovingTabindex(wrap);
  if (wrap.dataset.processDetailHeroToolbarKbWired === "1") return;
  wrap.dataset.processDetailHeroToolbarKbWired = "1";
  if (!wrap.getAttribute("role")) wrap.setAttribute("role", "toolbar");
  if (!wrap.getAttribute("aria-label")) {
    wrap.setAttribute("aria-label", "Process name and PID");
  }
  wrap.addEventListener("focusin", (e) => {
    const items = getProcessDetailHeroToolbarItems(wrap);
    if (items.includes(e.target)) {
      refreshProcessDetailHeroToolbarRovingTabindex(wrap, e.target);
      ensureProcessDetailHeroToolbarKbHint(wrap);
    }
  });
  wrap.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getProcessDetailHeroToolbarItems(wrap);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    if (e.key === "Enter" || e.key === " ") return;
    let next = -1;
    if (
      e.key === "ArrowRight" ||
      e.key === "l" ||
      e.key === "ArrowDown" ||
      e.key === "j"
    ) {
      if (idx === items.length - 1) {
        if (tryChainProcessDetailsHeroToForceQuit()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (
      e.key === "ArrowLeft" ||
      e.key === "h" ||
      e.key === "ArrowUp" ||
      e.key === "k"
    ) {
      if (idx === 0) {
        if (tryChainProcessDetailHeroToSelectedRow()) {
          e.preventDefault();
          e.stopPropagation();
        } else if (tryChainProcessDetailsHeroToFooter()) {
          e.preventDefault();
          e.stopPropagation();
        } else if (tryChainProcessDetailsHeroToHeader()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === "Home") {
      next = 0;
    } else if (e.key === "End") {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshProcessDetailHeroToolbarRovingTabindex(wrap, items[next]);
    items[next].focus();
  });
}

/** Focusable Top Processes force-quit toolbar items (Advanced summary · Force Quit). */
function getForceQuitToolbarItems(section) {
  const wrap = section || document.querySelector(".force-quit-section");
  if (!wrap) return [];
  const details = wrap.querySelector(".force-quit-advanced");
  const items = [];
  const summary = details?.querySelector("summary");
  const quit = wrap.querySelector("#force-quit-process-btn");
  if (summary && wrap.contains(summary) && !summary.hidden) items.push(summary);
  if (quit && wrap.contains(quit) && !quit.hidden) items.push(quit);
  return items.filter((el) => {
    if (!el || el.hidden) return false;
    return el.getClientRects().length > 0 || wrap.contains(el);
  });
}

function refreshForceQuitToolbarRovingTabindex(section, preferred) {
  const wrap = section || document.querySelector(".force-quit-section");
  const items = getForceQuitToolbarItems(wrap);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/* Design-review feature-processes: Tab-first Force Quit tips (KISS; Settings / Ollama parity). */
/** Closed Process Details panel: how to move across Advanced and Force Quit. */
const FORCE_QUIT_TOOLBAR_KB_HINT_CLOSED =
  "Tab Advanced · Force Quit · ← → / h l · Home/End · Enter / Space activates · edge jumps to PID";

/** Open Process Details modal: how to move across Advanced and Force Quit. */
const FORCE_QUIT_TOOLBAR_KB_HINT_OPEN =
  "Tab Advanced · Force Quit · ← → / h l · Home/End · Enter / Space activates · edges jump to PID or footer version";

function forceQuitToolbarKbHintText() {
  return isProcessDetailsModalOpen()
    ? FORCE_QUIT_TOOLBAR_KB_HINT_OPEN
    : FORCE_QUIT_TOOLBAR_KB_HINT_CLOSED;
}

/** Advanced summary and Force Quit are both on screen only while Advanced is open. */
function forceQuitToolbarBothOnScreen(wrap) {
  const details = wrap.querySelector(".force-quit-advanced");
  const summary = details?.querySelector("summary");
  const quit = wrap.querySelector("#force-quit-process-btn");
  if (!details || !summary || !quit) return false;
  if (summary.hidden || quit.hidden) return false;
  return !!details.open;
}

function ensureForceQuitToolbarKbStyles() {
  if (document.getElementById("mac-stats-force-quit-toolbar-kb-styles")) return;
  const style = document.createElement("style");
  style.id = "mac-stats-force-quit-toolbar-kb-styles";
  style.textContent = `
    .force-quit-toolbar-kb-hint {
      margin: 8px 0 0;
      font-size: 11px;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
      opacity: 1;
    }
    body.theme-data-poster .force-quit-toolbar-kb-hint,
    body.theme-dark .force-quit-toolbar-kb-hint {
      /* Mix on #0b0b10 (was early #0e0e14). */
      color: color-mix(in srgb, #ffffff 66%, #0b0b10);
      opacity: 1;
    }
    .force-quit-toolbar-kb-hint[hidden] {
      display: none !important;
    }
  `;
  document.head.appendChild(style);
}

/** Theme HTML and the detail body ship the hint inside the force-quit section. It stays hidden until Advanced and Force Quit are both on screen. Create it only on older shells. */
function ensureForceQuitToolbarKbHint(section) {
  const wrap = section || document.querySelector(".force-quit-section");
  if (!wrap) return;
  let hint = wrap.querySelector(".force-quit-toolbar-kb-hint");
  if (!forceQuitToolbarBothOnScreen(wrap)) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement("div");
    hint.className = "force-quit-toolbar-kb-hint";
    hint.setAttribute("aria-hidden", "true");
    hint.hidden = true;
    wrap.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = forceQuitToolbarKbHintText();
}

/**
 * Top Processes force-quit toolbar keyboard — focus Advanced summary · Force Quit,
 * then ←→ / h l / Home/End (detail hero toolbar parity).
 */
function ensureForceQuitToolbarKeyboard(section) {
  const wrap = section || document.querySelector(".force-quit-section");
  if (!wrap) return;
  ensureForceQuitToolbarKbStyles();
  ensureForceQuitToolbarKbHint(wrap);
  refreshForceQuitToolbarRovingTabindex(wrap);
  if (wrap.dataset.forceQuitToolbarKbWired === "1") return;
  wrap.dataset.forceQuitToolbarKbWired = "1";
  if (!wrap.getAttribute("role")) wrap.setAttribute("role", "toolbar");
  if (!wrap.getAttribute("aria-label")) {
    wrap.setAttribute("aria-label", "Force quit process");
  }
  const details = wrap.querySelector(".force-quit-advanced");
  if (details) {
    details.addEventListener("toggle", () => {
      refreshForceQuitToolbarRovingTabindex(wrap);
      ensureForceQuitToolbarKbHint(wrap);
    });
  }
  wrap.addEventListener("focusin", (e) => {
    const items = getForceQuitToolbarItems(wrap);
    if (items.includes(e.target)) {
      refreshForceQuitToolbarRovingTabindex(wrap, e.target);
      ensureForceQuitToolbarKbHint(wrap);
    }
  });
  wrap.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getForceQuitToolbarItems(wrap);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    if (e.key === "Enter" || e.key === " ") return;
    let next = -1;
    if (
      e.key === "ArrowRight" ||
      e.key === "l" ||
      e.key === "ArrowDown" ||
      e.key === "j"
    ) {
      if (idx === items.length - 1) {
        if (tryChainForceQuitToFooter()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (
      e.key === "ArrowLeft" ||
      e.key === "h" ||
      e.key === "ArrowUp" ||
      e.key === "k"
    ) {
      if (idx === 0) {
        if (tryChainForceQuitToHero()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === "Home") {
      next = 0;
    } else if (e.key === "End") {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshForceQuitToolbarRovingTabindex(wrap, items[next]);
    items[next].focus();
  });
}

function populateProcessDetailsBody(body, details, pid) {
    const startDate = formatDate(details.start_time);
    const cpuTimeFormatted = formatTime(Math.floor(details.total_cpu_time / 1000));
    const memoryFormatted = formatBytes(details.memory);
    const virtualMemoryFormatted = formatBytes(details.virtual_memory);
    const diskReadFormatted = formatBytes(details.disk_read);
    const diskWrittenFormatted = formatBytes(details.disk_written);
    // Empty name stays Unknown (identity). Empty parent / user: match Live source / GPU "None yet"
    // (bare Unknown reads cold after Agent Ops Sessions files warm).
    const nameRaw = String(details.name || "").trim() || "Unknown";
    const name = escapeProcessHtml(nameRaw);
    const parentName = details.parent_name ? escapeProcessHtml(details.parent_name) : "";
    const userName = details.user_name ? escapeProcessHtml(details.user_name) : "";
    const effectiveUserName = details.effective_user_name
      ? escapeProcessHtml(details.effective_user_name)
      : "";
    const parentDisplay = parentName
      ? `${parentName} (PID: ${details.parent_pid})`
      : "None yet";
    const userDisplay = userName
      ? `${userName} (${details.user_id})`
      : details.user_id != null && details.user_id !== ""
        ? String(details.user_id)
        : "None yet";
    const effectiveUserDisplay = effectiveUserName
      ? `${effectiveUserName} (${details.effective_user_id})`
      : details.effective_user_id != null && details.effective_user_id !== ""
        ? String(details.effective_user_id)
        : "None yet";

    // Live refresh replaces innerHTML — keep Advanced open + Force Quit confirm UI.
    const prevAdvanced = body.querySelector(".force-quit-advanced");
    const advancedWasOpen = !!(prevAdvanced && prevAdvanced.open);
    const prevQuitBtn = body.querySelector("#force-quit-process-btn");
    const quitUi = prevQuitBtn
      ? {
          confirming: prevQuitBtn.dataset.confirmArmed === "1",
          quitting: prevQuitBtn.dataset.quitting === "1",
          disabled: !!prevQuitBtn.disabled,
          text: prevQuitBtn.textContent || "Force Quit Process",
          classConfirming: prevQuitBtn.classList.contains("is-confirming"),
          classJustSaved: prevQuitBtn.classList.contains("is-just-saved"),
          saveFlashOriginal: prevQuitBtn._saveFlashOriginalLabel ?? null,
        }
      : null;
    const prevPidEl = body.querySelector(".process-detail-pid");
    const pidUi = snapshotCopyFlash(prevPidEl);
    const prevNameEl = body.querySelector(".process-detail-name");
    const nameUi = snapshotCopyFlash(prevNameEl);
    
    body.innerHTML = `
      <div class="process-detail-hero" role="toolbar" aria-label="Process name and PID">
        <button type="button" class="process-detail-name" title="Click to copy name" aria-label="Copy name ${name}">${name}</button>
        <button type="button" class="process-detail-pid" title="Click to copy PID" aria-label="Copy PID ${details.pid}">PID ${details.pid}</button>
        <div class="process-detail-hero-toolbar-kb-hint" hidden aria-hidden="true">${PROCESS_DETAIL_HERO_KB_HINT_OPEN}</div>
      </div>
      <div class="process-detail-section">
        <div class="process-detail-row">
          <span class="process-detail-label">Current CPU</span>
          <span class="process-detail-value">${details.cpu.toFixed(1)}%</span>
          <span class="process-detail-label">Current GPU</span>
          <span class="process-detail-value">${(Number(details.gpu) || 0) >= 0.1 ? `${Number(details.gpu).toFixed(1)}%` : "None yet"}</span>
        </div>
        <div class="process-detail-row">
          <span class="process-detail-label">Total CPU Time</span>
          <span class="process-detail-value">${cpuTimeFormatted}</span>
        </div>
        <div class="process-detail-row">
          <span class="process-detail-label">Started</span>
          <span class="process-detail-value">${startDate}</span>
        </div>
      </div>
      <div class="process-detail-section">
        <div class="process-detail-row">
          <span class="process-detail-label">Parent Process</span>
          <span class="process-detail-value">${parentDisplay}</span>
        </div>
        <div class="process-detail-row">
          <span class="process-detail-label">User</span>
          <span class="process-detail-value">${userDisplay}</span>
        </div>
        <div class="process-detail-row">
          <span class="process-detail-label">Effective User</span>
          <span class="process-detail-value">${effectiveUserDisplay}</span>
        </div>
      </div>
      <div class="process-detail-section">
        <div class="process-detail-row-group">
          <div class="process-detail-row">
            <span class="process-detail-label">Memory</span>
            <span class="process-detail-value">${memoryFormatted}</span>
          </div>
          <div class="process-detail-row">
            <span class="process-detail-label">Virtual Memory</span>
            <span class="process-detail-value">${virtualMemoryFormatted}</span>
          </div>
        </div>
        <div class="process-detail-row-group">
          <div class="process-detail-row">
            <span class="process-detail-label">Disk Read</span>
            <span class="process-detail-value">${diskReadFormatted}</span>
          </div>
          <div class="process-detail-row">
            <span class="process-detail-label">Disk Written</span>
            <span class="process-detail-value">${diskWrittenFormatted}</span>
          </div>
        </div>
      </div>
      <div class="force-quit-section" role="toolbar" aria-label="Force quit process">
        <details class="force-quit-advanced"${advancedWasOpen ? " open" : ""}>
          <summary>Advanced</summary>
          <p class="force-quit-hint">Force Quit ends the process immediately.</p>
          <button id="force-quit-process-btn" class="force-quit-btn" type="button">Force Quit Process</button>
        </details>
        <div class="force-quit-toolbar-kb-hint" hidden aria-hidden="true">${FORCE_QUIT_TOOLBAR_KB_HINT_OPEN}</div>
      </div>
    `;

    const nameEl = body.querySelector(".process-detail-name");
    if (nameEl) {
      wireProcessDetailCopyButton(
        nameEl,
        details.name,
        details.name,
        nameUi,
        "Could not copy process name.",
        () => {
          requestProcessNameCopyFlash(details.name);
          applyProcessNameCopyFlash(document.getElementById("process-list"));
        }
      );
    }
    const pidEl = body.querySelector(".process-detail-pid");
    if (pidEl) {
      wireProcessDetailCopyButton(
        pidEl,
        String(details.pid),
        `PID ${details.pid}`,
        pidUi,
        "Could not copy PID."
      );
    }
    const heroEl = body.querySelector(".process-detail-hero");
    if (heroEl) ensureProcessDetailHeroToolbarKeyboard(heroEl);

    // Set up force quit button handler (remove old listeners first by cloning)
    const forceQuitBtn = document.getElementById("force-quit-process-btn");
    if (forceQuitBtn) {
      if (quitUi) {
        forceQuitBtn.dataset.confirmArmed = quitUi.confirming ? "1" : "0";
        forceQuitBtn.dataset.quitting = quitUi.quitting ? "1" : "0";
        forceQuitBtn.disabled = quitUi.disabled || quitUi.quitting;
        forceQuitBtn.textContent = quitUi.text;
        forceQuitBtn.classList.toggle("is-confirming", quitUi.classConfirming);
        forceQuitBtn.classList.toggle("is-just-saved", quitUi.classJustSaved);
        if (quitUi.saveFlashOriginal != null) {
          forceQuitBtn._saveFlashOriginalLabel = quitUi.saveFlashOriginal;
        }
      }

      // Clone and replace to remove old event listeners when refreshing
      const newBtn = forceQuitBtn.cloneNode(true);
      if (forceQuitBtn._saveFlashOriginalLabel != null) {
        newBtn._saveFlashOriginalLabel = forceQuitBtn._saveFlashOriginalLabel;
      }
      forceQuitBtn.parentNode.replaceChild(newBtn, forceQuitBtn);
      
      newBtn.addEventListener("click", async () => {
        // Ignore while quit is in flight (blocks double confirm / double invoke).
        if (newBtn.dataset.quitting === "1" || newBtn.disabled) return;

        // WKWebView: window.confirm()/alert() are unreliable — two-click confirm instead.
        if (newBtn.dataset.confirmArmed !== "1") {
          newBtn.dataset.confirmArmed = "1";
          newBtn.classList.add("is-confirming");
          newBtn.textContent = "Click again to confirm Force Quit";
          setTimeout(() => {
            if (newBtn.dataset.confirmArmed === "1" && newBtn.dataset.quitting !== "1") {
              newBtn.dataset.confirmArmed = "0";
              newBtn.classList.remove("is-confirming");
              newBtn.textContent = "Force Quit Process";
            }
          }, 4000);
          return;
        }

        newBtn.dataset.quitting = "1";
        newBtn.dataset.confirmArmed = "0";
        newBtn.disabled = true;
        newBtn.classList.remove("is-confirming");
        if (newBtn._saveFlashOriginalLabel == null) {
          newBtn._saveFlashOriginalLabel = "Force Quit Process";
        }
        newBtn.textContent = "Quitting…";

        try {
          if (!invoke) {
            invoke = getInvoke();
            if (!invoke) {
              console.error("Cannot force quit: Tauri invoke not available");
              newBtn.dataset.quitting = "0";
              newBtn.disabled = false;
              newBtn.textContent = newBtn._saveFlashOriginalLabel || "Force Quit Process";
              return;
            }
          }

          await invoke("force_quit_process", { pid });

          if (typeof flashSaveButton === "function") {
            flashSaveButton(newBtn, { savedLabel: "Quit", durationMs: 900 });
            await new Promise((r) => setTimeout(r, 450));
          }

          // Clear refresh interval and close modal
          closeProcessDetailsModal();

          // Force immediate refresh of process list (bypass 15-second throttle)
          window._forceProcessUpdate = true;
          if (window.refreshData) {
            await window.refreshData();
          }
        } catch (error) {
          console.error("Failed to force quit process:", error);
          newBtn.dataset.quitting = "0";
          newBtn.disabled = false;
          newBtn.classList.remove("is-just-saved");
          newBtn.textContent = newBtn._saveFlashOriginalLabel || "Force Quit Process";
          newBtn._saveFlashOriginalLabel = null;
        }
      });
    }
    const forceQuitSection = body.querySelector(".force-quit-section");
    if (forceQuitSection) ensureForceQuitToolbarKeyboard(forceQuitSection);
}

async function showProcessDetails(pid) {
  // Parked shell: do not start Process Details IPC / modal open (#14).
  if (windowWorkPaused()) return;
  if (!invoke) {
    invoke = getInvoke();
    if (!invoke) {
      console.error("Cannot show process details: Tauri invoke not available");
      return;
    }
  }
  
  try {
    const details = await invoke("get_process_details", { pid });
    // Alt-tab during get_process_details: do not mount or paint the modal (#14).
    if (windowWorkPaused()) return;
    
    // Use existing modal from HTML or create it
    processDetailsModal = document.getElementById("process-details-modal");
    if (!processDetailsModal) {
      // Create modal if it doesn't exist in HTML
      processDetailsModal = document.createElement("div");
      processDetailsModal.id = "process-details-modal";
      processDetailsModal.className = "settings-modal";
      processDetailsModal.setAttribute("aria-hidden", "true");
      processDetailsModal.setAttribute("role", "dialog");
      processDetailsModal.setAttribute("aria-modal", "true");
      processDetailsModal.setAttribute("aria-labelledby", "process-details-title");
      processDetailsModal.innerHTML = `
        <div class="settings-card">
          <div class="settings-header">
            <h2 id="process-details-title">Process Details</h2>
            <div class="process-details-header-kb-hint" hidden aria-hidden="true">Tab title · Close · ← → / h l · Home/End · Enter / Space closes · edges jump to name or Force Quit</div>
            <button id="close-process-details" class="icon-btn" aria-label="Close">×</button>
          </div>
          <div class="settings-body" id="process-details-body">
            <div class="process-detail-hero" role="toolbar" aria-label="Process name and PID" hidden>
              <div class="process-detail-hero-toolbar-kb-hint" hidden aria-hidden="true">${PROCESS_DETAIL_HERO_KB_HINT_CLOSED}</div>
            </div>
            <div class="force-quit-section" role="toolbar" aria-label="Force quit process" hidden>
              <div class="force-quit-toolbar-kb-hint" hidden aria-hidden="true">${FORCE_QUIT_TOOLBAR_KB_HINT_CLOSED}</div>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(processDetailsModal);
    }
    
    // Set up close handlers (only once)
    if (!processDetailsModal.dataset.handlersSetup) {
      const header = processDetailsModal.querySelector(".settings-header");
      if (header) wireProcessDetailsHeaderToolbarKeyboard(header);
      const closeBtn = processDetailsModal.querySelector("#close-process-details");
      if (closeBtn) {
        closeBtn.addEventListener("click", () => {
          // Clear refresh interval when closing
          closeProcessDetailsModal();
        });
      }
      
      // Click outside to close
      processDetailsModal.addEventListener("click", (e) => {
        if (e.target === processDetailsModal) {
          // Clear refresh interval when closing
          closeProcessDetailsModal();
        }
      });
      
      // ESC key to close
      const escHandler = (e) => {
        if (e.key === "Escape" && processDetailsModal.style.display !== "none") {
          // Clear refresh interval when closing
          closeProcessDetailsModal();
        }
      };
      document.addEventListener("keydown", escHandler);
      processDetailsModal.dataset.handlersSetup = "true";
    }
    
    // Store current PID for refresh functionality
    currentProcessPid = pid;
    syncProcessRowSelection();
    
    // Clear any existing refresh interval
    if (processDetailsRefreshInterval) {
      clearInterval(processDetailsRefreshInterval);
      processDetailsRefreshInterval = null;
    }
    
    // Populate details
    const body = document.getElementById("process-details-body");
    populateProcessDetailsBody(body, details, pid);
    
    // Show modal (using same display style as settings modal)
    openProcessDetailsModal();
    
    // Live metrics every 2s while the modal is open; pause skips IPC (#14 / #15).
    processDetailsRefreshInterval = setInterval(() => {
      // Parked shell: keep the interval but skip IPC until focus returns (#14).
      if (windowWorkPaused()) return;
      // Check if modal is visible before refreshing
      if (currentProcessPid !== null && 
          processDetailsModal && 
          processDetailsModal.style.display !== "none") {
        updateProcessDetailsContent(currentProcessPid);
      } else {
        // Modal closed or not visible, clear interval to stop refreshing
        if (processDetailsRefreshInterval) {
          clearInterval(processDetailsRefreshInterval);
          processDetailsRefreshInterval = null;
        }
      }
    }, 2000);
  } catch (error) {
    // Alt-tab during open: do not alert while parked (#14).
    if (windowWorkPaused()) return;
    console.error("Failed to fetch process details:", error);
    alert(`Failed to fetch process details: ${error}`);
  }
}

// ============================================================================
// Monitoring Features (v0.1.0)
// ============================================================================

// Battery & Power Status Strip
function updateBatteryPower(cpuDetails) {
  const batteryLevel = document.getElementById('battery-level');
  const batteryStatus = document.getElementById('battery-status');
  const batteryIcon = document.getElementById('battery-icon');
  const powerValue = document.getElementById('power-value');
  const timeRemaining = document.getElementById('time-remaining');

  if (!batteryLevel) {
    console.warn('Battery level element not found - battery-power-strip might not exist in this theme');
    return; // Element might not exist in all themes
  }

  // Battery/power logging removed to reduce console noise

  if (cpuDetails.has_battery) {
    const level = cpuDetails.battery_level || 0;
    const isCharging = cpuDetails.is_charging || false;
    const batteryInfo = batteryLevel && batteryLevel.closest
      ? batteryLevel.closest('.battery-info')
      : document.querySelector('#battery-power-strip .battery-info');
    if (batteryInfo) {
      // Soft amber wash when ≤20% and not charging (menu-bar Bat cue parity).
      const low = level <= 20 && !isCharging;
      batteryInfo.classList.toggle('is-low', low);
      // Soft green calm when battery is healthy (Details is-ok / ring calm parity).
      batteryInfo.classList.toggle('is-ok', !low);
    }

    if (batteryLevel) batteryLevel.textContent = `${level.toFixed(0)}%`;
    if (batteryStatus) batteryStatus.textContent = isCharging ? 'Charging' : 'Discharging';
    
    // Update battery icon SVG for charging state
    if (batteryIcon && batteryIcon.tagName === 'svg') {
      // Battery icon is now an SVG, we can update its appearance via CSS class
      if (isCharging) {
        batteryIcon.classList.add('charging');
        batteryIcon.setAttribute('title', 'Charging');
      } else {
        batteryIcon.classList.remove('charging');
        batteryIcon.setAttribute('title', 'Battery');
      }
      
      // Update battery fill level visually (optional - can show battery level in icon)
      const batteryRect = batteryIcon.querySelector('rect');
      if (batteryRect) {
        // Calculate fill width based on battery level (16px total width, 2px padding)
        const fillWidth = (level / 100) * 12; // 12px usable width (16 - 2*2 padding)
        // We could add a fill rectangle here if desired, but keeping it minimal for now
      }
    }
    
    // CRITICAL: Use cached total power to prevent flickering
    // Only update if backend has valid values > 0, otherwise preserve cached value
    let totalPower = previousValues.totalPower || 0;
    const backendTotal = (cpuDetails.cpu_power || 0) + (cpuDetails.gpu_power || 0);
    if (backendTotal > 0) {
      totalPower = backendTotal;
      previousValues.totalPower = backendTotal;
    }
    // If backend values are 0 or undefined, keep using previousValues (don't reset to 0)

    if (powerValue) {
      if (totalPower > 0) {
        powerValue.textContent = `${totalPower.toFixed(1)} W`;
      } else {
        // Empty Power: match Heat / Temp "None yet" (bare -- W reads like missing data).
        powerValue.textContent = 'None yet';
      }
    }
    applyPowerChipCalm(totalPower);

    if (timeRemaining && !isCharging && level > 0 && totalPower > 0) {
      const hours = (level / 100) * 10 / (totalPower / 20); // Simplified estimate
      timeRemaining.textContent = `~${hours.toFixed(1)}h remaining`;
      applyTimeRemainingCalm(hours);
    } else if (timeRemaining) {
      timeRemaining.textContent = '';
      applyTimeRemainingCalm(null);
    }
  } else {
    // No battery (desktop Mac)
    const batteryInfo = batteryLevel && batteryLevel.closest
      ? batteryLevel.closest('.battery-info')
      : document.querySelector('#battery-power-strip .battery-info');
    if (batteryInfo) {
      batteryInfo.classList.remove('is-low');
      batteryInfo.classList.remove('is-ok');
    }
    // Empty Bat: match Power / Heat "None yet" (bare N/A reads like an error code).
    if (batteryLevel) batteryLevel.textContent = 'None yet';
    if (batteryStatus) batteryStatus.textContent = 'No battery';
    if (batteryIcon && batteryIcon.tagName === 'svg') {
      batteryIcon.classList.add('no-battery');
      batteryIcon.setAttribute('title', 'No battery');
    }
    // CRITICAL: Use cached total power to prevent flickering
    // Only update if backend has valid values > 0, otherwise preserve cached value
    let totalPower = previousValues.totalPower || 0;
    const backendTotal = (cpuDetails.cpu_power || 0) + (cpuDetails.gpu_power || 0);
    if (backendTotal > 0) {
      totalPower = backendTotal;
      previousValues.totalPower = backendTotal;
    }
    // If backend values are 0 or undefined, keep using previousValues (don't reset to 0)

    if (powerValue) {
      if (totalPower > 0) {
        powerValue.textContent = `${totalPower.toFixed(1)} W`;
      } else {
        // Empty Power: match Heat / Temp "None yet" (bare -- W reads like missing data).
        powerValue.textContent = 'None yet';
      }
    }
    applyPowerChipCalm(totalPower);
    if (timeRemaining) {
      timeRemaining.textContent = '';
      applyTimeRemainingCalm(null);
    }
  }
}

/** Soft green when remaining estimate is healthy; amber when short. */
function applyTimeRemainingCalm(hours) {
  ensureRamStripStyles();
  const timeRemaining = document.getElementById('time-remaining');
  if (!timeRemaining) return;
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0) {
    timeRemaining.classList.remove('is-ok', 'is-low');
    return;
  }
  const low = hours < STRIP_TIME_REMAINING_LOW_H;
  const ok = hours >= STRIP_TIME_REMAINING_OK_H;
  timeRemaining.classList.toggle('is-low', low);
  timeRemaining.classList.toggle('is-ok', ok && !low);
}

/** Soft green when combined CPU+GPU draw is below hot; amber when elevated. */
function applyPowerChipCalm(totalPower) {
  const powerValue = document.getElementById('power-value');
  const powerInfo = powerValue && powerValue.closest
    ? powerValue.closest('.power-info')
    : document.querySelector('#battery-power-strip .power-info');
  if (!powerInfo) return;
  const watts =
    typeof totalPower === 'number' && Number.isFinite(totalPower) ? totalPower : 0;
  if (watts <= 0) {
    powerInfo.classList.remove('is-ok', 'is-hot');
    return;
  }
  const high = watts >= STRIP_HOT_POWER_W;
  powerInfo.classList.toggle('is-hot', high);
  powerInfo.classList.toggle('is-ok', !high);
}

// Monitors Section
let monitorsCollapsed = true;
let monitorsUpdateInterval = null;
/** List filter: all | up | down (Debug Log chip parity). */
let monitorsFilterMode = 'all';

/** Disk Cleanup section collapsed (module-level for empty-CTA expand). */
let diskCleanupCollapsed = true;
/** Category list filter: all | reclaim | clean | big (Monitors Slow / Hot parity). */
let diskCleanupFilterMode = 'all';
/** Reclaimable bytes at or above this count as Big (50 MiB). */
const DISK_CLEANUP_BIG_BYTES = 50 * 1024 * 1024;
/** Scopes All · On · Off (Agents enabled-filter parity). */
let diskCleanupScopeFilterMode = 'all';
/** Shallow status poll while Disk Cleanup is collapsed (collapsed glance). */
let diskCleanupGlanceInterval = null;

// Cache for monitor status data (to avoid polling backend when opening settings)
const monitorStatusCache = new Map(); // Map<monitorId, {is_up, response_time_ms, error, checked_at}>

// Monitor history storage (last 24 hours) — filled from backend real checks.
// Structure: Map<monitorId, Array<{timestamp: number, is_up: boolean}>>
const monitorHistory = new Map();

/** Replace in-memory history from backend (`monitor_history.json` — works with window closed). */
async function refreshMonitorHistoryFromBackend() {
  try {
    if (windowWorkPaused()) return;
    const all = await invoke('get_all_monitor_check_histories');
    // Alt-tab during history IPC: keep the prior Map (callers re-check) (#14).
    if (windowWorkPaused()) return;
    monitorHistory.clear();
    if (all && typeof all === 'object') {
      for (const [monitorId, entries] of Object.entries(all)) {
        if (!Array.isArray(entries) || entries.length === 0) continue;
        const mapped = entries
          .map((e) => ({
            timestamp: Number(e.timestamp),
            is_up: !!e.is_up,
          }))
          .filter((e) => Number.isFinite(e.timestamp));
        if (mapped.length) monitorHistory.set(monitorId, mapped);
      }
    }
  } catch (err) {
    console.warn('Failed to load monitor check history from backend:', err);
  }
}

// Initialize monitor history (prefer backend; fall back to legacy localStorage once).
async function initMonitorHistory() {
  // loadMonitors may already have filled this — skip a second history IPC (#26).
  if (monitorHistory.size === 0) {
    await refreshMonitorHistoryFromBackend();
  }
  if (monitorHistory.size > 0) return;
  try {
    const stored = localStorage.getItem('monitor_history');
    if (stored) {
      const parsed = JSON.parse(stored);
      const now = Date.now();
      const twentyFourHoursAgo = now - 24 * 60 * 60 * 1000;
      for (const [monitorId, history] of Object.entries(parsed)) {
        const filtered = (history || []).filter(
          (entry) => entry.timestamp >= twentyFourHoursAgo
        );
        if (filtered.length > 0) {
          monitorHistory.set(monitorId, filtered);
        }
      }
    }
  } catch (err) {
    console.error('Failed to load monitor history:', err);
  }
}

// Save monitor history to localStorage (legacy cache only; backend is source of truth).
function saveMonitorHistory() {
  try {
    const now = Date.now();
    const twentyFourHoursAgo = now - 24 * 60 * 60 * 1000;
    const toSave = {};
    for (const [monitorId, history] of monitorHistory.entries()) {
      const filtered = history.filter((entry) => entry.timestamp >= twentyFourHoursAgo);
      if (filtered.length > 0) {
        toSave[monitorId] = filtered;
      }
    }
    localStorage.setItem('monitor_history', JSON.stringify(toSave));
  } catch (err) {
    console.error('Failed to save monitor history:', err);
  }
}

// Legacy helper — real ticks are recorded in Rust on each check_monitor.
function addMonitorHistoryEntry(monitorId, isUp) {
  const now = Date.now();
  const twentyFourHoursAgo = now - 24 * 60 * 60 * 1000;
  if (!monitorHistory.has(monitorId)) {
    monitorHistory.set(monitorId, []);
  }
  const history = monitorHistory.get(monitorId);
  const last = history[history.length - 1];
  if (last && last.is_up === isUp && Math.abs(now - last.timestamp) < 5000) {
    return;
  }
  history.push({ timestamp: now, is_up: isUp });
  const filtered = history.filter((entry) => entry.timestamp >= twentyFourHoursAgo);
  monitorHistory.set(monitorId, filtered);
  if (!window._monitorHistorySaveTimeout) {
    window._monitorHistorySaveTimeout = setTimeout(() => {
      saveMonitorHistory();
      window._monitorHistorySaveTimeout = null;
    }, 1000);
  }
}

// Get monitor history for the last 24 hours
function getMonitorHistory(monitorId) {
  const now = Date.now();
  const twentyFourHoursAgo = now - 24 * 60 * 60 * 1000;
  const history = monitorHistory.get(monitorId) || [];
  return history.filter((entry) => entry.timestamp >= twentyFourHoursAgo);
}

function wireCollapsibleHeaderA11y(header, options = {}) {
  if (!header || header.dataset.collapseA11y === '1') return;
  const {
    contentId = null,
    getExpanded = () => true,
    onToggle = null,
    ignoreSelector = null,
  } = options;
  header.dataset.collapseA11y = '1';
  header.setAttribute('role', 'button');
  header.setAttribute('tabindex', '0');
  if (contentId) header.setAttribute('aria-controls', contentId);
  const syncExpanded = () => {
    header.setAttribute('aria-expanded', String(!!getExpanded()));
  };
  syncExpanded();
  header._syncCollapseA11y = syncExpanded;
  if (typeof onToggle === 'function') {
    header.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (ignoreSelector && e.target.closest && e.target.closest(ignoreSelector)) return;
      e.preventDefault();
      onToggle();
      syncExpanded();
    });
  }
}

function getMonitorsCollapsedState() {
  return getSectionCollapsed('monitors_collapsed');
}

function saveMonitorsCollapsedState(collapsed) {
  setSectionCollapsed('monitors_collapsed', collapsed);
}

/** Expanded Monitors: history + list IPC (skipped while collapsed, #14). */
function ensureMonitorsListHydrated() {
  if (windowWorkPaused()) return Promise.resolve();
  // Last-known rows before IPC so "Nothing watching yet" does not flash (#26).
  paintMonitorsListFromLocal();
  // List IPC first inside loadMonitors; history ticks follow (not blocking #26).
  // Legacy localStorage history import still runs after the list paints.
  return loadMonitors().then(() => {
    if (windowWorkPaused()) return;
    updateMonitorsHeight();
    void initMonitorHistory();
  });
}

function initMonitorsSection() {
  const header = document.getElementById('monitors-header');
  const content = document.getElementById('monitors-content');
  const section = document.querySelector('.monitors-section');

  if (!header || !content) {
    console.warn('Monitors section elements not found');
    return;
  }
  
  console.log('Initializing monitors section', { header: !!header, content: !!content });

  wireMonitorRemoveDelegation();
  wireMonitorsListKeyboard();
  wireMonitorsSummaryClick();
  ensureMonitorsFilterChips();
  ensureMonitorsCollapsedGlance();

  // Restore saved state before IPC — collapsed skips history + full list (#14).
  monitorsCollapsed = getMonitorsCollapsedState();
  // Collapsed: last-known icon wash + keep-header glance (no list_monitor_statuses). Expanded: history + list (#14).
  if (monitorsCollapsed) {
    paintMonitorsIconFromLocal();
    warmMonitorsCollapsedGlanceFromLocal();
  } else {
    void ensureMonitorsListHydrated();
    updateMonitorsSummary();
  }
  updateMonitorsStatusDot();

  // Make header clickable/keyboardable to toggle collapse/expand
  const monitorsIcon = document.getElementById('icon-monitors');
  if (monitorsIcon && !monitorsIcon.getAttribute('data-title-base')) {
    monitorsIcon.setAttribute('data-title-base', monitorsIcon.title || 'External / Monitors');
  }

  const applyMonitorsCollapsed = () => {
    const section = document.querySelector('.monitors-section');
    const divider = document.getElementById('monitors-ollama-divider');

    setIconPaneVisibility(section, content, monitorsCollapsed, divider);

    if (monitorsCollapsed) {
      // Last-known icon wash + keep-header glance — no list_monitor_statuses while collapsed (#14).
      if (monitorsUpdateInterval) {
        clearInterval(monitorsUpdateInterval);
        monitorsUpdateInterval = null;
      }
      paintMonitorsIconFromLocal();
      warmMonitorsCollapsedGlanceFromLocal();
    } else {
      if (monitorsUpdateInterval) {
        clearInterval(monitorsUpdateInterval);
        monitorsUpdateInterval = null;
      }
      // Expand: hydrate list/history once (may have been skipped while collapsed, #14).
      void ensureMonitorsListHydrated();
      updateMonitorsSummary();
      monitorsUpdateInterval = setInterval(() => {
        if (windowWorkPaused()) return;
        updateMonitorsSummary();
        loadMonitors().then(() => {
          if (windowWorkPaused()) return;
          updateMonitorsHeight();
        });
      }, 30000);
    }
    updateMonitorsStatusDot();
    header.setAttribute('aria-expanded', String(!monitorsCollapsed));
    syncSectionIcon('icon-monitors', !monitorsCollapsed);
    const iconEl = document.getElementById('icon-monitors');
    if (iconEl) {
      iconEl.title = monitorsCollapsed
        ? iconEl.getAttribute('data-title-base') || 'External / Monitors'
        : 'Hide External / Monitors';
    }
    const glance = document.getElementById('monitors-collapsed-glance');
    if (glance) glance.hidden = true;
    const attention = document.getElementById('monitors-attention-glance');
    if (attention) {
      attention.hidden = true;
      attention.classList.remove('has-down', 'has-slow');
    }
    const filterAtt = document.getElementById('monitors-filter-attention-glance');
    if (filterAtt) {
      filterAtt.hidden = true;
      filterAtt.classList.remove(
        'is-filter',
        'is-up-filter',
        'is-down-filter',
        'is-slow-filter'
      );
    }
    // Disk Cleanup parity: unhide keep-header glance after the hide pass.
    if (monitorsCollapsed) {
      syncMonitorsCollapsedGlance();
    }
  };
  applyMonitorsCollapsed();

  wireCollapsibleHeaderA11y(header, {
    contentId: 'monitors-content',
    getExpanded: () => !monitorsCollapsed,
    ignoreSelector:
      '#monitors-menu-btn, #monitors-collapsed-glance, #monitors-attention-glance, #monitors-filter-attention-glance',
    onToggle: () => {
      monitorsCollapsed = !monitorsCollapsed;
      saveMonitorsCollapsedState(monitorsCollapsed);
      applyMonitorsCollapsed();
    },
  });

  header.addEventListener('click', (e) => {
    // Don't toggle if clicking on menu button (it opens settings)
    const menuBtn = document.getElementById('monitors-menu-btn');

    // Check if click originated from within the menu button
    const clickedElement = e.target;
    if (menuBtn && (clickedElement === menuBtn || clickedElement.closest && clickedElement.closest('#monitors-menu-btn'))) {
      return; // Let menu button handle its own click (opens settings)
    }
    if (e.target.closest && e.target.closest('#monitors-collapsed-glance')) {
      return;
    }

    // Toggle collapse state when clicking anywhere else on the header (including title text)
    e.stopPropagation(); // Prevent any parent handlers
    monitorsCollapsed = !monitorsCollapsed;
    saveMonitorsCollapsedState(monitorsCollapsed);
    applyMonitorsCollapsed();
  });

  // Initialize menu button - directly opens settings
  const menuBtn = document.getElementById('monitors-menu-btn');
  
  if (menuBtn) {
    // Clicking "..." button directly opens settings
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      showMonitorsSettings();
    });
  }
  
  // Initialize settings popover
  const settingsPopover = document.getElementById('monitors-settings-popover');
  const settingsClose = document.getElementById('monitors-settings-close');
  const settingsList = document.getElementById('monitors-settings-list');
  const addBtn = document.getElementById('monitors-add-btn');
  const addForm = document.getElementById('add-monitor-form');
  const addCancel = document.getElementById('monitors-add-cancel');
  const addSave = document.getElementById('monitors-add-save');
  const urlInput = document.getElementById('monitor-url-input');
  
  if (settingsClose) {
    settingsClose.addEventListener('click', () => {
      if (window.closeMonitorsSettings) {
        window.closeMonitorsSettings();
      }
    });
  }
  
  if (addBtn) {
    addBtn.addEventListener('click', () => {
      if (addForm) {
        addForm.style.display = 'block';
        if (urlInput) {
          urlInput.value = 'https://www.amvara.de/';
          urlInput.focus();
        }
        ensureMonitorAddFormToolbarKeyboard(addForm);
      }
    });
  }
  
  if (addCancel) {
    addCancel.addEventListener('click', () => {
      if (addForm) addForm.style.display = 'none';
      if (urlInput) urlInput.value = 'https://www.amvara.de/';
    });
  }
  
  let monitorsAddBusy = false;
  if (addSave && urlInput) {
    addSave.addEventListener('click', async () => {
      if (monitorsAddBusy) return;
      if (addSave.classList.contains('is-just-saved')) return;

      let url = urlInput.value.trim();
      if (!url) {
        alert('Please enter a URL');
        return;
      }

      // Add https:// if no protocol specified
      if (!url.match(/^https?:\/\//i)) {
        url = 'https://' + url;
      }

      monitorsAddBusy = true;
      addSave.disabled = true;
      addSave.classList.remove('is-just-saved');
      if (addSave._saveFlashOriginalLabel == null) {
        addSave._saveFlashOriginalLabel = addSave.textContent || 'Add Monitor';
      }
      addSave.textContent = 'Adding…';

      try {
        const urlObj = new URL(url);
        const id = `monitor_${Date.now()}`;
        const name = urlObj.hostname;

        await invoke('add_website_monitor', {
          request: {
            id,
            name,
            url,
            timeout_secs: 10,
            check_interval_secs: 30, // 30 seconds like UptimeRobot
            verify_ssl: true
          }
        });

        console.log('Monitor added successfully');
        // After adding, load monitors will update the cache
        await loadMonitors();
        await updateMonitorsSummary();
        await refreshMonitorsSettingsList();

        monitorsAddBusy = false;
        addSave.disabled = false;
        if (typeof flashSaveButton === 'function') {
          flashSaveButton(addSave, { savedLabel: 'Added', durationMs: 1600 });
        } else {
          addSave.classList.add('is-just-saved');
          addSave.textContent = 'Added';
          setTimeout(() => {
            addSave.classList.remove('is-just-saved');
            addSave.textContent =
              addSave._saveFlashOriginalLabel || 'Add Monitor';
            addSave._saveFlashOriginalLabel = null;
          }, 1600);
        }
        // Keep form open so the Added flash is visible, then reset.
        setTimeout(() => {
          if (addForm) addForm.style.display = 'none';
          if (urlInput) urlInput.value = 'https://www.amvara.de/';
          if (!addSave.classList.contains('is-just-saved')) {
            addSave.textContent =
              addSave._saveFlashOriginalLabel || 'Add Monitor';
            addSave._saveFlashOriginalLabel = null;
          }
        }, 1600);
      } catch (err) {
        console.error('Failed to add monitor:', err);
        monitorsAddBusy = false;
        addSave.disabled = false;
        addSave.textContent =
          addSave._saveFlashOriginalLabel || 'Add Monitor';
        addSave._saveFlashOriginalLabel = null;
        alert(`Failed to add monitor: ${err}`);
      }
    });
  }
  
  // Close popover on backdrop click
  if (settingsPopover) {
    settingsPopover.addEventListener('click', (e) => {
      if (e.target === settingsPopover) {
        closeMonitorsSettings();
      }
    });
  }
  
  // Close monitors settings function
  window.closeMonitorsSettings = closeMonitorsSettingsPopover;
}

// Global ESC key handler for all popovers
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || e.key === 'Esc') {
    // Prefer top-level modals already handled elsewhere; skip if process details open
    const processModal = document.getElementById('process-details-modal');
    if (processModal && processModal.style.display !== 'none') return;

    const ollamaMenu = document.getElementById('ollama-menu');
    if (ollamaMenu && ollamaMenu.style.display !== 'none') {
      if (window.closeOllamaOptionsMenu) window.closeOllamaOptionsMenu();
      else ollamaMenu.style.display = 'none';
      e.preventDefault();
      return;
    }

    // Close monitors settings popover if visible
    const monitorsPopover = document.getElementById('monitors-settings-popover');
    if (monitorsPopover && monitorsPopover.style.display !== 'none') {
      if (window.closeMonitorsSettings) {
        window.closeMonitorsSettings();
      }
      e.preventDefault();
      return;
    }
    
    // Close Ollama settings popover if visible
    const ollamaPopover = document.getElementById('ollama-settings-popover');
    if (ollamaPopover && ollamaPopover.style.display !== 'none') {
      closeOllamaSettingsPopover();
      e.preventDefault();
    }
  }
});

let monitorsSettingsFocusReturn = null;
let ollamaSettingsFocusReturn = null;

async function showMonitorsSettings() {
  const popover = document.getElementById('monitors-settings-popover');
  if (popover) {
    monitorsSettingsFocusReturn = document.activeElement;
    popover.style.display = 'flex';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-modal', 'true');
    popover.setAttribute('aria-hidden', 'false');
    const title = popover.querySelector('.popover-header h3');
    if (title) {
      if (!title.id) title.id = 'monitors-settings-title';
      popover.setAttribute('aria-labelledby', title.id);
    }
    wireMonitorRemoveDelegation();
    await refreshMonitorsSettingsList();
    requestAnimationFrame(() => {
      document.getElementById('monitors-settings-close')?.focus();
    });
  }
}

function closeMonitorsSettingsPopover() {
  const popover = document.getElementById('monitors-settings-popover');
  const addForm = document.getElementById('add-monitor-form');
  if (popover) {
    popover.style.display = 'none';
    popover.setAttribute('aria-hidden', 'true');
  }
  if (addForm) addForm.style.display = 'none';
  const returnEl = monitorsSettingsFocusReturn;
  monitorsSettingsFocusReturn = null;
  if (returnEl && typeof returnEl.focus === 'function') {
    try {
      returnEl.focus();
    } catch (_) {
      /* ignore */
    }
  }
}


async function removeMonitorById(monitorId) {
  const invokeFn = getInvoke() || invoke;
  if (!invokeFn) {
    console.error('[Monitors] remove failed: Tauri invoke unavailable');
    return false;
  }
  console.log('[Monitors] remove_monitor invoke', monitorId);
  try {
    await invokeFn('remove_monitor', { monitorId });
    monitorStatusCache.delete(monitorId);
    await refreshMonitorsSettingsList();
    await loadMonitors();
    await updateMonitorsSummary();
    console.log('[Monitors] removed', monitorId);
    return true;
  } catch (err) {
    console.error('[Monitors] remove_monitor failed:', err);
    return false;
  }
}

/** Remove selected monitor; focus a neighbor after the list rebuilds. */
async function removeMonitorFromListRow(item) {
  if (!item || item.dataset.removing === '1') return false;
  const monitorId = item.getAttribute('data-monitor-id');
  if (!monitorId) return false;
  const list = document.getElementById('monitors-list');
  const items = list
    ? Array.from(list.querySelectorAll('.monitor-item'))
    : [];
  const idx = items.indexOf(item);
  const preferId =
    (idx >= 0 && items[idx + 1]?.getAttribute('data-monitor-id')) ||
    (idx > 0 && items[idx - 1]?.getAttribute('data-monitor-id')) ||
    null;
  item.dataset.removing = '1';
  item.classList.add('is-removing');
  const removeBtn = item.querySelector('.monitor-detail-remove');
  if (removeBtn) {
    removeBtn.disabled = true;
    removeBtn.dataset.idleLabel = removeBtn.dataset.idleLabel || 'Remove';
    removeBtn.textContent = 'Removing…';
  }
  const settingsBtn = document.querySelector(
    `.monitor-remove-btn[data-monitor-id="${CSS.escape(monitorId)}"]`
  );
  if (settingsBtn) {
    settingsBtn.disabled = true;
    settingsBtn.dataset.idleLabel = settingsBtn.dataset.idleLabel || 'Remove';
    settingsBtn.textContent = 'Removing…';
  }
  let ok = false;
  try {
    ok = await removeMonitorById(monitorId);
  } finally {
    if (item.isConnected) {
      item.dataset.removing = '0';
      item.classList.remove('is-removing');
      if (removeBtn?.isConnected) {
        removeBtn.disabled = false;
        removeBtn.textContent = removeBtn.dataset.idleLabel || 'Remove';
      }
    }
    if (settingsBtn?.isConnected) {
      settingsBtn.disabled = false;
      settingsBtn.textContent = settingsBtn.dataset.idleLabel || 'Remove';
    }
  }
  if (ok && preferId) {
    const listAfter = document.getElementById('monitors-list');
    syncMonitorsListTabOrder(listAfter, preferId);
    const next = listAfter?.querySelector?.(
      `.monitor-item[data-monitor-id="${CSS.escape(preferId)}"]`
    );
    if (next && typeof next.focus === 'function') {
      next.focus();
      if (typeof next.scrollIntoView === 'function') {
        next.scrollIntoView({ block: 'nearest' });
      }
    }
  }
  return ok;
}

function wireMonitorRemoveDelegation() {
  const settingsList = document.getElementById('monitors-settings-list');
  ensureMonitorsSettingsCloseKeyboard();
  ensureMonitorAddBtnKeyboard();
  ensureMonitorSettingsListKeyboard();
  if (!settingsList || settingsList.dataset.removeDelegation === '1') return;
  settingsList.dataset.removeDelegation = '1';
  settingsList.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest && e.target.closest('.monitor-remove-btn');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    if (btn.disabled || btn.classList.contains('is-just-saved')) return;
    const monitorId = btn.dataset.monitorId;
    if (!monitorId) {
      console.error('[Monitors] Remove clicked but data-monitor-id missing');
      return;
    }
    const row = document.querySelector(
      `.monitor-item[data-monitor-id="${CSS.escape(monitorId)}"]`
    );
    if (row) {
      void removeMonitorFromListRow(row);
      return;
    }
    btn.disabled = true;
    btn.dataset.idleLabel = btn.dataset.idleLabel || 'Remove';
    btn.textContent = 'Removing…';
    removeMonitorById(monitorId).then((ok) => {
      if (!btn.isConnected) return;
      btn.disabled = false;
      btn.textContent = btn.dataset.idleLabel || 'Remove';
      if (ok && typeof flashSaveButton === 'function') {
        flashSaveButton(btn, { savedLabel: 'Removed', durationMs: 1200 });
      }
    });
  });
}

async function refreshMonitorsSettingsList() {
  const settingsList = document.getElementById('monitors-settings-list');
  if (!settingsList) return;
  // Parked shell: keep prior list; skip wipe + IPC + rebuild (#14).
  if (windowWorkPaused()) return;
  
  settingsList.innerHTML = '';
  
  try {
    // One IPC: ids + urls + cached statuses (no N+1 details, #14).
    const rows = await invoke('list_monitor_statuses');
    // Alt-tab during list_monitor_statuses: leave the empty shell; resume re-opens Settings (#14).
    if (windowWorkPaused()) return;
    const list = Array.isArray(rows) ? rows : [];
    
    if (list.length === 0) {
      settingsList.innerHTML =
        `<div class="monitors-empty monitors-settings-empty" role="status">` +
        `<div class="monitors-empty-msg">Nothing watching yet</div>` +
        `<div class="monitors-empty-hint">Add a site to see uptime here.</div>` +
        `<button type="button" class="monitors-empty-cta">Add a monitor</button>` +
        `</div>`;
      settingsList.querySelector('.monitors-empty-cta')?.addEventListener('click', (e) => {
        e.preventDefault();
        const addForm = document.getElementById('add-monitor-form');
        const urlInput = document.getElementById('monitor-url-input');
        if (addForm) addForm.style.display = 'block';
        requestAnimationFrame(() => {
          if (urlInput) {
            if (!urlInput.value.trim()) urlInput.value = 'https://www.amvara.de/';
            urlInput.focus();
            urlInput.select?.();
          }
        });
      });
      return;
    }
    
    for (const row of list) {
      if (windowWorkPaused()) return;
      const monitorId = row?.id;
      if (!monitorId) continue;
      try {
        const monitorUrl = row.url || monitorId;
        if (row.status) {
          monitorStatusCache.set(monitorId, row.status);
        }
        
        // Empty URL: match list/detail "Unknown" (bare monitor id reads like a placeholder).
        const urlDisplay = String(monitorUrl || '').trim() || 'Unknown';
        // Use cached status data instead of polling backend
        let statusInfo = '';
        const cachedStatus = monitorStatusCache.get(monitorId);
        if (cachedStatus) {
          const statusText = cachedStatus.is_up ? '✓ Up' : '✗ Down';
          // Empty latency: match list "None yet" (omit left a thinner Up/Down-only line).
          const timeText = cachedStatus.response_time_ms
            ? ` · ${cachedStatus.response_time_ms}ms`
            : ' · None yet';
          statusInfo = ` · ${statusText}${timeText}`;
        } else {
          // Empty status: None yet (list latency parity; bare URL-only reads cold).
          statusInfo = ' · None yet';
        }
        
        const item = document.createElement('div');
        item.className = 'monitor-settings-item';
        
        const info = document.createElement('div');
        info.className = 'monitor-settings-item-info';
        info.innerHTML = `
          <div class="monitor-settings-item-name">${urlDisplay}${statusInfo}</div>
          <div class="monitor-settings-item-url">${urlDisplay}</div>
        `;
        
        const actions = document.createElement('div');
        actions.className = 'monitor-settings-item-actions';
        
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'monitor-remove-btn';
        removeBtn.textContent = 'Remove';
        removeBtn.dataset.monitorId = monitorId;
        removeBtn.setAttribute('aria-label', `Remove ${urlDisplay}`);
        actions.appendChild(removeBtn);
        item.appendChild(info);
        item.appendChild(actions);
        settingsList.appendChild(item);
      } catch (err) {
        console.error(`Failed to load monitor ${monitorId}:`, err);
      }
    }
  } catch (err) {
    if (windowWorkPaused()) return;
    console.error('Failed to refresh monitors list:', err);
    settingsList.innerHTML = '<div class="monitors-empty monitors-error" role="alert">Error loading monitors</div>';
  }
}

function applyMonitorsSummaryState({ anyDown, allUp, empty, slowestId }) {
  const summary = document.getElementById('monitors-summary');
  if (!summary) return;
  summary.classList.toggle('has-down', !!anyDown);
  summary.classList.toggle('is-all-up', !!allUp && !empty);
  summary.classList.toggle('is-empty', !!empty);
  summary.classList.toggle(
    'has-slowest-hint',
    !!slowestId && !!allUp && !anyDown && !empty
  );
  // Clickable glance (Agent Ops health/overview parity): empty → Add, DOWN → first down row.
  summary.setAttribute('role', 'button');
  summary.setAttribute('tabindex', '0');
  if (empty) {
    summary.title = 'Click to add a monitor';
    summary.setAttribute('aria-label', 'Nothing watching yet. Click to add');
  } else if (anyDown) {
    summary.title = 'Click to open the first DOWN monitor';
    summary.setAttribute('aria-label', 'Monitors summary. Click to open first DOWN site');
  } else if (slowestId) {
    summary.title = 'Click to open the slowest monitor';
    summary.setAttribute('aria-label', 'Monitors summary. Click to open slowest site');
  } else {
    summary.title = 'Click to open the first monitor';
    summary.setAttribute('aria-label', 'Monitors summary. Click to open first site');
  }
  syncMonitorsCollapsedGlance();
}

/** Summary / collapsed-glance activate (empty → Add; DOWN → first down; else slowest / first). */
function activateMonitorsSummaryGlance() {
  const summary = document.getElementById('monitors-summary');
  ensureMonitorsSectionExpanded();
  if (summary?.classList.contains('is-empty')) {
    void openMonitorsAddFlow();
    return;
  }
  const list = document.getElementById('monitors-list');
  if (!list) return;
  const visible = visibleMonitorItems(list);
  const down = visible.find((el) => el.classList.contains('is-down'));
  let first = down || visible[0];
  if (!down && window.__monitorsSlowestId) {
    const slowRow = list.querySelector(
      `.monitor-item[data-monitor-id="${CSS.escape(window.__monitorsSlowestId)}"]`
    );
    if (slowRow && slowRow.style.display !== 'none') {
      first = slowRow;
    }
  }
  if (!first) {
    void openMonitorsAddFlow();
    return;
  }
  const id = first.getAttribute('data-monitor-id');
  syncMonitorsListTabOrder(list, id);
  first.focus();
  if (typeof first.scrollIntoView === 'function') {
    first.scrollIntoView({ block: 'nearest' });
  }
  setMonitorDetailOpen(first, true);
}

/** Collapsed-section glance under Monitors header (Debug Log / Perplexity parity). */
function ensureMonitorsCollapsedGlance() {
  const header = document.getElementById('monitors-header');
  if (!header) return null;
  let glance = document.getElementById('monitors-collapsed-glance');
  if (!glance) {
    glance = document.createElement('div');
    glance.id = 'monitors-collapsed-glance';
    glance.className = 'monitors-collapsed-glance';
    glance.hidden = true;
    glance.innerHTML = '<span id="monitors-collapsed-glance-text"></span>';
    header.insertAdjacentElement('afterend', glance);
    wireMonitorsCollapsedGlanceClick(glance);
  }
  return glance;
}

function syncMonitorsCollapsedGlance() {
  const glance = ensureMonitorsCollapsedGlance();
  if (!glance) return;
  const summary = document.getElementById('monitors-summary');
  const summaryText = document.getElementById('monitors-summary-text');
  const glanceText = document.getElementById('monitors-collapsed-glance-text');
  if (!monitorsCollapsed) {
    glance.hidden = true;
    return;
  }
  glance.hidden = false;
  if (glanceText) {
    // Design-review feature-monitors: warm first-paint wait (Disk Cleanup "None yet · …" parity).
    let line =
      (summaryText && summaryText.textContent && summaryText.textContent.trim()) ||
      'None yet · monitors';
    if (line === 'None yet') line = 'None yet · monitors';
    glanceText.textContent = line;
  }
  glance.classList.toggle('has-down', !!summary?.classList.contains('has-down'));
  glance.classList.toggle('is-all-up', !!summary?.classList.contains('is-all-up'));
  glance.classList.toggle('is-empty', !!summary?.classList.contains('is-empty'));
  glance.classList.toggle(
    'has-slowest-hint',
    !!summary?.classList.contains('has-slowest-hint')
  );
  glance.setAttribute('role', 'button');
  glance.tabIndex = 0;
  const baseTitle = summary?.title || 'Show External / Monitors';
  glance.title = `${baseTitle} · ↑ → Monitors icon · ↓ → footer`;
  const aria = summary?.getAttribute('aria-label');
  glance.setAttribute(
    'aria-label',
    `${aria || 'Monitors summary. Click to expand'} · ↑ Monitors icon · ↓ footer`
  );
}

function wireMonitorsCollapsedGlanceClick(glance) {
  if (!glance || glance.dataset.monitorsCollapsedGlanceWired === '1') return;
  glance.dataset.monitorsCollapsedGlanceWired = '1';
  const activate = () => {
    activateMonitorsSummaryGlance();
  };
  glance.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      activate();
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'k') {
      if (tryChainMonitorsGlanceToIconLine()) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (tryChainMonitorsGlanceToFooter()) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  });
}

/** Expand External / Monitors if collapsed (summary click / empty CTA). */
function ensureMonitorsSectionExpanded() {
  if (!monitorsCollapsed) {
    updateMonitorsHeight();
    return;
  }
  monitorsCollapsed = false;
  saveMonitorsCollapsedState(false);
  const content = document.getElementById('monitors-content');
  const section = document.querySelector('.monitors-section');
  const header = document.getElementById('monitors-header');
  const divider = document.getElementById('monitors-ollama-divider');
  if (section) {
    section.style.display = '';
    section.classList.remove('collapsed');
    section.removeAttribute('aria-hidden');
  }
  if (content) {
    content.classList.remove('collapsed');
    content.style.display = '';
  }
  if (divider) divider.style.display = '';
  header?.setAttribute('aria-expanded', 'true');
  syncSectionIcon('icon-monitors', true);
  const iconEl = document.getElementById('icon-monitors');
  if (iconEl) {
    iconEl.title = iconEl.getAttribute('data-title-base') || 'Hide External / Monitors';
  }
  // List/history may have been skipped while collapsed (#14).
  void ensureMonitorsListHydrated();
  updateMonitorsSummary();
  syncMonitorsCollapsedGlance();
  if (!monitorsUpdateInterval) {
    monitorsUpdateInterval = setInterval(() => {
      if (windowWorkPaused()) return;
      updateMonitorsSummary();
      loadMonitors().then(() => {
        if (windowWorkPaused()) return;
        updateMonitorsHeight();
      });
    }, 30000);
  }
}

/** Open Monitor Settings with the Add form focused (empty-state CTA). */
async function openMonitorsAddFlow() {
  ensureMonitorsSectionExpanded();
  await showMonitorsSettings();
  const addForm = document.getElementById('add-monitor-form');
  const urlInput = document.getElementById('monitor-url-input');
  if (addForm) addForm.style.display = 'block';
  requestAnimationFrame(() => {
    if (urlInput) {
      if (!urlInput.value.trim()) urlInput.value = 'https://www.amvara.de/';
      urlInput.focus();
      urlInput.select?.();
    }
  });
}

/** Visible monitor rows after All / Up / Down filter. */
function visibleMonitorItems(monitorsList) {
  if (!monitorsList) return [];
  return Array.from(monitorsList.querySelectorAll('.monitor-item')).filter(
    (el) => el.style.display !== 'none'
  );
}

/** UP latency ≥ this ms counts as Slow (menu-bar Mon amber / summary slowest parity). */
const MONITOR_SLOW_MS = 2000;

function monitorsFilterAttentionLabel() {
  if (monitorsFilterMode === 'up') return 'Up';
  if (monitorsFilterMode === 'down') return 'Down';
  if (monitorsFilterMode === 'slow') return 'Slow';
  return '';
}

/** Filter attention when Up/Down/Slow is active (Top Processes / AI Chat Filter parity). */
function ensureMonitorsFilterAttentionGlance() {
  ensureMonitorsFilterChips();
  const chips = document.getElementById('monitors-filter-chips');
  const downSlow = document.getElementById('monitors-attention-glance');
  const summary = document.getElementById('monitors-summary');
  const list = document.getElementById('monitors-list');
  let glance = document.getElementById('monitors-filter-attention-glance');
  if (!glance) {
    glance = document.createElement('div');
    glance.id = 'monitors-filter-attention-glance';
    glance.className = 'monitors-filter-attention-glance';
    glance.hidden = true;
    glance.innerHTML =
      '<span id="monitors-filter-attention-glance-text"></span>';
    if (chips) {
      chips.insertAdjacentElement('beforebegin', glance);
    } else if (downSlow) {
      downSlow.insertAdjacentElement('beforebegin', glance);
    } else if (summary) {
      summary.insertAdjacentElement('afterend', glance);
    } else if (list?.parentNode) {
      list.parentNode.insertBefore(glance, list);
    } else {
      return null;
    }
    wireMonitorsFilterAttentionGlanceClick(glance);
  } else if (
    chips &&
    glance.nextElementSibling !== chips &&
    glance.nextElementSibling !== downSlow
  ) {
    if (downSlow && downSlow.nextElementSibling === chips) {
      downSlow.insertAdjacentElement('beforebegin', glance);
    } else {
      chips.insertAdjacentElement('beforebegin', glance);
    }
  }
  return glance;
}

function applyMonitorsFilterAttentionGlanceState(empty) {
  const glance = ensureMonitorsFilterAttentionGlance();
  if (!glance) return false;
  const text = document.getElementById('monitors-filter-attention-glance-text');
  const filterLabel = monitorsFilterAttentionLabel();
  if (monitorsCollapsed || empty || !filterLabel) {
    glance.hidden = true;
    glance.classList.remove(
      'is-filter',
      'is-up-filter',
      'is-down-filter',
      'is-slow-filter'
    );
    return false;
  }
  glance.hidden = false;
  glance.classList.add('is-filter');
  glance.classList.toggle('is-up-filter', filterLabel === 'Up');
  glance.classList.toggle('is-down-filter', filterLabel === 'Down');
  glance.classList.toggle('is-slow-filter', filterLabel === 'Slow');
  if (text) text.textContent = `Filter · ${filterLabel}`;
  glance.setAttribute('role', 'button');
  glance.tabIndex = 0;
  glance.title = `${filterLabel} filter active. Click to show All`;
  glance.setAttribute(
    'aria-label',
    `Monitors ${filterLabel} filter. Click to clear`
  );
  return true;
}

function activateMonitorsFilterAttentionGlance() {
  ensureMonitorsSectionExpanded();
  setMonitorsFilterMode('all');
  const chip =
    document.querySelector(
      '#monitors-filter-chips [data-monitors-filter="all"]'
    ) || document.getElementById('monitors-filter-chips');
  chip?.focus?.();
}

function wireMonitorsFilterAttentionGlanceClick(glance) {
  if (!glance || glance.dataset.monitorsFilterAttentionWired === '1') return;
  glance.dataset.monitorsFilterAttentionWired = '1';
  const activate = () => activateMonitorsFilterAttentionGlance();
  glance.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/**
 * Down/Slow attention glance under Monitors summary (Agent Ops Fail/Slow / Hot parity).
 * Visible when the section is open and any listed monitor is DOWN or Slow.
 * Hidden when Up/Down/Slow filter attention is already active (Filter parity).
 */
function ensureMonitorsAttentionGlance() {
  ensureMonitorsFilterChips();
  const chips = document.getElementById('monitors-filter-chips');
  const filterAtt = document.getElementById('monitors-filter-attention-glance');
  const summary = document.getElementById('monitors-summary');
  const list = document.getElementById('monitors-list');
  let glance = document.getElementById('monitors-attention-glance');
  if (!glance) {
    glance = document.createElement('div');
    glance.id = 'monitors-attention-glance';
    glance.className = 'monitors-attention-glance';
    glance.hidden = true;
    glance.innerHTML = '<span id="monitors-attention-glance-text"></span>';
    if (chips) {
      chips.insertAdjacentElement('beforebegin', glance);
    } else if (summary) {
      summary.insertAdjacentElement('afterend', glance);
    } else if (list?.parentNode) {
      list.parentNode.insertBefore(glance, list);
    } else {
      return null;
    }
    wireMonitorsAttentionGlanceClick(glance);
  } else if (chips && glance.nextElementSibling !== chips) {
    chips.insertAdjacentElement('beforebegin', glance);
  }
  if (
    filterAtt &&
    chips &&
    filterAtt.nextElementSibling !== glance &&
    filterAtt.nextElementSibling !== chips
  ) {
    if (glance.nextElementSibling === chips) {
      glance.insertAdjacentElement('beforebegin', filterAtt);
    }
  }
  return glance;
}

function applyMonitorsAttentionGlanceState(downCount, slowCount, empty) {
  const glance = ensureMonitorsAttentionGlance();
  if (!glance) return;
  const text = document.getElementById('monitors-attention-glance-text');
  // Filter attention wins when Up/Down/Slow is already active (Top Processes Filter parity).
  if (
    monitorsCollapsed ||
    empty ||
    (downCount <= 0 && slowCount <= 0) ||
    monitorsFilterAttentionLabel()
  ) {
    glance.hidden = true;
    glance.classList.remove('has-down', 'has-slow');
    return;
  }
  glance.hidden = false;
  glance.classList.toggle('has-down', downCount > 0);
  glance.classList.toggle('has-slow', downCount <= 0 && slowCount > 0);
  const parts = [];
  if (downCount > 0) {
    parts.push(downCount === 1 ? '1 down' : `${downCount} down`);
  }
  if (slowCount > 0) {
    parts.push(slowCount === 1 ? '1 slow' : `${slowCount} slow`);
  }
  const label = parts.join(' · ');
  if (text) text.textContent = `Monitors · ${label}`;
  glance.setAttribute('role', 'button');
  glance.tabIndex = 0;
  const filterHint = downCount > 0 ? 'Down' : 'Slow';
  glance.title = `Show ${filterHint} sites only (${filterHint} filter)`;
  glance.setAttribute(
    'aria-label',
    `Monitors has ${label}. Click to open ${filterHint} filter`
  );
}

function activateMonitorsAttentionGlance() {
  ensureMonitorsSectionExpanded();
  const list = document.getElementById('monitors-list');
  const items = list
    ? Array.from(list.querySelectorAll('.monitor-item'))
    : [];
  const downN = items.filter((el) => el.classList.contains('is-down')).length;
  setMonitorsFilterMode(downN > 0 ? 'down' : 'slow');
  const first =
    list?.querySelector('.monitor-item.is-down') ||
    list?.querySelector('.monitor-item.is-slow') ||
    visibleMonitorItems(list)[0];
  if (first && typeof first.scrollIntoView === 'function') {
    const rows = visibleMonitorItems(list);
    rows.forEach((r) =>
      r.setAttribute('tabindex', r === first ? '0' : '-1')
    );
    first.scrollIntoView({ block: 'nearest' });
    if (typeof first.focus === 'function') first.focus();
  } else {
    const mode = downN > 0 ? 'down' : 'slow';
    const chip =
      document.querySelector(
        `#monitors-filter-chips [data-monitors-filter="${mode}"]`
      ) || document.getElementById('monitors-filter-chips');
    chip?.focus?.();
  }
}

function wireMonitorsAttentionGlanceClick(glance) {
  if (!glance || glance.dataset.monitorsAttentionWired === '1') return;
  glance.dataset.monitorsAttentionWired = '1';
  const activate = () => activateMonitorsAttentionGlance();
  glance.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/** Brief Clear → Cleared flash (Top Processes / AI Chat / Ops Clear parity). */
function flashMonitorsFilterClearBtn(btn) {
  if (!btn) return;
  if (btn._clearFlashTimer) {
    clearTimeout(btn._clearFlashTimer);
    btn._clearFlashTimer = null;
  }
  const idle = btn.dataset.idleLabel || 'Clear';
  btn.dataset.idleLabel = idle;
  btn.hidden = false;
  btn.classList.add('is-just-saved');
  btn.textContent = 'Cleared';
  btn._clearFlashTimer = setTimeout(() => {
    btn.classList.remove('is-just-saved');
    btn.textContent = idle;
    btn._clearFlashTimer = null;
    syncMonitorsFilterClearBtn();
  }, 1600);
}

/** Show Clear beside All·Up·Down·Slow when a filter is active. */
function syncMonitorsFilterClearBtn() {
  const btn = document.getElementById('monitors-filter-clear');
  if (!btn) return;
  if (btn._clearFlashTimer) return;
  const active = !!monitorsFilterAttentionLabel();
  btn.hidden = !active;
  if (!active) {
    btn.classList.remove('is-just-saved');
    btn.textContent = btn.dataset.idleLabel || 'Clear';
  }
}

function ensureMonitorsFilterClearBtn(wrap) {
  if (!wrap) return null;
  let btn = document.getElementById('monitors-filter-clear');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'monitors-filter-clear';
    btn.className = 'monitors-filter-clear';
    btn.hidden = true;
    btn.dataset.idleLabel = 'Clear';
    btn.setAttribute('aria-label', 'Clear filter');
    btn.textContent = 'Clear';
    wrap.appendChild(btn);
  }
  btn.title = 'Clear filter. Show every monitor (All)';
  return btn;
}

/** All / Up / Down / Slow chips (Top Processes Hot filter parity). */
function ensureMonitorsFilterChips() {
  const content = document.getElementById('monitors-content');
  const summary = document.getElementById('monitors-summary');
  if (!content || !summary) return;
  let wrap = document.getElementById('monitors-filter-chips');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'monitors-filter-chips';
    wrap.className = 'monitors-filter-chips';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Monitor status filter');
    wrap.hidden = true;
    wrap.innerHTML =
      '<button type="button" class="monitors-filter-chip is-active" data-monitors-filter="all" aria-pressed="true" title="Show every monitor">All</button>' +
      '<button type="button" class="monitors-filter-chip" data-monitors-filter="up" aria-pressed="false" title="Show UP sites only">Up <span class="monitors-filter-count is-zero" data-monitors-filter-count="up">None yet</span></button>' +
      '<button type="button" class="monitors-filter-chip" data-monitors-filter="down" aria-pressed="false" title="Show DOWN sites only">Down <span class="monitors-filter-count is-zero" data-monitors-filter-count="down">None yet</span></button>' +
      `<button type="button" class="monitors-filter-chip" data-monitors-filter="slow" aria-pressed="false" title="Show UP sites that are slow (≥${MONITOR_SLOW_MS} ms)">Slow <span class="monitors-filter-count is-zero" data-monitors-filter-count="slow">None yet</span></button>`;
    summary.insertAdjacentElement('afterend', wrap);
  } else if (!wrap.querySelector('[data-monitors-filter="slow"]')) {
    const slowBtn = document.createElement('button');
    slowBtn.type = 'button';
    slowBtn.className = 'monitors-filter-chip';
    slowBtn.setAttribute('data-monitors-filter', 'slow');
    slowBtn.setAttribute('aria-pressed', 'false');
    slowBtn.title = `Show UP sites that are slow (≥${MONITOR_SLOW_MS} ms)`;
    slowBtn.innerHTML =
      'Slow <span class="monitors-filter-count is-zero" data-monitors-filter-count="slow">None yet</span>';
    const clearBtn = wrap.querySelector('#monitors-filter-clear, .monitors-filter-clear');
    if (clearBtn) wrap.insertBefore(slowBtn, clearBtn);
    else wrap.appendChild(slowBtn);
  }
  if (wrap.dataset.monitorsFilterBound !== '1') {
    wrap.dataset.monitorsFilterBound = '1';
    wrap.addEventListener('click', (e) => {
      const clearBtn =
        e.target &&
        e.target.closest &&
        e.target.closest('#monitors-filter-clear, .monitors-filter-clear');
      if (clearBtn && wrap.contains(clearBtn)) {
        e.preventDefault();
        e.stopPropagation();
        setMonitorsFilterMode('all');
        flashMonitorsFilterClearBtn(clearBtn);
        return;
      }
      const btn = e.target && e.target.closest && e.target.closest('[data-monitors-filter]');
      if (!btn || !wrap.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      setMonitorsFilterMode(btn.getAttribute('data-monitors-filter') || 'all');
    });
  }
  ensureMonitorsFilterClearBtn(wrap);
  syncMonitorsFilterClearBtn();
  wireFilterChipToolbarKeyboard(wrap);
}

function normalizeMonitorsFilterMode(mode) {
  if (mode === 'up' || mode === 'down' || mode === 'slow') return mode;
  return 'all';
}

function setMonitorsFilterMode(mode) {
  const next = normalizeMonitorsFilterMode(mode);
  monitorsFilterMode = next;
  document.querySelectorAll('#monitors-filter-chips [data-monitors-filter]').forEach((btn) => {
    const on = btn.getAttribute('data-monitors-filter') === next;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  syncMonitorsFilterClearBtn();
  applyMonitorsListFilter();
}

function monitorsFilterMissHint() {
  if (monitorsFilterMode === 'slow') {
    return `No UP site is slow right now (≥${MONITOR_SLOW_MS} ms).`;
  }
  if (monitorsFilterMode === 'down') {
    return 'No site is down right now.';
  }
  if (monitorsFilterMode === 'up') {
    return 'No site is up right now.';
  }
  return 'Try All, or clear the status filter.';
}

function monitorsFilterMissTitle() {
  if (monitorsFilterMode === 'down') {
    return 'Nothing here yet. Nothing down';
  }
  if (monitorsFilterMode === 'slow') {
    return 'Nothing here yet. Nothing slow';
  }
  if (monitorsFilterMode === 'up') {
    return 'Nothing here yet. Nothing up';
  }
  return 'Nothing here yet';
}

function syncMonitorsFilterMissCalmState(wrap) {
  if (!wrap) return;
  wrap.classList.remove('is-down-empty', 'is-slow-empty', 'is-up-empty');
  if (monitorsFilterMode === 'down') wrap.classList.add('is-down-empty');
  else if (monitorsFilterMode === 'slow') wrap.classList.add('is-slow-empty');
  else if (monitorsFilterMode === 'up') wrap.classList.add('is-up-empty');
  const title = wrap.querySelector('.monitors-filter-miss-title');
  if (title) title.textContent = monitorsFilterMissTitle();
  wrap.title =
    monitorsFilterMode === 'down'
      ? 'Nothing down. Click Clear filter for All'
      : monitorsFilterMode === 'slow'
        ? 'Nothing slow. Click Clear filter for All'
        : 'Nothing matches this filter. Click Clear filter for All';
}

function ensureMonitorsFilterMissState(monitorsList, show) {
  if (!monitorsList) return;
  const existing = monitorsList.querySelector('.monitors-filter-miss');
  if (!show) {
    existing?.remove();
    return;
  }
  let wrap = existing;
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'monitors-empty monitors-filter-miss';
    wrap.setAttribute('role', 'status');
    wrap.innerHTML =
      `<div class="monitors-filter-miss-title"></div>` +
      `<div class="monitors-empty-hint monitors-filter-miss-hint"></div>` +
      `<button type="button" class="monitors-empty-cta monitors-clear-filter">Clear filter</button>`;
    monitorsList.appendChild(wrap);
    wrap.querySelector('.monitors-clear-filter')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setMonitorsFilterMode('all');
      flashMonitorsFilterClearBtn(document.getElementById('monitors-filter-clear'));
    });
  }
  syncMonitorsFilterMissCalmState(wrap);
  const hint = wrap.querySelector('.monitors-filter-miss-hint, .monitors-empty-hint');
  if (hint) hint.textContent = monitorsFilterMissHint();
}

/** Up/Down/Slow counts: zero stays None yet (Top Processes Pinned/Hot parity). A positive count replaces that word. */
function paintMonitorsFilterCount(el, n) {
  if (!el) return;
  const v = Math.max(0, Number(n) || 0);
  el.textContent = v === 0 ? 'None yet' : String(v);
  el.classList.toggle('is-zero', v === 0);
}

function applyMonitorsListFilter() {
  ensureMonitorsFilterChips();
  const chips = document.getElementById('monitors-filter-chips');
  const monitorsList = document.getElementById('monitors-list');
  if (!monitorsList) return;

  const items = Array.from(monitorsList.querySelectorAll('.monitor-item'));
  const trueEmpty = !!monitorsList.querySelector('.monitors-list-empty');
  // Stay visible on first paint (theme HTML). An empty list still shows All · Up · Down · Slow.
  if (chips) chips.hidden = false;
  syncMonitorsFilterClearBtn();

  let upCount = 0;
  let downCount = 0;
  let slowCount = 0;
  items.forEach((el) => {
    if (el.classList.contains('is-down')) downCount++;
    else if (!el.classList.contains('is-pending')) upCount++;
    if (el.classList.contains('is-slow')) slowCount++;
  });

  paintMonitorsFilterCount(
    document.querySelector('[data-monitors-filter-count="up"]'),
    upCount
  );
  paintMonitorsFilterCount(
    document.querySelector('[data-monitors-filter-count="down"]'),
    downCount
  );
  paintMonitorsFilterCount(
    document.querySelector('[data-monitors-filter-count="slow"]'),
    slowCount
  );
  document.querySelectorAll('#monitors-filter-chips [data-monitors-filter]').forEach((btn) => {
    const key = btn.getAttribute('data-monitors-filter');
    const hits =
      key === 'up'
        ? upCount > 0
        : key === 'down'
          ? downCount > 0
          : key === 'slow'
            ? slowCount > 0
            : false;
    btn.classList.toggle('has-hits', hits);
  });

  if (trueEmpty || items.length === 0) {
    ensureMonitorsFilterMissState(monitorsList, false);
    ensureMonitorsListKbHint(monitorsList, false);
    applyMonitorsFilterAttentionGlanceState(true);
    applyMonitorsAttentionGlanceState(0, 0, true);
    updateMonitorsHeight();
    return;
  }

  let visible = 0;
  items.forEach((el) => {
    const isDown = el.classList.contains('is-down');
    const isPending = el.classList.contains('is-pending');
    const isSlow = el.classList.contains('is-slow');
    let show = true;
    if (monitorsFilterMode === 'down') show = isDown;
    else if (monitorsFilterMode === 'up') show = !isDown && !isPending;
    else if (monitorsFilterMode === 'slow') show = isSlow;
    el.style.display = show ? '' : 'none';
    if (show) visible++;
  });

  ensureMonitorsFilterMissState(monitorsList, visible === 0);
  ensureMonitorsListKbHint(monitorsList, visible > 0);
  syncMonitorsListTabOrder(monitorsList);
  applyMonitorsFilterAttentionGlanceState(false);
  applyMonitorsAttentionGlanceState(downCount, slowCount, false);
  updateMonitorsHeight();
}

/** Empty list: title + Add a monitor CTA (Agent Ops overview empty parity). */
function ensureMonitorsListEmptyState(monitorsList, empty) {
  if (!monitorsList) return;
  const existing = monitorsList.querySelector('.monitors-list-empty');
  if (!empty) {
    existing?.remove();
    return;
  }
  monitorsList.querySelectorAll('.monitor-item').forEach((el) => el.remove());
  ensureMonitorsFilterMissState(monitorsList, false);
  ensureMonitorsListKbHint(monitorsList, false);
  let wrap = existing;
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'monitors-empty monitors-list-empty';
    wrap.setAttribute('role', 'status');
    wrap.innerHTML =
      `<div class="monitors-empty-msg">Nothing watching yet</div>` +
      `<div class="monitors-empty-hint">Add a site to see uptime here.</div>` +
      `<button type="button" class="monitors-empty-cta">Add a monitor</button>`;
    monitorsList.appendChild(wrap);
  }
  // First-paint HTML already includes this empty state. Wire the CTA once.
  const cta = wrap.querySelector('.monitors-empty-cta');
  if (cta && cta.dataset.addWired !== '1') {
    cta.dataset.addWired = '1';
    cta.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void openMonitorsAddFlow();
    });
  }
  applyMonitorsListFilter();
}

/** Summary click / Enter / Space → Add (empty) or first DOWN / first row. */
function wireMonitorsSummaryClick() {
  const summary = document.getElementById('monitors-summary');
  if (!summary || summary.dataset.summaryClick === '1') return;
  summary.dataset.summaryClick = '1';

  summary.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activateMonitorsSummaryGlance();
  });
  summary.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activateMonitorsSummaryGlance();
  });
}

/** Short host label for Monitors summary (name preferred, else hostname). */
function shortMonitorHostLabel(name, url) {
  const raw = (name && String(name).trim()) || '';
  if (raw && !raw.startsWith('monitor_')) {
    return raw.replace(/^www\./i, '');
  }
  try {
    const host = new URL(url || '').hostname;
    if (host) return host.replace(/^www\./i, '');
  } catch (_) {
    /* ignore */
  }
  // Empty identity: match Agents / Top Processes "Unknown" (bare "site" reads like a placeholder bug).
  const fallback = (url || name || '').replace(/^https?:\/\//i, '').trim();
  if (!fallback) return 'Unknown';
  return fallback.slice(0, 40);
}

/** Prefer classified short reasons (DNS / timeout / TLS / …) for summary chips. */
function shortMonitorFailReason(error) {
  if (!error) return null;
  const e = String(error).trim();
  if (!e) return null;
  const head = e.match(
    /^(DNS|Timeout|TLS|Refused|Unreachable|Connect)(\s+[^\n|;,]{0,36})?/i
  );
  if (head) return head[0].replace(/\s+/g, ' ').trim();
  const lower = e.toLowerCase();
  for (const k of ['dns', 'timeout', 'tls', 'refused', 'unreachable', 'connect']) {
    if (lower.includes(k)) {
      return k === 'dns' ? 'DNS' : k.charAt(0).toUpperCase() + k.slice(1);
    }
  }
  return e.length > 32 ? `${e.slice(0, 29)}…` : e;
}

/** Parse checked_at / down_since into epoch ms. */
function parseMonitorTimeMs(raw) {
  if (raw == null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Format a duration like 2h 15m for downtime. */
function formatMonitorDuration(msAgo) {
  if (msAgo == null || !Number.isFinite(msAgo) || msAgo < 0) return null;
  const sec = Math.floor(msAgo / 1000);
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remM = mins % 60;
  if (hours < 48) return remM ? `${hours}h ${remM}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remH = hours % 24;
  return remH ? `${days}d ${remH}h` : `${days}d`;
}

/**
 * Best-effort downtime start: status.extra.down_since, else contiguous DOWN streak
 * in local history, else last check (approx).
 */
function resolveMonitorDownSince(monitorId, status) {
  if (!status || status.is_up) return null;
  const pending =
    !status.response_time_ms || String(status.error || '').includes('Waiting');
  if (pending) return null;

  const extra = status.extra || {};
  const fromExtra = parseMonitorTimeMs(extra.down_since);
  if (fromExtra != null) {
    return {
      ms: fromExtra,
      approx: extra.down_since_approx === true,
      source: 'status',
    };
  }

  const hist = getMonitorHistory(monitorId);
  if (hist.length) {
    const sorted = [...hist].sort((a, b) => a.timestamp - b.timestamp);
    let start = null;
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (sorted[i].is_up) break;
      start = sorted[i].timestamp;
    }
    if (start != null) {
      return { ms: start, approx: true, source: 'history' };
    }
  }

  const checked = parseMonitorTimeMs(status.checked_at);
  if (checked != null) {
    return { ms: checked, approx: true, source: 'checked_at' };
  }
  return null;
}

function formatMonitorDownSinceLabel(downInfo) {
  if (!downInfo) return null;
  const when = new Date(downInfo.ms);
  const dur = formatMonitorDuration(Date.now() - downInfo.ms);
  const clock = when.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const prefix = downInfo.approx ? 'Down at least since' : 'Down since';
  return dur ? `${prefix} ${clock} (${dur})` : `${prefix} ${clock}`;
}

/** Hover title: failure + downtime + last check (keyboard stays in kb hint). */
function buildMonitorRowTooltip(monitorUrl, status, monitorId) {
  // Empty URL: match Agents "Unknown" (bare "Monitor" reads like a placeholder).
  const lines = [String(monitorUrl || '').trim() || 'Unknown'];
  const pending =
    !status.is_up &&
    (!status.response_time_ms || String(status.error || '').includes('Waiting'));
  if (pending) {
    lines.push('Waiting for first check…');
    lines.push('Click or d for details · Enter / Space checks now · PgUp/PgDn');
    return lines.join('\n');
  }
  if (status.is_up) {
    const ago = formatMonitorCheckedAgo(status);
    const ms =
      status.response_time_ms != null
        ? `${status.response_time_ms} ms`
        : 'None yet';
    lines.push(['UP', ms, ago].filter(Boolean).join(' · '));
    if (status.checked_at) {
      lines.push(`Last check: ${new Date(status.checked_at).toLocaleString()}`);
    }
  } else {
    // Empty failure: None yet (latency / last-check parity; URL stays Unknown).
    const reason = shortMonitorFailReason(status.error) || 'None yet';
    lines.push(`DOWN · ${reason}`);
    const downInfo = resolveMonitorDownSince(monitorId, status);
    const downLabel = formatMonitorDownSinceLabel(downInfo);
    if (downLabel) lines.push(downLabel);
    if (status.error) lines.push(String(status.error));
    if (status.checked_at) {
      lines.push(`Last check: ${new Date(status.checked_at).toLocaleString()}`);
    }
    const backoff = formatMonitorBackoffHint(status);
    if (backoff) lines.push(backoff);
  }
  lines.push(
    'Click or d for details · Enter / Space checks now · Delete removes · PgUp/PgDn'
  );
  return lines.join('\n');
}

function applyMonitorRowTooltip(item, monitorUrl, status) {
  if (!item) return;
  const id = item.getAttribute('data-monitor-id') || '';
  item.dataset.monitorUrl = monitorUrl || '';
  // Put the summary tooltip on the header/info only — history ticks own their hover.
  item.removeAttribute('title');
  const tip = buildMonitorRowTooltip(monitorUrl, status, id);
  const header = item.querySelector('.monitor-item-header');
  const info = item.querySelector('.monitor-info');
  if (info) info.title = tip;
  if (header) header.title = tip;
}

/** Contiguous DOWN streak start at or before this history entry (epoch ms). */
function downStreakStartMs(sortedAsc, index) {
  if (!sortedAsc[index] || sortedAsc[index].is_up) return null;
  let start = sortedAsc[index].timestamp;
  for (let i = index - 1; i >= 0; i--) {
    if (sortedAsc[i].is_up) break;
    start = sortedAsc[i].timestamp;
  }
  return start;
}

function buildMonitorHistoryTickTitle(entry, sortedAsc, index) {
  const when = new Date(entry.timestamp).toLocaleString();
  if (entry.is_up) {
    return `UP · ${when}`;
  }
  const streakStart = downStreakStartMs(sortedAsc, index);
  const lines = [`DOWN · ${when}`];
  if (streakStart != null) {
    const startLabel = new Date(streakStart).toLocaleString();
    const dur = formatMonitorDuration(entry.timestamp - streakStart);
    if (streakStart === entry.timestamp) {
      lines.push(`Outage started here`);
    } else {
      lines.push(
        dur
          ? `Outage started ${startLabel} (${dur} by this check)`
          : `Outage started ${startLabel}`
      );
    }
  }
  return lines.join('\n');
}

function recentMonitorLogLines(monitorId, limit = 12) {
  const hist = getMonitorHistory(monitorId);
  if (!hist.length) return [];
  return [...hist]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, limit)
    .map((e) => {
      const t = new Date(e.timestamp).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      return `${t}  ${e.is_up ? 'UP' : 'DOWN'}`;
    });
}

/** Brief green Copied wash on monitor row (Top Processes / Disk Cleanup parity). */
function flashMonitorRowCopied(row) {
  if (!row) return;
  if (row._monitorCopiedTimer) {
    clearTimeout(row._monitorCopiedTimer);
    row._monitorCopiedTimer = null;
  }
  row.classList.add('is-just-copied');
  row.title = 'Copied';
  row.setAttribute('aria-label', 'Copied');
  row._monitorCopiedTimer = setTimeout(() => {
    row.classList.remove('is-just-copied');
    row._monitorCopiedTimer = null;
    row.removeAttribute('title');
    row.removeAttribute('aria-label');
    const id = row.getAttribute('data-monitor-id') || '';
    const url = row.dataset.monitorUrl || '';
    // Restore hover tip on header/info (row title stays empty).
    if (id || url) {
      const status = monitorStatusCache.get(id) || {
        is_up: !row.classList.contains('is-down'),
        response_time_ms: null,
        error: '',
        checked_at: null,
      };
      applyMonitorRowTooltip(row, url || id, status);
    }
  }, 1600);
}

/**
 * Wire a monitor URL control for click/Enter/Space copy + Copied flash.
 * Survives live refresh when prevFlash is passed from the previous element.
 */
function wireMonitorUrlCopy(el, url, prevFlash) {
  if (!el || !url) return;
  const idleLabel = String(url);
  el._saveFlashOriginalLabel =
    (prevFlash && prevFlash.saveFlashOriginal) || idleLabel;
  if (prevFlash && prevFlash.classJustSaved) {
    el.classList.add('is-just-saved');
    el.textContent = prevFlash.text || 'Copied';
    if (prevFlash.saveFlashTimer) {
      clearTimeout(prevFlash.saveFlashTimer);
    }
    el._saveFlashTimer = setTimeout(() => {
      el.classList.remove('is-just-saved');
      el.textContent = idleLabel;
      el._saveFlashOriginalLabel = idleLabel;
      el._saveFlashTimer = null;
    }, 1600);
  }
  const copyUrl = async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (el.classList.contains('is-just-saved')) return;
    const ok = await copyTextToClipboard(idleLabel);
    if (!ok) {
      alert('Could not copy URL.');
      return;
    }
    if (typeof flashSaveButton === 'function') {
      flashSaveButton(el, { savedLabel: 'Copied', durationMs: 1600 });
    } else {
      el._saveFlashOriginalLabel = idleLabel;
      el.classList.add('is-just-saved');
      el.textContent = 'Copied';
      clearTimeout(el._saveFlashTimer);
      el._saveFlashTimer = setTimeout(() => {
        el.classList.remove('is-just-saved');
        el.textContent = idleLabel;
        el._saveFlashOriginalLabel = null;
        el._saveFlashTimer = null;
      }, 1600);
    }
    const row = el.closest && el.closest('.monitor-item');
    if (row) flashMonitorRowCopied(row);
  };
  el.addEventListener('click', copyUrl);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      void copyUrl(e);
    }
  });
}

function captureMonitorUrlFlash(el) {
  if (!el) return null;
  return {
    classJustSaved: el.classList.contains('is-just-saved'),
    text: el.textContent,
    saveFlashOriginal: el._saveFlashOriginalLabel,
    saveFlashTimer: el._saveFlashTimer,
  };
}

/** Keyboard `c` / list parity with Top Processes name + Agent Ops id copy. */
async function copyMonitorUrlFromRow(item) {
  if (!item) return false;
  const urlEl =
    item.querySelector('.monitor-detail-url') || item.querySelector('.monitor-url');
  const value = String(
    item.dataset.monitorUrl ||
      urlEl?._saveFlashOriginalLabel ||
      item.getAttribute('data-monitor-id') ||
      ''
  ).trim();
  if (!value) return false;
  if (
    item.classList.contains('is-just-copied') ||
    (urlEl && urlEl.classList.contains('is-just-saved'))
  ) {
    return true;
  }
  const ok = await copyTextToClipboard(value);
  if (!ok) {
    alert('Could not copy URL.');
    return false;
  }
  if (urlEl && typeof flashSaveButton === 'function') {
    flashSaveButton(urlEl, { savedLabel: 'Copied', durationMs: 1600 });
  } else if (urlEl) {
    const idle = urlEl._saveFlashOriginalLabel || value;
    urlEl._saveFlashOriginalLabel = idle;
    urlEl.classList.add('is-just-saved');
    urlEl.textContent = 'Copied';
    clearTimeout(urlEl._saveFlashTimer);
    urlEl._saveFlashTimer = setTimeout(() => {
      urlEl.classList.remove('is-just-saved');
      urlEl.textContent = idle;
      urlEl._saveFlashOriginalLabel = null;
      urlEl._saveFlashTimer = null;
    }, 1600);
  }
  flashMonitorRowCopied(item);
  return true;
}

/** Focusable monitor detail action items (Check now · Remove). */
function monitorUrlInputAtMoveBoundary(input, direction) {
  if (!input || input.tagName !== 'INPUT') return true;
  if (direction > 0) {
    const len = (input.value || '').length;
    return input.selectionStart === len && input.selectionEnd === len;
  }
  return input.selectionStart === 0 && input.selectionEnd === 0;
}

/** Focusable Monitors add-form toolbar items (URL · Cancel · Add Monitor). */
function getMonitorAddFormToolbarItems(wrap) {
  const form = wrap || document.getElementById('add-monitor-form');
  if (!form || form.style.display === 'none') return [];
  const ids = ['monitor-url-input', 'monitors-add-cancel', 'monitors-add-save'];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !form.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || form.contains(el);
    });
}

function refreshMonitorAddFormToolbarRovingTabindex(wrap, preferred) {
  const form = wrap || document.getElementById('add-monitor-form');
  const items = getMonitorAddFormToolbarItems(form);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across URL, Cancel, and Add Monitor. */
/* Design-review feature-monitors: Tab-first add-form tip (Settings/Ollama parity). */
const MONITOR_ADD_TOOLBAR_KB_HINT =
  'Tab URL · Cancel · Add · ← → / h l · Home/End · Enter adds · edges jump to list or footer';

/** Theme HTML ships the hint inside the add form. It stays hidden until the form is open. Create it only on older shells. */
function ensureMonitorAddFormToolbarKbHint(wrap) {
  const form = wrap || document.getElementById('add-monitor-form');
  if (!form) return;
  const actions = form.querySelector('.popover-actions');
  if (!actions) return;
  let hint = actions.querySelector('.monitor-add-toolbar-kb-hint');
  const items = getMonitorAddFormToolbarItems(form);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'monitor-add-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    actions.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = MONITOR_ADD_TOOLBAR_KB_HINT;
}

function isMonitorsSettingsPopoverOpen() {
  const popover = document.getElementById('monitors-settings-popover');
  if (!popover || popover.style.display === 'none') return false;
  try {
    return popover.getClientRects().length > 0;
  } catch (_) {
    return false;
  }
}

function isMonitorAddFormVisible() {
  const form = document.getElementById('add-monitor-form');
  return !!(form && form.style.display !== 'none');
}

/** Focusable Remove / empty CTA rows in Monitor Settings list. */
function getMonitorSettingsListFocusables() {
  const settingsList = document.getElementById('monitors-settings-list');
  if (!settingsList) return [];
  return Array.from(
    settingsList.querySelectorAll('.monitor-remove-btn, .monitors-empty-cta')
  ).filter((el) => {
    if (!el || el.hidden || el.disabled) return false;
    try {
      return el.getClientRects().length > 0;
    } catch (_) {
      return true;
    }
  });
}

function focusMonitorSettingsListFirst() {
  const items = getMonitorSettingsListFocusables();
  if (!items.length) return false;
  items[0].focus();
  if (typeof items[0].scrollIntoView === 'function') {
    items[0].scrollIntoView({ block: 'nearest' });
  }
  return true;
}

function focusMonitorSettingsListLast() {
  const items = getMonitorSettingsListFocusables();
  if (!items.length) return false;
  items[items.length - 1].focus();
  if (typeof items[items.length - 1].scrollIntoView === 'function') {
    items[items.length - 1].scrollIntoView({ block: 'nearest' });
  }
  return true;
}

function focusMonitorsSettingsAddBtn() {
  const addBtn = document.getElementById('monitors-add-btn');
  if (!addBtn || addBtn.hidden || addBtn.disabled) return false;
  try {
    if (addBtn.getClientRects().length === 0) return false;
  } catch (_) {
    return false;
  }
  addBtn.focus();
  return true;
}

/** Show add form (if hidden) and focus URL input (settings list → add-form chain). */
function focusMonitorAddFormUrlInput() {
  const addForm = document.getElementById('add-monitor-form');
  const urlInput = document.getElementById('monitor-url-input');
  if (!addForm || !urlInput) return false;
  addForm.style.display = 'block';
  ensureMonitorAddFormToolbarKeyboard(addForm);
  refreshMonitorAddFormToolbarRovingTabindex(addForm, urlInput);
  urlInput.focus();
  if (typeof urlInput.setSelectionRange === 'function') {
    const len = (urlInput.value || '').length;
    urlInput.setSelectionRange(len, len);
  }
  return true;
}

function focusMonitorAddFormSaveButton() {
  const addForm = document.getElementById('add-monitor-form');
  if (!addForm || !isMonitorAddFormVisible()) return false;
  ensureMonitorAddFormToolbarKeyboard(addForm);
  const items = getMonitorAddFormToolbarItems(addForm);
  if (!items.length) return false;
  const save = items[items.length - 1];
  refreshMonitorAddFormToolbarRovingTabindex(addForm, save);
  save.focus();
  return true;
}

function tryChainMonitorSettingsListToAddFormFirst() {
  if (!isMonitorsSettingsPopoverOpen()) return false;
  return focusMonitorAddFormUrlInput();
}

function tryChainMonitorAddFormToSettingsListLast() {
  if (!isMonitorsSettingsPopoverOpen()) return false;
  return focusMonitorSettingsListLast();
}

function tryChainFooterVersionToMonitorAddFormSaveLast() {
  if (!isMonitorsSettingsPopoverOpen()) return false;
  if (isMonitorAddFormVisible() && focusMonitorAddFormSaveButton()) return true;
  return focusMonitorSettingsListLast();
}

window.tryChainFooterVersionToMonitorAddFormSaveLast =
  tryChainFooterVersionToMonitorAddFormSaveLast;

function focusMonitorsSettingsCloseBtn() {
  const closeBtn = document.getElementById('monitors-settings-close');
  if (!closeBtn || closeBtn.hidden) return false;
  try {
    if (closeBtn.getClientRects().length === 0) return false;
  } catch (_) {
    return false;
  }
  closeBtn.focus();
  return true;
}

function focusMonitorsFilterChipFirst() {
  const wrap = document.getElementById('monitors-filter-chips');
  if (!wrap || wrap.hidden) return false;
  const chips = getFilterChipButtons(wrap);
  if (!chips.length) return false;
  return focusFilterChipButton(chips[0]);
}

function focusMonitorsListFirstOrEmpty() {
  const monitorsList = document.getElementById('monitors-list');
  if (!monitorsList || monitorsList.hidden) return false;
  const items = Array.from(monitorsList.querySelectorAll('.monitor-item')).filter(
    (el) => !el.hidden && el.style.display !== 'none'
  );
  if (items.length) {
    return focusMonitorItemRow(items[0]);
  }
  const cta = monitorsList.querySelector('.monitors-empty-cta:not([hidden])');
  if (cta) {
    try {
      if (cta.getClientRects().length > 0) {
        cta.focus();
        return true;
      }
    } catch (_) {
      cta.focus();
      return true;
    }
  }
  return focusSectionContentListbox(monitorsList);
}

/** Monitors collapsed glance visible (keep-header collapse; content hidden). */
function isMonitorsCollapsedGlanceVisible() {
  if (!monitorsCollapsed) return false;
  const glance = document.getElementById('monitors-collapsed-glance');
  return !!(
    glance &&
    !glance.hidden &&
    glance.tabIndex >= 0 &&
    (glance.getClientRects().length > 0 || glance.offsetParent !== null)
  );
}

function focusMonitorsCollapsedGlance() {
  if (!isMonitorsCollapsedGlanceVisible()) return false;
  const glance = document.getElementById('monitors-collapsed-glance');
  glance.focus();
  return true;
}

/** Monitors collapsed glance ↑ → icon-line Monitors icon. */
function tryChainMonitorsGlanceToIconLine() {
  const icon = document.getElementById('icon-monitors');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

/** Monitors collapsed glance ↓ → footer toolbar. */
function tryChainMonitorsGlanceToFooter() {
  return tryChainFilterChipToFooterFirst();
}

/** Monitors icon-line ↓ → collapsed glance, or settings/chips/list when open. */
function tryChainIconMonitorsToSectionFirst() {
  if (monitorsCollapsed) {
    return focusMonitorsCollapsedGlance();
  }
  if (!isMonitorsSectionOpen()) return false;
  if (isMonitorsSettingsPopoverOpen()) {
    return focusMonitorsSettingsCloseBtn();
  }
  if (focusMonitorsFilterChipFirst()) return true;
  return focusMonitorsListFirstOrEmpty();
}

/** Monitors filter chip / settings close first ↑ → icon-line Monitors icon. */
function tryChainMonitorsSectionToIconLine() {
  if (monitorsCollapsed || !isMonitorsSectionOpen()) return false;
  const icon = document.getElementById('icon-monitors');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

/**
 * Monitors settings close ↓ → add-btn (header toolbar chain).
 */
function ensureMonitorsSettingsCloseKeyboard() {
  const closeBtn = document.getElementById('monitors-settings-close');
  if (!closeBtn || closeBtn.dataset.settingsCloseKbWired === '1') return;
  closeBtn.dataset.settingsCloseKbWired = '1';
  closeBtn.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!isMonitorsSettingsPopoverOpen()) return;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (focusMonitorsSettingsAddBtn()) {
        e.preventDefault();
        e.stopPropagation();
      }
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      if (tryChainMonitorsSectionToIconLine()) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  });
}

/**
 * Monitors add-btn ↓ → settings list; ↑ → close (add-btn ↔ list chain).
 */
function ensureMonitorAddBtnKeyboard() {
  const addBtn = document.getElementById('monitors-add-btn');
  if (!addBtn || addBtn.dataset.addBtnKbWired === '1') return;
  addBtn.dataset.addBtnKbWired = '1';
  if (!addBtn.hasAttribute('tabindex')) addBtn.tabIndex = 0;
  if (!addBtn.title) {
    addBtn.title = 'Add Monitor. ↓ settings list · ↑ close';
  }
  addBtn.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!isMonitorsSettingsPopoverOpen()) return;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (focusMonitorSettingsListFirst()) {
        e.preventDefault();
        e.stopPropagation();
      }
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      const closeBtn = document.getElementById('monitors-settings-close');
      if (closeBtn && closeBtn.getClientRects().length > 0) {
        closeBtn.focus();
        e.preventDefault();
        e.stopPropagation();
      }
    }
  });
}

/**
 * Settings list ↓ → add form; empty CTA included (add-form ↔ list chain).
 */
function ensureMonitorSettingsListKeyboard() {
  const settingsList = document.getElementById('monitors-settings-list');
  if (!settingsList || settingsList.dataset.settingsListKbWired === '1') return;
  settingsList.dataset.settingsListKbWired = '1';
  settingsList.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getMonitorSettingsListFocusables();
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (
        idx === items.length - 1 &&
        tryChainMonitorSettingsListToAddFormFirst()
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      if (idx === 0) {
        const addBtn = document.getElementById('monitors-add-btn');
        if (addBtn && addBtn.getClientRects().length > 0) {
          addBtn.focus();
          e.preventDefault();
          e.stopPropagation();
        }
      }
    }
  });
}

/**
 * Monitors add-form toolbar keyboard — focus URL · Cancel · Add Monitor, then
 * ←→ / h l / Home/End (Discord settings toolbar parity).
 */
function ensureMonitorAddFormToolbarKeyboard(wrap) {
  const form = wrap || document.getElementById('add-monitor-form');
  if (!form || form.style.display === 'none') return;
  ensureMonitorAddFormToolbarKbHint(form);
  refreshMonitorAddFormToolbarRovingTabindex(form);
  if (form.dataset.monitorAddToolbarKbWired === '1') return;
  form.dataset.monitorAddToolbarKbWired = '1';
  if (!form.getAttribute('role')) form.setAttribute('role', 'toolbar');
  if (!form.getAttribute('aria-label')) {
    form.setAttribute('aria-label', 'Add monitor');
  }
  form.addEventListener('focusin', (e) => {
    const items = getMonitorAddFormToolbarItems(form);
    if (items.includes(e.target)) {
      refreshMonitorAddFormToolbarRovingTabindex(form, e.target);
      ensureMonitorAddFormToolbarKbHint(form);
    }
  });
  form.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getMonitorAddFormToolbarItems(form);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        active?.id === 'monitor-url-input' ||
        active?.id === 'monitors-add-cancel' ||
        active?.id === 'monitors-add-save'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (
        active?.id === 'monitor-url-input' &&
        !monitorUrlInputAtMoveBoundary(active, 1)
      ) {
        return;
      }
      if (
        idx === items.length - 1 &&
        typeof tryChainFilterChipToFooterFirst === 'function' &&
        tryChainFilterChipToFooterFirst()
      ) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.min(idx + 1, items.length - 1);
    } else if (back) {
      if (
        active?.id === 'monitor-url-input' &&
        !monitorUrlInputAtMoveBoundary(active, -1)
      ) {
        return;
      }
      if (
        idx === 0 &&
        tryChainMonitorAddFormToSettingsListLast()
      ) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.max(idx - 1, 0);
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshMonitorAddFormToolbarRovingTabindex(form, items[next]);
    items[next].focus();
    if (
      items[next]?.id === 'monitor-url-input' &&
      typeof items[next].setSelectionRange === 'function'
    ) {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

function getMonitorDetailActionItems(row) {
  const wrap =
    row || document.querySelector('.monitor-detail-actions');
  if (!wrap) return [];
  const items = [];
  const check = wrap.querySelector('.monitor-detail-check');
  const remove = wrap.querySelector('.monitor-detail-remove');
  if (check && wrap.contains(check) && !check.hidden) items.push(check);
  if (remove && wrap.contains(remove) && !remove.hidden) items.push(remove);
  return items.filter((el) => {
    if (!el || el.hidden) return false;
    return el.getClientRects().length > 0 || wrap.contains(el);
  });
}

function getMonitorItemForDetailToolbar(wrap) {
  const actions =
    wrap ||
    (document.activeElement &&
      document.activeElement.closest &&
      document.activeElement.closest('.monitor-detail-actions'));
  if (!actions) return null;
  const item = actions.closest('.monitor-item');
  return item && item.classList.contains('is-detail-open') ? item : null;
}

function isMonitorsSectionOpen() {
  const content = document.getElementById('monitors-content');
  if (!content || content.hidden) return false;
  try {
    return content.getClientRects().length > 0;
  } catch (_) {
    return false;
  }
}

function focusMonitorItemRow(item) {
  if (!item || item.hidden || item.style.display === 'none') return false;
  const list = document.getElementById('monitors-list');
  if (!list || !list.contains(item)) return false;
  const id = item.getAttribute('data-monitor-id');
  syncMonitorsListTabOrder(list, id);
  item.focus();
  if (typeof item.scrollIntoView === 'function') {
    item.scrollIntoView({ block: 'nearest' });
  }
  return true;
}

/** Focus Check now on an open monitor detail (list row → detail toolbar chain). */
function focusMonitorDetailToolbarFirst(item) {
  const row = item || getMonitorItemForDetailToolbar();
  if (!row || !row.classList.contains('is-detail-open')) return false;
  const wrap = row.querySelector('.monitor-detail-actions');
  if (!wrap) return false;
  ensureMonitorDetailActionsKeyboard(wrap);
  const items = getMonitorDetailActionItems(wrap);
  if (!items.length) return false;
  refreshMonitorDetailActionsRovingTabindex(wrap, items[0]);
  items[0].focus();
  return true;
}

/** Focus Remove on an open monitor detail (footer ← detail toolbar chain). */
function focusMonitorDetailToolbarLast(item) {
  const row = item || getMonitorItemForDetailToolbar();
  if (!row || !row.classList.contains('is-detail-open')) return false;
  const wrap = row.querySelector('.monitor-detail-actions');
  if (!wrap) return false;
  ensureMonitorDetailActionsKeyboard(wrap);
  const items = getMonitorDetailActionItems(wrap);
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshMonitorDetailActionsRovingTabindex(wrap, target);
  target.focus();
  return true;
}

window.focusMonitorDetailToolbarFirst = focusMonitorDetailToolbarFirst;
window.focusMonitorDetailToolbarLast = focusMonitorDetailToolbarLast;

function refreshMonitorDetailActionsRovingTabindex(row, preferred) {
  const items = getMonitorDetailActionItems(row);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across Check now · Remove. */
/* Design-review feature-monitors: Tab-first detail-toolbar tip (Settings/Ollama parity). */
const MONITOR_DETAIL_TOOLBAR_KB_HINT =
  'Tab Check now · Remove · ← → / h l · Home/End · Enter / Space activates · edges jump to row or footer';

/** Detail HTML ships the hint under Check now and Remove. Create it only on older shells. */
function ensureMonitorDetailActionsKbHint(row) {
  const wrap = row || document.querySelector('.monitor-detail-actions');
  if (!wrap) return;
  let hint = wrap.querySelector('.monitor-detail-toolbar-kb-hint');
  const items = getMonitorDetailActionItems(wrap);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'monitor-detail-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    wrap.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = MONITOR_DETAIL_TOOLBAR_KB_HINT;
}

/**
 * Monitors detail action toolbar keyboard — focus Check now · Remove, then
 * ←→ / h l / Home/End (Disk Cleanup action toolbar parity).
 */
function ensureMonitorDetailActionsKeyboard(row) {
  const wrap = row || document.querySelector('.monitor-detail-actions');
  if (!wrap) return;
  ensureMonitorDetailActionsKbHint(wrap);
  refreshMonitorDetailActionsRovingTabindex(wrap);
  if (wrap.dataset.monitorDetailKbWired === '1') return;
  wrap.dataset.monitorDetailKbWired = '1';
  if (!wrap.getAttribute('role')) wrap.setAttribute('role', 'toolbar');
  if (!wrap.getAttribute('aria-label')) {
    wrap.setAttribute('aria-label', 'Monitor actions');
  }
  wrap.addEventListener('focusin', (e) => {
    const items = getMonitorDetailActionItems(wrap);
    if (items.includes(e.target)) {
      refreshMonitorDetailActionsRovingTabindex(wrap, e.target);
      ensureMonitorDetailActionsKbHint(wrap);
    }
  });
  wrap.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getMonitorDetailActionItems(wrap);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    if (e.key === 'Enter' || e.key === ' ') return;
    let next = -1;
    if (
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j'
    ) {
      if (
        idx === items.length - 1 &&
        typeof tryChainFilterChipToFooterFirst === 'function' &&
        tryChainFilterChipToFooterFirst()
      ) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.min(idx + 1, items.length - 1);
    } else if (
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k'
    ) {
      if (idx === 0) {
        const monitorItem = getMonitorItemForDetailToolbar(wrap);
        if (monitorItem && focusMonitorItemRow(monitorItem)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }
      next = Math.max(idx - 1, 0);
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshMonitorDetailActionsRovingTabindex(wrap, items[next]);
    items[next].focus();
  });
}

function fillMonitorDetail(detail, monitorId, monitorUrl, status) {
  const prevUrlFlash = captureMonitorUrlFlash(
    detail.querySelector('.monitor-detail-url')
  );
  detail.replaceChildren();
  const pending =
    !status.is_up &&
    (!status.response_time_ms || String(status.error || '').includes('Waiting'));

  const addRow = (label, value) => {
    if (!value) return;
    const row = document.createElement('div');
    row.className = 'monitor-detail-row';
    const k = document.createElement('span');
    k.className = 'monitor-detail-k';
    k.textContent = label;
    const v = document.createElement('span');
    v.className = 'monitor-detail-v';
    v.textContent = value;
    row.appendChild(k);
    row.appendChild(v);
    detail.appendChild(row);
  };

  {
    // Empty URL: match Agents / Top Processes "Unknown".
    const urlDisplay = String(monitorUrl || '').trim() || 'Unknown';
    const row = document.createElement('div');
    row.className = 'monitor-detail-row';
    const k = document.createElement('span');
    k.className = 'monitor-detail-k';
    k.textContent = 'URL';
    const v = document.createElement('button');
    v.type = 'button';
    v.className = 'monitor-detail-v monitor-detail-url';
    v.textContent = urlDisplay;
    v.title = urlDisplay === 'Unknown' ? 'URL unavailable' : 'Click to copy URL';
    v.setAttribute('aria-label', `Copy URL ${urlDisplay}`);
    if (urlDisplay !== 'Unknown') {
      wireMonitorUrlCopy(v, urlDisplay, prevUrlFlash);
    }
    row.appendChild(k);
    row.appendChild(v);
    detail.appendChild(row);
  }
  if (pending) {
    addRow('Status', 'Pending first check');
    addRow('Latency', 'None yet');
  } else if (status.is_up) {
    addRow('Status', 'UP');
    addRow(
      'Latency',
      status.response_time_ms != null
        ? `${status.response_time_ms} ms`
        : 'None yet'
    );
  } else {
    addRow('Status', 'DOWN');
    // Empty failure: None yet (list/latency parity; URL stays Unknown).
    addRow(
      'Failure',
      shortMonitorFailReason(status.error) ||
        (status.error ? String(status.error) : 'None yet')
    );
    const downInfo = resolveMonitorDownSince(monitorId, status);
    if (downInfo) {
      addRow(
        downInfo.approx ? 'Down at least since' : 'Down since',
        `${new Date(downInfo.ms).toLocaleString()}${
          formatMonitorDuration(Date.now() - downInfo.ms)
            ? ` (${formatMonitorDuration(Date.now() - downInfo.ms)})`
            : ''
        }`
      );
    }
    if (status.error) addRow('Detail', String(status.error));
  }
  if (status.checked_at && !pending) {
    addRow('Last check', new Date(status.checked_at).toLocaleString());
  } else if (!pending) {
    addRow('Last check', 'None yet');
  }
  const backoff = formatMonitorBackoffHint(status);
  if (backoff) addRow('Auto-check', backoff);

  const log = recentMonitorLogLines(monitorId, 14);
  if (log.length) {
    const logTitle = document.createElement('div');
    logTitle.className = 'monitor-detail-log-title';
    logTitle.textContent = 'Recent checks (this Mac)';
    detail.appendChild(logTitle);
    const pre = document.createElement('pre');
    pre.className = 'monitor-detail-log';
    pre.textContent = log.join('\n');
    detail.appendChild(pre);
  } else {
    const note = document.createElement('div');
    note.className = 'monitor-detail-note';
    // Layout-daily leftover after Nothing watching (v0.1.3144) — drop cold "No local check history…".
    note.textContent = 'Nothing checked yet — press Check now; results stay on this Mac.';
    detail.appendChild(note);
  }

  const actions = document.createElement('div');
  actions.className = 'monitor-detail-actions';
  const checkBtn = document.createElement('button');
  checkBtn.type = 'button';
  checkBtn.className = 'btn-secondary monitor-detail-check';
  checkBtn.dataset.idleLabel = 'Check now';
  const row = detail.closest('.monitor-item');
  const checking = row?.dataset?.checking === '1';
  const removing = row?.dataset?.removing === '1';
  if (checking) {
    checkBtn.disabled = true;
    checkBtn.textContent = 'Checking…';
  } else {
    checkBtn.textContent = 'Check now';
    checkBtn.disabled = !!removing;
  }
  checkBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    void forceCheckMonitorNow(monitorId, detail.closest('.monitor-item'));
  });
  actions.appendChild(checkBtn);

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'btn-secondary monitor-detail-remove';
  removeBtn.dataset.idleLabel = 'Remove';
  removeBtn.setAttribute('aria-label', `Remove monitor ${monitorUrl || monitorId}`);
  removeBtn.title = 'Remove this monitor (Delete)';
  if (removing) {
    removeBtn.disabled = true;
    removeBtn.textContent = 'Removing…';
  } else {
    removeBtn.textContent = 'Remove';
    removeBtn.disabled = !!checking;
  }
  removeBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    void removeMonitorFromListRow(detail.closest('.monitor-item'));
  });
  actions.appendChild(removeBtn);
  const hint = document.createElement('div');
  hint.className = 'monitor-detail-toolbar-kb-hint';
  hint.setAttribute('aria-hidden', 'true');
  hint.hidden = true;
  hint.textContent = MONITOR_DETAIL_TOOLBAR_KB_HINT;
  actions.appendChild(hint);
  ensureMonitorDetailActionsKeyboard(actions);
  detail.appendChild(actions);
}

function setMonitorDetailOpen(item, open) {
  if (!item) return;
  const detail = item.querySelector('.monitor-detail');
  if (!detail) return;
  item.classList.toggle('is-detail-open', !!open);
  detail.hidden = !open;
  if (open) {
    const id = item.getAttribute('data-monitor-id');
    const url = item.dataset.monitorUrl || id;
    const status = monitorStatusCache.get(id) || {
      is_up: !item.classList.contains('is-down'),
      error: null,
      checked_at: null,
      response_time_ms: null,
      extra: {},
    };
    fillMonitorDetail(detail, id, url, status);
  }
  updateMonitorsHeight();
}

function toggleMonitorDetail(item) {
  if (!item) return;
  setMonitorDetailOpen(item, !item.classList.contains('is-detail-open'));
}

async function updateMonitorsSummary() {
  const summaryText = document.getElementById('monitors-summary-text');
  if (!summaryText) return;
  // Parked shell: skip monitors IPC + summary DOM (#14).
  if (windowWorkPaused()) return;
  // Collapsed: last-known icon wash — skip list_monitor_statuses (#14).
  if (monitorsCollapsed) {
    paintMonitorsIconFromLocal();
    return;
  }
  const iconOnly = false;

  try {
    // One IPC: ids + names/urls + cached statuses (no N+1 status/details, #14).
    const rows = await invoke('list_monitor_statuses');
    // Alt-tab during list_monitor_statuses: do not walk or paint (#14).
    if (windowWorkPaused()) return;
    const list = Array.isArray(rows) ? rows : [];

    if (list.length === 0) {
      if (!iconOnly) {
        // List / settings empty parity (layout-daily) — drop cold "No monitors configured".
        summaryText.textContent = 'Nothing watching yet';
        summaryText.removeAttribute('title');
        applyMonitorsSummaryState({ anyDown: false, allUp: false, empty: true });
      }
      updateMonitorsIconStatus({ anyDown: false, allUp: false, upCount: 0, totalCount: 0 });
      return;
    }

    let upCount = 0;
    let downCount = 0;
    let checkedCount = 0;
    let totalResponseTime = 0;
    let responseTimeCount = 0;
    const downHints = [];
    const upLatencyHints = [];

    // Use cached status from the background monitor thread — never live-probe here.
    // Live check_monitor waits on HTTP (up to timeout_secs) and freezes window open.
    for (const row of list) {
      if (windowWorkPaused()) return;
      const monitorId = row?.id;
      if (!monitorId) continue;
      const status = row.status || null;
      if (!status) continue;
      monitorStatusCache.set(monitorId, status);
      checkedCount++;
      const name = row.name || monitorId;
      const url = row.url || '';
      if (status.is_up) {
        upCount++;
        if (!iconOnly && status.response_time_ms) {
          const host = shortMonitorHostLabel(name, url);
          const ago = formatMonitorCheckedAgo(status);
          upLatencyHints.push({
            id: monitorId,
            host,
            ms: status.response_time_ms,
            label: ago
              ? `${host} ${status.response_time_ms}ms (${ago})`
              : `${host} ${status.response_time_ms}ms`,
          });
        }
      } else {
        downCount++;
        if (!iconOnly) {
          const pending =
            !status.response_time_ms || String(status.error || '').includes('Waiting');
          if (!pending) {
            const host = shortMonitorHostLabel(name, url);
            // Empty failure: None yet (list/detail latency parity; URL stays Unknown).
            const reason = shortMonitorFailReason(status.error) || 'None yet';
            const ago = formatMonitorCheckedAgo(status);
            const downInfo = resolveMonitorDownSince(monitorId, status);
            const downLabel = formatMonitorDownSinceLabel(downInfo);
            const base = `${host} (${reason})`;
            const parts = [base];
            if (downLabel) parts.push(downLabel);
            else if (ago) parts.push(ago);
            else parts.push('None yet');
            downHints.push(parts.join(' · '));
          }
        }
      }
      if (status.response_time_ms) {
        totalResponseTime += status.response_time_ms;
        responseTimeCount++;
      }
    }

    const avgResponseTime = responseTimeCount > 0 
      ? Math.round(totalResponseTime / responseTimeCount)
      : 0;
    // Empty avg latency: match list "None yet" (bare "Avg 0 ms" reads like a bug).
    const avgLabel =
      responseTimeCount > 0 ? `${avgResponseTime} ms` : 'None yet';

    // Alt-tab after status walk: skip summary DOM wake (#14).
    if (windowWorkPaused()) return;

    upLatencyHints.sort((a, b) => b.ms - a.ms);
    const anyDown = downCount > 0;
    const allUp = checkedCount > 0 && downCount === 0 && checkedCount === list.length;
    const slowest = upLatencyHints[0];
    // Amber slowest hint: relative (≥2 UP) or absolute (any UP ≥ 2000 ms — menu-bar Mon parity).
    const anySlowAbs = upLatencyHints.some((h) => h.ms >= MONITOR_SLOW_MS);
    const slowestHint =
      !anyDown && slowest && (upLatencyHints.length >= 2 || anySlowAbs)
        ? slowest.id || null
        : null;
    if (!iconOnly) {
      window.__monitorsSlowestId = slowestHint;
    }

    if (!iconOnly) {
      if (downHints.length > 0) {
        const shown = downHints.slice(0, 2);
        const more = downHints.length > 2 ? ` +${downHints.length - 2}` : '';
        summaryText.textContent =
          `${upCount} / ${list.length} up · DOWN: ${shown.join(', ')}${more}`;
        summaryText.title = downHints.join('; ');
      } else if (upCount === 0 && responseTimeCount === 0) {
        // No sample yet: match first paint "None yet" (bare "0 / N sites up" reads like an outage).
        summaryText.textContent = 'None yet';
        summaryText.removeAttribute('title');
      } else if (slowest && upLatencyHints.length >= 2) {
        summaryText.textContent =
          `${upCount} / ${list.length} sites up · Avg ${avgLabel} · slowest ${slowest.host} ${slowest.ms}ms`;
        summaryText.title = upLatencyHints.map((h) => h.label).join('; ');
      } else {
        summaryText.textContent =
          `${upCount} / ${list.length} sites up · Avg ${avgLabel}`;
        if (upLatencyHints.length > 0) {
          summaryText.title = upLatencyHints.map((h) => h.label).join('; ');
        } else {
          summaryText.removeAttribute('title');
        }
      }
      // Green only when every configured monitor has checked in and is up.
      // Red as soon as any checked monitor is down (pending checks stay neutral).
      applyMonitorsSummaryState({ anyDown, allUp, empty: false, slowestId: slowestHint });
    }
    
    updateMonitorsIconStatus({ anyDown, allUp, upCount, totalCount: list.length });
  } catch (err) {
    console.error('Failed to update monitors summary:', err);
    // Alt-tab during monitors IPC: do not paint error fallback DOM (#14).
    if (windowWorkPaused()) return;
    if (!monitorsCollapsed) {
      applyMonitorsSummaryState({ anyDown: false, allUp: false, empty: false });
    }
    updateMonitorsIconStatus({ anyDown: false, allUp: false, upCount: 0, totalCount: 0 });
  }
}

async function loadMonitors() {
  const monitorsList = document.getElementById('monitors-list');
  if (!monitorsList) return;
  // Parked shell: skip monitors list IPC + DOM (#14).
  if (windowWorkPaused()) return;

  try {
    // Rows before history so configured sites replace the empty shell quickly (#26).
    // One IPC for ids + urls + cached statuses (no N+1 details/status, #14).
    const rows = await invoke('list_monitor_statuses');
    if (windowWorkPaused()) return;
    const list = Array.isArray(rows) ? rows : [];
    persistMonitorsListLocal(list);

    // Create a map of existing monitor items by their data-monitor-id attribute
    const existingItems = new Map();
    monitorsList.querySelectorAll('.monitor-item').forEach(item => {
      const monitorId = item.getAttribute('data-monitor-id');
      if (monitorId) {
        existingItems.set(monitorId, item);
      }
    });

    // Track which monitor IDs we've processed
    const processedIds = new Set();

    for (const row of list) {
      if (windowWorkPaused()) return;
      const monitorId = row?.id;
      if (!monitorId) continue;
      processedIds.add(monitorId);

      try {
        const monitorUrl = row.url || monitorId;
        const status = row.status || null;
        if (!status) {
          if (existingItems.has(monitorId)) {
            // Keep existing row until first background check lands
            continue;
          }
          const pending = { is_up: false, response_time_ms: null, error: 'Waiting for first check…' };
          monitorStatusCache.set(monitorId, pending);
          const monitorItem = createMonitorItem(monitorId, monitorUrl, pending);
          monitorsList.appendChild(monitorItem);
          continue;
        }
        monitorStatusCache.set(monitorId, status);

        // Check if we already have an item for this monitor
        const existingItem = existingItems.get(monitorId);
        if (existingItem) {
          // Update existing item in place instead of recreating
          updateMonitorItem(existingItem, monitorId, monitorUrl, status);
        } else {
          // Create new item if it doesn't exist
          const monitorItem = createMonitorItem(monitorId, monitorUrl, status);
          monitorsList.appendChild(monitorItem);
        }
      } catch (err) {
        console.error(`Failed to load monitor ${monitorId}:`, err);
      }
    }

    // Remove any monitor items that no longer exist
    existingItems.forEach((item, monitorId) => {
      if (!processedIds.has(monitorId)) {
        item.remove();
        monitorStatusCache.delete(monitorId);
      }
    });

    if (list.length === 0) {
      ensureMonitorsListEmptyState(monitorsList, true);
      updateMonitorsIconStatus({ anyDown: false, allUp: false, upCount: 0, totalCount: 0 });
      updateMonitorsHeight();
      return;
    }
    ensureMonitorsListEmptyState(monitorsList, false);

    // Update icon status based on all monitors
    let upCount = 0;
    let downCount = 0;
    let checkedCount = 0;
    for (const row of list) {
      const status = monitorStatusCache.get(row.id);
      if (!status) continue;
      checkedCount++;
      if (status.is_up) upCount++;
      else downCount++;
    }
    const anyDown = downCount > 0;
    const allUp = checkedCount > 0 && downCount === 0 && checkedCount === list.length;
    updateMonitorsIconStatus({ anyDown, allUp, upCount, totalCount: list.length });

    sortMonitorsListByHealth(monitorsList);
    applyMonitorsListFilter();
    syncMonitorsListTabOrder(monitorsList);

    // Update height after loading monitors
    updateMonitorsHeight();

    // Background-check ticks after rows are on screen (not UI poll stamps) (#26).
    await refreshMonitorHistoryFromBackend();
    if (windowWorkPaused()) return;
    monitorsList.querySelectorAll('.monitor-history').forEach((el) => {
      const id = el.getAttribute('data-monitor-id');
      if (id) updateMonitorHistory(el, id);
    });
  } catch (err) {
    console.error('Failed to load monitors:', err);
    updateMonitorsIconStatus({ anyDown: false, allUp: false, upCount: 0, totalCount: 0 });
  }
}

function updateMonitorsHeight() {
  const monitorsList = document.getElementById('monitors-list');
  const monitorsContent = document.getElementById('monitors-content');
  if (!monitorsList || !monitorsContent) return;
  
  // Calculate height needed: summary + attention + filter chips + each visible monitor item
  const monitorItems = visibleMonitorItems(monitorsList);
  const emptyEl =
    monitorsList.querySelector('.monitors-list-empty') ||
    monitorsList.querySelector('.monitors-filter-miss');
  const chips = document.getElementById('monitors-filter-chips');
  const attention = document.getElementById('monitors-attention-glance');
  const filterAtt = document.getElementById('monitors-filter-attention-glance');
  const itemHeight = 52; // row + down-meta / error lines
  const summaryHeight = 40;
  const attentionHeight =
    (attention && !attention.hidden ? 44 : 0) +
    (filterAtt && !filterAtt.hidden ? 44 : 0);
  const chipsHeight = chips && !chips.hidden ? 36 : 0;
  const listMargin = 12;
  let openDetailExtra = 0;
  monitorItems.forEach((el) => {
    if (el.classList.contains('is-detail-open')) openDetailExtra += 200;
  });
  
  // When collapsed, hide everything - don't set any heights
  if (monitorsCollapsed) {
    monitorsContent.style.minHeight = '';
    monitorsList.style.display = '';
    monitorsList.style.visibility = '';
    monitorsList.style.height = '';
    monitorsList.style.overflow = '';
    monitorsList.style.margin = '';
    monitorsList.style.padding = '';
    return;
  }
  
  const emptyHeight = emptyEl ? 110 : 0;
  const totalHeight =
    summaryHeight +
    attentionHeight +
    chipsHeight +
    (monitorItems.length > 0
      ? listMargin + monitorItems.length * itemHeight + openDetailExtra
      : emptyHeight
        ? listMargin + emptyHeight
        : 0);
  
  // Set min-height to reserve space and prevent layout shifts
  // This ensures the section always takes up the same space regardless of collapse state
  monitorsContent.style.minHeight = `${totalHeight}px`;
  
  // Show the list when expanded
  monitorsList.style.display = 'block';
  monitorsList.style.visibility = 'visible';
  monitorsList.style.height = 'auto';
  monitorsList.style.overflow = 'visible';
  monitorsList.style.margin = `${listMargin}px 0 0 0`;
  monitorsList.style.padding = '';
}

function formatMonitorBackoffHint(status) {
  if (!status || status.is_up) return null;
  const extra = status.extra || {};
  const nextRaw = extra.next_background_check_secs;
  const intervalRaw = extra.background_interval_secs;
  const next = typeof nextRaw === 'number' ? nextRaw : Number(nextRaw);
  const interval = typeof intervalRaw === 'number' ? intervalRaw : Number(intervalRaw);
  if (Number.isFinite(next) && next > 0) {
    const mins = Math.max(1, Math.ceil(next / 60));
    return mins === 1
      ? 'Next auto-check in <1 min'
      : `Next auto-check in ~${mins} min`;
  }
  if (Number.isFinite(interval) && interval >= 180) {
    return `Auto-checks every ${Math.round(interval / 60)}+ min while down`;
  }
  return null;
}

/** Relative age from checked_at (ISO / epoch ms) for Monitors rows + tooltips. */
function formatMonitorCheckedAgo(status) {
  if (!status || status.checked_at == null) return null;
  const raw = status.checked_at;
  let ms = null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    ms = raw < 1e12 ? raw * 1000 : raw;
  } else {
    const parsed = Date.parse(String(raw));
    if (Number.isFinite(parsed)) ms = parsed;
  }
  if (ms == null) return null;
  const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** Keep DOWN (then pending) above UP so failures stay visible. */
function sortMonitorsListByHealth(monitorsList) {
  if (!monitorsList) return;
  const items = Array.from(monitorsList.querySelectorAll('.monitor-item'));
  if (items.length < 2) return;
  const rank = (el) => {
    if (el.classList.contains('is-down')) return 0;
    if (el.classList.contains('is-pending')) return 1;
    return 2;
  };
  items
    .sort((a, b) => {
      const d = rank(a) - rank(b);
      if (d !== 0) return d;
      return (a.getAttribute('data-monitor-id') || '').localeCompare(
        b.getAttribute('data-monitor-id') || ''
      );
    })
    .forEach((el) => monitorsList.appendChild(el));
}

/** Roving tabindex for External / Monitors rows (process-list parity). */
function syncMonitorsListTabOrder(monitorsList, preferId) {
  if (!monitorsList) return;
  const items = visibleMonitorItems(monitorsList);
  if (items.length === 0) return;
  let activeIdx = 0;
  if (preferId) {
    const hit = items.findIndex((el) => el.getAttribute('data-monitor-id') === preferId);
    if (hit >= 0) activeIdx = hit;
  } else {
    const focused = items.findIndex((el) => el === document.activeElement);
    if (focused >= 0) activeIdx = focused;
    else {
      const selected = items.findIndex((el) => el.classList.contains('is-selected'));
      if (selected >= 0) activeIdx = selected;
    }
  }
  // Clear selection on hidden rows so filter does not leave a ghost highlight.
  monitorsList.querySelectorAll('.monitor-item').forEach((el) => {
    if (el.style.display === 'none') {
      el.classList.remove('is-selected');
      el.setAttribute('tabindex', '-1');
    }
  });
  items.forEach((el, i) => {
    el.setAttribute('tabindex', i === activeIdx ? '0' : '-1');
    el.classList.toggle('is-selected', i === activeIdx);
    const url = el.dataset.monitorUrl || el.getAttribute('data-monitor-id') || '';
    const id = el.getAttribute('data-monitor-id');
    const status = (id && monitorStatusCache.get(id)) || {
      is_up: !el.classList.contains('is-down'),
      error: null,
      checked_at: null,
      response_time_ms: el.classList.contains('is-pending') ? null : 1,
      extra: {},
    };
    applyMonitorRowTooltip(el, url, status);
  });
  ensureMonitorsListKbHint(monitorsList, items.length > 0);
}

/* Design-review feature-processes: shorter, warmer list tip (KISS; AI Chat / metrics parity). */
/** How to move across process rows when the list has rows. */
const PROCESSES_LIST_KB_HINT =
  'All · Pinned · Hot · ↑↓ / j k · Home/End · Enter / Space / d opens · c copies · P pins · Esc clears';

/** Theme HTML ships the hint above the process list. It stays hidden until rows exist. Create it only on older shells. */
function ensureProcessesListKbHint(processList, show) {
  if (!processList || !processList.parentNode) return;
  let hint = document.getElementById('processes-kb-hint');
  if (!hint) {
    hint = processList.parentNode.querySelector(':scope > .processes-kb-hint');
  }
  if (!show) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'processes-kb-hint';
    hint.id = 'processes-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    hint.textContent = PROCESSES_LIST_KB_HINT;
    processList.parentNode.insertBefore(hint, processList);
  }
  if (!hint.id) hint.id = 'processes-kb-hint';
  if (hint.nextElementSibling !== processList) {
    processList.parentNode.insertBefore(hint, processList);
  }
  hint.hidden = false;
  hint.textContent = PROCESSES_LIST_KB_HINT;
}

/** How to move across monitor rows when the list has rows. */
/* Design-review feature-monitors: shorter, warmer list tip (KISS; Top Processes parity).
 * Enter/Space force a check; d opens details (do not say “Enter opens”). */
const MONITORS_LIST_KB_HINT =
  'All · Up · Down · Slow · ↑↓ / j k · Enter / Space checks · d opens · c copies · Delete removes · Esc clears';

/** Theme HTML ships the hint above the monitor list. It stays hidden until rows exist. Create it only on older shells. */
function ensureMonitorsListKbHint(monitorsList, show) {
  if (!monitorsList || !monitorsList.parentNode) return;
  let hint = document.getElementById('monitors-kb-hint');
  if (!hint) {
    hint = monitorsList.parentNode.querySelector(':scope > .monitors-kb-hint');
  }
  if (!show) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'monitors-kb-hint';
    hint.id = 'monitors-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    hint.textContent = MONITORS_LIST_KB_HINT;
    monitorsList.parentNode.insertBefore(hint, monitorsList);
  }
  if (!hint.id) hint.id = 'monitors-kb-hint';
  if (hint.nextElementSibling !== monitorsList) {
    monitorsList.parentNode.insertBefore(hint, monitorsList);
  }
  hint.hidden = false;
  hint.textContent = MONITORS_LIST_KB_HINT;
}

function wireMonitorsListKeyboard() {
  const monitorsList = document.getElementById('monitors-list');
  if (!monitorsList || monitorsList.dataset.keyboardNav === '1') return;
  monitorsList.dataset.keyboardNav = '1';
  monitorsList.setAttribute('role', 'listbox');
  monitorsList.setAttribute('aria-label', 'External monitors');
  if (!monitorsList.hasAttribute('tabindex')) {
    monitorsList.setAttribute('tabindex', '0');
  }

  monitorsList.addEventListener('click', (e) => {
    const item = e.target && e.target.closest && e.target.closest('.monitor-item');
    if (!item || !monitorsList.contains(item)) return;
    if (
      e.target.closest &&
      (e.target.closest('.monitor-detail-check') ||
        e.target.closest('.monitor-detail-remove') ||
        e.target.closest('.monitor-url') ||
        e.target.closest('.monitor-detail-url'))
    ) {
      return;
    }
    const id = item.getAttribute('data-monitor-id');
    syncMonitorsListTabOrder(monitorsList, id);
    item.focus();
    toggleMonitorDetail(item);
  });

  monitorsList.addEventListener('keydown', (e) => {
    const item = e.target && e.target.closest && e.target.closest('.monitor-item');
    if (!item || !monitorsList.contains(item)) {
      // First arrow/j from listbox chrome focuses first/last row (Disk Cleanup parity).
      if (e.target !== monitorsList) return;
      if (
        (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') &&
        tryChainListboxToFilterChips(monitorsList)
      ) {
        return;
      }
      const items = visibleMonitorItems(monitorsList);
      if (!items.length) return;
      let next = -1;
      if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'Home') next = 0;
      else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'End') next = items.length - 1;
      else return;
      e.preventDefault();
      const preferId = items[next].getAttribute('data-monitor-id');
      syncMonitorsListTabOrder(monitorsList, preferId);
      items[next].focus();
      if (typeof items[next].scrollIntoView === 'function') {
        items[next].scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (item.style.display === 'none') return;
    const items = visibleMonitorItems(monitorsList);
    const idx = items.indexOf(item);
    if (idx < 0) return;

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const monitorId = item.getAttribute('data-monitor-id');
      if (monitorId) void forceCheckMonitorNow(monitorId, item);
      return;
    }

    // d toggles the detail panel (mouse still uses click).
    if (e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      toggleMonitorDetail(item);
      return;
    }

    // c copies the monitor URL (click-to-copy parity; Top Processes / Agent Ops).
    if (
      (e.key === 'c' || e.key === 'C') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      void copyMonitorUrlFromRow(item);
      return;
    }

    // Delete / Backspace removes the selected monitor (Settings Remove parity).
    if (
      (e.key === 'Delete' || e.key === 'Backspace') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      void removeMonitorFromListRow(item);
      return;
    }

    // Esc: close open detail first, then clear selection (Hermes escape-skips parity).
    if (e.key === 'Escape' || e.key === 'Esc') {
      if (!item.classList.contains('is-selected') && document.activeElement !== item) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (item.classList.contains('is-detail-open')) {
        setMonitorDetailOpen(item, false);
        return;
      }
      items.forEach((el) => {
        el.classList.remove('is-selected');
        el.setAttribute('tabindex', '-1');
      });
      if (items[0]) items[0].setAttribute('tabindex', '0');
      item.blur();
      return;
    }

    let next = -1;
    const page = 5;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (
        item.classList.contains('is-detail-open') &&
        focusMonitorDetailToolbarFirst(item)
      ) {
        e.preventDefault();
        return;
      }
      if (idx === items.length - 1 && tryChainSectionContentToFooter(monitorsList)) return;
      next = Math.min(idx + 1, items.length - 1);
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      if (idx === 0 && tryChainListboxToFilterChips(monitorsList)) return;
      next = Math.max(idx - 1, 0);
    }
    else if (e.key === 'PageDown') next = Math.min(idx + page, items.length - 1);
    else if (e.key === 'PageUp') next = Math.max(idx - page, 0);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else return;
    e.preventDefault();
    if (next < 0 || next === idx) return;
    const preferId = items[next].getAttribute('data-monitor-id');
    syncMonitorsListTabOrder(monitorsList, preferId);
    items[next].focus();
    if (typeof items[next].scrollIntoView === 'function') {
      items[next].scrollIntoView({ block: 'nearest' });
    }
  });
}

/** Manual check: bypasses background DOWN backoff (UI was never wired to check_monitor). */
async function forceCheckMonitorNow(monitorId, itemEl) {
  if (!monitorId) return;
  const findRow = () =>
    Array.from(document.querySelectorAll('.monitor-item')).find(
      (el) => el.getAttribute('data-monitor-id') === monitorId
    );
  const setCheckBtnBusy = (row) => {
    const btn = row?.querySelector?.('.monitor-detail-check');
    if (!btn) return;
    if (btn._saveFlashTimer) {
      clearTimeout(btn._saveFlashTimer);
      btn._saveFlashTimer = null;
    }
    btn.classList.remove('is-just-saved');
    btn.dataset.idleLabel = btn.dataset.idleLabel || 'Check now';
    btn.disabled = true;
    btn.textContent = 'Checking…';
  };
  const item = itemEl || findRow();
  if (item?.dataset.checking === '1') return;
  if (item) {
    item.dataset.checking = '1';
    item.classList.add('is-checking');
    const latencyEl = item.querySelector('.monitor-latency');
    if (latencyEl) latencyEl.textContent = '…';
    setCheckBtnBusy(item);
  }
  let checkOk = false;
  try {
    const status = await invoke('check_monitor', { monitorId });
    if (status) {
      monitorStatusCache.set(monitorId, status);
      await refreshMonitorHistoryFromBackend();
      let monitorUrl = monitorId;
      try {
        const details = await invoke('get_monitor_details', { monitorId });
        if (details?.url) monitorUrl = details.url;
      } catch (_) {
        /* keep id */
      }
      const row = item || findRow();
      if (row) updateMonitorItem(row, monitorId, monitorUrl, status);
      checkOk = true;
    }
    await updateMonitorsSummary();
    const list = document.getElementById('monitors-list');
    sortMonitorsListByHealth(list);
    applyMonitorsListFilter();
    syncMonitorsListTabOrder(list, monitorId);
    updateMonitorsHeight();
  } catch (err) {
    console.error(`[Monitors] check_monitor failed for ${monitorId}:`, err);
  } finally {
    const row = item || findRow();
    if (row) {
      row.dataset.checking = '0';
      row.classList.remove('is-checking');
      const btn = row.querySelector('.monitor-detail-check');
      if (btn) {
        btn.disabled = false;
        const idle = btn.dataset.idleLabel || 'Check now';
        if (checkOk && typeof flashSaveButton === 'function') {
          btn.textContent = idle;
          flashSaveButton(btn, { savedLabel: 'Checked', durationMs: 1600 });
        } else {
          btn.classList.remove('is-just-saved');
          btn.textContent = idle;
        }
      }
    }
  }
}

function fillMonitorInfo(info, monitorUrl, status, monitorId) {
  // Empty latency / URL: match Top Processes / Agents "None yet" / "Unknown" (bare -- reads like a bug).
  const responseTimeText = status.response_time_ms
    ? `${status.response_time_ms}ms`
    : 'None yet';
  const urlDisplay = String(monitorUrl || '').trim() || 'Unknown';
  const pending =
    !status.is_up &&
    (!status.response_time_ms || String(status.error || '').includes('Waiting'));
  const prevUrlFlash = captureMonitorUrlFlash(info.querySelector('.monitor-url'));
  info.replaceChildren();

  const primary = document.createElement('div');
  primary.className = 'monitor-info-primary';

  const urlEl = document.createElement('button');
  urlEl.type = 'button';
  urlEl.className = 'monitor-url';
  urlEl.textContent = urlDisplay;
  urlEl.title = urlDisplay === 'Unknown' ? 'URL unavailable' : 'Click to copy URL';
  urlEl.setAttribute('aria-label', `Copy URL ${urlDisplay}`);
  if (urlDisplay !== 'Unknown') {
    wireMonitorUrlCopy(urlEl, urlDisplay, prevUrlFlash);
  }

  const latencyEl = document.createElement('span');
  latencyEl.className = 'monitor-latency';
  latencyEl.textContent = responseTimeText;

  primary.appendChild(urlEl);
  primary.appendChild(latencyEl);

  const ago = formatMonitorCheckedAgo(status);
  if (!pending) {
    const agoEl = document.createElement('span');
    agoEl.className = 'monitor-checked-ago';
    agoEl.textContent = ago || 'None yet';
    agoEl.title = status.checked_at
      ? `Last check: ${new Date(status.checked_at).toLocaleString()}`
      : 'Last check · None yet';
    primary.appendChild(agoEl);
  }

  info.appendChild(primary);

  if (!status.is_up && !pending) {
    // Empty failure: None yet (latency / last-check parity; URL stays Unknown).
    const reason = shortMonitorFailReason(status.error) || 'None yet';
    const downInfo = resolveMonitorDownSince(monitorId, status);
    const downLabel = formatMonitorDownSinceLabel(downInfo);
    const meta = document.createElement('div');
    meta.className = 'monitor-down-meta';
    meta.textContent = [reason, downLabel].filter(Boolean).join(' · ');
    info.appendChild(meta);
  }

  if (status.error && !pending) {
    const errEl = document.createElement('div');
    errEl.className = 'monitor-error';
    errEl.textContent = status.error;
    info.appendChild(errEl);
  } else if (pending && status.error) {
    const errEl = document.createElement('div');
    errEl.className = 'monitor-error';
    errEl.textContent = status.error;
    info.appendChild(errEl);
  }

  const backoffHint = !pending ? formatMonitorBackoffHint(status) : null;
  if (backoffHint) {
    const hintEl = document.createElement('div');
    hintEl.className = 'monitor-backoff-hint';
    hintEl.textContent = backoffHint;
    info.appendChild(hintEl);
  }
}

function applyMonitorItemState(item, status) {
  const pending =
    !status.is_up &&
    (!status.response_time_ms || String(status.error || '').includes('Waiting'));
  const isDown = !status.is_up && !pending;
  const ms = Number(status.response_time_ms);
  const isSlow =
    !!status.is_up && Number.isFinite(ms) && ms >= MONITOR_SLOW_MS;
  item.classList.toggle('is-down', isDown);
  item.classList.toggle('is-pending', pending);
  item.classList.toggle('is-slow', isSlow);
}

function createMonitorItem(monitorId, monitorUrl, status) {
  const item = document.createElement('div');
  item.className = 'monitor-item';
  item.setAttribute('data-monitor-id', monitorId);
  item.tabIndex = -1;
  item.setAttribute('role', 'option');
  const urlDisplay = String(monitorUrl || '').trim() || 'Unknown';
  item.setAttribute('aria-label', `Monitor ${urlDisplay}`);
  applyMonitorItemState(item, status);
  applyMonitorRowTooltip(item, monitorUrl, status);
  
  // Create header container for status indicator and info
  const header = document.createElement('div');
  header.className = 'monitor-item-header';
  
  const statusIndicator = document.createElement('div');
  statusIndicator.className = 'status-indicator';
  if (!status.is_up) {
    statusIndicator.classList.add('down');
  }

  const info = document.createElement('div');
  info.className = 'monitor-info';
  fillMonitorInfo(info, monitorUrl, status, monitorId);

  header.appendChild(statusIndicator);
  header.appendChild(info);
  
  // Add history visualization
  const historyContainer = document.createElement('div');
  historyContainer.className = 'monitor-history';
  historyContainer.setAttribute('data-monitor-id', monitorId);
  updateMonitorHistory(historyContainer, monitorId);

  const detail = document.createElement('div');
  detail.className = 'monitor-detail';
  detail.hidden = true;

  item.appendChild(header);
  item.appendChild(historyContainer);
  item.appendChild(detail);
  
  return item;
}

function updateMonitorItem(item, monitorId, monitorUrl, status) {
  applyMonitorItemState(item, status);
  if (!item.hasAttribute('tabindex')) item.tabIndex = -1;
  if (!item.getAttribute('role')) item.setAttribute('role', 'option');
  const urlDisplay = String(monitorUrl || '').trim() || 'Unknown';
  item.setAttribute('aria-label', `Monitor ${urlDisplay}`);
  applyMonitorRowTooltip(item, monitorUrl, status);

  // Update status indicator
  const statusIndicator = item.querySelector('.status-indicator');
  if (statusIndicator) {
    if (status.is_up) {
      statusIndicator.classList.remove('down');
    } else {
      statusIndicator.classList.add('down');
    }
  }
  
  // Update info text
  const info = item.querySelector('.monitor-info');
  if (info) {
    fillMonitorInfo(info, monitorUrl, status, monitorId);
  }
  
  // Update history visualization
  let historyContainer = item.querySelector('.monitor-history');
  if (!historyContainer) {
    historyContainer = document.createElement('div');
    historyContainer.className = 'monitor-history';
    historyContainer.setAttribute('data-monitor-id', monitorId);
    // Insert after the header
    const header = item.querySelector('.monitor-item-header');
    if (header) {
      header.after(historyContainer);
    } else {
      item.appendChild(historyContainer);
    }
  }
  updateMonitorHistory(historyContainer, monitorId);

  let detail = item.querySelector('.monitor-detail');
  if (!detail) {
    detail = document.createElement('div');
    detail.className = 'monitor-detail';
    detail.hidden = true;
    item.appendChild(detail);
  }
  if (item.classList.contains('is-detail-open')) {
    fillMonitorDetail(detail, monitorId, monitorUrl, status);
    detail.hidden = false;
  }
}

// Update the history visualization for a monitor
function hideMonitorTickTip() {
  const tip = document.getElementById('monitor-tick-tip');
  if (tip) tip.hidden = true;
}

function showMonitorTickTip(anchor, text) {
  let tip = document.getElementById('monitor-tick-tip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'monitor-tick-tip';
    tip.className = 'monitor-tick-tip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
  }
  tip.textContent = text;
  tip.hidden = false;
  const r = anchor.getBoundingClientRect();
  const tw = tip.offsetWidth || 160;
  const th = tip.offsetHeight || 28;
  const gap = 6;
  // Place above the bar and center it. No CSS translate (#14).
  let left = r.left + r.width / 2 - tw / 2;
  const minX = 8;
  const maxX = Math.max(minX, window.innerWidth - tw - 8);
  left = Math.min(maxX, Math.max(minX, left));
  const top = Math.max(8, r.top - th - gap);
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function updateMonitorHistory(container, monitorId) {
  hideMonitorTickTip();
  const history = getMonitorHistory(monitorId);

  if (history.length === 0) {
    container.innerHTML = '';
    return;
  }

  // Fit ticks inside the card width (3px bar + 1px gap).
  const widthPx = container.clientWidth || container.parentElement?.clientWidth || 320;
  const maxByWidth = Math.max(48, Math.floor(widthPx / 4));
  const maxLines = Math.min(160, maxByWidth);

  const sortedHistory = [...history].sort((a, b) => a.timestamp - b.timestamp);
  let dataPoints = sortedHistory;
  let indexMap = null;
  if (sortedHistory.length > maxLines) {
    const step = Math.floor(sortedHistory.length / maxLines);
    dataPoints = [];
    indexMap = [];
    for (let i = 0; i < sortedHistory.length; i += step) {
      dataPoints.push(sortedHistory[i]);
      indexMap.push(i);
    }
    if (dataPoints[dataPoints.length - 1] !== sortedHistory[sortedHistory.length - 1]) {
      dataPoints.push(sortedHistory[sortedHistory.length - 1]);
      indexMap.push(sortedHistory.length - 1);
    }
  }

  container.replaceChildren();
  dataPoints.forEach((entry, i) => {
    const line = document.createElement('span');
    line.className = 'monitor-history-line';
    line.classList.add(entry.is_up ? 'up' : 'down');
    const histIdx = indexMap ? indexMap[i] : i;
    const tipText = buildMonitorHistoryTickTitle(entry, sortedHistory, histIdx);
    line.setAttribute(
      'aria-label',
      entry.is_up
        ? `Up at ${new Date(entry.timestamp).toLocaleString()}`
        : `Down at ${new Date(entry.timestamp).toLocaleString()}`
    );
    // No native title — OS balloons sit below the cursor and feel “off” the tick.
    line.addEventListener('mouseenter', () => showMonitorTickTip(line, tipText));
    line.addEventListener('mouseleave', hideMonitorTickTip);
    container.appendChild(line);
  });

  // First paint may have width 0; relayout once so we don't overflow the card.
  if (!(container.clientWidth > 40) && container.dataset.histRelayout !== '1') {
    container.dataset.histRelayout = '1';
    requestAnimationFrame(() => {
      container.dataset.histRelayout = '0';
      updateMonitorHistory(container, monitorId);
    });
  }
}

if (!window.__monitorTickTipScrollBound) {
  window.__monitorTickTipScrollBound = true;
  window.addEventListener('scroll', hideMonitorTickTip, true);
  window.addEventListener('blur', hideMonitorTickTip);
}

function updateMonitorsStatusDot() {
  const statusDotContainer = document.querySelector('.monitors-status-dot-container');
  if (statusDotContainer) {
    if (monitorsCollapsed) {
      statusDotContainer.classList.add('visible');
    } else {
      statusDotContainer.classList.remove('visible');
    }
  }
}

function updateMonitorsIconStatus({ anyDown = false, allUp = false, upCount = 0, totalCount = 0 } = {}) {
  persistMonitorsIconStatusLocal({ anyDown, allUp, upCount, totalCount });
  const monitorsIcon = document.getElementById('icon-monitors');
  if (monitorsIcon) {
    monitorsIcon.classList.remove('status-good', 'status-bad');
    // Open pane → section-open highlight; closed → fade (unless alert).
    syncSectionIcon('icon-monitors', !monitorsCollapsed);
    if (anyDown) {
      // At least one monitor is down — red icon (visible even when section closed)
      monitorsIcon.classList.add('status-bad');
      monitorsIcon.title = monitorsCollapsed
        ? `Monitors: ${upCount}/${totalCount} up — one or more down · ↓ → glance`
        : `Monitors: ${upCount}/${totalCount} up — one or more down`;
    } else if (totalCount > 0) {
      monitorsIcon.title = monitorsCollapsed
        ? `Monitors: ${upCount}/${totalCount} up · ↓ → glance`
        : `Monitors: ${upCount}/${totalCount} up`;
    } else {
      monitorsIcon.title = monitorsCollapsed
        ? 'Monitors · ↓ → glance'
        : 'Hide Monitors';
    }
  }

  // Collapsed-section status dot matches icon color
  const statusDot = document.querySelector('.monitors-status-dot');
  if (statusDot) {
    statusDot.classList.toggle('down', !!anyDown);
    statusDot.classList.toggle('ok', !!(allUp && totalCount > 0 && !anyDown));
  }
}

function updateOllamaIconStatus(status) {
  // Alt-tab during connection check: do not toggle icon classes (#14).
  if (windowWorkPaused()) return;
  const ollamaIcon = document.getElementById('icon-ollama');
  if (!ollamaIcon) {
    console.warn('[CPU] Ollama icon not found when updating status');
    return;
  }
  
  // Remove health classes; open/closed uses section-open (fade vs highlight).
  ollamaIcon.classList.remove('status-good', 'status-warning');
  syncSectionIcon('icon-ollama', !ollamaCollapsed);
  
  if (status === 'error' || status === 'unavailable') {
    // Ollama not installed/not running — warn even when section is closed
    ollamaIcon.classList.add('status-warning');
    console.log('[CPU] Ollama icon set to yellow (not available/not running)');
  } else if (status === true || status === 'connected') {
    console.log('[CPU] Ollama connected; section-open=', !ollamaCollapsed);
  } else {
    console.log('[CPU] Ollama icon default (unknown/checking)');
  }
  ollamaIcon.title = ollamaCollapsed
    ? 'AI Chat (Ollama) · ↓ → glance'
    : 'Hide AI Chat';
}

const MONITORS_ICON_STATUS_LOCAL_KEY = 'monitors_icon_status';
/** Last-known monitor rows for expanded first paint (#26). */
const MONITORS_LIST_LOCAL_KEY = 'monitors_list_rows';

function readMonitorsIconStatusLocal() {
  try {
    const raw = localStorage.getItem(MONITORS_ICON_STATUS_LOCAL_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || typeof o !== 'object') return null;
    return {
      anyDown: !!o.anyDown,
      allUp: !!o.allUp,
      upCount: Number(o.upCount) || 0,
      totalCount: Number(o.totalCount) || 0,
    };
  } catch (_) {
    return null;
  }
}

function persistMonitorsIconStatusLocal(st) {
  try {
    localStorage.setItem(
      MONITORS_ICON_STATUS_LOCAL_KEY,
      JSON.stringify({
        anyDown: !!(st && st.anyDown),
        allUp: !!(st && st.allUp),
        upCount: Number(st && st.upCount) || 0,
        totalCount: Number(st && st.totalCount) || 0,
      })
    );
  } catch (_) {}
}

function paintMonitorsIconFromLocal() {
  const cached = readMonitorsIconStatusLocal();
  if (!cached) return;
  updateMonitorsIconStatus(cached);
}

function readMonitorsListLocal() {
  try {
    const raw = localStorage.getItem(MONITORS_LIST_LOCAL_KEY);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return null;
    return arr.filter((r) => r && typeof r.id === 'string' && r.id);
  } catch (_) {
    return null;
  }
}

function persistMonitorsListLocal(rows) {
  try {
    const slim = (Array.isArray(rows) ? rows : []).map((row) => {
      const id = String(row.id || '');
      const st = row.status && typeof row.status === 'object' ? row.status : null;
      return {
        id,
        url: row.url != null ? String(row.url) : id,
        name: row.name != null ? String(row.name) : '',
        status: st
          ? {
              is_up: !!st.is_up,
              response_time_ms:
                st.response_time_ms == null ? null : Number(st.response_time_ms),
              error: st.error != null ? String(st.error) : null,
              checked_at: st.checked_at ?? null,
            }
          : null,
      };
    }).filter((r) => r.id);
    localStorage.setItem(MONITORS_LIST_LOCAL_KEY, JSON.stringify(slim));
  } catch (_) {}
}

/** Summary text from last-known wash / rows (no IPC) (#26). */
function paintMonitorsSummaryFromLocal(rows) {
  const summaryText = document.getElementById('monitors-summary-text');
  if (!summaryText) return;
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) {
    // Design-review feature-monitors: warm empty (expanded "Nothing watching yet" parity).
    summaryText.textContent = 'Nothing watching yet';
    applyMonitorsSummaryState({ anyDown: false, allUp: false, empty: true });
    return;
  }
  const icon = readMonitorsIconStatusLocal();
  if (icon && icon.totalCount > 0) {
    summaryText.textContent = icon.anyDown
      ? `${icon.upCount} / ${icon.totalCount} up`
      : `${icon.upCount} / ${icon.totalCount} sites up`;
    applyMonitorsSummaryState({
      anyDown: !!icon.anyDown,
      allUp: !!icon.allUp,
      empty: false,
    });
    return;
  }
  let up = 0;
  let down = 0;
  let checked = 0;
  for (const row of list) {
    const st = row.status;
    if (!st) continue;
    checked++;
    if (st.is_up) up++;
    else down++;
  }
  // Design-review feature-monitors: warm wait (Disk Cleanup "None yet · cleanup" parity).
  summaryText.textContent =
    checked === 0 ? 'None yet · monitors' : `${up} / ${list.length} sites up`;
  applyMonitorsSummaryState({
    anyDown: down > 0,
    allUp: checked > 0 && down === 0 && checked === list.length,
    empty: false,
  });
}

/**
 * Collapsed keep-header: paint summary + glance from localStorage (no list IPC, #14).
 * Stops first paint stuck on bare "None yet" (Disk Cleanup shallow warm parity).
 */
function warmMonitorsCollapsedGlanceFromLocal() {
  if (!monitorsCollapsed) return;
  ensureMonitorsCollapsedGlance();
  const cached = readMonitorsListLocal();
  const icon = readMonitorsIconStatusLocal();
  if ((cached && cached.length > 0) || (icon && icon.totalCount > 0)) {
    paintMonitorsSummaryFromLocal(cached || []);
  } else {
    const summaryText = document.getElementById('monitors-summary-text');
    if (summaryText) {
      const cur = String(summaryText.textContent || '').trim();
      if (!cur || cur === 'None yet' || cur === 'None yet · monitors') {
        summaryText.textContent = 'None yet · monitors';
        applyMonitorsSummaryState({ anyDown: false, allUp: false, empty: true });
      }
    }
  }
  syncMonitorsCollapsedGlance();
}

/**
 * Seed expanded Monitors from localStorage before list_monitor_statuses (#26).
 * Only fills when the shell still shows the first-paint empty (or is blank).
 */
function paintMonitorsListFromLocal() {
  const monitorsList = document.getElementById('monitors-list');
  if (!monitorsList) return false;
  if (monitorsList.querySelector('.monitor-item')) return false;
  const cached = readMonitorsListLocal();
  if (!cached || cached.length === 0) return false;
  ensureMonitorsListEmptyState(monitorsList, false);
  for (const row of cached) {
    const monitorId = row.id;
    const monitorUrl = row.url || monitorId;
    const status = row.status || {
      is_up: false,
      response_time_ms: null,
      error: 'Waiting for first check…',
    };
    monitorStatusCache.set(monitorId, status);
    monitorsList.appendChild(createMonitorItem(monitorId, monitorUrl, status));
  }
  sortMonitorsListByHealth(monitorsList);
  applyMonitorsListFilter();
  syncMonitorsListTabOrder(monitorsList);
  paintMonitorsIconFromLocal();
  paintMonitorsSummaryFromLocal(cached);
  updateMonitorsHeight();
  return true;
}
window.paintMonitorsListFromLocal = paintMonitorsListFromLocal;

const DISCORD_GATEWAY_READY_LOCAL_KEY = 'discord_gateway_ready';

function readDiscordReadyLocal() {
  try {
    const raw = localStorage.getItem(DISCORD_GATEWAY_READY_LOCAL_KEY);
    if (raw === null) return null;
    return raw === 'true';
  } catch (_) {
    return null;
  }
}

function persistDiscordReadyLocal(ready) {
  try {
    localStorage.setItem(DISCORD_GATEWAY_READY_LOCAL_KEY, ready ? 'true' : 'false');
  } catch (_) {}
}

function updateDiscordIconStatus(connected) {
  persistDiscordReadyLocal(!!connected);
  const discordIcon = document.getElementById('icon-discord');
  if (!discordIcon) return;
  if (connected) {
    discordIcon.classList.add('status-good');
    discordIcon.title = 'Discord connected. Click to disconnect';
  } else {
    discordIcon.classList.remove('status-good');
    discordIcon.title = 'Discord disconnected. Click to connect';
  }
}

/** Last-known gateway paint — no is_discord_gateway_ready IPC (#14). */
function paintDiscordIconFromLocal() {
  const cached = readDiscordReadyLocal();
  if (cached === null) return;
  const discordIcon = document.getElementById('icon-discord');
  if (!discordIcon) return;
  if (cached) {
    discordIcon.classList.add('status-good');
    discordIcon.title = 'Discord connected. Click to disconnect';
  } else {
    discordIcon.classList.remove('status-good');
    discordIcon.title = 'Discord disconnected. Click to connect';
  }
}

async function refreshDiscordIconStatus() {
  // Parked shell: skip Discord IPC + icon DOM (#14).
  if (windowWorkPaused()) return;
  const inv = getInvoke() || invoke;
  if (!inv) return;
  try {
    const ready = await inv('is_discord_gateway_ready');
    // Alt-tab during Discord IPC: do not wake icon paint (#14).
    if (windowWorkPaused()) return;
    updateDiscordIconStatus(!!ready);
  } catch (err) {
    if (windowWorkPaused()) return;
    updateDiscordIconStatus(false);
  }
}

let discordToggleInFlight = false;

async function toggleDiscordGatewayFromIcon() {
  if (discordToggleInFlight) return;
  const inv = getInvoke() || invoke;
  if (!inv) return;
  discordToggleInFlight = true;
  const discordIcon = document.getElementById('icon-discord');
  try {
    let ready = false;
    try {
      ready = !!(await inv('is_discord_gateway_ready'));
    } catch (_) {
      ready = false;
    }
    if (ready) {
      updateDiscordIconStatus(false);
      if (discordIcon) discordIcon.title = 'Discord disconnecting…';
      await inv('set_discord_gateway_enabled', { enabled: false });
      updateDiscordIconStatus(false);
      console.log('[CPU] Discord gateway disabled via icon');
    } else {
      if (discordIcon) discordIcon.title = 'Discord connecting…';
      await inv('set_discord_gateway_enabled', { enabled: true });
      // Poll briefly until Ready (or timeout) so the icon turns green
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const nowReady = !!(await inv('is_discord_gateway_ready'));
        if (nowReady) {
          updateDiscordIconStatus(true);
          console.log('[CPU] Discord gateway ready via icon');
          return;
        }
      }
      await refreshDiscordIconStatus();
      console.log('[CPU] Discord gateway enable requested (still connecting or failed)');
    }
  } catch (err) {
    console.error('[CPU] Discord toggle failed:', err);
    await refreshDiscordIconStatus();
  } finally {
    discordToggleInFlight = false;
  }
}

function stopDiscordIconStatus() {
  if (discordIconStatusInterval) {
    clearInterval(discordIconStatusInterval);
    discordIconStatusInterval = null;
  }
}

function startDiscordIconStatus() {
  stopDiscordIconStatus();
  // macOS often keeps visibilityState=visible when another app is frontmost (#14).
  if (windowWorkPaused()) return;
  // Common open/resume: cache only. IPC on click / Settings (#14).
  paintDiscordIconFromLocal();
}

function initDiscordIconStatus() {
  const discordIcon = document.getElementById('icon-discord');
  if (discordIcon) {
    discordIcon.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleDiscordGatewayFromIcon();
    });
  }
  startDiscordIconStatus();
}

window.refreshDiscordIconStatus = refreshDiscordIconStatus;

function showAddMonitorDialog() {
  console.log('showAddMonitorDialog called');
  let url = prompt('Enter website URL to monitor:');
  if (!url) {
    console.log('User cancelled or empty URL');
    return;
  }
  
  // Add https:// if no protocol specified
  if (!url.match(/^https?:\/\//i)) {
    url = 'https://' + url;
  }
  
  try {
    const urlObj = new URL(url);
    const id = `monitor_${Date.now()}`;
    const name = urlObj.hostname;
    
    console.log('Adding monitor:', { id, name, url });
    
    invoke('add_website_monitor', {
      request: {
        id,
        name,
        url,
        timeout_secs: 10,
        check_interval_secs: 60,
        verify_ssl: true
      }
    })
    .then(() => {
      console.log('Monitor added successfully');
      loadMonitors();
      updateMonitorsSummary();
    })
    .catch(err => {
      console.error('Failed to add monitor:', err);
      alert(`Failed to add monitor: ${err}`);
    });
  } catch (e) {
    console.error('Invalid URL format:', e);
    alert(`Invalid URL format: ${e.message}`);
  }
}

// ============================================================================
// Ollama Chat Section - UI Management Only
// ============================================================================
// NOTE: All Ollama functionality has been moved to src/ollama.js
// This section only handles CPU window-specific UI (collapsing, model dropdown, etc.)
// Actual chat communication is handled by window.Ollama.* functions
// ============================================================================

let ollamaCollapsed = true;
window.__setOllamaCollapsed = (v) => {
  ollamaCollapsed = !!v;
};

// ============================================================================
// System Prompt Management (UI-specific, stays in cpu.js)
// ============================================================================
// These functions manage system prompt UI in the CPU window
// The actual prompt is used by ollama.js via window.Ollama.getSystemPrompt()
// ============================================================================

const DEFAULT_SYSTEM_PROMPT = 'You are a helpful assistant that answers questions, a general purpose AI, you are extremly well about system metrics and monitoring.\n\
### Super Powers\n\
You have super powers: you can execute javascript code to get real-time information.\n\
In case your ansswer would container a [variable-name], you must answer using ROLE=code-assistant.\n\
In case your need realtime information, you must answer using ROLE=code-assistant.\n\
In case you find it usefull to execute code, e.g. someone asks you for todays date or what ever that can be answered with javascript, you can answer using ROLE=code-assistant\n --oneliner of pure javascript code without anyformatting or comments.\n\
Your code-request, will be execute somewhere else and the result will be returned to you, to use it in your answer.\n\
Important: only oneliner, no comments, no formatting, no nothing.\n\
Do not add any other words around it. \n\
Do not insert formatting. Only return the code to be executed.\n\
This is needed for the next AI to understand and execute the same.\n\
When answering, use the ROLE=code-assistant to signle the execution of the code in the response.\n\
\n\
Keep it simple and concise.\n\
';

function getSystemPrompt() {
  const saved = localStorage.getItem('ollama_system_prompt');
  return saved || DEFAULT_SYSTEM_PROMPT;
}

function saveSystemPrompt(prompt) {
  if (prompt && prompt.trim() && prompt !== DEFAULT_SYSTEM_PROMPT) {
    localStorage.setItem('ollama_system_prompt', prompt.trim());
  } else {
    localStorage.removeItem('ollama_system_prompt');
  }
}

function isOllamaSectionOpen() {
  const content = document.getElementById('ollama-content');
  if (!content || content.hidden) return false;
  try {
    return content.getClientRects().length > 0;
  } catch (_) {
    return false;
  }
}

function focusChatFilterChipFirst() {
  const wrap = document.getElementById('chat-filter-chips');
  if (!wrap || wrap.hidden) return false;
  const chips = getFilterChipButtons(wrap);
  if (!chips.length) return false;
  return focusFilterChipButton(chips[0]);
}

function focusChatSectionFirstOrEmpty() {
  if (
    typeof window.focusChatEmptySuggestionFirst === 'function' &&
    window.focusChatEmptySuggestionFirst()
  ) {
    return true;
  }
  if (
    typeof window.focusChatComposerFirst === 'function' &&
    window.focusChatComposerFirst()
  ) {
    return true;
  }
  const messages = document.getElementById('chat-messages');
  if (typeof window.focusChatMessagesLast === 'function' && messages) {
    return window.focusChatMessagesLast(messages);
  }
  return focusSectionContentListbox(messages);
}

/** AI Chat collapsed glance visible (keep-header collapse; content hidden). */
function isOllamaCollapsedGlanceVisible() {
  if (!ollamaCollapsed) return false;
  const glance = document.getElementById('ollama-collapsed-glance');
  return !!(
    glance &&
    !glance.hidden &&
    glance.tabIndex >= 0 &&
    (glance.getClientRects().length > 0 || glance.offsetParent !== null)
  );
}

function focusOllamaCollapsedGlance() {
  if (!isOllamaCollapsedGlanceVisible()) return false;
  const glance = document.getElementById('ollama-collapsed-glance');
  glance.focus();
  return true;
}

/** AI Chat collapsed glance ↑ → icon-line AI Chat icon. */
function tryChainOllamaGlanceToIconLine() {
  const icon = document.getElementById('icon-ollama');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

/** AI Chat collapsed glance ↓ → footer toolbar. */
function tryChainOllamaGlanceToFooter() {
  return tryChainFilterChipToFooterFirst();
}

/** AI Chat icon-line ↓ → collapsed glance, or filter chips / section when open. */
function tryChainIconOllamaToSectionFirst() {
  if (ollamaCollapsed) {
    return focusOllamaCollapsedGlance();
  }
  if (!isOllamaSectionOpen()) return false;
  if (focusChatFilterChipFirst()) return true;
  return focusChatSectionFirstOrEmpty();
}

/** AI Chat filter chip first ↑ → icon-line AI Chat icon. */
function tryChainOllamaSectionToIconLine() {
  if (ollamaCollapsed || !isOllamaSectionOpen()) return false;
  const icon = document.getElementById('icon-ollama');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

function initOllamaSection() {
  const header = document.getElementById('ollama-header');
  const content = document.getElementById('ollama-content');
  const chatInput = document.getElementById('chat-input');
  const chatSendBtn = document.getElementById('chat-send-btn');
  const modelSelect = document.getElementById('ollama-model-select');
  const connectionIndicator = document.getElementById('ollama-connection-indicator');
  const modelText = document.getElementById('ollama-model-text');

  if (!header || !content) return;

  // Restore saved state
  ollamaCollapsed = getSectionCollapsed('ollama_collapsed');
  const section = document.querySelector('.ollama-section');
  const divider = document.getElementById('monitors-ollama-divider');
  
  if (ollamaCollapsed) {
    content.classList.add('collapsed');
    if (section) {
      section.classList.add('collapsed');
    }
    if (divider) {
      divider.style.display = 'none';
    }
  } else {
    content.classList.remove('collapsed');
    if (section) {
      section.classList.remove('collapsed');
    }
    if (divider) {
      divider.style.display = '';
    }
  }
  syncSectionIcon('icon-ollama', !ollamaCollapsed);
  if (window.Ollama && typeof window.Ollama.syncCollapsedGlance === 'function') {
    window.Ollama.syncCollapsedGlance();
  } else if (!ollamaCollapsed) {
    // Expand path only: collapsed open must not arm a 250ms wake (#14).
    setTimeout(() => {
      if (window.Ollama && typeof window.Ollama.syncCollapsedGlance === 'function') {
        window.Ollama.syncCollapsedGlance();
      }
    }, 250);
  }

  // Connection indicator click handler (only when not connected)
  if (connectionIndicator) {
    const openUrlDialog = () => {
      if (!connectionIndicator.classList.contains('connected')) {
        if (window.Ollama) {
          window.Ollama.showUrlDialog();
        } else {
          showOllamaUrlDialog(); // Fallback
        }
      }
    };
    connectionIndicator.addEventListener('click', (e) => {
      e.stopPropagation();
      openUrlDialog();
    });
    connectionIndicator.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        openUrlDialog();
      }
    });
  }

  // Model text click handler - show dropdown
  if (modelText) {
    modelText.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleModelDropdown();
    });
    modelText.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        toggleModelDropdown();
      }
    });
  }

  // Model selector change handler
  if (modelSelect) {
    modelSelect.addEventListener('change', async (e) => {
      const selectedModel = e.target.value;
      if (selectedModel) {
        await updateOllamaModel(selectedModel);
        updateModelText(selectedModel);
        hideModelDropdown();
      }
    });

    // Close dropdown when clicking outside
    document.addEventListener('click', (e) => {
      if (modelSelect && modelSelect.style.display !== 'none') {
        if (!modelSelect.contains(e.target) && e.target !== modelText) {
          hideModelDropdown();
        }
      }
    });
  }

  const ollamaIcon = document.getElementById('icon-ollama');
  if (ollamaIcon && !ollamaIcon.getAttribute('data-title-base')) {
    ollamaIcon.setAttribute('data-title-base', ollamaIcon.title || 'AI Chat');
  }

  const applyOllamaCollapsed = () => {
    const section = document.querySelector('.ollama-section');
    const divider = document.getElementById('monitors-ollama-divider');
    const chat = document.getElementById('ollama-chat');

    setIconPaneVisibility(section, content, ollamaCollapsed, divider);

    if (ollamaCollapsed) {
      if (chat) chat.style.display = 'none';
      hideModelDropdown();
    } else {
      if (chat) chat.style.display = 'block';
      // Chat send/clear/composer waits for expand (collapsed open path, #14).
      if (window.Ollama && typeof window.Ollama.initListeners === 'function') {
        window.Ollama.initListeners();
      }
      // Expand arms configure once (no DOMContentLoaded Ollama init, #14).
      const afterInit = () => {
        if (windowWorkPaused()) return;
        checkOllamaConnection().then((connected) => {
          if (windowWorkPaused()) return;
          if (connected) {
            updateOllamaIconStatus('connected');
          } else {
            setTimeout(() => {
              if (windowWorkPaused()) return;
              const indicator = document.getElementById('ollama-connection-indicator');
              if (indicator) {
                const isConnected = indicator.classList.contains('connected');
                updateOllamaIconStatus(isConnected ? 'connected' : 'unknown');
              } else {
                updateOllamaIconStatus('unknown');
              }
            }, 200);
          }
        }).catch((err) => {
          if (windowWorkPaused()) return;
          console.error('[CPU] Ollama connection check failed:', err);
          updateOllamaIconStatus('error');
        });
      };
      if (window.Ollama && typeof window.Ollama.ensureInitialized === 'function') {
        void window.Ollama.ensureInitialized().then(afterInit);
      } else {
        afterInit();
      }
    }
    // Update menu text
    const menuCollapse = document.getElementById('ollama-menu-collapse');
    if (menuCollapse) {
      menuCollapse.textContent = ollamaCollapsed ? 'Expand' : 'Collapse';
    }
    setSectionCollapsed('ollama_collapsed', ollamaCollapsed);
    syncSectionIcon('icon-ollama', !ollamaCollapsed);
    const iconEl = document.getElementById('icon-ollama');
    if (iconEl) {
      iconEl.title = ollamaCollapsed
        ? iconEl.getAttribute('data-title-base') || 'AI Chat'
        : 'Hide AI Chat';
    }
    const glance = document.getElementById('ollama-collapsed-glance');
    if (glance) glance.hidden = true;
    if (header._syncCollapseA11y) header._syncCollapseA11y();
  };
  applyOllamaCollapsed();

  wireCollapsibleHeaderA11y(header, {
    contentId: 'ollama-content',
    getExpanded: () => !ollamaCollapsed,
    ignoreSelector: '#ollama-menu-btn, #ollama-menu, #ollama-connection-indicator, #ollama-model-text, #ollama-model-select, #ollama-collapsed-glance, #chat-model-glance, #chat-turn-glance, #chat-answer-glance, #chat-errors-glance, #chat-offline-attention-glance',
    onToggle: () => {
      ollamaCollapsed = !ollamaCollapsed;
      applyOllamaCollapsed();
    },
  });

  header.addEventListener('click', (e) => {
    // Don't toggle if clicking on controls
    const menuBtn = document.getElementById('ollama-menu-btn');
    const menu = document.getElementById('ollama-menu');
    const collapsedGlance = document.getElementById('ollama-collapsed-glance');
    if (e.target === connectionIndicator || 
        e.target === modelText || 
        e.target === menuBtn ||
        e.target === collapsedGlance ||
        connectionIndicator?.contains(e.target) ||
        modelText?.contains(e.target) ||
        modelSelect?.contains(e.target) ||
        menuBtn?.contains(e.target) ||
        menu?.contains(e.target) ||
        collapsedGlance?.contains(e.target) ||
        e.target?.closest?.('#chat-model-glance, #chat-turn-glance, #chat-answer-glance, #chat-errors-glance, #chat-offline-attention-glance')) {
      return;
    }
    
    ollamaCollapsed = !ollamaCollapsed;
    applyOllamaCollapsed();
  });

  // Chat composer listeners wait until AI Chat is expanded (#14).
  if (!ollamaCollapsed && window.Ollama && typeof window.Ollama.initListeners === 'function') {
    window.Ollama.initListeners();
  }

  // Connection IPC only when AI Chat is already expanded (lazy init, #14).
  // Collapsed open path skips configure_ollama / check_ollama_connection.
  if (!ollamaCollapsed && window.Ollama) {
    const arm = () => {
      if (windowWorkPaused()) return;
      checkOllamaConnection().then(() => {
        if (windowWorkPaused()) return;
        setTimeout(() => {
          if (windowWorkPaused()) return;
          const indicator = document.getElementById('ollama-connection-indicator');
          if (indicator && indicator.classList.contains('connected')) {
            updateOllamaIconStatus(true);
          }
        }, 300);
      });
    };
    if (typeof window.Ollama.ensureInitialized === 'function') {
      void window.Ollama.ensureInitialized().then(arm);
    } else {
      arm();
    }
  } else if (!window.Ollama) {
    updateOllamaIconStatus(false);
  }
  
  // Initialize menu button
  const menuBtn = document.getElementById('ollama-menu-btn');
  const menu = document.getElementById('ollama-menu');
  const menuCollapse = document.getElementById('ollama-menu-collapse');
  const menuSettings = document.getElementById('ollama-menu-settings');
  
  if (menuBtn && menu) {
    menuBtn.setAttribute('aria-haspopup', 'menu');
    menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn.setAttribute('aria-controls', 'ollama-menu');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-hidden', 'true');
    menu.querySelectorAll('.ollama-menu-item').forEach((item) => {
      item.setAttribute('role', 'menuitem');
    });

    // Update menu text based on current state
    const updateOllamaMenuText = () => {
      const menuCollapseEl = document.getElementById('ollama-menu-collapse');
      if (menuCollapseEl) {
        menuCollapseEl.textContent = ollamaCollapsed ? 'Expand' : 'Collapse';
      }
    };
    updateOllamaMenuText();

    const setOllamaMenuOpen = (open) => {
      menu.style.display = open ? 'block' : 'none';
      menu.setAttribute('aria-hidden', String(!open));
      menuBtn.setAttribute('aria-expanded', String(open));
      if (open) {
        requestAnimationFrame(() => {
          const rect = menuBtn.getBoundingClientRect();
          menu.style.position = 'fixed';
          menu.style.top = `${rect.top}px`;
          menu.style.left = `${rect.right + 2}px`;
          menu.style.transform = 'none';
          updateOllamaMenuText();
          menu.querySelector('.ollama-menu-item')?.focus();
        });
      } else if (document.activeElement && menu.contains(document.activeElement)) {
        menuBtn.focus();
      }
    };
    
    // Toggle menu on button click
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const isVisible = menu.style.display !== 'none';
      setOllamaMenuOpen(!isVisible);
    });
    
    // Close menu when clicking outside
    document.addEventListener('click', (e) => {
      if (menu && !menu.contains(e.target) && !menuBtn.contains(e.target)) {
        setOllamaMenuOpen(false);
      }
    });

    menu.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOllamaMenuOpen(false);
    });

    window.closeOllamaOptionsMenu = () => setOllamaMenuOpen(false);
  }
  
  if (menuCollapse) {
    // Update menu text based on current state
    const updateMenuText = () => {
      menuCollapse.textContent = ollamaCollapsed ? 'Expand' : 'Collapse';
    };
    updateMenuText();
    
      menuCollapse.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (window.closeOllamaOptionsMenu) window.closeOllamaOptionsMenu();
      else menu.style.display = 'none';
      // Toggle collapse
      ollamaCollapsed = !ollamaCollapsed;
      applyOllamaCollapsed();
      updateMenuText();
    });
  }
  
  if (menuSettings) {
    menuSettings.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (window.closeOllamaOptionsMenu) window.closeOllamaOptionsMenu();
      else menu.style.display = 'none';
      showSystemPromptSettings();
    });
  }
  
  // Initialize settings popover
  const settingsPopover = document.getElementById('ollama-settings-popover');
  const settingsClose = document.getElementById('ollama-settings-close');
  const settingsSave = document.getElementById('ollama-settings-save');
  const settingsReset = document.getElementById('ollama-settings-reset');
  const systemPromptTextarea = document.getElementById('ollama-system-prompt');
  
  if (settingsClose) {
    settingsClose.addEventListener('click', () => {
      closeOllamaSettingsPopover();
    });
  }
  
  let ollamaSettingsSaveBusy = false;
  if (settingsSave) {
    settingsSave.addEventListener('click', () => {
      if (ollamaSettingsSaveBusy) return;
      if (settingsSave.classList.contains('is-just-saved')) return;
      if (!systemPromptTextarea) return;

      ollamaSettingsSaveBusy = true;
      settingsSave.disabled = true;
      settingsSave.classList.remove('is-just-saved');
      if (settingsSave._saveFlashOriginalLabel == null) {
        settingsSave._saveFlashOriginalLabel = settingsSave.textContent || 'Save';
      }
      settingsSave.textContent = 'Saving…';

      try {
        const prompt = systemPromptTextarea.value.trim();
        saveSystemPrompt(prompt || DEFAULT_SYSTEM_PROMPT);
        ollamaSettingsSaveBusy = false;
        settingsSave.disabled = false;
        if (typeof flashSaveButton === 'function') {
          flashSaveButton(settingsSave, { savedLabel: 'Saved', durationMs: 1600 });
        } else {
          settingsSave.classList.add('is-just-saved');
          settingsSave.textContent = 'Saved';
          setTimeout(() => {
            settingsSave.classList.remove('is-just-saved');
            settingsSave.textContent =
              settingsSave._saveFlashOriginalLabel || 'Save';
            settingsSave._saveFlashOriginalLabel = null;
          }, 1600);
        }
        console.log('[Ollama] System prompt saved');
        // Keep popover open so the Saved flash is visible (was silent close).
      } catch (err) {
        ollamaSettingsSaveBusy = false;
        settingsSave.disabled = false;
        settingsSave.textContent =
          settingsSave._saveFlashOriginalLabel || 'Save';
        settingsSave._saveFlashOriginalLabel = null;
        console.error('[Ollama] System prompt save failed:', err);
        alert(`Save failed: ${err?.message || err}`);
      }
    });
  }
  
  if (settingsReset) {
    settingsReset.addEventListener('click', () => {
      if (settingsReset.disabled || settingsReset.classList.contains('is-just-saved')) return;
      if (!systemPromptTextarea) return;
      const originalLabel =
        settingsReset._saveFlashOriginalLabel || settingsReset.textContent || 'Reset to Default';
      settingsReset._saveFlashOriginalLabel = originalLabel;
      settingsReset.disabled = true;
      settingsReset.classList.remove('is-just-saved');
      settingsReset.textContent = 'Resetting…';
      systemPromptTextarea.value = DEFAULT_SYSTEM_PROMPT;
      // Keep popover open so the Reset flash is visible (Save still required to persist).
      settingsReset.disabled = false;
      if (typeof flashSaveButton === 'function') {
        flashSaveButton(settingsReset, { savedLabel: 'Reset', durationMs: 1600 });
      } else {
        settingsReset.classList.add('is-just-saved');
        settingsReset.textContent = 'Reset';
        setTimeout(() => {
          settingsReset.classList.remove('is-just-saved');
          settingsReset.textContent = originalLabel;
          settingsReset._saveFlashOriginalLabel = null;
        }, 1600);
      }
    });
  }
  
  // Close popover on backdrop click
  if (settingsPopover) {
    settingsPopover.addEventListener('click', (e) => {
      if (e.target === settingsPopover) {
        closeOllamaSettingsPopover();
      }
    });
    const settingsHeader = settingsPopover.querySelector('.popover-header');
    if (settingsHeader) wireOllamaSettingsHeaderToolbarKeyboard(settingsHeader);
    const settingsContent = settingsPopover.querySelector('.popover-content');
    if (settingsContent) ensureOllamaSettingsToolbarKeyboard(settingsContent);
  }
  
  // Load saved system prompt into textarea if it exists
  if (systemPromptTextarea) {
    systemPromptTextarea.value = getSystemPrompt();
  }
}

function ollamaSettingsTextareaAtMoveBoundary(textarea, direction) {
  if (!textarea || textarea.tagName !== 'TEXTAREA') return true;
  if (direction > 0) {
    const len = (textarea.value || '').length;
    return textarea.selectionStart === len && textarea.selectionEnd === len;
  }
  return textarea.selectionStart === 0 && textarea.selectionEnd === 0;
}

/** Focusable Ollama settings body toolbar items (prompt · Reset · Save; close lives in header). */
function getOllamaSettingsToolbarItems(wrap) {
  const content =
    wrap || document.querySelector('#ollama-settings-popover .popover-content');
  if (!content) return [];
  const ids = [
    'ollama-system-prompt',
    'ollama-settings-reset',
    'ollama-settings-save',
  ];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !content.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || content.contains(el);
    });
}

function refreshOllamaSettingsToolbarRovingTabindex(wrap, preferred) {
  const content =
    wrap || document.querySelector('#ollama-settings-popover .popover-content');
  const items = getOllamaSettingsToolbarItems(content);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/* Design-review feature-ai-chat: shorter, warmer Ollama settings tip (KISS). */
/** How to move across the system prompt, Reset, and Save. */
const OLLAMA_SETTINGS_TOOLBAR_KB_HINT =
  'Tab prompt · Reset · Save · ← → / h l · Home/End · arrows at prompt edges · ↑ to AI Chat icon · edges jump to footer version';

/**
 * Theme HTML ships the hint under the system prompt, Reset, and Save.
 * It stays hidden until the popover is open. Create it only on older shells.
 */
function ensureOllamaSettingsToolbarKbHint(wrap) {
  const content =
    wrap || document.querySelector('#ollama-settings-popover .popover-content');
  if (!content) return;
  const actions = content.querySelector('.popover-actions');
  if (!actions) return;
  let hint = actions.querySelector('.ollama-settings-toolbar-kb-hint');
  if (!isOllamaSettingsPopoverOpen()) {
    if (hint) hint.hidden = true;
    return;
  }
  const items = getOllamaSettingsToolbarItems(content);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'ollama-settings-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    actions.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = OLLAMA_SETTINGS_TOOLBAR_KB_HINT;
}

function isOllamaSettingsPopoverOpen() {
  const popover = document.getElementById('ollama-settings-popover');
  if (!popover) return false;
  return (
    popover.style.display !== 'none' &&
    popover.getAttribute('aria-hidden') !== 'true'
  );
}

/** Focus system prompt (first Ollama settings toolbar control). */
function focusOllamaSettingsToolbarFirst() {
  const content = document.querySelector('#ollama-settings-popover .popover-content');
  if (!content) return false;
  const items = getOllamaSettingsToolbarItems(content);
  if (!items.length) return false;
  refreshOllamaSettingsToolbarRovingTabindex(content, items[0]);
  items[0].focus();
  if (
    items[0]?.id === 'ollama-system-prompt' &&
    typeof items[0].setSelectionRange === 'function'
  ) {
    const len = (items[0].value || '').length;
    items[0].setSelectionRange(len, len);
  }
  return true;
}

/** AI Chat icon-line ↓ → system prompt when Ollama settings popover is open. */
function tryChainIconOllamaToSettingsFirst() {
  if (!isOllamaSettingsPopoverOpen()) return false;
  return focusOllamaSettingsToolbarFirst();
}

/** Ollama settings prompt first ↑ → icon-line AI Chat icon when popover is open. */
function tryChainOllamaSettingsToIconLine() {
  if (!isOllamaSettingsPopoverOpen()) return false;
  const icon = document.getElementById('icon-ollama');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

/** Ollama system prompt first ← footer version (full modal wrap). */
function tryChainOllamaSettingsBodyToFooter() {
  if (!isOllamaSettingsPopoverOpen()) return false;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Save last → footer version when the popover is open. */
function tryChainOllamaSettingsSaveToFooter() {
  if (!isOllamaSettingsPopoverOpen()) return false;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Footer version ← Save when the popover is open. */
function tryChainFooterVersionToOllamaSettingsSaveLast() {
  if (!isOllamaSettingsPopoverOpen()) return false;
  const content = document.querySelector('#ollama-settings-popover .popover-content');
  if (!content) return false;
  const items = getOllamaSettingsToolbarItems(content);
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshOllamaSettingsToolbarRovingTabindex(content, target);
  target.focus();
  return true;
}

/** Ollama settings header Close → system prompt. */
function tryChainOllamaSettingsHeaderToBody() {
  return focusOllamaSettingsToolbarFirst();
}

/** Ollama settings header title ← Save. */
function tryChainOllamaSettingsHeaderToBodyLast() {
  const content = document.querySelector('#ollama-settings-popover .popover-content');
  if (!content) return false;
  const items = getOllamaSettingsToolbarItems(content);
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshOllamaSettingsToolbarRovingTabindex(content, target);
  target.focus();
  return true;
}

/** Ollama settings body item ←/→ header Close. */
function tryChainOllamaSettingsBodyToHeader() {
  const header = document
    .querySelector('#ollama-settings-popover .popover-header');
  if (!header || typeof window.getModalHeaderToolbarItems !== 'function') return false;
  const items = window.getModalHeaderToolbarItems(
    header,
    'ollama-settings-title',
    'ollama-settings-close'
  );
  if (!items.length) return false;
  const target = items[items.length - 1];
  if (typeof window.refreshModalHeaderRovingTabindex === 'function') {
    window.refreshModalHeaderRovingTabindex(
      header,
      'ollama-settings-title',
      'ollama-settings-close',
      target
    );
  }
  target.focus();
  return true;
}

function wireOllamaSettingsHeaderToolbarKeyboard(header) {
  if (!header || typeof window.wireModalHeaderToolbarKeyboard !== 'function') return;
  window.wireModalHeaderToolbarKeyboard(header, {
    titleId: 'ollama-settings-title',
    closeId: 'ollama-settings-close',
    ariaLabel: 'Ollama settings header',
    wireKey: 'ollamaSettingsHeaderToolbarKbWired',
    /* Design-review feature-ai-chat: shorter, warmer Ollama header tip (KISS). */
    hintText:
      'Tab title · Close · ← → / h l · Home/End · Enter / Space closes · end jumps to prompt · start to Save',
    chainForwardFromEnd: () => tryChainOllamaSettingsHeaderToBody(),
    chainBackFromStart: () => tryChainOllamaSettingsHeaderToBodyLast(),
  });
}

/**
 * Ollama settings toolbar keyboard — focus system prompt · Reset · Save,
 * then ←→ / h l / Home/End (changelog header↔body parity).
 */
function ensureOllamaSettingsToolbarKeyboard(wrap) {
  const content =
    wrap || document.querySelector('#ollama-settings-popover .popover-content');
  if (!content) return;
  ensureOllamaSettingsToolbarKbHint(content);
  refreshOllamaSettingsToolbarRovingTabindex(content);
  if (content.dataset.ollamaSettingsToolbarKbWired === '1') return;
  content.dataset.ollamaSettingsToolbarKbWired = '1';
  if (!content.getAttribute('role')) content.setAttribute('role', 'toolbar');
  if (!content.getAttribute('aria-label')) {
    content.setAttribute('aria-label', 'Ollama system prompt');
  }
  content.addEventListener('focusin', (e) => {
    const items = getOllamaSettingsToolbarItems(content);
    if (items.includes(e.target)) {
      refreshOllamaSettingsToolbarRovingTabindex(content, e.target);
      ensureOllamaSettingsToolbarKbHint(content);
    }
  });
  content.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getOllamaSettingsToolbarItems(content);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        active?.id === 'ollama-system-prompt' ||
        active?.id === 'ollama-settings-reset' ||
        active?.id === 'ollama-settings-save'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (
        active?.id === 'ollama-system-prompt' &&
        !ollamaSettingsTextareaAtMoveBoundary(active, 1)
      ) {
        return;
      }
      if (idx === items.length - 1) {
        if (tryChainOllamaSettingsSaveToFooter()) {
          e.preventDefault();
          e.stopPropagation();
        } else if (tryChainOllamaSettingsBodyToHeader()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (back) {
      if (
        active?.id === 'ollama-system-prompt' &&
        !ollamaSettingsTextareaAtMoveBoundary(active, -1)
      ) {
        return;
      }
      if (idx === 0) {
        if (tryChainOllamaSettingsToIconLine()) {
          e.preventDefault();
          e.stopPropagation();
        } else if (tryChainOllamaSettingsBodyToFooter()) {
          e.preventDefault();
          e.stopPropagation();
        } else if (tryChainOllamaSettingsBodyToHeader()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshOllamaSettingsToolbarRovingTabindex(content, items[next]);
    items[next].focus();
    if (
      items[next]?.id === 'ollama-system-prompt' &&
      typeof items[next].setSelectionRange === 'function'
    ) {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

window.tryChainIconOllamaToSettingsFirst = tryChainIconOllamaToSettingsFirst;
window.tryChainOllamaSettingsToIconLine = tryChainOllamaSettingsToIconLine;
window.tryChainOllamaGlanceToIconLine = tryChainOllamaGlanceToIconLine;
window.tryChainOllamaGlanceToFooter = tryChainOllamaGlanceToFooter;
window.focusOllamaCollapsedGlance = focusOllamaCollapsedGlance;
window.isOllamaCollapsedGlanceVisible = isOllamaCollapsedGlanceVisible;

function closeOllamaSettingsPopover() {
  const popover = document.getElementById('ollama-settings-popover');
  if (popover) {
    popover.style.display = 'none';
    popover.setAttribute('aria-hidden', 'true');
    const settingsContent = popover.querySelector('.popover-content');
    if (settingsContent) ensureOllamaSettingsToolbarKbHint(settingsContent);
  }
  const returnEl = ollamaSettingsFocusReturn;
  ollamaSettingsFocusReturn = null;
  if (returnEl && typeof returnEl.focus === 'function') {
    try {
      returnEl.focus();
    } catch (_) {
      /* ignore */
    }
  }
}

function showSystemPromptSettings() {
  const popover = document.getElementById('ollama-settings-popover');
  const textarea = document.getElementById('ollama-system-prompt');
  if (popover && textarea) {
    ollamaSettingsFocusReturn = document.activeElement;
    textarea.value = getSystemPrompt();
    popover.style.display = 'flex';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-modal', 'true');
    popover.setAttribute('aria-hidden', 'false');
    const title = popover.querySelector('.popover-header h3');
    if (title) {
      if (!title.id) title.id = 'ollama-settings-title';
      popover.setAttribute('aria-labelledby', title.id);
    }
    const settingsHeader = popover.querySelector('.popover-header');
    if (settingsHeader) wireOllamaSettingsHeaderToolbarKeyboard(settingsHeader);
    const settingsContent = popover.querySelector('.popover-content');
    if (settingsContent) {
      ensureOllamaSettingsToolbarKeyboard(settingsContent);
      refreshOllamaSettingsToolbarRovingTabindex(settingsContent);
      ensureOllamaSettingsToolbarKbHint(settingsContent);
    }
    // Focus close for consistent dialog pattern; textarea remains one Tab away
    requestAnimationFrame(() => {
      const closeBtn = document.getElementById('ollama-settings-close');
      if (closeBtn) {
        refreshOllamaSettingsToolbarRovingTabindex(settingsContent, closeBtn);
        closeBtn.focus();
      }
    });
  }
}

function getDefaultModel() {
  // Prefer saved selection; validity against installed models is enforced in ollama.js.
  return localStorage.getItem('ollama_model') || '';
}

function saveSelectedModel(model) {
  localStorage.setItem('ollama_model', model);
}

function toggleModelDropdown() {
  const modelSelect = document.getElementById('ollama-model-select');
  const modelText = document.getElementById('ollama-model-text');
  
  if (!modelSelect || !modelText) return;

  if (modelSelect.style.display === 'none') {
    showModelDropdown();
  } else {
    hideModelDropdown();
  }
}

function showModelDropdown() {
  const modelSelect = document.getElementById('ollama-model-select');
  const modelText = document.getElementById('ollama-model-text');
  
  if (!modelSelect || !modelText) return;

  // Position dropdown below the model text
  const rect = modelText.getBoundingClientRect();
  modelSelect.style.position = 'fixed';
  modelSelect.style.top = `${rect.bottom + 4}px`;
  modelSelect.style.left = `${rect.left}px`;
  modelSelect.style.display = 'block';
  modelSelect.focus();
}

function hideModelDropdown() {
  const modelSelect = document.getElementById('ollama-model-select');
  if (modelSelect) {
    modelSelect.style.display = 'none';
  }
}

function updateModelText(modelName) {
  const modelText = document.getElementById('ollama-model-text');
  if (modelText && modelName) {
    // Shorten long model names for display
    const displayName = modelName.length > 20 
      ? modelName.substring(0, 17) + '...' 
      : modelName;
    modelText.textContent = displayName;
    modelText.title = modelName; // Full name in tooltip
  }
}

async function loadAvailableModels() {
  const modelSelect = document.getElementById('ollama-model-select');
  const modelText = document.getElementById('ollama-model-text');
  if (!modelSelect) return;
  // Already parked: skip model-list IPC (#14).
  if (windowWorkPaused()) return;

  console.log('[Ollama] Loading available models...');
  
  try {
    // Use Ollama module if available, otherwise fallback to direct invoke
    let models;
    if (window.Ollama) {
      models = await window.Ollama.loadModels();
    } else {
      models = await invoke('list_ollama_models');
    }

    // Alt-tab during /api/tags: do not rebuild the select (#14).
    if (windowWorkPaused()) return;
    
    console.log(`[Ollama] Loaded ${models.length} models:`, models);
    
    modelSelect.innerHTML = ''; // Clear loading message
    
    if (models.length === 0) {
      modelSelect.innerHTML = '<option value="">No models available</option>';
      if (modelText) modelText.style.display = 'none';
      return;
    }

    const savedModel = localStorage.getItem('ollama_model');
    let selectedModel =
      savedModel && models.includes(savedModel) ? savedModel : models[0];

    models.forEach(model => {
      const option = document.createElement('option');
      option.value = model;
      option.textContent = model;
      if (model === selectedModel) {
        option.selected = true;
      }
      modelSelect.appendChild(option);
    });

    saveSelectedModel(selectedModel);

    // Update model text display
    if (selectedModel && modelText) {
      updateModelText(selectedModel);
      modelText.style.display = 'inline';
      console.log('[Ollama] Selected model:', selectedModel);
    }

    // Update Ollama config with selected model
    if (selectedModel && !windowWorkPaused()) {
      await updateOllamaModel(selectedModel);
    }
  } catch (err) {
    console.error('[Ollama] Failed to load models:', err);
    if (windowWorkPaused()) return;
    modelSelect.innerHTML = '<option value="">Error loading models</option>';
    if (modelText) modelText.style.display = 'none';
  }
}

// ============================================================================
// Ollama Connection & Model Management - Delegated to ollama.js Module  
// ============================================================================

async function updateOllamaModel(model) {
  if (window.Ollama) {
    const success = await window.Ollama.updateModel(model);
    if (success) {
      saveSelectedModel(model);
      updateModelText(model);
    }
    return success;
  }
  console.warn('[CPU] Ollama module not available');
  return false;
}

async function autoConfigureOllama() {
  if (window.Ollama) {
    try {
      // Already parked: do not start configure IPC (warm-up can race blur) (#14).
      if (windowWorkPaused()) return;
      // Delegate entirely to ollama.js — it validates the model against /api/tags.
      // Do not pass cpu.js's sync getDefaultModel() (stale localStorage like qwen2.5:1.5b).
      await window.Ollama.autoConfigure();
      if (windowWorkPaused()) return;
      setTimeout(async () => {
        if (windowWorkPaused()) return;
        try {
          const connected = await checkOllamaConnection();
          if (windowWorkPaused()) return;
          if (connected) {
            await loadAvailableModels();
            if (windowWorkPaused()) return;
            updateOllamaIconStatus('connected');
          } else {
            updateOllamaIconStatus('unknown');
          }
        } catch (checkErr) {
          if (windowWorkPaused()) return;
          console.error('[Ollama] Connection check failed:', checkErr);
          updateOllamaIconStatus('error');
        }
      }, 500);
    } catch (err) {
      if (windowWorkPaused()) return;
      console.error('[Ollama] Failed to auto-configure:', err);
      updateOllamaIconStatus('error');
    }
  }
}

async function showOllamaUrlDialog() {
  if (window.Ollama) {
    return await window.Ollama.showUrlDialog();
  }
  console.warn('[CPU] Ollama module not available');
}

async function checkOllamaConnection() {
  if (windowWorkPaused()) return false;
  if (window.Ollama) {
    try {
      const connected = await window.Ollama.checkConnection();
      // Alt-tab during check: skip icon / model-list DOM (#14).
      if (windowWorkPaused()) return !!connected;
      // Update UI elements specific to CPU window
      const connectionIndicator = document.getElementById('ollama-connection-indicator');
      const modelText = document.getElementById('ollama-model-text');
      
      // The connection indicator's class is updated by ollama.js synchronously
      // Check it directly as the source of truth, with the return value as fallback
      let isActuallyConnected = connected;
      if (connectionIndicator) {
        // Check the connection indicator's class - this is updated by ollama.js
        isActuallyConnected = connectionIndicator.classList.contains('connected');
      }
      
      // Update icon status based on actual connection state
      // If connection check succeeded but returned false, it's "unknown" (not configured yet)
      // If connection check threw an error, it's "error" (not running/not installed)
      updateOllamaIconStatus(isActuallyConnected ? 'connected' : 'unknown');
      
      // Double-check after a brief delay to catch any late updates
      setTimeout(() => {
        if (windowWorkPaused()) return;
        const indicator = document.getElementById('ollama-connection-indicator');
        if (indicator) {
          const isConnected = indicator.classList.contains('connected');
          updateOllamaIconStatus(isConnected ? 'connected' : 'unknown');
        }
      }, 150);
      
      if (connected && connectionIndicator) {
        // Load models when connected
        await loadAvailableModels();
      } else if (modelText && !windowWorkPaused()) {
        modelText.style.display = 'none';
        hideModelDropdown();
      }
      return connected;
    } catch (error) {
      if (windowWorkPaused()) return false;
      // Error means Ollama is not installed/not running - set yellow
      console.error('[CPU] Error checking Ollama connection:', error);
      updateOllamaIconStatus('error');
      return false;
    }
  }
  console.warn('[CPU] Ollama module not available');
  if (!windowWorkPaused()) updateOllamaIconStatus('error');
  return false;
}

// Expose updateOllamaIconStatus globally so ollama.js can call it
window.updateOllamaIconStatus = updateOllamaIconStatus;

// ============================================================================
// Ollama Chat Functions - Delegated to ollama.js Module
// ============================================================================
// All Ollama implementation code has been moved to src/ollama.js
// These functions delegate to window.Ollama.* for backward compatibility
// ============================================================================

async function sendChatMessage() {
  if (window.Ollama) {
    return await window.Ollama.sendMessage();
  }
  console.warn('[CPU] Ollama module not available - make sure ollama.js is loaded');
}

function addChatMessage(role, content) {
  const messagesContainer = document.getElementById('chat-messages');
  if (!messagesContainer) return;

  const messageDiv = document.createElement('div');
  messageDiv.className = `chat-message ${role}`;
  
  // For assistant messages, render Markdown; for user messages, escape HTML and render as plain text
  if (role === 'assistant' && typeof marked !== 'undefined') {
    // Configure marked for GitHub-flavored Markdown
    marked.setOptions({
      breaks: true,
      gfm: true,
      highlight: function(code, lang) {
        if (typeof hljs !== 'undefined' && lang && hljs.getLanguage(lang)) {
          try {
            return hljs.highlight(code, { language: lang }).value;
          } catch (err) {
            console.warn('[Markdown] Highlight error:', err);
          }
        }
        // Fallback: auto-detect language
        if (typeof hljs !== 'undefined') {
          try {
            return hljs.highlightAuto(code).value;
          } catch (err) {
            console.warn('[Markdown] Auto-highlight error:', err);
          }
        }
        return code;
      }
    });
    
    // Render Markdown to HTML
    const markdownWrapper = document.createElement('div');
    markdownWrapper.className = 'markdown';
    markdownWrapper.innerHTML = marked.parse(content);
    messageDiv.appendChild(markdownWrapper);
    
    // Apply syntax highlighting to code blocks (hljs might not have run during marked.parse)
    if (typeof hljs !== 'undefined') {
      markdownWrapper.querySelectorAll('pre code').forEach((block) => {
        hljs.highlightElement(block);
      });
    }
  } else {
    // User messages: escape HTML and render as plain text
    const textNode = document.createTextNode(content);
    messageDiv.appendChild(textNode);
  }
  
  messagesContainer.appendChild(messageDiv);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
  
  return messageDiv;
}

function addThinkingAnimation() {
  const messagesContainer = document.getElementById('chat-messages');
  if (!messagesContainer) return null;

  const messageDiv = document.createElement('div');
  const thinkingId = `thinking-${Date.now()}`;
  messageDiv.id = thinkingId;
  messageDiv.className = 'chat-message assistant thinking';
  
  const thinkingContent = document.createElement('div');
  thinkingContent.className = 'thinking-animation';
  thinkingContent.innerHTML = `
    <div class="thinking-dots">
      <span></span>
      <span></span>
      <span></span>
    </div>
  `;
  
  messageDiv.appendChild(thinkingContent);
  messagesContainer.appendChild(messageDiv);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
  
  return thinkingId;
}

function replaceThinkingWithResponse(thinkingId, content, durationMs) {
  if (!thinkingId) {
    // Fallback: just add the message normally
    addChatMessage('assistant', content);
    return;
  }
  
  const thinkingElement = document.getElementById(thinkingId);
  if (!thinkingElement) {
    // Fallback: just add the message normally
    addChatMessage('assistant', content);
    return;
  }
  
  // Remove thinking class and animation
  thinkingElement.classList.remove('thinking');
  thinkingElement.innerHTML = '';
  
  // Add response time if available (format as seconds)
  if (durationMs !== null && durationMs !== undefined) {
    const timeLabel = document.createElement('div');
    timeLabel.className = 'response-time';
    
    // Format: convert ms to seconds with one decimal place
    // e.g., 3947ms -> 3.9s, 1234ms -> 1.2s, 500ms -> 0.5s
    const seconds = durationMs / 1000;
    const formattedTime = seconds.toFixed(1); // Always show one decimal
    
    timeLabel.textContent = `thinking time: ${formattedTime}s`;
    thinkingElement.appendChild(timeLabel);
  }
  
  // Render Markdown content
  if (typeof marked !== 'undefined') {
    marked.setOptions({
      breaks: true,
      gfm: true,
      highlight: function(code, lang) {
        if (typeof hljs !== 'undefined' && lang && hljs.getLanguage(lang)) {
          try {
            return hljs.highlight(code, { language: lang }).value;
          } catch (err) {
            console.warn('[Markdown] Highlight error:', err);
          }
        }
        if (typeof hljs !== 'undefined') {
          try {
            return hljs.highlightAuto(code).value;
          } catch (err) {
            console.warn('[Markdown] Auto-highlight error:', err);
          }
        }
        return code;
      }
    });
    
    const markdownWrapper = document.createElement('div');
    markdownWrapper.className = 'markdown';
    markdownWrapper.innerHTML = marked.parse(content);
    thinkingElement.appendChild(markdownWrapper);
    
    // Apply syntax highlighting
    if (typeof hljs !== 'undefined') {
      markdownWrapper.querySelectorAll('pre code').forEach((block) => {
        hljs.highlightElement(block);
      });
    }
  } else {
    // Fallback to plain text
    const textNode = document.createTextNode(content);
    thinkingElement.appendChild(textNode);
  }
  
  // Scroll to bottom
  const messagesContainer = document.getElementById('chat-messages');
  if (messagesContainer) {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }
}

// Initialize collapsible sections (Details and Top Processes)
// Universal implementation that works across all themes using IDs

/** How to move across Details values when the grid has values. */
/* Design-review feature-cpu-metrics: shorter, warmer Details tip (KISS; rings parity). */
const DETAILS_KB_HINT =
  '↑↓ / j k · Home/End · Enter / Space / c copies · Esc clears · edges jump to Temp, processes, or footer';

/** Theme HTML ships the hint above the Details grid. Hide it when the grid has no values. Create it only on older shells. */
function ensureDetailsKbHint(grid, show) {
  if (!grid || !grid.parentNode) return;
  let hint = document.getElementById('details-kb-hint');
  if (!hint) {
    hint = grid.parentNode.querySelector(':scope > .details-kb-hint');
  }
  if (!show) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'details-kb-hint';
    hint.id = 'details-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    hint.textContent = DETAILS_KB_HINT;
    grid.parentNode.insertBefore(hint, grid);
  }
  if (!hint.id) hint.id = 'details-kb-hint';
  if (hint.nextElementSibling !== grid) {
    grid.parentNode.insertBefore(hint, grid);
  }
  hint.hidden = false;
  hint.textContent = DETAILS_KB_HINT;
}

function getDetailsGridElement() {
  return (
    document.getElementById('details-content') ||
    document.querySelector('.details-grid')
  );
}

function isDetailsSectionOpen() {
  return !isDetailsSectionCollapsed();
}

/** Focus last Details value. Used by processes ↑ chain and footer ← chain. */
function focusDetailsGridLast(grid) {
  if (!isDetailsSectionOpen()) return false;
  const el = grid || getDetailsGridElement();
  if (!el) return false;
  const vals = detailsGridValues(el);
  if (!vals.length) return false;
  syncDetailsValuesTabOrder(el, vals[vals.length - 1]);
  vals[vals.length - 1].focus();
  if (typeof vals[vals.length - 1].scrollIntoView === 'function') {
    vals[vals.length - 1].scrollIntoView({ block: 'nearest' });
  }
  return true;
}

/** Focus first Details value. Used by processes ↓ chain from details. */
function focusDetailsGridFirst(grid) {
  if (!isDetailsSectionOpen()) return false;
  const el = grid || getDetailsGridElement();
  if (!el) return false;
  const vals = detailsGridValues(el);
  if (!vals.length) return false;
  syncDetailsValuesTabOrder(el, vals[0]);
  vals[0].focus();
  if (typeof vals[0].scrollIntoView === 'function') {
    vals[0].scrollIntoView({ block: 'nearest' });
  }
  return true;
}

window.focusDetailsGridLast = focusDetailsGridLast;
window.focusDetailsGridFirst = focusDetailsGridFirst;

function detailsGridValues(grid) {
  if (!grid) return [];
  return Array.from(grid.querySelectorAll(':scope > .detail-value'));
}

function detailsValueLabel(el) {
  if (!el) return 'Detail';
  const prev = el.previousElementSibling;
  if (prev && prev.classList.contains('detail-label')) {
    const t = (prev.textContent || '').trim();
    if (t) return t;
  }
  return 'Detail';
}

/** Clipboard text for a Details cell (strip metric hints; prefer power spans). */
function detailsValueCopyText(el) {
  if (!el) return '';
  const power = el.querySelector('#cpu-power, #gpu-power');
  if (power) return metricValueCopyText(power);
  const clone = el.cloneNode(true);
  clone.querySelectorAll('.metric-hint').forEach((n) => n.remove());
  return metricValueCopyText(clone);
}

function flashDetailsValueCopied(el) {
  if (!el) return;
  if (el._detailsCopiedTimer) {
    clearTimeout(el._detailsCopiedTimer);
    el._detailsCopiedTimer = null;
  }
  el.classList.add('is-just-copied');
  const prevTitle = el.getAttribute('data-copy-title') || el.getAttribute('title') || '';
  el.title = 'Copied';
  el.setAttribute('aria-label', 'Copied');
  el._detailsCopiedTimer = setTimeout(() => {
    el.classList.remove('is-just-copied');
    el._detailsCopiedTimer = null;
    const label = detailsValueLabel(el);
    const title = prevTitle || `Click to copy ${label}`;
    el.title = title;
    el.setAttribute('data-copy-title', title);
    el.setAttribute('aria-label', `${label}. Enter / Space or c copies`);
  }, 1600);
}

async function copyDetailsValue(el) {
  if (!el) return false;
  const value = detailsValueCopyText(el);
  if (!value) return false;
  const ok = await copyTextToClipboard(value);
  if (ok) flashDetailsValueCopied(el);
  return ok;
}

function syncDetailsValuesTabOrder(grid, preferEl) {
  const items = detailsGridValues(grid);
  ensureDetailsKbHint(grid, items.length > 0);
  if (!items.length) return;
  let activeIdx = preferEl ? items.indexOf(preferEl) : -1;
  if (activeIdx < 0) {
    activeIdx = items.findIndex((el) => el.classList.contains('is-selected'));
  }
  if (activeIdx < 0) {
    const focused = document.activeElement;
    activeIdx = focused && items.includes(focused) ? items.indexOf(focused) : -1;
  }
  if (activeIdx < 0) {
    items.forEach((el, i) => {
      el.classList.remove('is-selected');
      el.setAttribute('aria-selected', 'false');
      el.tabIndex = i === 0 ? 0 : -1;
    });
    return;
  }
  items.forEach((el, i) => {
    const on = i === activeIdx;
    el.classList.toggle('is-selected', on);
    el.setAttribute('aria-selected', on ? 'true' : 'false');
    el.tabIndex = on ? 0 : -1;
  });
}

function clearDetailsValueSelection(grid) {
  if (!grid) return;
  grid.querySelectorAll('.detail-value.is-selected').forEach((el) => {
    el.classList.remove('is-selected');
    el.setAttribute('aria-selected', 'false');
  });
  const items = detailsGridValues(grid);
  items.forEach((el, i) => {
    el.tabIndex = i === 0 ? 0 : -1;
  });
  if (document.activeElement && grid.contains(document.activeElement)) {
    document.activeElement.blur();
  }
}

/** Wire click-to-copy + j/k list nav on Details values (Debug Log / Monitors parity). */
function wireDetailsGridKeyboard(grid) {
  if (!grid || grid.dataset.keyboardNav === '1') return;
  grid.dataset.keyboardNav = '1';
  grid.setAttribute('role', 'listbox');
  grid.setAttribute('aria-label', 'System details');
  if (!grid.hasAttribute('tabindex')) grid.setAttribute('tabindex', '0');

  const items = detailsGridValues(grid);
  items.forEach((el) => {
    if (el.dataset.detailsCopyWired === '1') return;
    el.dataset.detailsCopyWired = '1';
    el.setAttribute('role', 'option');
    el.setAttribute('aria-selected', 'false');
    const label = detailsValueLabel(el);
    const title = `Click to copy ${label}`;
    el.title = title;
    el.setAttribute('data-copy-title', title);
    el.setAttribute('aria-label', `${label}. Enter / Space or c copies`);
  });
  syncDetailsValuesTabOrder(grid, null);

  grid.addEventListener('click', (e) => {
    const cell = e.target && e.target.closest && e.target.closest('.detail-value');
    if (!cell || !grid.contains(cell) || cell.parentElement !== grid) return;
    e.preventDefault();
    e.stopPropagation();
    syncDetailsValuesTabOrder(grid, cell);
    cell.focus();
    void copyDetailsValue(cell);
  });

  grid.addEventListener('keydown', (e) => {
    const cell = e.target && e.target.closest && e.target.closest('.detail-value');
    if (!cell || !grid.contains(cell) || cell.parentElement !== grid) {
      // First arrow/j from listbox chrome focuses first/last value (Debug Log parity).
      if (e.target !== grid) return;
      const vals = detailsGridValues(grid);
      if (!vals.length) return;
      let next = -1;
      if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'Home') next = 0;
      else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'End') next = vals.length - 1;
      else return;
      e.preventDefault();
      syncDetailsValuesTabOrder(grid, vals[next]);
      vals[next].focus();
      if (typeof vals[next].scrollIntoView === 'function') {
        vals[next].scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    const vals = detailsGridValues(grid);
    const idx = vals.indexOf(cell);
    if (idx < 0) return;

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      void copyDetailsValue(cell);
      return;
    }

    if (
      (e.key === 'c' || e.key === 'C') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      void copyDetailsValue(cell);
      return;
    }

    if (e.key === 'Escape' || e.key === 'Esc') {
      if (!cell.classList.contains('is-selected') && document.activeElement !== cell) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      clearDetailsValueSelection(grid);
      return;
    }

    let next = -1;
    const page = 5;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (idx === vals.length - 1 && tryChainSectionContentToFooter(grid)) return;
      next = Math.min(idx + 1, vals.length - 1);
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      if (idx === 0 && tryChainDetailsToRingGaugeLast()) return;
      next = Math.max(idx - 1, 0);
    } else if (e.key === 'PageDown') next = Math.min(idx + page, vals.length - 1);
    else if (e.key === 'PageUp') next = Math.max(idx - page, 0);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = vals.length - 1;
    else return;
    e.preventDefault();
    if (next < 0 || next === idx) return;
    syncDetailsValuesTabOrder(grid, vals[next]);
    vals[next].focus();
    if (typeof vals[next].scrollIntoView === 'function') {
      vals[next].scrollIntoView({ block: 'nearest' });
    }
  });
}

function initDetailsGridKeyboard() {
  const grid =
    document.getElementById('details-content') ||
    document.querySelector('.details-grid');
  if (!grid) return;
  wireDetailsGridKeyboard(grid);
}

function getDetailsSectionElement() {
  return (
    document.getElementById("details-section") ||
    document.querySelector(
      ".apple-details, .arch-details, .swiss-details, .mat-details, .cpu-details, .details-section"
    )
  );
}

/** Details section fully hidden (usage-card hide or compact layout). */
function isDetailsSectionFullyHidden() {
  const section = getDetailsSectionElement();
  return !!(section && section.style.display === "none");
}

/** Details section collapsed (keep-header + glance; Top Processes / Debug Log parity). */
function isDetailsSectionCollapsed() {
  if (isDetailsSectionFullyHidden()) return true;
  const content = document.getElementById("details-content");
  if (
    content &&
    (content.classList.contains("collapsed") || content.style.display === "none")
  ) {
    return true;
  }
  const section = getDetailsSectionElement();
  return !!(section && section.classList.contains("collapsed"));
}

function ensureDetailsCollapsedGlance() {
  const header = document.getElementById("details-header");
  if (!header) return null;
  let glance = document.getElementById("details-collapsed-glance");
  if (!glance) {
    glance = document.createElement("div");
    glance.id = "details-collapsed-glance";
    glance.className = "details-collapsed-glance";
    glance.hidden = true;
    glance.innerHTML = '<span id="details-collapsed-glance-text"></span>';
    header.insertAdjacentElement("afterend", glance);
    wireDetailsCollapsedGlanceClick(glance);
  }
  return glance;
}

const DETAILS_HOT_LOAD = 4;
const DETAILS_HOT_RAM_PCT = 85;
const DETAILS_HOT_LABELS = { load: "Load", ram: "RAM" };

/** Details Hot · … bar — removed (KISS; numbers + collapsed glance wash are enough). */
function removeDetailsHotAttentionGlance() {
  document.getElementById("details-hot-attention-glance")?.remove();
}

function ensureDetailsHotAttentionGlance() {
  removeDetailsHotAttentionGlance();
  return null;
}

function detailsHotKeysFromMetrics({ load1, ramPct }) {
  const keys = [];
  if (typeof load1 === "number" && Number.isFinite(load1) && load1 >= DETAILS_HOT_LOAD) {
    keys.push("load");
  }
  if (
    typeof ramPct === "number" &&
    Number.isFinite(ramPct) &&
    ramPct >= DETAILS_HOT_RAM_PCT
  ) {
    keys.push("ram");
  }
  return keys;
}

function applyDetailsHotAttentionGlanceState({ load1, ramPct }) {
  window._detailsHotKeys = detailsHotKeysFromMetrics({ load1, ramPct });
  removeDetailsHotAttentionGlance();
}

function activateDetailsHotAttentionGlance() {
  /* no-op */
}

function wireDetailsHotAttentionGlanceClick(_glance) {
  /* no-op */
}

function applyDetailsCollapsedGlanceState({ load1, ramPct, uptime, waiting }) {
  const glance = ensureDetailsCollapsedGlance();
  if (!glance) return;
  const text = document.getElementById("details-collapsed-glance-text");
  const collapsed = isDetailsSectionCollapsed();
  if (waiting) {
    glance.classList.remove("is-hot", "is-ok");
    if (collapsed) {
      glance.hidden = false;
      if (text) text.textContent = "None yet · details";
      glance.setAttribute("role", "button");
      glance.tabIndex = 0;
      glance.title = "Show Details · ↑ → power strip · ↓ → Top Processes";
      glance.setAttribute(
        "aria-label",
        "Details. Nothing here yet. Click to expand. ↑ power strip. ↓ Top Processes"
      );
      return;
    }
    glance.hidden = true;
    return;
  }
  if (!collapsed) {
    glance.hidden = true;
    return;
  }
  glance.hidden = false;
  // Empty Load / RAM / Up: match Top Processes "None yet" (bare em dash reads like missing data).
  const loadStr =
    typeof load1 === "number" && Number.isFinite(load1)
      ? load1.toFixed(2)
      : "None yet";
  const ramStr =
    typeof ramPct === "number" && Number.isFinite(ramPct)
      ? `${Math.round(ramPct)}%`
      : "None yet";
  const upRaw = uptime && String(uptime).trim() ? String(uptime).trim() : "";
  const upStr =
    upRaw && upRaw !== "—" && upRaw !== "None yet" ? upRaw : "None yet";
  if (text) text.textContent = `Load · ${loadStr} · RAM · ${ramStr} · Up · ${upStr}`;
  const loadOk =
    typeof load1 === "number" && Number.isFinite(load1) && load1 < DETAILS_HOT_LOAD;
  const ramOk =
    typeof ramPct === "number" &&
    Number.isFinite(ramPct) &&
    ramPct < DETAILS_HOT_RAM_PCT;
  const hot =
    (typeof load1 === "number" && load1 >= DETAILS_HOT_LOAD) ||
    (typeof ramPct === "number" && ramPct >= DETAILS_HOT_RAM_PCT);
  // Soft green when both Load and RAM are known and below hot thresholds (Monitors all-up parity).
  const ok = !hot && loadOk && ramOk;
  glance.classList.toggle("is-hot", hot);
  glance.classList.toggle("is-ok", ok);
  glance.setAttribute("role", "button");
  glance.tabIndex = 0;
  glance.title = "Show Details · ↑ → power strip · ↓ → Top Processes";
  glance.setAttribute(
    "aria-label",
    `Details Load ${loadStr}, RAM ${ramStr}, uptime ${upStr}. Click to expand. ↑ power strip. ↓ Top Processes`
  );
}

function refreshDetailsCollapsedGlanceFromDom() {
  if (!isDetailsSectionCollapsed()) {
    const glance = document.getElementById("details-collapsed-glance");
    if (glance) glance.hidden = true;
  }
  const loadEl = document.getElementById("load-1");
  const ramEl = document.getElementById("ram-percent-value");
  const upEl = document.getElementById("uptime-value");
  const loadRaw = loadEl?.textContent?.trim();
  const ramRaw = ramEl?.textContent?.trim();
  const upRaw = upEl?.textContent?.trim();
  const loadEmpty =
    !loadRaw ||
    loadRaw === "—" ||
    loadRaw === "None yet" ||
    loadRaw === "0.0" ||
    loadRaw === "0.00";
  const load1 = !loadEmpty ? Number(loadRaw) : NaN;
  const ramPct =
    ramRaw != null && ramRaw.endsWith("%")
      ? Number(ramRaw.replace("%", ""))
      : NaN;
  const upEmpty =
    !upRaw || upRaw === "—" || upRaw === "None yet" || upRaw === "0h";
  const ramEmpty = !ramRaw || ramRaw === "—" || ramRaw === "None yet";
  const waiting =
    (!Number.isFinite(load1) && upEmpty) ||
    (loadEmpty && ramEmpty && upEmpty);
  // Prefer live metrics when any row has real data.
  if (
    waiting &&
    !Number.isFinite(load1) &&
    !Number.isFinite(ramPct) &&
    upEmpty
  ) {
    applyDetailsCollapsedGlanceState({
      load1: null,
      ramPct: null,
      uptime: null,
      waiting: true,
    });
    applyDetailsHotAttentionGlanceState({ load1: null, ramPct: null });
    return;
  }
  const L = Number.isFinite(load1) ? load1 : null;
  const R = Number.isFinite(ramPct) ? ramPct : null;
  applyDetailsCollapsedGlanceState({
    load1: L,
    ramPct: R,
    uptime: upRaw && !upEmpty ? upRaw : null,
    waiting: false,
  });
  applyDetailsHotAttentionGlanceState({ load1: L, ramPct: R });
}

function wireDetailsCollapsedGlanceClick(glance) {
  if (!glance || glance.dataset.detailsGlanceWired === "1") return;
  glance.dataset.detailsGlanceWired = "1";
  const activate = () => {
    if (typeof window.showCpuDetailsSection === "function") {
      window.showCpuDetailsSection();
    } else if (typeof window.showDetailsProcessesSections === "function") {
      window.showDetailsProcessesSections();
    }
  };
  glance.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      activate();
      return;
    }
    if (e.key === "ArrowUp" || e.key === "k") {
      if (tryChainDetailsGlanceToPowerStripLast()) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "j") {
      if (tryChainDetailsGlanceToProcesses()) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  });
}

function initCollapsibleSections() {
  // Get collapsed state from localStorage (default to true - hidden)
  const sectionsCollapsed = getSectionCollapsed('details_processes_collapsed');
  
  // Use IDs for universal theme support (fallback to class selectors for backward compatibility)
  const detailsSection = document.getElementById('details-section') || 
                         document.querySelector('.apple-details, .arch-details, .swiss-details, .mat-details, .cpu-details, .details-section');
  const processesSection = document.getElementById('processes-section') || 
                           document.querySelector('.apple-processes, .arch-processes, .swiss-processes, .mat-processes, .cpu-processes, .processes-section');
  const detailsDivider = detailsSection?.previousElementSibling;
  const processesDivider = processesSection?.previousElementSibling;
  const detailsHeader = document.getElementById('details-header');
  const processesHeader = document.getElementById('processes-header');
  const usageCard = document.getElementById('cpu-usage-card');
  
  // Helper to check if element is a divider (works across themes)
  function isDivider(el) {
    if (!el) return false;
    return el.classList.contains('apple-divider') || 
           el.classList.contains('arch-rule') || 
           el.classList.contains('panel-divider') ||
           el.classList.contains('swiss-rule') ||
           el.classList.contains('mat-divider') ||
           el.classList.contains('theme-divider') ||
           el.getAttribute('aria-hidden') === 'true';
  }
  
  function syncDetailsCollapseA11y() {
    if (!detailsHeader) return;
    const collapsed = isDetailsSectionCollapsed();
    detailsHeader.setAttribute("aria-expanded", String(!collapsed));
    detailsHeader.setAttribute(
      "aria-label",
      collapsed ? "Show Details" : "Hide Details"
    );
  }

  // Collapse Details: fully hide (below icon line — no keep-header chrome).
  function hideDetails() {
    hideDetailsFully();
  }

  // Fully hide Details (usage-card hide / compact layout).
  function hideDetailsFully() {
    if (detailsSection) {
      detailsSection.classList.add("collapsed");
      detailsSection.style.display = "none";
      detailsSection.setAttribute("aria-hidden", "true");
    }
    const content = document.getElementById("details-content");
    if (content) {
      content.classList.add("collapsed");
      content.style.display = "none";
      content.setAttribute("aria-hidden", "true");
    }
    if (detailsDivider && isDivider(detailsDivider)) {
      detailsDivider.style.display = "none";
    }
    syncDetailsCollapseA11y();
    const glance = document.getElementById("details-collapsed-glance");
    if (glance) glance.hidden = true;
    removeDetailsHotAttentionGlance();
  }
  
  // Show Details section (full grid)
  function showDetails() {
    if (detailsSection) {
      detailsSection.classList.remove("collapsed");
      detailsSection.style.display = "";
      detailsSection.removeAttribute("aria-hidden");
    }
    const content = document.getElementById("details-content");
    if (content) {
      content.classList.remove("collapsed");
      content.style.display = "";
      content.removeAttribute("aria-hidden");
    }
    if (detailsDivider && isDivider(detailsDivider)) {
      detailsDivider.style.display = "";
    }
    syncDetailsCollapseA11y();
    const glance = document.getElementById("details-collapsed-glance");
    if (glance) glance.hidden = true;
    refreshDetailsCollapsedGlanceFromDom();
  }
  
  function syncProcessesCollapseA11y() {
    if (!processesHeader) return;
    const collapsed = isProcessesSectionCollapsed();
    processesHeader.setAttribute('aria-expanded', String(!collapsed));
    processesHeader.setAttribute(
      'aria-label',
      collapsed ? 'Show Top Processes' : 'Hide Top Processes list'
    );
  }

  // Collapse Processes: keep header + Top CPU/GPU/RAM glances (Debug Log / Perplexity parity).
  function hideProcesses() {
    if (processesSection) {
      processesSection.classList.add('collapsed');
      processesSection.style.display = 'none';
      processesSection.setAttribute('aria-hidden', 'true');
    }
    if (processesDivider && isDivider(processesDivider)) {
      processesDivider.style.display = 'none';
    }
    syncProcessesCollapseA11y();
    const hotAtt = document.getElementById('processes-hot-attention-glance');
    if (hotAtt) {
      hotAtt.hidden = true;
      hotAtt.classList.remove('has-hot');
    }
    const filterAtt = document.getElementById('processes-filter-attention-glance');
    if (filterAtt) {
      filterAtt.hidden = true;
      filterAtt.classList.remove('is-filter', 'is-pinned', 'is-hot-filter');
    }
    // Refresh quiet Waiting glance when list is empty while collapsed.
    const topGlance = document.getElementById('processes-top-glance');
    if (topGlance && !window.__processesTopPid) {
      applyProcessesTopGlanceState({
        topPid: null,
        topName: null,
        topCpu: null,
        waiting: true,
      });
    }
  }
  
  // Show Processes section (full list)
  function showProcesses() {
    if (processesSection) {
      processesSection.classList.remove('collapsed');
      processesSection.style.display = '';
      processesSection.removeAttribute('aria-hidden');
    }
    if (processesDivider && isDivider(processesDivider)) {
      processesDivider.style.display = '';
    }
    syncProcessesCollapseA11y();
    // Collapsed path skips list DOM + pin-disk IPC (#14); hydrate then rebuild on expand.
    window._forceProcessUpdate = true;
    applyProcessesListFilter();
    void hydratePinnedProcessNamesFromDisk().then(() => {
      if (windowWorkPaused() || isProcessesSectionCollapsed()) return;
      window._forceProcessUpdate = true;
      if (typeof refresh === 'function') {
        void refresh();
      }
      applyProcessesListFilter();
    });
    const topGlance = document.getElementById('processes-top-glance');
    if (topGlance && !window.__processesTopPid) {
      applyProcessesTopGlanceState({
        topPid: null,
        topName: null,
        topCpu: null,
        waiting: true,
      });
    }
  }
  
  // Hide both sections (Details fully; Processes keep-header)
  function hideSections() {
    hideDetailsFully();
    hideProcesses();
    setSectionCollapsed('details_processes_collapsed', true);
  }
  
  // Show both sections
  function showSections() {
    showDetails();
    showProcesses();
    setSectionCollapsed('details_processes_collapsed', false);
  }

  function syncUsageExpanded() {
    if (!usageCard) return;
    const hidden =
      isDetailsSectionCollapsed() || isProcessesSectionCollapsed();
    usageCard.setAttribute('aria-expanded', String(!hidden));
    usageCard.setAttribute(
      'aria-label',
      hidden ? 'Show Details and Processes' : 'Hide Details and Processes'
    );
  }

  window.hideDetailsProcessesSections = hideSections;
  window.showDetailsProcessesSections = showSections;
  window.showCpuDetailsSection = () => {
    showDetails();
    syncUsageExpanded();
  };
  
  // Apply initial state (hidden by default)
  if (sectionsCollapsed) {
    hideSections();
  } else {
    showSections();
  }
  
  // Details header click - toggle keep-header collapse (grid hides; glance stays)
  if (detailsHeader) {
    detailsHeader.setAttribute('role', 'button');
    if (!detailsHeader.hasAttribute('tabindex')) detailsHeader.setAttribute('tabindex', '0');
    syncDetailsCollapseA11y();
    const toggleDetailsAction = (e) => {
      if (
        e.target &&
        e.target.closest &&
        e.target.closest(
          '#details-collapsed-glance'
        )
      ) {
        return;
      }
      e.stopPropagation();
      if (isDetailsSectionCollapsed()) {
        showDetails();
      } else {
        hideDetails();
      }
      syncUsageExpanded();
    };
    detailsHeader.addEventListener('click', toggleDetailsAction);
    detailsHeader.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      toggleDetailsAction(e);
    });
  }
  
  // Processes header click - toggle keep-header collapse (list hides; glances stay)
  if (processesHeader) {
    processesHeader.setAttribute('role', 'button');
    if (!processesHeader.hasAttribute('tabindex')) processesHeader.setAttribute('tabindex', '0');
    syncProcessesCollapseA11y();
    const toggleProcessesAction = (e) => {
      if (
        e.target &&
        e.target.closest &&
        e.target.closest(
          '#processes-top-glance, #processes-top-gpu-glance, #processes-top-ram-glance, #processes-hot-attention-glance, #processes-filter-attention-glance'
        )
      ) {
        return;
      }
      e.stopPropagation();
      if (isProcessesSectionCollapsed()) {
        showProcesses();
      } else {
        hideProcesses();
      }
      syncUsageExpanded();
    };
    processesHeader.addEventListener('click', toggleProcessesAction);
    processesHeader.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      toggleProcessesAction(e);
    });
  }
  
  // Usage card click - toggle both sections (open/close)
  if (usageCard) {
    usageCard.setAttribute('role', 'button');
    usageCard.setAttribute('tabindex', '0');
    syncUsageExpanded();
    const toggleSections = (e) => {
      e.stopPropagation();
      const currentlyHidden =
        isDetailsSectionCollapsed() || isProcessesSectionCollapsed();
      if (currentlyHidden) {
        showSections();
      } else {
        hideSections();
      }
      syncUsageExpanded();
    };
    usageCard.addEventListener('click', toggleSections);
    usageCard.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      toggleSections(e);
    });
  }

  ensureCpuStrip();
  ensureRamStrip();
  ensureGpuStrip();
  ensureTempStrip();
  ensureThermalStrip();
  ensureLowPowerStrip();
  ensureFreqStrip();
  ensureDiskStrip();
  ensureUptimeStrip();
  ensurePowerStripKeyboard();
  ensureRingGaugeKeyboard();
  ensureHistorySparklineKeyboard();
  ensureProcessesTopGlance();
  ensureDetailsCollapsedGlance();
  initDetailsGridKeyboard();
  if (isDetailsSectionCollapsed()) {
    refreshDetailsCollapsedGlanceFromDom();
  }
}

// ============================================================================
// Perplexity Search Section
// ============================================================================
const PERPLEXITY_KEYCHAIN_ACCOUNT = 'perplexity_api_key';
const BRAVE_KEYCHAIN_ACCOUNT = 'brave_api_key';
const REDMINE_URL_KEYCHAIN_ACCOUNT = 'redmine_url';
const REDMINE_API_KEY_KEYCHAIN_ACCOUNT = 'redmine_api_key';
const MASTODON_URL_KEYCHAIN_ACCOUNT = 'mastodon_instance_url';
const MASTODON_TOKEN_KEYCHAIN_ACCOUNT = 'mastodon_access_token';
const MCP_URL_KEYCHAIN_ACCOUNT = 'mcp_server_url';
const MCP_STDIO_KEYCHAIN_ACCOUNT = 'mcp_server_stdio';

function updateBraveConfigStatus(statusText, elId) {
  const el = document.getElementById(elId || 'brave-settings-status');
  if (el) el.textContent = statusText;
}

async function refreshBraveStatus() {
  // Parked: skip key-status IPC + Settings glance paint (#14).
  if (windowWorkPaused()) return;
  const invoke = getInvoke();
  if (!invoke) {
    updateBraveConfigStatus('None yet');
    return;
  }
  try {
    const configured = await invoke('is_brave_configured');
    // Alt-tab during is_brave_configured: drop status/glance paint (#14).
    if (windowWorkPaused()) return;
    updateBraveConfigStatus(configured ? 'Key set' : 'No key');
  } catch (_) {
    if (windowWorkPaused()) return;
    updateBraveConfigStatus('None yet');
  }
  if (windowWorkPaused()) return;
  if (typeof window.applySettingsBraveKeyAttentionGlanceState === 'function') {
    window.applySettingsBraveKeyAttentionGlanceState();
  }
}

function braveSettingsInputAtMoveBoundary(input, direction) {
  if (!input || input.tagName !== 'INPUT') return true;
  if (direction > 0) {
    const len = (input.value || '').length;
    return input.selectionStart === len && input.selectionEnd === len;
  }
  return input.selectionStart === 0 && input.selectionEnd === 0;
}

/** Focusable Settings Brave key toolbar items (key input · Save · Clear). */
function getBraveSettingsToolbarItems(wrap) {
  const container = wrap || document.getElementById('brave-setting');
  if (!container) return [];
  const ids = ['brave-api-key-input', 'brave-save-key', 'brave-clear-key'];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !container.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || container.contains(el);
    });
}

function refreshBraveSettingsToolbarRovingTabindex(wrap, preferred) {
  const container = wrap || document.getElementById('brave-setting');
  const items = getBraveSettingsToolbarItems(container);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/* Settings Credentials: Tab-first Brave tip (Perplexity / Discord parity). */
/** How to move across the Brave key, Save, and Clear when Settings is open. */
const BRAVE_SETTINGS_TOOLBAR_KB_HINT =
  'Tab key · Save · Clear · ← → / h l · Home/End · arrows at key edges · edges jump to Perplexity or Redmine';

/**
 * Theme HTML ships the hint under the key field, Save, and Clear.
 * It stays hidden until Settings is open. Create it only on older shells.
 */
function ensureBraveSettingsToolbarKbHint(wrap) {
  const container = wrap || document.getElementById('brave-setting');
  if (!container) return;
  const actions = container.querySelector('.brave-actions');
  if (!actions) return;
  let hint = actions.querySelector('.brave-settings-toolbar-kb-hint');
  const settingsOpen =
    typeof window.isSettingsModalOpen === 'function' &&
    window.isSettingsModalOpen();
  if (!settingsOpen) {
    if (hint) hint.hidden = true;
    return;
  }
  const items = getBraveSettingsToolbarItems(container);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'brave-settings-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    actions.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = BRAVE_SETTINGS_TOOLBAR_KB_HINT;
}

function focusCredentialControl(id) {
  const el = document.getElementById(id);
  if (!el || el.hidden || el.disabled) return false;
  try {
    el.focus();
  } catch (_) {
    return false;
  }
  if (el.tagName === 'INPUT' && typeof el.setSelectionRange === 'function') {
    const len = (el.value || '').length;
    el.setSelectionRange(len, len);
  }
  return true;
}

/** Brave key first ← Perplexity Clear, else footer version, when Settings is open. */
function tryChainBraveSettingsToolbarKeyBack() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('perplexity-clear-key')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Brave Clear last → Redmine URL, else footer version, when Settings is open. */
function tryChainBraveSettingsToolbarClearForward() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('redmine-url-input')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/**
 * Settings Brave key toolbar keyboard — focus key input · Save · Clear,
 * then ←→ / h l / Home/End (Perplexity settings toolbar parity).
 */
function wireBraveSettingsToolbarKeyboard(wrap) {
  const container = wrap || document.getElementById('brave-setting');
  if (!container) return;
  ensureBraveSettingsToolbarKbHint(container);
  refreshBraveSettingsToolbarRovingTabindex(container);
  if (container.dataset.braveSettingsToolbarKbWired === '1') return;
  container.dataset.braveSettingsToolbarKbWired = '1';
  if (!container.getAttribute('role')) container.setAttribute('role', 'toolbar');
  if (!container.getAttribute('aria-label')) {
    container.setAttribute('aria-label', 'Brave Search API key');
  }
  container.addEventListener('focusin', (e) => {
    const items = getBraveSettingsToolbarItems(container);
    if (items.includes(e.target)) {
      refreshBraveSettingsToolbarRovingTabindex(container, e.target);
      ensureBraveSettingsToolbarKbHint(container);
    }
  });
  container.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getBraveSettingsToolbarItems(container);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        active?.id === 'brave-api-key-input' ||
        active?.id === 'brave-save-key' ||
        active?.id === 'brave-clear-key'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (
        active?.id === 'brave-api-key-input' &&
        !braveSettingsInputAtMoveBoundary(active, 1)
      ) {
        return;
      }
      if (idx === items.length - 1) {
        if (tryChainBraveSettingsToolbarClearForward()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (back) {
      if (
        active?.id === 'brave-api-key-input' &&
        !braveSettingsInputAtMoveBoundary(active, -1)
      ) {
        return;
      }
      if (idx === 0) {
        if (tryChainBraveSettingsToolbarKeyBack()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshBraveSettingsToolbarRovingTabindex(container, items[next]);
    items[next].focus();
    if (
      items[next]?.id === 'brave-api-key-input' &&
      typeof items[next].setSelectionRange === 'function'
    ) {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

/** Settings: Save / Clear Brave Search API key (Perplexity key parity). */
function initBraveSettings() {
  const saveBtn = document.getElementById('brave-save-key');
  const clearBtn = document.getElementById('brave-clear-key');
  const keyInput = document.getElementById('brave-api-key-input');
  let braveKeyBusy = false;

  function setBraveKeyBusy(busy, which) {
    braveKeyBusy = !!busy;
    if (saveBtn) {
      saveBtn.disabled = !!busy;
      if (busy && which === 'save') {
        saveBtn.classList.remove('is-just-saved');
        if (saveBtn._saveFlashOriginalLabel == null) {
          saveBtn._saveFlashOriginalLabel = saveBtn.textContent || 'Save key';
        }
        saveBtn.textContent = 'Saving…';
      } else if (!busy && !saveBtn.classList.contains('is-just-saved')) {
        saveBtn.textContent = saveBtn._saveFlashOriginalLabel || 'Save key';
        saveBtn._saveFlashOriginalLabel = null;
      }
    }
    if (clearBtn) {
      clearBtn.disabled = !!busy;
      if (busy && which === 'clear') {
        clearBtn.classList.remove('is-just-saved');
        if (clearBtn._saveFlashOriginalLabel == null) {
          clearBtn._saveFlashOriginalLabel = clearBtn.textContent || 'Clear key';
        }
        clearBtn.textContent = 'Clearing…';
      } else if (!busy && !clearBtn.classList.contains('is-just-saved')) {
        clearBtn.textContent = clearBtn._saveFlashOriginalLabel || 'Clear key';
        clearBtn._saveFlashOriginalLabel = null;
      }
    }
  }

  function flashBraveKeyBtn(btn, savedLabel) {
    if (!btn) return;
    if (typeof flashSaveButton === 'function') {
      flashSaveButton(btn, { savedLabel, durationMs: 1600 });
      return;
    }
    const prev = btn._saveFlashOriginalLabel || btn.textContent;
    btn.classList.add('is-just-saved');
    btn.textContent = savedLabel;
    setTimeout(() => {
      btn.classList.remove('is-just-saved');
      btn.textContent = prev;
      btn._saveFlashOriginalLabel = null;
    }, 1600);
  }

  if (saveBtn && keyInput) {
    saveBtn.addEventListener('click', async () => {
      if (braveKeyBusy) return;
      if (saveBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      const key = keyInput.value.trim();
      if (!key) {
        alert('Paste a Brave Search API key first.');
        return;
      }
      setBraveKeyBusy(true, 'save');
      try {
        await invoke('store_credential', {
          request: { account: BRAVE_KEYCHAIN_ACCOUNT, password: key },
        });
        keyInput.value = '';
        setBraveKeyBusy(false);
        flashBraveKeyBtn(saveBtn, 'Saved');
        await refreshBraveStatus();
      } catch (e) {
        console.error('Brave save key:', e);
        setBraveKeyBusy(false);
        alert('Could not save Brave key: ' + String(e));
      }
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (braveKeyBusy) return;
      if (clearBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      setBraveKeyBusy(true, 'clear');
      try {
        await invoke('delete_credential', { account: BRAVE_KEYCHAIN_ACCOUNT });
        if (keyInput) keyInput.value = '';
        setBraveKeyBusy(false);
        flashBraveKeyBtn(clearBtn, 'Cleared');
        await refreshBraveStatus();
      } catch (e) {
        console.error('Brave clear key:', e);
        setBraveKeyBusy(false);
        alert('Could not clear Brave key: ' + String(e));
      }
    });
  }

  wireBraveSettingsToolbarKeyboard();

  // Settings open loads status; open path skips credential IPC (#14).
  window.BraveSettings = { refreshStatus: refreshBraveStatus };
  window.ensureBraveSettingsToolbarKeyboard = wireBraveSettingsToolbarKeyboard;
}

function updateRedmineConfigStatus(statusText, elId) {
  const el = document.getElementById(elId || 'redmine-settings-status');
  if (el) el.textContent = statusText;
}

async function refreshRedmineStatus() {
  // Parked: skip settings-status IPC + glance paint (#14).
  if (windowWorkPaused()) return;
  const invoke = getInvoke();
  if (!invoke) {
    updateRedmineConfigStatus('None yet');
    return;
  }
  try {
    const st = await invoke('get_redmine_settings_status');
    // Alt-tab during get_redmine_settings_status: drop status/glance paint (#14).
    if (windowWorkPaused()) return;
    const url = !!(st && st.url);
    const key = !!(st && st.key);
    if (url && key) updateRedmineConfigStatus('Ready');
    else if (url) updateRedmineConfigStatus('URL set · no key');
    else if (key) updateRedmineConfigStatus('Key set · no URL');
    else updateRedmineConfigStatus('Not set');
  } catch (_) {
    if (windowWorkPaused()) return;
    updateRedmineConfigStatus('None yet');
  }
  if (windowWorkPaused()) return;
  if (typeof window.applySettingsRedmineAttentionGlanceState === 'function') {
    window.applySettingsRedmineAttentionGlanceState();
  }
}

function redmineSettingsInputAtMoveBoundary(input, direction) {
  if (!input || input.tagName !== 'INPUT') return true;
  if (direction > 0) {
    const len = (input.value || '').length;
    return input.selectionStart === len && input.selectionEnd === len;
  }
  return input.selectionStart === 0 && input.selectionEnd === 0;
}

function isRedmineSettingsInput(el) {
  return el?.id === 'redmine-url-input' || el?.id === 'redmine-api-key-input';
}

/** Focusable Settings Redmine toolbar items (URL · key · Save · Clear). */
function getRedmineSettingsToolbarItems(wrap) {
  const container = wrap || document.getElementById('redmine-setting');
  if (!container) return [];
  const ids = [
    'redmine-url-input',
    'redmine-api-key-input',
    'redmine-save',
    'redmine-clear',
  ];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !container.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || container.contains(el);
    });
}

function refreshRedmineSettingsToolbarRovingTabindex(wrap, preferred) {
  const container = wrap || document.getElementById('redmine-setting');
  const items = getRedmineSettingsToolbarItems(container);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across the Redmine URL, key, Save, and Clear when Settings is open. */
/* Settings Credentials: Tab-first Redmine tip (Brave / Perplexity parity). */
const REDMINE_SETTINGS_TOOLBAR_KB_HINT =
  'Tab URL · key · Save · Clear · ← → / h l · Home/End · arrows at URL/key edges · edges jump to Brave or Mastodon';

/**
 * Theme HTML ships the hint under the URL field, key field, Save, and Clear.
 * It stays hidden until Settings is open. Create it only on older shells.
 */
function ensureRedmineSettingsToolbarKbHint(wrap) {
  const container = wrap || document.getElementById('redmine-setting');
  if (!container) return;
  const actions = container.querySelector('.redmine-actions');
  if (!actions) return;
  let hint = actions.querySelector('.redmine-settings-toolbar-kb-hint');
  const settingsOpen =
    typeof window.isSettingsModalOpen === 'function' &&
    window.isSettingsModalOpen();
  if (!settingsOpen) {
    if (hint) hint.hidden = true;
    return;
  }
  const items = getRedmineSettingsToolbarItems(container);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'redmine-settings-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    actions.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = REDMINE_SETTINGS_TOOLBAR_KB_HINT;
}

/** Redmine URL first ← Brave Clear, else footer version, when Settings is open. */
function tryChainRedmineSettingsToolbarUrlBack() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('brave-clear-key')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Redmine Clear last → Mastodon URL, else footer version, when Settings is open. */
function tryChainRedmineSettingsToolbarClearForward() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('mastodon-url-input')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/**
 * Settings Redmine toolbar keyboard — focus URL · key · Save · Clear,
 * then ←→ / h l / Home/End (Brave settings toolbar parity).
 */
function wireRedmineSettingsToolbarKeyboard(wrap) {
  const container = wrap || document.getElementById('redmine-setting');
  if (!container) return;
  ensureRedmineSettingsToolbarKbHint(container);
  refreshRedmineSettingsToolbarRovingTabindex(container);
  if (container.dataset.redmineSettingsToolbarKbWired === '1') return;
  container.dataset.redmineSettingsToolbarKbWired = '1';
  if (!container.getAttribute('role')) container.setAttribute('role', 'toolbar');
  if (!container.getAttribute('aria-label')) {
    container.setAttribute('aria-label', 'Redmine URL and API key');
  }
  container.addEventListener('focusin', (e) => {
    const items = getRedmineSettingsToolbarItems(container);
    if (items.includes(e.target)) {
      refreshRedmineSettingsToolbarRovingTabindex(container, e.target);
      ensureRedmineSettingsToolbarKbHint(container);
    }
  });
  container.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getRedmineSettingsToolbarItems(container);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        isRedmineSettingsInput(active) ||
        active?.id === 'redmine-save' ||
        active?.id === 'redmine-clear'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (isRedmineSettingsInput(active) && !redmineSettingsInputAtMoveBoundary(active, 1)) {
        return;
      }
      if (idx === items.length - 1) {
        if (tryChainRedmineSettingsToolbarClearForward()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (back) {
      if (isRedmineSettingsInput(active) && !redmineSettingsInputAtMoveBoundary(active, -1)) {
        return;
      }
      if (idx === 0) {
        if (tryChainRedmineSettingsToolbarUrlBack()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshRedmineSettingsToolbarRovingTabindex(container, items[next]);
    items[next].focus();
    if (isRedmineSettingsInput(items[next]) && typeof items[next].setSelectionRange === 'function') {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

/** Settings: Save / Clear Redmine URL + API key (Brave key parity). */
function initRedmineSettings() {
  const saveBtn = document.getElementById('redmine-save');
  const clearBtn = document.getElementById('redmine-clear');
  const urlInput = document.getElementById('redmine-url-input');
  const keyInput = document.getElementById('redmine-api-key-input');
  let redmineBusy = false;

  function setRedmineBusy(busy, which) {
    redmineBusy = !!busy;
    if (saveBtn) {
      saveBtn.disabled = !!busy;
      if (busy && which === 'save') {
        saveBtn.classList.remove('is-just-saved');
        if (saveBtn._saveFlashOriginalLabel == null) {
          saveBtn._saveFlashOriginalLabel = saveBtn.textContent || 'Save';
        }
        saveBtn.textContent = 'Saving…';
      } else if (!busy && !saveBtn.classList.contains('is-just-saved')) {
        saveBtn.textContent = saveBtn._saveFlashOriginalLabel || 'Save';
        saveBtn._saveFlashOriginalLabel = null;
      }
    }
    if (clearBtn) {
      clearBtn.disabled = !!busy;
      if (busy && which === 'clear') {
        clearBtn.classList.remove('is-just-saved');
        if (clearBtn._saveFlashOriginalLabel == null) {
          clearBtn._saveFlashOriginalLabel = clearBtn.textContent || 'Clear';
        }
        clearBtn.textContent = 'Clearing…';
      } else if (!busy && !clearBtn.classList.contains('is-just-saved')) {
        clearBtn.textContent = clearBtn._saveFlashOriginalLabel || 'Clear';
        clearBtn._saveFlashOriginalLabel = null;
      }
    }
  }

  function flashRedmineBtn(btn, savedLabel) {
    if (!btn) return;
    if (typeof flashSaveButton === 'function') {
      flashSaveButton(btn, { savedLabel, durationMs: 1600 });
      return;
    }
    const prev = btn._saveFlashOriginalLabel || btn.textContent;
    btn.classList.add('is-just-saved');
    btn.textContent = savedLabel;
    setTimeout(() => {
      btn.classList.remove('is-just-saved');
      btn.textContent = prev;
      btn._saveFlashOriginalLabel = null;
    }, 1600);
  }

  if (saveBtn && (urlInput || keyInput)) {
    saveBtn.addEventListener('click', async () => {
      if (redmineBusy) return;
      if (saveBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      const url = (urlInput && urlInput.value.trim()) || '';
      const key = (keyInput && keyInput.value.trim()) || '';
      if (!url && !key) {
        alert('Paste a Redmine URL and/or API key first.');
        return;
      }
      setRedmineBusy(true, 'save');
      try {
        if (url) {
          await invoke('store_credential', {
            request: { account: REDMINE_URL_KEYCHAIN_ACCOUNT, password: url },
          });
          if (urlInput) urlInput.value = '';
        }
        if (key) {
          await invoke('store_credential', {
            request: {
              account: REDMINE_API_KEY_KEYCHAIN_ACCOUNT,
              password: key,
            },
          });
          if (keyInput) keyInput.value = '';
        }
        setRedmineBusy(false);
        flashRedmineBtn(saveBtn, 'Saved');
        await refreshRedmineStatus();
      } catch (e) {
        console.error('Redmine save:', e);
        setRedmineBusy(false);
        alert('Could not save Redmine credentials: ' + String(e));
      }
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (redmineBusy) return;
      if (clearBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      setRedmineBusy(true, 'clear');
      try {
        try {
          await invoke('delete_credential', {
            account: REDMINE_URL_KEYCHAIN_ACCOUNT,
          });
        } catch (_) {
          /* missing ok */
        }
        try {
          await invoke('delete_credential', {
            account: REDMINE_API_KEY_KEYCHAIN_ACCOUNT,
          });
        } catch (_) {
          /* missing ok */
        }
        if (urlInput) urlInput.value = '';
        if (keyInput) keyInput.value = '';
        setRedmineBusy(false);
        flashRedmineBtn(clearBtn, 'Cleared');
        await refreshRedmineStatus();
      } catch (e) {
        console.error('Redmine clear:', e);
        setRedmineBusy(false);
        alert('Could not clear Redmine credentials: ' + String(e));
      }
    });
  }

  // Settings open loads status; open path skips credential IPC (#14).
  window.RedmineSettings = { refreshStatus: refreshRedmineStatus };
  wireRedmineSettingsToolbarKeyboard();
  window.ensureRedmineSettingsToolbarKeyboard = wireRedmineSettingsToolbarKeyboard;
}

function mastodonSettingsInputAtMoveBoundary(input, direction) {
  if (!input || input.tagName !== 'INPUT') return true;
  if (direction > 0) {
    const len = (input.value || '').length;
    return input.selectionStart === len && input.selectionEnd === len;
  }
  return input.selectionStart === 0 && input.selectionEnd === 0;
}

function isMastodonSettingsInput(el) {
  return el?.id === 'mastodon-url-input' || el?.id === 'mastodon-token-input';
}

/** Focusable Settings Mastodon toolbar items (URL · token · Save · Clear). */
function getMastodonSettingsToolbarItems(wrap) {
  const container = wrap || document.getElementById('mastodon-setting');
  if (!container) return [];
  const ids = [
    'mastodon-url-input',
    'mastodon-token-input',
    'mastodon-save',
    'mastodon-clear',
  ];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !container.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || container.contains(el);
    });
}

function refreshMastodonSettingsToolbarRovingTabindex(wrap, preferred) {
  const container = wrap || document.getElementById('mastodon-setting');
  const items = getMastodonSettingsToolbarItems(container);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across the Mastodon URL, token, Save, and Clear when Settings is open. */
/* Settings Credentials: Tab-first Mastodon tip (Brave / Redmine / MCP parity). */
const MASTODON_SETTINGS_TOOLBAR_KB_HINT =
  'Tab URL · token · Save · Clear · ← → / h l · Home/End · arrows at URL/token edges · edges jump to Redmine or MCP';

/**
 * Theme HTML ships the hint under the URL field, token field, Save, and Clear.
 * It stays hidden until Settings is open. Create it only on older shells.
 */
function ensureMastodonSettingsToolbarKbHint(wrap) {
  const container = wrap || document.getElementById('mastodon-setting');
  if (!container) return;
  const actions = container.querySelector('.mastodon-actions');
  if (!actions) return;
  let hint = actions.querySelector('.mastodon-settings-toolbar-kb-hint');
  const settingsOpen =
    typeof window.isSettingsModalOpen === 'function' &&
    window.isSettingsModalOpen();
  if (!settingsOpen) {
    if (hint) hint.hidden = true;
    return;
  }
  const items = getMastodonSettingsToolbarItems(container);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'mastodon-settings-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    actions.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = MASTODON_SETTINGS_TOOLBAR_KB_HINT;
}

/** Mastodon URL first ← Redmine Clear, else footer version, when Settings is open. */
function tryChainMastodonSettingsToolbarUrlBack() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('redmine-clear')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Mastodon Clear last → MCP URL, else footer version, when Settings is open. */
function tryChainMastodonSettingsToolbarClearForward() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('mcp-url-input')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/**
 * Settings Mastodon toolbar keyboard — focus URL · token · Save · Clear,
 * then ←→ / h l / Home/End (Redmine settings toolbar parity).
 */
function wireMastodonSettingsToolbarKeyboard(wrap) {
  const container = wrap || document.getElementById('mastodon-setting');
  if (!container) return;
  ensureMastodonSettingsToolbarKbHint(container);
  refreshMastodonSettingsToolbarRovingTabindex(container);
  if (container.dataset.mastodonSettingsToolbarKbWired === '1') return;
  container.dataset.mastodonSettingsToolbarKbWired = '1';
  if (!container.getAttribute('role')) container.setAttribute('role', 'toolbar');
  if (!container.getAttribute('aria-label')) {
    container.setAttribute('aria-label', 'Mastodon URL and access token');
  }
  container.addEventListener('focusin', (e) => {
    const items = getMastodonSettingsToolbarItems(container);
    if (items.includes(e.target)) {
      refreshMastodonSettingsToolbarRovingTabindex(container, e.target);
      ensureMastodonSettingsToolbarKbHint(container);
    }
  });
  container.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getMastodonSettingsToolbarItems(container);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        isMastodonSettingsInput(active) ||
        active?.id === 'mastodon-save' ||
        active?.id === 'mastodon-clear'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (isMastodonSettingsInput(active) && !mastodonSettingsInputAtMoveBoundary(active, 1)) {
        return;
      }
      if (idx === items.length - 1) {
        if (tryChainMastodonSettingsToolbarClearForward()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (back) {
      if (isMastodonSettingsInput(active) && !mastodonSettingsInputAtMoveBoundary(active, -1)) {
        return;
      }
      if (idx === 0) {
        if (tryChainMastodonSettingsToolbarUrlBack()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshMastodonSettingsToolbarRovingTabindex(container, items[next]);
    items[next].focus();
    if (isMastodonSettingsInput(items[next]) && typeof items[next].setSelectionRange === 'function') {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

function updateMastodonConfigStatus(statusText, elId) {
  const el = document.getElementById(elId || 'mastodon-settings-status');
  if (el) el.textContent = statusText;
}

async function refreshMastodonStatus() {
  // Parked: skip settings-status IPC + glance paint (#14).
  if (windowWorkPaused()) return;
  const invoke = getInvoke();
  if (!invoke) {
    updateMastodonConfigStatus('None yet');
    return;
  }
  try {
    const st = await invoke('get_mastodon_settings_status');
    // Alt-tab during get_mastodon_settings_status: drop status/glance paint (#14).
    if (windowWorkPaused()) return;
    const url = !!(st && st.url);
    const token = !!(st && st.token);
    if (url && token) updateMastodonConfigStatus('Ready');
    else if (url) updateMastodonConfigStatus('URL set · no token');
    else if (token) updateMastodonConfigStatus('Token set · no URL');
    else updateMastodonConfigStatus('Not set');
  } catch (_) {
    if (windowWorkPaused()) return;
    updateMastodonConfigStatus('None yet');
  }
  if (windowWorkPaused()) return;
  if (typeof window.applySettingsMastodonAttentionGlanceState === 'function') {
    window.applySettingsMastodonAttentionGlanceState();
  }
}

/** Settings: Save / Clear Mastodon instance URL + access token (Redmine parity). */
function initMastodonSettings() {
  const saveBtn = document.getElementById('mastodon-save');
  const clearBtn = document.getElementById('mastodon-clear');
  const urlInput = document.getElementById('mastodon-url-input');
  const tokenInput = document.getElementById('mastodon-token-input');
  let mastodonBusy = false;

  function setMastodonBusy(busy, which) {
    mastodonBusy = !!busy;
    if (saveBtn) {
      saveBtn.disabled = !!busy;
      if (busy && which === 'save') {
        saveBtn.classList.remove('is-just-saved');
        if (saveBtn._saveFlashOriginalLabel == null) {
          saveBtn._saveFlashOriginalLabel = saveBtn.textContent || 'Save';
        }
        saveBtn.textContent = 'Saving…';
      } else if (!busy && !saveBtn.classList.contains('is-just-saved')) {
        saveBtn.textContent = saveBtn._saveFlashOriginalLabel || 'Save';
        saveBtn._saveFlashOriginalLabel = null;
      }
    }
    if (clearBtn) {
      clearBtn.disabled = !!busy;
      if (busy && which === 'clear') {
        clearBtn.classList.remove('is-just-saved');
        if (clearBtn._saveFlashOriginalLabel == null) {
          clearBtn._saveFlashOriginalLabel = clearBtn.textContent || 'Clear';
        }
        clearBtn.textContent = 'Clearing…';
      } else if (!busy && !clearBtn.classList.contains('is-just-saved')) {
        clearBtn.textContent = clearBtn._saveFlashOriginalLabel || 'Clear';
        clearBtn._saveFlashOriginalLabel = null;
      }
    }
  }

  function flashMastodonBtn(btn, savedLabel) {
    if (!btn) return;
    if (typeof flashSaveButton === 'function') {
      flashSaveButton(btn, { savedLabel, durationMs: 1600 });
      return;
    }
    const prev = btn._saveFlashOriginalLabel || btn.textContent;
    btn.classList.add('is-just-saved');
    btn.textContent = savedLabel;
    setTimeout(() => {
      btn.classList.remove('is-just-saved');
      btn.textContent = prev;
      btn._saveFlashOriginalLabel = null;
    }, 1600);
  }

  if (saveBtn && (urlInput || tokenInput)) {
    saveBtn.addEventListener('click', async () => {
      if (mastodonBusy) return;
      if (saveBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      const url = (urlInput && urlInput.value.trim()) || '';
      const token = (tokenInput && tokenInput.value.trim()) || '';
      if (!url && !token) {
        alert('Paste a Mastodon instance URL and/or access token first.');
        return;
      }
      setMastodonBusy(true, 'save');
      try {
        if (url) {
          await invoke('store_credential', {
            request: { account: MASTODON_URL_KEYCHAIN_ACCOUNT, password: url },
          });
          if (urlInput) urlInput.value = '';
        }
        if (token) {
          await invoke('store_credential', {
            request: {
              account: MASTODON_TOKEN_KEYCHAIN_ACCOUNT,
              password: token,
            },
          });
          if (tokenInput) tokenInput.value = '';
        }
        setMastodonBusy(false);
        flashMastodonBtn(saveBtn, 'Saved');
        await refreshMastodonStatus();
      } catch (e) {
        console.error('Mastodon save:', e);
        setMastodonBusy(false);
        alert('Could not save Mastodon credentials: ' + String(e));
      }
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (mastodonBusy) return;
      if (clearBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      setMastodonBusy(true, 'clear');
      try {
        try {
          await invoke('delete_credential', {
            account: MASTODON_URL_KEYCHAIN_ACCOUNT,
          });
        } catch (_) {
          /* missing ok */
        }
        try {
          await invoke('delete_credential', {
            account: MASTODON_TOKEN_KEYCHAIN_ACCOUNT,
          });
        } catch (_) {
          /* missing ok */
        }
        if (urlInput) urlInput.value = '';
        if (tokenInput) tokenInput.value = '';
        setMastodonBusy(false);
        flashMastodonBtn(clearBtn, 'Cleared');
        await refreshMastodonStatus();
      } catch (e) {
        console.error('Mastodon clear:', e);
        setMastodonBusy(false);
        alert('Could not clear Mastodon credentials: ' + String(e));
      }
    });
  }

  // Settings open loads status; open path skips credential IPC (#14).
  window.MastodonSettings = { refreshStatus: refreshMastodonStatus };
  wireMastodonSettingsToolbarKeyboard();
  window.ensureMastodonSettingsToolbarKeyboard = wireMastodonSettingsToolbarKeyboard;
}

function mcpSettingsInputAtMoveBoundary(input, direction) {
  if (!input || input.tagName !== 'INPUT') return true;
  if (direction > 0) {
    const len = (input.value || '').length;
    return input.selectionStart === len && input.selectionEnd === len;
  }
  return input.selectionStart === 0 && input.selectionEnd === 0;
}

function isMcpSettingsInput(el) {
  return el?.id === 'mcp-url-input' || el?.id === 'mcp-stdio-input';
}

/** Focusable Settings MCP toolbar items (URL · stdio · Save · Clear). */
function getMcpSettingsToolbarItems(wrap) {
  const container = wrap || document.getElementById('mcp-setting');
  if (!container) return [];
  const ids = ['mcp-url-input', 'mcp-stdio-input', 'mcp-save', 'mcp-clear'];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !container.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || container.contains(el);
    });
}

function refreshMcpSettingsToolbarRovingTabindex(wrap, preferred) {
  const container = wrap || document.getElementById('mcp-setting');
  const items = getMcpSettingsToolbarItems(container);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across the MCP URL, stdio, Save, and Clear when Settings is open. */
/* Settings Credentials: Tab-first MCP tip (Brave / Redmine parity). */
const MCP_SETTINGS_TOOLBAR_KB_HINT =
  'Tab URL · stdio · Save · Clear · ← → / h l · Home/End · arrows at URL/stdio edges · edges jump to Mastodon or Browser';

/**
 * Theme HTML ships the hint under the URL field, stdio field, Save, and Clear.
 * It stays hidden until Settings is open. Create it only on older shells.
 */
function ensureMcpSettingsToolbarKbHint(wrap) {
  const container = wrap || document.getElementById('mcp-setting');
  if (!container) return;
  const actions = container.querySelector('.mcp-actions');
  if (!actions) return;
  let hint = actions.querySelector('.mcp-settings-toolbar-kb-hint');
  const settingsOpen =
    typeof window.isSettingsModalOpen === 'function' &&
    window.isSettingsModalOpen();
  if (!settingsOpen) {
    if (hint) hint.hidden = true;
    return;
  }
  const items = getMcpSettingsToolbarItems(container);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'mcp-settings-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    actions.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = MCP_SETTINGS_TOOLBAR_KB_HINT;
}

/** MCP URL first ← Mastodon Clear, else footer version, when Settings is open. */
function tryChainMcpSettingsToolbarUrlBack() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('mastodon-clear')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** MCP Clear last → Browser path, else footer version, when Settings is open. */
function tryChainMcpSettingsToolbarClearForward() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('browser-chromium-path-input')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/**
 * Settings MCP toolbar keyboard — focus URL · stdio · Save · Clear,
 * then ←→ / h l / Home/End (Mastodon settings toolbar parity).
 */
function wireMcpSettingsToolbarKeyboard(wrap) {
  const container = wrap || document.getElementById('mcp-setting');
  if (!container) return;
  ensureMcpSettingsToolbarKbHint(container);
  refreshMcpSettingsToolbarRovingTabindex(container);
  if (container.dataset.mcpSettingsToolbarKbWired === '1') return;
  container.dataset.mcpSettingsToolbarKbWired = '1';
  if (!container.getAttribute('role')) container.setAttribute('role', 'toolbar');
  if (!container.getAttribute('aria-label')) {
    container.setAttribute('aria-label', 'MCP URL and stdio command');
  }
  container.addEventListener('focusin', (e) => {
    const items = getMcpSettingsToolbarItems(container);
    if (items.includes(e.target)) {
      refreshMcpSettingsToolbarRovingTabindex(container, e.target);
      ensureMcpSettingsToolbarKbHint(container);
    }
  });
  container.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getMcpSettingsToolbarItems(container);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        isMcpSettingsInput(active) ||
        active?.id === 'mcp-save' ||
        active?.id === 'mcp-clear'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (isMcpSettingsInput(active) && !mcpSettingsInputAtMoveBoundary(active, 1)) {
        return;
      }
      if (idx === items.length - 1) {
        if (tryChainMcpSettingsToolbarClearForward()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (back) {
      if (isMcpSettingsInput(active) && !mcpSettingsInputAtMoveBoundary(active, -1)) {
        return;
      }
      if (idx === 0) {
        if (tryChainMcpSettingsToolbarUrlBack()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshMcpSettingsToolbarRovingTabindex(container, items[next]);
    items[next].focus();
    if (isMcpSettingsInput(items[next]) && typeof items[next].setSelectionRange === 'function') {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

function updateMcpConfigStatus(statusText, elId) {
  const el = document.getElementById(elId || 'mcp-settings-status');
  if (el) el.textContent = statusText;
}

async function refreshMcpStatus() {
  // Parked: skip settings-status IPC + glance paint (#14).
  if (windowWorkPaused()) return;
  const invoke = getInvoke();
  if (!invoke) {
    updateMcpConfigStatus('None yet');
    return;
  }
  try {
    const st = await invoke('get_mcp_settings_status');
    // Alt-tab during get_mcp_settings_status: drop status/glance paint (#14).
    if (windowWorkPaused()) return;
    const url = !!(st && st.url);
    const stdio = !!(st && st.stdio);
    if (url && stdio) updateMcpConfigStatus('Ready · URL + stdio');
    else if (stdio) updateMcpConfigStatus('Ready · stdio');
    else if (url) updateMcpConfigStatus('Ready · URL');
    else updateMcpConfigStatus('Not set');
  } catch (_) {
    if (windowWorkPaused()) return;
    updateMcpConfigStatus('None yet');
  }
  if (windowWorkPaused()) return;
  if (typeof window.applySettingsMcpAttentionGlanceState === 'function') {
    window.applySettingsMcpAttentionGlanceState();
  }
}

/** Settings: Save / Clear MCP HTTP URL and/or stdio (Mastodon parity). */
function initMcpSettings() {
  const saveBtn = document.getElementById('mcp-save');
  const clearBtn = document.getElementById('mcp-clear');
  const urlInput = document.getElementById('mcp-url-input');
  const stdioInput = document.getElementById('mcp-stdio-input');
  let mcpBusy = false;

  function setMcpBusy(busy, which) {
    mcpBusy = !!busy;
    if (saveBtn) {
      saveBtn.disabled = !!busy;
      if (busy && which === 'save') {
        saveBtn.classList.remove('is-just-saved');
        if (saveBtn._saveFlashOriginalLabel == null) {
          saveBtn._saveFlashOriginalLabel = saveBtn.textContent || 'Save';
        }
        saveBtn.textContent = 'Saving…';
      } else if (!busy && !saveBtn.classList.contains('is-just-saved')) {
        saveBtn.textContent = saveBtn._saveFlashOriginalLabel || 'Save';
        saveBtn._saveFlashOriginalLabel = null;
      }
    }
    if (clearBtn) {
      clearBtn.disabled = !!busy;
      if (busy && which === 'clear') {
        clearBtn.classList.remove('is-just-saved');
        if (clearBtn._saveFlashOriginalLabel == null) {
          clearBtn._saveFlashOriginalLabel = clearBtn.textContent || 'Clear';
        }
        clearBtn.textContent = 'Clearing…';
      } else if (!busy && !clearBtn.classList.contains('is-just-saved')) {
        clearBtn.textContent = clearBtn._saveFlashOriginalLabel || 'Clear';
        clearBtn._saveFlashOriginalLabel = null;
      }
    }
  }

  function flashMcpBtn(btn, savedLabel) {
    if (!btn) return;
    if (typeof flashSaveButton === 'function') {
      flashSaveButton(btn, { savedLabel, durationMs: 1600 });
      return;
    }
    const prev = btn._saveFlashOriginalLabel || btn.textContent;
    btn.classList.add('is-just-saved');
    btn.textContent = savedLabel;
    setTimeout(() => {
      btn.classList.remove('is-just-saved');
      btn.textContent = prev;
      btn._saveFlashOriginalLabel = null;
    }, 1600);
  }

  if (saveBtn && (urlInput || stdioInput)) {
    saveBtn.addEventListener('click', async () => {
      if (mcpBusy) return;
      if (saveBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      const url = (urlInput && urlInput.value.trim()) || '';
      const stdio = (stdioInput && stdioInput.value.trim()) || '';
      if (!url && !stdio) {
        alert('Paste an MCP HTTP/SSE URL and/or a stdio cmd|args string first.');
        return;
      }
      setMcpBusy(true, 'save');
      try {
        if (url) {
          await invoke('store_credential', {
            request: { account: MCP_URL_KEYCHAIN_ACCOUNT, password: url },
          });
          if (urlInput) urlInput.value = '';
        }
        if (stdio) {
          await invoke('store_credential', {
            request: {
              account: MCP_STDIO_KEYCHAIN_ACCOUNT,
              password: stdio,
            },
          });
          if (stdioInput) stdioInput.value = '';
        }
        setMcpBusy(false);
        flashMcpBtn(saveBtn, 'Saved');
        await refreshMcpStatus();
      } catch (e) {
        console.error('MCP save:', e);
        setMcpBusy(false);
        alert('Could not save MCP credentials: ' + String(e));
      }
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (mcpBusy) return;
      if (clearBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      setMcpBusy(true, 'clear');
      try {
        try {
          await invoke('delete_credential', {
            account: MCP_URL_KEYCHAIN_ACCOUNT,
          });
        } catch (_) {
          /* missing ok */
        }
        try {
          await invoke('delete_credential', {
            account: MCP_STDIO_KEYCHAIN_ACCOUNT,
          });
        } catch (_) {
          /* missing ok */
        }
        if (urlInput) urlInput.value = '';
        if (stdioInput) stdioInput.value = '';
        setMcpBusy(false);
        flashMcpBtn(clearBtn, 'Cleared');
        await refreshMcpStatus();
      } catch (e) {
        console.error('MCP clear:', e);
        setMcpBusy(false);
        alert('Could not clear MCP credentials: ' + String(e));
      }
    });
  }

  // Settings open loads status; open path skips credential IPC (#14).
  window.McpSettings = { refreshStatus: refreshMcpStatus };
  wireMcpSettingsToolbarKeyboard();
  window.ensureMcpSettingsToolbarKeyboard = wireMcpSettingsToolbarKeyboard;
}

function browserSettingsInputAtMoveBoundary(input, direction) {
  if (!input || input.tagName !== 'INPUT') return true;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  if (start == null || end == null) return true;
  if (direction > 0) {
    const len = (input.value || '').length;
    return start === len && end === len;
  }
  return start === 0 && end === 0;
}

function isBrowserSettingsInput(el) {
  return el?.id === 'browser-chromium-path-input' || el?.id === 'browser-cdp-port-input';
}

/** Focusable Settings Browser toolbar items (path · port · Save · Clear). */
function getBrowserSettingsToolbarItems(wrap) {
  const container = wrap || document.getElementById('browser-setting');
  if (!container) return [];
  const ids = [
    'browser-chromium-path-input',
    'browser-cdp-port-input',
    'browser-save',
    'browser-clear',
  ];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !container.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || container.contains(el);
    });
}

function refreshBrowserSettingsToolbarRovingTabindex(wrap, preferred) {
  const container = wrap || document.getElementById('browser-setting');
  const items = getBrowserSettingsToolbarItems(container);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across the Browser path, port, Save, and Clear when Settings is open. */
/* Settings Credentials: Tab-first Browser tip (Brave / Mastodon / MCP parity). */
const BROWSER_SETTINGS_TOOLBAR_KB_HINT =
  'Tab path · port · Save · Clear · ← → / h l · Home/End · arrows at path/port edges · edges jump to MCP or Cursor';

/**
 * Theme HTML ships the hint under the path field, port field, Save, and Clear.
 * It stays hidden until Settings is open. Create it only on older shells.
 */
function ensureBrowserSettingsToolbarKbHint(wrap) {
  const container = wrap || document.getElementById('browser-setting');
  if (!container) return;
  const actions = container.querySelector('.browser-actions');
  if (!actions) return;
  let hint = actions.querySelector('.browser-settings-toolbar-kb-hint');
  const settingsOpen =
    typeof window.isSettingsModalOpen === 'function' &&
    window.isSettingsModalOpen();
  if (!settingsOpen) {
    if (hint) hint.hidden = true;
    return;
  }
  const items = getBrowserSettingsToolbarItems(container);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'browser-settings-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    actions.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = BROWSER_SETTINGS_TOOLBAR_KB_HINT;
}

/** Browser path first ← MCP Clear, else footer version, when Settings is open. */
function tryChainBrowserSettingsToolbarPathBack() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('mcp-clear')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Browser Clear last → Cursor workspace, else footer version, when Settings is open. */
function tryChainBrowserSettingsToolbarClearForward() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('cursor-agent-workspace-input')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/**
 * Settings Browser toolbar keyboard — focus path · port · Save · Clear,
 * then ←→ / h l / Home/End (MCP settings toolbar parity).
 */
function wireBrowserSettingsToolbarKeyboard(wrap) {
  const container = wrap || document.getElementById('browser-setting');
  if (!container) return;
  ensureBrowserSettingsToolbarKbHint(container);
  refreshBrowserSettingsToolbarRovingTabindex(container);
  if (container.dataset.browserSettingsToolbarKbWired === '1') return;
  container.dataset.browserSettingsToolbarKbWired = '1';
  if (!container.getAttribute('role')) container.setAttribute('role', 'toolbar');
  if (!container.getAttribute('aria-label')) {
    container.setAttribute('aria-label', 'Browser path and CDP port');
  }
  container.addEventListener('focusin', (e) => {
    const items = getBrowserSettingsToolbarItems(container);
    if (items.includes(e.target)) {
      refreshBrowserSettingsToolbarRovingTabindex(container, e.target);
      ensureBrowserSettingsToolbarKbHint(container);
    }
  });
  container.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getBrowserSettingsToolbarItems(container);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        isBrowserSettingsInput(active) ||
        active?.id === 'browser-save' ||
        active?.id === 'browser-clear'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (isBrowserSettingsInput(active) && !browserSettingsInputAtMoveBoundary(active, 1)) {
        return;
      }
      if (idx === items.length - 1) {
        if (tryChainBrowserSettingsToolbarClearForward()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (back) {
      if (isBrowserSettingsInput(active) && !browserSettingsInputAtMoveBoundary(active, -1)) {
        return;
      }
      if (idx === 0) {
        if (tryChainBrowserSettingsToolbarPathBack()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshBrowserSettingsToolbarRovingTabindex(container, items[next]);
    items[next].focus();
    if (isBrowserSettingsInput(items[next]) && typeof items[next].setSelectionRange === 'function') {
      try {
        const len = (items[next].value || '').length;
        items[next].setSelectionRange(len, len);
      } catch (_) {
        /* number inputs have no caret */
      }
    }
  });
}

function updateBrowserConfigStatus(statusText, elId) {
  const el = document.getElementById(elId || 'browser-settings-status');
  if (el) el.textContent = statusText;
}

async function refreshBrowserStatus() {
  // Parked: skip settings-status IPC + glance paint (#14).
  if (windowWorkPaused()) return;
  const invoke = getInvoke();
  if (!invoke) {
    updateBrowserConfigStatus('None yet');
    return;
  }
  try {
    const st = await invoke('get_browser_settings_status');
    // Alt-tab during get_browser_settings_status: drop status/glance paint (#14).
    if (windowWorkPaused()) return;
    const tools = !(st && st.toolsEnabled === false);
    const ready = !!(st && st.ready);
    const exists = !!(st && st.pathExists);
    const port = (st && st.port) || 9222;
    const short = (st && st.pathDisplay) || 'Chromium';
    const configured = !!(st && st.pathConfigured);
    if (!tools) {
      updateBrowserConfigStatus(`Off · CDP ${port}`);
    } else if (ready) {
      updateBrowserConfigStatus(
        configured
          ? `Ready · CDP ${port} · ${short}`
          : `Ready · CDP ${port} · ${short} (default)`
      );
    } else if (!exists) {
      updateBrowserConfigStatus(
        configured
          ? `Not set · missing · CDP ${port}`
          : `Not set · install Chrome · CDP ${port}`
      );
    } else {
      updateBrowserConfigStatus(`Not set · CDP ${port}`);
    }
    const pathInput = document.getElementById('browser-chromium-path-input');
    const portInput = document.getElementById('browser-cdp-port-input');
    if (pathInput && configured && st.path && !pathInput.value) {
      pathInput.placeholder = st.path;
    }
    if (portInput && !portInput.value) {
      portInput.placeholder = String(port);
    }
  } catch (_) {
    if (windowWorkPaused()) return;
    updateBrowserConfigStatus('None yet');
  }
  if (windowWorkPaused()) return;
  if (typeof window.applySettingsBrowserAttentionGlanceState === 'function') {
    window.applySettingsBrowserAttentionGlanceState();
  }
}

/** Settings: Save / Clear Browser Chromium path + CDP port (MCP parity; config.json). */
function initBrowserSettings() {
  const saveBtn = document.getElementById('browser-save');
  const clearBtn = document.getElementById('browser-clear');
  const pathInput = document.getElementById('browser-chromium-path-input');
  const portInput = document.getElementById('browser-cdp-port-input');
  let browserBusy = false;

  function setBrowserBusy(busy, which) {
    browserBusy = !!busy;
    if (saveBtn) {
      saveBtn.disabled = !!busy;
      if (busy && which === 'save') {
        saveBtn.classList.remove('is-just-saved');
        if (saveBtn._saveFlashOriginalLabel == null) {
          saveBtn._saveFlashOriginalLabel = saveBtn.textContent || 'Save';
        }
        saveBtn.textContent = 'Saving…';
      } else if (!busy && !saveBtn.classList.contains('is-just-saved')) {
        saveBtn.textContent = saveBtn._saveFlashOriginalLabel || 'Save';
        saveBtn._saveFlashOriginalLabel = null;
      }
    }
    if (clearBtn) {
      clearBtn.disabled = !!busy;
      if (busy && which === 'clear') {
        clearBtn.classList.remove('is-just-saved');
        if (clearBtn._saveFlashOriginalLabel == null) {
          clearBtn._saveFlashOriginalLabel = clearBtn.textContent || 'Clear';
        }
        clearBtn.textContent = 'Clearing…';
      } else if (!busy && !clearBtn.classList.contains('is-just-saved')) {
        clearBtn.textContent = clearBtn._saveFlashOriginalLabel || 'Clear';
        clearBtn._saveFlashOriginalLabel = null;
      }
    }
  }

  function flashBrowserBtn(btn, savedLabel) {
    if (!btn) return;
    if (typeof flashSaveButton === 'function') {
      flashSaveButton(btn, { savedLabel, durationMs: 1600 });
      return;
    }
    const prev = btn._saveFlashOriginalLabel || btn.textContent;
    btn.classList.add('is-just-saved');
    btn.textContent = savedLabel;
    setTimeout(() => {
      btn.classList.remove('is-just-saved');
      btn.textContent = prev;
      btn._saveFlashOriginalLabel = null;
    }, 1600);
  }

  if (saveBtn && (pathInput || portInput)) {
    saveBtn.addEventListener('click', async () => {
      if (browserBusy) return;
      if (saveBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      const path = (pathInput && pathInput.value.trim()) || '';
      const portRaw = (portInput && portInput.value.trim()) || '';
      let port = null;
      if (portRaw) {
        const n = parseInt(portRaw, 10);
        if (!Number.isFinite(n) || n < 1024 || n > 65535) {
          alert('CDP port must be an integer from 1024 to 65535.');
          return;
        }
        port = n;
      }
      if (!path && port == null) {
        alert('Paste a Chromium path and/or a CDP port first.');
        return;
      }
      setBrowserBusy(true, 'save');
      try {
        await invoke('save_browser_settings', {
          chromiumPath: path || null,
          cdpPort: port,
        });
        if (pathInput) pathInput.value = '';
        if (portInput) portInput.value = '';
        setBrowserBusy(false);
        flashBrowserBtn(saveBtn, 'Saved');
        await refreshBrowserStatus();
      } catch (e) {
        console.error('Browser save:', e);
        setBrowserBusy(false);
        alert('Could not save Browser settings: ' + String(e));
      }
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (browserBusy) return;
      if (clearBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      setBrowserBusy(true, 'clear');
      try {
        await invoke('clear_browser_settings');
        if (pathInput) pathInput.value = '';
        if (portInput) portInput.value = '';
        setBrowserBusy(false);
        flashBrowserBtn(clearBtn, 'Cleared');
        await refreshBrowserStatus();
      } catch (e) {
        console.error('Browser clear:', e);
        setBrowserBusy(false);
        alert('Could not clear Browser settings: ' + String(e));
      }
    });
  }

  // Settings open loads status; open path skips credential IPC (#14).
  window.BrowserSettings = { refreshStatus: refreshBrowserStatus };
  wireBrowserSettingsToolbarKeyboard();
  window.ensureBrowserSettingsToolbarKeyboard = wireBrowserSettingsToolbarKeyboard;
}

function updateCursorAgentConfigStatus(statusText, elId) {
  const el = document.getElementById(elId || 'cursor-agent-settings-status');
  if (el) el.textContent = statusText;
}

async function refreshCursorAgentStatus() {
  // Parked: skip settings-status IPC + glance paint (#14).
  if (windowWorkPaused()) return;
  const invoke = getInvoke();
  if (!invoke) {
    updateCursorAgentConfigStatus('None yet');
    return;
  }
  try {
    const st = await invoke('get_cursor_agent_settings_status');
    // Alt-tab during get_cursor_agent_settings_status: drop status/glance paint (#14).
    if (windowWorkPaused()) return;
    const ready = !!(st && st.ready);
    const execConfigured = !!(st && st.executableConfigured);
    const wsConfigured = !!(st && st.workspaceConfigured);
    const wsShort = (st && st.workspaceDisplay) || 'workspace';
    const execShort = (st && st.executableDisplay) || 'cursor-agent';
    if (ready) {
      updateCursorAgentConfigStatus(
        execConfigured
          ? `Ready · ${execShort} · ${wsShort}`
          : `Ready · ${execShort} on PATH · ${wsShort}`
      );
    } else {
      updateCursorAgentConfigStatus(
        execConfigured
          ? `Not set · missing · ${execShort}`
          : 'Not set · install cursor-agent or set path'
      );
    }
    const wsInput = document.getElementById('cursor-agent-workspace-input');
    const exeInput = document.getElementById('cursor-agent-executable-input');
    if (wsInput && st && st.workspace) {
      wsInput.placeholder = st.workspace;
    }
    if (exeInput) {
      if (execConfigured && st.executable) {
        exeInput.placeholder = st.executable;
      } else {
        exeInput.placeholder = 'cursor-agent (PATH) or /full/path';
      }
    }
    void wsConfigured;
  } catch (_) {
    if (windowWorkPaused()) return;
    updateCursorAgentConfigStatus('None yet');
  }
  if (windowWorkPaused()) return;
  if (typeof window.applySettingsCursorAgentAttentionGlanceState === 'function') {
    window.applySettingsCursorAgentAttentionGlanceState();
  }
}

function cursorAgentSettingsInputAtMoveBoundary(input, direction) {
  if (!input || input.tagName !== 'INPUT') return true;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  if (start == null || end == null) return true;
  if (direction > 0) {
    const len = (input.value || '').length;
    return start === len && end === len;
  }
  return start === 0 && end === 0;
}

function isCursorAgentSettingsInput(el) {
  return (
    el?.id === 'cursor-agent-workspace-input' ||
    el?.id === 'cursor-agent-executable-input'
  );
}

/** Focusable Settings Cursor agent toolbar items (workspace · executable · Save · Clear). */
function getCursorAgentSettingsToolbarItems(wrap) {
  const container = wrap || document.getElementById('cursor-agent-setting');
  if (!container) return [];
  const ids = [
    'cursor-agent-workspace-input',
    'cursor-agent-executable-input',
    'cursor-agent-save',
    'cursor-agent-clear',
  ];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !container.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || container.contains(el);
    });
}

function refreshCursorAgentSettingsToolbarRovingTabindex(wrap, preferred) {
  const container = wrap || document.getElementById('cursor-agent-setting');
  const items = getCursorAgentSettingsToolbarItems(container);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across the Cursor workspace, executable, Save, and Clear when Settings is open. */
/* Settings Credentials: Tab-first Cursor Agent tip (Brave / Browser / MCP parity). */
const CURSOR_AGENT_SETTINGS_TOOLBAR_KB_HINT =
  'Tab workspace · executable · Save · Clear · ← → / h l · Home/End · arrows at workspace/executable edges · edges jump to Browser or Telegram';

/**
 * Theme HTML ships the hint under the workspace field, executable field, Save, and Clear.
 * It stays hidden until Settings is open. Create it only on older shells.
 */
function ensureCursorAgentSettingsToolbarKbHint(wrap) {
  const container = wrap || document.getElementById('cursor-agent-setting');
  if (!container) return;
  const actions = container.querySelector('.cursor-agent-actions');
  if (!actions) return;
  let hint = actions.querySelector('.cursor-agent-settings-toolbar-kb-hint');
  const settingsOpen =
    typeof window.isSettingsModalOpen === 'function' &&
    window.isSettingsModalOpen();
  if (!settingsOpen) {
    if (hint) hint.hidden = true;
    return;
  }
  const items = getCursorAgentSettingsToolbarItems(container);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'cursor-agent-settings-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    actions.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = CURSOR_AGENT_SETTINGS_TOOLBAR_KB_HINT;
}

/** Cursor workspace first ← Browser Clear, else footer version, when Settings is open. */
function tryChainCursorAgentSettingsToolbarWorkspaceBack() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('browser-clear')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Cursor Clear last → Telegram token, else footer version, when Settings is open. */
function tryChainCursorAgentSettingsToolbarClearForward() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('telegram-bot-token-input')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/**
 * Settings Cursor agent toolbar keyboard — focus workspace · executable · Save · Clear,
 * then ←→ / h l / Home/End (Browser settings toolbar parity).
 */
function wireCursorAgentSettingsToolbarKeyboard(wrap) {
  const container = wrap || document.getElementById('cursor-agent-setting');
  if (!container) return;
  ensureCursorAgentSettingsToolbarKbHint(container);
  refreshCursorAgentSettingsToolbarRovingTabindex(container);
  if (container.dataset.cursorAgentSettingsToolbarKbWired === '1') return;
  container.dataset.cursorAgentSettingsToolbarKbWired = '1';
  if (!container.getAttribute('role')) container.setAttribute('role', 'toolbar');
  if (!container.getAttribute('aria-label')) {
    container.setAttribute('aria-label', 'Cursor agent workspace and executable');
  }
  container.addEventListener('focusin', (e) => {
    const items = getCursorAgentSettingsToolbarItems(container);
    if (items.includes(e.target)) {
      refreshCursorAgentSettingsToolbarRovingTabindex(container, e.target);
      ensureCursorAgentSettingsToolbarKbHint(container);
    }
  });
  container.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getCursorAgentSettingsToolbarItems(container);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        isCursorAgentSettingsInput(active) ||
        active?.id === 'cursor-agent-save' ||
        active?.id === 'cursor-agent-clear'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (
        isCursorAgentSettingsInput(active) &&
        !cursorAgentSettingsInputAtMoveBoundary(active, 1)
      ) {
        return;
      }
      if (idx === items.length - 1) {
        if (tryChainCursorAgentSettingsToolbarClearForward()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (back) {
      if (
        isCursorAgentSettingsInput(active) &&
        !cursorAgentSettingsInputAtMoveBoundary(active, -1)
      ) {
        return;
      }
      if (idx === 0) {
        if (tryChainCursorAgentSettingsToolbarWorkspaceBack()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshCursorAgentSettingsToolbarRovingTabindex(container, items[next]);
    items[next].focus();
    if (
      isCursorAgentSettingsInput(items[next]) &&
      typeof items[next].setSelectionRange === 'function'
    ) {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

/** Settings: Save / Clear Cursor agent workspace + binary (Browser parity; config.json). */
function initCursorAgentSettings() {
  const saveBtn = document.getElementById('cursor-agent-save');
  const clearBtn = document.getElementById('cursor-agent-clear');
  const wsInput = document.getElementById('cursor-agent-workspace-input');
  const exeInput = document.getElementById('cursor-agent-executable-input');
  let cursorBusy = false;

  function setCursorBusy(busy, which) {
    cursorBusy = !!busy;
    if (saveBtn) {
      saveBtn.disabled = !!busy;
      if (busy && which === 'save') {
        saveBtn.classList.remove('is-just-saved');
        if (saveBtn._saveFlashOriginalLabel == null) {
          saveBtn._saveFlashOriginalLabel = saveBtn.textContent || 'Save';
        }
        saveBtn.textContent = 'Saving…';
      } else if (!busy && !saveBtn.classList.contains('is-just-saved')) {
        saveBtn.textContent = saveBtn._saveFlashOriginalLabel || 'Save';
        saveBtn._saveFlashOriginalLabel = null;
      }
    }
    if (clearBtn) {
      clearBtn.disabled = !!busy;
      if (busy && which === 'clear') {
        clearBtn.classList.remove('is-just-saved');
        if (clearBtn._saveFlashOriginalLabel == null) {
          clearBtn._saveFlashOriginalLabel = clearBtn.textContent || 'Clear';
        }
        clearBtn.textContent = 'Clearing…';
      } else if (!busy && !clearBtn.classList.contains('is-just-saved')) {
        clearBtn.textContent = clearBtn._saveFlashOriginalLabel || 'Clear';
        clearBtn._saveFlashOriginalLabel = null;
      }
    }
  }

  function flashCursorBtn(btn, savedLabel) {
    if (!btn) return;
    if (typeof flashSaveButton === 'function') {
      flashSaveButton(btn, { savedLabel, durationMs: 1600 });
      return;
    }
    const prev = btn._saveFlashOriginalLabel || btn.textContent;
    btn.classList.add('is-just-saved');
    btn.textContent = savedLabel;
    setTimeout(() => {
      btn.classList.remove('is-just-saved');
      btn.textContent = prev;
      btn._saveFlashOriginalLabel = null;
    }, 1600);
  }

  if (saveBtn && (wsInput || exeInput)) {
    saveBtn.addEventListener('click', async () => {
      if (cursorBusy) return;
      if (saveBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      const workspace = (wsInput && wsInput.value.trim()) || '';
      const executable = (exeInput && exeInput.value.trim()) || '';
      if (!workspace && !executable) {
        alert('Paste a workspace path and/or a cursor-agent binary path first.');
        return;
      }
      setCursorBusy(true, 'save');
      try {
        await invoke('save_cursor_agent_settings', {
          workspace: workspace || null,
          executable: executable || null,
        });
        if (wsInput) wsInput.value = '';
        if (exeInput) exeInput.value = '';
        setCursorBusy(false);
        flashCursorBtn(saveBtn, 'Saved');
        await refreshCursorAgentStatus();
      } catch (e) {
        console.error('Cursor agent save:', e);
        setCursorBusy(false);
        alert('Could not save Cursor agent settings: ' + String(e));
      }
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (cursorBusy) return;
      if (clearBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      setCursorBusy(true, 'clear');
      try {
        await invoke('clear_cursor_agent_settings');
        if (wsInput) wsInput.value = '';
        if (exeInput) exeInput.value = '';
        setCursorBusy(false);
        flashCursorBtn(clearBtn, 'Cleared');
        await refreshCursorAgentStatus();
      } catch (e) {
        console.error('Cursor agent clear:', e);
        setCursorBusy(false);
        alert('Could not clear Cursor agent settings: ' + String(e));
      }
    });
  }

  // Settings open loads status; open path skips credential IPC (#14).
  window.CursorAgentSettings = { refreshStatus: refreshCursorAgentStatus };
  wireCursorAgentSettingsToolbarKeyboard();
  window.ensureCursorAgentSettingsToolbarKeyboard = wireCursorAgentSettingsToolbarKeyboard;
}

function updateTelegramConfigStatus(statusText, elId) {
  const el = document.getElementById(elId || 'telegram-settings-status');
  if (el) el.textContent = statusText;
}

async function refreshTelegramStatus() {
  // Parked: skip settings-status IPC + glance paint (#14).
  if (windowWorkPaused()) return;
  const invoke = getInvoke();
  if (!invoke) {
    updateTelegramConfigStatus('None yet');
    return;
  }
  try {
    const st = await invoke('get_telegram_settings_status');
    // Alt-tab during get_telegram_settings_status: drop status/glance paint (#14).
    if (windowWorkPaused()) return;
    const token = !!(st && st.token);
    const chat = !!(st && st.chat);
    if (token && chat) updateTelegramConfigStatus('Ready');
    else if (token) updateTelegramConfigStatus('Token set · no chat id');
    else if (chat) updateTelegramConfigStatus('Chat id set · no token');
    else updateTelegramConfigStatus('Not set');
  } catch (_) {
    if (windowWorkPaused()) return;
    updateTelegramConfigStatus('None yet');
  }
  if (windowWorkPaused()) return;
  if (typeof window.applySettingsTelegramAttentionGlanceState === 'function') {
    window.applySettingsTelegramAttentionGlanceState();
  }
}

/** Settings: Save / Clear Telegram bot token + chat id (Mastodon parity; Keychain + channel register). */
function initTelegramSettings() {
  const saveBtn = document.getElementById('telegram-save');
  const clearBtn = document.getElementById('telegram-clear');
  const tokenInput = document.getElementById('telegram-bot-token-input');
  const chatInput = document.getElementById('telegram-chat-id-input');
  let telegramBusy = false;

  function setTelegramBusy(busy, which) {
    telegramBusy = !!busy;
    if (saveBtn) {
      saveBtn.disabled = !!busy;
      if (busy && which === 'save') {
        saveBtn.classList.remove('is-just-saved');
        if (saveBtn._saveFlashOriginalLabel == null) {
          saveBtn._saveFlashOriginalLabel = saveBtn.textContent || 'Save';
        }
        saveBtn.textContent = 'Saving…';
      } else if (!busy && !saveBtn.classList.contains('is-just-saved')) {
        saveBtn.textContent = saveBtn._saveFlashOriginalLabel || 'Save';
        saveBtn._saveFlashOriginalLabel = null;
      }
    }
    if (clearBtn) {
      clearBtn.disabled = !!busy;
      if (busy && which === 'clear') {
        clearBtn.classList.remove('is-just-saved');
        if (clearBtn._saveFlashOriginalLabel == null) {
          clearBtn._saveFlashOriginalLabel = clearBtn.textContent || 'Clear';
        }
        clearBtn.textContent = 'Clearing…';
      } else if (!busy && !clearBtn.classList.contains('is-just-saved')) {
        clearBtn.textContent = clearBtn._saveFlashOriginalLabel || 'Clear';
        clearBtn._saveFlashOriginalLabel = null;
      }
    }
  }

  function flashTelegramBtn(btn, savedLabel) {
    if (!btn) return;
    if (typeof flashSaveButton === 'function') {
      flashSaveButton(btn, { savedLabel, durationMs: 1600 });
      return;
    }
    const prev = btn._saveFlashOriginalLabel || btn.textContent;
    btn.classList.add('is-just-saved');
    btn.textContent = savedLabel;
    setTimeout(() => {
      btn.classList.remove('is-just-saved');
      btn.textContent = prev;
      btn._saveFlashOriginalLabel = null;
    }, 1600);
  }

  if (saveBtn && (tokenInput || chatInput)) {
    saveBtn.addEventListener('click', async () => {
      if (telegramBusy) return;
      if (saveBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      const botToken = (tokenInput && tokenInput.value.trim()) || '';
      const chatId = (chatInput && chatInput.value.trim()) || '';
      if (!botToken && !chatId) {
        alert('Paste a Telegram bot token and/or chat id first.');
        return;
      }
      setTelegramBusy(true, 'save');
      try {
        await invoke('save_telegram_alert_settings', {
          botToken: botToken || null,
          chatId: chatId || null,
        });
        if (tokenInput) tokenInput.value = '';
        if (chatInput) chatInput.value = '';
        setTelegramBusy(false);
        flashTelegramBtn(saveBtn, 'Saved');
        await refreshTelegramStatus();
      } catch (e) {
        console.error('Telegram save:', e);
        setTelegramBusy(false);
        alert('Could not save Telegram settings: ' + String(e));
      }
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (telegramBusy) return;
      if (clearBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      setTelegramBusy(true, 'clear');
      try {
        await invoke('clear_telegram_alert_settings');
        if (tokenInput) tokenInput.value = '';
        if (chatInput) chatInput.value = '';
        setTelegramBusy(false);
        flashTelegramBtn(clearBtn, 'Cleared');
        await refreshTelegramStatus();
      } catch (e) {
        console.error('Telegram clear:', e);
        setTelegramBusy(false);
        alert('Could not clear Telegram settings: ' + String(e));
      }
    });
  }

  // Settings open loads status; open path skips credential IPC (#14).
  window.TelegramSettings = { refreshStatus: refreshTelegramStatus };
  wireTelegramSettingsToolbarKeyboard();
  window.ensureTelegramSettingsToolbarKeyboard = wireTelegramSettingsToolbarKeyboard;
}

function telegramSettingsInputAtMoveBoundary(input, direction) {
  if (!input || input.tagName !== 'INPUT') return true;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  if (start == null || end == null) return true;
  if (direction > 0) {
    const len = (input.value || '').length;
    return start === len && end === len;
  }
  return start === 0 && end === 0;
}

function isTelegramSettingsInput(el) {
  return (
    el?.id === 'telegram-bot-token-input' || el?.id === 'telegram-chat-id-input'
  );
}

/** Focusable Settings Telegram toolbar items (token · chat id · Save · Clear). */
function getTelegramSettingsToolbarItems(wrap) {
  const container = wrap || document.getElementById('telegram-setting');
  if (!container) return [];
  const ids = [
    'telegram-bot-token-input',
    'telegram-chat-id-input',
    'telegram-save',
    'telegram-clear',
  ];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !container.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || container.contains(el);
    });
}

function refreshTelegramSettingsToolbarRovingTabindex(wrap, preferred) {
  const container = wrap || document.getElementById('telegram-setting');
  const items = getTelegramSettingsToolbarItems(container);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across the Telegram token, chat id, Save, and Clear when Settings is open. */
/* Settings Credentials: Tab-first Telegram tip (Brave / Cursor / Slack parity). */
const TELEGRAM_SETTINGS_TOOLBAR_KB_HINT =
  'Tab token · chat id · Save · Clear · ← → / h l · Home/End · arrows at token/chat id edges · edges jump to Cursor or Slack';

/**
 * Theme HTML ships the hint under the token field, chat id field, Save, and Clear.
 * It stays hidden until Settings is open. Create it only on older shells.
 */
function ensureTelegramSettingsToolbarKbHint(wrap) {
  const container = wrap || document.getElementById('telegram-setting');
  if (!container) return;
  const actions = container.querySelector('.telegram-actions');
  if (!actions) return;
  let hint = actions.querySelector('.telegram-settings-toolbar-kb-hint');
  const settingsOpen =
    typeof window.isSettingsModalOpen === 'function' &&
    window.isSettingsModalOpen();
  if (!settingsOpen) {
    if (hint) hint.hidden = true;
    return;
  }
  const items = getTelegramSettingsToolbarItems(container);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'telegram-settings-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    actions.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = TELEGRAM_SETTINGS_TOOLBAR_KB_HINT;
}

/** Telegram token first ← Cursor Clear, else footer version, when Settings is open. */
function tryChainTelegramSettingsToolbarTokenBack() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('cursor-agent-clear')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Telegram Clear last → Slack webhook, else footer version, when Settings is open. */
function tryChainTelegramSettingsToolbarClearForward() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('slack-webhook-input')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/**
 * Settings Telegram toolbar keyboard — focus token · chat id · Save · Clear,
 * then ←→ / h l / Home/End (Cursor agent settings toolbar parity).
 */
function wireTelegramSettingsToolbarKeyboard(wrap) {
  const container = wrap || document.getElementById('telegram-setting');
  if (!container) return;
  ensureTelegramSettingsToolbarKbHint(container);
  refreshTelegramSettingsToolbarRovingTabindex(container);
  if (container.dataset.telegramSettingsToolbarKbWired === '1') return;
  container.dataset.telegramSettingsToolbarKbWired = '1';
  if (!container.getAttribute('role')) container.setAttribute('role', 'toolbar');
  if (!container.getAttribute('aria-label')) {
    container.setAttribute('aria-label', 'Telegram bot token and chat id');
  }
  container.addEventListener('focusin', (e) => {
    const items = getTelegramSettingsToolbarItems(container);
    if (items.includes(e.target)) {
      refreshTelegramSettingsToolbarRovingTabindex(container, e.target);
      ensureTelegramSettingsToolbarKbHint(container);
    }
  });
  container.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getTelegramSettingsToolbarItems(container);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        isTelegramSettingsInput(active) ||
        active?.id === 'telegram-save' ||
        active?.id === 'telegram-clear'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (
        isTelegramSettingsInput(active) &&
        !telegramSettingsInputAtMoveBoundary(active, 1)
      ) {
        return;
      }
      if (idx === items.length - 1) {
        if (tryChainTelegramSettingsToolbarClearForward()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (back) {
      if (
        isTelegramSettingsInput(active) &&
        !telegramSettingsInputAtMoveBoundary(active, -1)
      ) {
        return;
      }
      if (idx === 0) {
        if (tryChainTelegramSettingsToolbarTokenBack()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshTelegramSettingsToolbarRovingTabindex(container, items[next]);
    items[next].focus();
    if (
      isTelegramSettingsInput(items[next]) &&
      typeof items[next].setSelectionRange === 'function'
    ) {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

function updateSlackConfigStatus(statusText, elId) {
  const el = document.getElementById(elId || 'slack-settings-status');
  if (el) el.textContent = statusText;
}

async function refreshSlackStatus() {
  // Parked: skip settings-status IPC + glance paint (#14).
  if (windowWorkPaused()) return;
  const invoke = getInvoke();
  if (!invoke) {
    updateSlackConfigStatus('None yet');
    return;
  }
  try {
    const st = await invoke('get_slack_settings_status');
    // Alt-tab during get_slack_settings_status: drop status/glance paint (#14).
    if (windowWorkPaused()) return;
    const webhook = !!(st && st.webhook);
    if (webhook) updateSlackConfigStatus('Ready');
    else updateSlackConfigStatus('Not set');
  } catch (_) {
    if (windowWorkPaused()) return;
    updateSlackConfigStatus('None yet');
  }
  if (windowWorkPaused()) return;
  if (typeof window.applySettingsSlackAttentionGlanceState === 'function') {
    window.applySettingsSlackAttentionGlanceState();
  }
}

/** Settings: Save / Clear Slack webhook URL (Telegram parity; Keychain + channel register). */
function initSlackSettings() {
  const saveBtn = document.getElementById('slack-save');
  const clearBtn = document.getElementById('slack-clear');
  const webhookInput = document.getElementById('slack-webhook-input');
  let slackBusy = false;

  function setSlackBusy(busy, which) {
    slackBusy = !!busy;
    if (saveBtn) {
      saveBtn.disabled = !!busy;
      if (busy && which === 'save') {
        saveBtn.classList.remove('is-just-saved');
        if (saveBtn._saveFlashOriginalLabel == null) {
          saveBtn._saveFlashOriginalLabel = saveBtn.textContent || 'Save';
        }
        saveBtn.textContent = 'Saving…';
      } else if (!busy && !saveBtn.classList.contains('is-just-saved')) {
        saveBtn.textContent = saveBtn._saveFlashOriginalLabel || 'Save';
        saveBtn._saveFlashOriginalLabel = null;
      }
    }
    if (clearBtn) {
      clearBtn.disabled = !!busy;
      if (busy && which === 'clear') {
        clearBtn.classList.remove('is-just-saved');
        if (clearBtn._saveFlashOriginalLabel == null) {
          clearBtn._saveFlashOriginalLabel = clearBtn.textContent || 'Clear';
        }
        clearBtn.textContent = 'Clearing…';
      } else if (!busy && !clearBtn.classList.contains('is-just-saved')) {
        clearBtn.textContent = clearBtn._saveFlashOriginalLabel || 'Clear';
        clearBtn._saveFlashOriginalLabel = null;
      }
    }
  }

  function flashSlackBtn(btn, savedLabel) {
    if (!btn) return;
    if (typeof flashSaveButton === 'function') {
      flashSaveButton(btn, { savedLabel, durationMs: 1600 });
      return;
    }
    const prev = btn._saveFlashOriginalLabel || btn.textContent;
    btn.classList.add('is-just-saved');
    btn.textContent = savedLabel;
    setTimeout(() => {
      btn.classList.remove('is-just-saved');
      btn.textContent = prev;
      btn._saveFlashOriginalLabel = null;
    }, 1600);
  }

  if (saveBtn && webhookInput) {
    saveBtn.addEventListener('click', async () => {
      if (slackBusy) return;
      if (saveBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      const webhookUrl = (webhookInput.value || '').trim();
      if (!webhookUrl) {
        alert('Paste a Slack incoming webhook URL first.');
        return;
      }
      setSlackBusy(true, 'save');
      try {
        await invoke('save_slack_alert_settings', {
          webhookUrl: webhookUrl || null,
        });
        webhookInput.value = '';
        setSlackBusy(false);
        flashSlackBtn(saveBtn, 'Saved');
        await refreshSlackStatus();
      } catch (e) {
        console.error('Slack save:', e);
        setSlackBusy(false);
        alert('Could not save Slack settings: ' + String(e));
      }
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (slackBusy) return;
      if (clearBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      setSlackBusy(true, 'clear');
      try {
        await invoke('clear_slack_alert_settings');
        if (webhookInput) webhookInput.value = '';
        setSlackBusy(false);
        flashSlackBtn(clearBtn, 'Cleared');
        await refreshSlackStatus();
      } catch (e) {
        console.error('Slack clear:', e);
        setSlackBusy(false);
        alert('Could not clear Slack settings: ' + String(e));
      }
    });
  }

  // Settings open loads status; open path skips credential IPC (#14).
  window.SlackSettings = { refreshStatus: refreshSlackStatus };
  wireSlackSettingsToolbarKeyboard();
  window.ensureSlackSettingsToolbarKeyboard = wireSlackSettingsToolbarKeyboard;
}

function slackSettingsInputAtMoveBoundary(input, direction) {
  if (!input || input.tagName !== 'INPUT') return true;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  if (start == null || end == null) return true;
  if (direction > 0) {
    const len = (input.value || '').length;
    return start === len && end === len;
  }
  return start === 0 && end === 0;
}

function isSlackSettingsInput(el) {
  return el?.id === 'slack-webhook-input';
}

/** Focusable Settings Slack toolbar items (webhook · Save · Clear). */
function getSlackSettingsToolbarItems(wrap) {
  const container = wrap || document.getElementById('slack-setting');
  if (!container) return [];
  const ids = ['slack-webhook-input', 'slack-save', 'slack-clear'];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !container.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || container.contains(el);
    });
}

function refreshSlackSettingsToolbarRovingTabindex(wrap, preferred) {
  const container = wrap || document.getElementById('slack-setting');
  const items = getSlackSettingsToolbarItems(container);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across the Slack webhook, Save, and Clear when Settings is open. */
/* Settings Credentials: Tab-first Slack tip (Brave / Telegram / MCP parity). */
const SLACK_SETTINGS_TOOLBAR_KB_HINT =
  'Tab webhook · Save · Clear · ← → / h l · Home/End · arrows at webhook edges · edges jump to Telegram or header';

/**
 * Theme HTML ships the hint under the webhook field, Save, and Clear.
 * It stays hidden until Settings is open. Create it only on older shells.
 */
function ensureSlackSettingsToolbarKbHint(wrap) {
  const container = wrap || document.getElementById('slack-setting');
  if (!container) return;
  const actions = container.querySelector('.slack-actions');
  if (!actions) return;
  let hint = actions.querySelector('.slack-settings-toolbar-kb-hint');
  const settingsOpen =
    typeof window.isSettingsModalOpen === 'function' &&
    window.isSettingsModalOpen();
  if (!settingsOpen) {
    if (hint) hint.hidden = true;
    return;
  }
  const items = getSlackSettingsToolbarItems(container);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'slack-settings-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    actions.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = SLACK_SETTINGS_TOOLBAR_KB_HINT;
}

/** Slack webhook first ← Telegram Clear, else footer version, when Settings is open. */
function tryChainSlackSettingsToolbarWebhookBack() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (focusCredentialControl('telegram-clear')) return true;
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Slack Clear last → Settings header Close, else footer version, when Settings is open. */
function tryChainSlackSettingsToolbarClearForward() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (
    typeof window.tryChainSettingsCredentialsToHeader === 'function' &&
    window.tryChainSettingsCredentialsToHeader()
  ) {
    return true;
  }
  if (typeof window.tryChainFocusFooterVersion === 'function') {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/**
 * Settings Slack toolbar keyboard — focus webhook · Save · Clear,
 * then ←→ / h l / Home/End (Telegram settings toolbar parity).
 */
function wireSlackSettingsToolbarKeyboard(wrap) {
  const container = wrap || document.getElementById('slack-setting');
  if (!container) return;
  ensureSlackSettingsToolbarKbHint(container);
  refreshSlackSettingsToolbarRovingTabindex(container);
  if (container.dataset.slackSettingsToolbarKbWired === '1') return;
  container.dataset.slackSettingsToolbarKbWired = '1';
  if (!container.getAttribute('role')) container.setAttribute('role', 'toolbar');
  if (!container.getAttribute('aria-label')) {
    container.setAttribute('aria-label', 'Slack incoming webhook');
  }
  container.addEventListener('focusin', (e) => {
    const items = getSlackSettingsToolbarItems(container);
    if (items.includes(e.target)) {
      refreshSlackSettingsToolbarRovingTabindex(container, e.target);
      ensureSlackSettingsToolbarKbHint(container);
    }
  });
  container.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getSlackSettingsToolbarItems(container);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        isSlackSettingsInput(active) ||
        active?.id === 'slack-save' ||
        active?.id === 'slack-clear'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (
        isSlackSettingsInput(active) &&
        !slackSettingsInputAtMoveBoundary(active, 1)
      ) {
        return;
      }
      if (idx === items.length - 1) {
        if (tryChainSlackSettingsToolbarClearForward()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (back) {
      if (
        isSlackSettingsInput(active) &&
        !slackSettingsInputAtMoveBoundary(active, -1)
      ) {
        return;
      }
      if (idx === 0) {
        if (tryChainSlackSettingsToolbarWebhookBack()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshSlackSettingsToolbarRovingTabindex(container, items[next]);
    items[next].focus();
    if (
      isSlackSettingsInput(items[next]) &&
      typeof items[next].setSelectionRange === 'function'
    ) {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

/** Settings: Signal alerts honest placeholder (coming soon; Slack/Telegram parity glance). */
function refreshSignalStatus() {
  const el = document.getElementById('signal-settings-status');
  if (el) el.textContent = 'Not set yet';
  if (typeof window.applySettingsSignalAttentionGlanceState === 'function') {
    window.applySettingsSignalAttentionGlanceState();
  }
}

function initSignalSettings() {
  // Settings open loads status; open path skips glance paint (#14).
  window.SignalSettings = { refreshStatus: refreshSignalStatus };
}

/** Turn AEMET-style `|cell|cell|` Markdown tables into readable bullets for the results card. */
function formatPerplexitySnippet(raw) {
  const s = String(raw || '');
  const pipeCount = (s.match(/\|/g) || []).length;
  if (pipeCount < 4) return s;
  const rows = s.includes('\n') ? s.split(/\n/) : [s];
  const cells = [];
  for (const row of rows) {
    const t = row.trim();
    if (!t) continue;
    if (/^[\|\-\:\s]+$/.test(t)) continue;
    for (const part of t.split('|')) {
      let c = part.trim();
      if (!c || /^[\-:]+$/.test(c)) continue;
      // "06–12 h 22°C" → "06–12 h · 22°C"
      const m = c.match(/^(.+?)\s+(\d+\s*°C)$/i);
      if (m && (m[1].includes('h') || /[–-]/.test(m[1]))) {
        c = `${m[1]} · ${m[2]}`;
      }
      cells.push(c);
    }
  }
  if (cells.length < 2) return s;
  const max = 12;
  const shown = cells.length > max
    ? cells.slice(0, max).concat([`… +${cells.length - max} more`])
    : cells;
  return shown.map((c) => `• ${c}`).join('\n');
}

function updatePerplexityConfigStatus(statusText, elId) {
  const el = document.getElementById(elId);
  if (el) el.textContent = statusText;
}

/** Visible Perplexity result cards for keyboard nav (weather card skipped). */
function visiblePerplexityResultItems(resultsEl) {
  if (!resultsEl) return [];
  return Array.from(resultsEl.querySelectorAll('.perplexity-result-item')).filter((el) => {
    if (el.style.display === 'none') return false;
    return true;
  });
}

/** Top-N Perplexity hits (Monitors Slow / Top Processes Hot parity). */
const PERPLEXITY_TOP_N = 3;

/** Result filter (All · Top · Snippet). */
let perplexityFilterMode = 'all';

function ensurePerplexityFilterChips() {
  const resultsEl = document.getElementById('perplexity-results');
  if (!resultsEl || !resultsEl.parentNode) return;
  let wrap = document.getElementById('perplexity-filter-chips');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'perplexity-filter-chips';
    wrap.className = 'perplexity-filter-chips';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Search result filter');
    wrap.hidden = true;
    wrap.innerHTML =
      '<button type="button" class="perplexity-filter-chip is-active" data-perplexity-filter="all" aria-pressed="true" title="Show every result">All</button>' +
      `<button type="button" class="perplexity-filter-chip" data-perplexity-filter="top" aria-pressed="false" title="Show top ${PERPLEXITY_TOP_N} results only">Top <span class="perplexity-filter-count is-zero" data-perplexity-filter-count="top">None yet</span></button>` +
      '<button type="button" class="perplexity-filter-chip" data-perplexity-filter="snippet" aria-pressed="false" title="Show results with preview text">Snippet <span class="perplexity-filter-count is-zero" data-perplexity-filter-count="snippet">None yet</span></button>';
    resultsEl.parentNode.insertBefore(wrap, resultsEl);
  } else if (!wrap.querySelector('[data-perplexity-filter="snippet"]')) {
    const snippetBtn = document.createElement('button');
    snippetBtn.type = 'button';
    snippetBtn.className = 'perplexity-filter-chip';
    snippetBtn.setAttribute('data-perplexity-filter', 'snippet');
    snippetBtn.setAttribute('aria-pressed', 'false');
    snippetBtn.title = 'Show results with preview text';
    snippetBtn.innerHTML =
      'Snippet <span class="perplexity-filter-count is-zero" data-perplexity-filter-count="snippet">None yet</span>';
    const clearBtn = wrap.querySelector('#perplexity-filter-clear, .perplexity-filter-clear');
    if (clearBtn) wrap.insertBefore(snippetBtn, clearBtn);
    else wrap.appendChild(snippetBtn);
  }
  if (wrap.dataset.perplexityFilterBound !== '1') {
    wrap.dataset.perplexityFilterBound = '1';
    wrap.addEventListener('click', (e) => {
      const clearBtn =
        e.target &&
        e.target.closest &&
        e.target.closest('#perplexity-filter-clear, .perplexity-filter-clear');
      if (clearBtn && wrap.contains(clearBtn)) {
        e.preventDefault();
        e.stopPropagation();
        setPerplexityFilterMode('all');
        flashPerplexityFilterClearBtn(clearBtn);
        return;
      }
      const btn =
        e.target && e.target.closest && e.target.closest('[data-perplexity-filter]');
      if (!btn || !wrap.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      setPerplexityFilterMode(btn.getAttribute('data-perplexity-filter') || 'all');
    });
  }
  ensurePerplexityFilterClearBtn(wrap);
  syncPerplexityFilterClearBtn();
  wireFilterChipToolbarKeyboard(wrap);
}

/** Human label for the active non-All Perplexity filter (Filter attention / Clear). */
function perplexityFilterAttentionLabel() {
  if (perplexityFilterMode === 'top') return 'Top';
  if (perplexityFilterMode === 'snippet') return 'Snippet';
  return '';
}

/** Brief Clear → Cleared flash (Debug Log / Disk / Monitors / Processes / AI Chat Clear parity). */
function flashPerplexityFilterClearBtn(btn) {
  if (!btn) return;
  if (btn._clearFlashTimer) {
    clearTimeout(btn._clearFlashTimer);
    btn._clearFlashTimer = null;
  }
  const idle = btn.dataset.idleLabel || 'Clear';
  btn.dataset.idleLabel = idle;
  btn.hidden = false;
  btn.classList.add('is-just-saved');
  btn.textContent = 'Cleared';
  btn._clearFlashTimer = setTimeout(() => {
    btn.classList.remove('is-just-saved');
    btn.textContent = idle;
    btn._clearFlashTimer = null;
    syncPerplexityFilterClearBtn();
  }, 1600);
}

/** Show Clear beside All·Top·Snippet when a filter is active. */
function syncPerplexityFilterClearBtn() {
  const btn = document.getElementById('perplexity-filter-clear');
  if (!btn) return;
  if (btn._clearFlashTimer) return;
  const active = !!perplexityFilterAttentionLabel();
  btn.hidden = !active;
  if (!active) {
    btn.classList.remove('is-just-saved');
    btn.textContent = btn.dataset.idleLabel || 'Clear';
  }
}

function ensurePerplexityFilterClearBtn(wrap) {
  if (!wrap) return null;
  let btn = document.getElementById('perplexity-filter-clear');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'perplexity-filter-clear';
    btn.className = 'perplexity-filter-clear';
    btn.hidden = true;
    btn.dataset.idleLabel = 'Clear';
    btn.setAttribute('aria-label', 'Clear filter');
    btn.textContent = 'Clear';
    wrap.appendChild(btn);
  }
  btn.title = 'Clear filter. Show every result (All)';
  return btn;
}

function setPerplexityFilterMode(mode) {
  const next = mode === 'top' || mode === 'snippet' ? mode : 'all';
  perplexityFilterMode = next;
  document
    .querySelectorAll('#perplexity-filter-chips [data-perplexity-filter]')
    .forEach((btn) => {
      const on = btn.getAttribute('data-perplexity-filter') === next;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  syncPerplexityFilterClearBtn();
  applyPerplexityResultsFilter();
  applyPerplexityLastGlanceState();
}

function perplexityFilterMissHint() {
  if (perplexityFilterMode === 'top') {
    return `No top ${PERPLEXITY_TOP_N} hits in this list.`;
  }
  if (perplexityFilterMode === 'snippet') {
    return 'No results have preview text.';
  }
  return 'Try All, or clear the result filter.';
}

function perplexityFilterMissTitle() {
  if (perplexityFilterMode === 'top') {
    return 'Nothing here yet. No top hits';
  }
  if (perplexityFilterMode === 'snippet') {
    return 'Nothing here yet. No snippets';
  }
  return 'Nothing here yet';
}

function syncPerplexityFilterMissCalmState(wrap) {
  if (!wrap) return;
  wrap.classList.remove('is-top-empty', 'is-snippet-empty');
  if (perplexityFilterMode === 'top') wrap.classList.add('is-top-empty');
  else if (perplexityFilterMode === 'snippet') wrap.classList.add('is-snippet-empty');
  const title = wrap.querySelector('.perplexity-filter-miss-title');
  if (title) title.textContent = perplexityFilterMissTitle();
  wrap.title =
    perplexityFilterMode === 'top'
      ? 'No top hits. Click Clear filter for All'
      : perplexityFilterMode === 'snippet'
        ? 'No snippets. Click Clear filter for All'
        : 'Nothing matches this filter. Click Clear filter for All';
}

function ensurePerplexityFilterMissState(resultsEl, show) {
  if (!resultsEl) return;
  const existing = resultsEl.querySelector('.perplexity-filter-miss');
  if (!show) {
    existing?.remove();
    return;
  }
  let wrap = existing;
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'perplexity-empty perplexity-filter-miss';
    wrap.setAttribute('role', 'status');
    wrap.innerHTML =
      `<div class="perplexity-filter-miss-title"></div>` +
      `<div class="perplexity-empty-hint perplexity-filter-miss-hint"></div>` +
      `<button type="button" class="perplexity-empty-cta perplexity-clear-filter">Clear filter</button>`;
    resultsEl.appendChild(wrap);
    wrap.querySelector('.perplexity-clear-filter')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setPerplexityFilterMode('all');
      flashPerplexityFilterClearBtn(document.getElementById('perplexity-filter-clear'));
    });
  }
  syncPerplexityFilterMissCalmState(wrap);
  const hint = wrap.querySelector(
    '.perplexity-filter-miss-hint, .perplexity-empty-hint'
  );
  if (hint) hint.textContent = perplexityFilterMissHint();
}

/** Top/Snippet counts: zero stays None yet (Debug Log Error/Warn parity). A positive count replaces that word. */
function paintPerplexityFilterCount(el, n) {
  if (!el) return;
  const v = Math.max(0, Number(n) || 0);
  el.textContent = v === 0 ? 'None yet' : String(v);
  el.classList.toggle('is-zero', v === 0);
}

function applyPerplexityResultsFilter() {
  ensurePerplexityFilterChips();
  const chips = document.getElementById('perplexity-filter-chips');
  const resultsEl = document.getElementById('perplexity-results');
  if (!resultsEl) return;

  const items = Array.from(resultsEl.querySelectorAll('.perplexity-result-item'));
  const trueEmpty = !!resultsEl.querySelector(
    '.perplexity-empty:not(.perplexity-filter-miss)'
  );
  // Stay visible on first paint (theme HTML). An empty list still shows All · Top · Snippet.
  if (chips) chips.hidden = false;

  let topCount = 0;
  let snippetCount = 0;
  items.forEach((el) => {
    if (el.classList.contains('is-top')) topCount++;
    if (el.classList.contains('has-snippet')) snippetCount++;
  });

  paintPerplexityFilterCount(
    document.querySelector('[data-perplexity-filter-count="top"]'),
    topCount
  );
  paintPerplexityFilterCount(
    document.querySelector('[data-perplexity-filter-count="snippet"]'),
    snippetCount
  );
  const topBtn = document.querySelector(
    '#perplexity-filter-chips [data-perplexity-filter="top"]'
  );
  if (topBtn) {
    topBtn.title = `Show top ${PERPLEXITY_TOP_N} results only`;
  }
  document
    .querySelectorAll('#perplexity-filter-chips [data-perplexity-filter]')
    .forEach((btn) => {
      const key = btn.getAttribute('data-perplexity-filter');
      btn.classList.toggle(
        'has-hits',
        key === 'top' ? topCount > 0 : key === 'snippet' ? snippetCount > 0 : false
      );
    });

  if (trueEmpty || items.length === 0) {
    ensurePerplexityFilterMissState(resultsEl, false);
    syncPerplexityFilterClearBtn();
    applyPerplexityAttentionGlanceState();
    return;
  }

  let visible = 0;
  items.forEach((el) => {
    const isTop = el.classList.contains('is-top');
    const hasSnippet = el.classList.contains('has-snippet');
    let show = true;
    if (perplexityFilterMode === 'top') show = isTop;
    else if (perplexityFilterMode === 'snippet') show = hasSnippet;
    el.style.display = show ? '' : 'none';
    if (show) visible++;
  });

  ensurePerplexityFilterMissState(resultsEl, visible === 0);
  syncPerplexityFilterClearBtn();
  syncPerplexityResultsTabOrder(resultsEl);
  applyPerplexityAttentionGlanceState();
}

function focusPerplexityFilterChipFirst() {
  const wrap = document.getElementById('perplexity-filter-chips');
  if (!wrap || wrap.hidden) return false;
  const chips = getFilterChipButtons(wrap);
  if (!chips.length) return false;
  return focusFilterChipButton(chips[0]);
}

/** Perplexity filter chip first ↑ → icon-line Perplexity icon. */
function tryChainPerplexityFilterToIconLine() {
  if (perplexityCollapsed) return false;
  const icon = document.getElementById('icon-perplexity');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

/** How to move across results when a search has lines. */
const PERPLEXITY_RESULTS_KB_HINT =
  'Focus results then ↑↓ / j k / Home / End · last ↓ → search · PgUp/PgDn · Enter / Space opens · c copies URL · Esc clears';

/** Theme HTML ships the hint above results. It stays hidden until results exist. Create it only on older shells. */
function ensurePerplexityResultsKbHint(resultsEl, show) {
  if (!resultsEl || !resultsEl.parentNode) return;
  let hint = document.getElementById('perplexity-kb-hint');
  if (!hint) {
    hint = resultsEl.parentNode.querySelector(':scope > .perplexity-kb-hint');
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'perplexity-kb-hint';
    hint.id = 'perplexity-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    hint.textContent = PERPLEXITY_RESULTS_KB_HINT;
    resultsEl.parentNode.insertBefore(hint, resultsEl);
  }
  if (!hint.id) hint.id = 'perplexity-kb-hint';
  if (hint.nextElementSibling !== resultsEl) {
    resultsEl.parentNode.insertBefore(hint, resultsEl);
  }
  hint.hidden = !show;
  if (show) hint.textContent = PERPLEXITY_RESULTS_KB_HINT;
}

function syncPerplexityResultsTabOrder(resultsEl, preferEl) {
  const items = visiblePerplexityResultItems(resultsEl);
  ensurePerplexityResultsKbHint(resultsEl, items.length > 0);
  if (!items.length) {
    resultsEl?.querySelectorAll('.perplexity-result-item.is-selected').forEach((el) => {
      el.classList.remove('is-selected');
      el.setAttribute('aria-selected', 'false');
    });
    return;
  }
  let activeIdx = preferEl ? items.indexOf(preferEl) : -1;
  if (activeIdx < 0) {
    activeIdx = items.findIndex((el) => el.classList.contains('is-selected'));
  }
  if (activeIdx < 0) {
    const focused = document.activeElement;
    activeIdx = focused && items.includes(focused) ? items.indexOf(focused) : 0;
  }
  items.forEach((el, i) => {
    const on = i === activeIdx;
    el.classList.toggle('is-selected', on);
    el.setAttribute('aria-selected', on ? 'true' : 'false');
    el.tabIndex = on ? 0 : -1;
  });
}

function clearPerplexityResultSelection(resultsEl) {
  if (!resultsEl) return;
  resultsEl.querySelectorAll('.perplexity-result-item.is-selected').forEach((el) => {
    el.classList.remove('is-selected');
    el.setAttribute('aria-selected', 'false');
  });
  const items = visiblePerplexityResultItems(resultsEl);
  items.forEach((el, i) => {
    el.tabIndex = i === 0 ? 0 : -1;
  });
  if (document.activeElement && resultsEl.contains(document.activeElement)) {
    document.activeElement.blur();
  }
}

function flashPerplexityResultCopied(el) {
  if (!el) return;
  if (el._perpCopiedTimer) {
    clearTimeout(el._perpCopiedTimer);
    el._perpCopiedTimer = null;
  }
  el.classList.add('is-just-copied');
  const prevTitle = el.getAttribute('title') || '';
  el.title = 'Copied';
  el.setAttribute('aria-label', 'Copied');
  el._perpCopiedTimer = setTimeout(() => {
    el.classList.remove('is-just-copied');
    el._perpCopiedTimer = null;
    if (prevTitle) el.title = prevTitle;
    else el.removeAttribute('title');
    const url = el.dataset.url || '';
    el.setAttribute(
      'aria-label',
      url ? `Search result. Enter / Space opens · c copies URL` : 'Search result'
    );
  }, 1600);
}

async function copyPerplexityResultUrl(item) {
  if (!item) return false;
  const url = String(item.dataset.url || item.querySelector?.('a')?.href || '').trim();
  if (!url || url === '#') return false;
  const ok = await copyTextToClipboard(url);
  if (ok) flashPerplexityResultCopied(item);
  return ok;
}

function openPerplexityResultUrl(item) {
  if (!item) return;
  const url = String(item.dataset.url || item.querySelector?.('a')?.href || '').trim();
  if (!url || url === '#') return;
  try {
    window.open(url, '_blank', 'noopener,noreferrer');
  } catch (_) {
    const a = item.querySelector('a[href]');
    if (a) a.click();
  }
}

function isPerplexitySearchRowVisible(row) {
  const el = row || document.querySelector('.perplexity-search-box');
  if (!el || el.hidden) return false;
  try {
    return el.getClientRects().length > 0;
  } catch (_) {
    return false;
  }
}

function isPerplexitySetupVisible() {
  const setup = document.getElementById('perplexity-setup');
  if (!setup || setup.hidden) return false;
  try {
    return setup.getClientRects().length > 0;
  } catch (_) {
    return false;
  }
}

/** Focus first setup control (inline key). Used by footer ← setup chain. */
function focusPerplexitySetupFirst() {
  const row = document.querySelector('.perplexity-setup-row');
  if (!isPerplexitySetupVisible()) return false;
  const items = getPerplexitySetupToolbarItems(row);
  if (!items.length) return false;
  refreshPerplexitySetupRovingTabindex(row, items[0]);
  items[0].focus();
  if (
    items[0]?.id === 'perplexity-inline-key' &&
    typeof items[0].setSelectionRange === 'function'
  ) {
    try {
      const len = (items[0].value || '').length;
      items[0].setSelectionRange(len, len);
    } catch (_) {
      /* ignore */
    }
  }
  return true;
}

/** Focus last setup control (Save key). Used by footer ← setup chain. */
function focusPerplexitySetupLast() {
  const row = document.querySelector('.perplexity-setup-row');
  if (!isPerplexitySetupVisible()) return false;
  const items = getPerplexitySetupToolbarItems(row);
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshPerplexitySetupRovingTabindex(row, target);
  target.focus();
  return true;
}

window.focusPerplexitySetupFirst = focusPerplexitySetupFirst;
window.focusPerplexitySetupLast = focusPerplexitySetupLast;

function isPerplexitySettingVisible() {
  const container = document.getElementById('perplexity-setting');
  if (!container || container.hidden) return false;
  if (container.style.display === 'none') return false;
  return container.getClientRects().length > 0 || container.offsetParent !== null;
}

function focusPerplexitySettingsToolbarFirst() {
  const container = document.getElementById('perplexity-setting');
  const items = getPerplexitySettingsToolbarItems(container);
  if (!items.length) return false;
  refreshPerplexitySettingsToolbarRovingTabindex(container, items[0]);
  items[0].focus();
  if (
    items[0]?.id === 'perplexity-api-key-input' &&
    typeof items[0].setSelectionRange === 'function'
  ) {
    const len = (items[0].value || '').length;
    items[0].setSelectionRange(len, len);
  }
  return true;
}

/** Perplexity icon-line ↓ → Settings API-key toolbar when Settings modal is open. */
function tryChainIconPerplexityToSettingsFirst() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen() ||
    !isPerplexitySettingVisible()
  ) {
    return false;
  }
  return focusPerplexitySettingsToolbarFirst();
}

/** Perplexity Settings key first ↑ → icon-line Perplexity icon when Settings is open. */
function tryChainPerplexitySettingsToIconLine() {
  if (
    typeof window.isSettingsModalOpen !== 'function' ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  const icon = document.getElementById('icon-perplexity');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

/** Perplexity collapsed glance visible (keep-header collapse; content hidden). */
function isPerplexityCollapsedGlanceVisible() {
  if (!perplexityCollapsed) return false;
  const glance = document.getElementById('perplexity-last-glance');
  return !!(
    glance &&
    !glance.hidden &&
    glance.tabIndex >= 0 &&
    (glance.getClientRects().length > 0 || glance.offsetParent !== null)
  );
}

function focusPerplexityCollapsedGlance() {
  if (!isPerplexityCollapsedGlanceVisible()) return false;
  const glance = document.getElementById('perplexity-last-glance');
  glance.focus();
  return true;
}

/** Perplexity collapsed glance ↑ → icon-line Perplexity icon. */
function tryChainPerplexityGlanceToIconLine() {
  const icon = document.getElementById('icon-perplexity');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

/** Perplexity collapsed glance ↓ → footer toolbar. */
function tryChainPerplexityGlanceToFooter() {
  return tryChainFilterChipToFooterFirst();
}

/** Perplexity icon-line ↓ → inline setup key (onboarding path). */
function tryChainIconPerplexityToSetupFirst() {
  if (perplexityCollapsed || !isPerplexitySetupVisible()) return false;
  return focusPerplexitySetupFirst();
}

/**
 * Perplexity icon-line ↓ → collapsed glance, or setup / search when open.
 */
function tryChainIconPerplexityToSectionFirst() {
  if (perplexityCollapsed) {
    return focusPerplexityCollapsedGlance();
  }
  if (isPerplexitySetupVisible()) return focusPerplexitySetupFirst();
  if (focusPerplexityFilterChipFirst()) return true;
  return focusPerplexitySearchFirst();
}

/** Perplexity inline setup key first ↑ → icon-line Perplexity icon. */
function tryChainPerplexitySetupToIconLine() {
  if (perplexityCollapsed || !isPerplexitySetupVisible()) return false;
  const icon = document.getElementById('icon-perplexity');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

/** Focus first search control (query). Used by results-list → search chain. */
function focusPerplexitySearchFirst() {
  const row = document.querySelector('.perplexity-search-box');
  if (!isPerplexitySearchRowVisible(row)) return false;
  const items = getPerplexitySearchToolbarItems(row);
  if (!items.length) return false;
  refreshPerplexitySearchRovingTabindex(row, items[0]);
  items[0].focus();
  if (items[0]?.id === 'perplexity-query' && typeof items[0].setSelectionRange === 'function') {
    try {
      const len = (items[0].value || '').length;
      items[0].setSelectionRange(len, len);
    } catch (_) {
      /* ignore */
    }
  }
  return true;
}

/** Focus last search control (Search). Used by footer ← search chain. */
function focusPerplexitySearchLast() {
  const row = document.querySelector('.perplexity-search-box');
  if (!isPerplexitySearchRowVisible(row)) return false;
  const items = getPerplexitySearchToolbarItems(row);
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshPerplexitySearchRovingTabindex(row, target);
  target.focus();
  return true;
}

/** Focus last visible result card. Used by search ← results chain. */
function focusPerplexityResultsLast(resultsEl) {
  const el = resultsEl || document.getElementById('perplexity-results');
  if (!el || el.hidden) return false;
  const items = visiblePerplexityResultItems(el);
  if (!items.length) return false;
  syncPerplexityResultsTabOrder(el, items[items.length - 1]);
  items[items.length - 1].focus();
  if (typeof items[items.length - 1].scrollIntoView === 'function') {
    items[items.length - 1].scrollIntoView({ block: 'nearest' });
  }
  return true;
}

window.focusPerplexitySearchFirst = focusPerplexitySearchFirst;
window.focusPerplexitySearchLast = focusPerplexitySearchLast;
window.focusPerplexityResultsLast = focusPerplexityResultsLast;

function decoratePerplexityResultItems(resultsEl) {
  if (!resultsEl) return;
  visiblePerplexityResultItems(resultsEl).forEach((el) => {
    el.setAttribute('role', 'option');
    if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
    el.setAttribute('aria-selected', 'false');
    el.title = 'Enter / Space opens · c copies URL · ↑↓ / j k to move · Esc clears';
    const url = el.dataset.url || el.querySelector?.('a')?.href || '';
    if (url && !el.dataset.url) el.dataset.url = url;
    el.setAttribute('aria-label', 'Search result. Enter / Space opens · c copies URL');
  });
  syncPerplexityResultsTabOrder(resultsEl);
}

/** Wire j/k list nav + Enter open + c copy on Perplexity results (Monitors parity). */
function wirePerplexityResultsKeyboard(resultsEl) {
  if (!resultsEl || resultsEl.dataset.keyboardNav === '1') return;
  resultsEl.dataset.keyboardNav = '1';
  resultsEl.setAttribute('role', 'listbox');
  resultsEl.setAttribute('aria-label', 'Perplexity search results');
  if (!resultsEl.hasAttribute('tabindex')) {
    resultsEl.setAttribute('tabindex', '0');
  }

  resultsEl.addEventListener('click', (e) => {
    const item = e.target && e.target.closest && e.target.closest('.perplexity-result-item');
    if (!item || !resultsEl.contains(item)) return;
    syncPerplexityResultsTabOrder(resultsEl, item);
    // Keep native <a> navigation; still focus the card for keyboard follow-up.
    if (!e.target.closest || !e.target.closest('a')) {
      item.focus();
    }
  });

  resultsEl.addEventListener('keydown', (e) => {
    const item = e.target && e.target.closest && e.target.closest('.perplexity-result-item');
    if (!item || !resultsEl.contains(item)) {
      // First arrow/j from listbox chrome focuses first/last result (Monitors / Debug Log parity).
      if (e.target !== resultsEl) return;
      const items = visiblePerplexityResultItems(resultsEl);
      if (!items.length) return;
      let next = -1;
      if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'Home') next = 0;
      else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'End') next = items.length - 1;
      else return;
      e.preventDefault();
      syncPerplexityResultsTabOrder(resultsEl, items[next]);
      items[next].focus();
      if (typeof items[next].scrollIntoView === 'function') {
        items[next].scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (item.style.display === 'none') return;
    const items = visiblePerplexityResultItems(resultsEl);
    const idx = items.indexOf(item);
    if (idx < 0) return;

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openPerplexityResultUrl(item);
      return;
    }

    if (
      (e.key === 'c' || e.key === 'C') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      void copyPerplexityResultUrl(item);
      return;
    }

    if (e.key === 'Escape' || e.key === 'Esc') {
      if (!item.classList.contains('is-selected') && document.activeElement !== item) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      clearPerplexityResultSelection(resultsEl);
      return;
    }

    let next = -1;
    const page = 5;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (idx === items.length - 1 && focusPerplexitySearchFirst()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.min(idx + 1, items.length - 1);
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      if (
        idx === 0 &&
        tryListboxChainBackToFilterChips(e, resultsEl, idx, items.length)
      ) {
        return;
      }
      next = Math.max(idx - 1, 0);
    } else if (e.key === 'PageDown') next = Math.min(idx + page, items.length - 1);
    else if (e.key === 'PageUp') next = Math.max(idx - page, 0);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else return;
    e.preventDefault();
    if (next < 0 || next === idx) return;
    syncPerplexityResultsTabOrder(resultsEl, items[next]);
    items[next].focus();
    if (typeof items[next].scrollIntoView === 'function') {
      items[next].scrollIntoView({ block: 'nearest' });
    }
  });
}

/** Focusable Perplexity search toolbar items (query input · Search). */
function getPerplexitySearchToolbarItems(container) {
  const row = container || document.querySelector('.perplexity-search-box');
  if (!row || row.hidden) return [];
  const items = [];
  const query = document.getElementById('perplexity-query');
  const searchBtn = document.getElementById('perplexity-search-btn');
  if (query && row.contains(query) && !query.hidden) items.push(query);
  if (searchBtn && row.contains(searchBtn) && !searchBtn.hidden) items.push(searchBtn);
  return items.filter((el) => {
    if (!el || el.hidden) return false;
    return el.getClientRects().length > 0 || row.contains(el);
  });
}

function perplexitySearchInputAtMoveBoundary(input, direction) {
  if (!input || input.tagName !== 'INPUT') return true;
  if (direction > 0) {
    const len = (input.value || '').length;
    return input.selectionStart === len && input.selectionEnd === len;
  }
  return input.selectionStart === 0 && input.selectionEnd === 0;
}

function refreshPerplexitySearchRovingTabindex(container, preferred) {
  const row = container || document.querySelector('.perplexity-search-box');
  const items = getPerplexitySearchToolbarItems(row);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/* Design-review Perplexity: shorter, warmer search tip (KISS; Settings / filter-chip parity). */
/** How to move across query · Search before a search. */
const PERPLEXITY_SEARCH_KB_HINT_EMPTY =
  'Tab query · Search · ← → / h l · Home/End · Enter searches';

/** How to move across query · Search after results exist. */
const PERPLEXITY_SEARCH_KB_HINT_RESULTS =
  'Tab query · Search · ← → / h l · Home/End · Enter searches · at start ← last result · Search → footer';

function ensurePerplexitySearchKbStyles() {
  if (document.getElementById('mac-stats-perplexity-search-kb-styles')) return;
  const style = document.createElement('style');
  style.id = 'mac-stats-perplexity-search-kb-styles';
  style.textContent = `
    .perplexity-search-kb-hint {
      flex: 1 1 100%;
      margin: 0;
      font-size: 11px;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
      opacity: 1;
    }
    body.theme-data-poster .perplexity-search-kb-hint,
    body.theme-dark .perplexity-search-kb-hint {
      /* Mix on #0b0b10 (was early #0e0e14). */
      color: color-mix(in srgb, #ffffff 66%, #0b0b10);
      opacity: 1;
    }
    .perplexity-search-kb-hint[hidden] {
      display: none !important;
    }
  `;
  document.head.appendChild(style);
}

/** Theme HTML ships the hint under the query and Search. Create it only on older shells. */
function ensurePerplexitySearchKbHint(container) {
  ensurePerplexitySearchKbStyles();
  const row = container || document.querySelector('.perplexity-search-box');
  if (!row) return;
  let hint = document.getElementById('perplexity-search-kb-hint');
  if (!hint) {
    hint = row.querySelector('.perplexity-search-kb-hint');
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'perplexity-search-kb-hint';
    hint.className = 'perplexity-search-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = PERPLEXITY_SEARCH_KB_HINT_EMPTY;
    row.appendChild(hint);
  }
  if (!hint.id) hint.id = 'perplexity-search-kb-hint';
  if (hint.parentElement !== row) {
    row.appendChild(hint);
  }
  const items = getPerplexitySearchToolbarItems(row);
  hint.hidden = items.length < 2;
  const hasResults = visiblePerplexityResultItems(
    document.getElementById('perplexity-results')
  ).length > 0;
  hint.textContent = hasResults
    ? PERPLEXITY_SEARCH_KB_HINT_RESULTS
    : PERPLEXITY_SEARCH_KB_HINT_EMPTY;
}

/**
 * Perplexity search toolbar keyboard — focus query · Search, then ←→ / h l /
 * Home/End (composer parity). Input keeps normal typing; arrows move only at
 * text start/end. One Tab stop via roving tabindex.
 */
function wirePerplexitySearchToolbarKeyboard(row) {
  if (!row) return;
  ensurePerplexitySearchKbHint(row);
  refreshPerplexitySearchRovingTabindex(row);
  if (row.dataset.perplexitySearchKbWired === '1') return;
  row.dataset.perplexitySearchKbWired = '1';
  if (!row.getAttribute('role')) row.setAttribute('role', 'toolbar');
  if (!row.getAttribute('aria-label')) row.setAttribute('aria-label', 'Perplexity search');
  row.addEventListener('focusin', (e) => {
    const items = getPerplexitySearchToolbarItems(row);
    if (items.includes(e.target)) {
      refreshPerplexitySearchRovingTabindex(row, e.target);
      ensurePerplexitySearchKbHint(row);
    }
  });
  row.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getPerplexitySearchToolbarItems(row);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (active?.id === 'perplexity-query' || active?.id === 'perplexity-search-btn') return;
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (active?.id === 'perplexity-query' && !perplexitySearchInputAtMoveBoundary(active, 1)) {
        return;
      }
      if (
        idx === items.length - 1 &&
        (focusPerplexityFilterChipFirst() ||
          focusPerplexityResultsLast() ||
          (typeof tryChainFilterChipToFooterFirst === 'function' &&
            tryChainFilterChipToFooterFirst()))
      ) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.min(idx + 1, items.length - 1);
    } else if (back) {
      if (active?.id === 'perplexity-query' && !perplexitySearchInputAtMoveBoundary(active, -1)) {
        return;
      }
      if (idx === 0 && focusPerplexityResultsLast()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.max(idx - 1, 0);
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshPerplexitySearchRovingTabindex(row, items[next]);
    items[next].focus();
    if (items[next]?.id === 'perplexity-query' && typeof items[next].select === 'function') {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

/** Focusable Perplexity setup toolbar items (inline key · Save key). */
function getPerplexitySetupToolbarItems(container) {
  const row = container || document.querySelector('.perplexity-setup-row');
  if (!row) return [];
  const setup = document.getElementById('perplexity-setup');
  if (setup?.hidden) return [];
  const items = [];
  const keyInput = document.getElementById('perplexity-inline-key');
  const saveBtn = document.getElementById('perplexity-inline-save');
  if (keyInput && row.contains(keyInput) && !keyInput.hidden) items.push(keyInput);
  if (saveBtn && row.contains(saveBtn) && !saveBtn.hidden) items.push(saveBtn);
  return items.filter((el) => {
    if (!el || el.hidden) return false;
    return el.getClientRects().length > 0 || row.contains(el);
  });
}

function refreshPerplexitySetupRovingTabindex(container, preferred) {
  const row = container || document.querySelector('.perplexity-setup-row');
  const items = getPerplexitySetupToolbarItems(row);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/* Design-review Perplexity: shorter, warmer setup tip (KISS; Settings / search parity). */
/** How to move across key · Save key on the Perplexity setup toolbar. */
const PERPLEXITY_SETUP_KB_HINT =
  'Tab key · Save · ← → / h l · Home/End · Enter saves · key ↑ Perplexity icon · Save → footer';

function ensurePerplexitySetupKbStyles() {
  if (document.getElementById('mac-stats-perplexity-setup-kb-styles')) return;
  const style = document.createElement('style');
  style.id = 'mac-stats-perplexity-setup-kb-styles';
  style.textContent = `
    .perplexity-setup-kb-hint {
      flex: 1 1 100%;
      margin: 0;
      font-size: 11px;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
      opacity: 1;
    }
    body.theme-data-poster .perplexity-setup-kb-hint,
    body.theme-dark .perplexity-setup-kb-hint {
      /* Mix on #0b0b10 (was early #0e0e14). */
      color: color-mix(in srgb, #ffffff 66%, #0b0b10);
      opacity: 1;
    }
    .perplexity-setup-kb-hint[hidden] {
      display: none !important;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Theme HTML ships the hint under key · Save key.
 * It stays hidden until the setup panel is on screen. Create it only on older shells.
 */
function ensurePerplexitySetupKbHint(container) {
  ensurePerplexitySetupKbStyles();
  const row = container || document.querySelector('.perplexity-setup-row');
  if (!row) return;
  let hint = document.getElementById('perplexity-setup-kb-hint');
  if (!hint) {
    hint = row.querySelector('.perplexity-setup-kb-hint');
  }
  const items = getPerplexitySetupToolbarItems(row);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'perplexity-setup-kb-hint';
    hint.className = 'perplexity-setup-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    hint.textContent = PERPLEXITY_SETUP_KB_HINT;
    row.appendChild(hint);
  }
  if (!hint.id) hint.id = 'perplexity-setup-kb-hint';
  if (hint.parentElement !== row) {
    row.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = PERPLEXITY_SETUP_KB_HINT;
}

function wirePerplexitySetupToolbarKeyboard(row) {
  if (!row) return;
  ensurePerplexitySetupKbHint(row);
  refreshPerplexitySetupRovingTabindex(row);
  if (row.dataset.perplexitySetupKbWired === '1') return;
  row.dataset.perplexitySetupKbWired = '1';
  if (!row.getAttribute('role')) row.setAttribute('role', 'toolbar');
  if (!row.getAttribute('aria-label')) row.setAttribute('aria-label', 'Perplexity API key');
  row.addEventListener('focusin', (e) => {
    const items = getPerplexitySetupToolbarItems(row);
    if (items.includes(e.target)) {
      refreshPerplexitySetupRovingTabindex(row, e.target);
      ensurePerplexitySetupKbHint(row);
    }
  });
  row.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getPerplexitySetupToolbarItems(row);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (active?.id === 'perplexity-inline-key' || active?.id === 'perplexity-inline-save') {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (
        active?.id === 'perplexity-inline-key' &&
        !perplexitySearchInputAtMoveBoundary(active, 1)
      ) {
        return;
      }
      if (
        idx === items.length - 1 &&
        typeof tryChainFilterChipToFooterFirst === 'function' &&
        tryChainFilterChipToFooterFirst()
      ) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.min(idx + 1, items.length - 1);
    } else if (back) {
      if (
        active?.id === 'perplexity-inline-key' &&
        !perplexitySearchInputAtMoveBoundary(active, -1)
      ) {
        return;
      }
      if (idx === 0 && tryChainPerplexitySetupToIconLine()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.max(idx - 1, 0);
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshPerplexitySetupRovingTabindex(row, items[next]);
    items[next].focus();
    if (
      items[next]?.id === 'perplexity-inline-key' &&
      typeof items[next].setSelectionRange === 'function'
    ) {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

function perplexitySettingsInputAtMoveBoundary(input, direction) {
  if (!input || input.tagName !== 'INPUT') return true;
  if (direction > 0) {
    const len = (input.value || '').length;
    return input.selectionStart === len && input.selectionEnd === len;
  }
  return input.selectionStart === 0 && input.selectionEnd === 0;
}

/** Focusable Settings Perplexity key toolbar items (key input · Save · Clear). */
function getPerplexitySettingsToolbarItems(wrap) {
  const container = wrap || document.getElementById('perplexity-setting');
  if (!container) return [];
  const ids = [
    'perplexity-api-key-input',
    'perplexity-save-key',
    'perplexity-clear-key',
  ];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !container.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || container.contains(el);
    });
}

function refreshPerplexitySettingsToolbarRovingTabindex(wrap, preferred) {
  const container = wrap || document.getElementById('perplexity-setting');
  const items = getPerplexitySettingsToolbarItems(container);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across the Perplexity key, Save, and Clear when Settings is open. */
/* Settings Credentials: Tab-first Perplexity tip (Ollama / Discord parity). */
const PERPLEXITY_SETTINGS_TOOLBAR_KB_HINT =
  'Tab key · Save · Clear · ← → / h l · Home/End · arrows at key edges · edges jump to Perplexity icon or footer version';

/**
 * Theme HTML ships the hint under the key field, Save, and Clear.
 * It stays hidden until Settings is open. Create it only on older shells.
 */
function ensurePerplexitySettingsToolbarKbHint(wrap) {
  const container = wrap || document.getElementById('perplexity-setting');
  if (!container) return;
  const actions = container.querySelector('.perplexity-actions');
  if (!actions) return;
  let hint = actions.querySelector('.perplexity-settings-toolbar-kb-hint');
  const settingsOpen =
    typeof window.isSettingsModalOpen === 'function' &&
    window.isSettingsModalOpen();
  if (!settingsOpen) {
    if (hint) hint.hidden = true;
    return;
  }
  const items = getPerplexitySettingsToolbarItems(container);
  if (items.length < 2) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'perplexity-settings-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    actions.appendChild(hint);
  }
  hint.hidden = false;
  hint.textContent = PERPLEXITY_SETTINGS_TOOLBAR_KB_HINT;
}

/** Perplexity key first ← footer version when Settings is open. */
function tryChainPerplexitySettingsToolbarKeyToFooter() {
  if (
    typeof window.isSettingsModalOpen !== "function" ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (typeof window.tryChainFocusFooterVersion === "function") {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/** Perplexity Clear last → footer version when Settings is open. */
function tryChainPerplexitySettingsToolbarClearToFooter() {
  if (
    typeof window.isSettingsModalOpen !== "function" ||
    !window.isSettingsModalOpen()
  ) {
    return false;
  }
  if (typeof window.tryChainFocusFooterVersion === "function") {
    return window.tryChainFocusFooterVersion();
  }
  return false;
}

/**
 * Settings Perplexity key toolbar keyboard — focus key input · Save · Clear,
 * then ←→ / h l / Home/End (Discord settings toolbar parity).
 */
function wirePerplexitySettingsToolbarKeyboard(wrap) {
  const container = wrap || document.getElementById('perplexity-setting');
  if (!container) return;
  ensurePerplexitySettingsToolbarKbHint(container);
  refreshPerplexitySettingsToolbarRovingTabindex(container);
  if (container.dataset.perplexitySettingsToolbarKbWired === '1') return;
  container.dataset.perplexitySettingsToolbarKbWired = '1';
  if (!container.getAttribute('role')) container.setAttribute('role', 'toolbar');
  if (!container.getAttribute('aria-label')) {
    container.setAttribute('aria-label', 'Perplexity API key');
  }
  container.addEventListener('focusin', (e) => {
    const items = getPerplexitySettingsToolbarItems(container);
    if (items.includes(e.target)) {
      refreshPerplexitySettingsToolbarRovingTabindex(container, e.target);
      ensurePerplexitySettingsToolbarKbHint(container);
    }
  });
  container.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getPerplexitySettingsToolbarItems(container);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        active?.id === 'perplexity-api-key-input' ||
        active?.id === 'perplexity-save-key' ||
        active?.id === 'perplexity-clear-key'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (
        active?.id === 'perplexity-api-key-input' &&
        !perplexitySettingsInputAtMoveBoundary(active, 1)
      ) {
        return;
      }
      if (idx === items.length - 1) {
        if (tryChainPerplexitySettingsToolbarClearToFooter()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx + 1;
    } else if (back) {
      if (
        active?.id === 'perplexity-api-key-input' &&
        !perplexitySettingsInputAtMoveBoundary(active, -1)
      ) {
        return;
      }
      if (idx === 0) {
        if (tryChainPerplexitySettingsToIconLine()) {
          e.preventDefault();
          e.stopPropagation();
        } else if (tryChainPerplexitySettingsToolbarKeyToFooter()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      next = idx - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshPerplexitySettingsToolbarRovingTabindex(container, items[next]);
    items[next].focus();
    if (
      items[next]?.id === 'perplexity-api-key-input' &&
      typeof items[next].setSelectionRange === 'function'
    ) {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

window.tryChainIconPerplexityToSettingsFirst = tryChainIconPerplexityToSettingsFirst;
window.tryChainPerplexitySettingsToIconLine = tryChainPerplexitySettingsToIconLine;
window.tryChainIconPerplexityToSectionFirst = tryChainIconPerplexityToSectionFirst;
window.tryChainPerplexityGlanceToIconLine = tryChainPerplexityGlanceToIconLine;
window.tryChainPerplexityGlanceToFooter = tryChainPerplexityGlanceToFooter;
window.focusPerplexityCollapsedGlance = focusPerplexityCollapsedGlance;
window.isPerplexityCollapsedGlanceVisible = isPerplexityCollapsedGlanceVisible;

function ensurePerplexitySearchToolbarKeyboard() {
  const searchBox = document.querySelector('.perplexity-search-box');
  if (searchBox) wirePerplexitySearchToolbarKeyboard(searchBox);
  const setupRow = document.querySelector('.perplexity-setup-row');
  if (setupRow) wirePerplexitySetupToolbarKeyboard(setupRow);
  wirePerplexitySettingsToolbarKeyboard();
}

/** @type {boolean} */
let perplexityConfigured = false;
/** @type {boolean} */
let perplexityCollapsed = true;
/** @type {{ query: string, count: number, weather?: boolean, error?: boolean } | null} */
let perplexityLastSearch = null;
/** @type {boolean} */
let perplexitySearchBusyForGlance = false;

const PERPLEXITY_API_KEY_HELP_URL = 'https://www.perplexity.ai/settings/api';

/**
 * Theme HTML ships #perplexity-setup (hidden) with the setup keyboard hint.
 * Create the panel only on older shells. Always wire Save once.
 */
function ensurePerplexitySetupPanel() {
  const content = document.getElementById('perplexity-content');
  if (!content) return;

  let setup = document.getElementById('perplexity-setup');
  if (!setup) {
    setup = document.createElement('div');
    setup.id = 'perplexity-setup';
    setup.className = 'perplexity-setup';
    setup.hidden = true;
    setup.innerHTML =
      '<p class="perplexity-setup-lead">Web search needs a Perplexity API key. Create a free key on their site, then paste it here. It is stored in the macOS Keychain.</p>' +
      '<p class="perplexity-setup-link"><a href="' +
      PERPLEXITY_API_KEY_HELP_URL +
      '" target="_blank" rel="noopener noreferrer">Get an API key at perplexity.ai/settings/api</a></p>' +
      '<div class="perplexity-setup-row" role="toolbar" aria-label="Perplexity API key">' +
      '<input type="password" id="perplexity-inline-key" class="perplexity-inline-key" placeholder="Paste API key (pplx-…)" autocomplete="off" />' +
      '<button type="button" id="perplexity-inline-save" class="perplexity-inline-save">Save key</button>' +
      '<div id="perplexity-setup-kb-hint" class="perplexity-setup-kb-hint" hidden aria-hidden="true">' +
      PERPLEXITY_SETUP_KB_HINT +
      '</div>' +
      '</div>' +
      '<p class="perplexity-setup-note" id="perplexity-setup-note" hidden></p>';
    content.insertBefore(setup, content.firstChild);
  }

  if (setup.dataset.perplexitySetupSaveWired === '1') {
    ensurePerplexitySearchToolbarKeyboard();
    return;
  }
  setup.dataset.perplexitySetupSaveWired = '1';

  const inlineSave = document.getElementById('perplexity-inline-save');
  const inlineKey = document.getElementById('perplexity-inline-key');
  if (inlineSave && inlineKey) {
    let inlineSaveBusy = false;
    const saveInline = async () => {
      if (inlineSaveBusy) return;
      if (inlineSave.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      const key = inlineKey.value.trim();
      const note = document.getElementById('perplexity-setup-note');
      if (!key) {
        if (note) {
          note.hidden = false;
          note.textContent = 'Paste a key first (it usually starts with pplx-).';
        }
        return;
      }
      inlineSaveBusy = true;
      inlineSave.disabled = true;
      inlineSave.classList.remove('is-just-saved');
      if (inlineSave._saveFlashOriginalLabel == null) {
        inlineSave._saveFlashOriginalLabel = inlineSave.textContent || 'Save key';
      }
      inlineSave.textContent = 'Saving…';
      try {
        await invoke('store_credential', {
          request: { account: PERPLEXITY_KEYCHAIN_ACCOUNT, password: key },
        });
        inlineKey.value = '';
        if (note) note.hidden = true;
        inlineSaveBusy = false;
        inlineSave.disabled = false;
        if (typeof flashSaveButton === 'function') {
          flashSaveButton(inlineSave, { savedLabel: 'Saved', durationMs: 1600 });
        }
        await refreshPerplexityStatus();
        if (document.getElementById('perplexity-query')) {
          document.getElementById('perplexity-query').focus();
        }
      } catch (e) {
        console.error('Perplexity save key:', e);
        inlineSaveBusy = false;
        inlineSave.disabled = false;
        inlineSave.textContent =
          inlineSave._saveFlashOriginalLabel || 'Save key';
        inlineSave._saveFlashOriginalLabel = null;
        if (note) {
          note.hidden = false;
          note.textContent = 'Could not save key: ' + String(e);
        }
      }
    };
    inlineSave.addEventListener('click', saveInline);
    inlineKey.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        saveInline();
      }
    });
  }
  ensurePerplexitySearchToolbarKeyboard();
}

function updatePerplexitySetupVisibility() {
  ensurePerplexitySetupPanel();
  const setup = document.getElementById('perplexity-setup');
  const content = document.getElementById('perplexity-content');
  const searchBox = content ? content.querySelector('.perplexity-search-box') : null;
  const resultsEl = document.getElementById('perplexity-results');
  const showSetup = !perplexityCollapsed && !perplexityConfigured;
  if (setup) setup.hidden = !showSetup;
  if (searchBox) searchBox.hidden = showSetup;
  if (resultsEl) resultsEl.hidden = showSetup;
  if (showSetup) {
    const inlineKey = document.getElementById('perplexity-inline-key');
    if (inlineKey) {
      setTimeout(() => inlineKey.focus(), 50);
    }
  }
  ensurePerplexitySearchToolbarKeyboard();
}

async function refreshPerplexityStatus() {
  // Parked: skip key-status IPC + glance/setup paint (#14).
  if (windowWorkPaused()) return;
  const invoke = getInvoke();
  if (!invoke) {
    applyPerplexityLastGlanceState();
    return;
  }
  try {
    const configured = await invoke('is_perplexity_configured');
    if (windowWorkPaused()) {
      perplexityConfigured = !!configured;
      return;
    }
    perplexityConfigured = !!configured;
    // Header: never shout "No API key" on a fresh install — hide until section is open + key exists.
    const headerStatus = document.getElementById('perplexity-config-status');
    if (headerStatus) {
      if (perplexityCollapsed || !perplexityConfigured) {
        headerStatus.textContent = '';
        headerStatus.hidden = true;
      } else {
        headerStatus.hidden = false;
        headerStatus.textContent = 'API key set';
      }
    }
    updatePerplexityConfigStatus(
      perplexityConfigured ? 'Key set' : 'No key',
      'perplexity-settings-status'
    );
  } catch (_) {
    if (windowWorkPaused()) return;
    perplexityConfigured = false;
    const headerStatus = document.getElementById('perplexity-config-status');
    if (headerStatus) {
      headerStatus.textContent = '';
      headerStatus.hidden = true;
    }
    updatePerplexityConfigStatus('None yet', 'perplexity-settings-status');
  }
  if (windowWorkPaused()) return;
  updatePerplexitySetupVisibility();
  applyPerplexityLastGlanceState();
  if (
    typeof window.applySettingsPerplexityKeyAttentionGlanceState === 'function'
  ) {
    window.applySettingsPerplexityKeyAttentionGlanceState();
  }
}

function truncatePerplexityGlancePreview(raw, maxLen) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const n = typeof maxLen === 'number' && maxLen > 8 ? maxLen : 48;
  if (s.length <= n) return s;
  return s.slice(0, Math.max(1, n - 1)).trimEnd() + '…';
}

/** Expand Perplexity if collapsed (glance click). */
function ensurePerplexitySectionExpanded() {
  const content = document.getElementById('perplexity-content');
  const section = document.querySelector('.perplexity-section');
  const header = document.getElementById('perplexity-header');
  const divider = document.getElementById('perplexity-details-divider');
  if (!content) return;
  if (!perplexityCollapsed && !content.classList.contains('collapsed')) {
    return;
  }
  perplexityCollapsed = false;
  setSectionCollapsed('perplexity_collapsed', false);
  content.classList.remove('collapsed');
  if (section) section.classList.remove('collapsed');
  if (divider) divider.style.display = '';
  if (header && header._syncCollapseA11y) header._syncCollapseA11y();
  syncSectionIcon('icon-perplexity', true);
  updatePerplexitySetupVisibility();
  void refreshPerplexityStatus();
}

/** Last-search / key glance under Perplexity header (AI Chat / Debug Log parity). */
function ensurePerplexityLastGlance() {
  const header = document.getElementById('perplexity-header');
  if (!header) return null;
  let glance = document.getElementById('perplexity-last-glance');
  if (!glance) {
    glance = document.createElement('div');
    glance.id = 'perplexity-last-glance';
    glance.className = 'perplexity-last-glance';
    glance.hidden = true;
    glance.innerHTML = '<span id="perplexity-last-glance-text"></span>';
    header.insertAdjacentElement('afterend', glance);
    wirePerplexityLastGlanceClick(glance);
  }
  return glance;
}

function applyPerplexityLastGlanceState() {
  const glance = ensurePerplexityLastGlance();
  if (!glance) {
    applyPerplexityAttentionGlanceState();
    return;
  }
  const text = document.getElementById('perplexity-last-glance-text');
  glance.classList.remove(
    'has-results',
    'has-error',
    'needs-key',
    'is-searching',
    'is-ready'
  );

  const filterLabel = perplexityFilterAttentionLabel();
  if (filterLabel && perplexityCollapsed) {
    glance.hidden = false;
    glance.classList.add('is-ready');
    if (text) text.textContent = `Filter · ${filterLabel}`;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    glance.title = `${filterLabel} filter active. Click to expand and show All · ↑ → Perplexity icon · ↓ → footer`;
    glance.setAttribute(
      'aria-label',
      `Perplexity ${filterLabel} filter. Click to expand and clear · ↑ Perplexity icon · ↓ footer`
    );
    applyPerplexityAttentionGlanceState();
    return;
  }

  if (perplexitySearchBusyForGlance && perplexityLastSearch && perplexityLastSearch.query) {
    const preview = truncatePerplexityGlancePreview(perplexityLastSearch.query, 44);
    glance.hidden = false;
    glance.classList.add('is-searching');
    if (text) text.textContent = `Searching · ${preview}`;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    const chainHint = perplexityCollapsed ? ' · ↑ → Perplexity icon · ↓ → footer' : '';
    glance.title = `Show Perplexity Search${chainHint}`;
    glance.setAttribute(
      'aria-label',
      `Searching for ${preview}${perplexityCollapsed ? ' · ↑ Perplexity icon · ↓ footer' : ''}`
    );
    applyPerplexityAttentionGlanceState();
    return;
  }

  if (perplexityLastSearch && perplexityLastSearch.query) {
    const preview = truncatePerplexityGlancePreview(perplexityLastSearch.query, 40);
    const last = perplexityLastSearch;
    glance.hidden = false;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    const chainHint = perplexityCollapsed ? ' · ↑ → Perplexity icon · ↓ → footer' : '';
    const chainAria = perplexityCollapsed ? ' · ↑ Perplexity icon · ↓ footer' : '';
    if (last.error) {
      glance.classList.add('has-error');
      if (text) text.textContent = `Last · ${preview} · error`;
      glance.title = `Show last search error${chainHint}`;
      glance.setAttribute(
        'aria-label',
        `Last Perplexity search failed: ${preview}${chainAria}`
      );
      applyPerplexityAttentionGlanceState();
      return;
    }
    glance.classList.add('has-results');
    let outcome = 'no results';
    const n = Number(last.count) || 0;
    if (n > 0) outcome = `${n} result${n === 1 ? '' : 's'}`;
    else if (last.weather) outcome = 'weather';
    if (text) text.textContent = `Last · ${preview} · ${outcome}`;
    glance.title = `Show last Perplexity results${chainHint}`;
    glance.setAttribute(
      'aria-label',
      `Last Perplexity search: ${preview}, ${outcome}. Click to open${chainAria}`
    );
    applyPerplexityAttentionGlanceState();
    return;
  }

  if (!perplexityConfigured) {
    glance.hidden = false;
    glance.classList.add('needs-key');
    if (text) text.textContent = 'Key · add API key';
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    const chainHint = perplexityCollapsed ? ' · ↑ → Perplexity icon · ↓ → footer' : '';
    glance.title = `Add a Perplexity API key${chainHint}`;
    glance.setAttribute(
      'aria-label',
      `Perplexity needs an API key. Click to set up${
        perplexityCollapsed ? ' · ↑ Perplexity icon · ↓ footer' : ''
      }`
    );
    applyPerplexityAttentionGlanceState();
    return;
  }

  // Collapsed: always show a glance so keep-header is useful (Monitors parity).
  if (perplexityCollapsed) {
    glance.hidden = false;
    glance.classList.add('is-ready');
    if (text) text.textContent = 'Ready · search';
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    glance.title = 'Show Perplexity Search · ↑ → Perplexity icon · ↓ → footer';
    glance.setAttribute(
      'aria-label',
      'Perplexity ready. Click to expand and search · ↑ Perplexity icon · ↓ footer'
    );
    applyPerplexityAttentionGlanceState();
    return;
  }

  glance.hidden = true;
  applyPerplexityAttentionGlanceState();
}

/**
 * Top/error attention glance above Perplexity filters (Debug Log / Monitors Down·Slow parity).
 * Visible when the section is open and the last search failed or has more than Top-N hits.
 */
function ensurePerplexityAttentionGlance() {
  ensurePerplexityFilterChips();
  const chips = document.getElementById('perplexity-filter-chips');
  const content = document.getElementById('perplexity-content');
  let glance = document.getElementById('perplexity-attention-glance');
  if (!glance) {
    glance = document.createElement('div');
    glance.id = 'perplexity-attention-glance';
    glance.className = 'perplexity-attention-glance';
    glance.hidden = true;
    glance.innerHTML = '<span id="perplexity-attention-glance-text"></span>';
    if (chips) {
      chips.insertAdjacentElement('beforebegin', glance);
    } else if (content) {
      content.insertAdjacentElement('afterbegin', glance);
    } else {
      return null;
    }
    wirePerplexityAttentionGlanceClick(glance);
  } else if (chips && glance.nextElementSibling !== chips) {
    chips.insertAdjacentElement('beforebegin', glance);
  }
  return glance;
}

/**
 * Key-not-set attention glance above Perplexity setup (AI Chat Offline / Errors parity).
 * Visible when the section is open and no API key is configured.
 */
function ensurePerplexityKeyAttentionGlance() {
  ensurePerplexitySetupPanel();
  const setup = document.getElementById('perplexity-setup');
  const content = document.getElementById('perplexity-content');
  let glance = document.getElementById('perplexity-key-attention-glance');
  if (!glance) {
    glance = document.createElement('div');
    glance.id = 'perplexity-key-attention-glance';
    glance.className = 'perplexity-key-attention-glance';
    glance.hidden = true;
    glance.innerHTML = '<span id="perplexity-key-attention-glance-text"></span>';
    if (setup) {
      setup.insertAdjacentElement('beforebegin', glance);
    } else if (content) {
      content.insertAdjacentElement('afterbegin', glance);
    } else {
      return null;
    }
    wirePerplexityKeyAttentionGlanceClick(glance);
  } else if (setup && glance.nextElementSibling !== setup) {
    setup.insertAdjacentElement('beforebegin', glance);
  }
  return glance;
}

function applyPerplexityKeyAttentionGlanceState() {
  if (perplexityCollapsed || perplexityConfigured) {
    const glance = document.getElementById('perplexity-key-attention-glance');
    if (glance) glance.hidden = true;
    return;
  }
  const glance = ensurePerplexityKeyAttentionGlance();
  if (!glance) return;
  const text = document.getElementById('perplexity-key-attention-glance-text');
  glance.hidden = false;
  glance.classList.add('is-not-set');
  glance.setAttribute('role', 'button');
  glance.tabIndex = 0;
  if (text) text.textContent = 'Search · Not set · add API key';
  glance.title = 'Perplexity needs an API key. Click to paste one';
  glance.setAttribute(
    'aria-label',
    'Perplexity API key not set. Click to focus the key field'
  );
}

function wirePerplexityKeyAttentionGlanceClick(glance) {
  if (!glance || glance.dataset.perplexityKeyAttentionWired === '1') return;
  glance.dataset.perplexityKeyAttentionWired = '1';
  const activate = () => {
    ensurePerplexitySectionExpanded();
    updatePerplexitySetupVisibility();
    const inlineKey = document.getElementById('perplexity-inline-key');
    if (inlineKey && typeof inlineKey.focus === 'function') {
      try {
        inlineKey.focus();
      } catch (_) {
        /* ignore */
      }
    }
  };
  glance.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

function applyPerplexityAttentionGlanceState() {
  applyPerplexityKeyAttentionGlanceState();
  const glance = ensurePerplexityAttentionGlance();
  if (!glance) return;
  const text = document.getElementById('perplexity-attention-glance-text');
  const filterLabel = perplexityFilterAttentionLabel();
  if (filterLabel && !perplexityCollapsed && perplexityConfigured) {
    glance.hidden = false;
    glance.classList.remove('has-error', 'has-top');
    glance.classList.add('is-filter');
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (text) text.textContent = `Search · Filter · ${filterLabel}`;
    glance.title = `${filterLabel} filter active. Click to show All`;
    glance.setAttribute(
      'aria-label',
      `Perplexity ${filterLabel} filter. Click to clear`
    );
    return;
  }
  glance.classList.remove('is-filter');
  const last = perplexityLastSearch;
  const n = last ? Number(last.count) || 0 : 0;
  const hasError = !!(last && last.error);
  const hasTop = !!(last && !last.error && n > PERPLEXITY_TOP_N);
  if (
    perplexityCollapsed ||
    perplexitySearchBusyForGlance ||
    !perplexityConfigured ||
    (!hasError && !hasTop)
  ) {
    glance.hidden = true;
    glance.classList.remove('has-error', 'has-top');
    return;
  }
  glance.hidden = false;
  glance.classList.toggle('has-error', hasError);
  glance.classList.toggle('has-top', !hasError && hasTop);
  glance.setAttribute('role', 'button');
  glance.tabIndex = 0;
  if (hasError) {
    const preview = truncatePerplexityGlancePreview(last.query || '', 36);
    if (text) {
      text.textContent = preview
        ? `Search · error · ${preview}`
        : 'Search · error';
    }
    glance.title = 'Show last search error (focus query)';
    glance.setAttribute(
      'aria-label',
      `Last Perplexity search failed${preview ? `: ${preview}` : ''}. Click to focus query`
    );
    return;
  }
  if (text) {
    text.textContent = `Search · ${n} results · Top`;
  }
  glance.title = `Show top ${PERPLEXITY_TOP_N} results only (Top filter)`;
  glance.setAttribute(
    'aria-label',
    `Last Perplexity search has ${n} results. Click to open Top filter`
  );
}

function activatePerplexityAttentionGlance() {
  ensurePerplexitySectionExpanded();
  if (perplexityFilterAttentionLabel()) {
    setPerplexityFilterMode('all');
    const queryInput = document.getElementById('perplexity-query');
    if (queryInput && typeof queryInput.focus === 'function') {
      try {
        queryInput.focus();
      } catch (_) {
        /* ignore */
      }
    }
    return;
  }
  const last = perplexityLastSearch;
  const queryInput = document.getElementById('perplexity-query');
  const resultsEl = document.getElementById('perplexity-results');
  if (last && last.error) {
    const errEl = resultsEl?.querySelector('.perplexity-empty-error');
    if (errEl && typeof errEl.scrollIntoView === 'function') {
      errEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    if (queryInput && typeof queryInput.focus === 'function') {
      try {
        queryInput.focus();
      } catch (_) {
        /* ignore */
      }
    }
    return;
  }
  setPerplexityFilterMode('top');
  const first = visiblePerplexityResultItems(resultsEl)[0];
  if (first && typeof first.scrollIntoView === 'function') {
    first.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (typeof first.focus === 'function') first.focus();
  } else {
    const chip =
      document.querySelector(
        '#perplexity-filter-chips [data-perplexity-filter="top"]'
      ) || document.getElementById('perplexity-filter-chips');
    chip?.focus?.();
  }
}

function wirePerplexityAttentionGlanceClick(glance) {
  if (!glance || glance.dataset.perplexityAttentionWired === '1') return;
  glance.dataset.perplexityAttentionWired = '1';
  const activate = () => activatePerplexityAttentionGlance();
  glance.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

function wirePerplexityLastGlanceClick(glance) {
  if (!glance || glance.dataset.perplexityGlanceWired === '1') return;
  glance.dataset.perplexityGlanceWired = '1';
  const activate = () => {
    ensurePerplexitySectionExpanded();
    if (perplexityFilterAttentionLabel()) {
      setPerplexityFilterMode('all');
      const queryInput = document.getElementById('perplexity-query');
      if (queryInput && typeof queryInput.focus === 'function') {
        try {
          queryInput.focus();
        } catch (_) {
          /* ignore */
        }
      }
      return;
    }
    if (!perplexityConfigured) {
      const inlineKey = document.getElementById('perplexity-inline-key');
      if (inlineKey && typeof inlineKey.focus === 'function') {
        try {
          inlineKey.focus();
        } catch (_) {
          /* ignore */
        }
      }
      return;
    }
    const resultsEl = document.getElementById('perplexity-results');
    const queryInput = document.getElementById('perplexity-query');
    if (resultsEl && perplexityLastSearch && !perplexityLastSearch.error) {
      const n = Number(perplexityLastSearch.count) || 0;
      if (n > PERPLEXITY_TOP_N) {
        setPerplexityFilterMode('top');
      }
      if (typeof resultsEl.scrollIntoView === 'function') {
        resultsEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
    if (queryInput && typeof queryInput.focus === 'function') {
      try {
        queryInput.focus();
      } catch (_) {
        /* ignore */
      }
    }
  };
  glance.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      activate();
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'k') {
      if (tryChainPerplexityGlanceToIconLine()) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (tryChainPerplexityGlanceToFooter()) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  });
}

const PERPLEXITY_RESULTS_FIRST_PAINT =
  'Nothing here yet. Search the web';

/** Old first paint used an em dash. Fold it so stale HTML still rewrites. */
function firstPaintCopyIsCurrentOrLegacy(raw, current) {
  if (raw === current) return true;
  const fold = (s) =>
    String(s || '')
      .replace(/[\u2013\u2014]/g, '.')
      .replace(/\s*\.\s*/g, '. ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  return fold(raw) === fold(current);
}

/** Calm copy until a search fills the results region. Theme HTML uses the same line. */
function paintPerplexityResultsFirstPaint(resultsEl) {
  if (!resultsEl) return;
  if (
    resultsEl.querySelector(
      '.perplexity-result-item, .perplexity-weather-card, .perplexity-empty-error, .perplexity-filter-miss'
    )
  ) {
    return;
  }
  const existing = resultsEl.querySelector('.perplexity-empty');
  const raw = (existing ? existing.textContent : resultsEl.textContent || '')
    .replace(/\s+/g, ' ')
    .trim();
  const stale =
    raw === '' ||
    raw === '—' ||
    raw === '-' ||
    firstPaintCopyIsCurrentOrLegacy(raw, PERPLEXITY_RESULTS_FIRST_PAINT);
  if (!stale) return;
  if (existing && raw === PERPLEXITY_RESULTS_FIRST_PAINT) {
    existing.classList.add('perplexity-results-first-paint');
    return;
  }
  resultsEl.innerHTML =
    '<div class="perplexity-empty perplexity-results-first-paint" role="status">' +
    PERPLEXITY_RESULTS_FIRST_PAINT +
    '</div>';
}

function initPerplexitySection() {
  const header = document.getElementById('perplexity-header');
  const content = document.getElementById('perplexity-content');
  const section = document.querySelector('.perplexity-section');
  const divider = document.getElementById('perplexity-details-divider');
  const searchBtn = document.getElementById('perplexity-search-btn');
  const queryInput = document.getElementById('perplexity-query');
  const resultsEl = document.getElementById('perplexity-results');
  paintPerplexityResultsFirstPaint(resultsEl);

  if (!header || !content) return;

  perplexityCollapsed = getSectionCollapsed('perplexity_collapsed');
  const applyPerplexityCollapsed = () => {
    setIconPaneVisibility(section, content, perplexityCollapsed, divider);
    if (header._syncCollapseA11y) header._syncCollapseA11y();
    applyPerplexityLastGlanceState();
    // Collapsed: glance is hidden — skip key-status IPC until expand / Settings (#14).
    if (!perplexityCollapsed) {
      refreshPerplexityStatus();
    }
    syncSectionIcon('icon-perplexity', !perplexityCollapsed);
    const icon = document.getElementById('icon-perplexity');
    if (icon) {
      icon.title = perplexityCollapsed ? 'Perplexity Search' : 'Hide Perplexity Search';
    }
    const glance = document.getElementById('perplexity-last-glance');
    if (glance && perplexityCollapsed) glance.hidden = true;
  };
  applyPerplexityCollapsed();

  wireCollapsibleHeaderA11y(header, {
    contentId: 'perplexity-content',
    getExpanded: () => !perplexityCollapsed,
    ignoreSelector: '#perplexity-last-glance',
    onToggle: () => {
      perplexityCollapsed = !perplexityCollapsed;
      setSectionCollapsed('perplexity_collapsed', perplexityCollapsed);
      applyPerplexityCollapsed();
    },
  });

  header.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('#perplexity-last-glance')) return;
    perplexityCollapsed = !perplexityCollapsed;
    setSectionCollapsed('perplexity_collapsed', perplexityCollapsed);
    applyPerplexityCollapsed();
  });

  if (searchBtn && queryInput && resultsEl) {
    let perplexitySearchInFlight = false;
    let perplexitySearchFlashTimer = null;
    if (searchBtn.dataset.idleLabel == null) {
      searchBtn.dataset.idleLabel = searchBtn.textContent || 'Search';
    }

    const setPerplexitySearchBusy = (busy) => {
      perplexitySearchInFlight = !!busy;
      perplexitySearchBusyForGlance = !!busy;
      if (perplexitySearchFlashTimer) {
        clearTimeout(perplexitySearchFlashTimer);
        perplexitySearchFlashTimer = null;
      }
      searchBtn.classList.remove('is-just-saved');
      if (busy) {
        searchBtn.disabled = true;
        searchBtn.textContent = 'Searching…';
        searchBtn.title = 'Search in progress';
      } else {
        searchBtn.disabled = false;
        searchBtn.textContent = searchBtn.dataset.idleLabel || 'Search';
        searchBtn.title = 'Search the web with Perplexity';
      }
      applyPerplexityLastGlanceState();
    };

    const flashPerplexitySearched = () => {
      if (perplexitySearchFlashTimer) {
        clearTimeout(perplexitySearchFlashTimer);
        perplexitySearchFlashTimer = null;
      }
      const idle = searchBtn.dataset.idleLabel || 'Search';
      searchBtn.disabled = false;
      searchBtn.classList.add('is-just-saved');
      searchBtn.textContent = 'Searched';
      searchBtn.title = 'Search complete';
      perplexitySearchFlashTimer = setTimeout(() => {
        searchBtn.classList.remove('is-just-saved');
        searchBtn.textContent = idle;
        searchBtn.title = 'Search the web with Perplexity';
        perplexitySearchFlashTimer = null;
      }, 1600);
    };

    const runPerplexitySearch = async () => {
      const query = queryInput.value.trim();
      if (!query) return;
      if (perplexitySearchInFlight) {
        console.log('[Perplexity] Search ignored — already in flight');
        return;
      }
      const invoke = getInvoke();
      if (!invoke) {
        resultsEl.innerHTML = '<div class="perplexity-empty" role="status">App not ready.</div>';
        ensurePerplexityResultsKbHint(resultsEl, false);
        return;
      }
      if (!perplexityConfigured) {
        await refreshPerplexityStatus();
        updatePerplexitySetupVisibility();
        applyPerplexityLastGlanceState();
        return;
      }
      perplexityLastSearch = { query: query, count: 0 };
      setPerplexitySearchBusy(true);
      resultsEl.innerHTML = '<div class="perplexity-empty" role="status">Searching…</div>';
      ensurePerplexityResultsKbHint(resultsEl, false);
      let searchOk = false;
      try {
        const resp = await invoke('perplexity_search', { request: { query: query, max_results: 10 } });
        const esc = (window.Ollama && window.Ollama.escapeHtml)
          ? window.Ollama.escapeHtml
          : function (t) {
              const d = document.createElement('div');
              d.textContent = t == null ? '' : String(t);
              return d.innerHTML;
            };
        let weatherHtml = '';
        if (resp.weather_markdown) {
          let body = '';
          if (typeof marked !== 'undefined') {
            try {
              marked.setOptions({ breaks: true, gfm: true });
              body = marked.parse(String(resp.weather_markdown));
            } catch (_) {
              body = '<pre>' + esc(resp.weather_markdown) + '</pre>';
            }
          } else {
            body = esc(String(resp.weather_markdown)).replace(/\n/g, '<br>');
          }
          weatherHtml =
            '<article class="perplexity-weather-card">' +
            '<div class="perplexity-result-meta">Live conditions · Open-Meteo</div>' +
            '<div class="perplexity-weather-body chat-message markdown-body">' + body + '</div>' +
            '</article>';
        }
        if (!resp.results || resp.results.length === 0) {
          resultsEl.innerHTML = weatherHtml ||
            '<div class="perplexity-empty" role="status">No results.</div>';
          ensurePerplexityResultsKbHint(resultsEl, false);
          perplexityLastSearch = {
            query: query,
            count: 0,
            weather: !!weatherHtml,
          };
          searchOk = true;
          return;
        }
        resultsEl.innerHTML = weatherHtml + resp.results.map(function (r, i) {
          const title = esc(r.title || 'Untitled');
          const url = esc(r.url || '#');
          const snippetRaw = formatPerplexitySnippet(
            String(r.snippet || '')
              .replace(/\\n/g, '\n')
              .replace(/\r/g, '')
          );
          let snippetHtml = '';
          if (snippetRaw) {
            const lines = snippetRaw.split('\n').map((l) => l.trim()).filter(Boolean);
            const allBullets = lines.length > 0 && lines.every((l) => l.startsWith('• '));
            if (allBullets) {
              snippetHtml = '<ul class="perplexity-result-list">' +
                lines.map((l) => '<li>' + esc(l.replace(/^•\s*/, '')) + '</li>').join('') +
                '</ul>';
            } else {
              snippetHtml = '<div class="perplexity-result-snippet">' +
                esc(snippetRaw).replace(/\n/g, '<br>') +
                '</div>';
            }
          }
          let domain = '';
          try {
            domain = r.url ? new URL(r.url).hostname.replace(/^www\./, '') : '';
          } catch (_) {}
          const date = r.date || r.last_updated || '';
          const meta = [domain, date].filter(Boolean).join(' · ');
          const itemClasses = ['perplexity-result-item'];
          if (snippetHtml) itemClasses.push('has-snippet');
          if (i < PERPLEXITY_TOP_N) itemClasses.push('is-top');
          return '<article class="' + itemClasses.join(' ') + '" role="option" tabindex="-1" aria-selected="false" data-url="' + url + '" title="Enter / Space opens · c copies URL · ↑↓ / j k to move · Esc clears" aria-label="Search result. Enter / Space opens · c copies URL">' +
            '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + title + '</a>' +
            (meta ? '<div class="perplexity-result-meta">' + esc(meta) + '</div>' : '') +
            snippetHtml +
            '</article>';
        }).join('');
        decoratePerplexityResultItems(resultsEl);
        applyPerplexityResultsFilter();
        perplexityLastSearch = {
          query: query,
          count: resp.results.length,
          weather: !!weatherHtml,
        };
        searchOk = true;
      } catch (err) {
        resultsEl.innerHTML = '<div class="perplexity-empty perplexity-empty-error" role="alert">Error: ' + String(err) + '</div>';
        ensurePerplexityResultsKbHint(resultsEl, false);
        perplexityLastSearch = { query: query, count: 0, error: true };
      } finally {
        setPerplexitySearchBusy(false);
        if (searchOk) flashPerplexitySearched();
      }
    };

    wirePerplexityResultsKeyboard(resultsEl);

    searchBtn.addEventListener('click', () => {
      void runPerplexitySearch();
    });
    queryInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey) return;
      e.preventDefault();
      if (perplexitySearchInFlight) return;
      void runPerplexitySearch();
    });
  }

  ensurePerplexitySearchToolbarKeyboard();

  // Settings: Save / Clear API key (busy-guard + flash; Discord token parity)
  const saveBtn = document.getElementById('perplexity-save-key');
  const clearBtn = document.getElementById('perplexity-clear-key');
  const keyInput = document.getElementById('perplexity-api-key-input');
  let perplexityKeyBusy = false;

  function setPerplexityKeyBusy(busy, which) {
    perplexityKeyBusy = !!busy;
    if (saveBtn) {
      saveBtn.disabled = !!busy;
      if (busy && which === 'save') {
        saveBtn.classList.remove('is-just-saved');
        if (saveBtn._saveFlashOriginalLabel == null) {
          saveBtn._saveFlashOriginalLabel = saveBtn.textContent || 'Save key';
        }
        saveBtn.textContent = 'Saving…';
      } else if (!busy && !saveBtn.classList.contains('is-just-saved')) {
        saveBtn.textContent = saveBtn._saveFlashOriginalLabel || 'Save key';
        saveBtn._saveFlashOriginalLabel = null;
      }
    }
    if (clearBtn) {
      clearBtn.disabled = !!busy;
      if (busy && which === 'clear') {
        clearBtn.classList.remove('is-just-saved');
        if (clearBtn._saveFlashOriginalLabel == null) {
          clearBtn._saveFlashOriginalLabel = clearBtn.textContent || 'Clear key';
        }
        clearBtn.textContent = 'Clearing…';
      } else if (!busy && !clearBtn.classList.contains('is-just-saved')) {
        clearBtn.textContent = clearBtn._saveFlashOriginalLabel || 'Clear key';
        clearBtn._saveFlashOriginalLabel = null;
      }
    }
  }

  function flashPerplexityKeyBtn(btn, savedLabel) {
    if (!btn) return;
    if (typeof flashSaveButton === 'function') {
      flashSaveButton(btn, { savedLabel, durationMs: 1600 });
      return;
    }
    const prev = btn._saveFlashOriginalLabel || btn.textContent;
    btn.classList.add('is-just-saved');
    btn.textContent = savedLabel;
    setTimeout(() => {
      btn.classList.remove('is-just-saved');
      btn.textContent = prev;
      btn._saveFlashOriginalLabel = null;
    }, 1600);
  }

  if (saveBtn && keyInput) {
    saveBtn.addEventListener('click', async () => {
      if (perplexityKeyBusy) return;
      if (saveBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      const key = keyInput.value.trim();
      setPerplexityKeyBusy(true, 'save');
      try {
        await invoke('store_credential', {
          request: { account: PERPLEXITY_KEYCHAIN_ACCOUNT, password: key },
        });
        keyInput.value = '';
        setPerplexityKeyBusy(false);
        flashPerplexityKeyBtn(saveBtn, 'Saved');
        await refreshPerplexityStatus();
      } catch (e) {
        console.error('Perplexity save key:', e);
        setPerplexityKeyBusy(false);
        alert('Could not save Perplexity key: ' + String(e));
      }
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (perplexityKeyBusy) return;
      if (clearBtn.classList.contains('is-just-saved')) return;
      const invoke = getInvoke();
      if (!invoke) return;
      setPerplexityKeyBusy(true, 'clear');
      try {
        await invoke('delete_credential', { account: PERPLEXITY_KEYCHAIN_ACCOUNT });
        if (keyInput) keyInput.value = '';
        setPerplexityKeyBusy(false);
        flashPerplexityKeyBtn(clearBtn, 'Cleared');
        await refreshPerplexityStatus();
      } catch (e) {
        console.error('Perplexity clear key:', e);
        setPerplexityKeyBusy(false);
        alert('Could not clear Perplexity key: ' + String(e));
      }
    });
  }

  wirePerplexitySettingsToolbarKeyboard();

  // Collapse apply already refreshed; Settings open refreshes again (#14).
  window.Perplexity = { refreshStatus: refreshPerplexityStatus };
  window.ensurePerplexitySettingsToolbarKeyboard = wirePerplexitySettingsToolbarKeyboard;
}

let logsAutoRefreshTimer = null;
let logsGlancePollTimer = null;
let logsSectionCollapsed = true;
let logsViewerRaw = { prefix: '', body: '', hasContent: false };
let logsFilterMode = 'all'; // all | error | warn
let logsGlanceCounts = { error: 0, warn: 0 };
/** Fingerprint of last rendered viewer body (skip rebuild on unchanged auto-refresh). */
let logsViewerRenderKey = '';
/** Last selected log line text (restore across refresh when possible). */
let logsSelectedLineText = '';

function logsLineKind(line) {
  if (/\sERROR\s|\bERROR:|\bpanic\b/i.test(line)) return 'error';
  if (/\sWARN\s|\bWARN:/i.test(line)) return 'warn';
  return 'other';
}

function countLogsByKind(body) {
  let error = 0;
  let warn = 0;
  if (!body) return { error, warn };
  for (const line of body.split('\n')) {
    const kind = logsLineKind(line);
    if (kind === 'error') error += 1;
    else if (kind === 'warn') warn += 1;
  }
  return { error, warn };
}

function filterLogsBody(body, mode) {
  if (!body || mode === 'all') return body;
  const out = [];
  let keepCont = false;
  for (const line of body.split('\n')) {
    const isCont = /^\s/.test(line) && line.trim() !== '';
    const kind = logsLineKind(line);
    if (kind === mode) {
      out.push(line);
      keepCont = true;
    } else if (keepCont && isCont) {
      out.push(line);
    } else {
      keepCont = false;
    }
  }
  return out.join('\n');
}

/** Error/warn glance under Debug Log header (filter-chip parity; polls when expanded, #14). */
function ensureLogsErrorGlance() {
  const header = document.getElementById('logs-header');
  if (!header) return null;
  let glance = document.getElementById('logs-error-glance');
  if (!glance) {
    glance = document.createElement('div');
    glance.id = 'logs-error-glance';
    glance.className = 'logs-error-glance';
    glance.hidden = true;
    glance.innerHTML = '<span id="logs-error-glance-text"></span>';
    header.insertAdjacentElement('afterend', glance);
    wireLogsErrorGlanceClick(glance);
  }
  return glance;
}

function applyLogsGlanceState({ error, warn }) {
  const glance = ensureLogsErrorGlance();
  if (!glance) return;
  const text = document.getElementById('logs-error-glance-text');
  const err = Number(error) || 0;
  const wrn = Number(warn) || 0;
  logsGlanceCounts = { error: err, warn: wrn };
  glance.classList.remove('has-errors', 'has-warns-only', 'is-quiet');
  // Expanded: keep-header glance hides — Error/Warn attention strip sits above filters.
  if (!logsSectionCollapsed) {
    glance.hidden = true;
    applyLogsAttentionGlanceState({ error: err, warn: wrn });
    return;
  }
  const chainHint = ' · ↑ → Debug Log icon · ↓ → footer';
  const chainAria = ' · ↑ Debug Log icon · ↓ footer';
  applyLogsAttentionGlanceState({ error: err, warn: wrn });
  if (err <= 0 && wrn <= 0) {
    // Collapsed: always show a glance so keep-header is useful (Perplexity parity).
    glance.hidden = false;
    glance.classList.add('is-quiet');
    if (text) text.textContent = 'Quiet · clean';
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    glance.title = `Show Debug Log${chainHint}`;
    glance.setAttribute(
      'aria-label',
      `Debug Log quiet. Click to expand${chainAria}`
    );
    return;
  }
  glance.hidden = false;
  const parts = [];
  if (err > 0) parts.push(`${err} error${err === 1 ? '' : 's'}`);
  if (wrn > 0) parts.push(`${wrn} warn${wrn === 1 ? '' : 's'}`);
  if (text) text.textContent = parts.join(' · ');
  glance.classList.toggle('has-errors', err > 0);
  glance.classList.toggle('has-warns-only', err <= 0 && wrn > 0);
  glance.setAttribute('role', 'button');
  glance.tabIndex = 0;
  const filterHint = err > 0 ? 'errors' : 'warnings';
  glance.title = `Click to show ${filterHint} in Debug Log${chainHint}`;
  glance.setAttribute(
    'aria-label',
    `Debug Log tail has ${parts.join(' and ')}. Click to filter${chainAria}`
  );
}

/**
 * Error/Warn attention glance above Debug Log toolbar (Monitors Down/Slow parity).
 * Visible when the section is open and the tail has ERROR or WARN lines.
 */
function ensureLogsAttentionGlance() {
  ensureLogsFilterChips();
  const toolbar =
    document.querySelector('#logs-content .logs-toolbar') ||
    document.querySelector('.logs-toolbar');
  const content = document.getElementById('logs-content');
  let glance = document.getElementById('logs-attention-glance');
  if (!glance) {
    glance = document.createElement('div');
    glance.id = 'logs-attention-glance';
    glance.className = 'logs-attention-glance';
    glance.hidden = true;
    glance.innerHTML = '<span id="logs-attention-glance-text"></span>';
    if (toolbar) {
      toolbar.insertAdjacentElement('beforebegin', glance);
    } else if (content) {
      content.insertAdjacentElement('afterbegin', glance);
    } else {
      return null;
    }
    wireLogsAttentionGlanceClick(glance);
  } else if (toolbar && glance.nextElementSibling !== toolbar) {
    toolbar.insertAdjacentElement('beforebegin', glance);
  }
  return glance;
}

function applyLogsAttentionGlanceState({ error, warn }) {
  const glance = ensureLogsAttentionGlance();
  if (!glance) return;
  const text = document.getElementById('logs-attention-glance-text');
  const err = Number(error) || 0;
  const wrn = Number(warn) || 0;
  if (logsSectionCollapsed || (err <= 0 && wrn <= 0)) {
    glance.hidden = true;
    glance.classList.remove('has-errors', 'has-warns-only');
    return;
  }
  glance.hidden = false;
  glance.classList.toggle('has-errors', err > 0);
  glance.classList.toggle('has-warns-only', err <= 0 && wrn > 0);
  const parts = [];
  if (err > 0) parts.push(err === 1 ? '1 error' : `${err} errors`);
  if (wrn > 0) parts.push(wrn === 1 ? '1 warn' : `${wrn} warns`);
  const label = parts.join(' · ');
  if (text) text.textContent = `Logs · ${label}`;
  glance.setAttribute('role', 'button');
  glance.tabIndex = 0;
  const filterHint = err > 0 ? 'Error' : 'Warn';
  glance.title = `Show ${filterHint} lines only (${filterHint} filter)`;
  glance.setAttribute(
    'aria-label',
    `Debug Log has ${label}. Click to open ${filterHint} filter`
  );
}

function activateLogsAttentionGlance() {
  ensureLogsSectionExpanded();
  const mode = logsGlanceCounts.error > 0 ? 'error' : 'warn';
  setLogsFilterMode(mode);
  const viewer = document.getElementById('logs-viewer');
  const first =
    viewer?.querySelector('.logs-line.is-error') ||
    viewer?.querySelector('.logs-line.is-warn') ||
    visibleLogsLines(viewer)[0];
  if (first && typeof first.scrollIntoView === 'function') {
    syncLogsLinesTabOrder(viewer, first);
    first.scrollIntoView({ block: 'nearest' });
    if (typeof first.focus === 'function') first.focus();
  } else {
    const chip =
      document.querySelector(
        `#logs-filter-chips [data-logs-filter="${mode}"]`
      ) || document.getElementById('logs-filter-chips');
    chip?.focus?.();
  }
}

function wireLogsAttentionGlanceClick(glance) {
  if (!glance || glance.dataset.logsAttentionWired === '1') return;
  glance.dataset.logsAttentionWired = '1';
  const activate = () => activateLogsAttentionGlance();
  glance.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

function wireLogsErrorGlanceClick(glance) {
  if (!glance || glance.dataset.logsGlanceWired === '1') return;
  glance.dataset.logsGlanceWired = '1';
  const activate = () => {
    ensureLogsSectionExpanded();
    const mode =
      logsGlanceCounts.error > 0
        ? 'error'
        : logsGlanceCounts.warn > 0
          ? 'warn'
          : 'all';
    setLogsFilterMode(mode);
  };
  glance.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      activate();
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'k') {
      if (tryChainLogsGlanceToIconLine()) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (tryChainLogsGlanceToFooter()) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  });
}

/** Expand Debug Log if collapsed (glance click / error CTA). */
function ensureLogsSectionExpanded() {
  const content = document.getElementById('logs-content');
  const section = document.querySelector('.logs-section');
  const header = document.getElementById('logs-header');
  if (!content) return;
  if (!logsSectionCollapsed && !content.classList.contains('collapsed')) {
    return;
  }
  logsSectionCollapsed = false;
  setSectionCollapsed('logs_collapsed', false);
  // Keep-header expand: clear any prior full-hide inline styles.
  if (section) {
    section.style.display = '';
    section.classList.remove('collapsed');
    section.removeAttribute('aria-hidden');
  }
  content.classList.remove('collapsed');
  content.style.display = '';
  const divider = document.getElementById('logs-details-divider');
  if (divider) divider.style.display = '';
  header?.setAttribute('aria-expanded', 'true');
  if (typeof header?._syncCollapseA11y === 'function') header._syncCollapseA11y();
  syncSectionIcon('icon-logs', true);
  const icon = document.getElementById('icon-logs');
  if (icon) icon.title = icon.getAttribute('data-title-base') || 'Hide Debug Log';
  applyLogsGlanceState(logsGlanceCounts);
  refreshLogsViewer(true);
  // Expand path (icon / glance CTA): arm error/warn glance IPC (#14).
  startLogsGlancePoll();
  const autoCb = document.getElementById('logs-autorefresh');
  if (autoCb && autoCb.checked) startLogsAutoRefresh();
}

async function pollLogsGlanceCounts() {
  // Parked shell: skip log IPC + glance DOM (#14).
  if (windowWorkPaused()) return;
  // Collapsed: keep-header glance is hidden — skip up-to-64KiB read (#14).
  if (logsSectionCollapsed) return;
  const inv = getInvoke() || invoke;
  if (!inv || !document.getElementById('logs-header')) return;
  try {
    const tail = await inv('read_debug_log', { maxBytes: 65536 });
    // Alt-tab / collapse during read_debug_log: do not wake glance paint (#14).
    if (windowWorkPaused() || logsSectionCollapsed) return;
    const body = tail.content || '';
    const counts = countLogsByKind(body);
    applyLogsGlanceState(counts);
  } catch (_) {
    /* glance poll is best-effort */
  }
}

function startLogsGlancePoll() {
  stopLogsGlancePoll();
  if (windowWorkPaused()) return;
  // Collapsed Debug Log: no glance poll until expand (#14).
  if (logsSectionCollapsed) return;
  ensureLogsErrorGlance();
  pollLogsGlanceCounts();
  logsGlancePollTimer = setInterval(pollLogsGlanceCounts, 60000);
}

function stopLogsGlancePoll() {
  if (logsGlancePollTimer) {
    clearInterval(logsGlancePollTimer);
    logsGlancePollTimer = null;
  }
}

function isLogsSectionOpen() {
  const content = document.getElementById('logs-content');
  if (!content || content.hidden) return false;
  try {
    return content.getClientRects().length > 0;
  } catch (_) {
    return false;
  }
}

/** Focus Refresh (first toolbar control). Used by log lines → toolbar chain. */
function focusLogsToolbarFirst() {
  if (!isLogsSectionOpen()) return false;
  ensureLogsToolbarKeyboard();
  const wrap =
    document.querySelector('.logs-toolbar-actions') ||
    ensureLogsToolbarActionsWrap(
      document.querySelector('#logs-content .logs-toolbar') ||
        document.querySelector('.logs-toolbar')
    );
  if (!wrap) return false;
  const items = getLogsToolbarActionItems(wrap);
  if (!items.length) return false;
  refreshLogsToolbarRovingTabindex(wrap, items[0]);
  items[0].focus();
  return true;
}

/** Focus Auto-refresh (last toolbar control). Used by footer ← toolbar chain. */
function focusLogsToolbarLast() {
  if (!isLogsSectionOpen()) return false;
  ensureLogsToolbarKeyboard();
  const wrap =
    document.querySelector('.logs-toolbar-actions') ||
    ensureLogsToolbarActionsWrap(
      document.querySelector('#logs-content .logs-toolbar') ||
        document.querySelector('.logs-toolbar')
    );
  if (!wrap) return false;
  const items = getLogsToolbarActionItems(wrap);
  if (!items.length) return false;
  refreshLogsToolbarRovingTabindex(wrap, items[items.length - 1]);
  items[items.length - 1].focus();
  return true;
}

window.focusLogsToolbarFirst = focusLogsToolbarFirst;
window.focusLogsToolbarLast = focusLogsToolbarLast;

/** Debug Log error/warn glance visible (keep-header collapse; content hidden). */
function isLogsErrorGlanceVisible() {
  if (!logsSectionCollapsed) return false;
  const glance = document.getElementById('logs-error-glance');
  return !!(
    glance &&
    !glance.hidden &&
    glance.tabIndex >= 0 &&
    (glance.getClientRects().length > 0 || glance.offsetParent !== null)
  );
}

function focusLogsErrorGlance() {
  if (!isLogsErrorGlanceVisible()) return false;
  const glance = document.getElementById('logs-error-glance');
  glance.focus();
  return true;
}

/** Debug Log collapsed glance ↑ → icon-line Debug Log icon. */
function tryChainLogsGlanceToIconLine() {
  const icon = document.getElementById('icon-logs');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

/** Debug Log collapsed glance ↓ → footer toolbar. */
function tryChainLogsGlanceToFooter() {
  return tryChainFilterChipToFooterFirst();
}

/** Debug Log icon-line ↓ → collapsed glance, or Refresh toolbar when open. */
function tryChainIconLogsToToolbarFirst() {
  if (logsSectionCollapsed) {
    return focusLogsErrorGlance();
  }
  if (!isLogsSectionOpen()) return false;
  return focusLogsToolbarFirst();
}

/** Debug Log filter chip first ↑ → icon-line Debug Log icon. */
function tryChainLogsFilterToIconLine() {
  if (logsSectionCollapsed || !isLogsSectionOpen()) return false;
  const icon = document.getElementById('icon-logs');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

/** Debug Log Refresh toolbar first ↑ → icon-line logs icon (empty viewer path). */
function tryChainLogsToolbarToIconLine() {
  if (logsSectionCollapsed || !isLogsSectionOpen()) return false;
  const icon = document.getElementById('icon-logs');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

window.isLogsErrorGlanceVisible = isLogsErrorGlanceVisible;
window.focusLogsErrorGlance = focusLogsErrorGlance;

/** Group Debug Log action controls for toolbar keyboard (filter chips stay separate). */
function ensureLogsToolbarActionsWrap(toolbar) {
  if (!toolbar) return null;
  let wrap = toolbar.querySelector('.logs-toolbar-actions');
  if (wrap) return wrap;
  wrap = document.createElement('div');
  wrap.className = 'logs-toolbar-actions';
  const refresh = document.getElementById('logs-refresh-btn');
  const open = document.getElementById('logs-open-btn');
  const autoLabel = toolbar.querySelector('label.logs-autorefresh');
  if (refresh && toolbar.contains(refresh)) wrap.appendChild(refresh);
  if (open && toolbar.contains(open)) wrap.appendChild(open);
  if (autoLabel && toolbar.contains(autoLabel)) wrap.appendChild(autoLabel);
  if (!wrap.childElementCount) return null;
  toolbar.insertBefore(wrap, toolbar.firstChild);
  return wrap;
}

/** Focusable Debug Log toolbar items (Refresh · Open · Auto-refresh). */
function getLogsToolbarActionItems(row) {
  const wrap =
    row ||
    document.querySelector('.logs-toolbar-actions') ||
    ensureLogsToolbarActionsWrap(
      document.querySelector('#logs-content .logs-toolbar') ||
        document.querySelector('.logs-toolbar')
    );
  if (!wrap) return [];
  const items = [];
  const refresh = document.getElementById('logs-refresh-btn');
  const open = document.getElementById('logs-open-btn');
  const auto = document.getElementById('logs-autorefresh');
  if (refresh && wrap.contains(refresh) && !refresh.hidden) items.push(refresh);
  if (open && wrap.contains(open) && !open.hidden) items.push(open);
  if (auto && wrap.contains(auto) && !auto.hidden) items.push(auto);
  return items.filter((el) => {
    if (!el || el.hidden) return false;
    return el.getClientRects().length > 0 || wrap.contains(el);
  });
}

function refreshLogsToolbarRovingTabindex(row, preferred) {
  const items = getLogsToolbarActionItems(row);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/* Design-review Debug Log: shorter, warmer toolbar tip (KISS; Perplexity / Settings parity). */
/** How to move across Refresh · Open in editor · Auto-refresh before a log load. */
const LOGS_TOOLBAR_KB_HINT_EMPTY =
  'Tab Refresh · Auto-refresh · ← → / h l · Home/End · Enter / Space refreshes · Space toggles auto-refresh';

/** How to move across Refresh · Open in editor · Auto-refresh after lines exist. */
const LOGS_TOOLBAR_KB_HINT_LINES =
  'Tab Refresh · Auto-refresh · ← → / h l · Home/End · Refresh ← last line · Auto-refresh → footer · Space toggles';

/** Theme HTML ships the hint under the toolbar buttons. Create it only on older shells. */
function ensureLogsToolbarKbHint(row) {
  const wrap =
    row ||
    document.querySelector('.logs-toolbar-actions') ||
    ensureLogsToolbarActionsWrap(
      document.querySelector('#logs-content .logs-toolbar') ||
        document.querySelector('.logs-toolbar')
    );
  if (!wrap) return;
  let hint = document.getElementById('logs-toolbar-kb-hint');
  if (!hint) {
    hint = wrap.querySelector('.logs-toolbar-kb-hint');
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'logs-toolbar-kb-hint';
    hint.className = 'logs-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = LOGS_TOOLBAR_KB_HINT_EMPTY;
    wrap.appendChild(hint);
  }
  if (!hint.id) hint.id = 'logs-toolbar-kb-hint';
  if (hint.parentElement !== wrap) {
    wrap.appendChild(hint);
  }
  const items = getLogsToolbarActionItems(wrap);
  hint.hidden = items.length < 2;
  const hasLines = visibleLogsLines(document.getElementById('logs-viewer')).length > 0;
  hint.textContent = hasLines ? LOGS_TOOLBAR_KB_HINT_LINES : LOGS_TOOLBAR_KB_HINT_EMPTY;
}

/**
 * Debug Log toolbar keyboard — focus Refresh · Open in editor · Auto-refresh,
 * then ←→ / h l / Home/End (refresh-row / filter-chip parity). Enter/Space keeps
 * native button activate; Space toggles the checkbox.
 */
function ensureLogsToolbarKeyboard() {
  const toolbar =
    document.querySelector('#logs-content .logs-toolbar') ||
    document.querySelector('.logs-toolbar');
  if (!toolbar) return;
  const wrap = ensureLogsToolbarActionsWrap(toolbar);
  if (!wrap) return;
  ensureLogsToolbarKbHint(wrap);
  refreshLogsToolbarRovingTabindex(wrap);
  if (wrap.dataset.logsToolbarKbWired === '1') return;
  wrap.dataset.logsToolbarKbWired = '1';
  if (!wrap.getAttribute('role')) wrap.setAttribute('role', 'toolbar');
  if (!wrap.getAttribute('aria-label')) {
    wrap.setAttribute('aria-label', 'Debug log controls');
  }
  wrap.addEventListener('focusin', (e) => {
    const items = getLogsToolbarActionItems(wrap);
    if (items.includes(e.target)) {
      refreshLogsToolbarRovingTabindex(wrap, e.target);
      ensureLogsToolbarKbHint(wrap);
    }
  });
  wrap.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getLogsToolbarActionItems(wrap);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        active?.id === 'logs-refresh-btn' ||
        active?.id === 'logs-open-btn' ||
        active?.id === 'logs-autorefresh'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    if (forward) {
      if (
        idx === items.length - 1 &&
        typeof tryChainFilterChipToFooterFirst === 'function' &&
        tryChainFilterChipToFooterFirst()
      ) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.min(idx + 1, items.length - 1);
    } else if (back) {
      if (idx === 0 && focusLogsViewerLast()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (idx === 0 && tryChainLogsToolbarToIconLine()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.max(idx - 1, 0);
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshLogsToolbarRovingTabindex(wrap, items[next]);
    items[next].focus();
  });
}

/** Human label for the active non-All Debug Log filter (Filter attention / Clear). */
function logsFilterAttentionLabel() {
  if (logsFilterMode === 'error') return 'Error';
  if (logsFilterMode === 'warn') return 'Warn';
  return '';
}

/** Brief Clear → Cleared flash (Disk Cleanup / Monitors / Top Processes / AI Chat Clear parity). */
function flashLogsFilterClearBtn(btn) {
  if (!btn) return;
  if (btn._clearFlashTimer) {
    clearTimeout(btn._clearFlashTimer);
    btn._clearFlashTimer = null;
  }
  const idle = btn.dataset.idleLabel || 'Clear';
  btn.dataset.idleLabel = idle;
  btn.hidden = false;
  btn.classList.add('is-just-saved');
  btn.textContent = 'Cleared';
  btn._clearFlashTimer = setTimeout(() => {
    btn.classList.remove('is-just-saved');
    btn.textContent = idle;
    btn._clearFlashTimer = null;
    syncLogsFilterClearBtn();
  }, 1600);
}

/** Show Clear beside All·Error·Warn when a filter is active. */
function syncLogsFilterClearBtn() {
  const btn = document.getElementById('logs-filter-clear');
  if (!btn) return;
  if (btn._clearFlashTimer) return;
  const active = !!logsFilterAttentionLabel();
  btn.hidden = !active;
  if (!active) {
    btn.classList.remove('is-just-saved');
    btn.textContent = btn.dataset.idleLabel || 'Clear';
  }
}

function ensureLogsFilterClearBtn(wrap) {
  if (!wrap) return null;
  let btn = document.getElementById('logs-filter-clear');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'logs-filter-clear';
    btn.className = 'logs-filter-clear';
    btn.hidden = true;
    btn.dataset.idleLabel = 'Clear';
    btn.setAttribute('aria-label', 'Clear filter');
    btn.textContent = 'Clear';
    wrap.appendChild(btn);
  }
  btn.title = 'Clear filter. Show the full log tail (All)';
  return btn;
}

function ensureLogsFilterChips() {
  const toolbar = document.querySelector('#logs-content .logs-toolbar') || document.querySelector('.logs-toolbar');
  if (!toolbar) return;
  let wrap = document.getElementById('logs-filter-chips');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'logs-filter-chips';
    wrap.className = 'logs-filter-chips';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Log level filter');
    wrap.innerHTML =
      '<button type="button" class="logs-filter-chip is-active" data-logs-filter="all" aria-pressed="true" title="Show the full log tail">All</button>' +
      '<button type="button" class="logs-filter-chip" data-logs-filter="error" aria-pressed="false" title="Show ERROR and panic lines">Error <span class="logs-filter-count is-zero" data-logs-filter-count="error">None yet</span></button>' +
      '<button type="button" class="logs-filter-chip" data-logs-filter="warn" aria-pressed="false" title="Show WARN lines">Warn <span class="logs-filter-count is-zero" data-logs-filter-count="warn">None yet</span></button>';
    toolbar.appendChild(wrap);
  } else if (!wrap.querySelector('[data-logs-filter="warn"]')) {
    const warnBtn = document.createElement('button');
    warnBtn.type = 'button';
    warnBtn.className = 'logs-filter-chip';
    warnBtn.setAttribute('data-logs-filter', 'warn');
    warnBtn.setAttribute('aria-pressed', 'false');
    warnBtn.title = 'Show WARN lines';
    warnBtn.innerHTML =
      'Warn <span class="logs-filter-count is-zero" data-logs-filter-count="warn">None yet</span>';
    const clearBtn = wrap.querySelector('#logs-filter-clear, .logs-filter-clear');
    if (clearBtn) wrap.insertBefore(warnBtn, clearBtn);
    else wrap.appendChild(warnBtn);
  }
  if (wrap.dataset.logsFilterBound !== '1') {
    wrap.dataset.logsFilterBound = '1';
    wrap.addEventListener('click', (e) => {
      const clearBtn =
        e.target &&
        e.target.closest &&
        e.target.closest('#logs-filter-clear, .logs-filter-clear');
      if (clearBtn && wrap.contains(clearBtn)) {
        e.preventDefault();
        e.stopPropagation();
        setLogsFilterMode('all');
        flashLogsFilterClearBtn(clearBtn);
        return;
      }
      const btn = e.target && e.target.closest && e.target.closest('[data-logs-filter]');
      if (!btn || !wrap.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      setLogsFilterMode(btn.getAttribute('data-logs-filter') || 'all');
    });
  }
  ensureLogsFilterClearBtn(wrap);
  syncLogsFilterClearBtn();
  wireFilterChipToolbarKeyboard(wrap);
}

function setLogsFilterMode(mode) {
  const next = mode === 'error' || mode === 'warn' ? mode : 'all';
  logsFilterMode = next;
  logsViewerRenderKey = '';
  logsSelectedLineText = '';
  document.querySelectorAll('#logs-filter-chips [data-logs-filter]').forEach((btn) => {
    const on = btn.getAttribute('data-logs-filter') === next;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  syncLogsFilterClearBtn();
  applyLogsFilter(true);
}

/** How to move across log lines when the viewer has a toolbar. */
const LOGS_VIEWER_KB_HINT_TOOLBAR =
  '↑↓ / j k · last line ↓ → Refresh toolbar · Enter / Space / c copies line · Esc clears';

/** How to move across log lines when the viewer has no toolbar. */
const LOGS_VIEWER_KB_HINT_PLAIN =
  '↑↓ / j k · PgUp/PgDn · Home/End select · Enter / Space / c copies line · Esc clears';

/** Theme HTML ships the hint above the log viewer. It stays hidden until lines exist. Create it only on older shells. */
function ensureLogsKbHint(viewer, show) {
  if (!viewer || !viewer.parentNode) return;
  let hint = document.getElementById('logs-kb-hint');
  if (!hint) {
    hint = viewer.parentNode.querySelector(':scope > .logs-kb-hint');
  }
  if (!show) {
    if (hint) hint.hidden = true;
    return;
  }
  const hasToolbar =
    getLogsToolbarActionItems(
      document.querySelector('.logs-toolbar-actions') ||
        ensureLogsToolbarActionsWrap(
          document.querySelector('#logs-content .logs-toolbar') ||
            document.querySelector('.logs-toolbar')
        )
    ).length > 0;
  const text = hasToolbar ? LOGS_VIEWER_KB_HINT_TOOLBAR : LOGS_VIEWER_KB_HINT_PLAIN;
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'logs-kb-hint';
    hint.id = 'logs-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    hint.textContent = text;
    viewer.parentNode.insertBefore(hint, viewer);
  }
  if (!hint.id) hint.id = 'logs-kb-hint';
  if (hint.nextElementSibling !== viewer) {
    viewer.parentNode.insertBefore(hint, viewer);
  }
  hint.hidden = false;
  hint.textContent = text;
}

function visibleLogsLines(viewer) {
  if (!viewer) return [];
  return Array.from(viewer.querySelectorAll('.logs-line'));
}

/** Focus last visible log line. Used by toolbar ← lines chain. */
function focusLogsViewerLast() {
  const viewer = document.getElementById('logs-viewer');
  if (!isLogsSectionOpen() || !viewer) return false;
  const lines = visibleLogsLines(viewer);
  if (!lines.length) return false;
  syncLogsLinesTabOrder(viewer, lines[lines.length - 1]);
  lines[lines.length - 1].focus();
  if (typeof lines[lines.length - 1].scrollIntoView === 'function') {
    lines[lines.length - 1].scrollIntoView({ block: 'nearest' });
  }
  return true;
}

window.focusLogsViewerLast = focusLogsViewerLast;

function syncLogsLinesTabOrder(viewer, preferEl) {
  const items = visibleLogsLines(viewer);
  ensureLogsKbHint(viewer, items.length > 0);
  if (!items.length) {
    logsSelectedLineText = '';
    viewer?.querySelectorAll('.logs-line.is-selected').forEach((el) => {
      el.classList.remove('is-selected');
      el.setAttribute('aria-selected', 'false');
    });
    return;
  }
  let activeIdx = preferEl ? items.indexOf(preferEl) : -1;
  if (activeIdx < 0 && logsSelectedLineText) {
    activeIdx = items.findIndex((el) => el.dataset.lineText === logsSelectedLineText);
  }
  if (activeIdx < 0) {
    activeIdx = items.findIndex((el) => el.classList.contains('is-selected'));
  }
  if (activeIdx < 0) {
    const focused = document.activeElement;
    activeIdx = focused && items.includes(focused) ? items.indexOf(focused) : -1;
  }
  if (activeIdx < 0) {
    items.forEach((el, i) => {
      el.classList.remove('is-selected');
      el.setAttribute('aria-selected', 'false');
      el.tabIndex = i === 0 ? 0 : -1;
    });
    return;
  }
  items.forEach((el, i) => {
    const on = i === activeIdx;
    el.classList.toggle('is-selected', on);
    el.setAttribute('aria-selected', on ? 'true' : 'false');
    el.tabIndex = on ? 0 : -1;
    if (on) logsSelectedLineText = el.dataset.lineText || el.textContent || '';
  });
}

function clearLogsLineSelection(viewer) {
  if (!viewer) return;
  logsSelectedLineText = '';
  viewer.querySelectorAll('.logs-line.is-selected').forEach((el) => {
    el.classList.remove('is-selected');
    el.setAttribute('aria-selected', 'false');
  });
  const items = visibleLogsLines(viewer);
  items.forEach((el, i) => {
    el.tabIndex = i === 0 ? 0 : -1;
  });
  if (document.activeElement && viewer.contains(document.activeElement)) {
    document.activeElement.blur();
  }
}

function flashLogsLineCopied(el) {
  if (!el) return;
  if (el._logsCopiedTimer) {
    clearTimeout(el._logsCopiedTimer);
    el._logsCopiedTimer = null;
  }
  el.classList.add('is-just-copied');
  const prevTitle = el.getAttribute('title') || '';
  el.title = 'Copied';
  el.setAttribute('aria-label', 'Copied');
  el._logsCopiedTimer = setTimeout(() => {
    el.classList.remove('is-just-copied');
    el._logsCopiedTimer = null;
    if (prevTitle) el.title = prevTitle;
    else el.removeAttribute('title');
    el.setAttribute('aria-label', 'Log line. Enter / Space or c copies');
  }, 1600);
}

async function copyLogsLine(el) {
  if (!el) return false;
  const value = String(el.dataset.lineText || el.textContent || '').trim();
  if (!value) return false;
  const ok = await copyTextToClipboard(value);
  if (ok) flashLogsLineCopied(el);
  return ok;
}

/** Wire j/k list nav + Enter/c copy on Debug Log lines (Perplexity / AI Chat parity). */
function wireLogsViewerKeyboard(viewer) {
  if (!viewer || viewer.dataset.keyboardNav === '1') return;
  viewer.dataset.keyboardNav = '1';
  viewer.setAttribute('role', 'listbox');
  viewer.setAttribute('aria-label', 'Debug log lines');

  viewer.addEventListener('click', (e) => {
    const line = e.target && e.target.closest && e.target.closest('.logs-line');
    if (!line || !viewer.contains(line)) return;
    syncLogsLinesTabOrder(viewer, line);
    line.focus();
  });

  viewer.addEventListener('keydown', (e) => {
    const line = e.target && e.target.closest && e.target.closest('.logs-line');
    if (!line || !viewer.contains(line)) {
      // First arrow/j from viewer chrome focuses first/last line.
      if (e.target !== viewer) return;
      if (
        (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') &&
        tryChainListboxToFilterChips(viewer)
      ) {
        return;
      }
      const items = visibleLogsLines(viewer);
      if (!items.length) return;
      let next = -1;
      if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'Home') next = 0;
      else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'End') next = items.length - 1;
      else return;
      e.preventDefault();
      syncLogsLinesTabOrder(viewer, items[next]);
      items[next].focus();
      items[next].scrollIntoView({ block: 'nearest' });
      return;
    }
    const items = visibleLogsLines(viewer);
    const idx = items.indexOf(line);
    if (idx < 0) return;

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      void copyLogsLine(line);
      return;
    }

    if (
      (e.key === 'c' || e.key === 'C') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      void copyLogsLine(line);
      return;
    }

    if (e.key === 'Escape' || e.key === 'Esc') {
      if (!line.classList.contains('is-selected') && document.activeElement !== line) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      clearLogsLineSelection(viewer);
      return;
    }

    let next = -1;
    const page = 5;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (idx === items.length - 1 && tryChainSectionContentToFooter(viewer)) return;
      next = Math.min(idx + 1, items.length - 1);
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      if (idx === 0 && tryChainListboxToFilterChips(viewer)) return;
      next = Math.max(idx - 1, 0);
    }
    else if (e.key === 'PageDown') next = Math.min(idx + page, items.length - 1);
    else if (e.key === 'PageUp') next = Math.max(idx - page, 0);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else return;
    e.preventDefault();
    if (next < 0 || next === idx) return;
    syncLogsLinesTabOrder(viewer, items[next]);
    items[next].focus();
    if (typeof items[next].scrollIntoView === 'function') {
      items[next].scrollIntoView({ block: 'nearest' });
    }
  });
}

function renderLogsViewerLines(viewer, prefix, text, preferScrollEnd) {
  const wasAtEnd =
    preferScrollEnd ||
    viewer.scrollHeight - viewer.scrollTop - viewer.clientHeight < 48;
  const keepFocus =
    document.activeElement &&
    viewer.contains(document.activeElement) &&
    document.activeElement.classList.contains('logs-line');
  const prevSelected = logsSelectedLineText;

  viewer.replaceChildren();
  if (prefix) {
    const pre = document.createElement('div');
    pre.className = 'logs-viewer-prefix';
    pre.textContent = prefix.replace(/\n+$/, '');
    viewer.appendChild(pre);
  }

  const lines = String(text || '').split('\n');
  // Drop a single trailing empty split from a final newline.
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const frag = document.createDocumentFragment();
  for (const raw of lines) {
    const el = document.createElement('div');
    el.className = 'logs-line';
    const kind = logsLineKind(raw);
    if (kind === 'error') el.classList.add('is-error');
    else if (kind === 'warn') el.classList.add('is-warn');
    el.setAttribute('role', 'option');
    el.tabIndex = -1;
    el.setAttribute('aria-selected', 'false');
    el.dataset.lineText = raw;
    el.textContent = raw || ' ';
    el.title = 'Enter / Space / c copies · ↑↓ / j k to move · Esc clears';
    el.setAttribute('aria-label', 'Log line. Enter / Space or c copies');
    frag.appendChild(el);
  }
  viewer.appendChild(frag);
  wireLogsViewerKeyboard(viewer);

  let preferEl = null;
  if (prevSelected) {
    preferEl =
      visibleLogsLines(viewer).find((el) => el.dataset.lineText === prevSelected) || null;
  }
  syncLogsLinesTabOrder(viewer, preferEl);
  if (keepFocus && preferEl) {
    preferEl.focus();
    preferEl.scrollIntoView({ block: 'nearest' });
  } else if (wasAtEnd) {
    viewer.scrollTop = viewer.scrollHeight;
  }
}

function logsFilterMissTitle() {
  if (logsFilterMode === 'error') {
    return 'Nothing here yet. No ERROR lines in this tail';
  }
  if (logsFilterMode === 'warn') {
    return 'Nothing here yet. No WARN lines in this tail';
  }
  return 'Nothing here yet';
}

function logsFilterMissHint() {
  if (logsFilterMode === 'error') {
    return 'No ERROR lines in this tail. Clear filter for All.';
  }
  if (logsFilterMode === 'warn') {
    return 'No WARN lines in this tail. Clear filter for All.';
  }
  return 'Try All, or clear the level filter.';
}

function syncLogsFilterMissCalmState(wrap) {
  if (!wrap) return;
  wrap.classList.remove('is-error-empty', 'is-warn-empty');
  if (logsFilterMode === 'error') wrap.classList.add('is-error-empty');
  else if (logsFilterMode === 'warn') wrap.classList.add('is-warn-empty');
  const title = wrap.querySelector('.logs-filter-miss-title');
  if (title) title.textContent = logsFilterMissTitle();
  wrap.title =
    logsFilterMode === 'error'
      ? 'No ERROR lines. Click Clear filter for All'
      : logsFilterMode === 'warn'
        ? 'No WARN lines. Click Clear filter for All'
        : 'Nothing matches this filter. Click Clear filter for All';
}

/** Error/Warn counts: zero stays None yet (Disk Cleanup Reclaim/Big/Clean parity). A positive count replaces that word. */
function paintLogsFilterCount(el, n) {
  if (!el) return;
  const v = Math.max(0, Number(n) || 0);
  el.textContent = v === 0 ? 'None yet' : String(v);
  el.classList.toggle('is-zero', v === 0);
}

function applyLogsFilter(scrollToEnd) {
  const viewer = document.getElementById('logs-viewer');
  if (!viewer) return;
  ensureLogsFilterChips();
  wireLogsViewerKeyboard(viewer);
  if (!viewer.hasAttribute('tabindex')) viewer.setAttribute('tabindex', '0');
  const { prefix, body, hasContent } = logsViewerRaw;
  const counts = countLogsByKind(hasContent ? body : '');
  paintLogsFilterCount(
    document.querySelector('[data-logs-filter-count="error"]'),
    counts.error
  );
  paintLogsFilterCount(
    document.querySelector('[data-logs-filter-count="warn"]'),
    counts.warn
  );
  applyLogsGlanceState(counts);
  document.querySelectorAll('#logs-filter-chips [data-logs-filter]').forEach((btn) => {
    const key = btn.getAttribute('data-logs-filter');
    btn.classList.toggle('has-hits', key === 'error' ? counts.error > 0 : key === 'warn' ? counts.warn > 0 : false);
  });

  if (!hasContent) {
    const emptyBody = body || '(empty log)';
    const key = `empty|${logsFilterMode}|${prefix}|${emptyBody}`;
    if (key === logsViewerRenderKey && viewer.querySelector('.logs-line, .logs-viewer-empty')) {
      ensureLogsKbHint(viewer, false);
      return;
    }
    logsViewerRenderKey = key;
    logsSelectedLineText = '';
    viewer.replaceChildren();
    const empty = document.createElement('div');
    empty.className = 'logs-viewer-empty';
    empty.textContent = prefix + emptyBody;
    viewer.appendChild(empty);
    viewer.classList.add('is-empty');
    ensureLogsKbHint(viewer, false);
    return;
  }

  const filtered = filterLogsBody(body, logsFilterMode);
  if (logsFilterMode !== 'all' && !filtered.trim()) {
    const titleText = logsFilterMissTitle();
    const hintText = logsFilterMissHint();
    const key = `miss|${logsFilterMode}|${prefix}|${titleText}|calm`;
    if (
      key === logsViewerRenderKey &&
      viewer.querySelector('.logs-viewer-empty.logs-filter-miss')
    ) {
      ensureLogsKbHint(viewer, false);
      syncLogsFilterClearBtn();
      const miss = viewer.querySelector('.logs-viewer-empty.logs-filter-miss');
      if (miss) syncLogsFilterMissCalmState(miss);
      return;
    }
    logsViewerRenderKey = key;
    logsSelectedLineText = '';
    viewer.replaceChildren();
    if (prefix) {
      const pre = document.createElement('div');
      pre.className = 'logs-viewer-prefix';
      pre.textContent = prefix.replace(/\n+$/, '');
      viewer.appendChild(pre);
    }
    const emptyEl = document.createElement('div');
    emptyEl.className = 'logs-viewer-empty logs-filter-miss';
    emptyEl.setAttribute('role', 'status');
    emptyEl.innerHTML =
      `<div class="logs-filter-miss-title"></div>` +
      `<div class="logs-filter-miss-hint"></div>` +
      `<button type="button" class="logs-filter-miss-cta logs-clear-filter">Clear filter</button>`;
    emptyEl.querySelector('.logs-filter-miss-title').textContent = titleText;
    emptyEl.querySelector('.logs-filter-miss-hint').textContent = hintText;
    syncLogsFilterMissCalmState(emptyEl);
    emptyEl.querySelector('.logs-clear-filter')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setLogsFilterMode('all');
      flashLogsFilterClearBtn(document.getElementById('logs-filter-clear'));
    });
    viewer.appendChild(emptyEl);
    viewer.classList.add('is-empty');
    ensureLogsKbHint(viewer, false);
    syncLogsFilterClearBtn();
    return;
  }

  const key = `lines|${logsFilterMode}|${prefix}|${filtered}`;
  if (key === logsViewerRenderKey && viewer.querySelector('.logs-line')) {
    if (scrollToEnd) viewer.scrollTop = viewer.scrollHeight;
    ensureLogsKbHint(viewer, visibleLogsLines(viewer).length > 0);
    return;
  }
  logsViewerRenderKey = key;
  viewer.classList.remove('is-empty');
  renderLogsViewerLines(viewer, prefix, filtered, scrollToEnd);
}

const LOGS_VIEWER_FIRST_PAINT =
  'Nothing here yet. Loads when you open Debug Log';

/** Calm copy until the log tail arrives. Theme HTML uses the same line. */
function paintLogsViewerFirstPaint(viewer) {
  if (!viewer) return;
  if (viewer.querySelector('.logs-line, .logs-viewer-empty, .logs-viewer-prefix')) return;
  const raw = (viewer.textContent || '').replace(/\s+/g, ' ').trim();
  const stale =
    raw === '' ||
    raw === 'Expand to load log…' ||
    firstPaintCopyIsCurrentOrLegacy(raw, LOGS_VIEWER_FIRST_PAINT);
  if (!stale) return;
  viewer.classList.add('is-empty');
  viewer.textContent = LOGS_VIEWER_FIRST_PAINT;
}

async function refreshLogsViewer(scrollToEnd = true) {
  const viewer = document.getElementById('logs-viewer');
  const pathHint = document.getElementById('logs-path-hint');
  if (!viewer) return;
  // Parked shell: skip log tail IPC + viewer DOM (#14).
  if (windowWorkPaused()) return;
  paintLogsViewerFirstPaint(viewer);
  if (!viewer.hasAttribute('tabindex')) viewer.setAttribute('tabindex', '0');
  ensureLogsFilterChips();
  const inv = getInvoke() || invoke;
  if (!inv) {
    logsViewerRaw = { prefix: '', body: 'App not ready.', hasContent: false };
    applyLogsFilter(false);
    return;
  }
  try {
    const tail = await inv('read_debug_log', { maxBytes: 262144 });
    // Alt-tab during read_debug_log: do not rebuild the viewer (#14).
    if (windowWorkPaused()) return;
    if (pathHint && tail.path) {
      pathHint.dataset.fullPath = tail.path;
      const display = tail.path.replace(/^\/Users\/[^/]+/, '~');
      pathHint.dataset.pathDisplay = display;
      if (!pathHint.classList.contains('is-just-saved')) {
        pathHint.textContent = display;
      }
      pathHint.title = `${tail.path}. Click to copy`;
    }
    const prefix = tail.truncated
      ? `… truncated (showing last ~${Math.round((tail.content || '').length / 1024)} KiB of ${Math.round((tail.total_bytes || 0) / 1024)} KiB)\n\n`
      : '';
    logsViewerRaw = {
      prefix,
      body: tail.content || '(empty log)',
      hasContent: !!tail.content,
    };
    applyLogsFilter(scrollToEnd);
  } catch (err) {
    // Alt-tab during read_debug_log: do not rebuild the viewer on error (#14).
    if (windowWorkPaused()) return;
    logsViewerRaw = { prefix: '', body: 'Failed to read log: ' + String(err), hasContent: false };
    applyLogsFilter(false);
  }
}

function stopLogsAutoRefresh() {
  if (logsAutoRefreshTimer) {
    clearInterval(logsAutoRefreshTimer);
    logsAutoRefreshTimer = null;
  }
}

function startLogsAutoRefresh() {
  stopLogsAutoRefresh();
  if (windowWorkPaused()) return;
  // Live tail while Debug Log is open; pause skips IPC (#14 / #15).
  logsAutoRefreshTimer = setInterval(() => {
    if (windowWorkPaused()) return;
    refreshLogsViewer(true);
  }, 5000);
}

function formatDiskBytes(n) {
  const x = Number(n) || 0;
  if (x >= 1024 * 1024 * 1024) return `${(x / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (x >= 1024 * 1024) return `${(x / (1024 * 1024)).toFixed(1)} MB`;
  if (x >= 1024) return `${Math.round(x / 1024)} KB`;
  return `${x} B`;
}

function formatDiskWhen(iso) {
  // Empty when: match schedule / delivery "None yet" (bare em dash reads like missing data).
  if (!iso) return 'None yet';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch (_) {
    return iso;
  }
}

/** Expand Disk Cleanup if collapsed (empty CTA / Review scopes). */
function ensureDiskCleanupSectionExpanded() {
  const content = document.getElementById('disk-cleanup-content');
  const section = document.querySelector('.disk-cleanup-section');
  const header = document.getElementById('disk-cleanup-header');
  if (!content) return;
  if (!diskCleanupCollapsed && !content.classList.contains('collapsed')) {
    syncDiskCleanupCollapsedGlance();
    return;
  }
  diskCleanupCollapsed = false;
  setSectionCollapsed('disk_cleanup_collapsed', false);
  // Keep-header expand: clear any prior full-hide inline styles.
  if (section) {
    section.style.display = '';
    section.classList.remove('collapsed');
    section.removeAttribute('aria-hidden');
  }
  content.classList.remove('collapsed');
  content.style.display = '';
  header?.setAttribute('aria-expanded', 'true');
  if (typeof header?._syncCollapseA11y === 'function') header._syncCollapseA11y();
  syncSectionIcon('icon-disk-cleanup', true);
  const icon = document.getElementById('icon-disk-cleanup');
  if (icon) icon.title = icon.getAttribute('data-title-base') || 'Hide Disk cleanup';
  stopDiskCleanupGlancePoll();
  syncDiskCleanupCollapsedGlance();
  refreshDiskCleanupPanel();
}

/** Collapsed-section glance under Disk Cleanup header (Monitors parity). */
function ensureDiskCleanupCollapsedGlance() {
  const header = document.getElementById('disk-cleanup-header');
  if (!header) return null;
  let glance = document.getElementById('disk-cleanup-collapsed-glance');
  if (!glance) {
    glance = document.createElement('div');
    glance.id = 'disk-cleanup-collapsed-glance';
    glance.className = 'disk-cleanup-collapsed-glance';
    glance.hidden = true;
    glance.innerHTML = '<span id="disk-cleanup-collapsed-glance-text"></span>';
    header.insertAdjacentElement('afterend', glance);
    wireDiskCleanupCollapsedGlanceClick(glance);
  }
  return glance;
}

function syncDiskCleanupCollapsedGlance() {
  const glance = ensureDiskCleanupCollapsedGlance();
  if (!glance) return;
  const glanceText = document.getElementById('disk-cleanup-collapsed-glance-text');
  const summary = document.getElementById('disk-cleanup-summary');
  if (!diskCleanupCollapsed) {
    glance.hidden = true;
    return;
  }
  glance.hidden = false;
  const st = window.__diskCleanupGlanceState || {};
  const reclaimBytes = Number(st.reclaimBytes) || 0;
  const due = !!st.due;
  const enabledN = Number(st.enabledCount) || 0;
  const totalN = Number(st.totalCount) || 0;
  const scopesOff = totalN > 0 && enabledN < totalN;
  let line =
    (summary && summary.textContent && summary.textContent.trim()) ||
    st.summaryText ||
    'Disk Cleanup';
  // Design-review feature-disk-cleanup: warm first-paint wait (Top Processes "None yet · …" parity).
  if (line === 'None yet') {
    line = 'None yet · cleanup';
  }
  if (due && reclaimBytes > 0) {
    line = `${line} · Due now`;
  } else if (due && reclaimBytes <= 0) {
    line = `Due now · ${st.nextLabel || 'run cleanup'}`;
  } else if (scopesOff && reclaimBytes <= 0) {
    line = `${enabledN}/${totalN} scopes on · Review`;
  } else if (st.nextLabel && reclaimBytes <= 0 && line === 'Clean') {
    line = `Clean · ${st.nextLabel}`;
  }
  if (glanceText) glanceText.textContent = line;
  glance.classList.toggle('has-reclaim', reclaimBytes > 0);
  glance.classList.toggle('is-due', due && reclaimBytes <= 0);
  glance.classList.toggle('has-scopes-off', scopesOff && reclaimBytes <= 0 && !due);
  glance.classList.toggle('is-clean', reclaimBytes <= 0 && !due && !scopesOff);
  glance.setAttribute('role', 'button');
  glance.tabIndex = 0;
  const chainHint = ' · ↑ → Disk cleanup icon · ↓ → footer';
  const chainAria = ' · ↑ Disk cleanup icon · ↓ footer';
  if (reclaimBytes > 0) {
    glance.title = `Show reclaimable categories${chainHint}`;
    glance.setAttribute(
      'aria-label',
      `Disk Cleanup: ${line}. Click to open reclaimable${chainAria}`
    );
  } else if (due) {
    glance.title = `Open Disk Cleanup. Due now${chainHint}`;
    glance.setAttribute(
      'aria-label',
      `Disk Cleanup is due. Click to open Clean now${chainAria}`
    );
  } else if (scopesOff) {
    glance.title = `Review Disk Cleanup scopes${chainHint}`;
    glance.setAttribute(
      'aria-label',
      `Some scopes are off. Click to review${chainAria}`
    );
  } else {
    glance.title = `Show Disk Cleanup${chainHint}`;
    glance.setAttribute(
      'aria-label',
      `Disk Cleanup: ${line}. Click to expand${chainAria}`
    );
  }
}

function activateDiskCleanupCollapsedGlance() {
  const st = window.__diskCleanupGlanceState || {};
  const reclaimBytes = Number(st.reclaimBytes) || 0;
  const due = !!st.due;
  const enabledN = Number(st.enabledCount) || 0;
  const totalN = Number(st.totalCount) || 0;
  if (reclaimBytes > 0) {
    focusDiskCleanupReclaimGlance();
    return;
  }
  if (due) {
    focusDiskCleanupNextRunGlance();
    return;
  }
  if (totalN > 0 && enabledN < totalN) {
    focusDiskCleanupScopesReview();
    return;
  }
  ensureDiskCleanupSectionExpanded();
  const runBtn = document.getElementById('disk-cleanup-run-btn');
  if (runBtn && typeof runBtn.focus === 'function') {
    runBtn.focus();
  }
}

function wireDiskCleanupCollapsedGlanceClick(glance) {
  if (!glance || glance.dataset.diskCleanupCollapsedGlanceWired === '1') return;
  glance.dataset.diskCleanupCollapsedGlanceWired = '1';
  const activate = () => {
    activateDiskCleanupCollapsedGlance();
  };
  glance.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      activate();
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'k') {
      if (tryChainDiskCleanupGlanceToIconLine()) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (tryChainDiskCleanupGlanceToFooter()) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  });
}

/** Disk Cleanup collapsed glance visible (keep-header collapse; content hidden). */
function isDiskCleanupCollapsedGlanceVisible() {
  if (!diskCleanupCollapsed) return false;
  const glance = document.getElementById('disk-cleanup-collapsed-glance');
  return !!(
    glance &&
    !glance.hidden &&
    glance.tabIndex >= 0 &&
    (glance.getClientRects().length > 0 || glance.offsetParent !== null)
  );
}

function focusDiskCleanupCollapsedGlance() {
  if (!isDiskCleanupCollapsedGlanceVisible()) return false;
  const glance = document.getElementById('disk-cleanup-collapsed-glance');
  glance.focus();
  return true;
}

/** Disk Cleanup collapsed glance ↑ → icon-line Disk Cleanup icon. */
function tryChainDiskCleanupGlanceToIconLine() {
  const icon = document.getElementById('icon-disk-cleanup');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

/** Disk Cleanup collapsed glance ↓ → footer toolbar. */
function tryChainDiskCleanupGlanceToFooter() {
  return tryChainFilterChipToFooterFirst();
}

function stopDiskCleanupGlancePoll() {
  if (diskCleanupGlanceInterval) {
    clearInterval(diskCleanupGlanceInterval);
    diskCleanupGlanceInterval = null;
  }
}

function startDiskCleanupGlancePoll() {
  stopDiskCleanupGlancePoll();
  if (windowWorkPaused()) return;
  const tick = () => {
    if (windowWorkPaused()) return;
    if (!diskCleanupCollapsed) {
      stopDiskCleanupGlancePoll();
      return;
    }
    void refreshDiskCleanupPanel({ deep: false }).then((st) => {
      // Mid-flight park / null status: skip glance DOM (#14).
      if (windowWorkPaused() || st == null) return;
      syncDiskCleanupCollapsedGlance();
    });
  };
  // Immediate shallow warm so keep-header is not stuck on None yet (design-review).
  tick();
  diskCleanupGlanceInterval = setInterval(tick, 60000);
}

/** Focus first disabled scope (or Add form) after empty-list CTA. */
function focusDiskCleanupScopesReview() {
  ensureDiskCleanupSectionExpanded();
  const scopes = window.__diskCleanupScopes || [];
  const offN = scopes.filter((s) => s && !s.enabled).length;
  if (offN > 0) setDiskCleanupScopeFilterMode('off');
  else setDiskCleanupScopeFilterMode('all');
  const scopesEl = document.getElementById('disk-cleanup-scopes');
  const addLabel = document.getElementById('disk-cleanup-add-label');
  requestAnimationFrame(() => {
    const visible = visibleDiskCleanupScopeRows(scopesEl);
    const disabledRow = visible.find((el) => el.classList.contains('is-disabled'));
    const anyRow = visible[0];
    const row = disabledRow || anyRow;
    if (row) {
      const idx = parseInt(row.getAttribute('data-scope-idx') || '0', 10);
      syncDiskCleanupScopeTabOrder(scopesEl, Number.isFinite(idx) ? idx : 0);
      const enable = row.querySelector('input[data-scope-enabled]');
      const focusEl = enable || row;
      if (typeof focusEl.focus === 'function') focusEl.focus();
      if (typeof row.scrollIntoView === 'function') {
        row.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (addLabel && typeof addLabel.focus === 'function') {
      addLabel.focus();
      if (typeof addLabel.scrollIntoView === 'function') {
        addLabel.scrollIntoView({ block: 'nearest' });
      }
    }
  });
}

/** Reclaimable-now card: jump to first reclaim row, or scopes when nothing pending. */
function diskCleanupCategoryBytes(el) {
  if (!el) return 0;
  const raw = el.getAttribute('data-reclaim-bytes');
  const n = raw != null ? parseInt(raw, 10) : 0;
  return Number.isFinite(n) ? n : 0;
}

function isDiskCleanupCategoryBig(bytes) {
  return (bytes || 0) >= DISK_CLEANUP_BIG_BYTES;
}

function focusDiskCleanupReclaimGlance() {
  ensureDiskCleanupSectionExpanded();
  const list = document.getElementById('disk-cleanup-list');
  const hasBig =
    !!list &&
    Array.from(list.querySelectorAll('.disk-cleanup-item')).some((el) =>
      el.classList.contains('is-big')
    );
  setDiskCleanupFilterMode(hasBig ? 'big' : 'reclaim');
  requestAnimationFrame(() => {
    const reclaimRow =
      visibleDiskCleanupItems(list).find((el) =>
        hasBig ? el.classList.contains('is-big') : el.classList.contains('has-reclaim')
      ) || null;
    if (reclaimRow) {
      const idx = parseInt(reclaimRow.getAttribute('data-item-idx') || '0', 10);
      syncDiskCleanupItemTabOrder(list, Number.isFinite(idx) ? idx : 0);
      if (typeof reclaimRow.focus === 'function') reclaimRow.focus();
      if (typeof reclaimRow.scrollIntoView === 'function') {
        reclaimRow.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    const emptyCta = list?.querySelector('.disk-cleanup-empty-cta');
    if (emptyCta || !list?.querySelector('.disk-cleanup-item')) {
      focusDiskCleanupScopesReview();
      return;
    }
    const runBtn = document.getElementById('disk-cleanup-run-btn');
    if (runBtn && typeof runBtn.focus === 'function') {
      runBtn.focus();
      if (typeof runBtn.scrollIntoView === 'function') {
        runBtn.scrollIntoView({ block: 'nearest' });
      }
    }
  });
}

/** Clickable Reclaimable now card (Monitors summary parity). */
function applyDiskCleanupReclaimCardState(hasReclaim) {
  const reclaimEl = document.getElementById('disk-cleanup-reclaim');
  const card = reclaimEl?.closest('.disk-cleanup-meta-card');
  if (!card) return;
  card.classList.add('is-action');
  card.classList.toggle('has-reclaim', !!hasReclaim);
  card.classList.toggle('is-clean', !hasReclaim);
  card.setAttribute('role', 'button');
  if (hasReclaim) {
    card.title = 'Click to open the first reclaimable category';
    card.setAttribute(
      'aria-label',
      'Reclaimable now. Click to open the first reclaimable category'
    );
  } else {
    card.title = 'Click to review cleanup scopes';
    card.setAttribute(
      'aria-label',
      'Nothing reclaimable. Click to review cleanup scopes'
    );
  }
  refreshDiskCleanupMetaRovingTabindex();
}

function wireDiskCleanupReclaimCard() {
  const reclaimEl = document.getElementById('disk-cleanup-reclaim');
  const card = reclaimEl?.closest('.disk-cleanup-meta-card');
  if (!card || card.dataset.reclaimNav === '1') return;
  card.dataset.reclaimNav = '1';
  applyDiskCleanupReclaimCardState(false);
  const activate = () => {
    focusDiskCleanupReclaimGlance();
  };
  card.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  card.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/** Clickable Enabled scopes card (Reclaimable now / Monitors summary parity). */
function applyDiskCleanupEnabledScopesCardState(enabledCount, totalCount) {
  const summaryEl = document.getElementById('disk-cleanup-scope-summary');
  const card = summaryEl?.closest('.disk-cleanup-meta-card');
  if (!card) return;
  const en = Number.isFinite(enabledCount) ? enabledCount : 0;
  const tot = Number.isFinite(totalCount) ? totalCount : 0;
  const off = Math.max(0, tot - en);
  const allOn = tot > 0 && off === 0;
  card.classList.add('is-action');
  card.classList.toggle('has-scopes-off', off > 0);
  // Soft green calm when every scope is on (Reclaimable is-clean / Details is-ok parity).
  card.classList.toggle('is-all-on', allOn);
  card.setAttribute('role', 'button');
  if (off > 0) {
    card.title = 'Click to review scopes. Some are off';
    card.setAttribute(
      'aria-label',
      `Enabled scopes ${en} of ${tot}. Click to turn more on`
    );
  } else if (tot > 0) {
    card.title = 'Click to review cleanup scopes';
    card.setAttribute(
      'aria-label',
      `Enabled scopes ${en} of ${tot}. Click to review`
    );
  } else {
    card.title = 'Click to add a cleanup scope';
    card.setAttribute(
      'aria-label',
      'Nothing to tidy yet. Click to add a cleanup path'
    );
  }
  refreshDiskCleanupMetaRovingTabindex();
}

function wireDiskCleanupEnabledScopesCard() {
  const summaryEl = document.getElementById('disk-cleanup-scope-summary');
  const card = summaryEl?.closest('.disk-cleanup-meta-card');
  if (!card || card.dataset.scopesNav === '1') return;
  card.dataset.scopesNav = '1';
  applyDiskCleanupEnabledScopesCardState(0, 0);
  const activate = () => {
    focusDiskCleanupScopesReview();
  };
  card.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  card.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/** Scroll/focus Clean now when due, else last-run summary (Reclaimable / Enabled scopes parity). */
function focusDiskCleanupNextRunGlance() {
  const nextEl = document.getElementById('disk-cleanup-next');
  const label = (nextEl?.textContent || '').trim();
  const due =
    label.includes('Due now') ||
    (() => {
      const utc = nextEl?.title || '';
      if (!utc) return false;
      const t = Date.parse(utc);
      return Number.isFinite(t) && t <= Date.now();
    })();
  if (due) {
    const runBtn = document.getElementById('disk-cleanup-run-btn');
    if (runBtn && typeof runBtn.focus === 'function') {
      runBtn.focus();
      if (typeof runBtn.scrollIntoView === 'function') {
        runBtn.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
  }
  const lastEl = document.getElementById('disk-cleanup-last');
  if (lastEl && typeof lastEl.scrollIntoView === 'function') {
    lastEl.scrollIntoView({ block: 'nearest' });
    lastEl.setAttribute('tabindex', '-1');
    lastEl.focus({ preventScroll: true });
  }
}

/** Clickable Next automatic run card (Reclaimable / Enabled scopes parity). */
function applyDiskCleanupNextRunCardState(isDue) {
  const nextEl = document.getElementById('disk-cleanup-next');
  const card = nextEl?.closest('.disk-cleanup-meta-card');
  if (!card) return;
  card.classList.add('is-action');
  card.classList.toggle('has-due', !!isDue);
  // Soft green calm when next run is still ahead (Reclaimable is-clean / Details is-ok parity).
  card.classList.toggle('is-ok', !isDue);
  card.setAttribute('role', 'button');
  if (isDue) {
    card.title = 'Cleanup is due. Click to focus Clean now';
    card.setAttribute(
      'aria-label',
      'Next automatic run due. Click to focus Clean now'
    );
  } else {
    card.title = 'Click to scroll to last run summary';
    card.setAttribute(
      'aria-label',
      'Next automatic run. Click to scroll to last run summary'
    );
  }
  refreshDiskCleanupMetaRovingTabindex();
}

function wireDiskCleanupNextRunCard() {
  const nextEl = document.getElementById('disk-cleanup-next');
  const card = nextEl?.closest('.disk-cleanup-meta-card');
  if (!card || card.dataset.nextRunNav === '1') return;
  card.dataset.nextRunNav = '1';
  applyDiskCleanupNextRunCardState(false);
  const activate = () => {
    focusDiskCleanupNextRunGlance();
  };
  card.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  card.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/** Launch/periodic runs use enabled scopes — focus first on scope (not disabled-first). */
function focusDiskCleanupRunsWhenGlance() {
  ensureDiskCleanupSectionExpanded();
  const scopesEl = document.getElementById('disk-cleanup-scopes');
  const addLabel = document.getElementById('disk-cleanup-add-label');
  requestAnimationFrame(() => {
    const enabledRow = scopesEl?.querySelector(
      '.disk-cleanup-scope-row:not(.is-disabled)'
    );
    const anyRow = scopesEl?.querySelector('.disk-cleanup-scope-row');
    const row = enabledRow || anyRow;
    if (row) {
      const idx = parseInt(row.getAttribute('data-scope-idx') || '0', 10);
      syncDiskCleanupScopeTabOrder(scopesEl, Number.isFinite(idx) ? idx : 0);
      const enable = row.querySelector('input[data-scope-enabled]');
      const focusEl = enable || row;
      if (typeof focusEl.focus === 'function') focusEl.focus();
      if (typeof row.scrollIntoView === 'function') {
        row.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (addLabel && typeof addLabel.focus === 'function') {
      addLabel.focus();
      if (typeof addLabel.scrollIntoView === 'function') {
        addLabel.scrollIntoView({ block: 'nearest' });
      }
    }
  });
}

/** Clickable Runs when card (Next automatic run / Enabled scopes parity). */
function applyDiskCleanupRunsWhenCardState(triggersText) {
  const triggersEl = document.getElementById('disk-cleanup-triggers');
  const card = triggersEl?.closest('.disk-cleanup-meta-card');
  if (!card) return;
  card.classList.add('is-action');
  card.setAttribute('role', 'button');
  const periodicOff = (triggersText || '').includes('Periodic: off');
  card.classList.toggle('has-periodic-off', periodicOff);
  // Soft green calm when periodic cleanup is on (Next run is-ok / Details is-ok parity).
  card.classList.toggle('is-ok', !periodicOff);
  if (periodicOff) {
    card.title =
      'Periodic cleanup is off. Click to review scopes that run on launch';
    card.setAttribute(
      'aria-label',
      'Runs when periodic off. Click to review launch scopes'
    );
  } else {
    card.title = 'Click to review scopes that run on launch and on schedule';
    card.setAttribute(
      'aria-label',
      'Runs when. Click to review launch and scheduled scopes'
    );
  }
  refreshDiskCleanupMetaRovingTabindex();
}

function wireDiskCleanupRunsWhenCard() {
  const triggersEl = document.getElementById('disk-cleanup-triggers');
  const card = triggersEl?.closest('.disk-cleanup-meta-card');
  if (!card || card.dataset.runsWhenNav === '1') return;
  card.dataset.runsWhenNav = '1';
  applyDiskCleanupRunsWhenCardState('');
  const activate = () => {
    focusDiskCleanupRunsWhenGlance();
  };
  card.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  card.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/** Action meta cards in DOM order (Reclaim · Next · Runs when · Scopes). */
function getDiskCleanupMetaCards() {
  const wrap = document.querySelector('.disk-cleanup-meta');
  if (!wrap) return [];
  return Array.from(
    wrap.querySelectorAll(':scope > .disk-cleanup-meta-card.is-action')
  ).filter((el) => {
    if (!el || el.hidden) return false;
    return (
      el.getClientRects().length > 0 ||
      el.offsetParent !== null ||
      wrap.contains(el)
    );
  });
}

function refreshDiskCleanupMetaRovingTabindex(preferred) {
  const cards = getDiskCleanupMetaCards();
  if (!cards.length) return;
  const focused = cards.find((el) => el === document.activeElement);
  const current =
    (preferred && cards.includes(preferred) && preferred) ||
    focused ||
    cards.find((el) => el.tabIndex === 0) ||
    cards[0];
  for (const el of cards) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

function ensureDiskCleanupMetaKbStyles() {
  if (document.getElementById('mac-stats-disk-meta-kb-styles')) return;
  const style = document.createElement('style');
  style.id = 'mac-stats-disk-meta-kb-styles';
  style.textContent = `
    /* Opaque type — glass alpha stays in Graphics and Media (#14). */
    .disk-cleanup-meta-kb-hint {
      display: none;
      margin: 4px 0 0;
      font-size: 11px;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
      opacity: 1;
      width: 100%;
      flex-basis: 100%;
      grid-column: 1 / -1;
    }
  `;
  document.head.appendChild(style);
}

/** How to move across Reclaim · Next · Runs when · Enabled scopes. */
/* Design-review feature-disk-cleanup: Tab-first meta tip (Settings/Monitors parity). */
const DISK_CLEANUP_META_KB_HINT =
  'Tab Reclaim · Next · Runs · Scopes · ← → / h l · Home/End · Enter / Space opens';

/** Theme HTML ships the hint under the meta cards. Create it only on older shells. */
function ensureDiskCleanupMetaKbHint() {
  ensureDiskCleanupMetaKbStyles();
  const wrap = document.querySelector('.disk-cleanup-meta');
  if (!wrap) return;
  let hint = document.getElementById('disk-cleanup-meta-kb-hint');
  if (!hint) {
    hint = wrap.querySelector('.disk-cleanup-meta-kb-hint');
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'disk-cleanup-meta-kb-hint';
    hint.className = 'disk-cleanup-meta-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = DISK_CLEANUP_META_KB_HINT;
    wrap.appendChild(hint);
  }
  if (!hint.id) hint.id = 'disk-cleanup-meta-kb-hint';
  if (hint.parentElement !== wrap) {
    wrap.appendChild(hint);
  }
  hint.textContent = DISK_CLEANUP_META_KB_HINT;
}

/**
 * Disk Cleanup meta-card toolbar keyboard — focus Reclaim · Next · Runs when ·
 * Scopes, then ←→ / h l / Home/End (power-strip / filter-chip parity).
 * Enter/Space keep existing card activate.
 */
function ensureDiskCleanupMetaKeyboard() {
  const wrap = document.querySelector('.disk-cleanup-meta');
  if (!wrap) return;
  ensureDiskCleanupMetaKbHint();
  refreshDiskCleanupMetaRovingTabindex();
  if (wrap.dataset.diskMetaKbWired === '1') return;
  wrap.dataset.diskMetaKbWired = '1';
  if (!wrap.getAttribute('role')) {
    wrap.setAttribute('role', 'toolbar');
  }
  if (!wrap.getAttribute('aria-label')) {
    wrap.setAttribute('aria-label', 'Disk cleanup summary cards');
  }
  wrap.addEventListener('focusin', (e) => {
    const cards = getDiskCleanupMetaCards();
    if (cards.includes(e.target)) refreshDiskCleanupMetaRovingTabindex(e.target);
  });
  wrap.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const cards = getDiskCleanupMetaCards();
    if (!cards.length) return;
    const idx = cards.indexOf(document.activeElement);
    if (idx < 0) return;
    let next = -1;
    if (
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j'
    ) {
      next = Math.min(idx + 1, cards.length - 1);
    } else if (
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k'
    ) {
      next = Math.max(idx - 1, 0);
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = cards.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshDiskCleanupMetaRovingTabindex(cards[next]);
    cards[next].focus();
  });
}

/** Focusable Disk Cleanup toolbar items (Clean now · Refresh · Save scopes). */
function getDiskCleanupToolbarActionItems(row) {
  const wrap =
    row || document.querySelector('.disk-cleanup-toolbar');
  if (!wrap) return [];
  const items = [];
  const runBtn = document.getElementById('disk-cleanup-run-btn');
  const refreshBtn = document.getElementById('disk-cleanup-refresh-btn');
  const saveBtn = document.getElementById('disk-cleanup-save-scopes-btn');
  if (runBtn && wrap.contains(runBtn) && !runBtn.hidden) items.push(runBtn);
  if (refreshBtn && wrap.contains(refreshBtn) && !refreshBtn.hidden) {
    items.push(refreshBtn);
  }
  if (saveBtn && wrap.contains(saveBtn) && !saveBtn.hidden) items.push(saveBtn);
  return items.filter((el) => {
    if (!el || el.hidden) return false;
    return el.getClientRects().length > 0 || wrap.contains(el);
  });
}

function refreshDiskCleanupToolbarRovingTabindex(row, preferred) {
  const items = getDiskCleanupToolbarActionItems(row);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across Clean now · Refresh · Save scopes. */
/* Design-review feature-disk-cleanup: Tab-first toolbar tip (Settings/Monitors parity). */
const DISK_CLEANUP_TOOLBAR_KB_HINT =
  'Tab Clean now · Refresh · Save · ← → / h l · Home/End · Enter / Space activates';

/** Theme HTML ships the hint under the action buttons. Create it only on older shells. */
function ensureDiskCleanupToolbarKbHint(row) {
  const wrap = row || document.querySelector('.disk-cleanup-toolbar');
  if (!wrap) return;
  let hint = document.getElementById('disk-cleanup-toolbar-kb-hint');
  if (!hint) {
    hint = wrap.querySelector('.disk-cleanup-toolbar-kb-hint');
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'disk-cleanup-toolbar-kb-hint';
    hint.className = 'disk-cleanup-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = DISK_CLEANUP_TOOLBAR_KB_HINT;
    wrap.appendChild(hint);
  }
  if (!hint.id) hint.id = 'disk-cleanup-toolbar-kb-hint';
  if (hint.parentElement !== wrap) {
    wrap.appendChild(hint);
  }
  const items = getDiskCleanupToolbarActionItems(wrap);
  hint.hidden = items.length < 2;
  hint.textContent = DISK_CLEANUP_TOOLBAR_KB_HINT;
}

/**
 * Disk Cleanup action toolbar keyboard — focus Clean now · Refresh · Save scopes,
 * then ←→ / h l / Home/End (Debug Log / meta-card parity). Enter/Space keeps
 * native button activate.
 */
/** Focusable Disk Cleanup add-scope toolbar items (label · path · days · Recursive · Add scope). */
function getDiskCleanupAddScopeToolbarItems(wrap) {
  const form = wrap || document.querySelector('.disk-cleanup-add-scope');
  if (!form) return [];
  const ids = [
    'disk-cleanup-add-label',
    'disk-cleanup-add-path',
    'disk-cleanup-add-days',
    'disk-cleanup-add-recursive',
    'disk-cleanup-add-btn',
  ];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el || !form.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || form.contains(el);
    });
}

function refreshDiskCleanupAddScopeToolbarRovingTabindex(wrap, preferred) {
  const form = wrap || document.querySelector('.disk-cleanup-add-scope');
  const items = getDiskCleanupAddScopeToolbarItems(form);
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

/** How to move across label · path · days · Recursive · Add scope. */
/* Design-review feature-disk-cleanup: Tab-first add-scope tip (Monitors add-form parity). */
const DISK_CLEANUP_ADD_SCOPE_TOOLBAR_KB_HINT =
  'Tab label · path · days · Recursive · Add · ← → / h l · Home/End · Enter adds · edges jump to scopes or categories';

/** Theme HTML ships the hint under the add-scope fields. Create it only on older shells. */
function ensureDiskCleanupAddScopeToolbarKbHint(wrap) {
  const form = wrap || document.querySelector('.disk-cleanup-add-scope');
  if (!form) return;
  let hint = document.getElementById('disk-cleanup-add-scope-toolbar-kb-hint');
  if (!hint) {
    hint = form.querySelector('.disk-cleanup-add-scope-toolbar-kb-hint');
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'disk-cleanup-add-scope-toolbar-kb-hint';
    hint.className = 'disk-cleanup-add-scope-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = DISK_CLEANUP_ADD_SCOPE_TOOLBAR_KB_HINT;
    form.appendChild(hint);
  }
  if (!hint.id) hint.id = 'disk-cleanup-add-scope-toolbar-kb-hint';
  if (hint.parentElement !== form) {
    form.appendChild(hint);
  }
  const items = getDiskCleanupAddScopeToolbarItems(form);
  hint.hidden = items.length < 2;
  hint.textContent = DISK_CLEANUP_ADD_SCOPE_TOOLBAR_KB_HINT;
}

/**
 * Disk Cleanup add-scope toolbar keyboard — focus label · path · days · Recursive ·
 * Add scope, then ←→ / h l / Home/End (Monitors add-form toolbar parity).
 */
function ensureDiskCleanupAddScopeToolbarKeyboard(wrap) {
  const form = wrap || document.querySelector('.disk-cleanup-add-scope');
  if (!form) return;
  ensureDiskCleanupAddScopeToolbarKbHint(form);
  refreshDiskCleanupAddScopeToolbarRovingTabindex(form);
  if (form.dataset.diskAddScopeToolbarKbWired === '1') return;
  form.dataset.diskAddScopeToolbarKbWired = '1';
  if (!form.getAttribute('role')) form.setAttribute('role', 'toolbar');
  if (!form.getAttribute('aria-label')) {
    form.setAttribute('aria-label', 'Add cleanup scope');
  }
  form.addEventListener('focusin', (e) => {
    const items = getDiskCleanupAddScopeToolbarItems(form);
    if (items.includes(e.target)) {
      refreshDiskCleanupAddScopeToolbarRovingTabindex(form, e.target);
      ensureDiskCleanupAddScopeToolbarKbHint(form);
    }
  });
  form.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getDiskCleanupAddScopeToolbarItems(form);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const active = items[idx];
    if (blockToolbarNavInTextField(e, active)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (
        active?.id === 'disk-cleanup-add-label' ||
        active?.id === 'disk-cleanup-add-path' ||
        active?.id === 'disk-cleanup-add-days' ||
        active?.id === 'disk-cleanup-add-recursive' ||
        active?.id === 'disk-cleanup-add-btn'
      ) {
        return;
      }
    }
    let next = -1;
    const forward =
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j';
    const back =
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k';
    const isTextLike =
      active?.tagName === 'INPUT' &&
      (active.type === 'text' || active.type === 'number');
    if (forward) {
      if (isTextLike && !monitorUrlInputAtMoveBoundary(active, 1)) return;
      if (idx === items.length - 1 && tryChainDiskCleanupAddScopeToCategories()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.min(idx + 1, items.length - 1);
    } else if (back) {
      if (isTextLike && !monitorUrlInputAtMoveBoundary(active, -1)) return;
      if (idx === 0 && tryChainDiskCleanupAddScopeToScopesLast()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.max(idx - 1, 0);
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshDiskCleanupAddScopeToolbarRovingTabindex(form, items[next]);
    items[next].focus();
    if (
      isTextLike &&
      items[next]?.tagName === 'INPUT' &&
      typeof items[next].setSelectionRange === 'function'
    ) {
      const len = (items[next].value || '').length;
      items[next].setSelectionRange(len, len);
    }
  });
}

function ensureDiskCleanupToolbarKeyboard() {
  const wrap = document.querySelector('.disk-cleanup-toolbar');
  if (!wrap) return;
  ensureDiskCleanupToolbarKbHint(wrap);
  refreshDiskCleanupToolbarRovingTabindex(wrap);
  if (wrap.dataset.diskToolbarKbWired === '1') return;
  wrap.dataset.diskToolbarKbWired = '1';
  if (!wrap.getAttribute('role')) wrap.setAttribute('role', 'toolbar');
  if (!wrap.getAttribute('aria-label')) {
    wrap.setAttribute('aria-label', 'Disk cleanup actions');
  }
  wrap.addEventListener('focusin', (e) => {
    const items = getDiskCleanupToolbarActionItems(wrap);
    if (items.includes(e.target)) {
      refreshDiskCleanupToolbarRovingTabindex(wrap, e.target);
      ensureDiskCleanupToolbarKbHint(wrap);
    }
  });
  wrap.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = getDiskCleanupToolbarActionItems(wrap);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    if (e.key === 'Enter' || e.key === ' ') return;
    let next = -1;
    if (
      e.key === 'ArrowRight' ||
      e.key === 'l' ||
      e.key === 'ArrowDown' ||
      e.key === 'j'
    ) {
      if (idx === items.length - 1 && tryChainDiskCleanupToolbarToFooterFirst()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.min(idx + 1, items.length - 1);
    } else if (
      e.key === 'ArrowLeft' ||
      e.key === 'h' ||
      e.key === 'ArrowUp' ||
      e.key === 'k'
    ) {
      if (idx === 0 && tryChainDiskCleanupToolbarToCategoriesLast()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      next = Math.max(idx - 1, 0);
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === idx) return;
    refreshDiskCleanupToolbarRovingTabindex(wrap, items[next]);
    items[next].focus();
  });
}

/** Last run panel: jump to first category cleaned last run (meta-card parity). */
function focusDiskCleanupLastRunGlance() {
  ensureDiskCleanupSectionExpanded();
  const last = window.__diskCleanupLastRun;
  const list = document.getElementById('disk-cleanup-list');
  const catIds = (last?.categories || [])
    .filter((c) => (c.filesRemoved || 0) > 0 || (c.bytesFreed || 0) > 0)
    .map((c) => c.id)
    .filter(Boolean);
  requestAnimationFrame(() => {
    if (catIds.length && list) {
      for (const id of catIds) {
        const row = list.querySelector(`.disk-cleanup-item[data-cat-id="${CSS.escape(id)}"]`);
        if (row) {
          const idx = parseInt(row.getAttribute('data-item-idx') || '0', 10);
          syncDiskCleanupItemTabOrder(list, Number.isFinite(idx) ? idx : 0);
          if (typeof row.focus === 'function') row.focus();
          if (typeof row.scrollIntoView === 'function') {
            row.scrollIntoView({ block: 'nearest' });
          }
          return;
        }
      }
    }
    const reclaimRow = list?.querySelector('.disk-cleanup-item.has-reclaim');
    if (reclaimRow) {
      focusDiskCleanupReclaimGlance();
      return;
    }
    if (!last) {
      focusDiskCleanupScopesReview();
      return;
    }
    const runBtn = document.getElementById('disk-cleanup-run-btn');
    if (runBtn && typeof runBtn.focus === 'function') {
      runBtn.focus();
      if (typeof runBtn.scrollIntoView === 'function') {
        runBtn.scrollIntoView({ block: 'nearest' });
      }
    }
  });
}

function applyDiskCleanupLastRunState(last) {
  const lastEl = document.getElementById('disk-cleanup-last');
  if (!lastEl) return;
  window.__diskCleanupLastRun = last || null;
  const hadRemoval =
    !!last &&
    ((last.filesRemoved || 0) > 0 ||
      (last.bytesFreed || 0) > 0 ||
      (last.categories || []).some(
        (c) => (c.filesRemoved || 0) > 0 || (c.bytesFreed || 0) > 0
      ));
  const hadSkip = !!last && (last.filesSkipped || 0) > 0;
  lastEl.classList.add('is-action');
  lastEl.classList.toggle('has-last-run', !!last);
  lastEl.classList.toggle('has-skip', hadSkip);
  // Soft green calm when a last run exists without skips (Reclaimable is-clean / Details is-ok parity).
  lastEl.classList.toggle('is-ok', !!last && !hadSkip);
  lastEl.setAttribute('role', 'button');
  lastEl.setAttribute('tabindex', '0');
  if (!last) {
    lastEl.title = 'Click to review cleanup scopes';
    lastEl.setAttribute(
      'aria-label',
      'Last run. Not yet this install. Click to review cleanup scopes'
    );
  } else if (hadRemoval) {
    lastEl.title = 'Click to open categories cleaned in the last run';
    lastEl.setAttribute(
      'aria-label',
      'Last run. Click to open categories cleaned in the last run'
    );
  } else if (hadSkip) {
    lastEl.title = 'Click to review categories. Some files were skipped last run';
    lastEl.setAttribute(
      'aria-label',
      'Last run had skipped files. Click to review categories'
    );
  } else {
    lastEl.title = 'Click to review cleanup categories';
    lastEl.setAttribute(
      'aria-label',
      'Last run. Click to review cleanup categories'
    );
  }
}

function wireDiskCleanupLastRunPanel() {
  const lastEl = document.getElementById('disk-cleanup-last');
  if (!lastEl || lastEl.dataset.lastRunNav === '1') return;
  lastEl.dataset.lastRunNav = '1';
  applyDiskCleanupLastRunState(null);
  const activate = () => {
    focusDiskCleanupLastRunGlance();
  };
  lastEl.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  lastEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/** Scope list empty: warm title + Add a scope CTA (category empty Review scopes parity). */
function renderDiskCleanupScopesEmpty(scopesEl) {
  if (!scopesEl) return;
  // First-paint HTML already includes this empty state. Keep it; wire the CTA once.
  let wrap = scopesEl.querySelector('.disk-cleanup-scopes-empty');
  if (!wrap) {
    scopesEl.innerHTML =
      `<div class="disk-cleanup-empty disk-cleanup-scopes-empty" role="status">` +
      `<div class="disk-cleanup-empty-msg">Nothing to tidy yet</div>` +
      `<div class="disk-cleanup-empty-hint">Add a path below. Built-ins show after a refresh.</div>` +
      `<button type="button" class="disk-cleanup-empty-cta">Add a scope</button>` +
      `</div>`;
    wrap = scopesEl.querySelector('.disk-cleanup-scopes-empty');
  }
  const cta = wrap?.querySelector('.disk-cleanup-empty-cta');
  if (cta && cta.dataset.addWired !== '1') {
    cta.dataset.addWired = '1';
    cta.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const addLabel = document.getElementById('disk-cleanup-add-label');
      if (addLabel && typeof addLabel.focus === 'function') {
        addLabel.focus();
        if (typeof addLabel.scrollIntoView === 'function') {
          addLabel.scrollIntoView({ block: 'nearest' });
        }
      }
    });
  }
}

/** How to move across Disk Cleanup scope rows when the list has rows. */
/* Standing-backlog feature-disk-cleanup: filter-aware scope tip (Monitors list parity). */
const DISK_CLEANUP_SCOPE_KB_HINT =
  'All · On · Off · ↑↓ / j k · Space enable · R recurse · T Trash · Delete removes · c copies · Esc clears';

/** Theme HTML ships the hint above the scope list. It stays hidden until rows exist. Create it only on older shells. */
function ensureDiskCleanupScopeKbHint(scopesEl, show) {
  if (!scopesEl || !scopesEl.parentNode) return;
  let hint = document.getElementById('disk-cleanup-kb-hint');
  if (!hint) {
    hint = scopesEl.parentNode.querySelector(':scope > .disk-cleanup-kb-hint');
  }
  if (!show) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'disk-cleanup-kb-hint';
    hint.id = 'disk-cleanup-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    hint.textContent = DISK_CLEANUP_SCOPE_KB_HINT;
    scopesEl.parentNode.insertBefore(hint, scopesEl);
  }
  if (!hint.id) hint.id = 'disk-cleanup-kb-hint';
  if (hint.nextElementSibling !== scopesEl) {
    scopesEl.parentNode.insertBefore(hint, scopesEl);
  }
  hint.hidden = false;
  hint.textContent = DISK_CLEANUP_SCOPE_KB_HINT;
}

/** How to move across Disk Cleanup category rows when the list has rows. */
/* Standing-backlog feature-disk-cleanup: filter-aware category tip (Monitors list parity). */
const DISK_CLEANUP_LIST_KB_HINT =
  'All · Reclaim · Big · Clean · ↑↓ / j k · Home/End · Enter / Space cleans · c copies · Esc clears';

/** Theme HTML ships the hint above the category list. It stays hidden until rows exist. Create it only on older shells. */
function ensureDiskCleanupListKbHint(list, show) {
  if (!list || !list.parentNode) return;
  let hint = document.getElementById('disk-cleanup-list-kb-hint');
  if (!hint) {
    hint = list.parentNode.querySelector(':scope > .disk-cleanup-list-kb-hint');
  }
  if (!show) {
    if (hint) hint.hidden = true;
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'disk-cleanup-list-kb-hint';
    hint.id = 'disk-cleanup-list-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.hidden = true;
    hint.textContent = DISK_CLEANUP_LIST_KB_HINT;
    list.parentNode.insertBefore(hint, list);
  }
  if (!hint.id) hint.id = 'disk-cleanup-list-kb-hint';
  if (hint.nextElementSibling !== list) {
    list.parentNode.insertBefore(hint, list);
  }
  hint.hidden = false;
  hint.textContent = DISK_CLEANUP_LIST_KB_HINT;
}

/** Category list empty: warm title + Review scopes CTA (Monitors empty Add parity). */
function renderDiskCleanupListEmpty(list) {
  if (!list) return;
  // First-paint HTML already includes this empty state. Keep it; wire the CTA once.
  let wrap = list.querySelector('.disk-cleanup-list-empty');
  if (!wrap) {
    list.innerHTML =
      `<li class="disk-cleanup-empty disk-cleanup-list-empty" role="status">` +
      `<div class="disk-cleanup-empty-msg">Nothing to reclaim yet</div>` +
      `<div class="disk-cleanup-empty-hint">Turn a scope on and Save, or add a custom path.</div>` +
      `<button type="button" class="disk-cleanup-empty-cta">Review scopes</button>` +
      `</li>`;
    wrap = list.querySelector('.disk-cleanup-list-empty');
  }
  const cta = wrap?.querySelector('.disk-cleanup-empty-cta');
  if (cta && cta.dataset.reviewWired !== '1') {
    cta.dataset.reviewWired = '1';
    cta.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      focusDiskCleanupScopesReview();
    });
  }
  applyDiskCleanupListFilter();
}

function visibleDiskCleanupItems(listEl) {
  if (!listEl) return [];
  return Array.from(listEl.querySelectorAll('.disk-cleanup-item')).filter(
    (el) => el.style.display !== 'none'
  );
}

function visibleDiskCleanupScopeRows(scopesEl) {
  if (!scopesEl) return [];
  return Array.from(scopesEl.querySelectorAll('.disk-cleanup-scope-row')).filter(
    (el) => el.style.display !== 'none'
  );
}

function diskCleanupScopeFilterAttentionLabel() {
  if (diskCleanupScopeFilterMode === 'on') return 'On';
  if (diskCleanupScopeFilterMode === 'off') return 'Off';
  return '';
}

/** Brief Clear → Cleared flash (category Clear / Monitors parity). */
function flashDiskCleanupScopeFilterClearBtn(btn) {
  if (!btn) return;
  if (btn._clearFlashTimer) {
    clearTimeout(btn._clearFlashTimer);
    btn._clearFlashTimer = null;
  }
  const idle = btn.dataset.idleLabel || 'Clear';
  btn.dataset.idleLabel = idle;
  btn.hidden = false;
  btn.classList.add('is-just-saved');
  btn.textContent = 'Cleared';
  btn._clearFlashTimer = setTimeout(() => {
    btn.classList.remove('is-just-saved');
    btn.textContent = idle;
    btn._clearFlashTimer = null;
    syncDiskCleanupScopeFilterClearBtn();
  }, 1600);
}

/** Show Clear beside All·On·Off when a scope filter is active. */
function syncDiskCleanupScopeFilterClearBtn() {
  const btn = document.getElementById('disk-cleanup-scope-filter-clear');
  if (!btn) return;
  if (btn._clearFlashTimer) return;
  const active = !!diskCleanupScopeFilterAttentionLabel();
  btn.hidden = !active;
  if (!active) {
    btn.classList.remove('is-just-saved');
    btn.textContent = btn.dataset.idleLabel || 'Clear';
  }
}

function ensureDiskCleanupScopeFilterClearBtn(wrap) {
  if (!wrap) return null;
  let btn = document.getElementById('disk-cleanup-scope-filter-clear');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'disk-cleanup-scope-filter-clear';
    btn.className = 'disk-cleanup-scope-filter-clear';
    btn.hidden = true;
    btn.dataset.idleLabel = 'Clear';
    btn.setAttribute('aria-label', 'Clear filter');
    btn.textContent = 'Clear';
    wrap.appendChild(btn);
  }
  btn.title = 'Clear filter. Show every scope (All)';
  return btn;
}

/** All / On / Off chips above scopes (Agents All/On/Off parity). */
function ensureDiskCleanupScopeFilterChips() {
  const scopesEl = document.getElementById('disk-cleanup-scopes');
  if (!scopesEl || !scopesEl.parentNode) return;
  let wrap = document.getElementById('disk-cleanup-scope-filter-chips');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'disk-cleanup-scope-filter-chips';
    wrap.className = 'disk-cleanup-scope-filter-chips';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Cleanup scope filter');
    wrap.hidden = true;
    wrap.innerHTML =
      '<button type="button" class="disk-cleanup-scope-filter-chip is-active" data-disk-cleanup-scope-filter="all" aria-pressed="true" title="Show every scope">All</button>' +
      '<button type="button" class="disk-cleanup-scope-filter-chip" data-disk-cleanup-scope-filter="on" aria-pressed="false" title="Show enabled scopes only">On <span class="disk-cleanup-scope-filter-count is-zero" data-disk-cleanup-scope-filter-count="on">None yet</span></button>' +
      '<button type="button" class="disk-cleanup-scope-filter-chip" data-disk-cleanup-scope-filter="off" aria-pressed="false" title="Show disabled scopes only">Off <span class="disk-cleanup-scope-filter-count is-zero" data-disk-cleanup-scope-filter-count="off">None yet</span></button>';
    scopesEl.parentNode.insertBefore(wrap, scopesEl);
  }
  if (wrap.dataset.diskCleanupScopeFilterBound !== '1') {
    wrap.dataset.diskCleanupScopeFilterBound = '1';
    wrap.addEventListener('click', (e) => {
      const clearBtn =
        e.target &&
        e.target.closest &&
        e.target.closest(
          '#disk-cleanup-scope-filter-clear, .disk-cleanup-scope-filter-clear'
        );
      if (clearBtn && wrap.contains(clearBtn)) {
        e.preventDefault();
        e.stopPropagation();
        setDiskCleanupScopeFilterMode('all');
        flashDiskCleanupScopeFilterClearBtn(clearBtn);
        return;
      }
      const btn =
        e.target &&
        e.target.closest &&
        e.target.closest('[data-disk-cleanup-scope-filter]');
      if (!btn || !wrap.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      setDiskCleanupScopeFilterMode(
        btn.getAttribute('data-disk-cleanup-scope-filter') || 'all'
      );
    });
  }
  ensureDiskCleanupScopeFilterClearBtn(wrap);
  syncDiskCleanupScopeFilterClearBtn();
  wireFilterChipToolbarKeyboard(wrap);
}

function setDiskCleanupScopeFilterMode(mode) {
  const next = mode === 'on' || mode === 'off' ? mode : 'all';
  diskCleanupScopeFilterMode = next;
  document
    .querySelectorAll(
      '#disk-cleanup-scope-filter-chips [data-disk-cleanup-scope-filter]'
    )
    .forEach((btn) => {
      const on = btn.getAttribute('data-disk-cleanup-scope-filter') === next;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  syncDiskCleanupScopeFilterClearBtn();
  applyDiskCleanupScopeFilter();
}

function diskCleanupScopeFilterMissHint() {
  if (diskCleanupScopeFilterMode === 'on') {
    return 'No scope is enabled right now.';
  }
  if (diskCleanupScopeFilterMode === 'off') {
    return 'No scope is disabled right now.';
  }
  return 'Try All, or clear the scope filter.';
}

function diskCleanupScopeFilterMissTitle() {
  if (diskCleanupScopeFilterMode === 'on') {
    return 'Nothing here yet. Nothing on';
  }
  if (diskCleanupScopeFilterMode === 'off') {
    return 'Nothing here yet. Nothing off';
  }
  return 'Nothing here yet';
}

function syncDiskCleanupScopeFilterMissCalmState(wrap) {
  if (!wrap) return;
  wrap.classList.remove('is-on-empty', 'is-off-empty');
  if (diskCleanupScopeFilterMode === 'on') wrap.classList.add('is-on-empty');
  else if (diskCleanupScopeFilterMode === 'off') wrap.classList.add('is-off-empty');
  const title = wrap.querySelector('.disk-cleanup-filter-miss-title');
  if (title) title.textContent = diskCleanupScopeFilterMissTitle();
  wrap.title =
    diskCleanupScopeFilterMode === 'off'
      ? 'Nothing off. Click Clear filter for All'
      : 'Nothing matches this filter. Click Clear filter for All';
}

function ensureDiskCleanupScopeFilterMissState(scopesEl, show) {
  if (!scopesEl || !scopesEl.parentNode) return;
  const existing = scopesEl.parentNode.querySelector(
    '.disk-cleanup-scope-filter-miss'
  );
  if (!show) {
    existing?.remove();
    return;
  }
  let wrap = existing;
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'disk-cleanup-empty disk-cleanup-scope-filter-miss';
    wrap.setAttribute('role', 'status');
    wrap.innerHTML =
      `<div class="disk-cleanup-filter-miss-title"></div>` +
      `<div class="disk-cleanup-empty-hint disk-cleanup-filter-miss-hint"></div>` +
      `<button type="button" class="disk-cleanup-empty-cta disk-cleanup-clear-scope-filter">Clear filter</button>`;
    scopesEl.parentNode.insertBefore(wrap, scopesEl.nextSibling);
    wrap
      .querySelector('.disk-cleanup-clear-scope-filter')
      ?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        setDiskCleanupScopeFilterMode('all');
        flashDiskCleanupScopeFilterClearBtn(
          document.getElementById('disk-cleanup-scope-filter-clear')
        );
      });
  }
  syncDiskCleanupScopeFilterMissCalmState(wrap);
  const hint = wrap.querySelector(
    '.disk-cleanup-filter-miss-hint, .disk-cleanup-empty-hint'
  );
  if (hint) hint.textContent = diskCleanupScopeFilterMissHint();
}

/** On/Off counts: zero stays None yet (Reclaim/Big/Clean parity). A positive count replaces that word. */
function paintDiskCleanupScopeFilterCount(el, n) {
  if (!el) return;
  const v = Math.max(0, Number(n) || 0);
  el.textContent = v === 0 ? 'None yet' : String(v);
  el.classList.toggle('is-zero', v === 0);
}

function applyDiskCleanupScopeFilter() {
  ensureDiskCleanupScopeFilterChips();
  const chips = document.getElementById('disk-cleanup-scope-filter-chips');
  const scopesEl = document.getElementById('disk-cleanup-scopes');
  if (!scopesEl) return;

  const items = Array.from(scopesEl.querySelectorAll('.disk-cleanup-scope-row'));
  // Stay visible on first paint (theme HTML). A zero scope list still shows All · On · Off.
  if (chips) chips.hidden = false;
  syncDiskCleanupScopeFilterClearBtn();

  let onCount = 0;
  let offCount = 0;
  items.forEach((el) => {
    if (el.classList.contains('is-disabled')) offCount++;
    else onCount++;
  });

  paintDiskCleanupScopeFilterCount(
    document.querySelector('[data-disk-cleanup-scope-filter-count="on"]'),
    onCount
  );
  paintDiskCleanupScopeFilterCount(
    document.querySelector('[data-disk-cleanup-scope-filter-count="off"]'),
    offCount
  );
  document
    .querySelectorAll(
      '#disk-cleanup-scope-filter-chips [data-disk-cleanup-scope-filter]'
    )
    .forEach((btn) => {
      const key = btn.getAttribute('data-disk-cleanup-scope-filter');
      btn.classList.toggle(
        'has-hits',
        key === 'on' ? onCount > 0 : key === 'off' ? offCount > 0 : false
      );
    });

  if (items.length === 0) {
    ensureDiskCleanupScopeFilterMissState(scopesEl, false);
    return;
  }

  let visible = 0;
  items.forEach((el) => {
    const isOff = el.classList.contains('is-disabled');
    let show = true;
    if (diskCleanupScopeFilterMode === 'on') show = !isOff;
    else if (diskCleanupScopeFilterMode === 'off') show = isOff;
    el.style.display = show ? '' : 'none';
    if (show) visible++;
  });

  ensureDiskCleanupScopeFilterMissState(scopesEl, visible === 0);
  const prefer =
    typeof window.__diskCleanupScopeFocusIdx === 'number'
      ? window.__diskCleanupScopeFocusIdx
      : null;
  syncDiskCleanupScopeTabOrder(scopesEl, prefer);
}

function diskCleanupFilterAttentionLabel() {
  if (diskCleanupFilterMode === 'reclaim') return 'Reclaim';
  if (diskCleanupFilterMode === 'big') return 'Big';
  if (diskCleanupFilterMode === 'clean') return 'Clean';
  return '';
}

/** Filter attention when Reclaim/Big/Clean is active (Monitors / Top Processes Filter parity). */
function ensureDiskCleanupFilterAttentionGlance() {
  ensureDiskCleanupFilterChips();
  const chips = document.getElementById('disk-cleanup-filter-chips');
  const reclaimDue = document.getElementById('disk-cleanup-attention-glance');
  const list = document.getElementById('disk-cleanup-list');
  const hint = document.getElementById('disk-cleanup-list-kb-hint');
  let glance = document.getElementById('disk-cleanup-filter-attention-glance');
  if (!glance) {
    glance = document.createElement('div');
    glance.id = 'disk-cleanup-filter-attention-glance';
    glance.className = 'disk-cleanup-filter-attention-glance';
    glance.hidden = true;
    glance.innerHTML =
      '<span id="disk-cleanup-filter-attention-glance-text"></span>';
    if (chips) {
      chips.insertAdjacentElement('beforebegin', glance);
    } else if (reclaimDue) {
      reclaimDue.insertAdjacentElement('beforebegin', glance);
    } else if (hint) {
      hint.insertAdjacentElement('beforebegin', glance);
    } else if (list?.parentNode) {
      list.parentNode.insertBefore(glance, list);
    } else {
      return null;
    }
    wireDiskCleanupFilterAttentionGlanceClick(glance);
  } else if (
    chips &&
    glance.nextElementSibling !== chips &&
    glance.nextElementSibling !== reclaimDue
  ) {
    if (reclaimDue && reclaimDue.nextElementSibling === chips) {
      reclaimDue.insertAdjacentElement('beforebegin', glance);
    } else {
      chips.insertAdjacentElement('beforebegin', glance);
    }
  }
  return glance;
}

function applyDiskCleanupFilterAttentionGlanceState(empty) {
  const glance = ensureDiskCleanupFilterAttentionGlance();
  if (!glance) return false;
  const text = document.getElementById(
    'disk-cleanup-filter-attention-glance-text'
  );
  const filterLabel = diskCleanupFilterAttentionLabel();
  if (diskCleanupCollapsed || empty || !filterLabel) {
    glance.hidden = true;
    glance.classList.remove(
      'is-filter',
      'is-reclaim-filter',
      'is-big-filter',
      'is-clean-filter'
    );
    return false;
  }
  glance.hidden = false;
  glance.classList.add('is-filter');
  glance.classList.toggle('is-reclaim-filter', filterLabel === 'Reclaim');
  glance.classList.toggle('is-big-filter', filterLabel === 'Big');
  glance.classList.toggle('is-clean-filter', filterLabel === 'Clean');
  if (text) text.textContent = `Filter · ${filterLabel}`;
  glance.setAttribute('role', 'button');
  glance.tabIndex = 0;
  glance.title = `${filterLabel} filter active. Click to show All`;
  glance.setAttribute(
    'aria-label',
    `Disk Cleanup ${filterLabel} filter. Click to clear`
  );
  return true;
}

function activateDiskCleanupFilterAttentionGlance() {
  ensureDiskCleanupSectionExpanded();
  setDiskCleanupFilterMode('all');
  const chip =
    document.querySelector(
      '#disk-cleanup-filter-chips [data-disk-cleanup-filter="all"]'
    ) || document.getElementById('disk-cleanup-filter-chips');
  chip?.focus?.();
}

function wireDiskCleanupFilterAttentionGlanceClick(glance) {
  if (!glance || glance.dataset.diskCleanupFilterAttentionWired === '1') return;
  glance.dataset.diskCleanupFilterAttentionWired = '1';
  const activate = () => activateDiskCleanupFilterAttentionGlance();
  glance.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/**
 * Reclaim/Due attention glance under Disk Cleanup meta (Monitors Down/Slow / Hot parity).
 * Visible when the section is open and any category is reclaimable or a run is due.
 * Hidden when Reclaim/Big/Clean filter attention is already active (Filter parity).
 */
function ensureDiskCleanupAttentionGlance() {
  ensureDiskCleanupFilterChips();
  const chips = document.getElementById('disk-cleanup-filter-chips');
  const filterAtt = document.getElementById(
    'disk-cleanup-filter-attention-glance'
  );
  const list = document.getElementById('disk-cleanup-list');
  const hint = document.getElementById('disk-cleanup-list-kb-hint');
  let glance = document.getElementById('disk-cleanup-attention-glance');
  if (!glance) {
    glance = document.createElement('div');
    glance.id = 'disk-cleanup-attention-glance';
    glance.className = 'disk-cleanup-attention-glance';
    glance.hidden = true;
    glance.innerHTML = '<span id="disk-cleanup-attention-glance-text"></span>';
    if (chips) {
      chips.insertAdjacentElement('beforebegin', glance);
    } else if (hint) {
      hint.insertAdjacentElement('beforebegin', glance);
    } else if (list?.parentNode) {
      list.parentNode.insertBefore(glance, list);
    } else {
      return null;
    }
    wireDiskCleanupAttentionGlanceClick(glance);
  } else if (chips && glance.nextElementSibling !== chips) {
    chips.insertAdjacentElement('beforebegin', glance);
  }
  if (
    filterAtt &&
    chips &&
    filterAtt.nextElementSibling !== glance &&
    filterAtt.nextElementSibling !== chips
  ) {
    if (glance.nextElementSibling === chips) {
      glance.insertAdjacentElement('beforebegin', filterAtt);
    }
  }
  return glance;
}

function applyDiskCleanupAttentionGlanceState(reclaimCount, bigCount, due, empty) {
  const glance = ensureDiskCleanupAttentionGlance();
  if (!glance) return;
  const text = document.getElementById('disk-cleanup-attention-glance-text');
  const st = window.__diskCleanupGlanceState || {};
  const dueNow = due != null ? !!due : !!st.due;
  // Filter attention wins when Reclaim/Big/Clean is already active (Monitors Filter parity).
  if (
    diskCleanupCollapsed ||
    empty ||
    (reclaimCount <= 0 && !dueNow) ||
    diskCleanupFilterAttentionLabel()
  ) {
    glance.hidden = true;
    glance.classList.remove('has-big', 'has-reclaim', 'is-due');
    return;
  }
  glance.hidden = false;
  glance.classList.toggle('has-big', bigCount > 0);
  glance.classList.toggle(
    'has-reclaim',
    bigCount <= 0 && reclaimCount > 0
  );
  glance.classList.toggle(
    'is-due',
    reclaimCount <= 0 && dueNow
  );
  const parts = [];
  if (bigCount > 0) {
    parts.push(bigCount === 1 ? '1 big' : `${bigCount} big`);
  }
  if (reclaimCount > 0) {
    parts.push(reclaimCount === 1 ? '1 reclaim' : `${reclaimCount} reclaim`);
  }
  if (dueNow) parts.push('Due');
  const label = parts.join(' · ');
  if (text) text.textContent = `Disk · ${label}`;
  glance.setAttribute('role', 'button');
  glance.tabIndex = 0;
  const filterHint =
    reclaimCount > 0 ? (bigCount > 0 ? 'Big' : 'Reclaim') : 'Clean now';
  glance.title =
    reclaimCount > 0
      ? `Show ${filterHint} categories only (${filterHint} filter)`
      : 'Open Clean now (run is due)';
  glance.setAttribute(
    'aria-label',
    reclaimCount > 0
      ? `Disk Cleanup has ${label}. Click to open ${filterHint} filter`
      : `Disk Cleanup is due. Click to open Clean now`
  );
}

function activateDiskCleanupAttentionGlance() {
  const list = document.getElementById('disk-cleanup-list');
  const items = list
    ? Array.from(list.querySelectorAll('.disk-cleanup-item'))
    : [];
  const reclaimN = items.filter((el) =>
    el.classList.contains('has-reclaim')
  ).length;
  if (reclaimN > 0) {
    focusDiskCleanupReclaimGlance();
    return;
  }
  ensureDiskCleanupSectionExpanded();
  focusDiskCleanupNextRunGlance();
}

function wireDiskCleanupAttentionGlanceClick(glance) {
  if (!glance || glance.dataset.diskCleanupAttentionWired === '1') return;
  glance.dataset.diskCleanupAttentionWired = '1';
  const activate = () => activateDiskCleanupAttentionGlance();
  glance.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
  glance.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    activate();
  });
}

/** Brief Clear → Cleared flash (Monitors / Top Processes / AI Chat Clear parity). */
function flashDiskCleanupFilterClearBtn(btn) {
  if (!btn) return;
  if (btn._clearFlashTimer) {
    clearTimeout(btn._clearFlashTimer);
    btn._clearFlashTimer = null;
  }
  const idle = btn.dataset.idleLabel || 'Clear';
  btn.dataset.idleLabel = idle;
  btn.hidden = false;
  btn.classList.add('is-just-saved');
  btn.textContent = 'Cleared';
  btn._clearFlashTimer = setTimeout(() => {
    btn.classList.remove('is-just-saved');
    btn.textContent = idle;
    btn._clearFlashTimer = null;
    syncDiskCleanupFilterClearBtn();
  }, 1600);
}

/** Show Clear beside All·Reclaim·Big·Clean when a filter is active. */
function syncDiskCleanupFilterClearBtn() {
  const btn = document.getElementById('disk-cleanup-filter-clear');
  if (!btn) return;
  if (btn._clearFlashTimer) return;
  const active = !!diskCleanupFilterAttentionLabel();
  btn.hidden = !active;
  if (!active) {
    btn.classList.remove('is-just-saved');
    btn.textContent = btn.dataset.idleLabel || 'Clear';
  }
}

function ensureDiskCleanupFilterClearBtn(wrap) {
  if (!wrap) return null;
  let btn = document.getElementById('disk-cleanup-filter-clear');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'disk-cleanup-filter-clear';
    btn.className = 'disk-cleanup-filter-clear';
    btn.hidden = true;
    btn.dataset.idleLabel = 'Clear';
    btn.setAttribute('aria-label', 'Clear filter');
    btn.textContent = 'Clear';
    wrap.appendChild(btn);
  }
  btn.title = 'Clear filter. Show every category (All)';
  return btn;
}

/** All / Reclaim / Clean chips (Monitors All/Up/Down parity). */
function ensureDiskCleanupFilterChips() {
  const list = document.getElementById('disk-cleanup-list');
  if (!list || !list.parentNode) return;
  let wrap = document.getElementById('disk-cleanup-filter-chips');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'disk-cleanup-filter-chips';
    wrap.className = 'disk-cleanup-filter-chips';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Cleanup category filter');
    wrap.hidden = true;
    wrap.innerHTML =
      '<button type="button" class="disk-cleanup-filter-chip is-active" data-disk-cleanup-filter="all" aria-pressed="true" title="Show every category">All</button>' +
      '<button type="button" class="disk-cleanup-filter-chip" data-disk-cleanup-filter="reclaim" aria-pressed="false" title="Show categories with reclaimable space">Reclaim <span class="disk-cleanup-filter-count is-zero" data-disk-cleanup-filter-count="reclaim">None yet</span></button>' +
      `<button type="button" class="disk-cleanup-filter-chip" data-disk-cleanup-filter="big" aria-pressed="false" title="Show categories with big reclaimable space (≥${formatDiskBytes(DISK_CLEANUP_BIG_BYTES)})">Big <span class="disk-cleanup-filter-count is-zero" data-disk-cleanup-filter-count="big">None yet</span></button>` +
      '<button type="button" class="disk-cleanup-filter-chip" data-disk-cleanup-filter="clean" aria-pressed="false" title="Show categories that are already clean">Clean <span class="disk-cleanup-filter-count is-zero" data-disk-cleanup-filter-count="clean">None yet</span></button>';
    list.parentNode.insertBefore(wrap, list);
  }
  if (wrap.dataset.diskCleanupFilterBound !== '1') {
    wrap.dataset.diskCleanupFilterBound = '1';
    wrap.addEventListener('click', (e) => {
      const clearBtn =
        e.target &&
        e.target.closest &&
        e.target.closest('#disk-cleanup-filter-clear, .disk-cleanup-filter-clear');
      if (clearBtn && wrap.contains(clearBtn)) {
        e.preventDefault();
        e.stopPropagation();
        setDiskCleanupFilterMode('all');
        flashDiskCleanupFilterClearBtn(clearBtn);
        return;
      }
      const btn =
        e.target && e.target.closest && e.target.closest('[data-disk-cleanup-filter]');
      if (!btn || !wrap.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      setDiskCleanupFilterMode(btn.getAttribute('data-disk-cleanup-filter') || 'all');
    });
  }
  ensureDiskCleanupFilterClearBtn(wrap);
  syncDiskCleanupFilterClearBtn();
  wireFilterChipToolbarKeyboard(wrap);
}

function setDiskCleanupFilterMode(mode) {
  const next =
    mode === 'reclaim' || mode === 'clean' || mode === 'big' ? mode : 'all';
  diskCleanupFilterMode = next;
  document
    .querySelectorAll('#disk-cleanup-filter-chips [data-disk-cleanup-filter]')
    .forEach((btn) => {
      const on = btn.getAttribute('data-disk-cleanup-filter') === next;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  syncDiskCleanupFilterClearBtn();
  applyDiskCleanupListFilter();
}

function diskCleanupFilterMissHint() {
  if (diskCleanupFilterMode === 'reclaim') {
    return 'No category has reclaimable space right now.';
  }
  if (diskCleanupFilterMode === 'big') {
    return `No category is big right now (≥${formatDiskBytes(DISK_CLEANUP_BIG_BYTES)}).`;
  }
  if (diskCleanupFilterMode === 'clean') {
    return 'No category is already clean right now.';
  }
  return 'Try All, or clear the category filter.';
}

function diskCleanupFilterMissTitle() {
  if (diskCleanupFilterMode === 'reclaim') {
    return 'Nothing here yet. Nothing to reclaim';
  }
  if (diskCleanupFilterMode === 'big') {
    return 'Nothing here yet. Nothing big';
  }
  if (diskCleanupFilterMode === 'clean') {
    return 'Nothing here yet. Nothing clean';
  }
  return 'Nothing here yet';
}

function syncDiskCleanupFilterMissCalmState(wrap) {
  if (!wrap) return;
  wrap.classList.remove('is-reclaim-empty', 'is-big-empty', 'is-clean-empty');
  if (diskCleanupFilterMode === 'reclaim') wrap.classList.add('is-reclaim-empty');
  else if (diskCleanupFilterMode === 'big') wrap.classList.add('is-big-empty');
  else if (diskCleanupFilterMode === 'clean') wrap.classList.add('is-clean-empty');
  const title = wrap.querySelector('.disk-cleanup-filter-miss-title');
  if (title) title.textContent = diskCleanupFilterMissTitle();
  wrap.title =
    diskCleanupFilterMode === 'reclaim'
      ? 'Nothing to reclaim. Click Clear filter for All'
      : diskCleanupFilterMode === 'big'
        ? 'Nothing big. Click Clear filter for All'
        : 'Nothing matches this filter. Click Clear filter for All';
}

function ensureDiskCleanupFilterMissState(listEl, show) {
  if (!listEl) return;
  const existing = listEl.querySelector('.disk-cleanup-filter-miss');
  if (!show) {
    existing?.remove();
    return;
  }
  let wrap = existing;
  if (!wrap) {
    wrap = document.createElement('li');
    wrap.className = 'disk-cleanup-empty disk-cleanup-filter-miss';
    wrap.setAttribute('role', 'status');
    wrap.innerHTML =
      `<div class="disk-cleanup-filter-miss-title"></div>` +
      `<div class="disk-cleanup-empty-hint disk-cleanup-filter-miss-hint"></div>` +
      `<button type="button" class="disk-cleanup-empty-cta disk-cleanup-clear-filter">Clear filter</button>`;
    listEl.appendChild(wrap);
    wrap.querySelector('.disk-cleanup-clear-filter')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setDiskCleanupFilterMode('all');
      flashDiskCleanupFilterClearBtn(document.getElementById('disk-cleanup-filter-clear'));
    });
  }
  syncDiskCleanupFilterMissCalmState(wrap);
  const hint = wrap.querySelector(
    '.disk-cleanup-filter-miss-hint, .disk-cleanup-empty-hint'
  );
  if (hint) hint.textContent = diskCleanupFilterMissHint();
}

/** Reclaim/Big/Clean counts: zero stays None yet (Monitors Up/Down/Slow parity). A positive count replaces that word. */
function paintDiskCleanupFilterCount(el, n) {
  if (!el) return;
  const v = Math.max(0, Number(n) || 0);
  el.textContent = v === 0 ? 'None yet' : String(v);
  el.classList.toggle('is-zero', v === 0);
}

function applyDiskCleanupListFilter() {
  ensureDiskCleanupFilterChips();
  const chips = document.getElementById('disk-cleanup-filter-chips');
  const listEl = document.getElementById('disk-cleanup-list');
  if (!listEl) return;

  const items = Array.from(listEl.querySelectorAll('.disk-cleanup-item'));
  const trueEmpty = !!listEl.querySelector('.disk-cleanup-list-empty');
  // Stay visible on first paint (theme HTML). An empty category list still shows All · Reclaim · Big · Clean.
  if (chips) chips.hidden = false;
  syncDiskCleanupFilterClearBtn();

  let reclaimCount = 0;
  let bigCount = 0;
  let cleanCount = 0;
  items.forEach((el) => {
    if (el.classList.contains('has-reclaim')) reclaimCount++;
    if (el.classList.contains('is-big')) bigCount++;
    else if (!el.classList.contains('has-reclaim')) cleanCount++;
  });

  paintDiskCleanupFilterCount(
    document.querySelector('[data-disk-cleanup-filter-count="reclaim"]'),
    reclaimCount
  );
  paintDiskCleanupFilterCount(
    document.querySelector('[data-disk-cleanup-filter-count="big"]'),
    bigCount
  );
  paintDiskCleanupFilterCount(
    document.querySelector('[data-disk-cleanup-filter-count="clean"]'),
    cleanCount
  );
  const bigBtn = document.querySelector(
    '#disk-cleanup-filter-chips [data-disk-cleanup-filter="big"]'
  );
  if (bigBtn) {
    bigBtn.title = `Show categories with big reclaimable space (≥${formatDiskBytes(DISK_CLEANUP_BIG_BYTES)})`;
  }
  document
    .querySelectorAll('#disk-cleanup-filter-chips [data-disk-cleanup-filter]')
    .forEach((btn) => {
      const key = btn.getAttribute('data-disk-cleanup-filter');
      btn.classList.toggle(
        'has-hits',
        key === 'reclaim'
          ? reclaimCount > 0
          : key === 'big'
            ? bigCount > 0
            : key === 'clean'
              ? cleanCount > 0
              : false
      );
    });

  const due =
    !!(window.__diskCleanupGlanceState && window.__diskCleanupGlanceState.due);
  if (trueEmpty || items.length === 0) {
    ensureDiskCleanupFilterMissState(listEl, false);
    applyDiskCleanupFilterAttentionGlanceState(true);
    applyDiskCleanupAttentionGlanceState(0, 0, due, true);
    return;
  }
  applyDiskCleanupFilterAttentionGlanceState(false);
  applyDiskCleanupAttentionGlanceState(reclaimCount, bigCount, due, false);

  let visible = 0;
  items.forEach((el) => {
    const hasReclaim = el.classList.contains('has-reclaim');
    const isBig = el.classList.contains('is-big');
    let show = true;
    if (diskCleanupFilterMode === 'reclaim') show = hasReclaim;
    else if (diskCleanupFilterMode === 'big') show = isBig;
    else if (diskCleanupFilterMode === 'clean') show = !hasReclaim;
    el.style.display = show ? '' : 'none';
    if (show) visible++;
  });

  ensureDiskCleanupFilterMissState(listEl, visible === 0);
  const prefer =
    typeof window.__diskCleanupItemFocusIdx === 'number'
      ? window.__diskCleanupItemFocusIdx
      : null;
  syncDiskCleanupItemTabOrder(listEl, prefer);
}

async function refreshDiskCleanupPanel(opts) {
  const deep = !!(opts && opts.deep);
  const list = document.getElementById('disk-cleanup-list');
  const summary = document.getElementById('disk-cleanup-summary');
  const lastEl = document.getElementById('disk-cleanup-last');
  const nextEl = document.getElementById('disk-cleanup-next');
  const triggersEl = document.getElementById('disk-cleanup-triggers');
  const reclaimEl = document.getElementById('disk-cleanup-reclaim');
  const scopeSummaryEl = document.getElementById('disk-cleanup-scope-summary');
  const scopesEl = document.getElementById('disk-cleanup-scopes');
  const icon = document.getElementById('icon-disk-cleanup');
  const runBtn = document.getElementById('disk-cleanup-run-btn');
  const inv = getInvoke();
  if (!inv || !list) return null;
  // Parked shell: skip disk-cleanup IPC + panel DOM (#14).
  if (windowWorkPaused()) return null;

  try {
    const status = await inv('get_disk_cleanup_status', { deep });
    // Alt-tab during get_disk_cleanup_status: do not wake panel paint (#14).
    if (windowWorkPaused()) return null;
    window.__diskCleanupScopes = Array.isArray(status.scopes)
      ? status.scopes.map((s) => ({ ...s }))
      : [];
    const reclaimBytes = status.reclaimableBytes || 0;
    const reclaimFiles = status.reclaimableFiles || 0;

    if (summary) {
      summary.textContent =
        reclaimBytes > 0
          ? `${formatDiskBytes(reclaimBytes)} reclaimable`
          : 'Clean';
    }
    const scopesForGlance = Array.isArray(status.scopes) ? status.scopes : [];
    const enabledGlanceN = scopesForGlance.filter((s) => s && s.enabled).length;
    const nextLabelGlance = (status.nextRunLabel || '').trim();
    const dueGlance =
      nextLabelGlance.includes('Due now') ||
      (() => {
        const utc = status.nextRunUtc || '';
        if (!utc) return false;
        const t = Date.parse(utc);
        return Number.isFinite(t) && t <= Date.now();
      })();
    window.__diskCleanupGlanceState = {
      reclaimBytes,
      reclaimFiles,
      due: dueGlance,
      nextLabel: nextLabelGlance || '',
      enabledCount: enabledGlanceN,
      totalCount: scopesForGlance.length,
      summaryText:
        reclaimBytes > 0
          ? `${formatDiskBytes(reclaimBytes)} reclaimable`
          : 'Clean',
    };
    syncDiskCleanupCollapsedGlance();
    if (reclaimEl) {
      reclaimEl.textContent =
        reclaimBytes > 0
          ? `${formatDiskBytes(reclaimBytes)} · ${reclaimFiles} item(s)`
          : 'Nothing pending';
      const reclaimCard = reclaimEl.closest('.disk-cleanup-meta-card');
      if (reclaimCard) {
        reclaimCard.classList.toggle('has-reclaim', reclaimBytes > 0);
        // Soft green calm when nothing pending (collapsed is-clean / Details is-ok parity).
        reclaimCard.classList.toggle('is-clean', reclaimBytes <= 0);
      }
      applyDiskCleanupReclaimCardState(reclaimBytes > 0);
    }
    if (nextEl) {
      // Empty next run: match schedule "None yet" (bare em dash reads like missing data).
      nextEl.textContent = status.nextRunLabel || 'None yet';
      nextEl.title = status.nextRunUtc || '';
      const label = (status.nextRunLabel || '').trim();
      const due =
        label.includes('Due now') ||
        (() => {
          const utc = status.nextRunUtc || '';
          if (!utc) return false;
          const t = Date.parse(utc);
          return Number.isFinite(t) && t <= Date.now();
        })();
      applyDiskCleanupNextRunCardState(due);
    }
    if (triggersEl) {
      // Empty triggers: match schedule "None yet".
      const triggersJoined =
        (status.triggers || []).join(' · ') || 'None yet';
      triggersEl.textContent = triggersJoined;
      applyDiskCleanupRunsWhenCardState(triggersJoined);
    }
    if (scopeSummaryEl) {
      // Empty scope summary: match schedule "None yet".
      scopeSummaryEl.textContent =
        status.enabledScopeSummary || status.rootHint || 'None yet';
      const scopesForCard = window.__diskCleanupScopes || [];
      const enabledN = scopesForCard.filter((s) => s && s.enabled).length;
      applyDiskCleanupEnabledScopesCardState(enabledN, scopesForCard.length);
    }
    const softEl = document.getElementById('disk-cleanup-soft-delete');
    if (softEl) {
      softEl.checked = status.softDelete !== false;
      const softLabel = softEl.closest?.('label.disk-cleanup-soft-delete');
      if (softLabel) {
        softLabel.title =
          'T toggles Trash soft-delete (unchecked = permanent delete)';
      }
    }
    if (icon) {
      icon.classList.toggle('has-reclaim', reclaimBytes >= 1024 * 1024);
      const base = icon.getAttribute('data-title-base') || 'Disk cleanup';
      icon.title =
        reclaimBytes > 0
          ? `${base}. ${formatDiskBytes(reclaimBytes)} reclaimable`
          : base;
    }

    if (scopesEl) {
      const scopes = window.__diskCleanupScopes || [];
      const preferIdx =
        typeof window.__diskCleanupScopeFocusIdx === 'number'
          ? window.__diskCleanupScopeFocusIdx
          : null;
      if (!scopes.length) {
        renderDiskCleanupScopesEmpty(scopesEl);
        ensureDiskCleanupScopeKbHint(scopesEl, false);
        applyDiskCleanupScopeFilter();
      } else {
      scopesEl.innerHTML = scopes
        .map((s, idx) => {
          // Empty label stays Unknown (identity). Empty kind: None yet
          // (Live source / Process Details meta parity; bare Unknown reads cold).
          const scopeLabel =
            String(s.label || '').trim() || 'Unknown';
          const rawKind = String(s.kind || '').trim();
          const scopeKind = rawKind || 'None yet';
          const pathHint =
            s.path ||
            (rawKind === 'temp'
              ? 'system temp + /tmp'
              : rawKind === 'docker-prune'
                ? 'docker image prune -f'
                : rawKind === 'tmutil-thin'
                  ? 'tmutil thinlocalsnapshots'
                  : rawKind);
          const pathEsc = escapeDiskHtml(pathHint);
          const ageLocked =
            s.kind === 'mac-stats' ||
            s.kind === 'rebuild-dir' ||
            s.kind === 'docker-prune' ||
            s.kind === 'tmutil-thin';
          const ageDisabled = ageLocked ? 'disabled' : '';
          const ageVal = s.maxAgeDays != null ? s.maxAgeDays : '';
          const recDisabled = ageLocked ? 'disabled' : '';
          const removeBtn = s.builtin
            ? ''
            : `<button type="button" class="disk-cleanup-scope-remove" data-scope-remove="${idx}">Remove</button>`;
          const rowTitle = s.builtin
            ? '↑↓ / j k · PgUp/PgDn select · click path / c copies · Space toggle enable · R toggle recurse · Esc clears'
            : '↑↓ / j k · PgUp/PgDn select · click path / c copies · Space toggle enable · R toggle recurse · Delete removes custom · Esc clears';
          const pathBtn = pathEsc
            ? `<button type="button" class="disk-cleanup-scope-path" data-copy-path="${pathEsc}" title="${pathEsc}. Click to copy">${pathEsc}</button>`
            : '';
          return `<div class="disk-cleanup-scope-row${s.enabled ? '' : ' is-disabled'}" data-scope-idx="${idx}" data-copy-path="${pathEsc}" role="option" title="${rowTitle}">
            <input type="checkbox" data-scope-enabled="${idx}" ${s.enabled ? 'checked' : ''} aria-label="Enable ${escapeDiskHtml(scopeLabel)}" />
            <div class="disk-cleanup-scope-main">
              <div class="disk-cleanup-scope-title">${escapeDiskHtml(scopeLabel)} <span class="disk-cleanup-scope-kind">(${escapeDiskHtml(scopeKind)})</span></div>
              ${pathBtn}
            </div>
            <input type="number" min="1" max="3650" data-scope-days="${idx}" value="${ageVal}" ${ageDisabled} title="Max age (days)" placeholder="days" />
            <label class="disk-cleanup-scope-rec"><input type="checkbox" data-scope-rec="${idx}" ${s.recursive ? 'checked' : ''} ${recDisabled} /> Recurse</label>
            ${removeBtn}
          </div>`;
        })
        .join('');
      ensureDiskCleanupScopeKbHint(scopesEl, true);
      syncDiskCleanupScopeTabOrder(scopesEl, preferIdx);
      applyDiskCleanupPathCopyFlash(scopesEl);
      applyDiskCleanupScopeFilter();
      }
    }

    const cats = (status.categories || []).filter((c) => c.enabled !== false);
    if (!cats.length) {
      renderDiskCleanupListEmpty(list);
      ensureDiskCleanupListKbHint(list, false);
    } else {
      const preferItemIdx =
        typeof window.__diskCleanupItemFocusIdx === 'number'
          ? window.__diskCleanupItemFocusIdx
          : 0;
      list.innerHTML = cats
        .map((c, idx) => {
          const bytes = c.bytes || 0;
          const has = bytes > 0 || (c.fileCount || 0) > 0;
          const isBig = isDiskCleanupCategoryBig(bytes);
          const samples = (c.sampleNames || []).slice(0, 3).join(', ');
          const pathHint = String(c.pathHint || '').trim();
          const pathEsc = escapeDiskHtml(pathHint);
          // Empty title / policy: match Agents / schedule "Unknown" / "None yet".
          const catTitle =
            String(c.label || c.id || '').trim() || 'Unknown';
          const catPolicy =
            String(c.policy || '').trim() || 'None yet';
          const title = has
            ? '↑↓ / j k · PgUp/PgDn select · click path / c copies · Enter / Space Clean now · Esc clears'
            : '↑↓ / j k · PgUp/PgDn select · click path / c copies · Enter / Space focuses Clean now · Esc clears';
          const pathBtn = pathEsc
            ? `<button type="button" class="disk-cleanup-item-path" data-copy-path="${pathEsc}" title="${pathEsc}. Click to copy">${pathEsc}</button>`
            : '';
          const catIdEsc = escapeDiskHtml(String(c.id || ''));
          return `<li class="disk-cleanup-item${has ? ' has-reclaim' : ''}${isBig ? ' is-big' : ''}" role="option" data-item-idx="${idx}" data-cat-id="${catIdEsc}" data-reclaim-bytes="${bytes}" data-copy-path="${pathEsc}" title="${title}">
            <div class="disk-cleanup-item-head">
              <span class="disk-cleanup-item-title">${escapeDiskHtml(catTitle)}</span>
              <span class="disk-cleanup-item-stat">${
                has
                  ? `${formatDiskBytes(c.bytes || 0)} · ${c.fileCount || 0}`
                  : 'OK'
              }</span>
            </div>
            <div class="disk-cleanup-item-policy">${escapeDiskHtml(catPolicy)}</div>
            ${pathBtn}
            ${
              samples
                ? `<div class="disk-cleanup-item-samples">${escapeDiskHtml(samples)}</div>`
                : ''
            }
          </li>`;
        })
        .join('');
      ensureDiskCleanupListKbHint(list, true);
      window.__diskCleanupItemFocusIdx = preferItemIdx;
      applyDiskCleanupListFilter();
      applyDiskCleanupPathCopyFlash(list);
    }

    if (lastEl) {
      const last = status.lastRun;
      if (!last) {
        // First-paint HTML already includes this empty state. Keep the same copy.
        lastEl.innerHTML =
          '<strong>Last run</strong><br>Not yet this install. Will run on launch.';
      } else {
        // Empty trigger / category label: None yet (Live source parity; bare Unknown reads cold).
        const triggerLabel =
          String(last.trigger || '').trim() || 'None yet';
        const catBits = (last.categories || [])
          .filter((c) => (c.filesRemoved || 0) > 0 || (c.bytesFreed || 0) > 0)
          .map((c) => {
            const lab = String(c.label || '').trim() || 'None yet';
            return `${escapeDiskHtml(lab)}: ${c.filesRemoved || 0} / ${formatDiskBytes(c.bytesFreed || 0)}`;
          })
          .join(' · ');
        lastEl.innerHTML = `<strong>Last run</strong> · ${formatDiskWhen(last.atUtc)} · ${escapeDiskHtml(
          triggerLabel
        )}<br>${
          last.note ||
          (last.filesRemoved
            ? `Removed ${last.filesRemoved} · freed ${formatDiskBytes(last.bytesFreed || 0)}${
                last.filesSkipped
                  ? ` · skipped ${last.filesSkipped} (Trash move failed)`
                  : ''
              }`
            : last.filesSkipped
              ? `Nothing moved; skipped ${last.filesSkipped} (Trash move failed)`
              : 'Nothing removed')
        }${catBits ? `<br>${catBits}` : ''}`;
      }
      applyDiskCleanupLastRunState(last || null);
    }

    if (runBtn) {
      runBtn.disabled = false;
      const soft = status.softDelete !== false;
      runBtn.textContent =
        reclaimBytes > 0
          ? soft
            ? 'Clean now (→ Trash)'
            : 'Clean now (permanent)'
          : soft
            ? 'Run cleanup (→ Trash)'
            : 'Run cleanup (permanent)';
    }
    return status;
  } catch (e) {
    console.warn('disk cleanup status', e);
    if (list) {
      list.innerHTML = `<li class="disk-cleanup-empty">Could not load status: ${String(
        e?.message || e
      )}</li>`;
    }
    return null;
  }
}

window.refreshDiskCleanupPanel = refreshDiskCleanupPanel;

function readDiskCleanupScopesFromDom() {
  const scopes = (window.__diskCleanupScopes || []).map((s) => ({ ...s }));
  scopes.forEach((s, idx) => {
    const en = document.querySelector(`[data-scope-enabled="${idx}"]`);
    const days = document.querySelector(`[data-scope-days="${idx}"]`);
    const rec = document.querySelector(`[data-scope-rec="${idx}"]`);
    if (en) s.enabled = !!en.checked;
    if (days && !days.disabled && days.value !== '') {
      const n = parseInt(days.value, 10);
      if (!Number.isNaN(n) && n > 0) s.maxAgeDays = n;
    }
    if (rec && !rec.disabled) s.recursive = !!rec.checked;
  });
  return scopes;
}

async function saveDiskCleanupScopes(scopes) {
  const inv = getInvoke();
  if (!inv) return;
  await inv('set_disk_cleanup_scopes', { scopes });
  await refreshDiskCleanupPanel();
}

/** Add a custom scope from the add-scope form fields; focuses the new row. */
async function addDiskCleanupScopeFromForm() {
  const label = (document.getElementById('disk-cleanup-add-label')?.value || '').trim();
  const path = (document.getElementById('disk-cleanup-add-path')?.value || '').trim();
  const days = parseInt(document.getElementById('disk-cleanup-add-days')?.value || '30', 10);
  const recursive = !!document.getElementById('disk-cleanup-add-recursive')?.checked;
  if (!label || !path) {
    alert('Label and path are required for a custom scope.');
    return false;
  }
  const scopes = readDiskCleanupScopesFromDom();
  const id = `custom-${Date.now().toString(36)}`;
  scopes.push({
    id,
    kind: 'path',
    label,
    enabled: true,
    path,
    maxAgeDays: Number.isNaN(days) || days < 1 ? 30 : days,
    recursive,
    builtin: false,
  });
  window.__diskCleanupScopeFocusIdx = scopes.length - 1;
  await saveDiskCleanupScopes(scopes);
  const labelEl = document.getElementById('disk-cleanup-add-label');
  const pathEl = document.getElementById('disk-cleanup-add-path');
  if (labelEl) labelEl.value = '';
  if (pathEl) pathEl.value = '';
  // Focus the new scope row after DOM refresh.
  requestAnimationFrame(() => {
    const scopesEl = document.getElementById('disk-cleanup-scopes');
    if (!scopesEl) return;
    const prefer =
      typeof window.__diskCleanupScopeFocusIdx === 'number'
        ? window.__diskCleanupScopeFocusIdx
        : 0;
    syncDiskCleanupScopeTabOrder(scopesEl, prefer);
    const rows = visibleDiskCleanupScopeRows(scopesEl);
    const hit =
      rows.find(
        (el) => parseInt(el.getAttribute('data-scope-idx') || '-1', 10) === prefer
      ) || rows[rows.length - 1];
    hit?.focus();
  });
  return true;
}

/** Busy-guard + Added flash for Add scope (click and Enter). */
let diskCleanupAddBusy = false;
async function submitDiskCleanupAddScope() {
  const addBtn = document.getElementById('disk-cleanup-add-btn');
  if (diskCleanupAddBusy) return false;
  if (addBtn && addBtn.classList.contains('is-just-saved')) return false;

  const label = (document.getElementById('disk-cleanup-add-label')?.value || '').trim();
  const path = (document.getElementById('disk-cleanup-add-path')?.value || '').trim();
  if (!label || !path) {
    alert('Label and path are required for a custom scope.');
    return false;
  }

  diskCleanupAddBusy = true;
  if (addBtn) {
    addBtn.disabled = true;
    addBtn.classList.remove('is-just-saved');
    if (addBtn._saveFlashOriginalLabel == null) {
      addBtn._saveFlashOriginalLabel = addBtn.textContent || 'Add scope';
    }
    addBtn.textContent = 'Adding…';
  }

  try {
    const ok = await addDiskCleanupScopeFromForm();
    diskCleanupAddBusy = false;
    if (addBtn) {
      addBtn.disabled = false;
      if (ok) {
        flashSaveButton(addBtn, { savedLabel: 'Added', durationMs: 1600 });
      } else {
        addBtn.textContent = addBtn._saveFlashOriginalLabel || 'Add scope';
        addBtn._saveFlashOriginalLabel = null;
      }
    }
    return !!ok;
  } catch (err) {
    diskCleanupAddBusy = false;
    if (addBtn) {
      addBtn.disabled = false;
      addBtn.textContent = addBtn._saveFlashOriginalLabel || 'Add scope';
      addBtn._saveFlashOriginalLabel = null;
    }
    throw err;
  }
}

/** Remove a custom (non-builtin) scope by index; no-op for builtins. */
async function removeDiskCleanupScopeAt(idx) {
  const scopes = readDiskCleanupScopesFromDom();
  if (idx < 0 || idx >= scopes.length) return false;
  if (scopes[idx]?.builtin) return false;
  const next = scopes.filter((_, i) => i !== idx);
  const focusAfter = Math.min(idx, Math.max(0, next.length - 1));
  window.__diskCleanupScopeFocusIdx = next.length ? focusAfter : 0;
  await saveDiskCleanupScopes(next);
  return true;
}

/** Brief success flash on a Save control; restores label after ~1.8s. */
function flashSaveButton(btn, opts = {}) {
  if (!btn) return;
  const savedLabel = opts.savedLabel || 'Saved';
  const durationMs = opts.durationMs || 1800;
  if (btn._saveFlashTimer) {
    clearTimeout(btn._saveFlashTimer);
    btn._saveFlashTimer = null;
  }
  if (btn._saveFlashOriginalLabel == null) {
    btn._saveFlashOriginalLabel = btn.textContent;
  }
  btn.classList.add('is-just-saved');
  btn.textContent = savedLabel;
  btn._saveFlashTimer = setTimeout(() => {
    btn.classList.remove('is-just-saved');
    btn.textContent = btn._saveFlashOriginalLabel || 'Save';
    btn._saveFlashOriginalLabel = null;
    btn._saveFlashTimer = null;
  }, durationMs);
}
// Shared with discord.js / other script tags (save-button-feedback rule).
window.flashSaveButton = flashSaveButton;

function escapeDiskHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Brief Copied flash on Disk Cleanup path (survives panel refresh). */
let diskCleanupPathCopyFlash = null; // { path }
let diskCleanupPathCopyFlashTimer = null;

function clearDiskCleanupPathCopyFlashTimers() {
  if (diskCleanupPathCopyFlashTimer) {
    clearTimeout(diskCleanupPathCopyFlashTimer);
    diskCleanupPathCopyFlashTimer = null;
  }
}

function requestDiskCleanupPathCopyFlash(path) {
  if (!path) return;
  diskCleanupPathCopyFlash = { path };
  clearDiskCleanupPathCopyFlashTimers();
  diskCleanupPathCopyFlashTimer = setTimeout(() => {
    diskCleanupPathCopyFlash = null;
    diskCleanupPathCopyFlashTimer = null;
    document
      .querySelectorAll(
        '.disk-cleanup-scope-path.is-just-saved, .disk-cleanup-item-path.is-just-saved'
      )
      .forEach((el) => {
        el.classList.remove('is-just-saved');
        const idle = el.getAttribute('data-copy-path') || '';
        el.textContent = idle;
        el.title = idle ? `${idle}. Click to copy` : 'Click to copy';
        el._saveFlashOriginalLabel = null;
      });
  }, 1600);
}

function applyDiskCleanupPathCopyFlash(root) {
  if (!diskCleanupPathCopyFlash || !root) return;
  const want = diskCleanupPathCopyFlash.path;
  const btn = Array.from(
    root.querySelectorAll('.disk-cleanup-scope-path, .disk-cleanup-item-path')
  ).find((el) => (el.getAttribute('data-copy-path') || '') === want);
  if (!btn) return;
  btn._saveFlashOriginalLabel = want;
  btn.classList.add('is-just-saved');
  btn.textContent = 'Copied';
  btn.title = 'Copied';
}

/** Brief Copied wash on scope/category row (Debug Log / Perplexity / AI Chat parity). */
function flashDiskCleanupRowCopied(row) {
  if (!row) return;
  if (row._diskCleanupCopiedTimer) {
    clearTimeout(row._diskCleanupCopiedTimer);
    row._diskCleanupCopiedTimer = null;
  }
  row.classList.add('is-just-copied');
  const prevTitle = row.getAttribute('title') || '';
  row.title = 'Copied';
  row.setAttribute('aria-label', 'Copied');
  row._diskCleanupCopiedTimer = setTimeout(() => {
    row.classList.remove('is-just-copied');
    row._diskCleanupCopiedTimer = null;
    if (prevTitle) row.title = prevTitle;
    else row.removeAttribute('title');
    row.removeAttribute('aria-label');
  }, 1600);
}

/** Keyboard `c` / click-to-copy path (Top Processes name + Monitors URL parity). */
async function copyDiskCleanupPathFromRow(row) {
  if (!row) return false;
  const btn = row.querySelector('.disk-cleanup-scope-path, .disk-cleanup-item-path');
  const value = String(
    row.getAttribute('data-copy-path') ||
      btn?.getAttribute('data-copy-path') ||
      btn?._saveFlashOriginalLabel ||
      ''
  ).trim();
  // Empty / placeholder paths are not copyable (None yet / Unknown / em dash).
  if (
    !value ||
    value === '—' ||
    value === 'Unknown' ||
    value === 'None yet'
  ) {
    return false;
  }
  if (
    row.classList.contains('is-just-copied') ||
    (btn && btn.classList.contains('is-just-saved'))
  ) {
    return true;
  }
  const ok = await copyTextToClipboard(value);
  if (!ok) {
    alert('Could not copy path.');
    return false;
  }
  requestDiskCleanupPathCopyFlash(value);
  applyDiskCleanupPathCopyFlash(row);
  flashDiskCleanupRowCopied(row);
  return true;
}

/** Roving tabindex for Disk Cleanup scope rows (Monitors / process-list parity). */
function syncDiskCleanupScopeTabOrder(scopesEl, preferIdx) {
  if (!scopesEl) return;
  const all = Array.from(scopesEl.querySelectorAll('.disk-cleanup-scope-row'));
  const rows = visibleDiskCleanupScopeRows(scopesEl);
  if (rows.length === 0) {
    all.forEach((el) => {
      el.classList.remove('is-selected');
      el.setAttribute('tabindex', '-1');
      el.setAttribute('aria-selected', 'false');
    });
    return;
  }
  let activeIdx = 0;
  if (typeof preferIdx === 'number' && preferIdx >= 0) {
    const hit = rows.findIndex(
      (el) => parseInt(el.getAttribute('data-scope-idx') || '-1', 10) === preferIdx
    );
    if (hit >= 0) activeIdx = hit;
  } else {
    const focused = rows.findIndex(
      (el) => el === document.activeElement || el.contains(document.activeElement)
    );
    if (focused >= 0) activeIdx = focused;
    else {
      const selected = rows.findIndex((el) => el.classList.contains('is-selected'));
      if (selected >= 0) activeIdx = selected;
    }
  }
  all.forEach((el) => {
    if (el.style.display === 'none') {
      el.classList.remove('is-selected');
      el.setAttribute('tabindex', '-1');
      el.setAttribute('aria-selected', 'false');
    }
  });
  window.__diskCleanupScopeFocusIdx = parseInt(
    rows[activeIdx].getAttribute('data-scope-idx') || '0',
    10
  );
  rows.forEach((el, i) => {
    el.setAttribute('tabindex', i === activeIdx ? '0' : '-1');
    el.classList.toggle('is-selected', i === activeIdx);
    el.setAttribute('aria-selected', i === activeIdx ? 'true' : 'false');
  });
}

/** Roving tabindex for Disk Cleanup category / reclaim rows. */
function syncDiskCleanupItemTabOrder(listEl, preferIdx) {
  if (!listEl) return;
  const all = Array.from(listEl.querySelectorAll('.disk-cleanup-item'));
  const rows = visibleDiskCleanupItems(listEl);
  if (rows.length === 0) {
    all.forEach((el) => {
      el.classList.remove('is-selected');
      el.setAttribute('tabindex', '-1');
      el.setAttribute('aria-selected', 'false');
    });
    return;
  }
  let activeIdx = 0;
  if (typeof preferIdx === 'number' && preferIdx >= 0) {
    const hit = rows.findIndex(
      (el) => parseInt(el.getAttribute('data-item-idx') || '-1', 10) === preferIdx
    );
    if (hit >= 0) activeIdx = hit;
  } else {
    const focused = rows.findIndex((el) => el === document.activeElement);
    if (focused >= 0) activeIdx = focused;
    else {
      const selected = rows.findIndex((el) => el.classList.contains('is-selected'));
      if (selected >= 0) activeIdx = selected;
    }
  }
  all.forEach((el) => {
    if (el.style.display === 'none') {
      el.classList.remove('is-selected');
      el.setAttribute('tabindex', '-1');
      el.setAttribute('aria-selected', 'false');
    }
  });
  window.__diskCleanupItemFocusIdx = parseInt(
    rows[activeIdx].getAttribute('data-item-idx') || '0',
    10
  );
  rows.forEach((el, i) => {
    el.setAttribute('tabindex', i === activeIdx ? '0' : '-1');
    el.classList.toggle('is-selected', i === activeIdx);
    el.setAttribute('aria-selected', i === activeIdx ? 'true' : 'false');
  });
}

function focusDiskCleanupCategoriesFirst() {
  const listEl = document.getElementById('disk-cleanup-list');
  if (!listEl || listEl.hidden) return false;
  const rows = visibleDiskCleanupItems(listEl);
  if (!rows.length) return false;
  const prefer = parseInt(rows[0].getAttribute('data-item-idx') || '0', 10);
  syncDiskCleanupItemTabOrder(listEl, Number.isFinite(prefer) ? prefer : 0);
  rows[0].focus();
  if (typeof rows[0].scrollIntoView === 'function') {
    rows[0].scrollIntoView({ block: 'nearest' });
  }
  return true;
}

function focusDiskCleanupScopesLast() {
  const scopesEl = document.getElementById('disk-cleanup-scopes');
  if (!scopesEl || scopesEl.hidden) return false;
  const rows = visibleDiskCleanupScopeRows(scopesEl);
  if (!rows.length) return false;
  const prefer = parseInt(rows[rows.length - 1].getAttribute('data-scope-idx') || '0', 10);
  syncDiskCleanupScopeTabOrder(scopesEl, Number.isFinite(prefer) ? prefer : 0);
  rows[rows.length - 1].focus();
  if (typeof rows[rows.length - 1].scrollIntoView === 'function') {
    rows[rows.length - 1].scrollIntoView({ block: 'nearest' });
  }
  return true;
}

function focusDiskCleanupScopesFirst() {
  const scopesEl = document.getElementById('disk-cleanup-scopes');
  if (!scopesEl || scopesEl.hidden) return false;
  const rows = visibleDiskCleanupScopeRows(scopesEl);
  if (rows.length) {
    const prefer = parseInt(rows[0].getAttribute('data-scope-idx') || '0', 10);
    syncDiskCleanupScopeTabOrder(scopesEl, Number.isFinite(prefer) ? prefer : 0);
    rows[0].focus();
    if (typeof rows[0].scrollIntoView === 'function') {
      rows[0].scrollIntoView({ block: 'nearest' });
    }
    return true;
  }
  return focusSectionContentListbox(scopesEl);
}

function isDiskCleanupSectionOpen() {
  const content = document.getElementById('disk-cleanup-content');
  if (!content || content.hidden) return false;
  try {
    return content.getClientRects().length > 0;
  } catch (_) {
    return false;
  }
}

function focusDiskCleanupFilterChipFirst() {
  const scopeWrap = document.getElementById('disk-cleanup-scope-filter-chips');
  if (scopeWrap && !scopeWrap.hidden) {
    const scopeChips = getFilterChipButtons(scopeWrap);
    if (scopeChips.length) return focusFilterChipButton(scopeChips[0]);
  }
  const wrap = document.getElementById('disk-cleanup-filter-chips');
  if (!wrap || wrap.hidden) return false;
  const chips = getFilterChipButtons(wrap);
  if (!chips.length) return false;
  return focusFilterChipButton(chips[0]);
}

function focusDiskCleanupMetaCardFirst() {
  const cards = getDiskCleanupMetaCards();
  if (!cards.length) return false;
  refreshDiskCleanupMetaRovingTabindex(cards[0]);
  cards[0].focus();
  return true;
}

function focusDiskCleanupSectionFirstOrEmpty() {
  if (focusDiskCleanupMetaCardFirst()) return true;
  if (focusDiskCleanupScopesFirst()) return true;
  if (focusDiskCleanupCategoriesFirst()) return true;
  const list = document.getElementById('disk-cleanup-list');
  const emptyCta = list?.querySelector('.disk-cleanup-empty-cta:not([hidden])');
  if (emptyCta) {
    try {
      if (emptyCta.getClientRects().length > 0) {
        emptyCta.focus();
        return true;
      }
    } catch (_) {
      emptyCta.focus();
      return true;
    }
  }
  return false;
}

/** Disk Cleanup icon-line ↓ → collapsed glance, or filter chips / section when open. */
function tryChainIconDiskCleanupToSectionFirst() {
  if (diskCleanupCollapsed) {
    return focusDiskCleanupCollapsedGlance();
  }
  if (!isDiskCleanupSectionOpen()) return false;
  if (focusDiskCleanupFilterChipFirst()) return true;
  return focusDiskCleanupSectionFirstOrEmpty();
}

/** Disk Cleanup filter chip first ↑ → icon-line Disk Cleanup icon. */
function tryChainDiskCleanupSectionToIconLine() {
  if (diskCleanupCollapsed || !isDiskCleanupSectionOpen()) return false;
  const icon = document.getElementById('icon-disk-cleanup');
  if (!icon || icon.hidden) return false;
  refreshIconLineRovingTabindex(icon);
  icon.focus();
  return true;
}

function focusDiskCleanupCategoriesLast() {
  const listEl = document.getElementById('disk-cleanup-list');
  if (!listEl || listEl.hidden) return false;
  const rows = visibleDiskCleanupItems(listEl);
  if (!rows.length) return false;
  const prefer = parseInt(
    rows[rows.length - 1].getAttribute('data-item-idx') || '0',
    10
  );
  syncDiskCleanupItemTabOrder(listEl, Number.isFinite(prefer) ? prefer : 0);
  rows[rows.length - 1].focus();
  if (typeof rows[rows.length - 1].scrollIntoView === 'function') {
    rows[rows.length - 1].scrollIntoView({ block: 'nearest' });
  }
  return true;
}

function focusDiskCleanupAddScopeFirst() {
  const form = document.querySelector('.disk-cleanup-add-scope');
  if (!form) return false;
  const items = getDiskCleanupAddScopeToolbarItems(form);
  if (!items.length) return false;
  refreshDiskCleanupAddScopeToolbarRovingTabindex(form, items[0]);
  items[0].focus();
  return true;
}

function focusDiskCleanupAddScopeLast() {
  const form = document.querySelector('.disk-cleanup-add-scope');
  if (!form) return false;
  const items = getDiskCleanupAddScopeToolbarItems(form);
  if (!items.length) return false;
  refreshDiskCleanupAddScopeToolbarRovingTabindex(form, items[items.length - 1]);
  items[items.length - 1].focus();
  return true;
}

/** Scopes last ↓ → add-scope form (DOM order; was skipping the form). */
function tryChainDiskCleanupScopesToAddScope() {
  return focusDiskCleanupAddScopeFirst();
}

function tryChainDiskCleanupAddScopeToScopesLast() {
  if (focusDiskCleanupScopesLast()) return true;
  return tryChainListboxToFilterChips(
    document.getElementById('disk-cleanup-scopes')
  );
}

function tryChainDiskCleanupAddScopeToCategories() {
  return focusDiskCleanupCategoriesFirst();
}

function tryChainDiskCleanupCategoriesToAddScopeLast() {
  return focusDiskCleanupAddScopeLast();
}

function tryChainDiskCleanupCategoriesToScopes() {
  if (focusDiskCleanupAddScopeLast()) return true;
  if (focusDiskCleanupScopesLast()) return true;
  return tryChainListboxToFilterChips(
    document.getElementById('disk-cleanup-scopes')
  );
}

function tryChainDiskCleanupCategoriesToToolbarFirst() {
  const wrap = document.querySelector('.disk-cleanup-toolbar');
  if (!wrap) return false;
  const items = getDiskCleanupToolbarActionItems(wrap);
  if (!items.length) return false;
  refreshDiskCleanupToolbarRovingTabindex(wrap, items[0]);
  items[0].focus();
  return true;
}

function tryChainDiskCleanupToolbarToCategoriesLast() {
  return focusDiskCleanupCategoriesLast();
}

function wireDiskCleanupScopesKeyboard() {
  const scopesEl = document.getElementById('disk-cleanup-scopes');
  if (!scopesEl || scopesEl.dataset.keyboardNav === '1') return;
  scopesEl.dataset.keyboardNav = '1';
  scopesEl.setAttribute('role', 'listbox');
  scopesEl.setAttribute('aria-label', 'Cleanup scopes');
  if (!scopesEl.hasAttribute('tabindex')) scopesEl.setAttribute('tabindex', '0');

  scopesEl.addEventListener('click', (e) => {
    const row = e.target && e.target.closest && e.target.closest('.disk-cleanup-scope-row');
    if (!row || !scopesEl.contains(row)) return;
    const idx = parseInt(row.getAttribute('data-scope-idx') || '0', 10);
    syncDiskCleanupScopeTabOrder(scopesEl, idx);
    const pathBtn = e.target.closest && e.target.closest('.disk-cleanup-scope-path');
    if (pathBtn && scopesEl.contains(pathBtn)) {
      e.preventDefault();
      e.stopPropagation();
      void copyDiskCleanupPathFromRow(row);
      return;
    }
    if (e.target === row) row.focus();
  });

  scopesEl.addEventListener('change', (e) => {
    const row = e.target && e.target.closest && e.target.closest('.disk-cleanup-scope-row');
    if (!row || !scopesEl.contains(row)) return;
    if (e.target.matches && e.target.matches('input[data-scope-enabled]')) {
      row.classList.toggle('is-disabled', !e.target.checked);
      const idx = parseInt(row.getAttribute('data-scope-idx') || '-1', 10);
      if (
        Number.isFinite(idx) &&
        idx >= 0 &&
        window.__diskCleanupScopes &&
        window.__diskCleanupScopes[idx]
      ) {
        window.__diskCleanupScopes[idx].enabled = !!e.target.checked;
      }
      applyDiskCleanupScopeFilter();
    }
  });

  scopesEl.addEventListener('keydown', (e) => {
    const row = e.target && e.target.closest && e.target.closest('.disk-cleanup-scope-row');
    if (!row || !scopesEl.contains(row)) {
      // First arrow/j from listbox chrome focuses first/last scope (Debug Log parity).
      if (e.target !== scopesEl) return;
      if (
        (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') &&
        tryChainListboxToFilterChips(scopesEl)
      ) {
        return;
      }
      const rows = visibleDiskCleanupScopeRows(scopesEl);
      if (!rows.length) {
        if (
          (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') &&
          tryChainDiskCleanupScopesToAddScope()
        ) {
          e.preventDefault();
        }
        return;
      }
      let next = -1;
      if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'Home') next = 0;
      else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'End') next = rows.length - 1;
      else return;
      e.preventDefault();
      const prefer = parseInt(rows[next].getAttribute('data-scope-idx') || '0', 10);
      syncDiskCleanupScopeTabOrder(scopesEl, Number.isFinite(prefer) ? prefer : 0);
      rows[next].focus();
      if (typeof rows[next].scrollIntoView === 'function') {
        rows[next].scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    const rows = visibleDiskCleanupScopeRows(scopesEl);
    const idx = rows.indexOf(row);
    if (idx < 0) return;

    const onNumber = e.target.matches && e.target.matches('input[type="number"]');
    const onTextLike =
      e.target.matches &&
      (e.target.matches('input[type="text"]') || e.target.matches('textarea'));
    const onEnable =
      e.target.matches && e.target.matches('input[data-scope-enabled]');
    const onRecurse =
      e.target.matches && e.target.matches('input[data-scope-rec]');
    const onButton = e.target.closest && e.target.closest('button');

    // Space / Enter on the row (not nested controls): toggle enable.
    if (
      (e.key === 'Enter' || e.key === ' ') &&
      !onNumber &&
      !onTextLike &&
      !onEnable &&
      !onRecurse &&
      !onButton
    ) {
      e.preventDefault();
      const cb = row.querySelector('input[data-scope-enabled]');
      if (cb && !cb.disabled) {
        cb.checked = !cb.checked;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
        row.classList.toggle('is-disabled', !cb.checked);
        applyDiskCleanupScopeFilter();
      }
      return;
    }

    // Delete / Backspace removes custom scopes (same as Remove button); builtins stay.
    if (
      (e.key === 'Delete' || e.key === 'Backspace') &&
      !onNumber &&
      !onTextLike &&
      !onButton
    ) {
      const scopeIdx = parseInt(row.getAttribute('data-scope-idx') || `${idx}`, 10);
      const scopes = window.__diskCleanupScopes || [];
      if (scopes[scopeIdx]?.builtin) return;
      e.preventDefault();
      void removeDiskCleanupScopeAt(scopeIdx).catch((err) => {
        alert(`Remove failed: ${err?.message || err}`);
      });
      return;
    }

    // c copies the scope path (click-to-copy parity; Top Processes / Monitors).
    if (
      (e.key === 'c' || e.key === 'C') &&
      !onNumber &&
      !onTextLike &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      void copyDiskCleanupPathFromRow(row);
      return;
    }

    // R toggles Recurse on the selected row (mouse still uses the checkbox).
    if (
      (e.key === 'r' || e.key === 'R') &&
      !onNumber &&
      !onTextLike &&
      !onButton &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      if (onRecurse) return; // native checkbox already handles Space/click
      const rec = row.querySelector('input[data-scope-rec]');
      if (rec && !rec.disabled) {
        e.preventDefault();
        rec.checked = !rec.checked;
        rec.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }

    // Esc clears row selection (Monitors / Agent Ops parity).
    if (
      (e.key === 'Escape' || e.key === 'Esc') &&
      !onNumber &&
      !onTextLike
    ) {
      if (!row.classList.contains('is-selected') && document.activeElement !== row) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      rows.forEach((el) => {
        el.classList.remove('is-selected');
        el.setAttribute('tabindex', '-1');
      });
      if (rows[0]) rows[0].setAttribute('tabindex', '0');
      window.__diskCleanupScopeFocusIdx = null;
      if (document.activeElement === row || row.contains(document.activeElement)) {
        row.blur();
        if (document.activeElement && row.contains(document.activeElement)) {
          document.activeElement.blur();
        }
      }
      return;
    }

    // Leave ArrowUp/Down to number steppers; leave Space to native checkboxes.
    // Skip j/k while typing in age/path fields.
    if (onNumber && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;
    if ((onEnable || onRecurse) && (e.key === ' ' || e.key === 'Spacebar')) return;
    if (onNumber || onTextLike) return;

    let next = -1;
    const page = 5;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (idx === rows.length - 1 && tryChainDiskCleanupScopesToAddScope()) return;
      next = Math.min(idx + 1, rows.length - 1);
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      if (idx === 0 && tryChainListboxToFilterChips(scopesEl)) return;
      next = Math.max(idx - 1, 0);
    }
    else if (e.key === 'PageDown') next = Math.min(idx + page, rows.length - 1);
    else if (e.key === 'PageUp') next = Math.max(idx - page, 0);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = rows.length - 1;
    else return;

    e.preventDefault();
    if (next < 0 || next === idx) return;
    const prefer = parseInt(rows[next].getAttribute('data-scope-idx') || '0', 10);
    syncDiskCleanupScopeTabOrder(scopesEl, Number.isFinite(prefer) ? prefer : 0);
    rows[next].focus();
    if (typeof rows[next].scrollIntoView === 'function') {
      rows[next].scrollIntoView({ block: 'nearest' });
    }
  });
}

function wireDiskCleanupListKeyboard() {
  const listEl = document.getElementById('disk-cleanup-list');
  if (!listEl || listEl.dataset.keyboardNav === '1') return;
  listEl.dataset.keyboardNav = '1';
  listEl.setAttribute('role', 'listbox');
  listEl.setAttribute('aria-label', 'Cleanup categories');
  if (!listEl.hasAttribute('tabindex')) listEl.setAttribute('tabindex', '0');

  listEl.addEventListener('click', (e) => {
    const row = e.target && e.target.closest && e.target.closest('.disk-cleanup-item');
    if (!row || !listEl.contains(row)) return;
    const idx = parseInt(row.getAttribute('data-item-idx') || '0', 10);
    syncDiskCleanupItemTabOrder(listEl, idx);
    const pathBtn = e.target.closest && e.target.closest('.disk-cleanup-item-path');
    if (pathBtn && listEl.contains(pathBtn)) {
      e.preventDefault();
      e.stopPropagation();
      void copyDiskCleanupPathFromRow(row);
      return;
    }
    row.focus();
  });

  listEl.addEventListener('keydown', (e) => {
    const row = e.target && e.target.closest && e.target.closest('.disk-cleanup-item');
    if (!row || !listEl.contains(row)) {
      // First arrow/j from listbox chrome focuses first/last category (Debug Log parity).
      if (e.target !== listEl) return;
      if (
        (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') &&
        tryChainDiskCleanupCategoriesToScopes()
      ) {
        e.preventDefault();
        return;
      }
      const rows = visibleDiskCleanupItems(listEl);
      if (!rows.length) return;
      let next = -1;
      if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'Home') next = 0;
      else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'End') next = rows.length - 1;
      else return;
      e.preventDefault();
      const prefer = parseInt(rows[next].getAttribute('data-item-idx') || '0', 10);
      syncDiskCleanupItemTabOrder(listEl, prefer);
      rows[next].focus();
      if (typeof rows[next].scrollIntoView === 'function') {
        rows[next].scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (row.style.display === 'none') return;
    const rows = visibleDiskCleanupItems(listEl);
    const idx = rows.indexOf(row);
    if (idx < 0) return;

    if (e.key === 'Enter' || e.key === ' ') {
      if (e.target.closest && e.target.closest('.disk-cleanup-item-path')) {
        return;
      }
      e.preventDefault();
      const runBtn = document.getElementById('disk-cleanup-run-btn');
      if (runBtn && !runBtn.disabled) {
        if (row.classList.contains('has-reclaim')) {
          runBtn.click();
        } else {
          runBtn.focus();
        }
      }
      return;
    }

    // c copies the category path (click-to-copy parity; scopes / Monitors).
    if (
      (e.key === 'c' || e.key === 'C') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      void copyDiskCleanupPathFromRow(row);
      return;
    }

    // Esc clears category selection (Monitors / Agent Ops parity).
    if (e.key === 'Escape' || e.key === 'Esc') {
      if (!row.classList.contains('is-selected') && document.activeElement !== row) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      rows.forEach((el) => {
        el.classList.remove('is-selected');
        el.setAttribute('tabindex', '-1');
      });
      if (rows[0]) rows[0].setAttribute('tabindex', '0');
      window.__diskCleanupItemFocusIdx = rows[0]
        ? parseInt(rows[0].getAttribute('data-item-idx') || '0', 10)
        : null;
      row.blur();
      return;
    }

    let next = -1;
    const page = 5;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      if (idx === rows.length - 1 && tryChainDiskCleanupCategoriesToToolbarFirst()) {
        return;
      }
      next = Math.min(idx + 1, rows.length - 1);
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      if (idx === 0 && tryChainDiskCleanupCategoriesToScopes()) return;
      next = Math.max(idx - 1, 0);
    } else if (e.key === 'PageDown') next = Math.min(idx + page, rows.length - 1);
    else if (e.key === 'PageUp') next = Math.max(idx - page, 0);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = rows.length - 1;
    else return;

    e.preventDefault();
    if (next < 0 || next === idx) return;
    const prefer = parseInt(rows[next].getAttribute('data-item-idx') || '0', 10);
    syncDiskCleanupItemTabOrder(listEl, prefer);
    rows[next].focus();
    if (typeof rows[next].scrollIntoView === 'function') {
      rows[next].scrollIntoView({ block: 'nearest' });
    }
  });
}

function initDiskCleanupSection() {
  const header = document.getElementById('disk-cleanup-header');
  const content = document.getElementById('disk-cleanup-content');
  const section = document.querySelector('.disk-cleanup-section');
  const refreshBtn = document.getElementById('disk-cleanup-refresh-btn');
  const runBtn = document.getElementById('disk-cleanup-run-btn');
  const saveBtn = document.getElementById('disk-cleanup-save-scopes-btn');
  const addBtn = document.getElementById('disk-cleanup-add-btn');
  const scopesEl = document.getElementById('disk-cleanup-scopes');
  const icon = document.getElementById('icon-disk-cleanup');
  if (!header || !content) return;

  function ensureDiskCleanupBodyWired() {
    if (window.__macStatsDiskCleanupBodyWired) return;
    window.__macStatsDiskCleanupBodyWired = true;
    wireDiskCleanupScopesKeyboard();
    wireDiskCleanupListKeyboard();
    wireDiskCleanupReclaimCard();
    wireDiskCleanupEnabledScopesCard();
    wireDiskCleanupNextRunCard();
    wireDiskCleanupRunsWhenCard();
    ensureDiskCleanupMetaKeyboard();
    ensureDiskCleanupToolbarKeyboard();
    ensureDiskCleanupAddScopeToolbarKeyboard();
    wireDiskCleanupLastRunPanel();
    ensureDiskCleanupCollapsedGlance();
    const cleanupList = document.getElementById('disk-cleanup-list');
    if (cleanupList && !cleanupList.querySelector('.disk-cleanup-item')) {
      renderDiskCleanupListEmpty(cleanupList);
    }
    if (scopesEl && !scopesEl.querySelector('.disk-cleanup-scope-row')) {
      renderDiskCleanupScopesEmpty(scopesEl);
    }
    wireDiskCleanupSectionBodyControls();
  }

  if (icon && !icon.getAttribute('data-title-base')) {
    icon.setAttribute('data-title-base', icon.title || 'Disk cleanup');
  }

  diskCleanupCollapsed = getSectionCollapsed('disk_cleanup_collapsed');
  const applyCollapsed = () => {
    setIconPaneVisibility(section, content, diskCleanupCollapsed, null);
    if (diskCleanupCollapsed) {
      // Shallow status only — no Downloads/Trash / rebuild / docker / tmutil (#14).
      ensureDiskCleanupCollapsedGlance();
      void refreshDiskCleanupPanel({ deep: false });
      startDiskCleanupGlancePoll();
    } else {
      stopDiskCleanupGlancePoll();
      ensureDiskCleanupBodyWired();
      refreshDiskCleanupPanel();
    }
    if (header._syncCollapseA11y) header._syncCollapseA11y();
    syncSectionIcon('icon-disk-cleanup', !diskCleanupCollapsed);
    const iconEl = document.getElementById('icon-disk-cleanup');
    if (iconEl) {
      iconEl.title = diskCleanupCollapsed
        ? iconEl.getAttribute('data-title-base') || 'Disk cleanup'
        : 'Hide Disk cleanup';
    }
    const glance = document.getElementById('disk-cleanup-collapsed-glance');
    if (glance) glance.hidden = true;
    const attention = document.getElementById('disk-cleanup-attention-glance');
    if (attention) {
      attention.hidden = true;
      attention.classList.remove('has-big', 'has-reclaim', 'is-due');
    }
    const filterAtt = document.getElementById(
      'disk-cleanup-filter-attention-glance'
    );
    if (filterAtt) {
      filterAtt.hidden = true;
      filterAtt.classList.remove(
        'is-filter',
        'is-reclaim-filter',
        'is-big-filter',
        'is-clean-filter'
      );
    }
    if (diskCleanupCollapsed) {
      syncDiskCleanupCollapsedGlance();
    }
  };
  applyCollapsed();
  // Deep Downloads/Trash / rebuild / docker / tmutil scans stay on expand / Refresh / Clean now.
  // Collapsed open uses shallow get_disk_cleanup_status so the keep-header glance is not stuck on None yet.

  if (typeof wireCollapsibleHeaderA11y === 'function') {
    wireCollapsibleHeaderA11y(header, {
      contentId: 'disk-cleanup-content',
      getExpanded: () => !diskCleanupCollapsed,
      ignoreSelector:
        '#disk-cleanup-collapsed-glance, #disk-cleanup-attention-glance, #disk-cleanup-filter-attention-glance, #disk-cleanup-refresh-btn, #disk-cleanup-run-btn, #disk-cleanup-save-scopes-btn, #disk-cleanup-add-btn, #disk-cleanup-soft-delete, #disk-cleanup-scopes, #disk-cleanup-add-label, #disk-cleanup-add-path, #disk-cleanup-add-days, #disk-cleanup-add-recursive, .disk-cleanup-add-scope, .disk-cleanup-scopes, .disk-cleanup-soft-delete, input, button, label',
      onToggle: () => {
        diskCleanupCollapsed = !diskCleanupCollapsed;
        setSectionCollapsed('disk_cleanup_collapsed', diskCleanupCollapsed);
        applyCollapsed();
      },
    });
  }

  header.addEventListener('click', (e) => {
    if (
      e.target.closest(
        '#disk-cleanup-collapsed-glance, #disk-cleanup-attention-glance, #disk-cleanup-filter-attention-glance, #disk-cleanup-refresh-btn, #disk-cleanup-run-btn, #disk-cleanup-save-scopes-btn, #disk-cleanup-add-btn, .disk-cleanup-scopes, .disk-cleanup-add-scope, .disk-cleanup-soft-delete, input, button, label'
      )
    ) {
      return;
    }
    e.stopPropagation();
    diskCleanupCollapsed = !diskCleanupCollapsed;
    setSectionCollapsed('disk_cleanup_collapsed', diskCleanupCollapsed);
    applyCollapsed();
  });

  function wireDiskCleanupSectionBodyControls() {
  if (refreshBtn) {
    if (!refreshBtn.dataset.idleLabel) {
      refreshBtn.dataset.idleLabel = refreshBtn.textContent || 'Refresh';
    }
    refreshBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (refreshBtn.disabled) return;
      const runBusy = runBtn && runBtn.disabled && /Cleaning/i.test(runBtn.textContent || '');
      if (runBusy) return;
      refreshBtn.classList.remove('is-just-saved');
      if (refreshBtn._saveFlashTimer) {
        clearTimeout(refreshBtn._saveFlashTimer);
        refreshBtn._saveFlashTimer = null;
        refreshBtn._saveFlashOriginalLabel = null;
      }
      refreshBtn.disabled = true;
      refreshBtn.textContent = 'Refreshing…';
      try {
        await refreshDiskCleanupPanel({ deep: true });
        refreshBtn.disabled = false;
        refreshBtn.textContent = refreshBtn.dataset.idleLabel || 'Refresh';
        flashSaveButton(refreshBtn, { savedLabel: 'Refreshed', durationMs: 1600 });
      } catch (err) {
        console.warn('disk cleanup refresh', err);
        refreshBtn.disabled = false;
        refreshBtn.textContent = refreshBtn.dataset.idleLabel || 'Refresh';
      }
    });
  }

  let diskCleanupSaveBusy = false;
  if (saveBtn) {
    saveBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (diskCleanupSaveBusy) return;
      if (saveBtn.classList.contains('is-just-saved')) return;

      diskCleanupSaveBusy = true;
      saveBtn.disabled = true;
      saveBtn.classList.remove('is-just-saved');
      if (saveBtn._saveFlashOriginalLabel == null) {
        saveBtn._saveFlashOriginalLabel = saveBtn.textContent || 'Save scopes';
      }
      saveBtn.textContent = 'Saving…';

      try {
        await saveDiskCleanupScopes(readDiskCleanupScopesFromDom());
        const softEl = document.getElementById('disk-cleanup-soft-delete');
        const invoke = getInvoke();
        if (softEl && invoke) {
          await invoke('set_disk_cleanup_soft_delete', { softDelete: !!softEl.checked });
          await refreshDiskCleanupPanel();
        }
        diskCleanupSaveBusy = false;
        saveBtn.disabled = false;
        flashSaveButton(saveBtn, { savedLabel: 'Saved', durationMs: 1600 });
      } catch (err) {
        diskCleanupSaveBusy = false;
        saveBtn.disabled = false;
        saveBtn.textContent =
          saveBtn._saveFlashOriginalLabel || 'Save scopes';
        saveBtn._saveFlashOriginalLabel = null;
        alert(`Save scopes failed: ${err?.message || err}`);
      }
    });
  }

  /** Wrap soft-delete label text so we can flash Saved without wiping the checkbox. */
  function ensureDiskCleanupSoftDeleteLabel(softToggle) {
    const label = softToggle?.closest?.('label.disk-cleanup-soft-delete');
    if (!label) return null;
    let span = label.querySelector('.disk-cleanup-soft-delete-label');
    if (span) return span;
    const texts = [];
    for (const node of [...label.childNodes]) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      const t = node.textContent.replace(/\s+/g, ' ').trim();
      if (t) texts.push(t);
      node.remove();
    }
    span = document.createElement('span');
    span.className = 'disk-cleanup-soft-delete-label';
    span.textContent =
      texts.join(' ') || 'Move cleaned items to Trash (recoverable)';
    label.appendChild(span);
    return span;
  }

  function flashDiskCleanupSoftDeleteSaved(softToggle) {
    const span = ensureDiskCleanupSoftDeleteLabel(softToggle);
    if (!span || span.classList.contains('is-just-saved')) return;
    const original = span._saveFlashOriginalLabel || span.textContent || '';
    span._saveFlashOriginalLabel = original;
    span.classList.add('is-just-saved');
    span.textContent = 'Saved';
    clearTimeout(span._saveFlashTimer);
    span._saveFlashTimer = setTimeout(() => {
      span.classList.remove('is-just-saved');
      span.textContent = original;
      span._saveFlashOriginalLabel = null;
    }, 1600);
  }

  let diskCleanupSoftDeleteBusy = false;
  const softToggle = document.getElementById('disk-cleanup-soft-delete');
  if (softToggle) {
    ensureDiskCleanupSoftDeleteLabel(softToggle);
    softToggle.addEventListener('change', async (e) => {
      e.stopPropagation();
      const span = ensureDiskCleanupSoftDeleteLabel(softToggle);
      if (
        diskCleanupSoftDeleteBusy ||
        softToggle.disabled ||
        (span && span.classList.contains('is-just-saved'))
      ) {
        softToggle.checked = !softToggle.checked;
        return;
      }
      const inv = getInvoke();
      if (!inv) return;
      diskCleanupSoftDeleteBusy = true;
      softToggle.disabled = true;
      try {
        await inv('set_disk_cleanup_soft_delete', {
          softDelete: !!softToggle.checked,
        });
        await refreshDiskCleanupPanel();
        flashDiskCleanupSoftDeleteSaved(softToggle);
      } catch (err) {
        softToggle.checked = !softToggle.checked;
        alert(`Could not save delete mode: ${err?.message || err}`);
      } finally {
        diskCleanupSoftDeleteBusy = false;
        softToggle.disabled = false;
      }
    });
  }

  if (addBtn) {
    addBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await submitDiskCleanupAddScope();
      } catch (err) {
        alert(`Add scope failed: ${err?.message || err}`);
      }
    });
  }

  // Enter in Add form fields submits (same as Add scope button).
  const addForm = document.querySelector('.disk-cleanup-add-scope');
  if (addForm && addForm.dataset.enterAdd !== '1') {
    addForm.dataset.enterAdd = '1';
    addForm.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (e.target && e.target.matches && e.target.matches('textarea')) return;
      e.preventDefault();
      e.stopPropagation();
      void submitDiskCleanupAddScope().catch((err) => {
        alert(`Add scope failed: ${err?.message || err}`);
      });
    });
  }

  // Disk Cleanup section shortcuts: ⌘/Ctrl+S save; T toggles Trash soft-delete.
  const diskSection = document.querySelector('.disk-cleanup-section');
  if (diskSection && diskSection.dataset.saveShortcut !== '1') {
    diskSection.dataset.saveShortcut = '1';
    diskSection.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')) {
        if (!saveBtn) return;
        e.preventDefault();
        e.stopPropagation();
        saveBtn.click();
        return;
      }

      // T toggles "Move cleaned items to Trash" (same as the soft-delete checkbox).
      if (
        (e.key === 't' || e.key === 'T') &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        const t = e.target;
        const typing =
          t &&
          t.matches &&
          (t.matches('input[type="text"]') ||
            t.matches('textarea') ||
            t.matches('input[type="number"]'));
        if (typing) return;
        const softEl = document.getElementById('disk-cleanup-soft-delete');
        if (!softEl) return;
        e.preventDefault();
        e.stopPropagation();
        softEl.checked = !softEl.checked;
        softEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  }

  if (scopesEl) {
    scopesEl.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-scope-remove]');
      if (!btn) return;
      e.stopPropagation();
      const idx = parseInt(btn.getAttribute('data-scope-remove'), 10);
      try {
        await removeDiskCleanupScopeAt(idx);
      } catch (err) {
        alert(`Remove failed: ${err?.message || err}`);
      }
    });
  }

  if (runBtn) {
    runBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (runBtn.disabled) return;
      const inv = getInvoke();
      if (!inv) return;
      try {
        await saveDiskCleanupScopes(readDiskCleanupScopesFromDom());
        const softEl = document.getElementById('disk-cleanup-soft-delete');
        if (softEl) {
          await inv('set_disk_cleanup_soft_delete', { softDelete: !!softEl.checked });
        }
      } catch (_) {}
      runBtn.classList.remove('is-just-saved');
      if (runBtn._saveFlashTimer) {
        clearTimeout(runBtn._saveFlashTimer);
        runBtn._saveFlashTimer = null;
        runBtn._saveFlashOriginalLabel = null;
      }
      runBtn.disabled = true;
      runBtn.textContent = 'Cleaning…';
      if (refreshBtn) refreshBtn.disabled = true;
      try {
        await inv('run_disk_cleanup_now');
        await refreshDiskCleanupPanel();
        if (refreshBtn) {
          refreshBtn.disabled = false;
          refreshBtn.textContent = refreshBtn.dataset.idleLabel || 'Refresh';
        }
        // refreshDiskCleanupPanel restores idle Clean-now label; flash confirms success.
        flashSaveButton(runBtn, { savedLabel: 'Cleaned', durationMs: 1600 });
      } catch (err) {
        console.warn('disk cleanup run', err);
        runBtn.disabled = false;
        runBtn.textContent = 'Clean now';
        if (refreshBtn) {
          refreshBtn.disabled = false;
          refreshBtn.textContent = refreshBtn.dataset.idleLabel || 'Refresh';
        }
        alert(`Cleanup failed: ${err?.message || err}`);
      }
    });
  }
  }
}

async function copyTextToClipboard(text) {
  const value = String(text || '').trim();
  if (!value) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (_) {
    /* fall through */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return !!ok;
  } catch (_) {
    return false;
  }
}

function initLogsSection() {
  const header = document.getElementById('logs-header');
  const content = document.getElementById('logs-content');
  const section = document.querySelector('.logs-section');
  const divider = document.getElementById('logs-details-divider');
  const refreshBtn = document.getElementById('logs-refresh-btn');
  const openBtn = document.getElementById('logs-open-btn');
  const autoCb = document.getElementById('logs-autorefresh');
  const pathHint = document.getElementById('logs-path-hint');
  if (!header || !content) return;

  function ensureLogsSectionBodyWired() {
    if (window.__macStatsLogsSectionBodyWired) return;
    window.__macStatsLogsSectionBodyWired = true;
    ensureLogsFilterChips();
    ensureLogsToolbarKeyboard();
    ensureLogsErrorGlance();
    ensureLogsAttentionGlance();
    paintLogsViewerFirstPaint(document.getElementById('logs-viewer'));
    wireLogsSectionBodyControls();
  }
  // Do not poll read_debug_log before collapse state — collapsed skips IPC (#14).

  const logsIcon = document.getElementById('icon-logs');
  if (logsIcon && !logsIcon.getAttribute('data-title-base')) {
    logsIcon.setAttribute('data-title-base', logsIcon.title || 'Debug Log');
  }

  logsSectionCollapsed = getSectionCollapsed('logs_collapsed');
  const applyCollapsed = () => {
    setIconPaneVisibility(section, content, logsSectionCollapsed, divider);
    if (logsSectionCollapsed) {
      stopLogsAutoRefresh();
      // Collapsed: glance hidden — stop 64KiB log IPC (#14).
      stopLogsGlancePoll();
    } else {
      // Expanded: arm glance poll + viewer (mirror Perplexity status, #14).
      ensureLogsSectionBodyWired();
      startLogsGlancePoll();
      refreshLogsViewer(true);
      if (autoCb && autoCb.checked) startLogsAutoRefresh();
    }
    if (header._syncCollapseA11y) header._syncCollapseA11y();
    syncSectionIcon('icon-logs', !logsSectionCollapsed);
    const iconEl = document.getElementById('icon-logs');
    if (iconEl) {
      iconEl.title = logsSectionCollapsed
        ? iconEl.getAttribute('data-title-base') || 'Debug Log'
        : 'Hide Debug Log';
    }
    const glance = document.getElementById('logs-error-glance');
    if (glance && logsSectionCollapsed) glance.hidden = true;
    const attention = document.getElementById('logs-attention-glance');
    if (attention) {
      attention.hidden = true;
      attention.classList.remove('has-errors', 'has-warns-only');
    }
    if (!logsSectionCollapsed) {
      applyLogsGlanceState(logsGlanceCounts);
    }
  };
  applyCollapsed();

  wireCollapsibleHeaderA11y(header, {
    contentId: 'logs-content',
    getExpanded: () => !logsSectionCollapsed,
    ignoreSelector:
      '#logs-refresh-btn, #logs-open-btn, #logs-autorefresh, #logs-path-hint, #logs-error-glance, #logs-attention-glance, label',
    onToggle: () => {
      logsSectionCollapsed = !logsSectionCollapsed;
      setSectionCollapsed('logs_collapsed', logsSectionCollapsed);
      applyCollapsed();
    },
  });

  header.addEventListener('click', (e) => {
    if (e.target && e.target.closest && e.target.closest('#logs-path-hint')) return;
    if (e.target && e.target.closest && e.target.closest('#logs-error-glance')) return;
    if (e.target && e.target.closest && e.target.closest('#logs-attention-glance')) return;
    e.stopPropagation();
    logsSectionCollapsed = !logsSectionCollapsed;
    setSectionCollapsed('logs_collapsed', logsSectionCollapsed);
    applyCollapsed();
  });

  function wireLogsSectionBodyControls() {
  if (pathHint) {
    pathHint.setAttribute('role', 'button');
    pathHint.tabIndex = 0;
    if (!pathHint.title || pathHint.title === 'Log file path') {
      pathHint.title = 'Click to copy log path';
    }
    const copyLogsPath = async (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (pathHint.classList.contains('is-just-saved')) return;
      const full =
        pathHint.dataset.fullPath ||
        (pathHint.title && !/click to copy/i.test(pathHint.title)
          ? pathHint.title.replace(/\s*[.—]\s*click to copy.*/i, '').trim()
          : '') ||
        (pathHint.textContent || '').trim() ||
        '~/.mac-stats/debug.log';
      const displayPath = pathHint.dataset.pathDisplay || pathHint.textContent || full;
      pathHint.dataset.pathDisplay = displayPath;
      const ok = await copyTextToClipboard(full);
      if (!ok) {
        alert('Could not copy log path.');
        return;
      }
      if (typeof flashSaveButton === 'function') {
        flashSaveButton(pathHint, { savedLabel: 'Copied', durationMs: 1600 });
      } else {
        pathHint.classList.add('is-just-saved');
        pathHint.textContent = 'Copied';
        setTimeout(() => {
          pathHint.classList.remove('is-just-saved');
          pathHint.textContent = pathHint.dataset.pathDisplay || displayPath;
        }, 1600);
      }
    };
    pathHint.addEventListener('click', copyLogsPath);
    pathHint.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        copyLogsPath(e);
      }
    });
  }

  if (refreshBtn) {
    if (!refreshBtn.dataset.idleLabel) {
      refreshBtn.dataset.idleLabel = refreshBtn.textContent || 'Refresh';
    }
    refreshBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (refreshBtn.disabled) return;
      refreshBtn.classList.remove('is-just-saved');
      if (refreshBtn._saveFlashTimer) {
        clearTimeout(refreshBtn._saveFlashTimer);
        refreshBtn._saveFlashTimer = null;
        refreshBtn._saveFlashOriginalLabel = null;
      }
      refreshBtn.disabled = true;
      refreshBtn.textContent = 'Refreshing…';
      try {
        await refreshLogsViewer(true);
        refreshBtn.disabled = false;
        refreshBtn.textContent = refreshBtn.dataset.idleLabel || 'Refresh';
        if (typeof flashSaveButton === 'function') {
          flashSaveButton(refreshBtn, { savedLabel: 'Refreshed', durationMs: 1600 });
        }
      } catch (err) {
        console.warn('[Logs] refresh failed', err);
        refreshBtn.disabled = false;
        refreshBtn.textContent = refreshBtn.dataset.idleLabel || 'Refresh';
      }
    });
  }
  if (openBtn) {
    if (!openBtn.dataset.idleLabel) {
      openBtn.dataset.idleLabel = openBtn.textContent || 'Open in editor';
    }
    openBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (openBtn.disabled || openBtn.classList.contains('is-just-saved')) return;
      const inv = getInvoke() || invoke;
      if (!inv) return;
      openBtn.classList.remove('is-just-saved');
      if (openBtn._saveFlashTimer) {
        clearTimeout(openBtn._saveFlashTimer);
        openBtn._saveFlashTimer = null;
        openBtn._saveFlashOriginalLabel = null;
      }
      openBtn.disabled = true;
      openBtn.textContent = 'Opening…';
      try {
        await inv('open_debug_log');
        openBtn.disabled = false;
        openBtn.textContent = openBtn.dataset.idleLabel || 'Open in editor';
        if (typeof flashSaveButton === 'function') {
          flashSaveButton(openBtn, { savedLabel: 'Opened', durationMs: 1600 });
        }
      } catch (err) {
        console.error('[Logs] open_debug_log failed:', err);
        openBtn.disabled = false;
        openBtn.textContent = openBtn.dataset.idleLabel || 'Open in editor';
      }
    });
  }
  if (autoCb) {
    autoCb.addEventListener('change', () => {
      if (autoCb.checked && !logsSectionCollapsed) startLogsAutoRefresh();
      else stopLogsAutoRefresh();
    });
  }
  }
}

function collapseSectionByIds(sectionSel, contentId, collapsedKey) {
  const content = contentId ? document.getElementById(contentId) : null;
  const section = sectionSel ? document.querySelector(sectionSel) : null;
  if (typeof setIconPaneVisibility === 'function') {
    setIconPaneVisibility(section, content, true, null);
  } else {
    if (content) {
      content.classList.add('collapsed');
      if (content.classList.contains('section-content-collapsible')) {
        content.style.display = 'none';
      }
    }
    if (section) {
      section.classList.add('collapsed');
      section.style.display = 'none';
    }
  }
  if (collapsedKey) setSectionCollapsed(collapsedKey, true);
}

/** Force-collapse heavy sections when Compact CPU window is enabled (does not run on disable). */
window.applyCpuWindowCompactLayout = function applyCpuWindowCompactLayout(compact) {
  if (!compact) return;
  collapseSectionByIds('.monitors-section', 'monitors-content', 'monitors_collapsed');
  collapseSectionByIds('.ollama-section', 'ollama-content', 'ollama_collapsed');
  collapseSectionByIds('.perplexity-section', 'perplexity-content', 'perplexity_collapsed');
  collapseSectionByIds('.logs-section', 'logs-content', 'logs_collapsed');
  collapseSectionByIds('.disk-cleanup-section', 'disk-cleanup-content', 'disk_cleanup_collapsed');
  diskCleanupCollapsed = true;
  if (typeof window.applyOpsCollapsed === 'function') {
    window.applyOpsCollapsed(true);
  } else {
    collapseSectionByIds('.agent-ops-section', 'agent-ops-content', null);
  }
  if (typeof window.hideDetailsProcessesSections === 'function') {
    window.hideDetailsProcessesSections();
  }
};

/** Apply Compact CPU window from localStorage only (no IPC). Open-path seed (#14). */
function applyCpuWindowCompactFromLocalStorage() {
  try {
    const raw = localStorage.getItem('cpu_window_compact');
    if (raw === null) return;
    const compact = raw === 'true';
    document.body.classList.toggle('cpu-window-compact', compact);
    if (compact) window.applyCpuWindowCompactLayout(true);
  } catch (_) {
    /* localStorage optional */
  }
}

/**
 * Compact layout: localStorage on open; backend sync waits for Settings Product
 * toggles (`get_cpu_window_compact`) so monitoring idle does not add IPC (#14).
 */
function initCpuWindowCompactPreference() {
  applyCpuWindowCompactFromLocalStorage();
}

window.__macStatsApplyCpuWindowCompactFromLocal =
  applyCpuWindowCompactFromLocalStorage;

/** CPU window header actions (Refresh · Settings). */
function getCpuHeaderActionsElement() {
  const refresh = document.getElementById('refresh-btn');
  if (refresh) {
    const actions = refresh.closest(
      '.apple-actions, .theme-actions, [class*="actions"]'
    );
    if (actions) return actions;
    const header = refresh.closest('header');
    if (header) return header;
  }
  return (
    document.querySelector(
      'header .apple-actions, header .theme-actions, header [class*="actions"]'
    ) || null
  );
}

/** Refresh · Settings in the CPU window header toolbar. */
function getCpuHeaderToolbarItems() {
  const actions = getCpuHeaderActionsElement();
  const ids = ['refresh-btn', 'settings-btn'];
  return ids
    .map((id) => document.getElementById(id))
    .filter((el) => {
      if (!el) return false;
      if (actions && !actions.contains(el)) return false;
      if (el.hidden || el.disabled) return false;
      if (el.getAttribute('aria-disabled') === 'true') return false;
      return (
        el.getClientRects().length > 0 ||
        el.offsetParent !== null ||
        (actions && actions.contains(el))
      );
    });
}

function refreshCpuHeaderToolbarRovingTabindex(preferred) {
  const items = getCpuHeaderToolbarItems();
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

function ensureCpuHeaderToolbarKbStyles() {
  if (document.getElementById('mac-stats-header-toolbar-kb-styles')) return;
  const style = document.createElement('style');
  style.id = 'mac-stats-header-toolbar-kb-styles';
  style.textContent = `
    /* Opaque type — glass alpha stays in Graphics and Media (#14). */
    .header-toolbar-kb-hint {
      display: none;
      margin: 2px 0 0;
      font-size: 11px;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
      opacity: 1;
      width: 100%;
      text-align: right;
    }
  `;
  document.head.appendChild(style);
}

/** How to move across Refresh and Settings. Settings-open still says Credentials. */
/* Design-review feature-cpu-metrics: Tab-first header tip (KISS; Logs / Disk Cleanup parity). */
const HEADER_TOOLBAR_KB_HINT =
  'Tab Refresh · Settings · ← → / h l · Home/End · edges jump to CPU ring (or Credentials) · or Top Processes / footer';

/** Theme HTML ships the hint under Refresh and Settings. Create it only on older shells. */
function ensureCpuHeaderToolbarKbHint() {
  ensureCpuHeaderToolbarKbStyles();
  const actions = getCpuHeaderActionsElement();
  if (!actions) return;
  let hint = document.getElementById('header-toolbar-kb-hint');
  if (!hint) {
    hint = actions.querySelector('.header-toolbar-kb-hint');
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'header-toolbar-kb-hint';
    hint.className = 'header-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = HEADER_TOOLBAR_KB_HINT;
    actions.appendChild(hint);
  }
  if (!hint.id) hint.id = 'header-toolbar-kb-hint';
  if (hint.parentElement !== actions) {
    actions.appendChild(hint);
  }
  const items = getCpuHeaderToolbarItems();
  hint.hidden = items.length < 2;
  hint.textContent = HEADER_TOOLBAR_KB_HINT;
}

function tryChainHeaderToRingGaugeFirst() {
  const chips = getRingGaugeChips();
  if (!chips.length) return false;
  refreshRingGaugeRovingTabindex(chips[0]);
  chips[0].focus();
  return true;
}

function tryChainRingGaugeToHeaderSettings() {
  const items = getCpuHeaderToolbarItems();
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshCpuHeaderToolbarRovingTabindex(target);
  target.focus();
  return true;
}

function tryChainRingGaugeToSparklineFirst() {
  const chips = getHistorySparklineChips();
  if (!chips.length) return false;
  refreshHistorySparklineRovingTabindex(chips[0]);
  chips[0].focus();
  return true;
}

/** Details first value ↑ → last ring gauge (temperature). */
function tryChainDetailsToRingGaugeLast() {
  if (!isDetailsSectionOpen()) return false;
  const chips = getRingGaugeChips();
  if (!chips.length) return false;
  const target = chips[chips.length - 1];
  refreshRingGaugeRovingTabindex(target);
  target.focus();
  return true;
}

/** Ring gauge first ↑ → last All · Hot filter chip when visible. */
function tryChainRingGaugeToRingsFilter() {
  const wrap = document.getElementById('rings-filter-chips');
  if (!wrap || !isFilterChipWrapVisible(wrap)) return false;
  const chips = getFilterChipButtons(wrap);
  if (!chips.length) return false;
  return focusFilterChipButton(chips[chips.length - 1]);
}

/** Ring gauge first ↑ or last ↓ → first Details value when Details is open. */
function tryChainRingGaugeToDetailsFirst() {
  if (!isDetailsSectionOpen()) return false;
  return focusDetailsGridFirst();
}

function tryChainSparklineToRingLast() {
  return tryChainSparklineToRingLastDirect();
}

function tryChainSparklineToPowerStripFirst() {
  const chips = getPowerStripChips();
  if (!chips.length) return false;
  const target = chips[0];
  refreshPowerStripRovingTabindex(target);
  target.focus();
  return true;
}

function tryChainPowerStripToSparklineLast() {
  const chips = getHistorySparklineChips();
  if (!chips.length) return false;
  const target = chips[chips.length - 1];
  refreshHistorySparklineRovingTabindex(target);
  target.focus();
  return true;
}

function tryChainPowerStripToIconLineFirst() {
  const items = getIconLineItems();
  if (!items.length) return false;
  const target = items[0];
  refreshIconLineRovingTabindex(target);
  target.focus();
  return true;
}

function tryChainIconLineToPowerStripLast() {
  const chips = getPowerStripChips();
  if (!chips.length) return false;
  const target = chips[chips.length - 1];
  refreshPowerStripRovingTabindex(target);
  target.focus();
  return true;
}

function tryChainIconLineToFilterChipFirst() {
  const target = getFirstFilterChipButton();
  if (target) return focusFilterChipButton(target);
  return tryChainIconLineToFooterFirst();
}

function tryChainFilterChipToIconLineLast() {
  const items = getIconLineItems();
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshIconLineRovingTabindex(target);
  target.focus();
  return true;
}

function tryChainFilterChipToFooterFirst() {
  const items = getFooterToolbarItems();
  if (!items.length) return false;
  const target = items[0];
  refreshFooterToolbarRovingTabindex(target);
  target.focus();
  return true;
}

function tryChainFooterToFilterChipLast() {
  if (tryChainFooterToSectionContentLast()) return true;
  const target = getLastFilterChipButton();
  if (target) return focusFilterChipButton(target);
  return tryChainFooterToIconLineLast();
}

function tryChainHeaderRefreshToFooterLast() {
  const items = getFooterToolbarItems();
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshFooterToolbarRovingTabindex(target);
  target.focus();
  return true;
}

function activateCpuHeaderToolbarItem(el) {
  if (!el || el.disabled) return;
  if (el.classList.contains('is-just-saved') || el.classList.contains('is-refreshing')) {
    return;
  }
  el.click();
}

/**
 * CPU window header toolbar keyboard — Refresh · Settings, then ←→ / h l / Home/End
 * (ring-gauge + footer wrap chain at ends).
 */
function ensureCpuHeaderToolbarKeyboard() {
  const actions = getCpuHeaderActionsElement();
  if (!actions) return;
  ensureCpuHeaderToolbarKbHint();
  const items = getCpuHeaderToolbarItems();
  for (const el of items) {
    if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
    if (!el.getAttribute('role')) el.setAttribute('role', 'button');
    if (el.id === 'refresh-btn' && !el.getAttribute('aria-label')) {
      el.setAttribute('aria-label', 'Refresh metrics');
    }
    if (el.id === 'settings-btn' && !el.getAttribute('aria-label')) {
      el.setAttribute('aria-label', 'Open settings');
    }
    if (el.dataset.headerToolbarKbWired !== '1') {
      el.dataset.headerToolbarKbWired = '1';
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        e.stopPropagation();
        activateCpuHeaderToolbarItem(el);
      });
    }
  }
  refreshCpuHeaderToolbarRovingTabindex();
  if (actions.dataset.headerToolbarKbWired === '1') return;
  actions.dataset.headerToolbarKbWired = '1';
  if (!actions.getAttribute('role')) actions.setAttribute('role', 'toolbar');
  if (!actions.getAttribute('aria-label')) {
    actions.setAttribute('aria-label', 'Window actions');
  }
  actions.addEventListener(
    'click',
    (e) => {
      const toolbarItems = getCpuHeaderToolbarItems();
      if (!toolbarItems.length) return;
      let node = e.target;
      while (node && node !== actions) {
        if (toolbarItems.includes(node)) {
          refreshCpuHeaderToolbarRovingTabindex(node);
          node.focus();
          return;
        }
        node = node.parentElement;
      }
    },
    true
  );
  actions.addEventListener(
    'keydown',
    (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const toolbarItems = getCpuHeaderToolbarItems();
      if (!toolbarItems.length) return;
      const active = document.activeElement;
      if (active !== actions && !actions.contains(active)) return;
      let idx = toolbarItems.indexOf(active);
      if (idx < 0) {
        const seed = toolbarItems[0];
        refreshCpuHeaderToolbarRovingTabindex(seed);
        seed.focus();
        idx = toolbarItems.indexOf(document.activeElement);
        if (idx < 0) return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        activateCpuHeaderToolbarItem(toolbarItems[idx]);
        return;
      }
      const forward =
        e.key === 'ArrowRight' ||
        e.key === 'l' ||
        e.key === 'ArrowDown' ||
        e.key === 'j';
      const back =
        e.key === 'ArrowLeft' ||
        e.key === 'h' ||
        e.key === 'ArrowUp' ||
        e.key === 'k';
      let next = -1;
      if (forward) {
        if (idx === toolbarItems.length - 1) {
          if (
            typeof window.tryChainCpuHeaderToSettingsModalCredentials ===
              'function' &&
            window.tryChainCpuHeaderToSettingsModalCredentials()
          ) {
            e.preventDefault();
            e.stopPropagation();
          } else if (
            typeof window.tryChainCpuHeaderToSettingsModalAppearance ===
              'function' &&
            window.tryChainCpuHeaderToSettingsModalAppearance()
          ) {
            e.preventDefault();
            e.stopPropagation();
          } else if (tryChainHeaderToRingGaugeFirst()) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        next = idx + 1;
      } else if (back) {
        if (idx === 0) {
          if (tryChainCpuHeaderRefreshToProcessesFilter()) {
            e.preventDefault();
            e.stopPropagation();
          } else if (tryChainHeaderRefreshToFooterLast()) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        next = idx - 1;
      } else if (e.key === 'Home') {
        next = 0;
      } else if (e.key === 'End') {
        next = toolbarItems.length - 1;
      } else {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (next === idx) return;
      refreshCpuHeaderToolbarRovingTabindex(toolbarItems[next]);
      toolbarItems[next].focus();
    },
    true
  );
  actions.addEventListener('focusin', (e) => {
    const toolbarItems = getCpuHeaderToolbarItems();
    if (toolbarItems.includes(e.target)) {
      refreshCpuHeaderToolbarRovingTabindex(e.target);
      ensureCpuHeaderToolbarKbHint();
    }
  });
}

window.refreshCpuHeaderToolbarRovingTabindex = refreshCpuHeaderToolbarRovingTabindex;
window.tryChainFocusFooterVersion = tryChainFocusFooterVersion;
window.isProcessDetailsModalOpen = isProcessDetailsModalOpen;
window.tryChainFooterVersionToForceQuitLast = tryChainFooterVersionToForceQuitLast;
window.isOllamaSettingsPopoverOpen = isOllamaSettingsPopoverOpen;

/** CPU window footer (version + GitHub). */
function getCpuFooterElement() {
  return (
    document.querySelector(
      'main footer.apple-footer, main footer.theme-footer, main footer[class*="footer"]'
    ) || document.getElementById('github-link')?.closest('footer') ||
    null
  );
}

/** Version chip + GitHub link in the footer toolbar. */
function getFooterToolbarItems() {
  const footer = getCpuFooterElement();
  if (!footer) return [];
  const version = footer.querySelector(
    '.app-version, .theme-version, .arch-version'
  );
  const github = footer.querySelector('#github-link') || document.getElementById('github-link');
  return [version, github].filter((el) => {
    if (!el || !footer.contains(el)) return false;
    if (el.hidden || el.disabled) return false;
    if (el.getAttribute('aria-disabled') === 'true') return false;
    return (
      el.getClientRects().length > 0 ||
      el.offsetParent !== null ||
      footer.contains(el)
    );
  });
}

function refreshFooterToolbarRovingTabindex(preferred) {
  const items = getFooterToolbarItems();
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  const current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
}

function ensureFooterToolbarKbStyles() {
  if (document.getElementById('mac-stats-footer-toolbar-kb-styles')) return;
  const style = document.createElement('style');
  style.id = 'mac-stats-footer-toolbar-kb-styles';
  style.textContent = `
    /* Opaque type — glass alpha stays in Graphics and Media (#14). */
    .footer-toolbar-kb-hint {
      display: none;
      margin: 4px 0 0;
      font-size: 11px;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
      opacity: 1;
      width: 100%;
      text-align: center;
    }
    footer[role="toolbar"] .app-version[tabindex],
    footer[role="toolbar"] .theme-version[tabindex],
    footer[role="toolbar"] .arch-version[tabindex] {
      outline: none;
    }
  `;
  document.head.appendChild(style);
}

/** Closed window: version opens the changelog. Open panels replace this line. */
/* Design-review feature-cpu-metrics: Tab-first footer tip (KISS; header / Logs parity). */
const FOOTER_TOOLBAR_KB_HINT_CLOSED =
  'Tab version · GitHub · ← → / h l · Home/End · version opens changelog · edges jump to section icons or list';

/** Theme HTML ships the hint under the version chip and GitHub link. Create it only on older shells. */
function ensureFooterToolbarKbHint() {
  ensureFooterToolbarKbStyles();
  const footer = getCpuFooterElement();
  if (!footer) return;
  let hint = document.getElementById('footer-toolbar-kb-hint');
  if (!hint) {
    hint = footer.querySelector('.footer-toolbar-kb-hint');
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'footer-toolbar-kb-hint';
    hint.className = 'footer-toolbar-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = FOOTER_TOOLBAR_KB_HINT_CLOSED;
    footer.appendChild(hint);
  }
  if (!hint.id) hint.id = 'footer-toolbar-kb-hint';
  if (hint.parentElement !== footer) {
    footer.appendChild(hint);
  }
  const items = getFooterToolbarItems();
  hint.hidden = items.length < 2;
  const changelogOpen =
    typeof window.isChangelogModalOpen === "function" &&
    window.isChangelogModalOpen();
  const ollamaSettingsOpen = isOllamaSettingsPopoverOpen();
  const settingsOpen =
    typeof window.isSettingsModalOpen === "function" &&
    window.isSettingsModalOpen();
  const processDetailsOpen = isProcessDetailsModalOpen();
  hint.textContent = changelogOpen
    ? 'Tab version · GitHub · ← → / h l · Home/End · version ← → changelog · edges jump to section icons'
    : ollamaSettingsOpen
      ? 'Tab version · GitHub · ← → / h l · Home/End · version ← → Ollama Save · edges jump to section icons'
      : settingsOpen
        ? 'Tab version · GitHub · ← → / h l · Home/End · version ← → Perplexity Clear (or Discord logs) · edges jump to section icons'
        : processDetailsOpen
          ? 'Tab version · GitHub · ← → / h l · Home/End · version ← → Force Quit · edges jump to section icons'
          : FOOTER_TOOLBAR_KB_HINT_CLOSED;
}

function tryChainFooterToIconLineFirst() {
  const items = getIconLineItems();
  if (!items.length) return false;
  const target = items[0];
  refreshIconLineRovingTabindex(target);
  target.focus();
  return true;
}

function tryChainFooterToIconLineLast() {
  const items = getIconLineItems();
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshIconLineRovingTabindex(target);
  target.focus();
  return true;
}

function tryChainIconLineToFooterFirst() {
  const items = getFooterToolbarItems();
  if (!items.length) return false;
  const target = items[0];
  refreshFooterToolbarRovingTabindex(target);
  target.focus();
  return true;
}

function tryChainIconLineToFooterLast() {
  const items = getFooterToolbarItems();
  if (!items.length) return false;
  const target = items[items.length - 1];
  refreshFooterToolbarRovingTabindex(target);
  target.focus();
  return true;
}

/** Footer version chip (first footer item). */
function tryChainFocusFooterVersion() {
  const items = getFooterToolbarItems();
  if (!items.length) return false;
  const target = items[0];
  refreshFooterToolbarRovingTabindex(target);
  target.focus();
  return true;
}

function tryChainFooterVersionToChangelogWhenOpen() {
  if (
    typeof window.isChangelogModalOpen === "function" &&
    window.isChangelogModalOpen() &&
    typeof window.tryChainFooterVersionToChangelogBodyLast === "function"
  ) {
    return window.tryChainFooterVersionToChangelogBodyLast();
  }
  if (
    typeof tryChainFooterVersionToMonitorAddFormSaveLast === 'function' &&
    tryChainFooterVersionToMonitorAddFormSaveLast()
  ) {
    return true;
  }
  if (tryChainFooterVersionToOllamaSettingsSaveLast()) {
    return true;
  }
  if (
    typeof window.tryChainFooterVersionToPerplexitySettingsClearLast ===
      "function" &&
    window.tryChainFooterVersionToPerplexitySettingsClearLast()
  ) {
    return true;
  }
  if (
    typeof window.tryChainFooterVersionToDiscordSettingsViewLogsLast ===
      "function" &&
    window.tryChainFooterVersionToDiscordSettingsViewLogsLast()
  ) {
    return true;
  }
  if (
    typeof window.tryChainFooterVersionToDiscordViewLogsLast === "function" &&
    window.tryChainFooterVersionToDiscordViewLogsLast()
  ) {
    return true;
  }
  if (tryChainFooterVersionToForceQuitLast()) {
    return true;
  }
  return false;
}

function activateFooterToolbarItem(el) {
  if (!el) return;
  if (
    el.classList.contains('app-version') ||
    el.classList.contains('theme-version') ||
    el.classList.contains('arch-version')
  ) {
    if (el.classList.contains('is-just-saved')) return;
    el.click();
    return;
  }
  if (el.id === 'github-link') {
    el.click();
  }
}

/**
 * Footer toolbar keyboard — version · GitHub, then ←→ / h l / Home/End
 * (icon-line wrap chain at ends).
 */
function ensureFooterToolbarKeyboard() {
  const footer = getCpuFooterElement();
  if (!footer) return;
  ensureFooterToolbarKbHint();
  const version = footer.querySelector(
    '.app-version, .theme-version, .arch-version'
  );
  if (version) {
    if (!version.hasAttribute('tabindex')) version.tabIndex = 0;
    if (!version.getAttribute('role')) version.setAttribute('role', 'button');
    if (!version.getAttribute('aria-label')) {
      version.setAttribute('aria-label', 'App version. Open changelog');
    }
    if (version.dataset.footerVersionKbWired !== '1') {
      version.dataset.footerVersionKbWired = '1';
      version.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        e.stopPropagation();
        activateFooterToolbarItem(version);
      });
    }
  }
  refreshFooterToolbarRovingTabindex();
  if (footer.dataset.footerToolbarKbWired === '1') return;
  footer.dataset.footerToolbarKbWired = '1';
  if (!footer.getAttribute('role')) footer.setAttribute('role', 'toolbar');
  if (!footer.getAttribute('aria-label')) {
    footer.setAttribute('aria-label', 'Footer');
  }
  footer.addEventListener(
    'click',
    (e) => {
      const items = getFooterToolbarItems();
      if (!items.length) return;
      let node = e.target;
      while (node && node !== footer) {
        if (items.includes(node)) {
          refreshFooterToolbarRovingTabindex(node);
          node.focus();
          return;
        }
        node = node.parentElement;
      }
    },
    true
  );
  footer.addEventListener(
    'keydown',
    (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const items = getFooterToolbarItems();
      if (!items.length) return;
      const active = document.activeElement;
      if (active !== footer && !footer.contains(active)) return;
      let idx = items.indexOf(active);
      if (idx < 0) {
        const seed = items[0];
        refreshFooterToolbarRovingTabindex(seed);
        seed.focus();
        idx = items.indexOf(document.activeElement);
        if (idx < 0) return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        activateFooterToolbarItem(items[idx]);
        return;
      }
      const forward =
        e.key === 'ArrowRight' ||
        e.key === 'l' ||
        e.key === 'ArrowDown' ||
        e.key === 'j';
      const back =
        e.key === 'ArrowLeft' ||
        e.key === 'h' ||
        e.key === 'ArrowUp' ||
        e.key === 'k';
      let next = -1;
      if (forward) {
        if (idx === items.length - 1) {
          if (tryChainFooterToIconLineFirst()) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        next = idx + 1;
      } else if (back) {
        if (idx === 0) {
          if (tryChainFooterVersionToChangelogWhenOpen()) {
            e.preventDefault();
            e.stopPropagation();
          } else if (tryChainFooterToFilterChipLast()) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        next = idx - 1;
      } else if (e.key === 'Home') {
        next = 0;
      } else if (e.key === 'End') {
        next = items.length - 1;
      } else {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (next === idx) return;
      refreshFooterToolbarRovingTabindex(items[next]);
      items[next].focus();
    },
    true
  );
  footer.addEventListener('focusin', (e) => {
    const items = getFooterToolbarItems();
    if (items.includes(e.target)) {
      refreshFooterToolbarRovingTabindex(e.target);
      ensureFooterToolbarKbHint();
    }
  });
}

/** Visible, interactive icon-line buttons (skips AI-off / hidden). */
function getIconLineItems() {
  const line = document.getElementById('icon-line');
  if (!line) return [];
  return Array.from(line.querySelectorAll('button.icon-line-item')).filter((el) => {
    if (!el || el.hidden || el.disabled) return false;
    if (el.style.display === 'none') return false;
    if ((el.style.pointerEvents || '').toLowerCase() === 'none') return false;
    try {
      if (window.getComputedStyle(el).pointerEvents === 'none') return false;
    } catch (_) {
      /* ignore */
    }
    return el.getClientRects().length > 0 || el.offsetParent !== null;
  });
}

/** One Tab stop on the icon line; arrows move focus (power-strip parity). */
function refreshIconLineRovingTabindex(preferred) {
  const items = getIconLineItems();
  if (!items.length) return;
  const focused = items.find((el) => el === document.activeElement);
  let current =
    (preferred && items.includes(preferred) && preferred) ||
    focused ||
    items.find((el) => el.tabIndex === 0) ||
    items[0];
  if (focused && !items.includes(focused)) {
    current = items[0];
  }
  for (const el of items) {
    el.tabIndex = el === current ? 0 : -1;
  }
  // Demote any leftover buttons that are currently non-interactive.
  const line = document.getElementById('icon-line');
  if (line) {
    line.querySelectorAll('button.icon-line-item').forEach((el) => {
      if (!items.includes(el)) el.tabIndex = -1;
    });
  }
}
window.refreshIconLineRovingTabindex = refreshIconLineRovingTabindex;

function ensureIconLineKbStyles() {
  if (document.getElementById('mac-stats-icon-line-kb-styles')) return;
  const style = document.createElement('style');
  style.id = 'mac-stats-icon-line-kb-styles';
  style.textContent = `
    /* Opaque type — glass alpha stays in Graphics and Media (#14). */
    .icon-line-kb-hint {
      display: none;
      margin: 2px 0 0;
      font-size: 11px;
      /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
      color: color-mix(in srgb, #0c0c10 63%, #ffffff);
      opacity: 1;
      width: 100%;
      flex-basis: 100%;
      text-align: center;
    }
  `;
  document.head.appendChild(style);
}

/** Theme HTML ships the hint under the section icons. Create it only on older shells. */
function ensureIconLineKbHint() {
  ensureIconLineKbStyles();
  const line = document.getElementById('icon-line');
  if (!line) return;
  let hint = document.getElementById('icon-line-kb-hint');
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'icon-line-kb-hint';
    hint.className = 'icon-line-kb-hint';
    hint.setAttribute('aria-hidden', 'true');
    line.appendChild(hint);
  }
  if (hint.parentElement !== line) {
    line.appendChild(hint);
  }
  /* Design-review feature-cpu-metrics: shorter, warmer icon-line tip (KISS; rings parity). */
  hint.textContent =
    'Tab an icon · ← → / h l · Home/End · Enter / Space opens · ↓ into the section · edges jump to power strip or filter chips';
}

/**
 * Icon-line toolbar keyboard — click or Tab to an icon, then ←→ / h l / Home/End.
 */
function ensureIconLineKeyboard() {
  const line = document.getElementById('icon-line');
  if (!line) return;
  ensureIconLineKbHint();
  if (line.dataset.iconLineChainKbWired !== '1') {
    line.dataset.iconLineChainKbWired = '1';
    line.addEventListener(
      'keydown',
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const items = getIconLineItems();
        if (!items.length) return;
        const idx = items.indexOf(document.activeElement);
        if (idx < 0) return;
        const forward =
          e.key === 'ArrowRight' ||
          e.key === 'l' ||
          e.key === 'ArrowDown' ||
          e.key === 'j';
        const back =
          e.key === 'ArrowLeft' ||
          e.key === 'h' ||
          e.key === 'ArrowUp' ||
          e.key === 'k';
        const down = e.key === 'ArrowDown' || e.key === 'j';
        const ollamaIcon = document.getElementById('icon-ollama');
        const perplexityIcon = document.getElementById('icon-perplexity');
        const logsIcon = document.getElementById('icon-logs');
        const monitorsIcon = document.getElementById('icon-monitors');
        const diskIcon = document.getElementById('icon-disk-cleanup');
        const agentOpsIcon = document.getElementById('icon-agent-ops');
        const discordIcon = document.getElementById('icon-discord');
        if (
          down &&
          ollamaIcon &&
          document.activeElement === ollamaIcon &&
          (tryChainIconOllamaToSettingsFirst() || tryChainIconOllamaToSectionFirst())
        ) {
          e.preventDefault();
          e.stopPropagation();
        } else if (
          down &&
          perplexityIcon &&
          document.activeElement === perplexityIcon &&
          (tryChainIconPerplexityToSettingsFirst() ||
            tryChainIconPerplexityToSectionFirst())
        ) {
          e.preventDefault();
          e.stopPropagation();
        } else if (
          down &&
          logsIcon &&
          document.activeElement === logsIcon &&
          tryChainIconLogsToToolbarFirst()
        ) {
          e.preventDefault();
          e.stopPropagation();
        } else if (
          down &&
          monitorsIcon &&
          document.activeElement === monitorsIcon &&
          tryChainIconMonitorsToSectionFirst()
        ) {
          e.preventDefault();
          e.stopPropagation();
        } else if (
          down &&
          diskIcon &&
          document.activeElement === diskIcon &&
          tryChainIconDiskCleanupToSectionFirst()
        ) {
          e.preventDefault();
          e.stopPropagation();
        } else if (
          down &&
          discordIcon &&
          document.activeElement === discordIcon &&
          typeof window.tryChainIconDiscordToSettingsFirst === 'function' &&
          window.tryChainIconDiscordToSettingsFirst()
        ) {
          e.preventDefault();
          e.stopPropagation();
        } else if (
          down &&
          agentOpsIcon &&
          document.activeElement === agentOpsIcon &&
          typeof window.tryChainIconAgentOpsToSectionFirst === 'function' &&
          window.tryChainIconAgentOpsToSectionFirst()
        ) {
          e.preventDefault();
          e.stopPropagation();
        } else if (forward && idx === items.length - 1) {
          if (tryChainIconLineToFilterChipFirst()) {
            e.preventDefault();
            e.stopPropagation();
          }
        } else if (back && idx === 0) {
          if (tryChainIconLineToPowerStripLast()) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      },
      true
    );
  }
  wireToolbarKeyboard(
    line,
    () => getIconLineItems(),
    (preferred) => refreshIconLineRovingTabindex(preferred),
    null
  );
  if (!line.getAttribute('aria-label')) {
    line.setAttribute('aria-label', 'Section shortcuts');
  }
  line.dataset.iconLineKbWired = '1';
}

/** Sync icon-line highlights from persisted section open/closed state. */
function syncIconLineFromSavedSections() {
  const pairs = [
    ['icon-monitors', 'monitors_collapsed'],
    ['icon-ollama', 'ollama_collapsed'],
    ['icon-perplexity', 'perplexity_collapsed'],
    ['icon-logs', 'logs_collapsed'],
    ['icon-disk-cleanup', 'disk_cleanup_collapsed'],
    ['icon-agent-ops', 'agent_ops_collapsed'],
  ];
  for (const [iconId, key] of pairs) {
    syncSectionIcon(iconId, !getSectionCollapsed(key));
  }
}

function initIconLine() {
  const monitorsIcon = document.getElementById('icon-monitors');
  const ollamaIcon = document.getElementById('icon-ollama');
  const perplexityIcon = document.getElementById('icon-perplexity');
  
  // Monitors icon click - toggle the External / Monitors section
  if (monitorsIcon) {
    monitorsIcon.addEventListener('click', (e) => {
      e.stopPropagation();
      const monitorsHeader = document.getElementById('monitors-header');
      if (monitorsHeader) {
        monitorsHeader.click();
      }
    });
  }
  
  // Ollama icon click - toggle the AI Chat section (or enable AI when gated off)
  if (ollamaIcon) {
    ollamaIcon.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (ollamaIcon.dataset.aiGated === '1') {
        const enabled =
          typeof window.tryEnableAiFromGatedIcon === 'function'
            ? await window.tryEnableAiFromGatedIcon()
            : false;
        if (!enabled) return;
      }
      const ollamaHeader = document.getElementById('ollama-header');
      if (ollamaHeader) {
        ollamaHeader.click();
      }
    });
  }
  
  // Perplexity icon click - toggle the Perplexity Search section
  if (perplexityIcon) {
    perplexityIcon.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (perplexityIcon.dataset.aiGated === '1') {
        const enabled =
          typeof window.tryEnableAiFromGatedIcon === 'function'
            ? await window.tryEnableAiFromGatedIcon()
            : false;
        if (!enabled) return;
      }
      const perplexityHeader = document.getElementById('perplexity-header');
      if (perplexityHeader) {
        perplexityHeader.click();
      }
    });
  }

  const logsIcon = document.getElementById('icon-logs');
  if (logsIcon) {
    logsIcon.addEventListener('click', (e) => {
      e.stopPropagation();
      const logsHeader = document.getElementById('logs-header');
      if (logsHeader) {
        logsHeader.click();
      }
    });
  }

  const diskIcon = document.getElementById('icon-disk-cleanup');
  if (diskIcon) {
    diskIcon.addEventListener('click', (e) => {
      e.stopPropagation();
      const diskHeader = document.getElementById('disk-cleanup-header');
      if (diskHeader) {
        diskHeader.click();
      }
    });
  }

  // Agent Ops icon is wired exclusively in agent-ops.js (avoid double-toggle).

  initDiscordIconStatus();
  ensureCpuHeaderToolbarKeyboard();
  ensureIconLineKeyboard();
  ensureFooterToolbarKeyboard();
}


/** True after the open-window history seed finishes (success or give-up). */
let sparklineHistoryReady = false;
/** Last successful (or exhausted) sparkline seed — skip reseed on rapid focus (#14). */
let lastSparklineSeedMs = 0;

/** How many sparkline samples to pull from ~/.mac-stats/history.json on open. */
const SPARKLINE_SEED_POINTS = 60;

/**
 * Warm ring gauges from the newest history point so Freq / Temp are not
 * "None yet" while the first live SMC / IOReport sample is still in flight.
 */
function applyHistoryPointToGauges(point) {
  if (!point || typeof point !== 'object') return;
  const temp =
    typeof point.temperature === 'number' &&
    Number.isFinite(point.temperature) &&
    point.temperature > 0
      ? point.temperature
      : 0;
  const freq =
    typeof point.frequency === 'number' &&
    Number.isFinite(point.frequency) &&
    point.frequency > 0
      ? point.frequency
      : 0;
  const cpu =
    typeof point.cpu === 'number' && Number.isFinite(point.cpu) ? point.cpu : 0;
  const gpu =
    typeof point.gpu === 'number' && Number.isFinite(point.gpu)
      ? Math.max(0, point.gpu)
      : 0;
  const ram =
    typeof point.ram === 'number' && Number.isFinite(point.ram)
      ? Math.max(0, point.ram)
      : 0;

  if (temp > 0) previousValues.temperature = temp;
  if (freq > 0) previousValues.frequency = freq;
  if (cpu > 0) previousValues.usage = cpu;
  if (gpu > 0) previousValues.gpuUsage = gpu;
  if (ram > 0) previousValues.ramUsage = ram;

  scheduleDOMUpdate(() => {
    const tempEl = document.getElementById('temperature-value');
    const tempSub = document.getElementById('temperature-subtext');
    if (temp > 0 && tempEl) {
      const n = `${Math.round(temp)}`;
      tempEl.innerHTML = `${n}<span class="metric-unit">°C</span>`;
      if (tempSub) tempSub.textContent = `${n}°C`;
      if (typeof updateRingGauge === 'function') {
        updateRingGauge(
          'temperature-ring-progress',
          Math.min(100, temp),
          'temperature'
        );
      }
    }
    const freqEl = document.getElementById('frequency-value');
    const freqSub = document.getElementById('frequency-subtext');
    if (freq > 0 && freqEl) {
      const n = freq.toFixed(2);
      freqEl.innerHTML = `${n}<span class="metric-unit">GHz</span>`;
      if (freqSub && (!freqSub.textContent || freqSub.textContent === 'None yet')) {
        freqSub.textContent = `${n} GHz`;
      }
      if (typeof updateRingGauge === 'function') {
        updateRingGauge(
          'frequency-ring-progress',
          Math.min(100, (freq / 5.0) * 100),
          'frequency'
        );
      }
    }
    const cpuEl = document.getElementById('cpu-usage-value');
    if (cpu > 0 && cpuEl) {
      const n = `${Math.round(cpu)}`;
      cpuEl.innerHTML = `${n}<span class="metric-unit">%</span>`;
      if (typeof updateRingGauge === 'function') {
        updateRingGauge('cpu-usage-ring-progress', Math.min(100, cpu), 'usage');
      }
    }
    const gpuEl = document.getElementById('gpu-usage-value');
    if (gpu > 0 && gpuEl) {
      const n = `${Math.round(gpu)}`;
      gpuEl.innerHTML = `${n}<span class="metric-unit">%</span>`;
      if (typeof updateRingGauge === 'function') {
        updateRingGauge('gpu-usage-ring-progress', Math.min(100, gpu), 'gpu');
      }
    }
    const ramEl = document.getElementById('ram-usage-value');
    const ramSub = document.getElementById('ram-usage-subtext');
    if (ram > 0 && ramEl) {
      const n = `${Math.round(ram)}`;
      ramEl.innerHTML = `${n}<span class="metric-unit">%</span>`;
      if (ramSub && (!ramSub.textContent || ramSub.textContent === 'None yet')) {
        ramSub.textContent = `${n}%`;
      }
      if (typeof updateRingGauge === 'function') {
        updateRingGauge('ram-usage-ring-progress', Math.min(100, ram), 'ram');
      }
    }
  });
}

/** Paint sparklines from backend history (menu-bar samples) so charts are not empty on open. */
async function seedThemeHistoryFromBackend() {
  ensureGpuHistoryChart();
  ensureRamHistoryChart();
  const inv = getInvoke() || (typeof invoke !== 'undefined' ? invoke : null);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let attempt = 0; attempt < 8; attempt++) {
    // Blur mid-seed: stop retry IPC so parked WebView stays quiet (#14).
    if (windowWorkPaused()) return false;
    const canSeed =
      typeof window.themeHistory?.seedFromPoints === 'function' ||
      typeof window.posterCharts?.seedFromPoints === 'function';
    if (!inv || !canSeed) {
      await sleep(200);
      continue;
    }
    try {
      // Tauri 2 command args are camelCase. Snake_case never reached Rust, so
      // the charts stayed empty and grew from the right on every open.
      // Pull a full sparkline width from disk-backed history (~/.mac-stats/history.json).
      const result = await inv('get_metrics_history', {
        timeRangeSeconds: 600,
        maxDisplayPoints: SPARKLINE_SEED_POINTS,
      });
      // Alt-tab during history IPC: do not wake sparkline/poster paint (#14).
      if (windowWorkPaused()) return false;
      if (result?.points?.length) {
        if (typeof window.themeHistory?.seedFromPoints === 'function') {
          window.themeHistory.seedFromPoints(result.points);
        }
        if (typeof window.posterCharts?.seedFromPoints === 'function') {
          window.posterCharts.seedFromPoints(result.points);
        }
        // Newest sample first for gauges (points are oldest→newest).
        applyHistoryPointToGauges(result.points[result.points.length - 1]);
        sparklineHistoryReady = true;
        lastSparklineSeedMs = Date.now();
        return true;
      }
    } catch (err) {
      console.debug('sparkline history seed', err);
    }
    await sleep(300);
  }
  sparklineHistoryReady = true;
  lastSparklineSeedMs = Date.now();
  return false;
}
window.seedThemeHistoryFromBackend = seedThemeHistoryFromBackend;

/**
 * Settings Save/Clear + status APIs. Monitoring idle used to wire every
 * credential pane; Settings is closed on the common path (#14).
 */
function ensureSettingsCredentialWiring() {
  if (window.__macStatsSettingsCredentialWired) return;
  window.__macStatsSettingsCredentialWired = true;
  initBraveSettings();
  initRedmineSettings();
  initMastodonSettings();
  initMcpSettings();
  initBrowserSettings();
  initCursorAgentSettings();
  initTelegramSettings();
  initSlackSettings();
  initSignalSettings();
}
window.__macStatsEnsureSettingsCredentialWiring = ensureSettingsCredentialWiring;

// Initialize monitoring features when DOM is ready
function initMonitoringFeatures() {
  if (window.__macStatsMonitoringFeaturesStarted) return;
  window.__macStatsMonitoringFeaturesStarted = true;
  // Section collapse: localStorage only (no get_cpu_window_ui_state, #14).
  // Persist still writes config.json on toggle. Do not await IPC before wiring.
  if (!cpuUiSectionsCache) {
    cpuUiSectionsCache = seedCpuUiSectionsFromLocalStorage();
  }
  // Collapsed Top Processes: skip get_pinned_process_names (expand hydrates) (#14).
  initIconLine();
  syncIconLineFromSavedSections();
  initCollapsibleSections();
  initMonitorsSection();
  initPerplexitySection();
  // Settings credential Save/Clear wiring waits for Settings open (#14).
  initLogsSection();
  initDiskCleanupSection();
  initOllamaSection();
  // History time-range dropdown removed (#28) — sparklines stay live-aligned under gauges.
  // Ollama module init (`initializeOllama`) owns configure_ollama — do not
  // stack a second autoConfigure here on monitoring idle (#14).
  // Compact: localStorage only here; Settings Product path syncs backend (#14).
  initCpuWindowCompactPreference();
}

function cpuWindowOpenSectionToken() {
  try {
    const raw = new URLSearchParams(window.location.search).get("open");
    const t = String(raw || "").trim();
    if (t && /^[A-Za-z0-9_-]+$/.test(t)) return t;
  } catch (_) {
    /* ignore */
  }
  return "";
}

function startMonitoringFeaturesNow() {
  if (window.__macStatsMonitoringFeaturesStarted) return;
  if (windowOccluded() || windowPollsPaused) {
    window.__macStatsMonitoringFeaturesScheduled = false;
    return;
  }
  window.__macStatsMonitoringFeaturesArmed = true;
  window.__macStatsMonitoringFeaturesScheduled = true;
  initMonitoringFeatures();
  if (typeof window.__macStatsStartAgentOpsNow === "function") {
    window.__macStatsStartAgentOpsNow();
  }
}

function wireMonitoringFeaturesOnIntentOnce() {
  if (window.__macStatsMonitoringIntentWired) return;
  window.__macStatsMonitoringIntentWired = true;
  const sel = [
    "#icon-line",
    ".icon-line",
    "[id^='icon-']",
    "#details-header",
    "#processes-header",
    "#details-section",
    "#processes-section",
    "#cpu-usage-card",
    "#monitors-header",
    ".monitors-section",
    "#ollama-header",
    ".ollama-section",
    "#perplexity-header",
    ".perplexity-section",
    "#logs-header",
    ".logs-section",
    "#disk-cleanup-header",
    ".disk-cleanup-section",
    "#agent-ops-header",
    ".agent-ops-section",
    "#ops-health-row",
    ".history-section",
    "#history-section",
    ".history-charts",
  ].join(",");
  const kick = (e) => {
    if (window.__macStatsMonitoringFeaturesStarted) return;
    const t = e.target;
    if (!t || typeof t.closest !== "function") return;
    if (!t.closest(sel)) return;
    startMonitoringFeaturesNow();
  };
  document.addEventListener("pointerdown", kick, true);
  document.addEventListener("keydown", kick, true);
  document.addEventListener("focusin", kick, true);
}

/**
 * Heavy section wiring (monitors, chat, logs, Agent Ops, …).
 * requestIdleCallback timeouts fire as soon as the thread is idle, so a
 * deferred open-path schedule still stacked this work with first gauges (#14).
 * Capture `?open=` hydrates now. Saved-expanded panes hydrate now (#24).
 * Common all-collapsed path waits for section intent.
 */
function scheduleMonitoringFeaturesOnce() {
  if (
    window.__macStatsMonitoringFeaturesScheduled ||
    window.__macStatsMonitoringFeaturesArmed
  ) {
    return;
  }
  // Match HTML collapse from localStorage before deciding intent vs now (#24).
  applyIconPaneVisibilityFromLocalEarly();
  if (cpuWindowOpenSectionToken()) {
    startMonitoringFeaturesNow();
    return;
  }
  // Left open last session: replace empty first-paint shells (e.g. Monitors) (#24).
  if (anySavedIconPaneExpanded()) {
    startMonitoringFeaturesNow();
    return;
  }
  wireMonitoringFeaturesOnIntentOnce();
}

// Do not arm monitoring on DOMContentLoaded — capture URL or section intent (#14).
window.__macStatsScheduleMonitoringFeatures = scheduleMonitoringFeaturesOnce;
window.__macStatsStartCpuWindowVersionOnce = startCpuWindowVersionOnce;

// Battery/power is now updated directly in the refresh() function
// No need for wrapper since refresh() already calls get_cpu_details

// OPTIMIZATION Phase 2: Cleanup on window unload
window.addEventListener('beforeunload', () => {
  ringAnimations.clear();  // Clear animation state map
  pendingDOMUpdates = [];  // Clear pending updates
  if (refreshInterval) {
    clearInterval(refreshInterval);
  }
  if (processDetailsRefreshInterval) {
    clearInterval(processDetailsRefreshInterval);
    processDetailsRefreshInterval = null;
  }
  if (monitorsUpdateInterval) {
    clearInterval(monitorsUpdateInterval);
    monitorsUpdateInterval = null;
  }
  console.log('Cleaned up animation state on window close');
});


