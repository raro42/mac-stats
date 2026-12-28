// Shared UI wiring for CPU window
// - Handles settings modal open/close
// - Handles theme selection + persistence
// - Triggers refresh via window.refreshData if available
//
// Theme-specific visuals live in each theme's cpu.html/cpu.css.

(function () {
  // Helper function to get Tauri invoke (same as in cpu.js)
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

  /** Shared #14 park gate (cpu.js) — fall back to document.hidden. */
  function uiWorkPaused() {
    try {
      if (typeof window.__macStatsWindowWorkPaused === "function") {
        return !!window.__macStatsWindowWorkPaused();
      }
    } catch (_) {
      /* ignore */
    }
    return typeof document !== "undefined" && !!document.hidden;
  }

  /** localStorage key for AI agent gate (open path skips get_ai_agent_enabled, #14). */
  const AI_AGENT_ENABLED_LS_KEY = "ai_agent_enabled";

  function persistAiAgentEnabledLocal(enabled) {
    try {
      localStorage.setItem(
        AI_AGENT_ENABLED_LS_KEY,
        enabled ? "true" : "false"
      );
    } catch (_) {
      /* localStorage optional */
    }
  }

  /** null = unset (leave HTML default); else boolean from localStorage. */
  function readAiAgentEnabledLocal() {
    try {
      const raw = localStorage.getItem(AI_AGENT_ENABLED_LS_KEY);
      if (raw === null) return null;
      return raw === "true";
    } catch (_) {
      return null;
    }
  }

  /** Apply AI section/icon gate from localStorage only (no IPC). Open-path seed (#14). */
  function applyAiUiVisibilityFromLocalStorage() {
    const on = readAiAgentEnabledLocal();
    if (on === null) return;
    const toggle = document.getElementById("ai-agent-enabled-toggle");
    if (toggle) toggle.checked = on;
    applyAiUiVisibility(on);
  }
  function getSavedTheme() {
    return localStorage.getItem("theme") || "apple";
  }

  /** First-paint colors so theme navigation does not flash the WKWebView default white. */
  const THEME_BOOT_PAINT = {
    dark: ["#000000", "dark"],
    "data-poster": ["#0b0b10", "dark"],
    neon: ["#020302", "dark"],
    futuristic: ["#07070c", "dark"],
    apple: ["#e8e8ed", "light"],
    architect: ["#dfe6f0", "light"],
    light: ["#f2f2f7", "light"],
    material: ["#ebe4d9", "light"],
    "swiss-minimalistic": ["#ffffff", "light"],
  };

  function paintThemeBoot(theme) {
    const pair = THEME_BOOT_PAINT[theme] || THEME_BOOT_PAINT.apple;
    const bg = pair[0];
    const scheme = pair[1];
    try {
      document.documentElement.style.background = bg;
      document.documentElement.style.colorScheme = scheme;
      if (document.body) {
        document.body.style.background = bg;
      }
    } catch (_) {
      /* ignore */
    }
  }

  function getThemeBasePath() {
    // When opened via src-tauri/dist/cpu.html => base is "./themes"
    // When opened via src-tauri/dist/themes/<theme>/cpu.html => base is "../"
    const parts = window.location.pathname.split("/").filter(Boolean);
    const themesIndex = parts.lastIndexOf("themes");

    if (themesIndex !== -1) {
      // .../themes/<theme>/cpu.html
      return "../";
    }

    // .../cpu.html
    return "./themes/";
  }

  function themeAssetVersion() {
    try {
      return (
        localStorage.getItem("macStatsAssetVersion") ||
        new URLSearchParams(window.location.search).get("v") ||
        String(Date.now())
      );
    } catch (_) {
      return String(Date.now());
    }
  }

  function navigateToTheme(theme) {
    const base = getThemeBasePath();
    // base ends with / for root page; for themes page it's "../"
    const v = encodeURIComponent(themeAssetVersion());
    const url = `${base}${theme}/cpu.html?v=${v}`;
    const path = window.location.pathname;
    if (path.endsWith(`${theme}/cpu.html`) || path.endsWith(`${theme}/cpu.html/`)) {
      const cur = new URLSearchParams(window.location.search).get("v");
      if (cur === themeAssetVersion()) return;
    }
    window.location.href = url;
  }

  function syncThemeClass(theme) {
    // Allows theme-specific CSS that relies on body class.
    // Not required for navigation-based theming, but harmless.
    document.body.className = `theme-${theme}`;
  }

  let settingsFocusReturn = null;

  /** Modal header: title + close (toolbar keyboard parity). */
  function getModalHeaderToolbarItems(header, titleId, closeId) {
    if (!header) return [];
    return [titleId, closeId]
      .map((id) => document.getElementById(id))
      .filter((el) => {
        if (!el || !header.contains(el)) return false;
        if (el.hidden || el.disabled) return false;
        return el.getClientRects().length > 0 || header.contains(el);
      });
  }

  function refreshModalHeaderRovingTabindex(header, titleId, closeId, preferred) {
    const items = getModalHeaderToolbarItems(header, titleId, closeId);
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

  function ensureModalHeaderKbStyles() {
    if (document.getElementById("mac-stats-modal-header-kb-styles")) return;
    const style = document.createElement("style");
    style.id = "mac-stats-modal-header-kb-styles";
    style.textContent = `
      .modal-header-kb-hint,
      .process-details-header-kb-hint,
      .changelog-header-kb-hint {
        margin: 0;
        font-size: 11px;
        /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
        color: color-mix(in srgb, #0c0c10 63%, #ffffff);
        opacity: 1;
        flex: 1 1 auto;
        text-align: center;
      }
      body.theme-data-poster .modal-header-kb-hint,
      body.theme-dark .modal-header-kb-hint,
      body.theme-neon .modal-header-kb-hint,
      body.theme-futuristic .modal-header-kb-hint,
      body.theme-data-poster .process-details-header-kb-hint,
      body.theme-dark .process-details-header-kb-hint,
      body.theme-neon .process-details-header-kb-hint,
      body.theme-futuristic .process-details-header-kb-hint,
      body.theme-dark .changelog-header-kb-hint,
      body.theme-neon .changelog-header-kb-hint,
      body.theme-futuristic .changelog-header-kb-hint {
        /* Was opacity 0.72 on inherit (~92% white) → ~66% white; mix on #0b0b10 (was early #0e0e14). */
        color: color-mix(in srgb, #ffffff 66%, #0b0b10);
        opacity: 1;
      }
      body.theme-data-poster .changelog-header-kb-hint {
        /* Match agent-ops opaque shell remap (no early #0e0e14). */
        color: color-mix(in srgb, #ffffff 66%, #0b0b10);
        opacity: 1;
      }
      .settings-header-kb-hint,
      .ollama-settings-header-kb-hint {
        margin: 0;
        font-size: 11px;
        /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
        color: color-mix(in srgb, #0c0c10 63%, #ffffff);
        opacity: 1;
        flex: 1 1 auto;
        text-align: center;
      }
      .settings-header h2[tabindex]:focus,
      .ollama-settings-popover .popover-header h3[tabindex]:focus {
        /* Opaque focus — was var(--focus-ring, rgba(0,122,255,0.55)) glass (#14). CRT remaps in agent-ops.css. */
        outline: 2px solid color-mix(in srgb, #0a84ff 55%, #ffffff);
        outline-offset: 2px;
        border-radius: 4px;
      }
    `;
    document.head.appendChild(style);
  }

  /** Title and Close are both on screen only while that header's shell is open. */
  function modalHeaderPairOnScreen(header, titleId, closeId) {
    const title = document.getElementById(titleId);
    const closeBtn = document.getElementById(closeId);
    if (!title || !closeBtn || !header.contains(title) || !header.contains(closeBtn)) {
      return false;
    }
    if (title.hidden || closeBtn.hidden || closeBtn.disabled) return false;
    const shell = header.closest(
      "#process-details-modal, #changelog-modal, #settings-modal, #ollama-settings-popover"
    );
    if (shell) {
      if (
        shell.hidden ||
        shell.style.display === "none" ||
        shell.getAttribute("aria-hidden") === "true"
      ) {
        return false;
      }
    }
    try {
      return title.getClientRects().length > 0 && closeBtn.getClientRects().length > 0;
    } catch (_) {
      return false;
    }
  }

  /** Theme HTML class for a header hint that must exist before JavaScript runs. */
  function seededModalHeaderKbClass(titleId) {
    if (titleId === "process-details-title") return "process-details-header-kb-hint";
    if (titleId === "changelog-modal-title") return "changelog-header-kb-hint";
    if (titleId === "settings-title") return "settings-header-kb-hint";
    if (titleId === "ollama-settings-title") return "ollama-settings-header-kb-hint";
    return "";
  }

  /**
   * Theme HTML ships Process Details, Changelog, Settings, and Ollama settings hints
   * between the title and Close. They stay hidden until both controls are on screen.
   * Create them only on older shells.
   */
  function ensureModalHeaderKbHint(header, titleId, closeId, closeSelector, hintText) {
    if (!header) return;
    const seededClass = seededModalHeaderKbClass(titleId);
    let hint = header.querySelector(
      ".process-details-header-kb-hint, .changelog-header-kb-hint, .modal-header-kb-hint, .settings-header-kb-hint, .ollama-settings-header-kb-hint"
    );
    if (seededClass && !modalHeaderPairOnScreen(header, titleId, closeId)) {
      if (hint) hint.hidden = true;
      return;
    }
    if (!hint) {
      hint = document.createElement("div");
      hint.className = seededClass || "modal-header-kb-hint";
      hint.setAttribute("aria-hidden", "true");
      hint.hidden = true;
      const closeBtn =
        (closeSelector && header.querySelector(closeSelector)) ||
        document.getElementById(closeId);
      if (closeBtn) header.insertBefore(hint, closeBtn);
      else header.appendChild(hint);
    } else if (seededClass && hint.className !== seededClass) {
      hint.className = seededClass;
    }
    const items = getModalHeaderToolbarItems(header, titleId, closeId);
    hint.hidden = items.length < 2;
    /* Design-review Settings: shorter, warmer modal-header tip (KISS; Agent Ops / Appearance parity). */
    hint.textContent =
      hintText ||
      "Tab Close · ← → / h l · Home/End · Enter / Space closes";
  }

  /**
   * Modal header toolbar keyboard — focus title · Close, then ←→ / h l / Home/End.
   */
  function wireModalHeaderToolbarKeyboard(header, options = {}) {
    if (!header) return;
    const titleId = options.titleId;
    const closeId = options.closeId;
    if (!titleId || !closeId) return;
    const ariaLabel = options.ariaLabel || "Modal header";
    const wireKey = options.wireKey || "modalHeaderToolbarKbWired";
    ensureModalHeaderKbStyles();
    ensureModalHeaderKbHint(
      header,
      titleId,
      closeId,
      options.closeSelector,
      options.hintText
    );
    refreshModalHeaderRovingTabindex(header, titleId, closeId);
    if (header.dataset[wireKey] === "1") return;
    header.dataset[wireKey] = "1";
    if (!header.getAttribute("role")) header.setAttribute("role", "toolbar");
    if (!header.getAttribute("aria-label")) {
      header.setAttribute("aria-label", ariaLabel);
    }
    header.addEventListener("focusin", (e) => {
      const items = getModalHeaderToolbarItems(header, titleId, closeId);
      if (items.includes(e.target)) {
        refreshModalHeaderRovingTabindex(header, titleId, closeId, e.target);
        ensureModalHeaderKbHint(
          header,
          titleId,
          closeId,
          options.closeSelector,
          options.hintText
        );
      }
    });
    header.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const items = getModalHeaderToolbarItems(header, titleId, closeId);
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement);
      if (idx < 0) return;
      const active = items[idx];
      if (e.key === "Enter" || e.key === " ") {
        if (active?.id === titleId || active?.id === closeId) {
          return;
        }
      }
      const forward =
        e.key === "ArrowRight" ||
        e.key === "l" ||
        e.key === "ArrowDown" ||
        e.key === "j";
      const back =
        e.key === "ArrowLeft" ||
        e.key === "h" ||
        e.key === "ArrowUp" ||
        e.key === "k";
      let next = -1;
      if (forward) {
        if (idx === items.length - 1) {
          if (
            typeof options.chainForwardFromEnd === "function" &&
            options.chainForwardFromEnd()
          ) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        next = idx + 1;
      } else if (back) {
        if (idx === 0) {
          if (
            typeof options.chainBackFromStart === "function" &&
            options.chainBackFromStart()
          ) {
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
      refreshModalHeaderRovingTabindex(header, titleId, closeId, items[next]);
      items[next].focus();
    });
  }

  function isSettingsModalOpen() {
    const modal = document.getElementById("settings-modal");
    if (!modal) return false;
    return (
      modal.style.display !== "none" &&
      modal.getAttribute("aria-hidden") !== "true"
    );
  }

  /** Appearance first control ← CPU window header Settings (full modal wrap). */
  function tryChainSettingsAppearanceToCpuHeader() {
    if (!isSettingsModalOpen()) return false;
    const btn = document.getElementById("settings-btn");
    if (!btn || btn.hidden || btn.disabled) return false;
    if (typeof window.refreshCpuHeaderToolbarRovingTabindex === "function") {
      window.refreshCpuHeaderToolbarRovingTabindex(btn);
    } else if (!btn.hasAttribute("tabindex")) {
      btn.tabIndex = 0;
    }
    btn.focus();
    return true;
  }

  /** CPU header Settings → first Appearance control when the modal is open. */
  function tryChainCpuHeaderToSettingsModalAppearance() {
    if (!isSettingsModalOpen()) return false;
    return tryChainSettingsHeaderToAppearance();
  }

  /** CPU header Settings → first Credentials control (Discord token) when modal is open. */
  function tryChainCpuHeaderToSettingsModalCredentials() {
    if (!isSettingsModalOpen()) return false;
    const section = document.querySelector(
      'section[aria-labelledby="settings-credentials-heading"]'
    );
    if (!section) return false;
    const items = getCredentialsSectionToolbarItems(section);
    if (!items.length) return false;
    focusSettingsSectionToolbarItem(section, items[0]);
    return true;
  }

  /** Discord token first ← CPU header Settings when Settings modal is open. */
  function tryChainCredentialsDiscordTokenToCpuHeaderSettings() {
    if (!isSettingsModalOpen()) return false;
    const btn = document.getElementById("settings-btn");
    if (!btn || btn.hidden || btn.disabled) return false;
    if (typeof window.refreshCpuHeaderToolbarRovingTabindex === "function") {
      window.refreshCpuHeaderToolbarRovingTabindex(btn);
    } else if (!btn.hasAttribute("tabindex")) {
      btn.tabIndex = 0;
    }
    btn.focus();
    return true;
  }

  /** Settings close/header toolbar keyboard (modal header parity). */
  function wireSettingsHeaderToolbarKeyboard(header) {
    wireModalHeaderToolbarKeyboard(header, {
      titleId: "settings-title",
      closeId: "close-settings",
      ariaLabel: "Settings header",
      wireKey: "settingsHeaderToolbarKbWired",
      /* Design-review Settings: shorter, warmer header tip (KISS; Ollama / modal-header parity). */
      hintText:
        "Tab title · Close · ← → / h l · Home/End · Enter / Space closes · ← Credentials · → Appearance",
      chainForwardFromEnd: () => tryChainSettingsHeaderToAppearance(),
      chainBackFromStart: () => tryChainSettingsHeaderToCredentials(),
    });
  }

  function openSettingsModal() {
    // Theme/product/changelog chrome waits until Settings is used (#14).
    ensureSettingsChromeWired();
    const settingsModal = document.getElementById("settings-modal");
    if (!settingsModal) return;
    settingsFocusReturn = document.activeElement;
    settingsModal.style.display = "flex";
    settingsModal.setAttribute("aria-hidden", "false");
    settingsModal.setAttribute("role", "dialog");
    settingsModal.setAttribute("aria-modal", "true");
    if (!settingsModal.getAttribute("aria-labelledby")) {
      const title =
        settingsModal.querySelector("#settings-modal-title") ||
        settingsModal.querySelector("#settings-title") ||
        settingsModal.querySelector(".settings-header h2");
      if (title) {
        if (!title.id) title.id = "settings-modal-title";
        settingsModal.setAttribute("aria-labelledby", title.id);
      }
    }
    // Full Product toggles (judge/downloads/…) deferred from open (#14).
    if (typeof window.__macStatsLoadProductToggleStates === "function") {
      void window.__macStatsLoadProductToggleStates({ aiOnly: false });
    }
    // Decorations toggle lives in Settings — load preference on open (#14).
    if (typeof window.__macStatsLoadWindowDecorationsPreference === "function") {
      void window.__macStatsLoadWindowDecorationsPreference();
    }
    // Save/Clear + status APIs: not on monitoring idle (#14).
    if (typeof window.__macStatsEnsureSettingsCredentialWiring === "function") {
      window.__macStatsEnsureSettingsCredentialWiring();
    }
    if (typeof window.__macStatsEnsureDiscordSettingsWiring === "function") {
      window.__macStatsEnsureDiscordSettingsWiring();
    }
    if (!uiWorkPaused()) {
      refreshSettingsCredentialStatuses();
    }
    const discordSetting = document.getElementById("discord-setting");
    if (
      discordSetting &&
      typeof window.ensureDiscordToolbarKeyboard === "function"
    ) {
      window.ensureDiscordToolbarKeyboard(discordSetting);
    }
    const perplexitySetting = document.getElementById("perplexity-setting");
    if (
      perplexitySetting &&
      typeof window.ensurePerplexitySettingsToolbarKeyboard === "function"
    ) {
      window.ensurePerplexitySettingsToolbarKeyboard(perplexitySetting);
    }
    const braveSetting = document.getElementById("brave-setting");
    if (
      braveSetting &&
      typeof window.ensureBraveSettingsToolbarKeyboard === "function"
    ) {
      window.ensureBraveSettingsToolbarKeyboard(braveSetting);
    }
    const redmineSetting = document.getElementById("redmine-setting");
    if (
      redmineSetting &&
      typeof window.ensureRedmineSettingsToolbarKeyboard === "function"
    ) {
      window.ensureRedmineSettingsToolbarKeyboard(redmineSetting);
    }
    const mastodonSetting = document.getElementById("mastodon-setting");
    if (
      mastodonSetting &&
      typeof window.ensureMastodonSettingsToolbarKeyboard === "function"
    ) {
      window.ensureMastodonSettingsToolbarKeyboard(mastodonSetting);
    }
    const mcpSetting = document.getElementById("mcp-setting");
    if (
      mcpSetting &&
      typeof window.ensureMcpSettingsToolbarKeyboard === "function"
    ) {
      window.ensureMcpSettingsToolbarKeyboard(mcpSetting);
    }
    const browserSetting = document.getElementById("browser-setting");
    if (
      browserSetting &&
      typeof window.ensureBrowserSettingsToolbarKeyboard === "function"
    ) {
      window.ensureBrowserSettingsToolbarKeyboard(browserSetting);
    }
    const cursorAgentSetting = document.getElementById("cursor-agent-setting");
    if (
      cursorAgentSetting &&
      typeof window.ensureCursorAgentSettingsToolbarKeyboard === "function"
    ) {
      window.ensureCursorAgentSettingsToolbarKeyboard(cursorAgentSetting);
    }
    const telegramSetting = document.getElementById("telegram-setting");
    if (
      telegramSetting &&
      typeof window.ensureTelegramSettingsToolbarKeyboard === "function"
    ) {
      window.ensureTelegramSettingsToolbarKeyboard(telegramSetting);
    }
    const slackSetting = document.getElementById("slack-setting");
    if (
      slackSetting &&
      typeof window.ensureSlackSettingsToolbarKeyboard === "function"
    ) {
      window.ensureSlackSettingsToolbarKeyboard(slackSetting);
    }
    const settingsHeader = settingsModal.querySelector(".settings-header");
    if (settingsHeader) wireSettingsHeaderToolbarKeyboard(settingsHeader);
    const credentialsSection = settingsModal.querySelector(
      'section[aria-labelledby="settings-credentials-heading"]'
    );
    if (credentialsSection) {
      wireCredentialsSectionToolbarKeyboard(credentialsSection);
    }
    const appearanceSection = settingsModal.querySelector(
      'section[aria-labelledby="settings-appearance-heading"]'
    );
    if (appearanceSection) {
      wireAppearanceSettingToolbarKeyboard(appearanceSection);
    } else {
      const themeList = document.getElementById("theme-list");
      if (themeList) wireThemeListToolbarKeyboard(themeList);
    }
    const productSetting = settingsModal.querySelector("#product-setting");
    if (productSetting) wireProductSettingToolbarKeyboard(productSetting);
    requestAnimationFrame(() => {
      // Alt-tab before Settings rAF: skip focus + glance paint (#14).
      if (uiWorkPaused()) return;
      const closeBtn = document.getElementById("close-settings");
      if (closeBtn) {
        refreshModalHeaderRovingTabindex(
          settingsHeader,
          "settings-title",
          "close-settings",
          closeBtn
        );
        closeBtn.focus();
      }
      applySettingsHelpAttentionGlanceState();
      applySettingsAiAttentionGlanceState();
      applySettingsJudgeAttentionGlanceState();
      applySettingsDownloadsAttentionGlanceState();
      applySettingsOriAttentionGlanceState();
      applySettingsHavingFunAttentionGlanceState();
      applySettingsVoiceSttAttentionGlanceState();
      applySettingsCompactAttentionGlanceState();
      applySettingsDiscordTokenAttentionGlanceState();
      applySettingsPerplexityKeyAttentionGlanceState();
      applySettingsBraveKeyAttentionGlanceState();
      applySettingsRedmineAttentionGlanceState();
      applySettingsMastodonAttentionGlanceState();
      applySettingsMcpAttentionGlanceState();
      applySettingsBrowserAttentionGlanceState();
      applySettingsCursorAgentAttentionGlanceState();
      applySettingsTelegramAttentionGlanceState();
      applySettingsSlackAttentionGlanceState();
      applySettingsSignalAttentionGlanceState();
    });
  }

  function closeSettingsModal() {
    const settingsModal = document.getElementById("settings-modal");
    if (!settingsModal) return;
    closeSettingsHelpSheet(false);
    applySettingsHelpAttentionGlanceState();
    applySettingsAiAttentionGlanceState();
    applySettingsJudgeAttentionGlanceState();
    applySettingsDownloadsAttentionGlanceState();
    applySettingsOriAttentionGlanceState();
    applySettingsHavingFunAttentionGlanceState();
    applySettingsVoiceSttAttentionGlanceState();
    applySettingsCompactAttentionGlanceState();
    applySettingsDiscordTokenAttentionGlanceState();
    applySettingsPerplexityKeyAttentionGlanceState();
    applySettingsBraveKeyAttentionGlanceState();
    applySettingsRedmineAttentionGlanceState();
    applySettingsMastodonAttentionGlanceState();
    applySettingsMcpAttentionGlanceState();
    applySettingsBrowserAttentionGlanceState();
    applySettingsCursorAgentAttentionGlanceState();
    applySettingsTelegramAttentionGlanceState();
    applySettingsSlackAttentionGlanceState();
    applySettingsSignalAttentionGlanceState();
    settingsModal.style.display = "none";
    settingsModal.setAttribute("aria-hidden", "true");
    const discordSetting = document.getElementById("discord-setting");
    if (
      discordSetting &&
      typeof window.ensureDiscordToolbarKeyboard === "function"
    ) {
      window.ensureDiscordToolbarKeyboard(discordSetting);
    }
    const perplexitySetting = document.getElementById("perplexity-setting");
    if (
      perplexitySetting &&
      typeof window.ensurePerplexitySettingsToolbarKeyboard === "function"
    ) {
      window.ensurePerplexitySettingsToolbarKeyboard(perplexitySetting);
    }
    const braveSetting = document.getElementById("brave-setting");
    if (
      braveSetting &&
      typeof window.ensureBraveSettingsToolbarKeyboard === "function"
    ) {
      window.ensureBraveSettingsToolbarKeyboard(braveSetting);
    }
    const redmineSetting = document.getElementById("redmine-setting");
    if (
      redmineSetting &&
      typeof window.ensureRedmineSettingsToolbarKeyboard === "function"
    ) {
      window.ensureRedmineSettingsToolbarKeyboard(redmineSetting);
    }
    const mastodonSetting = document.getElementById("mastodon-setting");
    if (
      mastodonSetting &&
      typeof window.ensureMastodonSettingsToolbarKeyboard === "function"
    ) {
      window.ensureMastodonSettingsToolbarKeyboard(mastodonSetting);
    }
    const mcpSetting = document.getElementById("mcp-setting");
    if (
      mcpSetting &&
      typeof window.ensureMcpSettingsToolbarKeyboard === "function"
    ) {
      window.ensureMcpSettingsToolbarKeyboard(mcpSetting);
    }
    const browserSetting = document.getElementById("browser-setting");
    if (
      browserSetting &&
      typeof window.ensureBrowserSettingsToolbarKeyboard === "function"
    ) {
      window.ensureBrowserSettingsToolbarKeyboard(browserSetting);
    }
    const cursorAgentSetting = document.getElementById("cursor-agent-setting");
    if (
      cursorAgentSetting &&
      typeof window.ensureCursorAgentSettingsToolbarKeyboard === "function"
    ) {
      window.ensureCursorAgentSettingsToolbarKeyboard(cursorAgentSetting);
    }
    const telegramSetting = document.getElementById("telegram-setting");
    if (
      telegramSetting &&
      typeof window.ensureTelegramSettingsToolbarKeyboard === "function"
    ) {
      window.ensureTelegramSettingsToolbarKeyboard(telegramSetting);
    }
    const slackSetting = document.getElementById("slack-setting");
    if (
      slackSetting &&
      typeof window.ensureSlackSettingsToolbarKeyboard === "function"
    ) {
      window.ensureSlackSettingsToolbarKeyboard(slackSetting);
    }
    const credentialsSection = settingsModal.querySelector(
      'section[aria-labelledby="settings-credentials-heading"]'
    );
    if (credentialsSection) {
      wireCredentialsSectionToolbarKeyboard(credentialsSection);
    }
    const appearanceSection = settingsModal.querySelector(
      'section[aria-labelledby="settings-appearance-heading"]'
    );
    if (appearanceSection) {
      wireAppearanceSettingToolbarKeyboard(appearanceSection);
    } else {
      const themeList = document.getElementById("theme-list");
      if (themeList) wireThemeListToolbarKeyboard(themeList);
    }
    const productSetting = settingsModal.querySelector("#product-setting");
    if (productSetting) wireProductSettingToolbarKeyboard(productSetting);
    const returnEl = settingsFocusReturn;
    settingsFocusReturn = null;
    if (returnEl && typeof returnEl.focus === "function") {
      try {
        returnEl.focus();
      } catch (_) {
        /* ignore */
      }
    }
  }

  /** Settings button only — close/keyboard/theme waits for first open (#14). */
  function initSettingsOpenButton() {
    const settingsBtn = document.getElementById("settings-btn");
    const settingsModal = document.getElementById("settings-modal");
    if (settingsBtn && settingsModal) {
      settingsBtn.addEventListener("click", () => openSettingsModal());
    }
  }

  function initSettingsModalChrome() {
    const settingsModal = document.getElementById("settings-modal");
    const closeSettings = document.getElementById("close-settings");

    if (closeSettings) {
      closeSettings.addEventListener("click", () => closeSettingsModal());
    }

    if (settingsModal) {
      settingsModal.addEventListener("click", (e) => {
        if (e.target === settingsModal) closeSettingsModal();
      });
      const settingsHeader = settingsModal.querySelector(".settings-header");
      if (settingsHeader) wireSettingsHeaderToolbarKeyboard(settingsHeader);
    }

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const modal = document.getElementById("settings-modal");
      if (modal && modal.style.display !== "none") {
        closeSettingsModal();
      }
    });
  }

  /** Product/theme/decorations listeners — Settings is closed on the common path (#14). */
  function ensureSettingsChromeWired() {
    if (window.__macStatsSettingsChromeWired) return;
    window.__macStatsSettingsChromeWired = true;
    initSettingsModalChrome();
    initThemePicker();
    initWindowDecorations();
    initProductToggles();
  }

  // One-time inject of style for theme-switch fade-out (no per-theme CSS edits)
  function ensureThemeSwitchStyle() {
    if (document.getElementById("theme-switch-style")) return;
    const style = document.createElement("style");
    style.id = "theme-switch-style";
    style.textContent =
      "body.theme-switch-fade-out { opacity: 0; transition: opacity 0.2s ease-out; }";
    document.head.appendChild(style);
  }

  function applyTheme(theme) {
    localStorage.setItem("theme", theme);
    syncThemeClass(theme);
    // Paint destination color under the fade so opacity:0 does not show white WKWebView chrome.
    paintThemeBoot(theme);
    const v = encodeURIComponent(themeAssetVersion());
    const url = `${getThemeBasePath()}${theme}/cpu.html?v=${v}`;
    if (window.location.pathname.endsWith(theme + "/cpu.html")) {
      const cur = new URLSearchParams(window.location.search).get("v");
      if (cur === themeAssetVersion()) return;
    }

    ensureThemeSwitchStyle();
    document.body.classList.add("theme-switch-fade-out");

    let navigated = false;
    const done = () => {
      if (navigated) return;
      navigated = true;
      document.body.classList.remove("theme-switch-fade-out");
      window.location.href = url;
    };
    const fallback = setTimeout(done, 250);
    document.body.addEventListener(
      "transitionend",
      function onEnd(e) {
        if (e.target !== document.body || e.propertyName !== "opacity") return;
        document.body.removeEventListener("transitionend", onEnd);
        clearTimeout(fallback);
        done();
      },
      { once: true }
    );
  }

  /** Theme buttons in Settings Appearance (visible only). */
  function getThemeListButtons(themeList) {
    if (!themeList) return [];
    return Array.from(themeList.querySelectorAll("[data-theme]")).filter((el) => {
      if (!el || el.hidden || el.disabled) return false;
      return el.getClientRects().length > 0 || el.offsetParent !== null || themeList.contains(el);
    });
  }

  function refreshThemeListRovingTabindex(themeList, preferred) {
    const buttons = getThemeListButtons(themeList);
    if (!buttons.length) return;
    const focused = buttons.find((el) => el === document.activeElement);
    const current =
      (preferred && buttons.includes(preferred) && preferred) ||
      focused ||
      buttons.find((el) => el.getAttribute("aria-current") === "true") ||
      buttons.find((el) => el.tabIndex === 0) ||
      buttons[0];
    for (const el of buttons) {
      el.tabIndex = el === current ? 0 : -1;
    }
  }

  function ensureThemeListKbStyles() {
    if (document.getElementById("mac-stats-theme-list-kb-styles")) return;
    const style = document.createElement("style");
    style.id = "mac-stats-theme-list-kb-styles";
    style.textContent = `
      .theme-list-kb-hint {
        margin: 6px 0 0;
        font-size: 11px;
        /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
        color: color-mix(in srgb, #0c0c10 63%, #ffffff);
        opacity: 1;
        grid-column: 1 / -1;
      }
      body.theme-data-poster .theme-list-kb-hint,
      body.theme-dark .theme-list-kb-hint {
        /* Mix on #0b0b10 (was early #0e0e14). */
        color: color-mix(in srgb, #ffffff 66%, #0b0b10);
        opacity: 1;
      }
      .theme-list-kb-hint[hidden] {
        display: none !important;
      }
    `;
    document.head.appendChild(style);
  }

  /* Design-review Settings: shorter, warmer theme-list tip (KISS; Appearance / Agent Ops parity). */
  /** How to move across theme buttons when the Appearance section is missing. */
  const THEME_LIST_KB_HINT =
    "Tab a theme · ← → / h l · Home/End · Enter / Space applies";

  /**
   * Theme HTML ships the hint at the end of the theme list.
   * It stays hidden until Settings is open and the Appearance section is missing.
   * Create it only on older shells.
   */
  function ensureThemeListKbHint(themeList) {
    if (!themeList) return;
    let hint = themeList.querySelector(":scope > .theme-list-kb-hint");
    const appearanceSection = themeList.closest(
      'section[aria-labelledby="settings-appearance-heading"]'
    );
    if (appearanceSection || !isSettingsModalOpen()) {
      if (hint) hint.hidden = true;
      return;
    }
    const buttons = getThemeListButtons(themeList);
    if (buttons.length < 2) {
      if (hint) hint.hidden = true;
      return;
    }
    if (!hint) {
      hint = document.createElement("div");
      hint.className = "theme-list-kb-hint";
      hint.setAttribute("aria-hidden", "true");
      hint.hidden = true;
      themeList.appendChild(hint);
    }
    hint.hidden = false;
    hint.textContent = THEME_LIST_KB_HINT;
  }

  /** Theme buttons + window-frame toggle in Settings Appearance (visible only). */
  function getAppearanceSettingControls(section) {
    if (!section) return [];
    const themeList = section.querySelector("#theme-list");
    const themes = themeList ? getThemeListButtons(themeList) : [];
    const frameToggle = section.querySelector("#window-decorations-toggle");
    const frame =
      frameToggle &&
      !frameToggle.hidden &&
      !frameToggle.disabled &&
      (frameToggle.getClientRects().length > 0 || section.contains(frameToggle))
        ? frameToggle
        : null;
    return frame ? themes.concat(frame) : themes;
  }

  function refreshAppearanceSettingRovingTabindex(section, preferred) {
    const controls = getAppearanceSettingControls(section);
    if (!controls.length) return;
    const focused = controls.find((el) => el === document.activeElement);
    const current =
      (preferred && controls.includes(preferred) && preferred) ||
      focused ||
      controls.find((el) => el.getAttribute?.("aria-current") === "true") ||
      controls.find((el) => el.tabIndex === 0) ||
      controls[0];
    for (const el of controls) {
      el.tabIndex = el === current ? 0 : -1;
    }
  }

  function ensureAppearanceSettingKbStyles() {
    ensureThemeListKbStyles();
    if (document.getElementById("mac-stats-appearance-setting-kb-styles")) return;
    const style = document.createElement("style");
    style.id = "mac-stats-appearance-setting-kb-styles";
    style.textContent = `
      .appearance-setting-kb-hint {
        margin: 8px 0 0;
        font-size: 11px;
        /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
        color: color-mix(in srgb, #0c0c10 63%, #ffffff);
        opacity: 1;
      }
      body.theme-data-poster .appearance-setting-kb-hint,
      body.theme-dark .appearance-setting-kb-hint {
        /* Mix on #0b0b10 (was early #0e0e14). */
        color: color-mix(in srgb, #ffffff 66%, #0b0b10);
        opacity: 1;
      }
    `;
    document.head.appendChild(style);
  }

  /* Settings Appearance: shorter, warmer tip (KISS; theme-list / Credentials parity). */
  /** How to move across Appearance controls when Settings is open. */
  const APPEARANCE_SETTING_KB_HINT =
    "Tab theme · frame · ← → / h l · Home/End · Enter / Space theme or frame · ↑ header · → Product";

  /**
   * Theme HTML ships the hint at the end of the Appearance section.
   * It stays hidden until Settings is open. Create it only on older shells.
   */
  function ensureAppearanceSettingKbHint(section) {
    if (!section) return;
    let hint = section.querySelector(":scope > .appearance-setting-kb-hint");
    if (!isSettingsModalOpen()) {
      if (hint) hint.hidden = true;
      return;
    }
    const controls = getAppearanceSettingControls(section);
    if (controls.length < 2) {
      if (hint) hint.hidden = true;
      return;
    }
    if (!hint) {
      hint = document.createElement("div");
      hint.className = "appearance-setting-kb-hint";
      hint.setAttribute("aria-hidden", "true");
      hint.hidden = true;
      section.appendChild(hint);
    }
    hint.hidden = false;
    hint.textContent = APPEARANCE_SETTING_KB_HINT;
  }

  /**
   * Settings Appearance toolbar keyboard — theme list + window frame toggle;
   * ←→ / h l / Home/End (theme-list / header toolbar parity).
   */
  function wireAppearanceSettingToolbarKeyboard(section) {
    if (!section) return;
    ensureAppearanceSettingKbStyles();
    ensureAppearanceSettingKbHint(section);
    refreshAppearanceSettingRovingTabindex(section);
    if (section.dataset.appearanceSettingKbWired === "1") return;
    section.dataset.appearanceSettingKbWired = "1";
    section.setAttribute("role", "toolbar");
    if (!section.getAttribute("aria-label")) {
      section.setAttribute("aria-label", "Appearance settings");
    }
    section.addEventListener("focusin", (e) => {
      const items = getAppearanceSettingControls(section);
      if (items.includes(e.target)) {
        refreshAppearanceSettingRovingTabindex(section, e.target);
        ensureAppearanceSettingKbHint(section);
      }
    });
    section.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const items = getAppearanceSettingControls(section);
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement);
      if (idx < 0) return;
      const forward =
        e.key === "ArrowRight" ||
        e.key === "l" ||
        e.key === "ArrowDown" ||
        e.key === "j";
      const back =
        e.key === "ArrowLeft" ||
        e.key === "h" ||
        e.key === "ArrowUp" ||
        e.key === "k";
      let next = -1;
      if (forward) {
        if (idx === items.length - 1) {
          if (tryChainSettingsSectionFocus(section, 1)) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        next = idx + 1;
      } else if (back) {
        if (idx === 0) {
          if (tryChainSettingsSectionFocus(section, -1)) {
            e.preventDefault();
            e.stopPropagation();
          } else if (tryChainSettingsAppearanceToHeader()) {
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
      refreshAppearanceSettingRovingTabindex(section, items[next]);
      items[next].focus();
    });
  }

  /** Theme-list-only fallback when Appearance section markup is missing. */
  function wireThemeListToolbarKeyboard(themeList) {
    if (!themeList) return;
    ensureThemeListKbStyles();
    ensureThemeListKbHint(themeList);
    refreshThemeListRovingTabindex(themeList);
    if (themeList.dataset.themeListKbWired === "1") return;
    themeList.dataset.themeListKbWired = "1";
    themeList.setAttribute("role", "toolbar");
    if (!themeList.getAttribute("aria-label")) {
      themeList.setAttribute("aria-label", "Theme");
    }
    themeList.addEventListener("focusin", (e) => {
      const buttons = getThemeListButtons(themeList);
      if (buttons.includes(e.target)) {
        refreshThemeListRovingTabindex(themeList, e.target);
        ensureThemeListKbHint(themeList);
      }
    });
    themeList.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const buttons = getThemeListButtons(themeList);
      if (!buttons.length) return;
      const idx = buttons.indexOf(document.activeElement);
      if (idx < 0) return;
      let next = -1;
      if (
        e.key === "ArrowRight" ||
        e.key === "l" ||
        e.key === "ArrowDown" ||
        e.key === "j"
      ) {
        next = Math.min(idx + 1, buttons.length - 1);
      } else if (
        e.key === "ArrowLeft" ||
        e.key === "h" ||
        e.key === "ArrowUp" ||
        e.key === "k"
      ) {
        next = Math.max(idx - 1, 0);
      } else if (e.key === "Home") {
        next = 0;
      } else if (e.key === "End") {
        next = buttons.length - 1;
      } else {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (next === idx) return;
      refreshThemeListRovingTabindex(themeList, buttons[next]);
      buttons[next].focus();
    });
  }

  /** True when Settings Help cheat sheet is visible. */
  function isSettingsHelpSheetOpen(sheet) {
    const el = sheet || document.getElementById("settings-help-sheet");
    if (!el) return false;
    return !el.hasAttribute("hidden");
  }

  /** Make the open Help sheet a focusable Product toolbar stop. */
  function ensureSettingsHelpSheetFocusable(sheet) {
    if (!sheet) return;
    if (!sheet.hasAttribute("tabindex")) sheet.tabIndex = -1;
    if (!sheet.getAttribute("role")) sheet.setAttribute("role", "region");
    if (!sheet.getAttribute("aria-label")) {
      sheet.setAttribute("aria-label", "Help cheat sheet. Enter / Space or c copies");
    }
  }

  /** Product toggles + Help / open sheet / Reset (theme-list toolbar parity). */
  function getProductSettingControls(wrap) {
    if (!wrap) return [];
    const ids = [
      "ai-agent-enabled-toggle",
      "agent-judge-enabled-toggle",
      "agent-judge-failure-only-toggle",
      "downloads-organizer-enabled-toggle",
      "ori-lifecycle-enabled-toggle",
      "having-fun-enabled-toggle",
      "discord-voice-stt-enabled-toggle",
      "menu-bar-compact-toggle",
      "cpu-window-compact-toggle",
      "settings-help-btn",
      "settings-help-sheet",
      "settings-reset-defaults-btn",
    ];
    return ids
      .map((id) => document.getElementById(id))
      .filter((el) => {
        if (!el || !wrap.contains(el)) return false;
        if (el.disabled) return false;
        if (el.id === "settings-help-sheet") {
          if (!isSettingsHelpSheetOpen(el)) return false;
          ensureSettingsHelpSheetFocusable(el);
        } else if (el.hidden) {
          return false;
        }
        return el.getClientRects().length > 0 || el.offsetParent !== null;
      });
  }

  function refreshProductSettingRovingTabindex(wrap, preferred) {
    const controls = getProductSettingControls(wrap);
    if (!controls.length) return;
    const focused = controls.find((el) => el === document.activeElement);
    const current =
      (preferred && controls.includes(preferred) && preferred) ||
      focused ||
      controls.find((el) => el.tabIndex === 0) ||
      controls[0];
    for (const el of controls) {
      el.tabIndex = el === current ? 0 : -1;
    }
  }

  function ensureProductSettingKbStyles() {
    if (document.getElementById("mac-stats-product-setting-kb-styles")) return;
    const style = document.createElement("style");
    style.id = "mac-stats-product-setting-kb-styles";
    style.textContent = `
      .product-setting-kb-hint {
        margin: 8px 0 0;
        font-size: 11px;
        /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
        color: color-mix(in srgb, #0c0c10 63%, #ffffff);
        opacity: 1;
      }
      body.theme-data-poster .product-setting-kb-hint,
      body.theme-dark .product-setting-kb-hint {
        /* Mix on #0b0b10 (was early #0e0e14). */
        color: color-mix(in srgb, #ffffff 66%, #0b0b10);
        opacity: 1;
      }
      .product-setting-kb-hint[hidden] {
        display: none !important;
      }
      /* Opaque wash — glass alpha stays in Graphics and Media (#14). */
      #settings-help-sheet:focus-visible {
        outline: 2px solid color-mix(in srgb, var(--accent, #8bb4e8) 70%, #ffffff);
        outline-offset: 2px;
      }
      #settings-help-sheet.is-just-copied {
        border-color: color-mix(in srgb, #34c759 55%, #ffffff);
        background: color-mix(in srgb, #34c759 12%, #ffffff);
      }
    `;
    document.head.appendChild(style);
  }

  /* Settings Product: shorter, warmer tip (KISS; Appearance / Credentials parity). */
  /** How to move across Product controls when Settings is open. */
  const PRODUCT_SETTING_KB_HINT =
    "Tab toggles · Help · Reset · ← → / h l · Home/End · Space toggles · Enter / Space Help / Reset · ← Appearance · → Credentials";
  const PRODUCT_SETTING_KB_HINT_SHEET =
    "Tab toggles · Help · Reset · ← → / h l · Home/End · Space toggles · Enter / Space / c copies sheet · Esc closes · ← Appearance · → Credentials";

  /**
   * Theme HTML ships the hint at the end of the Product setting.
   * It stays hidden until Settings is open. Create it only on older shells.
   * An open Help sheet swaps the line to the copy keys.
   */
  function updateProductSettingKbHint(wrap) {
    if (!wrap) return;
    let hint = wrap.querySelector(":scope > .product-setting-kb-hint");
    if (!isSettingsModalOpen()) {
      if (hint) hint.hidden = true;
      return;
    }
    const controls = getProductSettingControls(wrap);
    if (controls.length < 2) {
      if (hint) hint.hidden = true;
      return;
    }
    if (!hint) {
      hint = document.createElement("div");
      hint.className = "product-setting-kb-hint";
      hint.setAttribute("aria-hidden", "true");
      hint.hidden = true;
      wrap.appendChild(hint);
    }
    hint.hidden = false;
    hint.textContent = isSettingsHelpSheetOpen()
      ? PRODUCT_SETTING_KB_HINT_SHEET
      : PRODUCT_SETTING_KB_HINT;
  }

  function closeSettingsHelpSheet(focusHelp) {
    const helpBtn = document.getElementById("settings-help-btn");
    const helpSheet = document.getElementById("settings-help-sheet");
    if (!helpSheet || !isSettingsHelpSheetOpen(helpSheet)) return false;
    helpSheet.setAttribute("hidden", "");
    helpSheet.tabIndex = -1;
    helpSheet.classList.remove("is-just-copied");
    const wrap =
      document.getElementById("product-setting") ||
      helpSheet.closest("#product-setting") ||
      helpSheet.closest(".setting-item");
    if (wrap) {
      updateProductSettingKbHint(wrap);
      refreshProductSettingRovingTabindex(
        wrap,
        focusHelp !== false ? helpBtn : undefined
      );
    }
    if (focusHelp !== false && helpBtn) helpBtn.focus();
    applySettingsHelpAttentionGlanceState();
    return true;
  }

  async function copySettingsHelpSheet(sheet) {
    const el = sheet || document.getElementById("settings-help-sheet");
    if (!el || !isSettingsHelpSheetOpen(el)) return false;
    const text = (el.textContent || "").trim();
    if (!text) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        return false;
      }
    } catch (_) {
      return false;
    }
    el.classList.add("is-just-copied");
    if (el._copiedFlashTimer) clearTimeout(el._copiedFlashTimer);
    el._copiedFlashTimer = setTimeout(() => {
      el.classList.remove("is-just-copied");
      el._copiedFlashTimer = null;
    }, 1600);
    applySettingsHelpAttentionGlanceState();
    return true;
  }

  /**
   * Help cheat sheet attention glance in Product settings (Perplexity Key-not-set parity).
   * Visible when Settings is open: closed → invite open; open → Enter/c copies hint.
   */
  function ensureSettingsHelpAttentionGlance() {
    const wrap = document.getElementById("product-setting");
    const actions = wrap?.querySelector(".settings-actions");
    const helpSheet = document.getElementById("settings-help-sheet");
    let glance = document.getElementById("settings-help-attention-glance");
    if (!glance) {
      glance = document.createElement("div");
      glance.id = "settings-help-attention-glance";
      glance.className = "settings-help-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-help-attention-glance-text"></span>';
      if (actions) {
        actions.insertAdjacentElement("beforebegin", glance);
      } else if (helpSheet) {
        helpSheet.insertAdjacentElement("beforebegin", glance);
      } else if (wrap) {
        wrap.appendChild(glance);
      } else {
        return null;
      }
      wireSettingsHelpAttentionGlanceClick(glance);
    } else if (actions && glance.nextElementSibling !== actions) {
      actions.insertAdjacentElement("beforebegin", glance);
    }
    return glance;
  }

  function applySettingsHelpAttentionGlanceState() {
    if (!isSettingsModalOpen()) {
      const glance = document.getElementById("settings-help-attention-glance");
      if (glance) glance.hidden = true;
      return;
    }
    const glance = ensureSettingsHelpAttentionGlance();
    if (!glance) return;
    const text = document.getElementById("settings-help-attention-glance-text");
    const sheetOpen = isSettingsHelpSheetOpen();
    glance.hidden = false;
    glance.classList.toggle("is-open", sheetOpen);
    glance.classList.toggle("is-closed", !sheetOpen);
    glance.setAttribute("role", "button");
    glance.tabIndex = 0;
    if (sheetOpen) {
      if (text) text.textContent = "Help · open · Enter / Space / c copies";
      glance.title = "Cheat sheet is open. Click to copy (Enter / Space or c)";
      glance.setAttribute(
        "aria-label",
        "Help cheat sheet open. Click to copy to clipboard"
      );
      return;
    }
    if (text) text.textContent = "Help · cheat sheet · click Help";
    glance.title = "Open the Help cheat sheet";
    glance.setAttribute(
      "aria-label",
      "Help cheat sheet. Click to open"
    );
  }

  function wireSettingsHelpAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsHelpAttentionWired === "1") return;
    glance.dataset.settingsHelpAttentionWired = "1";
    const activate = () => {
      if (isSettingsHelpSheetOpen()) {
        copySettingsHelpSheet();
        return;
      }
      const helpBtn = document.getElementById("settings-help-btn");
      if (helpBtn && !helpBtn.disabled) helpBtn.click();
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

  function isDiscordTokenNotConfiguredForGlance() {
    const statusEl = document.getElementById("discord-status");
    if (!statusEl) return false;
    const text = (statusEl.textContent || "").trim().toLowerCase();
    return text === "not configured";
  }

  /**
   * Discord bot token attention glance in Credentials (Perplexity Key-not-set parity).
   * Visible when Settings is open and no bot token is saved.
   */
  function ensureSettingsDiscordTokenAttentionGlance() {
    const discordSetting = document.getElementById("discord-setting");
    let glance = document.getElementById("settings-discord-token-attention-glance");
    if (!glance) {
      glance = document.createElement("div");
      glance.id = "settings-discord-token-attention-glance";
      glance.className = "settings-discord-token-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-discord-token-attention-glance-text"></span>';
      if (discordSetting) {
        discordSetting.insertAdjacentElement("afterbegin", glance);
      } else {
        return null;
      }
      wireSettingsDiscordTokenAttentionGlanceClick(glance);
    } else if (
      discordSetting &&
      discordSetting.firstElementChild !== glance
    ) {
      discordSetting.insertAdjacentElement("afterbegin", glance);
    }
    return glance;
  }

  function applySettingsDiscordTokenAttentionGlanceState() {
    if (!isSettingsModalOpen() || !isDiscordTokenNotConfiguredForGlance()) {
      const glance = document.getElementById(
        "settings-discord-token-attention-glance"
      );
      if (glance) glance.hidden = true;
      return;
    }
    const glance = ensureSettingsDiscordTokenAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-discord-token-attention-glance-text"
    );
    glance.hidden = false;
    glance.classList.add("is-not-set");
    glance.setAttribute("role", "button");
    glance.tabIndex = 0;
    if (text) text.textContent = "Discord · Not set · add bot token";
    glance.title = "Discord needs a bot token. Click to paste one";
    glance.setAttribute(
      "aria-label",
      "Discord bot token not set. Click to focus the token field"
    );
  }

  function wireSettingsDiscordTokenAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsDiscordTokenAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsDiscordTokenAttentionWired = "1";
    const activate = () => {
      const tokenInput = document.getElementById("discord-token-input");
      if (tokenInput && typeof tokenInput.focus === "function") {
        try {
          tokenInput.focus();
        } catch (_) {
          /* ignore */
        }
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

  function isPerplexityKeyNotConfiguredForGlance() {
    const statusEl = document.getElementById("perplexity-settings-status");
    if (!statusEl) return false;
    const text = (statusEl.textContent || "").trim().toLowerCase();
    return text === "no key";
  }

  /**
   * Perplexity API key attention glance in Credentials (Discord token-not-set parity).
   * Visible when Settings is open and no Perplexity API key is saved.
   */
  function ensureSettingsPerplexityKeyAttentionGlance() {
    const perplexitySetting = document.getElementById("perplexity-setting");
    let glance = document.getElementById(
      "settings-perplexity-key-attention-glance"
    );
    if (!glance) {
      glance = document.createElement("div");
      glance.id = "settings-perplexity-key-attention-glance";
      glance.className = "settings-perplexity-key-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-perplexity-key-attention-glance-text"></span>';
      if (perplexitySetting) {
        perplexitySetting.insertAdjacentElement("afterbegin", glance);
      } else {
        return null;
      }
      wireSettingsPerplexityKeyAttentionGlanceClick(glance);
    } else if (
      perplexitySetting &&
      perplexitySetting.firstElementChild !== glance
    ) {
      perplexitySetting.insertAdjacentElement("afterbegin", glance);
    }
    return glance;
  }

  function applySettingsPerplexityKeyAttentionGlanceState() {
    if (!isSettingsModalOpen() || !isPerplexityKeyNotConfiguredForGlance()) {
      const glance = document.getElementById(
        "settings-perplexity-key-attention-glance"
      );
      if (glance) glance.hidden = true;
      return;
    }
    const glance = ensureSettingsPerplexityKeyAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-perplexity-key-attention-glance-text"
    );
    glance.hidden = false;
    glance.classList.add("is-not-set");
    glance.setAttribute("role", "button");
    glance.tabIndex = 0;
    if (text) text.textContent = "Search · Not set · add API key";
    glance.title = "Perplexity needs an API key. Click to paste one";
    glance.setAttribute(
      "aria-label",
      "Perplexity API key not set. Click to focus the key field"
    );
  }

  function wireSettingsPerplexityKeyAttentionGlanceClick(glance) {
    if (
      !glance ||
      glance.dataset.settingsPerplexityKeyAttentionWired === "1"
    ) {
      return;
    }
    glance.dataset.settingsPerplexityKeyAttentionWired = "1";
    const activate = () => {
      const keyInput = document.getElementById("perplexity-api-key-input");
      if (keyInput && typeof keyInput.focus === "function") {
        try {
          keyInput.focus();
        } catch (_) {
          /* ignore */
        }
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

  function isBraveKeyNotConfiguredForGlance() {
    const statusEl = document.getElementById("brave-settings-status");
    if (!statusEl) return false;
    const text = (statusEl.textContent || "").trim().toLowerCase();
    return text === "no key";
  }

  /**
   * Brave Search API key attention glance in Credentials (Perplexity key-not-set parity).
   * Visible when Settings is open and no Brave API key is saved.
   */
  function ensureSettingsBraveKeyAttentionGlance() {
    const braveSetting = document.getElementById("brave-setting");
    let glance = document.getElementById("settings-brave-key-attention-glance");
    if (!glance) {
      glance = document.createElement("div");
      glance.id = "settings-brave-key-attention-glance";
      glance.className = "settings-brave-key-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-brave-key-attention-glance-text"></span>';
      if (braveSetting) {
        braveSetting.insertAdjacentElement("afterbegin", glance);
      } else {
        return null;
      }
      wireSettingsBraveKeyAttentionGlanceClick(glance);
    } else if (braveSetting && braveSetting.firstElementChild !== glance) {
      braveSetting.insertAdjacentElement("afterbegin", glance);
    }
    return glance;
  }

  function applySettingsBraveKeyAttentionGlanceState() {
    if (!isSettingsModalOpen() || !isBraveKeyNotConfiguredForGlance()) {
      const glance = document.getElementById(
        "settings-brave-key-attention-glance"
      );
      if (glance) glance.hidden = true;
      return;
    }
    const glance = ensureSettingsBraveKeyAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-brave-key-attention-glance-text"
    );
    glance.hidden = false;
    glance.classList.add("is-not-set");
    glance.setAttribute("role", "button");
    glance.tabIndex = 0;
    if (text) text.textContent = "Brave · Not set · add API key";
    glance.title = "Brave Search needs an API key. Click to paste one";
    glance.setAttribute(
      "aria-label",
      "Brave Search API key not set. Click to focus the key field"
    );
  }

  function wireSettingsBraveKeyAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsBraveKeyAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsBraveKeyAttentionWired = "1";
    const activate = () => {
      const keyInput = document.getElementById("brave-api-key-input");
      if (keyInput && typeof keyInput.focus === "function") {
        try {
          keyInput.focus();
        } catch (_) {
          /* ignore */
        }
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

  function isRedmineNotFullyConfiguredForGlance() {
    const statusEl = document.getElementById("redmine-settings-status");
    if (!statusEl) return false;
    const text = (statusEl.textContent || "").trim().toLowerCase();
    if (!text || text === "—" || text === "unknown" || text === "ready") return false;
    return (
      text === "not set" ||
      text.includes("no key") ||
      text.includes("no url")
    );
  }

  /**
   * Redmine URL/key attention glance in Credentials (Brave key-not-set parity).
   * Visible when Settings is open and Redmine is Not set or Partial.
   */
  function ensureSettingsRedmineAttentionGlance() {
    const redmineSetting = document.getElementById("redmine-setting");
    let glance = document.getElementById("settings-redmine-attention-glance");
    if (!glance) {
      glance = document.createElement("div");
      glance.id = "settings-redmine-attention-glance";
      glance.className = "settings-redmine-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-redmine-attention-glance-text"></span>';
      if (redmineSetting) {
        redmineSetting.insertAdjacentElement("afterbegin", glance);
      } else {
        return null;
      }
      wireSettingsRedmineAttentionGlanceClick(glance);
    } else if (
      redmineSetting &&
      redmineSetting.firstElementChild !== glance
    ) {
      redmineSetting.insertAdjacentElement("afterbegin", glance);
    }
    return glance;
  }

  function applySettingsRedmineAttentionGlanceState() {
    if (!isSettingsModalOpen() || !isRedmineNotFullyConfiguredForGlance()) {
      const glance = document.getElementById(
        "settings-redmine-attention-glance"
      );
      if (glance) glance.hidden = true;
      return;
    }
    const glance = ensureSettingsRedmineAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-redmine-attention-glance-text"
    );
    const statusEl = document.getElementById("redmine-settings-status");
    const status = (statusEl?.textContent || "").trim().toLowerCase();
    glance.hidden = false;
    glance.classList.remove("is-not-set", "is-partial");
    glance.setAttribute("role", "button");
    glance.tabIndex = 0;
    let label = "Redmine · Not set · add URL + API key";
    let partial = false;
    if (status.includes("no key")) {
      label = "Redmine · Partial · missing API key";
      partial = true;
    } else if (status.includes("no url")) {
      label = "Redmine · Partial · missing URL";
      partial = true;
    }
    glance.classList.add(partial ? "is-partial" : "is-not-set");
    if (text) text.textContent = label;
    glance.title = partial
      ? "Redmine needs the missing field. Click to focus it"
      : "Redmine needs a URL and API key. Click to add them";
    glance.setAttribute(
      "aria-label",
      partial
        ? "Redmine needs the missing field. Click to focus the missing field"
        : "Redmine needs a URL and API key. Click to focus the URL field"
    );
  }

  function wireSettingsRedmineAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsRedmineAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsRedmineAttentionWired = "1";
    const activate = () => {
      const statusEl = document.getElementById("redmine-settings-status");
      const status = (statusEl?.textContent || "").trim().toLowerCase();
      let targetId = "redmine-url-input";
      if (status.includes("no key") || status.includes("url set")) {
        targetId = "redmine-api-key-input";
      }
      const field = document.getElementById(targetId);
      if (field && typeof field.focus === "function") {
        try {
          field.focus();
        } catch (_) {
          /* ignore */
        }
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

  function isMastodonNotFullyConfiguredForGlance() {
    const statusEl = document.getElementById("mastodon-settings-status");
    if (!statusEl) return false;
    const text = (statusEl.textContent || "").trim().toLowerCase();
    if (!text || text === "—" || text === "unknown" || text === "ready") return false;
    return (
      text === "not set" ||
      text.includes("no token") ||
      text.includes("no url")
    );
  }

  /**
   * Mastodon URL/token attention glance in Credentials (Redmine parity).
   * Visible when Settings is open and Mastodon is Not set or Partial.
   */
  function ensureSettingsMastodonAttentionGlance() {
    const mastodonSetting = document.getElementById("mastodon-setting");
    let glance = document.getElementById("settings-mastodon-attention-glance");
    if (!glance) {
      glance = document.createElement("div");
      glance.id = "settings-mastodon-attention-glance";
      glance.className = "settings-mastodon-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-mastodon-attention-glance-text"></span>';
      if (mastodonSetting) {
        mastodonSetting.insertAdjacentElement("afterbegin", glance);
      } else {
        return null;
      }
      wireSettingsMastodonAttentionGlanceClick(glance);
    } else if (
      mastodonSetting &&
      mastodonSetting.firstElementChild !== glance
    ) {
      mastodonSetting.insertAdjacentElement("afterbegin", glance);
    }
    return glance;
  }

  function applySettingsMastodonAttentionGlanceState() {
    if (!isSettingsModalOpen() || !isMastodonNotFullyConfiguredForGlance()) {
      const glance = document.getElementById(
        "settings-mastodon-attention-glance"
      );
      if (glance) glance.hidden = true;
      return;
    }
    const glance = ensureSettingsMastodonAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-mastodon-attention-glance-text"
    );
    const statusEl = document.getElementById("mastodon-settings-status");
    const status = (statusEl?.textContent || "").trim().toLowerCase();
    glance.hidden = false;
    glance.classList.remove("is-not-set", "is-partial");
    glance.setAttribute("role", "button");
    glance.tabIndex = 0;
    let label = "Mastodon · Not set · add URL + access token";
    let partial = false;
    if (status.includes("no token")) {
      label = "Mastodon · Partial · missing access token";
      partial = true;
    } else if (status.includes("no url")) {
      label = "Mastodon · Partial · missing instance URL";
      partial = true;
    }
    glance.classList.add(partial ? "is-partial" : "is-not-set");
    if (text) text.textContent = label;
    glance.title = partial
      ? "Mastodon needs the missing field. Click to focus it"
      : "Mastodon needs a URL and access token. Click to add them";
    glance.setAttribute(
      "aria-label",
      partial
        ? "Mastodon needs the missing field. Click to focus the missing field"
        : "Mastodon needs a URL and access token. Click to focus the instance URL field"
    );
  }

  function wireSettingsMastodonAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsMastodonAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsMastodonAttentionWired = "1";
    const activate = () => {
      const statusEl = document.getElementById("mastodon-settings-status");
      const status = (statusEl?.textContent || "").trim().toLowerCase();
      let targetId = "mastodon-url-input";
      if (status.includes("no token") || status.includes("url set")) {
        targetId = "mastodon-token-input";
      }
      const field = document.getElementById(targetId);
      if (field && typeof field.focus === "function") {
        try {
          field.focus();
        } catch (_) {
          /* ignore */
        }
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

  function isMcpNotConfiguredForGlance() {
    const statusEl = document.getElementById("mcp-settings-status");
    if (!statusEl) return false;
    const text = (statusEl.textContent || "").trim().toLowerCase();
    if (!text || text === "—" || text === "unknown") return false;
    return text === "not set";
  }

  /**
   * MCP URL/stdio attention glance in Credentials (Mastodon parity).
   * Visible when Settings is open and MCP is Not set.
   */
  function ensureSettingsMcpAttentionGlance() {
    const mcpSetting = document.getElementById("mcp-setting");
    let glance = document.getElementById("settings-mcp-attention-glance");
    if (!glance) {
      glance = document.createElement("div");
      glance.id = "settings-mcp-attention-glance";
      glance.className = "settings-mcp-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-mcp-attention-glance-text"></span>';
      if (mcpSetting) {
        mcpSetting.insertAdjacentElement("afterbegin", glance);
      } else {
        return null;
      }
      wireSettingsMcpAttentionGlanceClick(glance);
    } else if (mcpSetting && mcpSetting.firstElementChild !== glance) {
      mcpSetting.insertAdjacentElement("afterbegin", glance);
    }
    return glance;
  }

  function applySettingsMcpAttentionGlanceState() {
    if (!isSettingsModalOpen() || !isMcpNotConfiguredForGlance()) {
      const glance = document.getElementById("settings-mcp-attention-glance");
      if (glance) glance.hidden = true;
      return;
    }
    const glance = ensureSettingsMcpAttentionGlance();
    if (!glance) return;
    const text = document.getElementById("settings-mcp-attention-glance-text");
    glance.hidden = false;
    glance.classList.add("is-not-set");
    glance.setAttribute("role", "button");
    glance.tabIndex = 0;
    const label = "MCP · Not set · add URL or stdio";
    if (text) text.textContent = label;
    glance.title =
      "MCP needs an HTTP/SSE URL or stdio cmd|args. Click to add them";
    glance.setAttribute(
      "aria-label",
      "MCP not set. Click to focus the server URL field"
    );
  }

  function wireSettingsMcpAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsMcpAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsMcpAttentionWired = "1";
    const activate = () => {
      const field = document.getElementById("mcp-url-input");
      if (field && typeof field.focus === "function") {
        try {
          field.focus();
        } catch (_) {
          /* ignore */
        }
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

  function isBrowserNotConfiguredForGlance() {
    const statusEl = document.getElementById("browser-settings-status");
    if (!statusEl) return false;
    const text = (statusEl.textContent || "").trim().toLowerCase();
    if (!text || text === "—" || text === "unknown") return false;
    return text.startsWith("not set");
  }

  /**
   * Browser / CDP attention glance in Credentials (MCP parity).
   * Visible when Settings is open and Browser is Not set (missing Chromium).
   */
  function ensureSettingsBrowserAttentionGlance() {
    const browserSetting = document.getElementById("browser-setting");
    let glance = document.getElementById("settings-browser-attention-glance");
    if (!glance) {
      glance = document.createElement("div");
      glance.id = "settings-browser-attention-glance";
      glance.className = "settings-browser-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-browser-attention-glance-text"></span>';
      if (browserSetting) {
        browserSetting.insertAdjacentElement("afterbegin", glance);
      } else {
        return null;
      }
      wireSettingsBrowserAttentionGlanceClick(glance);
    } else if (
      browserSetting &&
      browserSetting.firstElementChild !== glance
    ) {
      browserSetting.insertAdjacentElement("afterbegin", glance);
    }
    return glance;
  }

  function applySettingsBrowserAttentionGlanceState() {
    if (!isSettingsModalOpen() || !isBrowserNotConfiguredForGlance()) {
      const glance = document.getElementById(
        "settings-browser-attention-glance"
      );
      if (glance) glance.hidden = true;
      return;
    }
    const glance = ensureSettingsBrowserAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-browser-attention-glance-text"
    );
    glance.hidden = false;
    glance.classList.add("is-not-set");
    glance.setAttribute("role", "button");
    glance.tabIndex = 0;
    const label = "Browser · Not set · add Chromium path";
    if (text) text.textContent = label;
    glance.title =
      "Browser needs a Chromium executable. Click to set path or CDP port";
    glance.setAttribute(
      "aria-label",
      "Browser not set. Click to focus the Chromium path field"
    );
  }

  function wireSettingsBrowserAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsBrowserAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsBrowserAttentionWired = "1";
    const activate = () => {
      const field = document.getElementById("browser-chromium-path-input");
      if (field && typeof field.focus === "function") {
        try {
          field.focus();
        } catch (_) {
          /* ignore */
        }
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

  function isCursorAgentNotConfiguredForGlance() {
    const statusEl = document.getElementById("cursor-agent-settings-status");
    if (!statusEl) return false;
    const text = (statusEl.textContent || "").trim().toLowerCase();
    if (!text || text === "—" || text === "unknown") return false;
    return text.startsWith("not set");
  }

  /**
   * Cursor agent attention glance in Credentials (Browser parity).
   * Visible when Settings is open and Cursor agent is Not set.
   */
  function ensureSettingsCursorAgentAttentionGlance() {
    const cursorSetting = document.getElementById("cursor-agent-setting");
    let glance = document.getElementById("settings-cursor-agent-attention-glance");
    if (!glance) {
      glance = document.createElement("div");
      glance.id = "settings-cursor-agent-attention-glance";
      glance.className = "settings-cursor-agent-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-cursor-agent-attention-glance-text"></span>';
      if (cursorSetting) {
        cursorSetting.insertAdjacentElement("afterbegin", glance);
      } else {
        return null;
      }
      wireSettingsCursorAgentAttentionGlanceClick(glance);
    } else if (
      cursorSetting &&
      cursorSetting.firstElementChild !== glance
    ) {
      cursorSetting.insertAdjacentElement("afterbegin", glance);
    }
    return glance;
  }

  function applySettingsCursorAgentAttentionGlanceState() {
    if (!isSettingsModalOpen() || !isCursorAgentNotConfiguredForGlance()) {
      const glance = document.getElementById(
        "settings-cursor-agent-attention-glance"
      );
      if (glance) glance.hidden = true;
      return;
    }
    const glance = ensureSettingsCursorAgentAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-cursor-agent-attention-glance-text"
    );
    glance.hidden = false;
    glance.classList.add("is-not-set");
    glance.setAttribute("role", "button");
    glance.tabIndex = 0;
    const label = "Cursor · Not set · add binary path";
    if (text) text.textContent = label;
    glance.title =
      "Cursor agent needs cursor-agent on PATH or a binary path. Click to set";
    glance.setAttribute(
      "aria-label",
      "Cursor agent not set. Click to focus the binary path field"
    );
  }

  function wireSettingsCursorAgentAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsCursorAgentAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsCursorAgentAttentionWired = "1";
    const activate = () => {
      const field = document.getElementById("cursor-agent-executable-input");
      if (field && typeof field.focus === "function") {
        try {
          field.focus();
        } catch (_) {
          /* ignore */
        }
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

  function isTelegramNotFullyConfiguredForGlance() {
    const statusEl = document.getElementById("telegram-settings-status");
    if (!statusEl) return false;
    const text = (statusEl.textContent || "").trim().toLowerCase();
    if (!text || text === "—" || text === "unknown") return false;
    if (text === "ready") return false;
    return (
      text === "not set" ||
      text.includes("no chat") ||
      text.includes("no token")
    );
  }

  /**
   * Telegram bot/chat attention glance in Credentials (Mastodon parity).
   * Visible when Settings is open and Telegram is Not set or Partial.
   */
  function ensureSettingsTelegramAttentionGlance() {
    const telegramSetting = document.getElementById("telegram-setting");
    let glance = document.getElementById("settings-telegram-attention-glance");
    if (!glance) {
      glance = document.createElement("div");
      glance.id = "settings-telegram-attention-glance";
      glance.className = "settings-telegram-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-telegram-attention-glance-text"></span>';
      if (telegramSetting) {
        telegramSetting.insertAdjacentElement("afterbegin", glance);
      } else {
        return null;
      }
      wireSettingsTelegramAttentionGlanceClick(glance);
    } else if (
      telegramSetting &&
      telegramSetting.firstElementChild !== glance
    ) {
      telegramSetting.insertAdjacentElement("afterbegin", glance);
    }
    return glance;
  }

  function applySettingsTelegramAttentionGlanceState() {
    if (!isSettingsModalOpen() || !isTelegramNotFullyConfiguredForGlance()) {
      const glance = document.getElementById(
        "settings-telegram-attention-glance"
      );
      if (glance) glance.hidden = true;
      return;
    }
    const glance = ensureSettingsTelegramAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-telegram-attention-glance-text"
    );
    const statusEl = document.getElementById("telegram-settings-status");
    const status = (statusEl?.textContent || "").trim().toLowerCase();
    glance.hidden = false;
    glance.classList.remove("is-not-set", "is-partial");
    glance.setAttribute("role", "button");
    glance.tabIndex = 0;
    let label = "Telegram · Not set · add bot token + chat id";
    let partial = false;
    if (status.includes("no chat")) {
      label = "Telegram · Partial · missing chat id";
      partial = true;
    } else if (status.includes("no token")) {
      label = "Telegram · Partial · missing bot token";
      partial = true;
    }
    glance.classList.add(partial ? "is-partial" : "is-not-set");
    if (text) text.textContent = label;
    glance.title = partial
      ? "Telegram needs the missing field. Click to focus it"
      : "Telegram needs a bot token and chat id. Click to add them";
    glance.setAttribute(
      "aria-label",
      partial
        ? "Telegram needs the missing field. Click to focus the missing field"
        : "Telegram needs a bot token and chat id. Click to focus the bot token field"
    );
  }

  function wireSettingsTelegramAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsTelegramAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsTelegramAttentionWired = "1";
    const activate = () => {
      const statusEl = document.getElementById("telegram-settings-status");
      const status = (statusEl?.textContent || "").trim().toLowerCase();
      let targetId = "telegram-bot-token-input";
      if (status.includes("no chat") || status.includes("token set")) {
        targetId = "telegram-chat-id-input";
      }
      const field = document.getElementById(targetId);
      if (field && typeof field.focus === "function") {
        try {
          field.focus();
        } catch (_) {
          /* ignore */
        }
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

  function isSlackNotFullyConfiguredForGlance() {
    const statusEl = document.getElementById("slack-settings-status");
    if (!statusEl) return false;
    const text = (statusEl.textContent || "").trim().toLowerCase();
    if (!text || text === "—" || text === "unknown") return false;
    if (text === "ready") return false;
    return text === "not set";
  }

  /**
   * Slack webhook attention glance in Credentials (Telegram parity).
   * Visible when Settings is open and Slack is Not set.
   */
  function ensureSettingsSlackAttentionGlance() {
    const slackSetting = document.getElementById("slack-setting");
    let glance = document.getElementById("settings-slack-attention-glance");
    if (!glance) {
      glance = document.createElement("div");
      glance.id = "settings-slack-attention-glance";
      glance.className = "settings-slack-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-slack-attention-glance-text"></span>';
      if (slackSetting) {
        slackSetting.insertAdjacentElement("afterbegin", glance);
      } else {
        return null;
      }
      wireSettingsSlackAttentionGlanceClick(glance);
    } else if (slackSetting && slackSetting.firstElementChild !== glance) {
      slackSetting.insertAdjacentElement("afterbegin", glance);
    }
    return glance;
  }

  function applySettingsSlackAttentionGlanceState() {
    if (!isSettingsModalOpen() || !isSlackNotFullyConfiguredForGlance()) {
      const glance = document.getElementById(
        "settings-slack-attention-glance"
      );
      if (glance) glance.hidden = true;
      return;
    }
    const glance = ensureSettingsSlackAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-slack-attention-glance-text"
    );
    glance.hidden = false;
    glance.classList.remove("is-not-set", "is-partial");
    glance.classList.add("is-not-set");
    glance.setAttribute("role", "button");
    glance.tabIndex = 0;
    const label = "Slack · Not set · add webhook URL";
    if (text) text.textContent = label;
    glance.title = "Slack needs an incoming webhook URL. Click to add it";
    glance.setAttribute(
      "aria-label",
      "Slack needs an incoming webhook URL. Click to focus the webhook field"
    );
  }

  function wireSettingsSlackAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsSlackAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsSlackAttentionWired = "1";
    const activate = () => {
      const field = document.getElementById("slack-webhook-input");
      if (field && typeof field.focus === "function") {
        try {
          field.focus();
        } catch (_) {
          /* ignore */
        }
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

  /**
   * Signal alerts attention glance in Credentials (honest placeholder).
   * Visible when Settings is open — Signal REST API is coming soon.
   */
  function ensureSettingsSignalAttentionGlance() {
    const signalSetting = document.getElementById("signal-setting");
    let glance = document.getElementById("settings-signal-attention-glance");
    if (!glance) {
      glance = document.createElement("button");
      glance.type = "button";
      glance.id = "settings-signal-attention-glance";
      glance.className = "settings-signal-attention-glance";
      glance.innerHTML =
        '<span id="settings-signal-attention-glance-text"></span>';
      if (signalSetting) {
        signalSetting.insertAdjacentElement("afterbegin", glance);
      }
      wireSettingsSignalAttentionGlanceClick(glance);
    } else if (signalSetting && signalSetting.firstElementChild !== glance) {
      signalSetting.insertAdjacentElement("afterbegin", glance);
    }
    return glance;
  }

  function applySettingsSignalAttentionGlanceState() {
    if (!isSettingsModalOpen()) {
      const existing = document.getElementById(
        "settings-signal-attention-glance"
      );
      if (existing) existing.hidden = true;
      return;
    }
    const glance = ensureSettingsSignalAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-signal-attention-glance-text"
    );
    glance.hidden = false;
    glance.classList.add("is-not-wired");
    const label = "Signal · Not set yet · coming soon";
    if (text) text.textContent = label;
    glance.title =
      "Signal alerts are not set up yet. Click to read the Settings note";
    glance.setAttribute(
      "aria-label",
      "Signal alerts are not set up yet. Click to scroll to the Settings note"
    );
  }

  function wireSettingsSignalAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsSignalAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsSignalAttentionWired = "1";
    const activate = () => {
      const note =
        document.getElementById("signal-settings-note") ||
        document.getElementById("signal-setting");
      if (note && typeof note.scrollIntoView === "function") {
        try {
          note.scrollIntoView({ block: "nearest", behavior: "smooth" });
        } catch (_) {
          /* ignore */
        }
      }
      if (note && typeof note.focus === "function") {
        try {
          if (!note.hasAttribute("tabindex")) note.tabIndex = -1;
          note.focus();
        } catch (_) {
          /* ignore */
        }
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

  /**
   * Downloads organizer attention glance in Product settings.
   * Visible when Settings is open and organizer is Off — click focuses the enable toggle.
   */
  function ensureSettingsDownloadsAttentionGlance() {
    const wrap = document.getElementById("product-setting");
    const downloadsToggle = document.getElementById(
      "downloads-organizer-enabled-toggle"
    );
    const downloadsLabel = downloadsToggle?.closest?.(".setting-toggle");
    let glance = document.getElementById("settings-downloads-attention-glance");
    if (!glance) {
      glance = document.createElement("button");
      glance.type = "button";
      glance.id = "settings-downloads-attention-glance";
      glance.className = "settings-downloads-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-downloads-attention-glance-text"></span>';
      if (downloadsLabel) {
        downloadsLabel.insertAdjacentElement("beforebegin", glance);
      } else if (wrap) {
        const judgeNote = document.getElementById("agent-judge-settings-note");
        if (judgeNote) {
          judgeNote.insertAdjacentElement("afterend", glance);
        } else {
          wrap.insertAdjacentElement("beforeend", glance);
        }
      } else {
        return null;
      }
      wireSettingsDownloadsAttentionGlanceClick(glance);
    } else if (downloadsLabel && glance.nextElementSibling !== downloadsLabel) {
      downloadsLabel.insertAdjacentElement("beforebegin", glance);
    }
    return glance;
  }

  function applySettingsDownloadsAttentionGlanceState() {
    if (!isSettingsModalOpen()) {
      const existing = document.getElementById(
        "settings-downloads-attention-glance"
      );
      if (existing) existing.hidden = true;
      return;
    }
    const glance = ensureSettingsDownloadsAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-downloads-attention-glance-text"
    );
    const downloadsToggle = document.getElementById(
      "downloads-organizer-enabled-toggle"
    );
    const enabled = !!(downloadsToggle && downloadsToggle.checked);
    if (enabled) {
      glance.hidden = true;
      glance.classList.remove("is-off");
      return;
    }
    glance.hidden = false;
    glance.classList.add("is-off");
    if (text) text.textContent = "Downloads · Off · enable organizer";
    glance.title =
      "Downloads organizer is off. Click to focus the enable toggle";
    glance.setAttribute(
      "aria-label",
      "Downloads organizer is off. Click to focus the enable toggle"
    );
  }

  function wireSettingsDownloadsAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsDownloadsAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsDownloadsAttentionWired = "1";
    const activate = () => {
      const toggle = document.getElementById(
        "downloads-organizer-enabled-toggle"
      );
      if (toggle) {
        try {
          toggle.focus();
        } catch (_) {
          /* ignore */
        }
        if (typeof toggle.scrollIntoView === "function") {
          try {
            toggle.scrollIntoView({ block: "nearest", behavior: "smooth" });
          } catch (_) {
            /* ignore */
          }
        }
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

  /**
   * Ori Mnemos lifecycle attention glance in Product settings.
   * Visible when Settings is open and Ori is Off — click focuses the enable toggle.
   */
  function ensureSettingsOriAttentionGlance() {
    const wrap = document.getElementById("product-setting");
    const oriToggle = document.getElementById("ori-lifecycle-enabled-toggle");
    const oriLabel = oriToggle?.closest?.(".setting-toggle");
    let glance = document.getElementById("settings-ori-attention-glance");
    if (!glance) {
      glance = document.createElement("button");
      glance.type = "button";
      glance.id = "settings-ori-attention-glance";
      glance.className = "settings-ori-attention-glance";
      glance.hidden = true;
      glance.innerHTML = '<span id="settings-ori-attention-glance-text"></span>';
      if (oriLabel) {
        oriLabel.insertAdjacentElement("beforebegin", glance);
      } else if (wrap) {
        const downloadsNote = document.getElementById(
          "downloads-organizer-settings-note"
        );
        if (downloadsNote) {
          downloadsNote.insertAdjacentElement("afterend", glance);
        } else {
          wrap.insertAdjacentElement("beforeend", glance);
        }
      } else {
        return null;
      }
      wireSettingsOriAttentionGlanceClick(glance);
    } else if (oriLabel && glance.nextElementSibling !== oriLabel) {
      oriLabel.insertAdjacentElement("beforebegin", glance);
    }
    return glance;
  }

  function applySettingsOriAttentionGlanceState() {
    if (!isSettingsModalOpen()) {
      const existing = document.getElementById("settings-ori-attention-glance");
      if (existing) existing.hidden = true;
      return;
    }
    const glance = ensureSettingsOriAttentionGlance();
    if (!glance) return;
    const text = document.getElementById("settings-ori-attention-glance-text");
    const oriToggle = document.getElementById("ori-lifecycle-enabled-toggle");
    const enabled = !!(oriToggle && oriToggle.checked);
    if (enabled) {
      glance.hidden = true;
      glance.classList.remove("is-off");
      return;
    }
    glance.hidden = false;
    glance.classList.add("is-off");
    if (text) text.textContent = "Ori · Off · enable lifecycle";
    glance.title = "Ori Mnemos lifecycle is off. Click to focus the enable toggle";
    glance.setAttribute(
      "aria-label",
      "Ori Mnemos lifecycle is off. Click to focus the enable toggle"
    );
  }

  function wireSettingsOriAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsOriAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsOriAttentionWired = "1";
    const activate = () => {
      const toggle = document.getElementById("ori-lifecycle-enabled-toggle");
      if (toggle) {
        try {
          toggle.focus();
        } catch (_) {
          /* ignore */
        }
        if (typeof toggle.scrollIntoView === "function") {
          try {
            toggle.scrollIntoView({ block: "nearest", behavior: "smooth" });
          } catch (_) {
            /* ignore */
          }
        }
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

  /**
   * Having fun / idle thoughts attention glance in Product settings.
   * Visible when Settings is open and Having fun is Off — click focuses the enable toggle.
   */
  function ensureSettingsHavingFunAttentionGlance() {
    const wrap = document.getElementById("product-setting");
    const funToggle = document.getElementById("having-fun-enabled-toggle");
    const funLabel = funToggle?.closest?.(".setting-toggle");
    let glance = document.getElementById("settings-having-fun-attention-glance");
    if (!glance) {
      glance = document.createElement("button");
      glance.type = "button";
      glance.id = "settings-having-fun-attention-glance";
      glance.className = "settings-having-fun-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-having-fun-attention-glance-text"></span>';
      if (funLabel) {
        funLabel.insertAdjacentElement("beforebegin", glance);
      } else if (wrap) {
        const oriNote = document.getElementById("ori-lifecycle-settings-note");
        if (oriNote) {
          oriNote.insertAdjacentElement("afterend", glance);
        } else {
          wrap.insertAdjacentElement("beforeend", glance);
        }
      } else {
        return null;
      }
      wireSettingsHavingFunAttentionGlanceClick(glance);
    } else if (funLabel && glance.nextElementSibling !== funLabel) {
      funLabel.insertAdjacentElement("beforebegin", glance);
    }
    return glance;
  }

  function applySettingsHavingFunAttentionGlanceState() {
    if (!isSettingsModalOpen()) {
      const existing = document.getElementById(
        "settings-having-fun-attention-glance"
      );
      if (existing) existing.hidden = true;
      return;
    }
    const glance = ensureSettingsHavingFunAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-having-fun-attention-glance-text"
    );
    const funToggle = document.getElementById("having-fun-enabled-toggle");
    const enabled = !!(funToggle && funToggle.checked);
    if (enabled) {
      glance.hidden = true;
      glance.classList.remove("is-off");
      return;
    }
    glance.hidden = false;
    glance.classList.add("is-off");
    if (text) text.textContent = "Having fun · Off · enable idle thoughts";
    glance.title =
      "Having fun / idle thoughts is off. Click to focus the enable toggle";
    glance.setAttribute(
      "aria-label",
      "Having fun / idle thoughts is off. Click to focus the enable toggle"
    );
  }

  function wireSettingsHavingFunAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsHavingFunAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsHavingFunAttentionWired = "1";
    const activate = () => {
      const toggle = document.getElementById("having-fun-enabled-toggle");
      if (toggle) {
        try {
          toggle.focus();
        } catch (_) {
          /* ignore */
        }
        if (typeof toggle.scrollIntoView === "function") {
          try {
            toggle.scrollIntoView({ block: "nearest", behavior: "smooth" });
          } catch (_) {
            /* ignore */
          }
        }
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

  /**
   * Discord voice STT attention glance in Product settings.
   * Visible when Settings is open and voice STT is Off — click focuses the enable toggle.
   */
  function ensureSettingsVoiceSttAttentionGlance() {
    const wrap = document.getElementById("product-setting");
    const voiceToggle = document.getElementById(
      "discord-voice-stt-enabled-toggle"
    );
    const voiceLabel = voiceToggle?.closest?.(".setting-toggle");
    let glance = document.getElementById("settings-voice-stt-attention-glance");
    if (!glance) {
      glance = document.createElement("button");
      glance.type = "button";
      glance.id = "settings-voice-stt-attention-glance";
      glance.className = "settings-voice-stt-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-voice-stt-attention-glance-text"></span>';
      if (voiceLabel) {
        voiceLabel.insertAdjacentElement("beforebegin", glance);
      } else if (wrap) {
        const funNote = document.getElementById("having-fun-settings-note");
        if (funNote) {
          funNote.insertAdjacentElement("afterend", glance);
        } else {
          wrap.insertAdjacentElement("beforeend", glance);
        }
      } else {
        return null;
      }
      wireSettingsVoiceSttAttentionGlanceClick(glance);
    } else if (voiceLabel && glance.nextElementSibling !== voiceLabel) {
      voiceLabel.insertAdjacentElement("beforebegin", glance);
    }
    return glance;
  }

  function applySettingsVoiceSttAttentionGlanceState() {
    if (!isSettingsModalOpen()) {
      const existing = document.getElementById(
        "settings-voice-stt-attention-glance"
      );
      if (existing) existing.hidden = true;
      return;
    }
    const glance = ensureSettingsVoiceSttAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-voice-stt-attention-glance-text"
    );
    const voiceToggle = document.getElementById(
      "discord-voice-stt-enabled-toggle"
    );
    const enabled = !!(voiceToggle && voiceToggle.checked);
    if (enabled) {
      glance.hidden = true;
      glance.classList.remove("is-off");
      return;
    }
    glance.hidden = false;
    glance.classList.add("is-off");
    if (text) text.textContent = "Voice · Off · enable voice STT";
    glance.title =
      "Discord voice STT is off. Click to focus the enable toggle";
    glance.setAttribute(
      "aria-label",
      "Discord voice STT is off. Click to focus the enable toggle"
    );
  }

  function wireSettingsVoiceSttAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsVoiceSttAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsVoiceSttAttentionWired = "1";
    const activate = () => {
      const toggle = document.getElementById(
        "discord-voice-stt-enabled-toggle"
      );
      if (toggle) {
        try {
          toggle.focus();
        } catch (_) {
          /* ignore */
        }
        if (typeof toggle.scrollIntoView === "function") {
          try {
            toggle.scrollIntoView({ block: "nearest", behavior: "smooth" });
          } catch (_) {
            /* ignore */
          }
        }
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

  /**
   * Local AI agent attention glance in Product settings.
   * Visible when Settings is open and AI is Off — click focuses the enable toggle.
   */
  function ensureSettingsAiAttentionGlance() {
    const wrap = document.getElementById("product-setting");
    const aiToggle = document.getElementById("ai-agent-enabled-toggle");
    const aiLabel = aiToggle?.closest?.(".setting-toggle");
    let glance = document.getElementById("settings-ai-attention-glance");
    if (!glance) {
      glance = document.createElement("button");
      glance.type = "button";
      glance.id = "settings-ai-attention-glance";
      glance.className = "settings-ai-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-ai-attention-glance-text"></span>';
      if (aiLabel) {
        aiLabel.insertAdjacentElement("beforebegin", glance);
      } else if (wrap) {
        wrap.insertAdjacentElement("afterbegin", glance);
      } else {
        return null;
      }
      wireSettingsAiAttentionGlanceClick(glance);
    } else if (aiLabel && glance.nextElementSibling !== aiLabel) {
      aiLabel.insertAdjacentElement("beforebegin", glance);
    }
    return glance;
  }

  function applySettingsAiAttentionGlanceState() {
    if (!isSettingsModalOpen()) {
      const existing = document.getElementById("settings-ai-attention-glance");
      if (existing) existing.hidden = true;
      return;
    }
    const glance = ensureSettingsAiAttentionGlance();
    if (!glance) return;
    const text = document.getElementById("settings-ai-attention-glance-text");
    const aiToggle = document.getElementById("ai-agent-enabled-toggle");
    const enabled = !!(aiToggle && aiToggle.checked);
    if (enabled) {
      glance.hidden = true;
      glance.classList.remove("is-off");
      return;
    }
    glance.hidden = false;
    glance.classList.add("is-off");
    if (text) text.textContent = "AI · Off · enable local AI";
    glance.title =
      "Local AI agent is off (monitor-only). Click to focus the enable toggle";
    glance.setAttribute(
      "aria-label",
      "Local AI agent is off (monitor-only). Click to focus the enable toggle"
    );
  }

  function wireSettingsAiAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsAiAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsAiAttentionWired = "1";
    const activate = () => {
      const toggle = document.getElementById("ai-agent-enabled-toggle");
      if (toggle) {
        try {
          toggle.focus();
        } catch (_) {
          /* ignore */
        }
        if (typeof toggle.scrollIntoView === "function") {
          try {
            toggle.scrollIntoView({ block: "nearest", behavior: "smooth" });
          } catch (_) {
            /* ignore */
          }
        }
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

  /**
   * Compact Menu bar / CPU window attention glance in Product settings.
   * Visible when Settings is open and either compact toggle is On — click focuses
   * the first On toggle (menu bar preferred).
   */
  function ensureSettingsCompactAttentionGlance() {
    const wrap = document.getElementById("product-setting");
    const menuToggle = document.getElementById("menu-bar-compact-toggle");
    const menuLabel = menuToggle?.closest?.(".setting-toggle");
    let glance = document.getElementById("settings-compact-attention-glance");
    if (!glance) {
      glance = document.createElement("button");
      glance.type = "button";
      glance.id = "settings-compact-attention-glance";
      glance.className = "settings-compact-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-compact-attention-glance-text"></span>';
      if (menuLabel) {
        menuLabel.insertAdjacentElement("beforebegin", glance);
      } else if (wrap) {
        wrap.insertAdjacentElement("beforeend", glance);
      } else {
        return null;
      }
      wireSettingsCompactAttentionGlanceClick(glance);
    } else if (menuLabel && glance.nextElementSibling !== menuLabel) {
      menuLabel.insertAdjacentElement("beforebegin", glance);
    }
    return glance;
  }

  function applySettingsCompactAttentionGlanceState() {
    if (!isSettingsModalOpen()) {
      const existing = document.getElementById(
        "settings-compact-attention-glance"
      );
      if (existing) existing.hidden = true;
      return;
    }
    const glance = ensureSettingsCompactAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-compact-attention-glance-text"
    );
    const menuToggle = document.getElementById("menu-bar-compact-toggle");
    const windowToggle = document.getElementById("cpu-window-compact-toggle");
    const menuOn = !!(menuToggle && menuToggle.checked);
    const windowOn = !!(windowToggle && windowToggle.checked);
    if (!menuOn && !windowOn) {
      glance.hidden = true;
      glance.classList.remove("is-on");
      return;
    }
    glance.hidden = false;
    glance.classList.add("is-on");
    let label = "Compact · On · expand for full UI";
    if (menuOn && windowOn) {
      label = "Compact · Menu · Window · expand for full UI";
    } else if (menuOn) {
      label = "Compact · Menu bar On · expand for full UI";
    } else {
      label = "Compact · CPU window On · expand for full UI";
    }
    if (text) text.textContent = label;
    glance.title =
      "Compact mode is on. Click to focus the compact toggle (turn off for full UI)";
    glance.setAttribute(
      "aria-label",
      "Compact mode is on. Click to focus compact Menu bar or CPU window toggle"
    );
  }

  function wireSettingsCompactAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsCompactAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsCompactAttentionWired = "1";
    const activate = () => {
      const menuToggle = document.getElementById("menu-bar-compact-toggle");
      const windowToggle = document.getElementById("cpu-window-compact-toggle");
      const toggle =
        menuToggle && menuToggle.checked
          ? menuToggle
          : windowToggle && windowToggle.checked
            ? windowToggle
            : menuToggle || windowToggle;
      if (toggle) {
        try {
          toggle.focus();
        } catch (_) {
          /* ignore */
        }
        if (typeof toggle.scrollIntoView === "function") {
          try {
            toggle.scrollIntoView({ block: "nearest", behavior: "smooth" });
          } catch (_) {
            /* ignore */
          }
        }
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

  /**
   * Agent judge attention glance in Product settings.
   * Visible when Settings is open and judge is Off — click focuses the enable toggle.
   */
  function ensureSettingsJudgeAttentionGlance() {
    const wrap = document.getElementById("product-setting");
    const judgeToggle = document.getElementById("agent-judge-enabled-toggle");
    const judgeLabel = judgeToggle?.closest?.(".setting-toggle");
    let glance = document.getElementById("settings-judge-attention-glance");
    if (!glance) {
      glance = document.createElement("button");
      glance.type = "button";
      glance.id = "settings-judge-attention-glance";
      glance.className = "settings-judge-attention-glance";
      glance.hidden = true;
      glance.innerHTML =
        '<span id="settings-judge-attention-glance-text"></span>';
      if (judgeLabel) {
        judgeLabel.insertAdjacentElement("beforebegin", glance);
      } else if (wrap) {
        const aiNote = wrap.querySelector(".setting-note");
        if (aiNote) {
          aiNote.insertAdjacentElement("afterend", glance);
        } else {
          wrap.insertAdjacentElement("afterbegin", glance);
        }
      } else {
        return null;
      }
      wireSettingsJudgeAttentionGlanceClick(glance);
    } else if (judgeLabel && glance.nextElementSibling !== judgeLabel) {
      judgeLabel.insertAdjacentElement("beforebegin", glance);
    }
    return glance;
  }

  function applySettingsJudgeAttentionGlanceState() {
    if (!isSettingsModalOpen()) {
      const existing = document.getElementById(
        "settings-judge-attention-glance"
      );
      if (existing) existing.hidden = true;
      return;
    }
    const glance = ensureSettingsJudgeAttentionGlance();
    if (!glance) return;
    const text = document.getElementById(
      "settings-judge-attention-glance-text"
    );
    const judgeToggle = document.getElementById("agent-judge-enabled-toggle");
    const enabled = !!(judgeToggle && judgeToggle.checked);
    if (enabled) {
      glance.hidden = true;
      glance.classList.remove("is-off");
      return;
    }
    glance.hidden = false;
    glance.classList.add("is-off");
    if (text) text.textContent = "Judge · Off · enable agent judge";
    glance.title = "Agent judge is off. Click to focus the enable toggle";
    glance.setAttribute(
      "aria-label",
      "Agent judge is off. Click to focus the enable toggle"
    );
  }

  function wireSettingsJudgeAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.settingsJudgeAttentionWired === "1") {
      return;
    }
    glance.dataset.settingsJudgeAttentionWired = "1";
    const activate = () => {
      const toggle = document.getElementById("agent-judge-enabled-toggle");
      if (toggle) {
        try {
          toggle.focus();
        } catch (_) {
          /* ignore */
        }
        if (typeof toggle.scrollIntoView === "function") {
          try {
            toggle.scrollIntoView({ block: "nearest", behavior: "smooth" });
          } catch (_) {
            /* ignore */
          }
        }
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

  /**
   * Settings Product toolbar keyboard — focus a toggle or action, then ←→ /
   * h l / Home/End (theme-list / filter-chip parity). Space toggles checkboxes;
   * Enter/Space keep Help / Reset. Open Help sheet joins the chain; Esc closes.
   */
  function wireProductSettingToolbarKeyboard(wrap) {
    if (!wrap) return;
    ensureProductSettingKbStyles();
    updateProductSettingKbHint(wrap);
    refreshProductSettingRovingTabindex(wrap);
    if (wrap.dataset.productSettingKbWired === "1") return;
    wrap.dataset.productSettingKbWired = "1";
    wrap.setAttribute("role", "toolbar");
    if (!wrap.getAttribute("aria-label")) {
      wrap.setAttribute("aria-label", "Product settings");
    }
    wrap.addEventListener("focusin", (e) => {
      const controls = getProductSettingControls(wrap);
      if (controls.includes(e.target)) {
        refreshProductSettingRovingTabindex(wrap, e.target);
        updateProductSettingKbHint(wrap);
      }
    });
    wrap.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const controls = getProductSettingControls(wrap);
      if (!controls.length) return;
      const active = document.activeElement;
      const idx = controls.indexOf(active);
      if (idx < 0) return;
      if (e.key === "Escape") {
        if (active?.id === "settings-help-sheet" || isSettingsHelpSheetOpen()) {
          if (closeSettingsHelpSheet(true)) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
        return;
      }
      if (
        active?.id === "settings-help-sheet" &&
        (e.key === "Enter" || e.key === " " || e.key === "c" || e.key === "C")
      ) {
        e.preventDefault();
        e.stopPropagation();
        copySettingsHelpSheet(active);
        return;
      }
      const forward =
        e.key === "ArrowRight" ||
        e.key === "l" ||
        e.key === "ArrowDown" ||
        e.key === "j";
      const back =
        e.key === "ArrowLeft" ||
        e.key === "h" ||
        e.key === "ArrowUp" ||
        e.key === "k";
      let next = -1;
      if (forward) {
        if (idx === controls.length - 1) {
          if (tryChainSettingsSectionFocus(wrap.closest("section") || wrap, 1)) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        next = idx + 1;
      } else if (back) {
        if (idx === 0) {
          if (tryChainSettingsSectionFocus(wrap.closest("section") || wrap, -1)) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        next = idx - 1;
      } else if (e.key === "Home") {
        next = 0;
      } else if (e.key === "End") {
        next = controls.length - 1;
      } else {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (next === idx) return;
      refreshProductSettingRovingTabindex(wrap, controls[next]);
      controls[next].focus();
    });
  }

  /** Appearance → Product → Credentials in Settings modal (visible sections only). */
  function getSettingsModalSections() {
    const modal = document.getElementById("settings-modal");
    if (!modal) return [];
    const selectors = [
      'section[aria-labelledby="settings-appearance-heading"]',
      'section[aria-labelledby="settings-product-heading"]',
      'section[aria-labelledby="settings-credentials-heading"]',
    ];
    return selectors
      .map((sel) => modal.querySelector(sel))
      .filter((el) => {
        if (!el) return false;
        return el.getClientRects().length > 0 || modal.contains(el);
      });
  }

  function getSettingsSectionToolbarItems(section) {
    if (!section) return [];
    const headingId = section.getAttribute("aria-labelledby");
    if (headingId === "settings-appearance-heading") {
      return getAppearanceSettingControls(section);
    }
    if (headingId === "settings-product-heading") {
      const wrap = section.querySelector("#product-setting") || section;
      return getProductSettingControls(wrap);
    }
    if (headingId === "settings-credentials-heading") {
      return getCredentialsSectionToolbarItems(section);
    }
    return [];
  }

  function focusSettingsSectionToolbarItem(section, el) {
    if (!section || !el) return;
    const headingId = section.getAttribute("aria-labelledby");
    if (headingId === "settings-appearance-heading") {
      refreshAppearanceSettingRovingTabindex(section, el);
    } else if (headingId === "settings-product-heading") {
      const wrap = section.querySelector("#product-setting") || section;
      refreshProductSettingRovingTabindex(wrap, el);
    } else if (headingId === "settings-credentials-heading") {
      refreshCredentialsSectionRovingTabindex(section, el);
    }
    el.focus();
    if (
      (el.id === "discord-token-input" ||
        el.id === "perplexity-api-key-input" ||
        el.id === "brave-api-key-input" ||
        el.id === "redmine-url-input" ||
        el.id === "redmine-api-key-input" ||
        el.id === "mastodon-url-input" ||
        el.id === "mastodon-token-input" ||
        el.id === "mcp-url-input" ||
        el.id === "mcp-stdio-input" ||
        el.id === "browser-chromium-path-input" ||
        el.id === "browser-cdp-port-input" ||
        el.id === "cursor-agent-workspace-input" ||
        el.id === "cursor-agent-executable-input" ||
        el.id === "telegram-bot-token-input" ||
        el.id === "telegram-chat-id-input" ||
        el.id === "slack-webhook-input") &&
      typeof el.setSelectionRange === "function"
    ) {
      const len = (el.value || "").length;
      el.setSelectionRange(len, len);
    }
  }

  /** Settings header Close → first Appearance control. */
  function tryChainSettingsHeaderToAppearance() {
    const section = document.querySelector(
      'section[aria-labelledby="settings-appearance-heading"]'
    );
    if (!section) return false;
    const items = getAppearanceSettingControls(section);
    if (!items.length) return false;
    focusSettingsSectionToolbarItem(section, items[0]);
    return true;
  }

  /** First Appearance control ← Settings header Close (or CPU header Settings when modal open). */
  function tryChainSettingsAppearanceToHeader() {
    if (tryChainSettingsAppearanceToCpuHeader()) return true;
    const header = document.querySelector("#settings-modal .settings-header");
    if (!header) return false;
    const items = getModalHeaderToolbarItems(header, "settings-title", "close-settings");
    if (!items.length) return false;
    const target = items[items.length - 1];
    refreshModalHeaderRovingTabindex(header, "settings-title", "close-settings", target);
    target.focus();
    return true;
  }

  /** Last Credentials control → Settings header Close. */
  function tryChainSettingsCredentialsToHeader() {
    const header = document.querySelector("#settings-modal .settings-header");
    if (!header) return false;
    const items = getModalHeaderToolbarItems(header, "settings-title", "close-settings");
    if (!items.length) return false;
    const target = items[items.length - 1];
    refreshModalHeaderRovingTabindex(header, "settings-title", "close-settings", target);
    target.focus();
    return true;
  }

  /** Settings header title ← last Credentials control. */
  function tryChainSettingsHeaderToCredentials() {
    const section = document.querySelector(
      'section[aria-labelledby="settings-credentials-heading"]'
    );
    if (!section) return false;
    const items = getCredentialsSectionToolbarItems(section);
    if (!items.length) return false;
    const target = items[items.length - 1];
    focusSettingsSectionToolbarItem(section, target);
    return true;
  }

  /** Perplexity Clear last → footer version when Settings is open. */
  function tryChainPerplexitySettingsClearToFooter() {
    if (!isSettingsModalOpen()) return false;
    if (typeof window.tryChainFocusFooterVersion === "function") {
      return window.tryChainFocusFooterVersion();
    }
    return false;
  }

  /** Perplexity key first ← footer version when Settings is open. */
  function tryChainPerplexitySettingsKeyToFooter() {
    if (!isSettingsModalOpen()) return false;
    if (typeof window.tryChainFocusFooterVersion === "function") {
      return window.tryChainFocusFooterVersion();
    }
    return false;
  }

  /** Discord token first ← footer version when Settings is open. */
  function tryChainDiscordSettingsTokenToFooter() {
    if (!isSettingsModalOpen()) return false;
    if (typeof window.tryChainFocusFooterVersion === "function") {
      return window.tryChainFocusFooterVersion();
    }
    return false;
  }

  /** Discord View logs last → footer when it is the last Credentials control. */
  function tryChainDiscordSettingsViewLogsToFooter() {
    if (!isSettingsModalOpen()) return false;
    if (typeof window.tryChainFocusFooterVersion === "function") {
      return window.tryChainFocusFooterVersion();
    }
    return false;
  }

  /** Footer version ← Perplexity Clear when Settings is open. */
  function tryChainFooterVersionToPerplexitySettingsClearLast() {
    if (!isSettingsModalOpen()) return false;
    const section = document.querySelector(
      'section[aria-labelledby="settings-credentials-heading"]'
    );
    if (!section) return false;
    const clear = document.getElementById("perplexity-clear-key");
    if (!clear || !section.contains(clear) || clear.hidden || clear.disabled) {
      return false;
    }
    if (clear.getClientRects().length === 0 && clear.offsetParent === null) {
      return false;
    }
    refreshCredentialsSectionRovingTabindex(section, clear);
    clear.focus();
    return true;
  }

  /** Footer version ← Discord View logs when Settings is open (no Perplexity Clear). */
  function tryChainFooterVersionToDiscordSettingsViewLogsLast() {
    if (!isSettingsModalOpen()) return false;
    const section = document.querySelector(
      'section[aria-labelledby="settings-credentials-heading"]'
    );
    if (!section) return false;
    const viewLogs = document.getElementById("view-debug-log");
    if (
      !viewLogs ||
      !section.contains(viewLogs) ||
      viewLogs.hidden ||
      viewLogs.disabled
    ) {
      return false;
    }
    if (viewLogs.getClientRects().length === 0 && viewLogs.offsetParent === null) {
      return false;
    }
    refreshCredentialsSectionRovingTabindex(section, viewLogs);
    viewLogs.focus();
    return true;
  }

  /** Jump to first/last control in adjacent Settings section (+1 forward, -1 back). */
  function tryChainSettingsSectionFocus(currentSection, direction) {
    const sections = getSettingsModalSections();
    const secIdx = sections.indexOf(currentSection);
    if (secIdx < 0) return false;
    const targetIdx = secIdx + direction;
    if (targetIdx < 0 || targetIdx >= sections.length) return false;
    const targetSection = sections[targetIdx];
    const items = getSettingsSectionToolbarItems(targetSection);
    if (!items.length) return false;
    const target = direction > 0 ? items[0] : items[items.length - 1];
    focusSettingsSectionToolbarItem(targetSection, target);
    return true;
  }

  function credentialsInputAtMoveBoundary(input, direction) {
    if (!input || input.tagName !== "INPUT") return true;
    if (direction > 0) {
      const len = (input.value || "").length;
      return input.selectionStart === len && input.selectionEnd === len;
    }
    return input.selectionStart === 0 && input.selectionEnd === 0;
  }

  /** Discord token + Perplexity key controls in Settings Credentials (visible only). */
  function getCredentialsSectionToolbarItems(section) {
    if (!section) return [];
    const ids = [
      "discord-token-input",
      "discord-save-token",
      "discord-clear-token",
      "view-debug-log",
      "perplexity-api-key-input",
      "perplexity-save-key",
      "perplexity-clear-key",
      "brave-api-key-input",
      "brave-save-key",
      "brave-clear-key",
      "redmine-url-input",
      "redmine-api-key-input",
      "redmine-save",
      "redmine-clear",
      "mastodon-url-input",
      "mastodon-token-input",
      "mastodon-save",
      "mastodon-clear",
      "mcp-url-input",
      "mcp-stdio-input",
      "mcp-save",
      "mcp-clear",
      "browser-chromium-path-input",
      "browser-cdp-port-input",
      "browser-save",
      "browser-clear",
      "cursor-agent-workspace-input",
      "cursor-agent-executable-input",
      "cursor-agent-save",
      "cursor-agent-clear",
      "telegram-bot-token-input",
      "telegram-chat-id-input",
      "telegram-save",
      "telegram-clear",
      "slack-webhook-input",
      "slack-save",
      "slack-clear",
    ];
    return ids
      .map((id) => document.getElementById(id))
      .filter((el) => {
        if (!el || !section.contains(el)) return false;
        if (el.hidden || el.disabled) return false;
        return el.getClientRects().length > 0 || section.contains(el);
      });
  }

  function refreshCredentialsSectionRovingTabindex(section, preferred) {
    const items = getCredentialsSectionToolbarItems(section);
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

  /* Settings Credentials: Tab-first section tip (Ollama / Discord parity). */
  /** How to move across Credentials controls when Settings is open. */
  const CREDENTIALS_SECTION_KB_HINT =
    "Tab Discord · Perplexity · ← → / h l · Home/End · arrows at token/key edges · Discord ↑ header · Perplexity ↑ icon · Clear/View logs → footer · else Product";

  function ensureCredentialsSectionKbStyles() {
    if (document.getElementById("mac-stats-credentials-section-kb-styles")) return;
    const style = document.createElement("style");
    style.id = "mac-stats-credentials-section-kb-styles";
    style.textContent = `
      .credentials-section-kb-hint {
        margin: 8px 0 0;
        font-size: 11px;
        /* Was opacity 0.72 on inherit (~88% ink) → ~63% ink on the near-white wash. */
        color: color-mix(in srgb, #0c0c10 63%, #ffffff);
        opacity: 1;
      }
      body.theme-data-poster .credentials-section-kb-hint,
      body.theme-dark .credentials-section-kb-hint {
        /* Mix on #0b0b10 (was early #0e0e14). */
        color: color-mix(in srgb, #ffffff 66%, #0b0b10);
        opacity: 1;
      }
      .credentials-section-kb-hint[hidden] {
        display: none !important;
      }
    `;
    document.head.appendChild(style);
  }

  /**
   * Theme HTML ships the hint at the end of the Credentials section.
   * It stays hidden until Settings is open. Create it only on older shells.
   */
  function ensureCredentialsSectionKbHint(section) {
    if (!section) return;
    let hint = section.querySelector(":scope > .credentials-section-kb-hint");
    if (!isSettingsModalOpen()) {
      if (hint) hint.hidden = true;
      return;
    }
    const items = getCredentialsSectionToolbarItems(section);
    if (items.length < 2) {
      if (hint) hint.hidden = true;
      return;
    }
    if (!hint) {
      hint = document.createElement("div");
      hint.className = "credentials-section-kb-hint";
      hint.setAttribute("aria-hidden", "true");
      hint.hidden = true;
      section.appendChild(hint);
    }
    hint.hidden = false;
    hint.textContent = CREDENTIALS_SECTION_KB_HINT;
  }

  /**
   * Settings Credentials section toolbar keyboard — focus Discord token · Save ·
   * Clear · View logs · Perplexity key · Save · Clear, then ←→ / h l / Home/End
   * (Discord / Perplexity subsection parity).
   */
  function wireCredentialsSectionToolbarKeyboard(section) {
    if (!section) return;
    ensureCredentialsSectionKbStyles();
    ensureCredentialsSectionKbHint(section);
    refreshCredentialsSectionRovingTabindex(section);
    if (section.dataset.credentialsSectionKbWired === "1") return;
    section.dataset.credentialsSectionKbWired = "1";
    section.setAttribute("role", "toolbar");
    if (!section.getAttribute("aria-label")) {
      section.setAttribute("aria-label", "Credentials settings");
    }
    section.addEventListener("focusin", (e) => {
      const controls = getCredentialsSectionToolbarItems(section);
      if (controls.includes(e.target)) {
        refreshCredentialsSectionRovingTabindex(section, e.target);
        ensureCredentialsSectionKbHint(section);
      }
    });
    section.addEventListener(
      "keydown",
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const controls = getCredentialsSectionToolbarItems(section);
        if (!controls.length) return;
        const idx = controls.indexOf(document.activeElement);
        if (idx < 0) return;
        const active = controls[idx];
        if (e.key === "Enter" || e.key === " ") {
          if (
            active?.id === "discord-token-input" ||
            active?.id === "discord-save-token" ||
            active?.id === "discord-clear-token" ||
            active?.id === "view-debug-log" ||
            active?.id === "perplexity-api-key-input" ||
            active?.id === "perplexity-save-key" ||
            active?.id === "perplexity-clear-key" ||
            active?.id === "brave-api-key-input" ||
            active?.id === "brave-save-key" ||
            active?.id === "brave-clear-key" ||
            active?.id === "redmine-url-input" ||
            active?.id === "redmine-api-key-input" ||
            active?.id === "redmine-save" ||
            active?.id === "redmine-clear" ||
            active?.id === "mastodon-url-input" ||
            active?.id === "mastodon-token-input" ||
            active?.id === "mastodon-save" ||
            active?.id === "mastodon-clear" ||
            active?.id === "mcp-url-input" ||
            active?.id === "mcp-stdio-input" ||
            active?.id === "mcp-save" ||
            active?.id === "mcp-clear" ||
            active?.id === "browser-chromium-path-input" ||
            active?.id === "browser-cdp-port-input" ||
            active?.id === "browser-save" ||
            active?.id === "browser-clear" ||
            active?.id === "cursor-agent-workspace-input" ||
            active?.id === "cursor-agent-executable-input" ||
            active?.id === "cursor-agent-save" ||
            active?.id === "cursor-agent-clear" ||
            active?.id === "telegram-bot-token-input" ||
            active?.id === "telegram-chat-id-input" ||
            active?.id === "telegram-save" ||
            active?.id === "telegram-clear" ||
            active?.id === "slack-webhook-input" ||
            active?.id === "slack-save" ||
            active?.id === "slack-clear"
          ) {
            return;
          }
        }
        let next = -1;
        const forward =
          e.key === "ArrowRight" ||
          e.key === "l" ||
          e.key === "ArrowDown" ||
          e.key === "j";
        const back =
          e.key === "ArrowLeft" ||
          e.key === "h" ||
          e.key === "ArrowUp" ||
          e.key === "k";
        const isCredInput =
          active?.id === "discord-token-input" ||
          active?.id === "perplexity-api-key-input" ||
          active?.id === "brave-api-key-input" ||
          active?.id === "redmine-url-input" ||
          active?.id === "redmine-api-key-input" ||
          active?.id === "mastodon-url-input" ||
          active?.id === "mastodon-token-input" ||
          active?.id === "mcp-url-input" ||
          active?.id === "mcp-stdio-input" ||
          active?.id === "browser-chromium-path-input" ||
          active?.id === "browser-cdp-port-input" ||
          active?.id === "cursor-agent-workspace-input" ||
          active?.id === "cursor-agent-executable-input" ||
          active?.id === "telegram-bot-token-input" ||
          active?.id === "telegram-chat-id-input" ||
          active?.id === "slack-webhook-input";
        if (forward) {
          if (isCredInput && !credentialsInputAtMoveBoundary(active, 1)) {
            return;
          }
          if (idx === controls.length - 1) {
            if (
              (active?.id === "perplexity-clear-key" ||
                active?.id === "brave-clear-key" ||
                active?.id === "redmine-clear" ||
                active?.id === "mastodon-clear" ||
                active?.id === "mcp-clear" ||
                active?.id === "browser-clear" ||
                active?.id === "cursor-agent-clear") &&
              tryChainPerplexitySettingsClearToFooter()
            ) {
              e.preventDefault();
              e.stopPropagation();
            } else if (
              active?.id === "view-debug-log" &&
              tryChainDiscordSettingsViewLogsToFooter()
            ) {
              e.preventDefault();
              e.stopPropagation();
            } else if (tryChainSettingsCredentialsToHeader()) {
              e.preventDefault();
              e.stopPropagation();
            }
            return;
          }
          next = idx + 1;
        } else if (back) {
          if (isCredInput && !credentialsInputAtMoveBoundary(active, -1)) {
            return;
          }
          if (
            active?.id === "perplexity-api-key-input" &&
            typeof window.tryChainPerplexitySettingsToIconLine === "function" &&
            window.tryChainPerplexitySettingsToIconLine()
          ) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (
            active?.id === "perplexity-api-key-input" &&
            tryChainPerplexitySettingsKeyToFooter()
          ) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (
            active?.id === "discord-token-input" &&
            tryChainCredentialsDiscordTokenToCpuHeaderSettings()
          ) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (
            active?.id === "discord-token-input" &&
            typeof window.tryChainDiscordSettingsToIconLine === "function" &&
            window.tryChainDiscordSettingsToIconLine()
          ) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (
            active?.id === "discord-token-input" &&
            tryChainDiscordSettingsTokenToFooter()
          ) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (idx === 0) {
            if (tryChainSettingsSectionFocus(section, -1)) {
              e.preventDefault();
              e.stopPropagation();
            }
            return;
          }
          next = idx - 1;
        } else if (e.key === "Home") {
          next = 0;
        } else if (e.key === "End") {
          next = controls.length - 1;
        } else {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (next === idx) return;
        refreshCredentialsSectionRovingTabindex(section, controls[next]);
        controls[next].focus();
        if (
          (controls[next]?.id === "discord-token-input" ||
            controls[next]?.id === "perplexity-api-key-input" ||
            controls[next]?.id === "brave-api-key-input" ||
            controls[next]?.id === "redmine-url-input" ||
            controls[next]?.id === "redmine-api-key-input" ||
            controls[next]?.id === "mastodon-url-input" ||
            controls[next]?.id === "mastodon-token-input" ||
            controls[next]?.id === "mcp-url-input" ||
            controls[next]?.id === "mcp-stdio-input" ||
            controls[next]?.id === "browser-chromium-path-input" ||
            controls[next]?.id === "browser-cdp-port-input" ||
            controls[next]?.id === "cursor-agent-workspace-input" ||
            controls[next]?.id === "cursor-agent-executable-input" ||
            controls[next]?.id === "telegram-bot-token-input" ||
            controls[next]?.id === "telegram-chat-id-input" ||
            controls[next]?.id === "slack-webhook-input") &&
          typeof controls[next].setSelectionRange === "function"
        ) {
          const len = (controls[next].value || "").length;
          controls[next].setSelectionRange(len, len);
        }
      },
      true
    );
  }

  function initThemePicker() {
    // New: one-click list of themes
    const themeList = document.getElementById("theme-list");
    if (themeList) {
      const savedTheme = getSavedTheme();
      const buttons = themeList.querySelectorAll("[data-theme]");
      buttons.forEach((btn) => {
        const theme = btn.getAttribute("data-theme");

        if (theme === savedTheme) {
          btn.setAttribute("aria-current", "true");
        } else {
          btn.removeAttribute("aria-current");
        }

        btn.addEventListener("click", () => {
          applyTheme(theme);
        });
      });
      const appearanceSection = themeList.closest(
        'section[aria-labelledby="settings-appearance-heading"]'
      );
      if (appearanceSection) {
        wireAppearanceSettingToolbarKeyboard(appearanceSection);
      } else {
        wireThemeListToolbarKeyboard(themeList);
      }
      return;
    }

    // Fallback: legacy select
    const themeSelect = document.getElementById("theme-select");
    if (!themeSelect) return;

    const savedTheme = getSavedTheme();
    themeSelect.value = savedTheme;

    themeSelect.addEventListener("change", (e) => {
      applyTheme(e.target.value);
    });
  }

  function initRefresh() {
    const refreshBtn = document.getElementById("refresh-btn");
    if (!refreshBtn) return;

    let metricsRefreshBusy = false;

    refreshBtn.addEventListener("click", async () => {
      if (
        metricsRefreshBusy ||
        refreshBtn.disabled ||
        refreshBtn.classList.contains("is-just-saved")
      ) {
        return;
      }
      if (typeof window.refreshData !== "function") return;

      metricsRefreshBusy = true;
      const idleLabel = refreshBtn._saveFlashOriginalLabel || refreshBtn.textContent || "↻";
      refreshBtn._saveFlashOriginalLabel = idleLabel;
      refreshBtn.disabled = true;
      refreshBtn.classList.remove("is-just-saved");
      refreshBtn.classList.add("is-refreshing");
      refreshBtn.title = "Refreshing…";
      refreshBtn.setAttribute("aria-busy", "true");

      let ok = false;
      try {
        if (typeof window.__macStatsUnparkHistoryGpu === "function") {
          window.__macStatsUnparkHistoryGpu();
        }
        await window.refreshData();
        ok = true;
      } catch (e) {
        console.error("metrics refresh failed", e);
      } finally {
        metricsRefreshBusy = false;
        refreshBtn.classList.remove("is-refreshing");
        refreshBtn.removeAttribute("aria-busy");
        refreshBtn.disabled = false;
        if (ok) {
          if (typeof window.flashSaveButton === "function") {
            window.flashSaveButton(refreshBtn, { savedLabel: "✓", durationMs: 1200 });
          } else {
            refreshBtn.classList.add("is-just-saved");
            refreshBtn.textContent = "✓";
            setTimeout(() => {
              refreshBtn.classList.remove("is-just-saved");
              refreshBtn.textContent = idleLabel;
              refreshBtn._saveFlashOriginalLabel = null;
            }, 1200);
          }
          refreshBtn.title = "Refreshed";
          setTimeout(() => {
            if (!refreshBtn.classList.contains("is-just-saved")) {
              refreshBtn.title = "Refresh";
            }
          }, 1300);
        } else {
          refreshBtn.textContent = idleLabel;
          refreshBtn._saveFlashOriginalLabel = null;
          refreshBtn.title = "Refresh";
        }
      }
    });
  }

  /** Brief Saved flash on a Settings toggle label (save-button feedback). */
  function flashToggleLabelSaved(toggle) {
    const label = toggle?.closest?.(".setting-toggle")?.querySelector(".toggle-label");
    if (!label || label.classList.contains("is-just-saved")) return;
    const original = label._saveFlashOriginalLabel || label.textContent || "";
    label._saveFlashOriginalLabel = original;
    label.classList.add("is-just-saved");
    label.textContent = "Saved";
    clearTimeout(label._saveFlashTimer);
    label._saveFlashTimer = setTimeout(() => {
      label.classList.remove("is-just-saved");
      label.textContent = original;
    }, 1600);
  }

  function initProductToggles() {
    const aiToggle = document.getElementById("ai-agent-enabled-toggle");
    const judgeToggle = document.getElementById("agent-judge-enabled-toggle");
    const judgeFailureOnlyToggle = document.getElementById(
      "agent-judge-failure-only-toggle"
    );
    const downloadsToggle = document.getElementById(
      "downloads-organizer-enabled-toggle"
    );
    const oriToggle = document.getElementById("ori-lifecycle-enabled-toggle");
    const havingFunToggle = document.getElementById("having-fun-enabled-toggle");
    const voiceSttToggle = document.getElementById(
      "discord-voice-stt-enabled-toggle"
    );
    const compactToggle = document.getElementById("menu-bar-compact-toggle");
    const cpuWindowCompactToggle = document.getElementById("cpu-window-compact-toggle");
    const helpBtn = document.getElementById("settings-help-btn");
    const resetBtn = document.getElementById("settings-reset-defaults-btn");
    const helpSheet = document.getElementById("settings-help-sheet");
    if (
      !aiToggle &&
      !judgeToggle &&
      !judgeFailureOnlyToggle &&
      !downloadsToggle &&
      !oriToggle &&
      !havingFunToggle &&
      !voiceSttToggle &&
      !compactToggle &&
      !cpuWindowCompactToggle &&
      !helpBtn &&
      !resetBtn
    ) {
      return;
    }

    const syncJudgeFailureOnlyEnabled = () => {
      if (!judgeFailureOnlyToggle) return;
      const on = !!(judgeToggle && judgeToggle.checked);
      judgeFailureOnlyToggle.disabled = !on;
      const label = judgeFailureOnlyToggle
        .closest?.(".setting-toggle")
        ?.querySelector(".toggle-label");
      if (label) {
        label.classList.toggle("is-judge-off", !on);
        label.style.opacity = "";
      }
    };

    /**
     * Load Product toggle state from the backend.
     * Open path: AI visibility from localStorage (no get_ai_agent_enabled).
     * Full fan-out waits for Settings open so open does not stack 8+ IPC (#14).
     */
    async function loadProductToggleStates(opts) {
      const aiOnly = !!(opts && opts.aiOnly);
      // Open / resume AI-only: localStorage seed — no IPC (#14).
      if (aiOnly) {
        applyAiUiVisibilityFromLocalStorage();
        return;
      }
      // Parked: skip product-toggle IPC + glance paint (#14).
      if (uiWorkPaused()) return;
      try {
        const invoke = getInvoke();
        if (!invoke) return;
        if (aiToggle) {
          aiToggle.checked = !!(await invoke("get_ai_agent_enabled"));
          if (uiWorkPaused()) return;
          persistAiAgentEnabledLocal(aiToggle.checked);
          applyAiUiVisibility(aiToggle.checked);
          applySettingsAiAttentionGlanceState();
        } else {
          applyAiUiVisibility(true);
        }

        if (judgeToggle) {
          if (uiWorkPaused()) return;
          judgeToggle.checked = !!(await invoke("get_agent_judge_enabled"));
        }
        if (judgeFailureOnlyToggle) {
          if (uiWorkPaused()) return;
          judgeFailureOnlyToggle.checked = !!(await invoke(
            "get_agent_judge_on_failure_only"
          ));
        }
        if (uiWorkPaused()) return;
        syncJudgeFailureOnlyEnabled();
        applySettingsJudgeAttentionGlanceState();
        if (downloadsToggle) {
          if (uiWorkPaused()) return;
          const st = await invoke("get_downloads_organizer_status");
          if (uiWorkPaused()) return;
          downloadsToggle.checked = !!(st && st.enabled);
        }
        applySettingsDownloadsAttentionGlanceState();
        if (oriToggle) {
          if (uiWorkPaused()) return;
          oriToggle.checked = !!(await invoke("get_ori_lifecycle_enabled"));
          if (uiWorkPaused()) return;
        }
        applySettingsOriAttentionGlanceState();
        if (havingFunToggle) {
          if (uiWorkPaused()) return;
          havingFunToggle.checked = !!(await invoke("get_having_fun_enabled"));
          if (uiWorkPaused()) return;
        }
        applySettingsHavingFunAttentionGlanceState();
        if (voiceSttToggle) {
          if (uiWorkPaused()) return;
          voiceSttToggle.checked = !!(await invoke(
            "get_discord_voice_stt_enabled"
          ));
          if (uiWorkPaused()) return;
        }
        applySettingsVoiceSttAttentionGlanceState();
        if (compactToggle) {
          if (uiWorkPaused()) return;
          compactToggle.checked = !!(await invoke("get_menu_bar_compact"));
          if (uiWorkPaused()) return;
        }
        if (cpuWindowCompactToggle) {
          if (uiWorkPaused()) return;
          const windowCompact = !!(await invoke("get_cpu_window_compact"));
          if (uiWorkPaused()) return;
          cpuWindowCompactToggle.checked = windowCompact;
          // Backend sync for Compact (open path uses localStorage only, #14).
          try {
            localStorage.setItem(
              "cpu_window_compact",
              windowCompact ? "true" : "false"
            );
          } catch (_) {
            /* localStorage optional */
          }
          document.body.classList.toggle("cpu-window-compact", windowCompact);
          if (
            windowCompact &&
            typeof window.applyCpuWindowCompactLayout === "function"
          ) {
            window.applyCpuWindowCompactLayout(true);
          }
        }
        applySettingsCompactAttentionGlanceState();
        applySettingsAiAttentionGlanceState();
      } catch (e) {
        console.warn("product toggles load", e);
      }
    }

    // Open: AI visibility from localStorage. Full toggles when Settings opens (#14).
    applyAiUiVisibilityFromLocalStorage();
    window.__macStatsLoadProductToggleStates = (opts) =>
      loadProductToggleStates(opts || { aiOnly: false });
    window.__macStatsLoadProductToggleStatesAiOnly = () =>
      loadProductToggleStates({ aiOnly: true });
    window.__macStatsApplyAiUiFromLocal = applyAiUiVisibilityFromLocalStorage;
    window.__macStatsPersistAiAgentEnabledLocal = persistAiAgentEnabledLocal;
    window.__macStatsReadAiAgentEnabledLocal = readAiAgentEnabledLocal;

    if (aiToggle) {
      aiToggle.addEventListener("change", async () => {
        try {
          const invoke = getInvoke();
          if (!invoke) return;
          const v = await invoke("set_ai_agent_enabled", { enabled: aiToggle.checked });
          persistAiAgentEnabledLocal(!!v);
          if (uiWorkPaused()) return;
          applyAiUiVisibility(!!v);
          applySettingsAiAttentionGlanceState();
          flashToggleLabelSaved(aiToggle);
        } catch (e) {
          console.error(e);
          alert("Could not save aiAgentEnabled: " + e);
        }
      });
    }
    if (judgeToggle) {
      judgeToggle.addEventListener("change", async () => {
        try {
          const invoke = getInvoke();
          if (!invoke) return;
          await invoke("set_agent_judge_enabled", {
            enabled: judgeToggle.checked,
          });
          syncJudgeFailureOnlyEnabled();
          applySettingsJudgeAttentionGlanceState();
          flashToggleLabelSaved(judgeToggle);
        } catch (e) {
          console.error(e);
          alert("Could not save agentJudgeEnabled: " + e);
        }
      });
    }
    if (judgeFailureOnlyToggle) {
      judgeFailureOnlyToggle.addEventListener("change", async () => {
        try {
          const invoke = getInvoke();
          if (!invoke) return;
          await invoke("set_agent_judge_on_failure_only", {
            onFailureOnly: judgeFailureOnlyToggle.checked,
          });
          flashToggleLabelSaved(judgeFailureOnlyToggle);
        } catch (e) {
          console.error(e);
          alert("Could not save agentJudgeOnFailureOnly: " + e);
        }
      });
    }
    if (downloadsToggle) {
      downloadsToggle.addEventListener("change", async () => {
        try {
          const invoke = getInvoke();
          if (!invoke) return;
          await invoke("set_downloads_organizer_settings", {
            patch: { enabled: !!downloadsToggle.checked },
          });
          applySettingsDownloadsAttentionGlanceState();
          flashToggleLabelSaved(downloadsToggle);
        } catch (e) {
          console.error(e);
          alert("Could not save downloadsOrganizerEnabled: " + e);
        }
      });
    }
    if (oriToggle) {
      oriToggle.addEventListener("change", async () => {
        try {
          const invoke = getInvoke();
          if (!invoke) return;
          await invoke("set_ori_lifecycle_enabled", {
            enabled: !!oriToggle.checked,
          });
          applySettingsOriAttentionGlanceState();
          flashToggleLabelSaved(oriToggle);
        } catch (e) {
          console.error(e);
          alert("Could not save oriLifecycleEnabled: " + e);
        }
      });
    }
    if (havingFunToggle) {
      havingFunToggle.addEventListener("change", async () => {
        try {
          const invoke = getInvoke();
          if (!invoke) return;
          await invoke("set_having_fun_enabled", {
            enabled: !!havingFunToggle.checked,
          });
          applySettingsHavingFunAttentionGlanceState();
          flashToggleLabelSaved(havingFunToggle);
        } catch (e) {
          console.error(e);
          alert("Could not save havingFunEnabled: " + e);
        }
      });
    }
    if (voiceSttToggle) {
      voiceSttToggle.addEventListener("change", async () => {
        try {
          const invoke = getInvoke();
          if (!invoke) return;
          await invoke("set_discord_voice_stt_enabled", {
            enabled: !!voiceSttToggle.checked,
          });
          applySettingsVoiceSttAttentionGlanceState();
          flashToggleLabelSaved(voiceSttToggle);
        } catch (e) {
          console.error(e);
          alert("Could not save discordVoiceSttEnabled: " + e);
        }
      });
    }
    if (compactToggle) {
      compactToggle.addEventListener("change", async () => {
        try {
          const invoke = getInvoke();
          if (!invoke) return;
          await invoke("set_menu_bar_compact", { compact: compactToggle.checked });
          applySettingsCompactAttentionGlanceState();
          flashToggleLabelSaved(compactToggle);
        } catch (e) {
          console.error(e);
        }
      });
    }
    if (cpuWindowCompactToggle) {
      cpuWindowCompactToggle.addEventListener("change", async () => {
        try {
          const invoke = getInvoke();
          if (!invoke) return;
          const on = !!cpuWindowCompactToggle.checked;
          await invoke("set_cpu_window_compact", { compact: on });
          try {
            localStorage.setItem("cpu_window_compact", on ? "true" : "false");
          } catch (_) {
            /* localStorage optional */
          }
          document.body.classList.toggle("cpu-window-compact", on);
          if (on && typeof window.applyCpuWindowCompactLayout === "function") {
            window.applyCpuWindowCompactLayout(true);
          }
          applySettingsCompactAttentionGlanceState();
          flashToggleLabelSaved(cpuWindowCompactToggle);
        } catch (e) {
          console.error(e);
        }
      });
    }
    if (helpBtn && helpSheet) {
      helpBtn.addEventListener("click", () => {
        if (helpBtn.disabled || helpBtn.classList.contains("is-just-saved")) return;
        const show = helpSheet.hasAttribute("hidden");
        const wrap =
          document.getElementById("product-setting") ||
          helpSheet.closest("#product-setting") ||
          helpSheet.closest(".setting-item");
        if (show) {
          helpSheet.textContent = [
            "Menu bar: click to open window.",
            "CLI: mac_stats | mac_stats --cpu | mac_stats -vv  (logs: ~/.mac-stats/debug.log)",
            "Config: ~/.mac-stats/config.json  (aiAgentEnabled, agentJudgeEnabled, agentJudgeOnFailureOnly, downloadsOrganizerEnabled, oriLifecycleEnabled, havingFunEnabled, discordVoiceSttEnabled, menuBarCompact, cpuWindowCompact)",
            "Monitor-only: leave AI off. AI path: enable toggle + ollama pull llama3.2",
            "Judge: optional post-run check — Settings Product or /judge",
            "Downloads organizer: Settings Product or /downloads (dry-run default)",
            "Ori Mnemos lifecycle: Settings Product or /ori (needs ORI_VAULT)",
            "Having fun / idle thoughts: Settings Product or /having_fun (discord_channels.json)",
            "Discord voice STT: Settings Product or /voice (Ollama + ffmpeg)",
            "Compact Menu bar / CPU window: Settings Product or /compact (On glance when compact)",
            "First AI ask: “What's my CPU temp?”",
            "Docs: docs/GETTING_STARTED.md",
          ].join("\n");
          helpSheet.removeAttribute("hidden");
          ensureSettingsHelpSheetFocusable(helpSheet);
          if (wrap) {
            updateProductSettingKbHint(wrap);
            refreshProductSettingRovingTabindex(wrap, helpSheet);
          }
          try {
            helpSheet.focus();
          } catch (_) {
            /* focus optional */
          }
          applySettingsHelpAttentionGlanceState();
          const originalLabel =
            helpBtn._saveFlashOriginalLabel || helpBtn.textContent || "Help / cheat sheet";
          helpBtn._saveFlashOriginalLabel = originalLabel;
          if (typeof window.flashSaveButton === "function") {
            window.flashSaveButton(helpBtn, { savedLabel: "Opened", durationMs: 1600 });
          } else {
            helpBtn.classList.add("is-just-saved");
            helpBtn.textContent = "Opened";
            setTimeout(() => {
              helpBtn.classList.remove("is-just-saved");
              helpBtn.textContent = originalLabel;
              helpBtn._saveFlashOriginalLabel = null;
            }, 1600);
          }
        } else {
          closeSettingsHelpSheet(true);
          applySettingsHelpAttentionGlanceState();
        }
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener("click", async () => {
        if (resetBtn.disabled || resetBtn.classList.contains("is-just-saved")) return;
        if (!confirm("Reset config toggles to monitor defaults? (Does not delete Keychain secrets.)")) return;
        const originalLabel =
          resetBtn._saveFlashOriginalLabel || resetBtn.textContent || "Reset to monitor defaults";
        resetBtn._saveFlashOriginalLabel = originalLabel;
        resetBtn.disabled = true;
        resetBtn.classList.remove("is-just-saved");
        resetBtn.textContent = "Resetting…";
        try {
          const invoke = getInvoke();
          if (!invoke) {
            resetBtn.disabled = false;
            resetBtn.textContent = originalLabel;
            resetBtn._saveFlashOriginalLabel = null;
            return;
          }
          const msg = await invoke("reset_config_to_monitor_defaults");
          if (aiToggle) aiToggle.checked = false;
          applySettingsAiAttentionGlanceState();
          if (judgeToggle) judgeToggle.checked = false;
          if (judgeFailureOnlyToggle) judgeFailureOnlyToggle.checked = true;
          syncJudgeFailureOnlyEnabled();
          applySettingsJudgeAttentionGlanceState();
          if (downloadsToggle) downloadsToggle.checked = false;
          applySettingsDownloadsAttentionGlanceState();
          if (oriToggle) oriToggle.checked = false;
          applySettingsOriAttentionGlanceState();
          if (havingFunToggle) havingFunToggle.checked = false;
          applySettingsHavingFunAttentionGlanceState();
          if (voiceSttToggle) voiceSttToggle.checked = false;
          applySettingsVoiceSttAttentionGlanceState();
          if (compactToggle) compactToggle.checked = true;
          if (cpuWindowCompactToggle) cpuWindowCompactToggle.checked = false;
          applySettingsCompactAttentionGlanceState();
          applyAiUiVisibility(false);
          resetBtn.disabled = false;
          if (typeof window.flashSaveButton === "function") {
            window.flashSaveButton(resetBtn, { savedLabel: "Reset", durationMs: 1600 });
          } else {
            resetBtn.classList.add("is-just-saved");
            resetBtn.textContent = "Reset";
            setTimeout(() => {
              resetBtn.classList.remove("is-just-saved");
              resetBtn.textContent = originalLabel;
              resetBtn._saveFlashOriginalLabel = null;
            }, 1600);
          }
          alert(msg || "Defaults applied. Restart recommended.");
        } catch (e) {
          resetBtn.disabled = false;
          resetBtn.classList.remove("is-just-saved");
          resetBtn.textContent = originalLabel;
          resetBtn._saveFlashOriginalLabel = null;
          alert(String(e));
        }
      });
    }

    const productSetting = document.getElementById("product-setting");
    if (productSetting) wireProductSettingToolbarKeyboard(productSetting);
    const credentialsSection = document.querySelector(
      'section[aria-labelledby="settings-credentials-heading"]'
    );
    if (credentialsSection) {
      wireCredentialsSectionToolbarKeyboard(credentialsSection);
    }
  }

  function applyAiUiVisibility(enabled) {
    const ids = [
      "ollama-section",
      "agent-ops-section",
      "icon-ollama",
      "icon-agent-ops",
      "icon-discord",
      "discord-setting",
      "perplexity-setting",
      "brave-setting",
      "redmine-setting",
      "mastodon-setting",
      "icon-perplexity",
      "perplexity-section",
    ];
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (id.endsWith("-section")) {
        // sections also use .collapsed; keep icon row icons dimmed when off
        el.style.display = enabled ? "" : "none";
      } else if (el.classList.contains("icon-line-item")) {
        // Dim with .is-ai-off (opaque mix). Inline opacity kept a glass layer (#14).
        el.style.opacity = "";
        el.classList.toggle("is-ai-off", !enabled);
        // Keep clickable when AI is off (GitHub #11) — click can enable AI or open Settings.
        el.style.pointerEvents = "";
        el.dataset.aiGated = enabled ? "0" : "1";
        el.setAttribute("aria-disabled", enabled ? "false" : "true");
        const base =
          el.getAttribute("data-title-base") ||
          (el.title || "").replace(/ \(AI off.*\)$/, "");
        if (!el.getAttribute("data-title-base")) {
          el.setAttribute("data-title-base", base);
        }
        el.title = enabled
          ? base
          : base + " (AI off — click to enable if Ollama is running)";
      } else {
        el.style.display = enabled ? "" : "none";
      }
    });
    if (typeof window.refreshIconLineRovingTabindex === "function") {
      window.refreshIconLineRovingTabindex();
    }
  }

  /** Enable AI from an icon click when gated off (local Ollama preferred). */
  async function tryEnableAiFromGatedIcon() {
    const invoke = getInvoke();
    if (!invoke) return false;
    try {
      const on = !!(await invoke("get_ai_agent_enabled"));
      if (on) return true;
      const ok = window.confirm(
        "Local AI is off (monitor-only).\n\nTurn on the AI agent now? Needs Ollama on this Mac."
      );
      if (!ok) {
        openSettingsModal();
        const aiToggle = document.getElementById("ai-agent-enabled-toggle");
        try {
          aiToggle?.focus();
        } catch (_) {
          /* focus optional */
        }
        return false;
      }
      const v = await invoke("set_ai_agent_enabled", { enabled: true });
      persistAiAgentEnabledLocal(!!v);
      applyAiUiVisibility(!!v);
      const toggle = document.getElementById("ai-agent-enabled-toggle");
      if (toggle) toggle.checked = !!v;
      applySettingsAiAttentionGlanceState();
      return !!v;
    } catch (e) {
      console.error(e);
      alert("Could not enable AI: " + e);
      return false;
    }
  }

  /** Settings credential statuses — Discord / Perplexity / Brave… (open deferred, #14). */
  function refreshSettingsCredentialStatuses() {
    if (uiWorkPaused()) return;
    const refreshers = [
      window.Discord,
      window.Perplexity,
      window.BraveSettings,
      window.RedmineSettings,
      window.MastodonSettings,
      window.McpSettings,
      window.BrowserSettings,
      window.CursorAgentSettings,
      window.TelegramSettings,
      window.SlackSettings,
      window.SignalSettings,
    ];
    for (const api of refreshers) {
      if (api && typeof api.refreshStatus === "function") {
        try {
          void api.refreshStatus();
        } catch (_) {
          /* ignore mid-flight park */
        }
      }
    }
    // Gateway icon is not token status — check once when Settings opens (#14).
    if (typeof window.refreshDiscordIconStatus === "function") {
      try {
        void window.refreshDiscordIconStatus();
      } catch (_) {
        /* ignore mid-flight park */
      }
    }
  }

  function initWindowDecorations() {
    const toggle = document.getElementById("window-decorations-toggle");
    if (!toggle) return;

      // Load saved preference from Tauri command (reads from config file)
      async function loadPreference() {
        // Parked: skip decorations IPC + toggle paint (#14).
        if (uiWorkPaused()) return;
        try {
          const invoke = getInvoke();
          if (invoke) {
            const decorations = await invoke("get_window_decorations");
            // Alt-tab during get_window_decorations: drop toggle paint (#14).
            if (uiWorkPaused()) return;
            toggle.checked = decorations;
            // Also sync to localStorage for consistency
            localStorage.setItem("windowDecorations", decorations.toString());
          } else {
            // Fallback to localStorage if Tauri not available
            const saved = localStorage.getItem("windowDecorations");
            const decorations = saved !== null ? saved === "true" : true;
            toggle.checked = decorations;
          }
        } catch (err) {
          if (uiWorkPaused()) return;
          console.error("Failed to load window decorations preference:", err);
          // Fallback to localStorage
          const saved = localStorage.getItem("windowDecorations");
          const decorations = saved !== null ? saved === "true" : true;
          toggle.checked = decorations;
        }
      }

    // Settings open loads preference; open path skips decorations IPC (#14).
    window.__macStatsLoadWindowDecorationsPreference = loadPreference;

    // Save preference when toggled
    toggle.addEventListener("change", async (e) => {
      const enabled = e.target.checked;
      
      // Save to localStorage for immediate UI feedback
      localStorage.setItem("windowDecorations", enabled.toString());
      
      // Save to config file via Tauri command (works without recompiling)
      try {
        const invoke = getInvoke();
        if (invoke) {
          await invoke("set_window_decorations", { decorations: enabled });
          console.log(`Window decorations preference saved: ${enabled}`);
        }
      } catch (err) {
        console.error("Failed to save window decorations preference:", err);
      }
      
      // Show a message that the change will take effect on next window open
      const label = toggle.parentElement?.querySelector('.toggle-label');
      if (label) {
        const originalText = label.textContent;
        label.textContent = "Close & reopen window to apply";
        setTimeout(() => {
          label.textContent = originalText;
        }, 3000);
      } else {
        console.warn("Could not find toggle-label element to show message");
      }
    });
  }

  function initExternalLinks() {
    const githubLink = document.getElementById("github-link");
    if (!githubLink) return;

    let githubOpenBusy = false;
    const githubUrl =
      (githubLink.getAttribute("href") || githubLink.href || "").trim() ||
      "https://github.com/raro42/mac-stats";
    githubLink.setAttribute("title", githubUrl);
    if (!githubLink.getAttribute("aria-label")) {
      githubLink.setAttribute("aria-label", "Open mac-stats on GitHub");
    }

    githubLink.addEventListener("click", async (e) => {
      e.preventDefault();
      if (
        githubOpenBusy ||
        githubLink.getAttribute("aria-disabled") === "true" ||
        githubLink.classList.contains("is-just-saved")
      ) {
        return;
      }

      const url = githubLink.href || githubUrl;
      const idleTitle = githubUrl;
      githubOpenBusy = true;
      githubLink.setAttribute("aria-disabled", "true");
      githubLink.setAttribute("aria-busy", "true");
      githubLink.classList.remove("is-just-saved");
      githubLink.setAttribute("title", "Opening…");

      let ok = false;
      const invoke = window.__TAURI__?.core?.invoke;

      try {
        // Tauri 2: shell plugin IPC
        if (invoke) {
          try {
            await invoke("plugin:shell|open", { path: url });
            ok = true;
          } catch (err) {
            console.warn("plugin:shell|open failed, trying legacy/fallback", err);
          }
        }

        if (!ok && window.__TAURI__?.shell?.open) {
          await window.__TAURI__.shell.open(url);
          ok = true;
        } else if (!ok && window.__TAURI__?.tauri?.shell?.open) {
          await window.__TAURI__.tauri.shell.open(url);
          ok = true;
        } else if (!ok) {
          window.open(url, "_blank", "noopener,noreferrer");
          ok = true;
        }
      } catch (err) {
        console.error("Failed to open GitHub URL:", err);
        try {
          window.open(url, "_blank", "noopener,noreferrer");
          ok = true;
        } catch (_) {
          ok = false;
        }
      } finally {
        githubOpenBusy = false;
        githubLink.removeAttribute("aria-busy");
        githubLink.removeAttribute("aria-disabled");
        // Keep the local SVG icon — do not replace link contents with text.
        if (ok) {
          githubLink.classList.add("is-just-saved");
          githubLink.setAttribute("title", "Opened");
          setTimeout(() => {
            githubLink.classList.remove("is-just-saved");
            githubLink.setAttribute("title", idleTitle);
          }, 1600);
        } else {
          githubLink.setAttribute("title", idleTitle);
        }
      }
    });
  }

  // Simple markdown to HTML converter for changelog format
  // Handles nested lists properly by detecting indentation
  function convertMarkdownToHtml(markdown) {
    const lines = markdown.split('\n');
    const result = [];
    let i = 0;
    
    while (i < lines.length) {
      const line = lines[i];
      
      // Headers
      if (line.match(/^### /)) {
        result.push(`<h3 class="changelog-h3">${line.replace(/^### /, '')}</h3>`);
        i++;
      } else if (line.match(/^## \[(.*?)\] - (.*)$/)) {
        const match = line.match(/^## \[(.*?)\] - (.*)$/);
        result.push(`<h2 class="changelog-h2"><span class="changelog-version">${match[1]}</span> <span class="changelog-date">${match[2]}</span></h2>`);
        i++;
      } else if (line.match(/^## /)) {
        result.push(`<h2 class="changelog-h2">${line.replace(/^## /, '')}</h2>`);
        i++;
      } else if (line.match(/^- /)) {
        // Process list items (including nested)
        const listResult = processListItems(lines, i);
        result.push(listResult.html);
        i = listResult.nextIndex;
      } else if (line.trim() === '') {
        // Empty line - add paragraph break if needed
        if (result.length > 0 && !result[result.length - 1].endsWith('</p>') && 
            !result[result.length - 1].endsWith('</ul>') && 
            !result[result.length - 1].endsWith('</h2>') && 
            !result[result.length - 1].endsWith('</h3>')) {
          result.push('</p><p class="changelog-paragraph">');
        }
        i++;
      } else {
        // Regular paragraph text
        if (result.length === 0 || result[result.length - 1].endsWith('</h2>') || 
            result[result.length - 1].endsWith('</h3>') || 
            result[result.length - 1].endsWith('</ul>')) {
          result.push('<p class="changelog-paragraph">');
        }
        let text = line;
        // Process inline formatting
        text = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
        text = text.replace(/`([^`]+)`/g, '<code class="changelog-code">$1</code>');
        result.push(text);
        i++;
      }
    }
    
    let html = result.join('\n');
    
    // Close any open paragraphs
    html = html.replace(/([^>])(\n|$)/g, '$1<br>$2');
    html = html.replace(/<br>\n/g, '\n');
    
    // Wrap unclosed paragraphs
    if (!html.includes('<p class="changelog-paragraph">') && 
        !html.match(/^<h[23]|^<ul/)) {
      html = '<p class="changelog-paragraph">' + html + '</p>';
    }
    
    // Clean up empty paragraphs and fix structure
    html = html.replace(/<p class="changelog-paragraph"><\/p>/g, '');
    html = html.replace(/<p class="changelog-paragraph">(<h[23])/g, '$1');
    html = html.replace(/(<\/h[23]>)<p class="changelog-paragraph">/g, '$1');
    html = html.replace(/<p class="changelog-paragraph">(<ul)/g, '$1');
    html = html.replace(/(<\/ul>)<p class="changelog-paragraph">/g, '$1');
    html = html.replace(/(<\/ul>)\n*(<ul)/g, '$1$2');
    
    // Close any unclosed paragraphs at the end
    if (html.includes('<p class="changelog-paragraph">') && !html.endsWith('</p>')) {
      html += '</p>';
    }
    
    return html;
  }
  
  // Process list items with proper nesting detection
  function processListItems(lines, startIndex) {
    const items = [];
    let i = startIndex;
    let currentLevel = 0;
    
    // Find all consecutive list items
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      
      if (trimmed === '' && items.length > 0) {
        // Empty line after list items - check if next line is also a list item
        if (i + 1 < lines.length && lines[i + 1].trim().match(/^- /)) {
          i++;
          continue;
        } else {
          break;
        }
      }
      
      const listMatch = line.match(/^(\s*)- (.*)$/);
      if (listMatch) {
        const indent = listMatch[1].length;
        const content = listMatch[2];
        items.push({ indent, content, originalLine: line });
        i++;
      } else if (trimmed === '' && items.length === 0) {
        i++;
      } else {
        break;
      }
    }
    
    if (items.length === 0) {
      return { html: '', nextIndex: startIndex + 1 };
    }
    
    // Build nested HTML structure
    const html = buildNestedList(items, 0, 0);
    return { html, nextIndex: i };
  }
  
  // Build nested list HTML from items array
  function buildNestedList(items, startIdx, baseIndent) {
    if (startIdx >= items.length) return '';
    
    let html = '<ul class="changelog-list">';
    let i = startIdx;
    
    while (i < items.length) {
      const item = items[i];
      const indent = item.indent;
      
      // If this item is at the same or higher level, we're done with this list
      if (indent < baseIndent) {
        break;
      }
      
      // If this item is nested deeper, process it as a nested list
      if (indent > baseIndent) {
        const nested = buildNestedList(items, i, indent);
        // Find where nested list ends
        let nestedEnd = i;
        while (nestedEnd < items.length && items[nestedEnd].indent >= indent) {
          nestedEnd++;
        }
        // Add nested list to previous item if it exists
        if (html.endsWith('</li>')) {
          html = html.slice(0, -5) + nested + '</li>';
        } else {
          html += nested;
        }
        i = nestedEnd;
        continue;
      }
      
      // Process inline formatting
      let content = item.content;
      content = content.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
      content = content.replace(/`([^`]+)`/g, '<code class="changelog-code">$1</code>');
      
      html += `<li class="changelog-item">${content}`;
      
      // Check if next item is nested
      if (i + 1 < items.length && items[i + 1].indent > indent) {
        // Process nested items
        const nested = buildNestedList(items, i + 1, items[i + 1].indent);
        html += nested;
        // Skip nested items
        while (i + 1 < items.length && items[i + 1].indent > indent) {
          i++;
        }
      }
      
      html += '</li>';
      i++;
    }
    
    html += '</ul>';
    return html;
  }

  // Make loadChangelog function accessible for version click handlers
  // This needs to be defined before injectAppVersion and initChangelogModal
  function loadChangelogForModal(changelogBody, changelogModal) {
    // First paint / reload calm: match Overview "None yet" (not pulsing Loading…).
    changelogBody.innerHTML = '<div class="changelog-loading">None yet</div>';
    wireChangelogBodyToolbarKeyboard(changelogBody);
    
    (async () => {
      // Parked: skip changelog IPC + Markdown DOM rebuild (#14).
      if (uiWorkPaused()) return;
      try {
        const invoke = getInvoke();
        if (!invoke) {
          console.error("Tauri invoke not available. window.__TAURI__:", window.__TAURI__);
          changelogBody.innerHTML = '<div class="changelog-error">Tauri API not available. Please ensure the app is running in Tauri.</div>';
          wireChangelogBodyToolbarKeyboard(changelogBody);
          return;
        }

        console.log("Calling get_changelog Tauri command...");
        const changelogText = await invoke("get_changelog");
        // Alt-tab during get_changelog: drop Markdown rebuild (#14).
        if (uiWorkPaused()) return;
        console.log("Changelog received, length:", changelogText?.length || 0);
        
        if (!changelogText || changelogText.trim().length === 0) {
          changelogBody.innerHTML = '<div class="changelog-error">Changelog is empty. Please rebuild the app to include the changelog.</div>';
          wireChangelogBodyToolbarKeyboard(changelogBody);
          return;
        }
        
        // Convert markdown to HTML (simple conversion for changelog format)
        const html = convertMarkdownToHtml(changelogText);
        if (uiWorkPaused()) return;
        changelogBody.innerHTML = html;
        wireChangelogBodyToolbarKeyboard(changelogBody);
      } catch (error) {
        if (uiWorkPaused()) return;
        console.error("Failed to load changelog:", error);
        const errorMessage = error?.toString() || String(error) || "Unknown error";
        changelogBody.innerHTML = `<div class="changelog-error">Failed to load changelog:<br><br>${errorMessage}<br><br>Please ensure the app has been rebuilt after adding the changelog feature.</div>`;
        wireChangelogBodyToolbarKeyboard(changelogBody);
      }
    })();
  }

  async function injectAppVersion() {
    // Version is compile-time + localStorage — paint cache first, then confirm via IPC.
    // Do not leave the footer on "None yet" until a click (#14 leftover).
    try {
      let version =
        localStorage.getItem("macStatsAssetVersion") ||
        localStorage.getItem("appVersion");
      try {
        const fromUrl = new URLSearchParams(window.location.search).get("v");
        if (fromUrl && /^\d+\.\d+/.test(fromUrl)) {
          version = fromUrl.replace(/^v/i, "");
        }
      } catch (_) {
        /* ignore */
      }

      // Paint cached version even while parked so the footer is not blank.
      if (version && !uiWorkPaused()) {
        const versionElements = document.querySelectorAll(
          ".app-version, .theme-version, .arch-version"
        );
        versionElements.forEach((el) => {
          const themeName =
            typeof footerThemeLabel === "function"
              ? footerThemeLabel(el)
              : (el.getAttribute("data-theme-label") || "").trim();
          el.textContent = themeName ? `${themeName} v${version}` : `v${version}`;
        });
      }

      // If not cached, fetch from backend
      if (!version) {
        if (uiWorkPaused()) return;
        const invoke = getInvoke();
        if (!invoke) {
          console.warn("Tauri invoke not available, skipping version injection");
          return;
        }

        version = await invoke("get_app_version");
        if (uiWorkPaused()) {
          // Keep cache even when parked so resume can paint without IPC.
          try {
            if (version) {
              localStorage.setItem("appVersion", version);
              localStorage.setItem("macStatsAssetVersion", version);
            }
          } catch (_) {
            /* ignore */
          }
          return;
        }

        // Cache for future loads
        try {
          localStorage.setItem("appVersion", version);
          localStorage.setItem("macStatsAssetVersion", version);
        } catch (e) {
          console.warn("Failed to cache version:", e);
        }
      }

      if (uiWorkPaused()) return;

      // Update all version elements (theme name varies per theme)
      // .theme-version, .arch-version, etc.
      const versionElements = document.querySelectorAll(
        "[class*='version'], .theme-version, .arch-version"
      );

      versionElements.forEach((el) => {
        const themeName =
          typeof footerThemeLabel === "function"
            ? footerThemeLabel(el)
            : (el.getAttribute("data-theme-label") || "").trim();
        const isFooter =
          el.classList.contains("app-version") ||
          el.classList.contains("theme-version") ||
          el.classList.contains("arch-version");
        if (themeName) {
          el.textContent = `${themeName} v${version}`;
        } else if (isFooter || (el.textContent || "").includes(" v")) {
          el.textContent = `v${version}`;
        }
        
        // Make version clickable
        el.style.cursor = "pointer";
        el.setAttribute("title", "Click to view changelog");
        el.classList.add("version-clickable");
        
        // Ensure click handler is attached (in case initChangelogModal ran before this)
        if (!el.dataset.changelogHandler) {
          el.dataset.changelogHandler = "true";
          const changelogModal = document.getElementById("changelog-modal");
          const changelogBody = document.getElementById("changelog-body");
          
          if (changelogModal && changelogBody) {
            el.addEventListener("click", (e) => {
              e.preventDefault();
              e.stopPropagation();
              if (el.classList.contains("is-just-saved")) return;
              console.log("Version clicked (from injectAppVersion), opening changelog modal");
              ensureChangelogModalWired();
              openChangelogModal(changelogModal, changelogBody, el);
            });
          }
        }
      });

      console.log(`App version injected: v${version}`);
    } catch (err) {
      console.error("Failed to fetch app version:", err);
    }
  }


  let changelogFocusReturn = null;

  /** Version label → changelog: Opened flash + block double open while flashing. */
  function flashChangelogOpened(triggerEl) {
    if (!triggerEl) return;
    const idleLabel =
      triggerEl._saveFlashOriginalLabel || triggerEl.textContent || "v?";
    triggerEl._saveFlashOriginalLabel = idleLabel;
    if (typeof window.flashSaveButton === "function") {
      window.flashSaveButton(triggerEl, { savedLabel: "Opened", durationMs: 1600 });
    } else {
      triggerEl.classList.add("is-just-saved");
      triggerEl.textContent = "Opened";
      setTimeout(() => {
        triggerEl.classList.remove("is-just-saved");
        triggerEl.textContent = idleLabel;
        triggerEl._saveFlashOriginalLabel = null;
      }, 1600);
    }
  }

  function openChangelogModal(changelogModal, changelogBody, triggerEl) {
    if (!changelogModal || !changelogBody) return;
    if (triggerEl && triggerEl.classList.contains("is-just-saved")) return;
    // Version clicks from injectAppVersion stopPropagation, so the document
    // open path never runs ensureChangelogModalWired — wire close/ESC here.
    ensureChangelogModalWired();
    changelogFocusReturn = document.activeElement;
    changelogModal.style.display = "flex";
    changelogModal.setAttribute("aria-hidden", "false");
    changelogModal.setAttribute("role", "dialog");
    changelogModal.setAttribute("aria-modal", "true");
    const title =
      changelogModal.querySelector("#changelog-modal-title") ||
      changelogModal.querySelector(".settings-header h2");
    if (title) {
      if (!title.id) title.id = "changelog-modal-title";
      changelogModal.setAttribute("aria-labelledby", title.id);
    }
    const changelogHeader = changelogModal.querySelector(".settings-header");
    if (changelogHeader) wireChangelogHeaderToolbarKeyboard(changelogHeader);
    wireChangelogBodyToolbarKeyboard(changelogBody);
    loadChangelogForModal(changelogBody, changelogModal);
    if (triggerEl) flashChangelogOpened(triggerEl);
    requestAnimationFrame(() => {
      const closeBtn = document.getElementById("close-changelog");
      if (closeBtn && changelogHeader) {
        refreshModalHeaderRovingTabindex(
          changelogHeader,
          "changelog-modal-title",
          "close-changelog",
          closeBtn
        );
        closeBtn.focus();
      } else {
        closeBtn?.focus();
      }
    });
  }

  function closeChangelogModal(changelogModal) {
    if (!changelogModal) return;
    changelogModal.style.display = "none";
    changelogModal.setAttribute("aria-hidden", "true");
    const returnEl = changelogFocusReturn;
    changelogFocusReturn = null;
    if (returnEl && typeof returnEl.focus === "function") {
      try {
        returnEl.focus();
      } catch (_) {
        /* ignore */
      }
    }
  }

  /** Focusable changelog body items (version headings, or loading/error). */
  function getChangelogBodyToolbarItems(body) {
    const wrap = body || document.getElementById("changelog-body");
    if (!wrap) return [];
    const headings = Array.from(wrap.querySelectorAll(".changelog-h2"));
    if (headings.length) {
      return headings.filter((el) => {
        if (!el || el.hidden) return false;
        return el.getClientRects().length > 0 || wrap.contains(el);
      });
    }
    const fallback = wrap.querySelector(
      ".changelog-loading, .changelog-error"
    );
    if (
      fallback &&
      wrap.contains(fallback) &&
      !fallback.hidden &&
      (fallback.getClientRects().length > 0 || wrap.contains(fallback))
    ) {
      return [fallback];
    }
    return [];
  }

  function refreshChangelogBodyRovingTabindex(body, preferred) {
    const wrap = body || document.getElementById("changelog-body");
    const items = getChangelogBodyToolbarItems(wrap);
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

  /* Changelog body: shorter, warmer tip (KISS; Settings Appearance parity). */
  /** How to move across changelog version headings when two or more are on screen. */
  const CHANGELOG_BODY_TOOLBAR_KB_HINT =
    "Tab a version · ← → / h l · Home/End · ↑ footer version or Close · → Close";

  /** Focus styles for older shells that lack agent-ops.css rules. */
  function ensureChangelogBodyKbStyles() {
    if (document.getElementById("mac-stats-changelog-body-kb-styles")) return;
    const style = document.createElement("style");
    style.id = "mac-stats-changelog-body-kb-styles";
    style.textContent = `
      .changelog-body-toolbar-kb-hint {
        margin: 0 0 8px;
        font-size: 11px;
        color: color-mix(in srgb, #0c0c10 63%, #ffffff);
        opacity: 1;
        text-align: center;
      }
      body.theme-data-poster .changelog-body-toolbar-kb-hint {
        /* Match agent-ops opaque shell remap (no early #0e0e14). */
        color: color-mix(in srgb, #ffffff 66%, #0b0b10);
        opacity: 1;
      }
      .changelog-body-toolbar-kb-hint[hidden] {
        display: none !important;
      }
      .changelog-h2[tabindex]:focus {
        /* Opaque focus — was var(--focus-ring, rgba(0,122,255,0.55)) glass (#14). CRT remaps in agent-ops.css. */
        outline: 2px solid color-mix(in srgb, #0a84ff 55%, #ffffff);
        outline-offset: 2px;
        border-radius: 4px;
      }
      .changelog-loading[tabindex]:focus,
      .changelog-error[tabindex]:focus {
        /* Opaque focus — was var(--focus-ring, rgba(0,122,255,0.55)) glass (#14). CRT remaps in agent-ops.css. */
        outline: 2px solid color-mix(in srgb, #0a84ff 55%, #ffffff);
        outline-offset: 2px;
        border-radius: 4px;
      }
    `;
    document.head.appendChild(style);
  }

  /** Theme HTML ships the hint at the top of the changelog body. It stays hidden until two versions exist. Create it only on older shells. */
  function ensureChangelogBodyKbHint(body) {
    const wrap = body || document.getElementById("changelog-body");
    if (!wrap) return;
    let hint = wrap.querySelector(":scope > .changelog-body-toolbar-kb-hint");
    if (!hint) {
      hint = wrap.querySelector(".changelog-body-toolbar-kb-hint");
    }
    if (!hint) {
      hint = document.createElement("div");
      hint.className = "changelog-body-toolbar-kb-hint";
      hint.setAttribute("aria-hidden", "true");
      hint.hidden = true;
      hint.textContent = CHANGELOG_BODY_TOOLBAR_KB_HINT;
      wrap.insertBefore(hint, wrap.firstChild);
    }
    if (hint.parentNode !== wrap || hint !== wrap.firstElementChild) {
      wrap.insertBefore(hint, wrap.firstChild);
    }
    const items = getChangelogBodyToolbarItems(wrap);
    hint.hidden = items.length < 2;
    hint.textContent = CHANGELOG_BODY_TOOLBAR_KB_HINT;
  }

  function focusChangelogBodyItem(body, el) {
    const wrap = body || document.getElementById("changelog-body");
    if (!wrap || !el) return;
    refreshChangelogBodyRovingTabindex(wrap, el);
    el.focus();
    try {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch (_) {
      /* ignore */
    }
  }

  /** Changelog header Close → first body version heading (or loading/error). */
  function tryChainChangelogHeaderToBody() {
    const body = document.getElementById("changelog-body");
    if (!body) return false;
    const items = getChangelogBodyToolbarItems(body);
    if (!items.length) return false;
    focusChangelogBodyItem(body, items[0]);
    return true;
  }

  /** Changelog header title ← last body version heading. */
  function tryChainChangelogHeaderToBodyLast() {
    const body = document.getElementById("changelog-body");
    if (!body) return false;
    const items = getChangelogBodyToolbarItems(body);
    if (!items.length) return false;
    focusChangelogBodyItem(body, items[items.length - 1]);
    return true;
  }

  function isChangelogModalOpen() {
    const modal = document.getElementById("changelog-modal");
    if (!modal) return false;
    return (
      modal.style.display !== "none" &&
      modal.getAttribute("aria-hidden") !== "true"
    );
  }

  /** Changelog body first item ← footer version (full modal wrap). */
  function tryChainChangelogBodyToFooterVersion() {
    if (!isChangelogModalOpen()) return false;
    if (typeof window.tryChainFocusFooterVersion === "function") {
      return window.tryChainFocusFooterVersion();
    }
    return false;
  }

  /** Footer version ← changelog body last when the modal is open. */
  function tryChainFooterVersionToChangelogBodyLast() {
    if (!isChangelogModalOpen()) return false;
    const body = document.getElementById("changelog-body");
    if (!body) return false;
    const items = getChangelogBodyToolbarItems(body);
    if (!items.length) return false;
    focusChangelogBodyItem(body, items[items.length - 1]);
    return true;
  }

  /** First changelog body item ← header Close; last body item → header Close. */
  function tryChainChangelogBodyToHeader() {
    const header = document
      .getElementById("changelog-modal")
      ?.querySelector(".settings-header");
    if (!header) return false;
    const items = getModalHeaderToolbarItems(
      header,
      "changelog-modal-title",
      "close-changelog"
    );
    if (!items.length) return false;
    const target = items[items.length - 1];
    refreshModalHeaderRovingTabindex(
      header,
      "changelog-modal-title",
      "close-changelog",
      target
    );
    target.focus();
    return true;
  }

  /**
   * Changelog body toolbar keyboard — focus version headings (or loading/error),
   * then ←→ / h l / Home/End (Process Details header↔hero parity).
   */
  function wireChangelogBodyToolbarKeyboard(body) {
    const wrap = body || document.getElementById("changelog-body");
    if (!wrap) return;
    ensureChangelogBodyKbStyles();
    ensureChangelogBodyKbHint(wrap);
    refreshChangelogBodyRovingTabindex(wrap);
    if (wrap.dataset.changelogBodyToolbarKbWired === "1") return;
    if (!wrap.getAttribute("role")) wrap.setAttribute("role", "toolbar");
    if (!wrap.getAttribute("aria-label")) {
      wrap.setAttribute("aria-label", "Changelog versions");
    }
    wrap.dataset.changelogBodyToolbarKbWired = "1";
    wrap.addEventListener("focusin", (e) => {
      const items = getChangelogBodyToolbarItems(wrap);
      if (items.includes(e.target)) {
        refreshChangelogBodyRovingTabindex(wrap, e.target);
        ensureChangelogBodyKbHint(wrap);
      }
    });
    wrap.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const items = getChangelogBodyToolbarItems(wrap);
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
          if (tryChainChangelogBodyToHeader()) {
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
          if (tryChainChangelogBodyToFooterVersion()) {
            e.preventDefault();
            e.stopPropagation();
          } else if (tryChainChangelogBodyToHeader()) {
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
      focusChangelogBodyItem(wrap, items[next]);
    });
  }

  /** Changelog modal header toolbar keyboard (Settings header parity). */
  function wireChangelogHeaderToolbarKeyboard(header) {
    wireModalHeaderToolbarKeyboard(header, {
      titleId: "changelog-modal-title",
      closeId: "close-changelog",
      ariaLabel: "Changelog header",
      wireKey: "changelogHeaderToolbarKbWired",
      /* Design-review Changelog: shorter, warmer header tip (KISS; Settings / Ollama parity). */
      hintText:
        "Tab title · Close · ← → / h l · Home/End · Enter / Space closes · → versions · ← last version",
      chainForwardFromEnd: () => tryChainChangelogHeaderToBody(),
      chainBackFromStart: () => tryChainChangelogHeaderToBodyLast(),
    });
  }

  function initChangelogModal() {
    const changelogModal = document.getElementById("changelog-modal");
    const closeChangelog = document.getElementById("close-changelog");
    const changelogBody = document.getElementById("changelog-body");

    if (!changelogModal || !changelogBody) {
      console.warn("Changelog modal elements not found");
      return;
    }

    const changelogHeader = changelogModal.querySelector(".settings-header");
    if (changelogHeader) wireChangelogHeaderToolbarKeyboard(changelogHeader);
    wireChangelogBodyToolbarKeyboard(changelogBody);

    // Close modal handlers (look up live nodes — do not rely only on init-time refs)
    if (closeChangelog) {
      closeChangelog.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeChangelogModal(document.getElementById("changelog-modal"));
      });
    }

    changelogModal.addEventListener("click", (e) => {
      if (e.target === changelogModal) {
        closeChangelogModal(changelogModal);
      }
    });

    // ESC key to close (fresh lookup; Esc + Escape)
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" && e.key !== "Esc") return;
      const modal = document.getElementById("changelog-modal");
      if (!modal || !isChangelogModalOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      closeChangelogModal(modal);
    });
  }

  function ensureChangelogModalWired() {
    if (window.__macStatsChangelogModalWired) return;
    window.__macStatsChangelogModalWired = true;
    initChangelogModal();
  }

  /**
   * One delegated footer click — no [class*='version'] tree walk on open (#14).
   */
  function wireChangelogVersionClicksOnce() {
    if (window.__macStatsChangelogClickWired) return;
    window.__macStatsChangelogClickWired = true;
    document.addEventListener("click", (e) => {
      const el =
        e.target &&
        e.target.closest &&
        e.target.closest(".app-version, .theme-version, .arch-version");
      if (!el || el.classList.contains("is-just-saved")) return;
      e.preventDefault();
      e.stopPropagation();
      ensureChangelogModalWired();
      if (typeof window.__macStatsStartCpuWindowVersionOnce === "function") {
        window.__macStatsStartCpuWindowVersionOnce();
      }
      const changelogModal = document.getElementById("changelog-modal");
      const changelogBody = document.getElementById("changelog-body");
      if (!changelogModal || !changelogBody) return;
      openChangelogModal(changelogModal, changelogBody, el);
    });
  }

  /** install.sh / config.json can flip AI without Settings open (#14). */
  function wireAiAgentEnabledLive() {
    if (window.__macStatsAiAgentLiveWired) return;
    window.__macStatsAiAgentLiveWired = true;
    try {
      const { listen } = window.__TAURI__.event;
      listen("ai-agent-enabled-changed", (ev) => {
        const on = !!ev.payload;
        persistAiAgentEnabledLocal(on);
        if (uiWorkPaused()) return;
        const toggle = document.getElementById("ai-agent-enabled-toggle");
        if (toggle) toggle.checked = on;
        applyAiUiVisibility(on);
        applySettingsAiAttentionGlanceState();
      });
    } catch (_) {
      /* event bridge optional when not in Tauri */
    }
  }

  function bootstrap() {
    const savedTheme = getSavedTheme();
    paintThemeBoot(savedTheme);
    syncThemeClass(savedTheme);
    // Compact layout from localStorage before Settings Product IPC (#14).
    if (typeof window.__macStatsApplyCpuWindowCompactFromLocal === "function") {
      window.__macStatsApplyCpuWindowCompactFromLocal();
    } else {
      try {
        const raw = localStorage.getItem("cpu_window_compact");
        if (raw !== null) {
          document.body.classList.toggle("cpu-window-compact", raw === "true");
        }
      } catch (_) {
        /* localStorage optional */
      }
    }
    // AI gate from localStorage before Product toggle IPC (#14).
    applyAiUiVisibilityFromLocalStorage();
    wireAiAgentEnabledLive();
    initSettingsOpenButton();
    initRefresh();
    initExternalLinks();
    wireChangelogVersionClicksOnce();
    // Footer version is already in localStorage / binary — show it on open.
    void injectAppVersion();
    // Theme picker, Product toggles, decorations, Settings keyboard, and
    // changelog modal wait for Settings click (#14).
  }

  window.wireModalHeaderToolbarKeyboard = wireModalHeaderToolbarKeyboard;
  window.getModalHeaderToolbarItems = getModalHeaderToolbarItems;
  window.refreshModalHeaderRovingTabindex = refreshModalHeaderRovingTabindex;
  window.tryChainSettingsCredentialsToHeader = tryChainSettingsCredentialsToHeader;
  window.isSettingsModalOpen = isSettingsModalOpen;
  window.isChangelogModalOpen = isChangelogModalOpen;
  window.tryChainCpuHeaderToSettingsModalAppearance =
    tryChainCpuHeaderToSettingsModalAppearance;
  window.tryChainCpuHeaderToSettingsModalCredentials =
    tryChainCpuHeaderToSettingsModalCredentials;
  window.tryChainFooterVersionToChangelogBodyLast =
    tryChainFooterVersionToChangelogBodyLast;
  window.tryChainFooterVersionToPerplexitySettingsClearLast =
    tryChainFooterVersionToPerplexitySettingsClearLast;
  window.tryChainFooterVersionToDiscordSettingsViewLogsLast =
    tryChainFooterVersionToDiscordSettingsViewLogsLast;
  window.applySettingsDiscordTokenAttentionGlanceState =
    applySettingsDiscordTokenAttentionGlanceState;
  window.applySettingsPerplexityKeyAttentionGlanceState =
    applySettingsPerplexityKeyAttentionGlanceState;
  window.applySettingsBraveKeyAttentionGlanceState =
    applySettingsBraveKeyAttentionGlanceState;
  window.applySettingsRedmineAttentionGlanceState =
    applySettingsRedmineAttentionGlanceState;
  window.applySettingsMastodonAttentionGlanceState =
    applySettingsMastodonAttentionGlanceState;
  window.applySettingsMcpAttentionGlanceState =
    applySettingsMcpAttentionGlanceState;
  window.applySettingsBrowserAttentionGlanceState =
    applySettingsBrowserAttentionGlanceState;
  window.applySettingsCursorAgentAttentionGlanceState =
    applySettingsCursorAgentAttentionGlanceState;
  window.applySettingsTelegramAttentionGlanceState =
    applySettingsTelegramAttentionGlanceState;
  window.applySettingsSlackAttentionGlanceState =
    applySettingsSlackAttentionGlanceState;
  window.applySettingsSignalAttentionGlanceState =
    applySettingsSignalAttentionGlanceState;
  window.applySettingsJudgeAttentionGlanceState =
    applySettingsJudgeAttentionGlanceState;
  window.applySettingsAiAttentionGlanceState =
    applySettingsAiAttentionGlanceState;
  window.applySettingsDownloadsAttentionGlanceState =
    applySettingsDownloadsAttentionGlanceState;
  window.applySettingsOriAttentionGlanceState =
    applySettingsOriAttentionGlanceState;
  window.applySettingsHavingFunAttentionGlanceState =
    applySettingsHavingFunAttentionGlanceState;
  window.applySettingsVoiceSttAttentionGlanceState =
    applySettingsVoiceSttAttentionGlanceState;
  window.applySettingsCompactAttentionGlanceState =
    applySettingsCompactAttentionGlanceState;
  window.openSettingsModal = openSettingsModal;
  window.__macStatsRefreshSettingsCredentialStatuses =
    refreshSettingsCredentialStatuses;
  window.applyAiUiVisibility = applyAiUiVisibility;
  window.tryEnableAiFromGatedIcon = tryEnableAiFromGatedIcon;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
