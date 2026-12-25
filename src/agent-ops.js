/**
 * Agent Ops Command Center — shared by dashboard.html and theme cpu.html.
 */
(function () {
  'use strict';

  function opsInvoke(cmd, args) {
    const fn =
      window.__TAURI__?.core?.invoke ??
      window.__TAURI_INTERNALS__?.invoke ??
      (typeof window.invoke === 'function' ? window.invoke.bind(window) : null);
    if (!fn) throw new Error('Tauri invoke not available');
    return fn(cmd, args);
  }
  const invoke = (...a) => opsInvoke(...a);

  /** Escape clears the focused filter (Hermes-style: Escape skips / clears, does not leave the panel). */
  function bindOpsFilterEscape(input, onClear) {
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!(input.value || '').length) return;
      e.preventDefault();
      e.stopPropagation();
      input.value = '';
      onClear();
    });
  }

  /** Filter input id → clearOpsFilter kind (row Clear beside N/M chip). */
  const OPS_FILTER_KIND_BY_INPUT = {
    'ops-session-filter': 'sessions',
    'ops-memory-filter': 'memory',
    'ops-runs-filter': 'runs',
    'ops-agents-filter': 'agents',
    'ops-schedules-filter': 'schedules',
  };

  /**
   * Live match chip beside the filter input (stays visible while scrolling the list).
   * Theme HTML ships the chip hidden. Create it only when an older shell omitted it.
   * It stays hidden until a query so the filter row does not grow on first paint.
   */
  function ensureOpsFilterMatchChip(input) {
    if (!input || !input.parentElement) return null;
    let chip = input.parentElement.querySelector('.ops-filter-match');
    if (chip) return chip;
    chip = document.createElement('span');
    chip.className = 'ops-filter-match';
    chip.hidden = true;
    chip.setAttribute('aria-live', 'polite');
    chip.setAttribute('role', 'status');
    chip.title = 'Match count';
    input.parentElement.appendChild(chip);
    return chip;
  }

  /**
   * Compact Clear control when a filter query is active (Esc parity; works with matches too).
   * Theme HTML ships the button hidden. Create it only when an older shell omitted it.
   */
  function ensureOpsFilterClearBtn(input) {
    if (!input || !input.parentElement) return null;
    let btn = input.parentElement.querySelector('.ops-filter-clear');
    if (btn) return btn;
    const kind = OPS_FILTER_KIND_BY_INPUT[input.id];
    if (!kind) return null;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ops-filter-clear';
    btn.hidden = true;
    btn.setAttribute('aria-label', 'Clear filter');
    btn.title = 'Clear filter (Esc)';
    btn.textContent = 'Clear';
    btn.dataset.opsClearFilter = kind;
    input.parentElement.appendChild(btn);
    return btn;
  }

  function paintOpsFilterMatch(filterInputId, total, shown, q) {
    const input = document.getElementById(filterInputId);
    if (!input) return;
    const chip = ensureOpsFilterMatchChip(input);
    const clearBtn = ensureOpsFilterClearBtn(input);
    if (!chip) return;
    const query = String(q || '').trim();
    if (!query) {
      chip.hidden = true;
      chip.textContent = '';
      chip.removeAttribute('title');
      chip.classList.remove('is-zero', 'is-partial', 'is-all');
      if (clearBtn) clearBtn.hidden = true;
      refreshOpsFilterRowForInput(input);
      return;
    }
    const t = Math.max(0, Number(total) || 0);
    const s = Math.max(0, Math.min(t, Number(shown) || 0));
    chip.hidden = false;
    chip.textContent = `${s}/${t}`;
    chip.title = s === 1 ? `1 of ${t} match` : `${s} of ${t} match`;
    chip.classList.toggle('is-zero', s === 0);
    chip.classList.toggle('is-partial', s > 0 && s < t);
    chip.classList.toggle('is-all', s > 0 && s === t);
    if (clearBtn) clearBtn.hidden = false;
    refreshOpsFilterRowForInput(input);
  }

  /** Focusable filter-row items in DOM order (input · N/M chip · Clear when visible). */
  function getOpsFilterRowItems(row) {
    if (!row) return [];
    const items = [];
    const input = row.querySelector('.ops-filter-input');
    const chip = row.querySelector('.ops-filter-match');
    const clear = row.querySelector('.ops-filter-clear');
    if (input && !input.hidden) items.push(input);
    if (chip && !chip.hidden) {
      if (!chip.getAttribute('role')) chip.setAttribute('role', 'status');
      if (!chip.title) chip.title = 'Match count';
      items.push(chip);
    }
    if (clear && !clear.hidden) items.push(clear);
    return items.filter((el) => {
      if (!el || el.hidden) return false;
      return el.getClientRects().length > 0 || row.contains(el);
    });
  }


  const TOOLBAR_VIM_NAV_KEYS = new Set(['h', 'l', 'j', 'k']);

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

  function blockToolbarNavInTextField(e, active) {
    if (!isToolbarTextField(active)) return false;
    if (TOOLBAR_VIM_NAV_KEYS.has(e.key)) return true;
    if (e.key === 'Home' || e.key === 'End') return true;
    return false;
  }

  function opsFilterInputAtMoveBoundary(input, direction) {
    if (!input || input.tagName !== 'INPUT') return true;
    if (direction > 0) {
      const len = (input.value || '').length;
      return input.selectionStart === len && input.selectionEnd === len;
    }
    return input.selectionStart === 0 && input.selectionEnd === 0;
  }

  function refreshOpsFilterRowRovingTabindex(row, preferred) {
    const items = getOpsFilterRowItems(row);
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

  function refreshOpsFilterRowForInput(input) {
    const row = input && input.closest && input.closest('.ops-filter-row');
    if (!row) return;
    refreshOpsFilterRowRovingTabindex(row);
    const hint = row.querySelector('.ops-filter-row-kb-hint');
    if (hint) {
      const items = getOpsFilterRowItems(row);
      hint.hidden = items.length < 2;
    }
  }

  /** Theme HTML ships the hint under search · match · Clear. Create it only on older shells. It stays hidden until match and Clear are on screen. */
  function ensureOpsFilterRowKbHint(row) {
    if (!row) return;
    let hint = row.querySelector('.ops-filter-row-kb-hint');
    if (!hint) {
      hint = document.createElement('div');
      hint.className = 'ops-filter-row-kb-hint';
      hint.setAttribute('aria-hidden', 'true');
      hint.hidden = true;
      row.appendChild(hint);
    }
    const items = getOpsFilterRowItems(row);
    hint.hidden = items.length < 2;
    /* Design-review feature-agent-ops: shorter, warmer filter-row tip (KISS; overview/refresh parity). */
    hint.textContent =
      'Tab filter · Clear · ← → / h l · Home/End · Enter / Space clears';
  }

  /**
   * Filter-row toolbar keyboard — focus search input · N/M chip · Clear,
   * then ←→ / h l / Home/End (preview-row / refresh-row parity). Input keeps
   * normal typing; h/l/j/k and Home/End never leave the field; arrows move only at text start/end.
   */
  function wireOpsFilterRowToolbarKeyboard(row) {
    if (!row) return;
    ensureOpsFilterRowKbHint(row);
    refreshOpsFilterRowRovingTabindex(row);
    if (row.dataset.opsFilterRowKbWired === '1') return;
    row.dataset.opsFilterRowKbWired = '1';
    if (!row.getAttribute('role')) {
      row.setAttribute('role', 'toolbar');
    }
    if (!row.getAttribute('aria-label')) {
      row.setAttribute('aria-label', 'List filter');
    }
    row.addEventListener('focusin', (e) => {
      const items = getOpsFilterRowItems(row);
      if (items.includes(e.target)) {
        refreshOpsFilterRowRovingTabindex(row, e.target);
        ensureOpsFilterRowKbHint(row);
      }
    });
    row.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const items = getOpsFilterRowItems(row);
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement);
      if (idx < 0) return;
      const active = items[idx];
      if (blockToolbarNavInTextField(e, active)) return;
      if ((e.key === 'Enter' || e.key === ' ') && active?.classList?.contains('ops-filter-clear')) {
        return;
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
        if (active?.classList?.contains('ops-filter-input') && !opsFilterInputAtMoveBoundary(active, 1)) {
          return;
        }
        next = Math.min(idx + 1, items.length - 1);
      } else if (back) {
        if (active?.classList?.contains('ops-filter-input') && !opsFilterInputAtMoveBoundary(active, -1)) {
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
      refreshOpsFilterRowRovingTabindex(row, items[next]);
      items[next].focus();
      if (items[next]?.classList?.contains('ops-filter-input') && typeof items[next].select === 'function') {
        const len = (items[next].value || '').length;
        items[next].setSelectionRange(len, len);
      }
    });
  }

  function ensureOpsFilterRowsToolbarKeyboard() {
    document.querySelectorAll('.ops-filter-row').forEach((row) => {
      wireOpsFilterRowToolbarKeyboard(row);
    });
  }

  /** @deprecated list captions replaced by filter-row chips — keep name for call-site clarity */
  function prependOpsFilterCaption(_el, total, shown, q, filterInputId) {
    if (filterInputId) paintOpsFilterMatch(filterInputId, total, shown, q);
  }

  /** Empty state when a filter is active but no rows match — warm title + Clear filter (AI Chat filter-miss calm). */
  function opsFilterMissHtml(message, filterKind, opts) {
    const kind = String(filterKind || '').replace(/[^a-z]/gi, '');
    const title = (opts && opts.title) || 'Nothing here yet';
    const calmClass =
      (opts && opts.calmClass) ||
      (kind === 'runs' && typeof opsRunsLaneFilter === 'string' && opsRunsLaneFilter === 'fail'
        ? 'is-fail-empty'
        : 'is-calm');
    const tip =
      calmClass === 'is-fail-empty'
        ? 'No failed turns. Click Clear filter for All'
        : 'Nothing matches this filter. Click Clear filter for All';
    return (
      `<div class="ops-empty ops-empty-filter-miss ${calmClass}" role="status" title="${escapeHtml(tip)}">` +
      `<div class="ops-empty-filter-title">${escapeHtml(title)}</div>` +
      `<div class="ops-empty-filter-msg">${escapeHtml(message)}</div>` +
      `<button type="button" class="ops-clear-filter" data-ops-clear-filter="${kind}">Clear filter</button>` +
      `</div>`
    );
  }

  /** Overview card empty state — filter-miss calm (warm title + solid wash) + Open-tab CTA. */
  function opsOverviewEmptyHtml(message, tab, ctaLabel, title) {
    const safeTab = String(tab || '').replace(/[^a-z]/gi, '');
    const label = ctaLabel || (safeTab ? `Open ${safeTab}` : 'Open tab');
    const heading = String(title || '').trim() || 'Nothing here yet';
    const tip = String(message || '').trim() || 'Nothing here yet — open the linked tab';
    return (
      `<div class="ops-empty ops-empty-filter-miss ops-empty-overview-cta is-calm" role="status" title="${escapeHtml(tip)}">` +
      `<div class="ops-empty-filter-title">${escapeHtml(heading)}</div>` +
      `<div class="ops-empty-filter-msg">${escapeHtml(message)}</div>` +
      `<button type="button" class="ops-clear-filter" data-ops-goto-tab="${safeTab}">${escapeHtml(label)}</button>` +
      `</div>`
    );
  }

  /** True-empty state on a list tab — warm title + calm wash (filter-miss / overview parity). */
  function opsTabEmptyHtml(title, hint, cta) {
    const tip = String(hint || title || '').trim() || 'Nothing here yet';
    const hintHtml = hint
      ? `<div class="ops-empty-tab-hint">${escapeHtml(hint)}</div>`
      : '';
    let ctaHtml = '';
    if (cta && cta.action === 'ai-chat') {
      const label = cta.label || 'Open AI Chat';
      ctaHtml =
        `<button type="button" class="ops-clear-filter" data-ops-open-ai-chat="1">${escapeHtml(label)}</button>`;
    }
    return (
      `<div class="ops-empty ops-empty-tab ops-empty-filter-miss is-calm" role="status" title="${escapeHtml(tip)}">` +
      `<div class="ops-empty-filter-title">${escapeHtml(title)}</div>` +
      hintHtml +
      ctaHtml +
      `</div>`
    );
  }

  /** Empty Live / session / Runs CTA — expand AI Chat (Monitors empty Add parity). */
  function openOpsAiChat() {
    const input = document.getElementById('chat-input');
    const section = document.querySelector('.ollama-section');
    if (!input || !section || section.style.display === 'none') {
      return false;
    }
    applyOpsCollapsed(true);
    if (typeof window.setSectionCollapsed === 'function') {
      window.setSectionCollapsed('ollama_collapsed', false);
    } else {
      try {
        localStorage.setItem('ollama_collapsed', 'false');
      } catch (_) {
        /* ignore */
      }
    }
    const content = document.getElementById('ollama-content');
    const collapsed =
      section.classList.contains('collapsed') ||
      content?.classList.contains('collapsed') ||
      content?.style.display === 'none';
    if (collapsed) {
      document.getElementById('ollama-header')?.click();
    }
    if (content) {
      content.classList.remove('collapsed');
      if (content.style.display === 'none') content.style.display = '';
    }
    section.classList.remove('collapsed');
    const collapseBtn = document.getElementById('ollama-collapse-btn');
    if (collapseBtn) collapseBtn.textContent = '−';
    try {
      section.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    } catch (_) {
      section.scrollIntoView?.(true);
    }
    setTimeout(() => {
      input.focus();
    }, 80);
    return true;
  }

  function clearOpsFilter(kind) {
    const map = {
      sessions: {
        id: 'ops-session-filter',
        clear() {
          const kindWasActive = !!opsSessionsFilterAttentionLabel();
          opsSessionFilterQ = '';
          setOpsSessionKindFilter('all');
          if (kindWasActive) {
            flashOpsSessionKindFilterClearBtn(
              document.getElementById('ops-session-kind-filter-clear')
            );
          }
        },
      },
      memory: {
        id: 'ops-memory-filter',
        clear() {
          const kindWasActive = !!opsMemoryFilterAttentionLabel();
          opsMemoryFilterQ = '';
          setOpsMemoryKindFilter('all');
          if (kindWasActive) {
            flashOpsMemoryKindFilterClearBtn(
              document.getElementById('ops-memory-kind-filter-clear')
            );
          }
        },
      },
      runs: {
        id: 'ops-runs-filter',
        clear() {
          const laneWasActive = !!opsRunsFilterAttentionLabel();
          opsRunsFilterQ = '';
          setOpsRunsLaneFilter('all');
          if (laneWasActive) {
            flashOpsRunsLaneFilterClearBtn(
              document.getElementById('ops-runs-lane-filter-clear')
            );
          }
        },
      },
      agents: {
        id: 'ops-agents-filter',
        clear() {
          const kindWasActive = !!opsAgentsFilterAttentionLabel();
          opsAgentsFilterQ = '';
          setOpsAgentsEnabledFilter('all');
          if (kindWasActive) {
            flashOpsAgentsEnabledFilterClearBtn(
              document.getElementById('ops-agents-enabled-filter-clear')
            );
          }
        },
      },
      schedules: {
        id: 'ops-schedules-filter',
        clear() {
          const kindWasActive = !!opsSchedulesFilterAttentionLabel();
          opsSchedulesFilterQ = '';
          setOpsSchedulesKindFilter('all');
          if (kindWasActive) {
            flashOpsSchedulesKindFilterClearBtn(
              document.getElementById('ops-schedules-kind-filter-clear')
            );
          }
        },
      },
    };
    const entry = map[kind];
    if (!entry) return false;
    ensureOpsSessionFilter();
    ensureOpsMemoryFilter();
    ensureOpsRunsFilter();
    ensureOpsAgentsFilter();
    ensureOpsSchedulesFilter();
    const input = document.getElementById(entry.id);
    if (input) {
      input.value = '';
      input.focus();
    }
    entry.clear();
    if (input) {
      input.classList.add('ops-filter-just-cleared');
      setTimeout(() => input.classList.remove('ops-filter-just-cleared'), 900);
    }
    return true;
  }

  const OPS_REFRESH_INTERVAL = 30000;
  const OPS_GLANCE_POLL_INTERVAL = 60000;
  let agentOpsInterval = null;
  let agentOpsGlanceInterval = null;
  let agentOpsCollapsed = true;
  let opsAgentCache = null;
  let opsAgentFileTab = 'soul';
  let opsAgentDirty = { soul: false, skill: false, mood: false };
  let opsAgentLoadText = null;
  let opsAgentSaveStatusTimer = null;
  let opsAgentSaveBusy = false;
  let opsRefreshInFlight = false;
  let opsRefreshFlashTimer = null;
  let opsLastRefreshMs = 0;
  let opsUpdatedAgoTimer = null;
  let opsDigestRefreshInFlight = false;
  let opsDigestRefreshFlashTimer = null;
  let opsSessionLoadRows = null;
  let opsSessionFilterQ = '';
  /** Sessions panel kind chip: `all` | `live` | `files` (Monitors All/Up/Down parity). */
  let opsSessionKindFilter = 'all';
  let opsLiveCache = [];
  let opsSessionFilesCache = [];
  let opsMemoryFilterQ = '';
  /** Knowledge panel kind chip: `all` | `discord` | `core` (Sessions All/Live/Files parity). */
  let opsMemoryKindFilter = 'all';
  let opsMemoryCache = [];
  let opsMemoryLoadText = null;
  let opsRunsFilterQ = '';
  /** Runs panel lane chip: `all` | `instant` | `lite` | `direct` | `slow` | `fail`. */
  let opsRunsLaneFilter = 'all';
  /** Wall time ≥ this ms counts as Slow (Monitors MONITOR_SLOW_MS / menu-bar Mon parity). */
  const OPS_RUNS_SLOW_MS = 2000;
  let opsRunsInsightsCache = null;
  /** Latest Redmine feature-health probe (Agent Ops health card + attention glance). */
  let opsRedmineHealthCache = null;
  /** Latest Ollama feature-health probe (Agent Ops attention glance; distinct from AI Chat live state). */
  let opsOllamaHealthCache = null;
  /** Latest Brave Search feature-health probe (Agent Ops attention glance). */
  let opsBraveHealthCache = null;
  /** Latest Browser (CDP) feature-health probe (Agent Ops attention glance). */
  let opsBrowserHealthCache = null;
  /** Latest MCP feature-health probe (Agent Ops attention glance). */
  let opsMcpHealthCache = null;
  let opsCursorHealthCache = null;
  let opsPerplexityHealthCache = null;
  let opsMastodonHealthCache = null;
  let opsTelegramHealthCache = null;
  let opsSlackHealthCache = null;
  let opsSignalHealthCache = null;
  /** Summary payload for Runs Insights lines (toolbar keyboard preview). */
  const opsInsightLineSummary = new WeakMap();
  let opsRunLoadQuestion = null;
  let opsScheduleLoadText = null;
  let opsAgentsFilterQ = '';
  /** Agents panel enabled chip: `all` | `on` | `off` (Sessions All/Live/Files parity). */
  let opsAgentsEnabledFilter = 'all';
  let opsAgentsCache = [];
  let opsSchedulesFilterQ = '';
  /** Schedules panel kind chip: `all` | `jobs` | `deliveries` (Sessions All/Live/Files parity). */
  let opsSchedulesKindFilter = 'all';
  let opsSchedulesCache = [];
  let opsDeliveriesCache = [];
  let opsActiveTab = 'agents';

// --- Agent Ops (Command Center: overview + detail tabs) ---

/** Health card → detail tab (same map as click navigation). */
const OPS_HEALTH_TAB_BY_KEY = {
    version: 'agents',
    discord: 'runs',
    redmine: 'agents',
    schedule: 'schedules',
    delivery: 'schedules',
    digest: 'runs',
};

/** Overview cards light up when their linked detail tab is active. */
function syncOpsOverviewCardActive(tab) {
    const active = tab || opsActiveTab || 'agents';
    document.querySelectorAll('.ops-overview-card').forEach((card) => {
        const link = card.querySelector('.ops-overview-link[data-goto-tab]');
        const goto = link?.dataset?.gotoTab || '';
        card.classList.toggle('is-active', !!goto && goto === active);
    });
}

/** Health cards light up when their linked detail tab is active (parity with overview). */
function syncOpsHealthCardActive(tab) {
    const active = tab || opsActiveTab || 'agents';
    document.querySelectorAll('.ops-health-card[data-health]').forEach((card) => {
        const goto = card.dataset.gotoTab || OPS_HEALTH_TAB_BY_KEY[card.dataset.health] || '';
        card.classList.toggle('is-active', !!goto && goto === active);
    });
}

function selectOpsTab(tab) {
    opsActiveTab = tab || 'agents';
    document.querySelectorAll('.agent-ops-tab').forEach((b) => {
        if (!b.dataset.opsTab) return;
        b.classList.toggle('active', b.dataset.opsTab === tab);
    });
    refreshOpsTabBarRovingTabindex();
    document.querySelectorAll('.agent-ops-panel').forEach((p) => {
        p.classList.toggle('active', p.id === `ops-panel-${tab}`);
    });
    syncOpsOverviewCardActive(opsActiveTab);
    syncOpsHealthCardActive(opsActiveTab);
    const panel = document.getElementById(`ops-panel-${tab}`);
    const tabs = document.querySelector('.agent-ops-tabs');
    (panel || tabs)?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    if (typeof window.setCpuUiSectionValue === 'function') {
        window.setCpuUiSectionValue('agent_ops_tab', tab);
    } else {
        try {
            localStorage.setItem('agent_ops_tab', tab);
        } catch (_) {}
    }
    // Fail/Slow strip defers only while Runs Fail/Slow Filter is showing.
    applyOpsRunsAttentionGlanceState();
    refreshOpsPanelFilterAttentionGlances();
}

function focusActiveOpsFilter() {
    const idByTab = {
        sessions: 'ops-session-filter',
        memory: 'ops-memory-filter',
        runs: 'ops-runs-filter',
        agents: 'ops-agents-filter',
        schedules: 'ops-schedules-filter',
    };
    const id = idByTab[opsActiveTab];
    if (!id) return false;
    ensureOpsSessionFilter();
    ensureOpsMemoryFilter();
    ensureOpsRunsFilter();
    ensureOpsAgentsFilter();
    ensureOpsSchedulesFilter();
    const input = document.getElementById(id);
    if (!input) return false;
    input.focus();
    input.select?.();
    return true;
}

/** Scroll health + overview into view (1–5 jump into detail panels). */
function showOpsOverview() {
    const health = document.getElementById('ops-health-row');
    const grid = document.getElementById('ops-overview-grid');
    const target = health || grid;
    try {
        target?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    } catch (_) {
        target?.scrollIntoView?.(true);
    }
    const flash = (el) => {
        if (!el) return;
        el.classList.remove('ops-overview-jump-flash');
        void el.offsetWidth;
        el.classList.add('ops-overview-jump-flash');
    };
    flash(document.getElementById('ops-overview-jump'));
    flash(grid);
    return !!target;
}

function wireOpsOverviewJump(btn) {
    if (!btn || btn.dataset.opsOverviewJumpWired === '1') return;
    btn.dataset.opsOverviewJumpWired = '1';
    btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (agentOpsCollapsed) applyOpsCollapsed(false);
        showOpsOverview();
    });
}

/** Visible 0 Overview control at the start of the tab strip.
 * Theme HTML ships it. Create it only when an older shell omitted it.
 */
function ensureOpsOverviewJump() {
    const tabs = document.querySelector('.agent-ops-tabs');
    if (!tabs) return null;
    let btn = document.getElementById('ops-overview-jump');
    if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'ops-overview-jump';
        btn.className = 'agent-ops-tab ops-overview-jump';
        btn.title = 'Overview · press 0';
        btn.setAttribute('aria-keyshortcuts', '0');
        btn.setAttribute('aria-label', 'Jump to overview');
        const digit = document.createElement('span');
        digit.className = 'ops-tab-digit';
        digit.setAttribute('aria-hidden', 'true');
        digit.textContent = '0';
        btn.appendChild(digit);
        btn.appendChild(document.createTextNode('Overview'));
        tabs.insertBefore(btn, tabs.firstChild);
    }
    wireOpsOverviewJump(btn);
    return btn;
}

/** Show digit keys on tab buttons (Hermes-style 1–5 already bound). */
function ensureOpsTabDigits() {
    const digits = {
        agents: '1',
        sessions: '2',
        schedules: '3',
        memory: '4',
        runs: '5',
    };
    document.querySelectorAll('.agent-ops-tab').forEach((btn) => {
        const tab = btn.dataset.opsTab || '';
        const d = digits[tab];
        if (!d) return;
        if (btn.querySelector('.ops-tab-digit')) {
            if (!btn.dataset.opsTabLabel) {
                const raw = (btn.textContent || '')
                    .replace(/^\s*\d+\s*/, '')
                    .trim();
                btn.dataset.opsTabLabel = raw || tab;
            }
            if (!btn.getAttribute('title')) {
                btn.setAttribute(
                    'title',
                    `${btn.dataset.opsTabLabel} · press ${d}`
                );
            }
            if (!btn.getAttribute('aria-keyshortcuts')) {
                btn.setAttribute('aria-keyshortcuts', d);
            }
            return;
        }
        const label = (btn.textContent || tab || '').trim() || tab;
        const span = document.createElement('span');
        span.className = 'ops-tab-digit';
        span.setAttribute('aria-hidden', 'true');
        span.textContent = d;
        btn.insertBefore(span, btn.firstChild);
        btn.dataset.opsTabLabel = label;
        btn.setAttribute('title', `${label} · press ${d}`);
        if (!btn.getAttribute('aria-keyshortcuts')) {
            btn.setAttribute('aria-keyshortcuts', d);
        }
    });
}

/** Focusable tab-bar buttons in DOM order (0 Overview · Agents · Sessions · …). */
function getOpsTabBarButtons() {
    const tabs = document.querySelector('.agent-ops-tabs');
    if (!tabs) return [];
    return Array.from(tabs.querySelectorAll(':scope > .agent-ops-tab')).filter((el) => {
        if (!el || el.hidden) return false;
        return el.getClientRects().length > 0 || el.offsetParent !== null || tabs.contains(el);
    });
}

function refreshOpsTabBarRovingTabindex(preferred) {
    const buttons = getOpsTabBarButtons();
    if (!buttons.length) return;
    const activeTab = opsActiveTab || 'agents';
    const activeBtn = buttons.find((el) => el.dataset.opsTab === activeTab);
    const focused = buttons.find((el) => el === document.activeElement);
    const current =
        (preferred && buttons.includes(preferred) && preferred) ||
        focused ||
        buttons.find((el) => el.tabIndex === 0) ||
        activeBtn ||
        buttons[0];
    for (const el of buttons) {
        el.tabIndex = el === current ? 0 : -1;
    }
}

/** Theme HTML ships the tab-bar hint under the tabs. Create it only on older shells. */
function ensureOpsTabBarKbHint() {
    const tabs = document.querySelector('.agent-ops-tabs');
    if (!tabs) return;
    let hint = document.getElementById('ops-tab-bar-kb-hint');
    if (!hint) {
        hint = document.createElement('div');
        hint.id = 'ops-tab-bar-kb-hint';
        hint.className = 'ops-tab-bar-kb-hint';
        hint.setAttribute('aria-hidden', 'true');
        tabs.insertAdjacentElement('afterend', hint);
    }
    if (hint.previousElementSibling !== tabs) {
        tabs.insertAdjacentElement('afterend', hint);
    }
    /* Design-review feature-agent-ops: shorter, warmer tab-bar hint (KISS). */
    hint.textContent =
        'Tab a tab · ← → / h l · Home/End · Enter / Space opens overview or the list';
}

function getOpsFileTabButtons() {
    const tabs = document.querySelector('.ops-file-tabs');
    if (!tabs) return [];
    return Array.from(tabs.querySelectorAll(':scope > .ops-file-tab')).filter((el) => {
        if (!el || el.hidden) return false;
        const detail = document.getElementById('ops-agent-detail');
        if (detail?.hidden) return false;
        return el.getClientRects().length > 0 || el.offsetParent !== null || tabs.contains(el);
    });
}

function refreshOpsFileTabRovingTabindex(preferred) {
    const buttons = getOpsFileTabButtons();
    if (!buttons.length) return;
    const activeBtn = buttons.find((el) => el.classList.contains('active'));
    const focused = buttons.find((el) => el === document.activeElement);
    const current =
        (preferred && buttons.includes(preferred) && preferred) ||
        focused ||
        buttons.find((el) => el.tabIndex === 0) ||
        activeBtn ||
        buttons[0];
    for (const el of buttons) {
        el.tabIndex = el === current ? 0 : -1;
    }
}

/** Theme HTML ships the file-tab hint under Soul · Skill · Mood. Create it only on older shells. */
function ensureOpsFileTabKbHint() {
    const tabs = document.querySelector('.ops-file-tabs');
    if (!tabs) return;
    let hint = document.getElementById('ops-file-tab-kb-hint');
    if (!hint) {
        hint = document.createElement('div');
        hint.id = 'ops-file-tab-kb-hint';
        hint.className = 'ops-file-tab-kb-hint';
        hint.setAttribute('aria-hidden', 'true');
        tabs.insertAdjacentElement('afterend', hint);
    }
    if (hint.previousElementSibling !== tabs) {
        tabs.insertAdjacentElement('afterend', hint);
    }
    /* Design-review feature-agent-ops: shorter, warmer file-tab tip (KISS; tab-bar parity). */
    hint.textContent =
        'Tab Soul · Skill · Mood · ← → / h l · Home/End · Enter / Space switches';
}

/**
 * File-tab toolbar keyboard — focus Soul · Skill · Mood, then ←→ / h l / Home/End
 * (tab-bar / refresh-row parity). Enter/Space keeps existing tab activate.
 */
function ensureOpsFileTabToolbarKeyboard() {
    const tabs = document.querySelector('.ops-file-tabs');
    if (!tabs) return;
    ensureOpsFileTabKbHint();
    refreshOpsFileTabRovingTabindex();
    if (tabs.dataset.opsFileTabKbWired === '1') return;
    tabs.dataset.opsFileTabKbWired = '1';
    if (!tabs.getAttribute('role')) {
        tabs.setAttribute('role', 'toolbar');
    }
    if (!tabs.getAttribute('aria-label')) {
        tabs.setAttribute('aria-label', 'Agent soul, skill, and mood');
    }
    tabs.addEventListener('focusin', (e) => {
        const buttons = getOpsFileTabButtons();
        if (buttons.includes(e.target)) refreshOpsFileTabRovingTabindex(e.target);
    });
    tabs.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const buttons = getOpsFileTabButtons();
        if (!buttons.length) return;
        const idx = buttons.indexOf(document.activeElement);
        if (idx < 0) return;
        let next = -1;
        if (
            e.key === 'ArrowRight' ||
            e.key === 'l' ||
            e.key === 'ArrowDown' ||
            e.key === 'j'
        ) {
            next = Math.min(idx + 1, buttons.length - 1);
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
            next = buttons.length - 1;
        } else {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (next === idx) return;
        refreshOpsFileTabRovingTabindex(buttons[next]);
        buttons[next].focus();
    });
}

/** Focusable agent edit-action items in DOM order (Save · Load into AI Chat · Back). */
function getOpsAgentEditActionItems() {
    const row = document.getElementById('ops-agent-edit-actions');
    if (!row) return [];
    const detail = document.getElementById('ops-agent-detail');
    if (detail?.hidden) return [];
    const items = [];
    const save = document.getElementById('ops-agent-save');
    const load = document.getElementById('ops-agent-load-chat');
    const back = document.getElementById('ops-agent-back');
    if (save && !save.hidden) items.push(save);
    if (load && !load.hidden) items.push(load);
    if (back && !back.hidden) items.push(back);
    return items.filter((el) => {
        if (!el || el.hidden) return false;
        return el.getClientRects().length > 0 || el.offsetParent !== null || row.contains(el);
    });
}

function refreshOpsAgentEditActionsRovingTabindex(preferred) {
    const items = getOpsAgentEditActionItems();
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

/** Theme shells ship the class without the id. Stamp it so keyboard wiring can find the row. */
function ensureOpsAgentEditActionsRow() {
    let row = document.getElementById('ops-agent-edit-actions');
    if (!row) {
        row = document.querySelector('.ops-agent-edit-actions');
        if (row) row.id = 'ops-agent-edit-actions';
    }
    return row;
}

/** Theme HTML ships the edit-actions hint under Save · Load into AI Chat · Back. Create it only on older shells. */
function ensureOpsAgentEditActionsKbHint() {
    const row = ensureOpsAgentEditActionsRow();
    if (!row) return;
    let hint = document.getElementById('ops-agent-edit-actions-kb-hint');
    if (!hint) {
        hint = document.createElement('div');
        hint.id = 'ops-agent-edit-actions-kb-hint';
        hint.className = 'ops-agent-edit-actions-kb-hint';
        hint.setAttribute('aria-hidden', 'true');
        row.insertAdjacentElement('afterend', hint);
    }
    if (hint.previousElementSibling !== row) {
        row.insertAdjacentElement('afterend', hint);
    }
    /* Design-review feature-agent-ops: shorter, warmer edit-actions tip (KISS; refresh-row parity). */
    hint.textContent =
        'Tab Save · Load · Back · ← → / h l · Home/End · Enter / Space runs it';
}

/**
 * Agent edit-actions toolbar keyboard — focus Save · Load into AI Chat · Back,
 * then ←→ / h l / Home/End (file-tab / refresh-row parity). Enter/Space keeps
 * existing button activate.
 */
function ensureOpsAgentEditActionsToolbarKeyboard() {
    const row = ensureOpsAgentEditActionsRow();
    if (!row) return;
    ensureOpsAgentEditActionsKbHint();
    refreshOpsAgentEditActionsRovingTabindex();
    if (row.dataset.opsAgentEditActionsKbWired === '1') return;
    row.dataset.opsAgentEditActionsKbWired = '1';
    if (!row.getAttribute('role')) {
        row.setAttribute('role', 'toolbar');
    }
    if (!row.getAttribute('aria-label')) {
        row.setAttribute('aria-label', 'Agent file save and navigation');
    }
    row.addEventListener('focusin', (e) => {
        const items = getOpsAgentEditActionItems();
        if (items.includes(e.target)) refreshOpsAgentEditActionsRovingTabindex(e.target);
    });
    row.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const items = getOpsAgentEditActionItems();
        if (!items.length) return;
        const idx = items.indexOf(document.activeElement);
        if (idx < 0) return;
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
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (next === idx) return;
        refreshOpsAgentEditActionsRovingTabindex(items[next]);
        items[next].focus();
    });
}

/** Preview-row specs: copy chip · Load into AI Chat (Sessions / Runs / Schedules / Knowledge). */
const OPS_PREVIEW_ROW_SPECS = [
    {
        key: 'sessions',
        panelId: 'ops-panel-sessions',
        copyId: 'ops-session-copy-chip',
        loadId: 'ops-session-load-chat',
        hintId: 'ops-session-preview-kb-hint',
        anchorId: 'ops-session-preview',
        ariaLabel: 'Session preview actions',
    },
    {
        key: 'runs',
        panelId: 'ops-panel-runs',
        copyId: 'ops-runs-copy-chip',
        loadId: 'ops-runs-load-chat',
        hintId: 'ops-runs-preview-kb-hint',
        anchorId: 'ops-runs-preview',
        ariaLabel: 'Run preview actions',
    },
    {
        key: 'schedules',
        panelId: 'ops-panel-schedules',
        copyId: 'ops-schedule-copy-chip',
        loadId: 'ops-schedules-load-chat',
        hintId: 'ops-schedules-preview-kb-hint',
        anchorId: 'ops-schedule-preview',
        ariaLabel: 'Schedule preview actions',
    },
    {
        key: 'memory',
        panelId: 'ops-panel-memory',
        copyId: 'ops-memory-copy-chip',
        loadId: 'ops-memory-load-chat',
        hintId: 'ops-memory-preview-kb-hint',
        anchorId: 'ops-memory-preview',
        ariaLabel: 'Knowledge preview actions',
    },
];

function getOpsPreviewRowItems(spec) {
    if (!spec) return [];
    const panel = document.getElementById(spec.panelId);
    if (!panel || panel.hidden) return [];
    const items = [];
    const copy = document.getElementById(spec.copyId);
    const load = document.getElementById(spec.loadId);
    if (copy && !copy.hidden) items.push(copy);
    if (load && !load.hidden) items.push(load);
    return items.filter((el) => {
        if (!el || el.hidden) return false;
        return el.getClientRects().length > 0 || el.offsetParent !== null;
    });
}

function refreshOpsPreviewRowRovingTabindex(spec, preferred) {
    const items = getOpsPreviewRowItems(spec);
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

function refreshAllOpsPreviewRowRovingTabindex(preferredByKey) {
    for (const spec of OPS_PREVIEW_ROW_SPECS) {
        const preferred =
            preferredByKey && preferredByKey[spec.key]
                ? document.getElementById(preferredByKey[spec.key])
                : null;
        refreshOpsPreviewRowRovingTabindex(spec, preferred);
    }
}

function ensureOpsPreviewRowKbHint(spec) {
    if (!spec) return;
    const anchor = document.getElementById(spec.anchorId);
    if (!anchor || !anchor.parentNode) return;
    let hint = document.getElementById(spec.hintId);
    if (!hint) {
        hint = document.createElement('div');
        hint.id = spec.hintId;
        hint.className = 'ops-preview-row-kb-hint';
        hint.setAttribute('aria-hidden', 'true');
        const load = document.getElementById(spec.loadId);
        if (load && load.parentNode === anchor.parentNode) {
            load.parentNode.insertBefore(hint, load.nextSibling);
        } else {
            anchor.parentNode.insertBefore(hint, anchor.nextSibling);
        }
    }
    const items = getOpsPreviewRowItems(spec);
    hint.hidden = items.length < 2;
    /* Design-review feature-agent-ops: shorter, warmer preview-row tip (KISS; refresh-row parity). */
    hint.textContent =
        'Tab Copy · Load · ← → / h l · Home/End · Enter / Space runs it';
}

function wireOpsPreviewRowToolbarKeyboard(spec) {
    if (!spec) return;
    const anchor = document.getElementById(spec.anchorId);
    if (!anchor || !anchor.parentNode) return;
    const host = anchor.parentNode;
    ensureOpsPreviewRowKbHint(spec);
    refreshOpsPreviewRowRovingTabindex(spec);
    const wireKey = `opsPreviewRowKbWired_${spec.key}`;
    if (host.dataset[wireKey] === '1') return;
    host.dataset[wireKey] = '1';
    if (!host.dataset.opsPreviewRowToolbar) {
        host.dataset.opsPreviewRowToolbar = spec.key;
    }
    host.addEventListener('focusin', (e) => {
        const items = getOpsPreviewRowItems(spec);
        if (items.includes(e.target)) {
            refreshOpsPreviewRowRovingTabindex(spec, e.target);
            ensureOpsPreviewRowKbHint(spec);
        }
    });
    host.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const items = getOpsPreviewRowItems(spec);
        if (!items.length) return;
        const idx = items.indexOf(document.activeElement);
        if (idx < 0) return;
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
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (next === idx) return;
        refreshOpsPreviewRowRovingTabindex(spec, items[next]);
        items[next].focus();
    });
}

/** Preview-row toolbar keyboard — copy chip · Load into AI Chat (edit-actions parity). */
function ensureOpsPreviewRowsToolbarKeyboard() {
    for (const spec of OPS_PREVIEW_ROW_SPECS) {
        wireOpsPreviewRowToolbarKeyboard(spec);
    }
}

/**
 * Tab-bar toolbar keyboard — focus 0 Overview · Agents · Sessions · Schedules ·
 * Knowledge · Runs, then ←→ / h l / Home/End (overview-card / health-strip parity).
 * Enter/Space keep existing tab activate.
 */
function ensureOpsTabBarToolbarKeyboard() {
    const tabs = document.querySelector('.agent-ops-tabs');
    if (!tabs) return;
    ensureOpsTabBarKbHint();
    refreshOpsTabBarRovingTabindex();
    if (tabs.dataset.opsTabBarKbWired === '1') return;
    tabs.dataset.opsTabBarKbWired = '1';
    if (!tabs.getAttribute('role')) {
        tabs.setAttribute('role', 'toolbar');
    }
    if (!tabs.getAttribute('aria-label')) {
        tabs.setAttribute('aria-label', 'Agent Ops tabs');
    }
    tabs.addEventListener('focusin', (e) => {
        const buttons = getOpsTabBarButtons();
        if (buttons.includes(e.target)) refreshOpsTabBarRovingTabindex(e.target);
    });
    tabs.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const buttons = getOpsTabBarButtons();
        if (!buttons.length) return;
        const idx = buttons.indexOf(document.activeElement);
        if (idx < 0) return;
        let next = -1;
        if (
            e.key === 'ArrowRight' ||
            e.key === 'l' ||
            e.key === 'ArrowDown' ||
            e.key === 'j'
        ) {
            next = Math.min(idx + 1, buttons.length - 1);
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
            next = buttons.length - 1;
        } else {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (next === idx) return;
        refreshOpsTabBarRovingTabindex(buttons[next]);
        buttons[next].focus();
    });
}

/** Inventory counts on tabs (agents / sessions / schedules / knowledge / runs).
 * Theme HTML ships the pill (None yet). Create it only when an older shell omitted it.
 * A zero count stays None yet. A positive count replaces that word.
 */
function ensureOpsTabCountEl(btn) {
    let el = btn.querySelector('.ops-tab-count');
    if (el) return el;
    el = document.createElement('span');
    el.className = 'ops-tab-count is-zero';
    el.setAttribute('aria-hidden', 'true');
    el.textContent = 'None yet';
    btn.appendChild(el);
    return el;
}

function paintOpsTabCounts(counts) {
    ensureOpsTabDigits();
    const digits = {
        agents: '1',
        sessions: '2',
        schedules: '3',
        memory: '4',
        runs: '5',
    };
    const c = counts || {};
    document.querySelectorAll('.agent-ops-tab').forEach((btn) => {
        const tab = btn.dataset.opsTab || '';
        if (!(tab in c)) return;
        const n = Math.max(0, Number(c[tab]) || 0);
        const el = ensureOpsTabCountEl(btn);
        // Zero stays "None yet" so the first-paint pill does not shrink to 0.
        const shown = n === 0 ? 'None yet' : String(n);
        el.textContent = shown;
        el.hidden = false;
        el.classList.toggle('is-zero', n === 0);
        const label =
            btn.dataset.opsTabLabel ||
            tab;
        const d = digits[tab] || '';
        btn.setAttribute(
            'title',
            d ? `${label} · ${shown} · press ${d}` : `${label} · ${shown}`
        );
    });
}

/** Calm first-paint pill. Theme HTML ships the same span; older shells get it here. */
function opsOverviewHeadCountHtml(label) {
    const text = String(label || 'None yet');
    return (
        `<span class="ops-overview-head-count is-zero" aria-hidden="true" title="${text}">` +
        `${text}</span>`
    );
}

/**
 * Inventory/status pill in an overview card head (tab-count parity).
 * Theme HTML ships the pill (None yet / Quiet / Queue clear).
 * Create it only when an older shell omitted it.
 * Keeps the glance number next to the title while rows scroll in the body.
 * @param {string} cardId
 * @param {string|null|undefined} text — empty/null hides the pill
 * @param {{ zero?: boolean }} [opts]
 */
function paintOpsOverviewHeadCount(cardId, text, opts) {
    const card = document.getElementById(cardId);
    if (!card) return;
    const head = card.querySelector('.ops-overview-head');
    if (!head) return;
    let el = head.querySelector('.ops-overview-head-count');
    const label = String(text || '').trim();
    if (!label) {
        if (el) {
            el.hidden = true;
            el.textContent = '';
            el.removeAttribute('title');
            el.classList.remove('is-zero');
        }
        return;
    }
    if (!el) {
        el = document.createElement('span');
        el.className = 'ops-overview-head-count';
        el.setAttribute('aria-hidden', 'true');
        const link = head.querySelector('.ops-overview-link');
        if (link) head.insertBefore(el, link);
        else head.appendChild(el);
    }
    el.hidden = false;
    el.textContent = label;
    el.title = label;
    const zero = !!(opts && opts.zero);
    el.classList.toggle('is-zero', zero);
}

/* Design-review feature-agent-ops: shorter, warmer tips (KISS; metrics kb-hint parity). */
const OPS_KEYBOARD_HINT =
    'Tabs · filters · lists · ← → / h l · j k · Home/End · Enter / Space · c copies · / Esc · r refresh · R digest · ?';

/** Theme HTML ships the row-selection tips under the tab-bar hint. Create it only on older shells. */
function ensureOpsKeyboardHint() {
    const tabs = document.querySelector('.agent-ops-tabs');
    if (!tabs || !tabs.parentNode) return;
    let hint = document.getElementById('ops-keyboard-hint');
    if (!hint) {
        hint = tabs.parentNode.querySelector(':scope > .ops-keyboard-hint');
    }
    if (!hint) {
        hint = document.createElement('div');
        hint.id = 'ops-keyboard-hint';
        hint.className = 'ops-row-meta ops-keyboard-hint';
        hint.setAttribute('aria-hidden', 'true');
        hint.textContent = OPS_KEYBOARD_HINT;
        const tabBarHint = document.getElementById('ops-tab-bar-kb-hint');
        if (tabBarHint && tabBarHint.parentNode === tabs.parentNode) {
            tabBarHint.insertAdjacentElement('afterend', hint);
        } else {
            tabs.insertAdjacentElement('afterend', hint);
        }
    }
    if (!hint.id) hint.id = 'ops-keyboard-hint';
    const tabBarHint = document.getElementById('ops-tab-bar-kb-hint');
    const wantPrev = tabBarHint && tabBarHint.parentNode === tabs.parentNode ? tabBarHint : tabs;
    if (hint.previousElementSibling !== wantPrev) {
        wantPrev.insertAdjacentElement('afterend', hint);
    }
    hint.textContent = OPS_KEYBOARD_HINT;
}

/** Hermes-style: ? flashes the keyboard tips row when not typing. */
function flashOpsKeyboardHint() {
    ensureOpsKeyboardHint();
    const hint = document.getElementById('ops-keyboard-hint');
    if (!hint) return false;
    hint.classList.remove('ops-keyboard-hint-flash');
    // Retrigger CSS animation.
    void hint.offsetWidth;
    hint.classList.add('ops-keyboard-hint-flash');
    hint.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    return true;
}

/** Overview card first paint — match empty head "None yet" (not pulsing Loading…). */
function opsOverviewFirstPaintHtml() {
    return (
        `<div class="ops-empty ops-empty-compact ops-empty-filter-miss is-calm" role="status">` +
        `<div class="ops-empty-filter-title">None yet</div>` +
        `</div>`
    );
}

/** Theme HTML ships the Agents card first. Create it only when an older shell omitted it. */
function ensureOpsOverviewAgentsCard() {
    const grid = document.getElementById('ops-overview-grid');
    if (!grid || document.getElementById('ops-overview-agents')) return;
    const card = document.createElement('div');
    card.className = 'ops-overview-card';
    card.id = 'ops-overview-agents';
    card.innerHTML =
        `<div class="ops-overview-head">` +
        `<h3>Agents</h3>` +
        opsOverviewHeadCountHtml('None yet') +
        `<button type="button" class="ops-overview-link" data-goto-tab="agents">Open</button>` +
        `</div>` +
        `<div class="ops-overview-body" id="ops-overview-agents-body">` +
        opsOverviewFirstPaintHtml() +
        `</div>`;
    grid.insertBefore(card, grid.firstChild);
}

/** Theme HTML ships the Runs card. Create it only when an older shell omitted it. */
function ensureOpsOverviewRunsCard() {
    const grid = document.getElementById('ops-overview-grid');
    if (!grid || document.getElementById('ops-overview-runs')) return;
    const card = document.createElement('div');
    card.className = 'ops-overview-card';
    card.id = 'ops-overview-runs';
    card.innerHTML =
        `<div class="ops-overview-head">` +
        `<h3>Runs</h3>` +
        opsOverviewHeadCountHtml('None yet') +
        `<button type="button" class="ops-overview-link" data-goto-tab="runs">Open</button>` +
        `</div>` +
        `<div class="ops-overview-body" id="ops-overview-runs-body">` +
        opsOverviewFirstPaintHtml() +
        `</div>`;
    grid.appendChild(card);
}

/** Theme HTML ships the Digest card after Runs. Create it only when an older shell omitted it. */
function ensureOpsOverviewDigestCard() {
    const grid = document.getElementById('ops-overview-grid');
    if (!grid || document.getElementById('ops-overview-digest')) return;
    ensureOpsOverviewRunsCard();
    const card = document.createElement('div');
    card.className = 'ops-overview-card';
    card.id = 'ops-overview-digest';
    card.innerHTML =
        `<div class="ops-overview-head">` +
        `<h3>Digest</h3>` +
        opsOverviewHeadCountHtml('Queue clear') +
        `<button type="button" class="ops-overview-link" data-goto-tab="runs">Open</button>` +
        `</div>` +
        `<div class="ops-overview-body" id="ops-overview-digest-body">` +
        opsOverviewFirstPaintHtml() +
        `</div>`;
    const runs = document.getElementById('ops-overview-runs');
    if (runs && runs.nextSibling) {
        grid.insertBefore(card, runs.nextSibling);
    } else if (runs) {
        grid.appendChild(card);
    } else {
        grid.appendChild(card);
    }
}

function setupAgentOps() {
    const activeBtn = document.querySelector('.agent-ops-tab.active');
    if (activeBtn?.dataset?.opsTab) opsActiveTab = activeBtn.dataset.opsTab;
    ensureOpsRefreshRowPlacement();
    ensureOpsOverviewJump();
    ensureOpsTabDigits();
    ensureOpsTabBarToolbarKeyboard();
    ensureOpsFileTabToolbarKeyboard();
    ensureOpsAgentEditActionsToolbarKeyboard();
    ensureOpsPreviewRowsToolbarKeyboard();
    ensureOpsRefreshRowToolbarKeyboard();
    ensureOpsFilterRowsToolbarKeyboard();
    ensureOpsInsightsToolbarKeyboard();
    ensureOpsKeyboardHint();
    ensureOpsUpdatedAgo();
    ensureOpsOverviewAgentsCard();
    ensureOpsOverviewRunsCard();
    ensureOpsOverviewDigestCard();
    wireOpsOverviewCardNavigation();
    syncOpsOverviewCardActive(opsActiveTab);
    syncOpsHealthCardActive(opsActiveTab);
    document.querySelectorAll('.agent-ops-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            const tab = btn.dataset.opsTab;
            if (!tab) return;
            selectOpsTab(tab);
        });
    });
    document.querySelectorAll('.ops-overview-link').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const tab = btn.dataset.gotoTab;
            if (!tab) return;
            // Ensure pane is open (dashboard can leave it collapsed)
            if (agentOpsCollapsed) applyOpsCollapsed(false);
            if (tab === 'agents') preferOpsAgentsEnabledFromOverview();
            if (tab === 'runs') preferOpsRunsLaneFromOverview();
            if (tab === 'schedules') preferOpsSchedulesKindFromOverview();
            if (tab === 'memory') preferOpsMemoryKindFromOverview();
            selectOpsTab(tab);
        });
    });
    const opsRoot =
      document.getElementById('agent-ops-section') ||
      document.querySelector('.agent-ops-section');
    if (opsRoot && opsRoot.dataset.opsClearFilterBound !== '1') {
      opsRoot.dataset.opsClearFilterBound = '1';
      opsRoot.addEventListener('click', (e) => {
        const btn = e.target?.closest?.('.ops-clear-filter, .ops-filter-clear');
        if (!btn || !opsRoot.contains(btn)) return;
        e.preventDefault();
        e.stopPropagation();
        if (btn.dataset.opsOpenAiChat) {
          openOpsAiChat();
          return;
        }
        const gotoTab = btn.dataset.opsGotoTab || '';
        if (gotoTab) {
          if (agentOpsCollapsed) applyOpsCollapsed(false);
          selectOpsTab(gotoTab);
          return;
        }
        clearOpsFilter(btn.dataset.opsClearFilter || '');
      });
    }
    document.querySelectorAll('.ops-file-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (opsAgentDirty[opsAgentFileTab] && opsAgentCache) {
                syncOpsAgentEditorToCache();
            }
            opsAgentFileTab = btn.dataset.file;
            document.querySelectorAll('.ops-file-tab').forEach((b) => b.classList.toggle('active', b === btn));
            renderOpsAgentPreview();
            refreshOpsAgentLoadText();
        });
    });
    document.getElementById('ops-agent-back')?.addEventListener('click', () => {
        if (Object.values(opsAgentDirty).some(Boolean)) {
            const ok = window.confirm('Discard unsaved soul/skill/mood changes?');
            if (!ok) return;
        }
        closeOpsAgentDetail();
    });
    document.getElementById('ops-agent-save')?.addEventListener('click', () => saveOpsAgentFile());
    ensureOpsAgentEditor();
    document.getElementById('ops-refresh-btn')?.addEventListener('click', () =>
        refreshAgentOps({ userTriggered: true })
    );
    document.getElementById('ops-digest-refresh-btn')?.addEventListener('click', () => refreshOpsDigest());
    const loadChatBtn = document.getElementById('ops-session-load-chat');
    loadChatBtn?.addEventListener('click', () => loadOpsSessionIntoChat());
    if (loadChatBtn) {
        loadChatBtn.title = 'Load preview into AI Chat (Enter / Space)';
        if (!loadChatBtn.dataset.opsEnterHint) {
            loadChatBtn.dataset.opsEnterHint = '1';
            loadChatBtn.textContent = 'Load into AI Chat';
        }
    }
    ensureOpsSessionFilter();
    ensureOpsMemoryFilter();
    ensureOpsRunsFilter();
    ensureOpsAgentsFilter();
    ensureOpsSchedulesFilter();
    if (!window.__opsFilterSlashBound) {
        window.__opsFilterSlashBound = true;
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) {
                if (tryOpsAgentDetailEscape(e)) return;
                if (tryOpsPreviewEscape(e)) return;
                if (tryOpsClearSelectionEscape(e)) return;
            }
            if (
                (e.key === 'Enter' || e.key === ' ')
                && !e.metaKey
                && !e.ctrlKey
                && !e.altKey
            ) {
                const t = e.target;
                const tag = (t && t.tagName) || '';
                // Space in inputs must type a space; Enter in filters still opens rows.
                if (e.key === ' ' && (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable)) {
                    return;
                }
                if (tryOpsSessionEnterLoad(e)) return;
                if (tryOpsRunsEnterLoad(e)) return;
                if (tryOpsSchedulesEnterLoad(e)) return;
                if (tryOpsMemoryEnterLoad(e)) return;
                if (tryOpsAgentsEnterLoad(e)) return;
                if (tryOpsMemoryEnter(e)) return;
                if (tryOpsRunsEnter(e)) return;
                if (tryOpsAgentsEnter(e)) return;
                if (tryOpsSchedulesEnter(e)) return;
            }
            // Hermes-style: 0 jumps to overview; 1–5 jump detail tabs (when not typing).
            if (!e.metaKey && !e.ctrlKey && !e.altKey && /^[0-5]$/.test(e.key)) {
                if (agentOpsCollapsed) return;
                const t = e.target;
                const tag = (t && t.tagName) || '';
                if (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable) return;
                if (!document.getElementById('agent-ops') && !document.querySelector('.agent-ops-tabs')) {
                    return;
                }
                if (e.key === '0') {
                    e.preventDefault();
                    showOpsOverview();
                    return;
                }
                const byDigit = {
                    1: 'agents',
                    2: 'sessions',
                    3: 'schedules',
                    4: 'memory',
                    5: 'runs',
                };
                const tab = byDigit[e.key];
                if (tab) {
                    e.preventDefault();
                    selectOpsTab(tab);
                    return;
                }
            }
            if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                if (agentOpsCollapsed) return;
                const t = e.target;
                const tag = (t && t.tagName) || '';
                if (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable) return;
                if (!document.getElementById('agent-ops') && !document.querySelector('.agent-ops-tabs')) {
                    return;
                }
                const order = ['agents', 'sessions', 'schedules', 'memory', 'runs'];
                let idx = order.indexOf(opsActiveTab);
                if (idx < 0) idx = 0;
                idx = e.key === 'ArrowRight'
                    ? (idx + 1) % order.length
                    : (idx - 1 + order.length) % order.length;
                e.preventDefault();
                selectOpsTab(order[idx]);
                return;
            }
            if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                if (tryOpsArrowMoveSelection(e)) return;
            }
            if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'Home' || e.key === 'End')) {
                if (tryOpsArrowMoveSelection(e)) return;
            }
            if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'PageUp' || e.key === 'PageDown')) {
                if (tryOpsArrowMoveSelection(e)) return;
            }
            if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'j' || e.key === 'k')) {
                if (tryOpsArrowMoveSelection(e)) return;
            }
            if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'c' || e.key === 'C')) {
                if (tryOpsCopySelected(e)) return;
            }
            if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
                if (agentOpsCollapsed) return;
                const t = e.target;
                const tag = (t && t.tagName) || '';
                if (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable) return;
                if (!document.getElementById('agent-ops') && !document.querySelector('.agent-ops-tabs')) {
                    return;
                }
                if (flashOpsKeyboardHint()) {
                    e.preventDefault();
                }
                return;
            }
            if (e.key === 'R' && !e.metaKey && !e.ctrlKey && !e.altKey) {
                if (agentOpsCollapsed) return;
                const t = e.target;
                const tag = (t && t.tagName) || '';
                if (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable) return;
                if (!document.getElementById('agent-ops') && !document.querySelector('.agent-ops-tabs')) {
                    return;
                }
                e.preventDefault();
                refreshOpsDigest();
                return;
            }
            if (e.key === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) {
                if (agentOpsCollapsed) return;
                const t = e.target;
                const tag = (t && t.tagName) || '';
                if (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable) return;
                if (!document.getElementById('agent-ops') && !document.querySelector('.agent-ops-tabs')) {
                    return;
                }
                e.preventDefault();
                refreshAgentOps({ userTriggered: true });
                return;
            }
            if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
            if (agentOpsCollapsed) return;
            const t = e.target;
            const tag = (t && t.tagName) || '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable) return;
            if (!document.getElementById('agent-ops') && !document.querySelector('.agent-ops-tabs')) {
                return;
            }
            if (focusActiveOpsFilter()) {
                e.preventDefault();
            }
        });
    }
    // Expand path (applyOpsCollapsed(false)) owns refresh + interval (#14).
}

let agentOpsSetupDone = false;
function ensureAgentOpsSetup() {
    if (agentOpsSetupDone) return;
    agentOpsSetupDone = true;
    setupAgentOps();
}

function ensureOpsSessionFilter() {
    const panel = document.getElementById('ops-panel-sessions');
    if (!panel) return;
    let input = document.getElementById('ops-session-filter');
    if (!input) {
        const row = document.createElement('div');
        row.className = 'ops-filter-row';
        input = document.createElement('input');
        input.type = 'search';
        input.id = 'ops-session-filter';
        input.className = 'ops-filter-input';
        input.placeholder = 'Filter live + files… (/ focus, Esc clears)';
        input.autocomplete = 'off';
        input.spellcheck = false;
        row.appendChild(input);
        ensureOpsFilterMatchChip(input);
        ensureOpsFilterClearBtn(input);
        panel.insertBefore(row, panel.firstChild);
        wireOpsFilterRowToolbarKeyboard(row);
    }
    ensureOpsSessionKindChips();
    if (input.dataset.opsBound === '1') return;
    input.dataset.opsBound = '1';
    ensureOpsFilterMatchChip(input);
    ensureOpsFilterClearBtn(input);
    input.addEventListener('input', () => {
        opsSessionFilterQ = (input.value || '').trim().toLowerCase();
        renderOpsLive(opsLiveCache);
        renderOpsSessionFiles(opsSessionFilesCache);
    });
    bindOpsFilterEscape(input, () => {
        opsSessionFilterQ = '';
        renderOpsLive(opsLiveCache);
        renderOpsSessionFiles(opsSessionFilesCache);
    });
}

/** Flash Cleared on Sessions kind Clear (Processes / Disk / Debug Log parity). */
function flashOpsSessionKindFilterClearBtn(btn) {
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
        syncOpsSessionKindFilterClearBtn();
    }, 1600);
}

/** Show Clear beside All·Live·Files when Live or Files is active. */
function syncOpsSessionKindFilterClearBtn() {
    const btn = document.getElementById('ops-session-kind-filter-clear');
    if (!btn) return;
    if (btn._clearFlashTimer) return;
    const active = !!opsSessionsFilterAttentionLabel();
    btn.hidden = !active;
    if (!active) {
        btn.classList.remove('is-just-saved');
        btn.textContent = btn.dataset.idleLabel || 'Clear';
    }
}

function ensureOpsSessionKindFilterClearBtn(wrap) {
    if (!wrap) return null;
    let btn = document.getElementById('ops-session-kind-filter-clear');
    if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'ops-session-kind-filter-clear';
        btn.className = 'ops-session-kind-filter-clear';
        btn.hidden = true;
        btn.dataset.idleLabel = 'Clear';
        btn.setAttribute('aria-label', 'Clear filter');
        btn.textContent = 'Clear';
        const hint = wrap.querySelector(
            ':scope > .toolbar-kb-hint, :scope > .filter-chip-kb-hint'
        );
        if (hint) wrap.insertBefore(btn, hint);
        else wrap.appendChild(btn);
    }
    btn.title = 'Clear filter. Show live sessions and saved files (All)';
    return btn;
}

/** All · Live · Files chips (Monitors / Top Processes filter parity). */
function ensureOpsSessionKindChips() {
    const panel = document.getElementById('ops-panel-sessions');
    const filterRow = panel && panel.querySelector('.ops-filter-row');
    if (!panel || !filterRow) return;
    let wrap = document.getElementById('ops-session-kind-chips');
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'ops-session-kind-chips';
        wrap.className = 'ops-session-kind-chips';
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', 'Session kind filter');
        wrap.innerHTML =
            '<button type="button" class="ops-session-kind-chip is-active" data-ops-session-kind="all" aria-pressed="true" title="Show live sessions and saved files">All</button>' +
            '<button type="button" class="ops-session-kind-chip" data-ops-session-kind="live" aria-pressed="false" title="Show live sessions only">Live <span class="ops-session-kind-count is-zero" data-ops-session-kind-count="live">None yet</span></button>' +
            '<button type="button" class="ops-session-kind-chip" data-ops-session-kind="files" aria-pressed="false" title="Show saved session files only">Files <span class="ops-session-kind-count is-zero" data-ops-session-kind-count="files">None yet</span></button>';
        filterRow.insertAdjacentElement('afterend', wrap);
    }
    if (wrap.dataset.opsSessionKindBound !== '1') {
        wrap.dataset.opsSessionKindBound = '1';
        wrap.addEventListener('click', (e) => {
            const clearBtn =
                e.target &&
                e.target.closest &&
                e.target.closest(
                    '#ops-session-kind-filter-clear, .ops-session-kind-filter-clear'
                );
            if (clearBtn && wrap.contains(clearBtn)) {
                e.preventDefault();
                e.stopPropagation();
                setOpsSessionKindFilter('all');
                flashOpsSessionKindFilterClearBtn(clearBtn);
                return;
            }
            const btn =
                e.target && e.target.closest && e.target.closest('[data-ops-session-kind]');
            if (!btn || !wrap.contains(btn)) return;
            setOpsSessionKindFilter(btn.getAttribute('data-ops-session-kind') || 'all');
        });
    }
    ensureOpsSessionKindFilterClearBtn(wrap);
    syncOpsSessionKindFilterClearBtn();
    if (typeof window.wireFilterChipToolbarKeyboard === 'function') {
        window.wireFilterChipToolbarKeyboard(wrap);
    }
    paintOpsSessionKindChips();
    applyOpsSessionKindVisibility();
}

function setOpsSessionKindFilter(mode) {
    const next =
        mode === 'live' || mode === 'files' || mode === 'all' ? mode : 'all';
    opsSessionKindFilter = next;
    paintOpsSessionKindChips();
    applyOpsSessionKindVisibility();
    renderOpsLive(opsLiveCache);
    renderOpsSessionFiles(opsSessionFilesCache);
}

/** Kind-filter counts: zero stays None yet (tab-count parity). A positive count replaces that word. */
function paintOpsKindCount(el, n) {
    if (!el) return;
    const v = Math.max(0, Number(n) || 0);
    el.textContent = v === 0 ? 'None yet' : String(v);
    el.classList.toggle('is-zero', v === 0);
}

function paintOpsSessionKindChips() {
    const wrap = document.getElementById('ops-session-kind-chips');
    if (!wrap) return;
    ensureOpsSessionKindFilterClearBtn(wrap);
    const liveAll = opsLiveCache || [];
    const filesAll = opsSessionFilesCache || [];
    const liveEl = wrap.querySelector('[data-ops-session-kind-count="live"]');
    const filesEl = wrap.querySelector('[data-ops-session-kind-count="files"]');
    const idleLive = liveAll.filter((r) => r && r.idle).length;
    if (liveEl) {
        if (idleLive > 0 && liveAll.length > 0) {
            liveEl.textContent = `${liveAll.length} · idle ${idleLive}`;
            liveEl.classList.toggle('is-zero', false);
        } else {
            paintOpsKindCount(liveEl, liveAll.length);
        }
    }
    paintOpsKindCount(filesEl, filesAll.length);
    wrap.querySelectorAll('[data-ops-session-kind]').forEach((btn) => {
        const key = btn.getAttribute('data-ops-session-kind');
        const on = key === opsSessionKindFilter;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (key === 'live') {
            btn.classList.toggle('has-hits', liveAll.length > 0);
        } else if (key === 'files') {
            btn.classList.toggle('has-hits', filesAll.length > 0);
        }
    });
    syncOpsSessionKindFilterClearBtn();
    applyOpsSessionsFilterAttentionGlanceState();
}

/** Hide Live or Files blocks when a kind chip narrows the Sessions tab. */
function applyOpsSessionKindVisibility() {
    const liveList = document.getElementById('ops-live-sessions');
    const fileList = document.getElementById('ops-session-files');
    if (!liveList || !fileList) return;
    const liveHead = liveList.previousElementSibling;
    const fileHead = fileList.previousElementSibling;
    const showLive = opsSessionKindFilter === 'all' || opsSessionKindFilter === 'live';
    const showFiles = opsSessionKindFilter === 'all' || opsSessionKindFilter === 'files';
    if (liveHead && liveHead.classList && liveHead.classList.contains('ops-subhead')) {
        liveHead.hidden = !showLive;
    }
    liveList.hidden = !showLive;
    if (fileHead && fileHead.classList && fileHead.classList.contains('ops-subhead')) {
        fileHead.hidden = !showFiles;
    }
    fileList.hidden = !showFiles;
}

function sessionRowMatchesFilter(haystack) {
    if (!opsSessionFilterQ) return true;
    return String(haystack || '').toLowerCase().includes(opsSessionFilterQ);
}

function ensureOpsMemoryFilter() {
    const panel = document.getElementById('ops-panel-memory');
    if (!panel) return;
    let input = document.getElementById('ops-memory-filter');
    if (!input) {
        const row = document.createElement('div');
        row.className = 'ops-filter-row';
        input = document.createElement('input');
        input.type = 'search';
        input.id = 'ops-memory-filter';
        input.className = 'ops-filter-input';
        input.placeholder = 'Filter knowledge files… (/ focus, Esc clears)';
        input.autocomplete = 'off';
        input.spellcheck = false;
        row.appendChild(input);
        ensureOpsFilterMatchChip(input);
        ensureOpsFilterClearBtn(input);
        panel.insertBefore(row, panel.firstChild);
        wireOpsFilterRowToolbarKeyboard(row);
    }
    ensureOpsMemoryKindChips();
    if (input.dataset.opsBound === '1') return;
    input.dataset.opsBound = '1';
    ensureOpsFilterMatchChip(input);
    ensureOpsFilterClearBtn(input);
    input.addEventListener('input', () => {
        opsMemoryFilterQ = (input.value || '').trim().toLowerCase();
        renderOpsMemory(opsMemoryCache);
    });
    bindOpsFilterEscape(input, () => {
        opsMemoryFilterQ = '';
        renderOpsMemory(opsMemoryCache);
    });
}

/** Flash Cleared on Knowledge kind Clear (Runs / Sessions / Agents parity). */
function flashOpsMemoryKindFilterClearBtn(btn) {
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
        syncOpsMemoryKindFilterClearBtn();
    }, 1600);
}

/** Show Clear beside All·Discord·Core when Discord or Core is active. */
function syncOpsMemoryKindFilterClearBtn() {
    const btn = document.getElementById('ops-memory-kind-filter-clear');
    if (!btn) return;
    if (btn._clearFlashTimer) return;
    const active = !!opsMemoryFilterAttentionLabel();
    btn.hidden = !active;
    if (!active) {
        btn.classList.remove('is-just-saved');
        btn.textContent = btn.dataset.idleLabel || 'Clear';
    }
}

function ensureOpsMemoryKindFilterClearBtn(wrap) {
    if (!wrap) return null;
    let btn = document.getElementById('ops-memory-kind-filter-clear');
    if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'ops-memory-kind-filter-clear';
        btn.className = 'ops-memory-kind-filter-clear';
        btn.hidden = true;
        btn.dataset.idleLabel = 'Clear';
        btn.setAttribute('aria-label', 'Clear filter');
        btn.textContent = 'Clear';
        const hint = wrap.querySelector(
            ':scope > .toolbar-kb-hint, :scope > .filter-chip-kb-hint'
        );
        if (hint) wrap.insertBefore(btn, hint);
        else wrap.appendChild(btn);
    }
    btn.title = 'Clear filter. Show every knowledge file (All)';
    return btn;
}

/** All · Discord · Core chips (Sessions Live/Files parity). */
function ensureOpsMemoryKindChips() {
    const panel = document.getElementById('ops-panel-memory');
    const filterRow = panel && panel.querySelector('.ops-filter-row');
    if (!panel || !filterRow) return;
    let wrap = document.getElementById('ops-memory-kind-chips');
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'ops-memory-kind-chips';
        wrap.className = 'ops-memory-kind-chips';
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', 'Knowledge kind filter');
        wrap.innerHTML =
            '<button type="button" class="ops-memory-kind-chip is-active" data-ops-memory-kind="all" aria-pressed="true" title="Show every knowledge file">All</button>' +
            '<button type="button" class="ops-memory-kind-chip" data-ops-memory-kind="discord" aria-pressed="false" title="Show Discord channel memory files only">Discord <span class="ops-memory-kind-count is-zero" data-ops-memory-kind-count="discord">None yet</span></button>' +
            '<button type="button" class="ops-memory-kind-chip" data-ops-memory-kind="core" aria-pressed="false" title="Show soul / global / main files only">Core <span class="ops-memory-kind-count is-zero" data-ops-memory-kind-count="core">None yet</span></button>';
        filterRow.insertAdjacentElement('afterend', wrap);
    }
    if (wrap.dataset.opsMemoryKindClearBound !== '1') {
        wrap.dataset.opsMemoryKindClearBound = '1';
        wrap.addEventListener('click', (e) => {
            const clearBtn =
                e.target &&
                e.target.closest &&
                e.target.closest(
                    '#ops-memory-kind-filter-clear, .ops-memory-kind-filter-clear'
                );
            if (clearBtn && wrap.contains(clearBtn)) {
                e.preventDefault();
                e.stopPropagation();
                setOpsMemoryKindFilter('all');
                flashOpsMemoryKindFilterClearBtn(clearBtn);
                return;
            }
            const btn =
                e.target && e.target.closest && e.target.closest('[data-ops-memory-kind]');
            if (!btn || !wrap.contains(btn)) return;
            setOpsMemoryKindFilter(btn.getAttribute('data-ops-memory-kind') || 'all');
        });
    }
    ensureOpsMemoryKindFilterClearBtn(wrap);
    syncOpsMemoryKindFilterClearBtn();
    if (typeof window.wireFilterChipToolbarKeyboard === 'function') {
        window.wireFilterChipToolbarKeyboard(wrap);
    }
    paintOpsMemoryKindChips();
}

function setOpsMemoryKindFilter(mode) {
    const next =
        mode === 'discord' || mode === 'core' || mode === 'all' ? mode : 'all';
    opsMemoryKindFilter = next;
    paintOpsMemoryKindChips();
    renderOpsMemory(opsMemoryCache);
}

function paintOpsMemoryKindChips() {
    const wrap = document.getElementById('ops-memory-kind-chips');
    if (!wrap) return;
    ensureOpsMemoryKindFilterClearBtn(wrap);
    const all = opsMemoryCache || [];
    const discordN = all.filter((f) => memoryRowMatchesKind(f, 'discord')).length;
    const coreN = all.filter((f) => memoryRowMatchesKind(f, 'core')).length;
    const discordEl = wrap.querySelector('[data-ops-memory-kind-count="discord"]');
    const coreEl = wrap.querySelector('[data-ops-memory-kind-count="core"]');
    paintOpsKindCount(discordEl, discordN);
    paintOpsKindCount(coreEl, coreN);
    wrap.querySelectorAll('[data-ops-memory-kind]').forEach((btn) => {
        const key = btn.getAttribute('data-ops-memory-kind');
        const on = key === opsMemoryKindFilter;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (key === 'discord') {
            btn.classList.toggle('has-hits', discordN > 0);
        } else if (key === 'core') {
            btn.classList.toggle('has-hits', coreN > 0);
        }
    });
    syncOpsMemoryKindFilterClearBtn();
    applyOpsMemoryFilterAttentionGlanceState();
}

/** Overview Knowledge open → Discord when any else Core (Sessions Live/Files parity). */
function preferOpsMemoryKindFromOverview() {
    const rows = opsMemoryCache || [];
    if (!rows.length) {
        setOpsMemoryKindFilter('all');
        return;
    }
    const discordN = rows.filter((f) => memoryRowMatchesKind(f, 'discord')).length;
    if (discordN > 0) {
        setOpsMemoryKindFilter('discord');
        return;
    }
    const coreN = rows.filter((f) => memoryRowMatchesKind(f, 'core')).length;
    setOpsMemoryKindFilter(coreN > 0 ? 'core' : 'all');
}

function memoryRowMatchesKind(f, mode) {
    const kind = String(f?.kind || '').toLowerCase();
    const want = mode || opsMemoryKindFilter;
    if (want === 'discord') return kind === 'discord';
    if (want === 'core') return kind === 'soul' || kind === 'global' || kind === 'main';
    return true;
}

function memoryRowMatchesFilter(haystack) {
    if (!opsMemoryFilterQ) return true;
    return String(haystack || '').toLowerCase().includes(opsMemoryFilterQ);
}

function ensureOpsRunsFilter() {
    const panel = document.getElementById('ops-panel-runs');
    if (!panel) return;
    let input = document.getElementById('ops-runs-filter');
    if (!input) {
        const row = document.createElement('div');
        row.className = 'ops-filter-row';
        input = document.createElement('input');
        input.type = 'search';
        input.id = 'ops-runs-filter';
        input.className = 'ops-filter-input';
        input.placeholder = 'Filter runs by lane, tool, question… (/ focus, Esc clears)';
        input.autocomplete = 'off';
        input.spellcheck = false;
        row.appendChild(input);
        ensureOpsFilterMatchChip(input);
        ensureOpsFilterClearBtn(input);
        const insights = document.getElementById('ops-runs-insights');
        if (insights) panel.insertBefore(row, insights.nextSibling);
        else panel.insertBefore(row, panel.firstChild);
        wireOpsFilterRowToolbarKeyboard(row);
    }
    ensureOpsRunsLaneChips();
    if (input.dataset.opsBound === '1') return;
    input.dataset.opsBound = '1';
    ensureOpsFilterMatchChip(input);
    ensureOpsFilterClearBtn(input);
    input.addEventListener('input', () => {
        opsRunsFilterQ = (input.value || '').trim().toLowerCase();
        renderOpsRuns(opsRunsInsightsCache);
    });
    bindOpsFilterEscape(input, () => {
        opsRunsFilterQ = '';
        renderOpsRuns(opsRunsInsightsCache);
    });
}

/** Flash Cleared on Runs lane Clear (Agents / Sessions / Processes parity). */
function flashOpsRunsLaneFilterClearBtn(btn) {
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
        syncOpsRunsLaneFilterClearBtn();
    }, 1600);
}

/** Show Clear beside All·Instant·Lite·Direct·Slow·Fail when a lane filter is active. */
function syncOpsRunsLaneFilterClearBtn() {
    const btn = document.getElementById('ops-runs-lane-filter-clear');
    if (!btn) return;
    if (btn._clearFlashTimer) return;
    const active = !!opsRunsFilterAttentionLabel();
    btn.hidden = !active;
    if (!active) {
        btn.classList.remove('is-just-saved');
        btn.textContent = btn.dataset.idleLabel || 'Clear';
    }
}

function ensureOpsRunsLaneFilterClearBtn(wrap) {
    if (!wrap) return null;
    let btn = document.getElementById('ops-runs-lane-filter-clear');
    if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'ops-runs-lane-filter-clear';
        btn.className = 'ops-runs-lane-filter-clear';
        btn.hidden = true;
        btn.dataset.idleLabel = 'Clear';
        btn.setAttribute('aria-label', 'Clear filter');
        btn.textContent = 'Clear';
        const hint = wrap.querySelector(
            ':scope > .toolbar-kb-hint, :scope > .filter-chip-kb-hint'
        );
        if (hint) wrap.insertBefore(btn, hint);
        else wrap.appendChild(btn);
    }
    btn.title = 'Clear filter. Show every run lane (All)';
    return btn;
}

/** All · Instant · Lite · Direct · Slow · Fail chips (Monitors Slow / AI Chat Errors parity). */
function ensureOpsRunsLaneChips() {
    const panel = document.getElementById('ops-panel-runs');
    const filterRow = panel && panel.querySelector('.ops-filter-row');
    if (!panel || !filterRow) return;
    let wrap = document.getElementById('ops-runs-lane-chips');
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'ops-runs-lane-chips';
        wrap.className = 'ops-runs-lane-chips';
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', 'Run lane filter');
        wrap.innerHTML =
            '<button type="button" class="ops-runs-lane-chip is-active" data-ops-runs-lane="all" aria-pressed="true" title="Show every run lane">All</button>' +
            '<button type="button" class="ops-runs-lane-chip" data-ops-runs-lane="instant" aria-pressed="false" title="Show instant-lane runs only">Instant <span class="ops-runs-lane-count is-zero" data-ops-runs-lane-count="instant">None yet</span></button>' +
            '<button type="button" class="ops-runs-lane-chip" data-ops-runs-lane="lite" aria-pressed="false" title="Show lite-lane runs only">Lite <span class="ops-runs-lane-count is-zero" data-ops-runs-lane-count="lite">None yet</span></button>' +
            '<button type="button" class="ops-runs-lane-chip" data-ops-runs-lane="direct" aria-pressed="false" title="Show direct-lane runs only">Direct <span class="ops-runs-lane-count is-zero" data-ops-runs-lane-count="direct">None yet</span></button>' +
            `<button type="button" class="ops-runs-lane-chip" data-ops-runs-lane="slow" aria-pressed="false" title="Show slow runs (≥${OPS_RUNS_SLOW_MS} ms)">Slow <span class="ops-runs-lane-count is-zero" data-ops-runs-lane-count="slow">None yet</span></button>` +
            '<button type="button" class="ops-runs-lane-chip" data-ops-runs-lane="fail" aria-pressed="false" title="Show failed runs only">Fail <span class="ops-runs-lane-count is-zero" data-ops-runs-lane-count="fail">None yet</span></button>';
        filterRow.insertAdjacentElement('afterend', wrap);
    }
    if (wrap.dataset.opsRunsLaneClearBound !== '1') {
        wrap.dataset.opsRunsLaneClearBound = '1';
        wrap.addEventListener('click', (e) => {
            const clearBtn =
                e.target &&
                e.target.closest &&
                e.target.closest(
                    '#ops-runs-lane-filter-clear, .ops-runs-lane-filter-clear'
                );
            if (clearBtn && wrap.contains(clearBtn)) {
                e.preventDefault();
                e.stopPropagation();
                setOpsRunsLaneFilter('all');
                flashOpsRunsLaneFilterClearBtn(clearBtn);
                return;
            }
            const btn =
                e.target && e.target.closest && e.target.closest('[data-ops-runs-lane]');
            if (!btn || !wrap.contains(btn)) return;
            setOpsRunsLaneFilter(btn.getAttribute('data-ops-runs-lane') || 'all');
        });
    }
    if (!wrap.querySelector('[data-ops-runs-lane="lite"]')) {
        const liteBtn = document.createElement('button');
        liteBtn.type = 'button';
        liteBtn.className = 'ops-runs-lane-chip';
        liteBtn.setAttribute('data-ops-runs-lane', 'lite');
        liteBtn.setAttribute('aria-pressed', 'false');
        liteBtn.title = 'Show lite-lane runs only';
        liteBtn.innerHTML =
            'Lite <span class="ops-runs-lane-count is-zero" data-ops-runs-lane-count="lite">None yet</span>';
        const directBtn = wrap.querySelector('[data-ops-runs-lane="direct"]');
        const liteHint = wrap.querySelector(
            ':scope > .toolbar-kb-hint, :scope > .filter-chip-kb-hint'
        );
        if (directBtn) wrap.insertBefore(liteBtn, directBtn);
        else if (liteHint) wrap.insertBefore(liteBtn, liteHint);
        else wrap.appendChild(liteBtn);
    }
    if (!wrap.querySelector('[data-ops-runs-lane="slow"]')) {
        const slowBtn = document.createElement('button');
        slowBtn.type = 'button';
        slowBtn.className = 'ops-runs-lane-chip';
        slowBtn.setAttribute('data-ops-runs-lane', 'slow');
        slowBtn.setAttribute('aria-pressed', 'false');
        slowBtn.title = `Show slow runs (≥${OPS_RUNS_SLOW_MS} ms)`;
        slowBtn.innerHTML =
            `Slow <span class="ops-runs-lane-count is-zero" data-ops-runs-lane-count="slow">None yet</span>`;
        const slowHint = wrap.querySelector(
            ':scope > .toolbar-kb-hint, :scope > .filter-chip-kb-hint'
        );
        if (slowHint) wrap.insertBefore(slowBtn, slowHint);
        else wrap.appendChild(slowBtn);
    }
    if (!wrap.querySelector('[data-ops-runs-lane="fail"]')) {
        const failBtn = document.createElement('button');
        failBtn.type = 'button';
        failBtn.className = 'ops-runs-lane-chip';
        failBtn.setAttribute('data-ops-runs-lane', 'fail');
        failBtn.setAttribute('aria-pressed', 'false');
        failBtn.title = 'Show failed runs only';
        failBtn.innerHTML =
            'Fail <span class="ops-runs-lane-count is-zero" data-ops-runs-lane-count="fail">None yet</span>';
        const failHint = wrap.querySelector(
            ':scope > .toolbar-kb-hint, :scope > .filter-chip-kb-hint'
        );
        if (failHint) wrap.insertBefore(failBtn, failHint);
        else wrap.appendChild(failBtn);
    }
    const failTitleBtn = wrap.querySelector('[data-ops-runs-lane="fail"]');
    if (failTitleBtn) failTitleBtn.title = 'Show failed runs only';
    ensureOpsRunsLaneFilterClearBtn(wrap);
    syncOpsRunsLaneFilterClearBtn();
    if (typeof window.wireFilterChipToolbarKeyboard === 'function') {
        window.wireFilterChipToolbarKeyboard(wrap);
    }
    paintOpsRunsLaneChips();
}

function setOpsRunsLaneFilter(mode) {
    const next =
        mode === 'instant' ||
        mode === 'lite' ||
        mode === 'direct' ||
        mode === 'slow' ||
        mode === 'fail' ||
        mode === 'all'
            ? mode
            : 'all';
    opsRunsLaneFilter = next;
    paintOpsRunsLaneChips();
    renderOpsRuns(opsRunsInsightsCache);
}

function runsRowIsSlow(r) {
    const wall = Number(r?.wall_ms);
    return Number.isFinite(wall) && wall >= OPS_RUNS_SLOW_MS;
}

function runsRowIsFail(r) {
    return r?.ok === false;
}

function paintOpsRunsLaneChips() {
    const wrap = document.getElementById('ops-runs-lane-chips');
    if (!wrap) return;
    ensureOpsRunsLaneFilterClearBtn(wrap);
    const recent = Array.isArray(opsRunsInsightsCache?.recent)
        ? opsRunsInsightsCache.recent
        : [];
    const instantN = recent.filter((r) => runsRowMatchesLane(r, 'instant')).length;
    const liteN = recent.filter((r) => runsRowMatchesLane(r, 'lite')).length;
    const directN = recent.filter((r) => runsRowMatchesLane(r, 'direct')).length;
    const slowN = recent.filter((r) => runsRowIsSlow(r)).length;
    const failN = recent.filter((r) => runsRowIsFail(r)).length;
    const instantEl = wrap.querySelector('[data-ops-runs-lane-count="instant"]');
    const liteEl = wrap.querySelector('[data-ops-runs-lane-count="lite"]');
    const directEl = wrap.querySelector('[data-ops-runs-lane-count="direct"]');
    const slowEl = wrap.querySelector('[data-ops-runs-lane-count="slow"]');
    const failEl = wrap.querySelector('[data-ops-runs-lane-count="fail"]');
    paintOpsKindCount(instantEl, instantN);
    paintOpsKindCount(liteEl, liteN);
    paintOpsKindCount(directEl, directN);
    paintOpsKindCount(slowEl, slowN);
    paintOpsKindCount(failEl, failN);
    wrap.querySelectorAll('[data-ops-runs-lane]').forEach((btn) => {
        const key = btn.getAttribute('data-ops-runs-lane');
        const active = key === opsRunsLaneFilter;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        if (key === 'instant') {
            btn.classList.toggle('has-hits', instantN > 0);
        } else if (key === 'lite') {
            btn.classList.toggle('has-hits', liteN > 0);
        } else if (key === 'direct') {
            btn.classList.toggle('has-hits', directN > 0);
        } else if (key === 'slow') {
            btn.classList.toggle('has-hits', slowN > 0);
        } else if (key === 'fail') {
            btn.classList.toggle('has-hits', failN > 0);
        }
    });
    syncOpsRunsLaneFilterClearBtn();
    applyOpsRunsFilterAttentionGlanceState();
    // Fail/Slow strip may hide when Fail/Slow Filter is active on Runs.
    applyOpsRunsAttentionGlanceState();
}

/** Overview Runs open → Fail when any failed else Slow else Direct else Lite else Instant. */
function preferOpsRunsLaneFromOverview() {
    const recent = Array.isArray(opsRunsInsightsCache?.recent)
        ? opsRunsInsightsCache.recent
        : [];
    if (!recent.length) {
        setOpsRunsLaneFilter('all');
        return;
    }
    const failN = recent.filter((r) => runsRowIsFail(r)).length;
    if (failN > 0) {
        setOpsRunsLaneFilter('fail');
        return;
    }
    const slowN = recent.filter((r) => runsRowIsSlow(r)).length;
    if (slowN > 0) {
        setOpsRunsLaneFilter('slow');
        return;
    }
    const directN = recent.filter((r) => runsRowMatchesLane(r, 'direct')).length;
    if (directN > 0) {
        setOpsRunsLaneFilter('direct');
        return;
    }
    const liteN = recent.filter((r) => runsRowMatchesLane(r, 'lite')).length;
    if (liteN > 0) {
        setOpsRunsLaneFilter('lite');
        return;
    }
    const instantN = recent.filter((r) => runsRowMatchesLane(r, 'instant')).length;
    setOpsRunsLaneFilter(instantN > 0 ? 'instant' : 'all');
}

/**
 * Panel Filter attention glance (Monitors / Top Processes / Disk Cleanup Filter parity).
 * When a non-All kind/lane chip is active, show Filter · … above the chips; click → All.
 */
function ensureOpsPanelFilterAttentionGlance(opts) {
    const chips = document.getElementById(opts.chipsId);
    if (!chips) return null;
    let glance = document.getElementById(opts.glanceId);
    if (!glance) {
        glance = document.createElement('div');
        glance.id = opts.glanceId;
        glance.className = 'ops-filter-attention-glance';
        glance.hidden = true;
        glance.innerHTML = `<span id="${opts.glanceId}-text"></span>`;
        chips.insertAdjacentElement('beforebegin', glance);
        wireOpsPanelFilterAttentionGlanceClick(glance, opts);
    } else if (glance.nextElementSibling !== chips) {
        chips.insertAdjacentElement('beforebegin', glance);
    }
    return glance;
}

function applyOpsPanelFilterAttentionGlanceState(opts) {
    const glance = ensureOpsPanelFilterAttentionGlance(opts);
    if (!glance) return false;
    const text = document.getElementById(`${opts.glanceId}-text`);
    const filterLabel = opts.getLabel();
    const modClasses = opts.modClasses || [];
    if (agentOpsCollapsed || !filterLabel) {
        glance.hidden = true;
        glance.classList.remove('is-filter', ...modClasses);
        return false;
    }
    glance.hidden = false;
    glance.classList.add('is-filter');
    for (const cls of modClasses) {
        glance.classList.toggle(cls, opts.activeModClass === cls);
    }
    if (text) text.textContent = `Filter · ${filterLabel}`;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    glance.title = `${filterLabel} filter active. Click to show All`;
    glance.setAttribute(
        'aria-label',
        `${opts.ariaScope} ${filterLabel} filter. Click to clear`
    );
    return true;
}

function wireOpsPanelFilterAttentionGlanceClick(glance, opts) {
    if (!glance || glance.dataset.opsFilterAttentionWired === '1') return;
    glance.dataset.opsFilterAttentionWired = '1';
    const activate = () => {
        if (agentOpsCollapsed) applyOpsCollapsed(false);
        if (opts.tab) selectOpsTab(opts.tab);
        opts.clear();
        const chip =
            document.querySelector(
                `#${opts.chipsId} [${opts.chipAttr}="all"]`
            ) || document.getElementById(opts.chipsId);
        chip?.focus?.();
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

function opsAgentsFilterAttentionLabel() {
    if (opsAgentsEnabledFilter === 'on') return 'On';
    if (opsAgentsEnabledFilter === 'off') return 'Off';
    return '';
}

function applyOpsAgentsFilterAttentionGlanceState() {
    const label = opsAgentsFilterAttentionLabel();
    return applyOpsPanelFilterAttentionGlanceState({
        glanceId: 'ops-agents-filter-attention-glance',
        chipsId: 'ops-agents-enabled-chips',
        chipAttr: 'data-ops-agents-enabled',
        tab: 'agents',
        ariaScope: 'Agents',
        getLabel: () => label,
        clear: () => setOpsAgentsEnabledFilter('all'),
        modClasses: ['is-on-filter', 'is-off-filter'],
        activeModClass:
            label === 'On'
                ? 'is-on-filter'
                : label === 'Off'
                  ? 'is-off-filter'
                  : '',
    });
}

function opsSessionsFilterAttentionLabel() {
    if (opsSessionKindFilter === 'live') return 'Live';
    if (opsSessionKindFilter === 'files') return 'Files';
    return '';
}

function applyOpsSessionsFilterAttentionGlanceState() {
    const label = opsSessionsFilterAttentionLabel();
    return applyOpsPanelFilterAttentionGlanceState({
        glanceId: 'ops-sessions-filter-attention-glance',
        chipsId: 'ops-session-kind-chips',
        chipAttr: 'data-ops-session-kind',
        tab: 'sessions',
        ariaScope: 'Sessions',
        getLabel: () => label,
        clear: () => setOpsSessionKindFilter('all'),
        modClasses: ['is-live-filter', 'is-files-filter'],
        activeModClass:
            label === 'Live'
                ? 'is-live-filter'
                : label === 'Files'
                  ? 'is-files-filter'
                  : '',
    });
}

function opsSchedulesFilterAttentionLabel() {
    if (opsSchedulesKindFilter === 'jobs') return 'Jobs';
    if (opsSchedulesKindFilter === 'deliveries') return 'Deliveries';
    return '';
}

function applyOpsSchedulesFilterAttentionGlanceState() {
    const label = opsSchedulesFilterAttentionLabel();
    return applyOpsPanelFilterAttentionGlanceState({
        glanceId: 'ops-schedules-filter-attention-glance',
        chipsId: 'ops-schedules-kind-chips',
        chipAttr: 'data-ops-schedules-kind',
        tab: 'schedules',
        ariaScope: 'Schedules',
        getLabel: () => label,
        clear: () => setOpsSchedulesKindFilter('all'),
        modClasses: ['is-jobs-filter', 'is-deliveries-filter'],
        activeModClass:
            label === 'Jobs'
                ? 'is-jobs-filter'
                : label === 'Deliveries'
                  ? 'is-deliveries-filter'
                  : '',
    });
}

function opsMemoryFilterAttentionLabel() {
    if (opsMemoryKindFilter === 'discord') return 'Discord';
    if (opsMemoryKindFilter === 'core') return 'Core';
    return '';
}

function applyOpsMemoryFilterAttentionGlanceState() {
    const label = opsMemoryFilterAttentionLabel();
    return applyOpsPanelFilterAttentionGlanceState({
        glanceId: 'ops-memory-filter-attention-glance',
        chipsId: 'ops-memory-kind-chips',
        chipAttr: 'data-ops-memory-kind',
        tab: 'memory',
        ariaScope: 'Knowledge',
        getLabel: () => label,
        clear: () => setOpsMemoryKindFilter('all'),
        modClasses: ['is-discord-filter', 'is-core-filter'],
        activeModClass:
            label === 'Discord'
                ? 'is-discord-filter'
                : label === 'Core'
                  ? 'is-core-filter'
                  : '',
    });
}

function opsRunsFilterAttentionLabel() {
    if (opsRunsLaneFilter === 'instant') return 'Instant';
    if (opsRunsLaneFilter === 'lite') return 'Lite';
    if (opsRunsLaneFilter === 'direct') return 'Direct';
    if (opsRunsLaneFilter === 'slow') return 'Slow';
    if (opsRunsLaneFilter === 'fail') return 'Fail';
    return '';
}

function applyOpsRunsFilterAttentionGlanceState() {
    const label = opsRunsFilterAttentionLabel();
    return applyOpsPanelFilterAttentionGlanceState({
        glanceId: 'ops-runs-filter-attention-glance',
        chipsId: 'ops-runs-lane-chips',
        chipAttr: 'data-ops-runs-lane',
        tab: 'runs',
        ariaScope: 'Runs',
        getLabel: () => label,
        clear: () => setOpsRunsLaneFilter('all'),
        modClasses: [
            'is-instant-filter',
            'is-lite-filter',
            'is-direct-filter',
            'is-slow-filter',
            'is-fail-filter',
        ],
        activeModClass:
            label === 'Instant'
                ? 'is-instant-filter'
                : label === 'Lite'
                  ? 'is-lite-filter'
                  : label === 'Direct'
                    ? 'is-direct-filter'
                    : label === 'Slow'
                      ? 'is-slow-filter'
                      : label === 'Fail'
                        ? 'is-fail-filter'
                        : '',
    });
}

function refreshOpsPanelFilterAttentionGlances() {
    applyOpsAgentsFilterAttentionGlanceState();
    applyOpsSessionsFilterAttentionGlanceState();
    applyOpsSchedulesFilterAttentionGlanceState();
    applyOpsMemoryFilterAttentionGlanceState();
    applyOpsRunsFilterAttentionGlanceState();
}

/**
 * Runs Fail/Slow attention glance under refresh (AI Chat Errors / Debug Log parity).
 * Visible on every Agent Ops tab when recent runs have Fail or Slow hits.
 * Hidden on the Runs tab when Fail/Slow lane Filter attention is already active.
 */
function ensureOpsRunsAttentionGlance() {
    ensureOpsRefreshRowPlacement();
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor = refresh || health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-runs-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-runs-attention-glance';
        glance.className = 'ops-runs-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-runs-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsRunsAttentionGlanceClick(glance);
    }
    return glance;
}

function countOpsRunsAttention() {
    const recent = Array.isArray(opsRunsInsightsCache?.recent)
        ? opsRunsInsightsCache.recent
        : [];
    return {
        failN: recent.filter((r) => runsRowIsFail(r)).length,
        slowN: recent.filter((r) => runsRowIsSlow(r)).length,
    };
}

function applyOpsRunsAttentionGlanceState() {
    const glance = ensureOpsRunsAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-runs-attention-glance-text');
    // Filter · Fail/Slow on the Runs panel wins (Monitors Filter / Down·Slow parity).
    const filterWins =
        opsActiveTab === 'runs' &&
        (opsRunsLaneFilter === 'fail' || opsRunsLaneFilter === 'slow');
    if (agentOpsCollapsed || filterWins) {
        glance.hidden = true;
        glance.classList.remove('has-fail', 'has-slow');
        return;
    }
    const { failN, slowN } = countOpsRunsAttention();
    if (failN <= 0 && slowN <= 0) {
        glance.hidden = true;
        glance.classList.remove('has-fail', 'has-slow');
        return;
    }
    glance.hidden = false;
    glance.classList.toggle('has-fail', failN > 0);
    glance.classList.toggle('has-slow', failN <= 0 && slowN > 0);
    const parts = [];
    if (failN > 0) {
        parts.push(failN === 1 ? '1 failed' : `${failN} failed`);
    }
    if (slowN > 0) {
        parts.push(slowN === 1 ? '1 slow' : `${slowN} slow`);
    }
    const label = parts.join(' · ');
    if (text) text.textContent = `Runs · ${label}`;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    const filterHint = failN > 0 ? 'Fail' : 'Slow';
    glance.title = `Open Runs · ${filterHint} filter`;
    glance.setAttribute(
        'aria-label',
        `Agent Ops has ${label}. Click to open Runs ${filterHint} filter`
    );
}

function activateOpsRunsAttentionGlance() {
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    preferOpsRunsLaneFromOverview();
    selectOpsTab('runs');
    const list = document.getElementById('ops-runs-list');
    const first =
        list?.querySelector('.ops-row.is-fail') ||
        list?.querySelector('.ops-row.is-slow') ||
        list?.querySelector('.ops-row');
    if (first && typeof first.scrollIntoView === 'function') {
        first.scrollIntoView({ block: 'nearest' });
        if (typeof first.focus === 'function') first.focus();
    } else {
        const chip =
            document.querySelector(
                `#ops-runs-lane-chips [data-ops-runs-lane="${opsRunsLaneFilter}"]`
            ) || document.getElementById('ops-runs-lane-chips');
        chip?.focus?.();
    }
}

function wireOpsRunsAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsRunsAttentionWired === '1') return;
    glance.dataset.opsRunsAttentionWired = '1';
    const activate = () => activateOpsRunsAttentionGlance();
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
 * Digest open attention glance under Fail/Slow (health Digest / overview Digest parity).
 * Visible on every Agent Ops tab when digester has open candidates.
 */
function ensureOpsDigestAttentionGlance() {
    ensureOpsRunsAttentionGlance();
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor = runsAtt || refresh || health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-digest-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-digest-attention-glance';
        glance.className = 'ops-digest-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-digest-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsDigestAttentionGlanceClick(glance);
    } else if (runsAtt && glance.previousElementSibling !== runsAtt) {
        runsAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function countOpsDigestOpenAttention() {
    const insights = opsRunsInsightsCache || {};
    const hints = Array.isArray(insights.digest_open_hints)
        ? insights.digest_open_hints.map((h) => String(h || '').trim()).filter(Boolean)
        : [];
    const openN = Number(insights.digest_open_count);
    const n = Number.isFinite(openN) && openN > 0 ? openN : hints.length;
    return { openN: n, hints };
}

function applyOpsDigestAttentionGlanceState() {
    const glance = ensureOpsDigestAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-digest-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-open');
        return;
    }
    const { openN, hints } = countOpsDigestOpenAttention();
    if (openN <= 0) {
        glance.hidden = true;
        glance.classList.remove('has-open');
        return;
    }
    glance.hidden = false;
    glance.classList.add('has-open');
    const countLabel = openN === 1 ? '1 open' : `${openN} open`;
    const preview = hints[0] ? String(hints[0]).slice(0, 42) : '';
    if (text) {
        text.textContent = preview
            ? `Digest · ${countLabel} · ${preview}${hints[0].length > 42 ? '…' : ''}`
            : `Digest · ${countLabel}`;
    }
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    glance.title = 'Open Runs · preview first open hint';
    glance.setAttribute(
        'aria-label',
        `Agent Ops has ${countLabel} to look at. Click to preview first hint on Runs`
    );
}

function activateOpsDigestAttentionGlance() {
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    const { hints } = countOpsDigestOpenAttention();
    const first = hints[0];
    if (first && openOpsDigestHintPreviewNavigate(first)) return;
    selectOpsTab('runs');
    const card = document.getElementById('ops-runs-insights');
    const line =
        card?.querySelector('.ops-insight-line[data-digest-hint]') ||
        card?.querySelector('.ops-insight-sub') ||
        card;
    if (line && typeof line.scrollIntoView === 'function') {
        try {
            line.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        } catch (_) {
            /* ignore */
        }
    }
    const digestBtn = document.getElementById('ops-digest-refresh-btn');
    digestBtn?.focus?.();
}

function wireOpsDigestAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsDigestAttentionWired === '1') return;
    glance.dataset.opsDigestAttentionWired = '1';
    const activate = () => activateOpsDigestAttentionGlance();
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
 * Discord Offline/Reconnect attention glance under Digest open (Runs Fail/Slow parity).
 * Visible on every Agent Ops tab when the gateway is offline or reconnecting.
 */
function ensureOpsDiscordAttentionGlance() {
    ensureOpsDigestAttentionGlance();
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor = digestAtt || runsAtt || refresh || health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-discord-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-discord-attention-glance';
        glance.className = 'ops-discord-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-discord-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsDiscordAttentionGlanceClick(glance);
    } else if (digestAtt && glance.previousElementSibling !== digestAtt) {
        digestAtt.insertAdjacentElement('afterend', glance);
    } else if (!digestAtt && runsAtt && glance.previousElementSibling !== runsAtt) {
        runsAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsDiscordAttentionGlanceState() {
    const glance = ensureOpsDiscordAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-discord-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-offline', 'has-warn');
        return;
    }
    const parsed = parseOpsDiscordGateway(opsRunsInsightsCache?.discord_gateway);
    if (parsed.wash !== 'offline' && parsed.wash !== 'warn') {
        glance.hidden = true;
        glance.classList.remove('has-offline', 'has-warn');
        return;
    }
    glance.hidden = false;
    glance.classList.toggle('has-offline', parsed.wash === 'offline');
    glance.classList.toggle('has-warn', parsed.wash === 'warn');
    if (text) {
        if (parsed.wash === 'offline') {
            text.textContent = parsed.lastDisc
                ? `Discord · Offline · last disc ${parsed.lastDisc}`
                : 'Discord · Offline · check gateway';
        } else if (parsed.discN > 0) {
            const discBit =
                parsed.discN === 1
                    ? 'Discord · Reconnect · disc×1'
                    : `Discord · Reconnect · disc×${parsed.discN}`;
            text.textContent = parsed.lastDisc
                ? `${discBit} · ${parsed.lastDisc}`
                : discBit;
        } else if (parsed.resumeN > 0) {
            text.textContent = parsed.lastResume
                ? `Discord · Resuming · last resume ${parsed.lastResume}`
                : 'Discord · Resuming · check gateway';
        } else {
            text.textContent = 'Discord · Reconnect · check gateway';
        }
        if (parsed.lastReconnect) {
            text.textContent = `${text.textContent} · reconnect ${parsed.lastReconnect}`;
        }
    }
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    glance.title = 'Open Runs · preview Discord gateway';
    glance.setAttribute(
        'aria-label',
        `${parsed.glanceLine}. Click to preview Discord gateway on Runs`
    );
}

function activateOpsDiscordAttentionGlance() {
    const gw = opsRunsInsightsCache?.discord_gateway;
    if (gw && openOpsDiscordGatewayPreviewNavigate(gw)) return;
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    selectOpsTab('runs');
    const card = document.getElementById('ops-runs-insights');
    const line =
        card?.querySelector('.ops-insight-line[data-discord-gateway="1"]') ||
        card?.querySelector('.ops-insight-sub') ||
        card;
    if (line && typeof line.scrollIntoView === 'function') {
        try {
            line.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        } catch (_) {
            /* ignore */
        }
    }
    document.getElementById('ops-refresh-btn')?.focus?.();
}

function wireOpsDiscordAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsDiscordAttentionWired === '1') return;
    glance.dataset.opsDiscordAttentionWired = '1';
    const activate = () => activateOpsDiscordAttentionGlance();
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

/** Parse Redmine feature-health (health card + attention glance). */
function parseOpsRedmineHealth(redmine) {
    const st = String(redmine?.status || '').toLowerCase();
    const msg = String(redmine?.message || '').trim();
    let wash = 'ok';
    if (st === 'notconfigured') wash = 'warn';
    else if (st === 'degraded') wash = 'warn';
    else if (st === 'unavailable') wash = 'bad';
    else if (st === 'ok') wash = 'ok';
    else if (st) wash = 'warn';

    let glanceLine = '';
    if (wash === 'warn' && st === 'notconfigured') {
        glanceLine = 'Redmine · Not set · add URL + key';
    } else if (wash === 'warn' && st === 'degraded') {
        const bit = msg ? msg.slice(0, 28) : 'check config';
        glanceLine = `Redmine · Degraded · ${bit}`;
    } else if (wash === 'bad') {
        const bit = msg ? msg.slice(0, 24) : 'check config';
        glanceLine = `Redmine · Unavailable · ${bit}`;
    } else if (wash === 'warn' && msg) {
        glanceLine = `Redmine · ${st} · ${msg.slice(0, 24)}`;
    } else if (wash === 'warn') {
        glanceLine = 'Redmine · check config';
    }
    return { st, msg, wash, glanceLine };
}

/**
 * Redmine Not set/Degraded/Unavailable attention glance under Discord (health card parity).
 * Visible on every Agent Ops tab when Redmine is not ok.
 */
function ensureOpsRedmineAttentionGlance() {
    ensureOpsDiscordAttentionGlance();
    const discordAtt = document.getElementById('ops-discord-attention-glance');
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor = discordAtt || digestAtt || runsAtt || refresh || health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-redmine-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-redmine-attention-glance';
        glance.className = 'ops-redmine-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-redmine-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsRedmineAttentionGlanceClick(glance);
    } else if (discordAtt && glance.previousElementSibling !== discordAtt) {
        discordAtt.insertAdjacentElement('afterend', glance);
    } else if (!discordAtt && digestAtt && glance.previousElementSibling !== digestAtt) {
        digestAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsRedmineAttentionGlanceState() {
    const glance = ensureOpsRedmineAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-redmine-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    const parsed = parseOpsRedmineHealth(opsRedmineHealthCache);
    if (parsed.wash === 'ok' || !parsed.glanceLine) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    glance.hidden = false;
    glance.classList.toggle('has-not-set', parsed.st === 'notconfigured');
    glance.classList.toggle('has-warn', parsed.wash === 'warn' && parsed.st !== 'notconfigured');
    glance.classList.toggle('has-bad', parsed.wash === 'bad');
    if (text) text.textContent = parsed.glanceLine;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (parsed.st === 'notconfigured') {
        glance.title = 'Redmine needs a URL and API key. Click to open Settings.';
        glance.setAttribute(
            'aria-label',
            'Redmine needs a URL and API key. Click to open Settings Credentials'
        );
    } else {
        glance.title = 'Open Agents · preview Redmine agent';
        glance.setAttribute(
            'aria-label',
            `${parsed.glanceLine}. Click to open Redmine agent preview`
        );
    }
}

function activateOpsRedmineAttentionGlance() {
    const parsed = parseOpsRedmineHealth(opsRedmineHealthCache);
    if (parsed.st === 'notconfigured') {
        document.getElementById('settings-btn')?.click();
        requestAnimationFrame(() => {
            setTimeout(() => {
                const field = document.getElementById('redmine-url-input');
                field?.focus?.();
            }, 80);
        });
        return;
    }
    const redmineAgent = findOpsRedmineAgent();
    if (redmineAgent && openOpsAgentPreviewNavigate(redmineAgent)) return;
    const card = document.querySelector('.ops-health-card[data-health="redmine"]');
    if (card && typeof card.click === 'function') {
        if (agentOpsCollapsed) applyOpsCollapsed(false);
        card.click();
        return;
    }
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    selectOpsTab('agents');
}

function wireOpsRedmineAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsRedmineAttentionWired === '1') return;
    glance.dataset.opsRedmineAttentionWired = '1';
    const activate = () => activateOpsRedmineAttentionGlance();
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

/** Parse Ollama feature-health (get_feature_health probe; Agent Ops attention glance). */
function parseOpsOllamaHealth(ollama) {
    const st = String(ollama?.status || '').toLowerCase();
    const msg = String(ollama?.message || '').trim();
    let wash = 'ok';
    if (st === 'notconfigured') wash = 'warn';
    else if (st === 'degraded') wash = 'warn';
    else if (st === 'unavailable') wash = 'bad';
    else if (st === 'ok') wash = 'ok';
    else if (st) wash = 'warn';

    let glanceLine = '';
    if (wash === 'warn' && st === 'notconfigured') {
        glanceLine = 'Ollama · Not set · configure URL';
    } else if (wash === 'bad') {
        const bit = msg ? msg.slice(0, 24) : 'check endpoint';
        glanceLine = `Ollama · Offline · ${bit}`;
    } else if (wash === 'warn' && st === 'degraded') {
        const bit = msg ? msg.slice(0, 28) : 'check model';
        glanceLine = `Ollama · Degraded · ${bit}`;
    } else if (wash === 'warn' && msg) {
        glanceLine = `Ollama · ${st} · ${msg.slice(0, 24)}`;
    } else if (wash === 'warn') {
        glanceLine = 'Ollama · check config';
    }
    return { st, msg, wash, glanceLine };
}

/**
 * Ollama Not set/Offline/Degraded attention glance under Redmine (feature_health parity).
 * Visible on every Agent Ops tab when Ollama probe is not ok.
 */
function ensureOpsOllamaAttentionGlance() {
    ensureOpsRedmineAttentionGlance();
    const redmineAtt = document.getElementById('ops-redmine-attention-glance');
    const discordAtt = document.getElementById('ops-discord-attention-glance');
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor =
        redmineAtt ||
        discordAtt ||
        digestAtt ||
        runsAtt ||
        refresh ||
        health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-ollama-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-ollama-attention-glance';
        glance.className = 'ops-ollama-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-ollama-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsOllamaAttentionGlanceClick(glance);
    } else if (redmineAtt && glance.previousElementSibling !== redmineAtt) {
        redmineAtt.insertAdjacentElement('afterend', glance);
    } else if (!redmineAtt && discordAtt && glance.previousElementSibling !== discordAtt) {
        discordAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsOllamaAttentionGlanceState() {
    const glance = ensureOpsOllamaAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-ollama-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    const parsed = parseOpsOllamaHealth(opsOllamaHealthCache);
    if (parsed.wash === 'ok' || !parsed.glanceLine) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    glance.hidden = false;
    glance.classList.toggle('has-not-set', parsed.st === 'notconfigured');
    glance.classList.toggle('has-warn', parsed.wash === 'warn' && parsed.st !== 'notconfigured');
    glance.classList.toggle('has-bad', parsed.wash === 'bad');
    if (text) text.textContent = parsed.glanceLine;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (parsed.st === 'notconfigured') {
        glance.title = 'Ollama needs a URL. Click to configure.';
        glance.setAttribute(
            'aria-label',
            'Ollama is not configured. Click to set the URL'
        );
    } else if (parsed.st === 'degraded') {
        glance.title = 'Ollama is reachable. The model needs a look. Click to open AI Chat.';
        glance.setAttribute(
            'aria-label',
            'Ollama is reachable. The model needs a look. Click to open AI Chat and pick a model'
        );
    } else {
        glance.title = 'Ollama is not available. Click to set the URL';
        glance.setAttribute(
            'aria-label',
            parsed.st === 'unavailable'
                ? 'Ollama is not available. Click to set the URL'
                : `${parsed.glanceLine}. Click to set the URL`
        );
    }
}

function activateOpsOllamaAttentionGlance() {
    const parsed = parseOpsOllamaHealth(opsOllamaHealthCache);
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    if (parsed.st === 'degraded') {
        if (openOpsAiChat()) {
            requestAnimationFrame(() => {
                const modelText = document.getElementById('ollama-model-text');
                if (modelText && typeof modelText.click === 'function') {
                    modelText.click();
                    return;
                }
                document.getElementById('chat-input')?.focus?.();
            });
            return;
        }
    }
    if (typeof window.Ollama?.showUrlDialog === 'function') {
        openOpsAiChat();
        window.Ollama.showUrlDialog();
        return;
    }
    openOpsAiChat();
}

function wireOpsOllamaAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsOllamaAttentionWired === '1') return;
    glance.dataset.opsOllamaAttentionWired = '1';
    const activate = () => activateOpsOllamaAttentionGlance();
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

/** Parse Brave Search feature-health (get_feature_health probe; Agent Ops attention glance). */
function parseOpsBraveHealth(brave) {
    const st = String(brave?.status || '').toLowerCase();
    const msg = String(brave?.message || '').trim();
    let wash = 'ok';
    if (st === 'notconfigured') wash = 'warn';
    else if (st === 'degraded') wash = 'warn';
    else if (st === 'unavailable') wash = 'bad';
    else if (st === 'ok') wash = 'ok';
    else if (st) wash = 'warn';

    let glanceLine = '';
    if (wash === 'warn' && st === 'notconfigured') {
        glanceLine = 'Brave · Not set · add API key';
    } else if (wash === 'bad') {
        const bit = msg ? msg.slice(0, 24) : 'check API key';
        glanceLine = `Brave · Unavailable · ${bit}`;
    } else if (wash === 'warn' && st === 'degraded') {
        const bit = msg ? msg.slice(0, 28) : 'check quota';
        glanceLine = `Brave · Degraded · ${bit}`;
    } else if (wash === 'warn' && msg) {
        glanceLine = `Brave · ${st} · ${msg.slice(0, 24)}`;
    } else if (wash === 'warn') {
        glanceLine = 'Brave · check config';
    }
    return { st, msg, wash, glanceLine };
}

/**
 * Brave Not set/Unavailable/Degraded attention glance under Ollama (feature_health parity).
 * Visible on every Agent Ops tab when Brave Search probe is not ok.
 */
function ensureOpsBraveAttentionGlance() {
    ensureOpsOllamaAttentionGlance();
    const ollamaAtt = document.getElementById('ops-ollama-attention-glance');
    const redmineAtt = document.getElementById('ops-redmine-attention-glance');
    const discordAtt = document.getElementById('ops-discord-attention-glance');
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor =
        ollamaAtt ||
        redmineAtt ||
        discordAtt ||
        digestAtt ||
        runsAtt ||
        refresh ||
        health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-brave-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-brave-attention-glance';
        glance.className = 'ops-brave-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-brave-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsBraveAttentionGlanceClick(glance);
    } else if (ollamaAtt && glance.previousElementSibling !== ollamaAtt) {
        ollamaAtt.insertAdjacentElement('afterend', glance);
    } else if (!ollamaAtt && redmineAtt && glance.previousElementSibling !== redmineAtt) {
        redmineAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsBraveAttentionGlanceState() {
    const glance = ensureOpsBraveAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-brave-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    const parsed = parseOpsBraveHealth(opsBraveHealthCache);
    if (parsed.wash === 'ok' || !parsed.glanceLine) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    glance.hidden = false;
    glance.classList.toggle('has-not-set', parsed.st === 'notconfigured');
    glance.classList.toggle('has-warn', parsed.wash === 'warn' && parsed.st !== 'notconfigured');
    glance.classList.toggle('has-bad', parsed.wash === 'bad');
    if (text) text.textContent = parsed.glanceLine;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (parsed.st === 'notconfigured') {
        glance.title = 'Brave Search needs an API key. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Brave Search needs an API key. Click to open Settings Credentials'
        );
    } else {
        glance.title = 'Brave Search probe failed. Click to check API key in Settings';
        glance.setAttribute(
            'aria-label',
            'Brave Search probe failed. Click to open Settings Credentials'
        );
    }
}

function activateOpsBraveAttentionGlance() {
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    document.getElementById('settings-btn')?.click();
    requestAnimationFrame(() => {
        setTimeout(() => {
            const field = document.getElementById('brave-api-key-input');
            field?.focus?.();
        }, 80);
    });
}

function wireOpsBraveAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsBraveAttentionWired === '1') return;
    glance.dataset.opsBraveAttentionWired = '1';
    const activate = () => activateOpsBraveAttentionGlance();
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

/** Parse Browser (CDP) feature-health (get_feature_health probe; Agent Ops attention glance). */
function parseOpsBrowserHealth(browser) {
    const st = String(browser?.status || '').toLowerCase();
    const msg = String(browser?.message || '').trim();
    let wash = 'ok';
    if (st === 'degraded') {
        if (/idle until first/i.test(msg) && /binary found/i.test(msg)) {
            return { st, msg, wash: 'ok', glanceLine: '' };
        }
        wash = 'warn';
    } else if (st === 'unavailable') wash = 'bad';
    else if (st === 'ok') wash = 'ok';
    else if (st) wash = 'warn';

    const pathMissing =
        /path not available|path missing|binary path not/i.test(msg) ||
        /configured chromium path missing/i.test(msg);

    let glanceLine = '';
    if (wash === 'bad' && pathMissing) {
        glanceLine = 'Browser · Not set · add Chromium path';
    } else if (wash === 'bad') {
        const bit = msg ? msg.slice(0, 24) : 'check CDP';
        glanceLine = `Browser · Unavailable · ${bit}`;
    } else if (wash === 'warn' && pathMissing) {
        glanceLine = 'Browser · Not set · add Chromium path';
    } else if (wash === 'warn' && st === 'degraded') {
        const bit = msg ? msg.slice(0, 28) : 'check CDP port';
        glanceLine = `Browser · Degraded · ${bit}`;
    } else if (wash === 'warn' && msg) {
        glanceLine = `Browser · ${st} · ${msg.slice(0, 24)}`;
    } else if (wash === 'warn') {
        glanceLine = 'Browser · check config';
    }
    return { st, msg, wash, glanceLine, pathMissing };
}

/**
 * Browser Not set/Unavailable/Degraded attention glance under Brave (feature_health parity).
 * Visible on every Agent Ops tab when Browser (CDP) probe is not ok.
 */
function ensureOpsBrowserAttentionGlance() {
    ensureOpsBraveAttentionGlance();
    const braveAtt = document.getElementById('ops-brave-attention-glance');
    const ollamaAtt = document.getElementById('ops-ollama-attention-glance');
    const redmineAtt = document.getElementById('ops-redmine-attention-glance');
    const discordAtt = document.getElementById('ops-discord-attention-glance');
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor =
        braveAtt ||
        ollamaAtt ||
        redmineAtt ||
        discordAtt ||
        digestAtt ||
        runsAtt ||
        refresh ||
        health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-browser-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-browser-attention-glance';
        glance.className = 'ops-browser-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-browser-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsBrowserAttentionGlanceClick(glance);
    } else if (braveAtt && glance.previousElementSibling !== braveAtt) {
        braveAtt.insertAdjacentElement('afterend', glance);
    } else if (!braveAtt && ollamaAtt && glance.previousElementSibling !== ollamaAtt) {
        ollamaAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsBrowserAttentionGlanceState() {
    const glance = ensureOpsBrowserAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-browser-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    const parsed = parseOpsBrowserHealth(opsBrowserHealthCache);
    if (parsed.wash === 'ok' || !parsed.glanceLine) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    glance.hidden = false;
    glance.classList.toggle('has-not-set', parsed.pathMissing || parsed.glanceLine.includes('Not set'));
    glance.classList.toggle(
        'has-warn',
        parsed.wash === 'warn' && !parsed.pathMissing && !parsed.glanceLine.includes('Not set')
    );
    glance.classList.toggle('has-bad', parsed.wash === 'bad' && !parsed.pathMissing);
    if (text) text.textContent = parsed.glanceLine;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (parsed.pathMissing || parsed.glanceLine.includes('Not set')) {
        glance.title = 'Browser needs a Chromium executable. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Browser needs a Chromium executable. Click to open Settings Credentials'
        );
    } else {
        glance.title = 'Browser (CDP) probe failed. Click to check path and port in Settings';
        glance.setAttribute(
            'aria-label',
            'Browser (CDP) probe failed. Click to open Settings Credentials'
        );
    }
}

function activateOpsBrowserAttentionGlance() {
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    document.getElementById('settings-btn')?.click();
    requestAnimationFrame(() => {
        setTimeout(() => {
            const field = document.getElementById('browser-chromium-path-input');
            field?.focus?.();
        }, 80);
    });
}

function wireOpsBrowserAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsBrowserAttentionWired === '1') return;
    glance.dataset.opsBrowserAttentionWired = '1';
    const activate = () => activateOpsBrowserAttentionGlance();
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

/** Parse MCP feature-health (get_feature_health probe; Agent Ops attention glance). */
function parseOpsMcpHealth(mcp) {
    const st = String(mcp?.status || '').toLowerCase();
    const msg = String(mcp?.message || '').trim();
    let wash = 'ok';
    if (st === 'notconfigured') wash = 'warn';
    else if (st === 'degraded') wash = 'warn';
    else if (st === 'unavailable') wash = 'bad';
    else if (st === 'ok') wash = 'ok';
    else if (st) wash = 'warn';

    let glanceLine = '';
    if (wash === 'warn' && st === 'notconfigured') {
        glanceLine = 'MCP · Not set · add URL or stdio';
    } else if (wash === 'bad') {
        const bit = msg ? msg.slice(0, 24) : 'check config';
        glanceLine = `MCP · Unavailable · ${bit}`;
    } else if (wash === 'warn' && st === 'degraded') {
        const bit = msg ? msg.slice(0, 28) : 'check server';
        glanceLine = `MCP · Degraded · ${bit}`;
    } else if (wash === 'warn' && msg) {
        glanceLine = `MCP · ${st} · ${msg.slice(0, 24)}`;
    } else if (wash === 'warn') {
        glanceLine = 'MCP · check config';
    }
    return { st, msg, wash, glanceLine };
}

/**
 * MCP Not set/Unavailable/Degraded attention glance under Browser (feature_health parity).
 * Visible on every Agent Ops tab when MCP probe is not ok.
 */
function ensureOpsMcpAttentionGlance() {
    ensureOpsBrowserAttentionGlance();
    const browserAtt = document.getElementById('ops-browser-attention-glance');
    const braveAtt = document.getElementById('ops-brave-attention-glance');
    const ollamaAtt = document.getElementById('ops-ollama-attention-glance');
    const redmineAtt = document.getElementById('ops-redmine-attention-glance');
    const discordAtt = document.getElementById('ops-discord-attention-glance');
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor =
        browserAtt ||
        braveAtt ||
        ollamaAtt ||
        redmineAtt ||
        discordAtt ||
        digestAtt ||
        runsAtt ||
        refresh ||
        health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-mcp-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-mcp-attention-glance';
        glance.className = 'ops-mcp-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-mcp-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsMcpAttentionGlanceClick(glance);
    } else if (browserAtt && glance.previousElementSibling !== browserAtt) {
        browserAtt.insertAdjacentElement('afterend', glance);
    } else if (!browserAtt && braveAtt && glance.previousElementSibling !== braveAtt) {
        braveAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsMcpAttentionGlanceState() {
    const glance = ensureOpsMcpAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-mcp-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    const parsed = parseOpsMcpHealth(opsMcpHealthCache);
    if (parsed.wash === 'ok' || !parsed.glanceLine) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    glance.hidden = false;
    glance.classList.toggle('has-not-set', parsed.st === 'notconfigured');
    glance.classList.toggle('has-warn', parsed.wash === 'warn' && parsed.st !== 'notconfigured');
    glance.classList.toggle('has-bad', parsed.wash === 'bad');
    if (text) text.textContent = parsed.glanceLine;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (parsed.st === 'notconfigured') {
        glance.title = 'MCP needs an HTTP/SSE URL or stdio cmd|args. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'MCP needs an HTTP/SSE URL or stdio cmd|args. Click to open Settings Credentials'
        );
    } else {
        glance.title = 'MCP probe failed. Click to check URL or stdio in Settings';
        glance.setAttribute(
            'aria-label',
            'MCP probe failed. Click to open Settings Credentials'
        );
    }
}

function activateOpsMcpAttentionGlance() {
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    document.getElementById('settings-btn')?.click();
    requestAnimationFrame(() => {
        setTimeout(() => {
            const field = document.getElementById('mcp-url-input');
            field?.focus?.();
        }, 80);
    });
}

function wireOpsMcpAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsMcpAttentionWired === '1') return;
    glance.dataset.opsMcpAttentionWired = '1';
    const activate = () => activateOpsMcpAttentionGlance();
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

/** Parse Cursor agent feature-health (get_feature_health probe; Agent Ops attention glance). */
function parseOpsCursorHealth(cursor) {
    const st = String(cursor?.status || '').toLowerCase();
    const msg = String(cursor?.message || '').trim();
    let wash = 'ok';
    if (st === 'notconfigured') wash = 'warn';
    else if (st === 'degraded') wash = 'warn';
    else if (st === 'unavailable') wash = 'bad';
    else if (st === 'ok') wash = 'ok';
    else if (st) wash = 'warn';

    let glanceLine = '';
    if (wash === 'warn' && st === 'notconfigured') {
        glanceLine = 'Cursor · Not set · add binary path';
    } else if (wash === 'bad') {
        const bit = msg ? msg.slice(0, 24) : 'check binary';
        glanceLine = `Cursor · Unavailable · ${bit}`;
    } else if (wash === 'warn' && st === 'degraded') {
        const bit = msg ? msg.slice(0, 28) : 'check path';
        glanceLine = `Cursor · Degraded · ${bit}`;
    } else if (wash === 'warn' && msg) {
        glanceLine = `Cursor · ${st} · ${msg.slice(0, 24)}`;
    } else if (wash === 'warn') {
        glanceLine = 'Cursor · check config';
    }
    return { st, msg, wash, glanceLine };
}

/**
 * Cursor Not set/Unavailable/Degraded attention glance under MCP (feature_health parity).
 * Visible on every Agent Ops tab when Cursor agent probe is not ok.
 */
function ensureOpsCursorAttentionGlance() {
    ensureOpsMcpAttentionGlance();
    const mcpAtt = document.getElementById('ops-mcp-attention-glance');
    const browserAtt = document.getElementById('ops-browser-attention-glance');
    const braveAtt = document.getElementById('ops-brave-attention-glance');
    const ollamaAtt = document.getElementById('ops-ollama-attention-glance');
    const redmineAtt = document.getElementById('ops-redmine-attention-glance');
    const discordAtt = document.getElementById('ops-discord-attention-glance');
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor =
        mcpAtt ||
        browserAtt ||
        braveAtt ||
        ollamaAtt ||
        redmineAtt ||
        discordAtt ||
        digestAtt ||
        runsAtt ||
        refresh ||
        health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-cursor-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-cursor-attention-glance';
        glance.className = 'ops-cursor-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-cursor-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsCursorAttentionGlanceClick(glance);
    } else if (mcpAtt && glance.previousElementSibling !== mcpAtt) {
        mcpAtt.insertAdjacentElement('afterend', glance);
    } else if (!mcpAtt && browserAtt && glance.previousElementSibling !== browserAtt) {
        browserAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsCursorAttentionGlanceState() {
    const glance = ensureOpsCursorAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-cursor-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    const parsed = parseOpsCursorHealth(opsCursorHealthCache);
    if (parsed.wash === 'ok' || !parsed.glanceLine) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    glance.hidden = false;
    glance.classList.toggle('has-not-set', parsed.st === 'notconfigured');
    glance.classList.toggle('has-warn', parsed.wash === 'warn' && parsed.st !== 'notconfigured');
    glance.classList.toggle('has-bad', parsed.wash === 'bad');
    if (text) text.textContent = parsed.glanceLine;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (parsed.st === 'notconfigured') {
        glance.title = 'Cursor agent needs cursor-agent on PATH or a binary path. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Cursor agent needs cursor-agent on PATH or a binary path. Click to open Settings Credentials'
        );
    } else {
        glance.title = 'Cursor agent probe failed. Click to check binary path in Settings';
        glance.setAttribute(
            'aria-label',
            'Cursor agent probe failed. Click to open Settings Credentials'
        );
    }
}

function activateOpsCursorAttentionGlance() {
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    document.getElementById('settings-btn')?.click();
    requestAnimationFrame(() => {
        setTimeout(() => {
            const field = document.getElementById('cursor-agent-executable-input');
            field?.focus?.();
        }, 80);
    });
}

function wireOpsCursorAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsCursorAttentionWired === '1') return;
    glance.dataset.opsCursorAttentionWired = '1';
    const activate = () => activateOpsCursorAttentionGlance();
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

/** Parse Perplexity feature-health (get_feature_health probe; Agent Ops attention glance). */
function parseOpsPerplexityHealth(perplexity) {
    const st = String(perplexity?.status || '').toLowerCase();
    const msg = String(perplexity?.message || '').trim();
    let wash = 'ok';
    if (st === 'notconfigured') wash = 'warn';
    else if (st === 'degraded') wash = 'warn';
    else if (st === 'unavailable') wash = 'bad';
    else if (st === 'ok') wash = 'ok';
    else if (st) wash = 'warn';

    let glanceLine = '';
    if (wash === 'warn' && st === 'notconfigured') {
        glanceLine = 'Perplexity · Not set · add API key';
    } else if (wash === 'bad') {
        const bit = msg ? msg.slice(0, 24) : 'check config';
        glanceLine = `Perplexity · Unavailable · ${bit}`;
    } else if (wash === 'warn' && st === 'degraded') {
        const bit = msg ? msg.slice(0, 28) : 'check key';
        glanceLine = `Perplexity · Degraded · ${bit}`;
    } else if (wash === 'warn' && msg) {
        glanceLine = `Perplexity · ${st} · ${msg.slice(0, 24)}`;
    } else if (wash === 'warn') {
        glanceLine = 'Perplexity · check config';
    }
    return { st, msg, wash, glanceLine };
}

/**
 * Perplexity Not set/Unavailable/Degraded attention glance under Cursor (feature_health parity).
 * Visible on every Agent Ops tab when Perplexity probe is not ok.
 */
function ensureOpsPerplexityAttentionGlance() {
    ensureOpsCursorAttentionGlance();
    const cursorAtt = document.getElementById('ops-cursor-attention-glance');
    const mcpAtt = document.getElementById('ops-mcp-attention-glance');
    const browserAtt = document.getElementById('ops-browser-attention-glance');
    const braveAtt = document.getElementById('ops-brave-attention-glance');
    const ollamaAtt = document.getElementById('ops-ollama-attention-glance');
    const redmineAtt = document.getElementById('ops-redmine-attention-glance');
    const discordAtt = document.getElementById('ops-discord-attention-glance');
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor =
        cursorAtt ||
        mcpAtt ||
        browserAtt ||
        braveAtt ||
        ollamaAtt ||
        redmineAtt ||
        discordAtt ||
        digestAtt ||
        runsAtt ||
        refresh ||
        health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-perplexity-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-perplexity-attention-glance';
        glance.className = 'ops-perplexity-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-perplexity-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsPerplexityAttentionGlanceClick(glance);
    } else if (cursorAtt && glance.previousElementSibling !== cursorAtt) {
        cursorAtt.insertAdjacentElement('afterend', glance);
    } else if (!cursorAtt && mcpAtt && glance.previousElementSibling !== mcpAtt) {
        mcpAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsPerplexityAttentionGlanceState() {
    const glance = ensureOpsPerplexityAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-perplexity-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    const parsed = parseOpsPerplexityHealth(opsPerplexityHealthCache);
    if (parsed.wash === 'ok' || !parsed.glanceLine) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set');
        return;
    }
    glance.hidden = false;
    glance.classList.toggle('has-not-set', parsed.st === 'notconfigured');
    glance.classList.toggle('has-warn', parsed.wash === 'warn' && parsed.st !== 'notconfigured');
    glance.classList.toggle('has-bad', parsed.wash === 'bad');
    if (text) text.textContent = parsed.glanceLine;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (parsed.st === 'notconfigured') {
        glance.title = 'Perplexity Search needs an API key. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Perplexity Search needs an API key. Click to open Settings Credentials'
        );
    } else {
        glance.title = 'Perplexity probe failed. Click to check API key in Settings';
        glance.setAttribute(
            'aria-label',
            'Perplexity probe failed. Click to open Settings Credentials'
        );
    }
}

function activateOpsPerplexityAttentionGlance() {
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    document.getElementById('settings-btn')?.click();
    requestAnimationFrame(() => {
        setTimeout(() => {
            const field =
                document.getElementById('perplexity-api-key-input') ||
                document.getElementById('perplexity-inline-key');
            field?.focus?.();
        }, 80);
    });
}

function wireOpsPerplexityAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsPerplexityAttentionWired === '1') return;
    glance.dataset.opsPerplexityAttentionWired = '1';
    const activate = () => activateOpsPerplexityAttentionGlance();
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

/** Parse Mastodon feature-health (get_feature_health probe; Agent Ops attention glance). */
function parseOpsMastodonHealth(mastodon) {
    const st = String(mastodon?.status || '').toLowerCase();
    const msg = String(mastodon?.message || '').trim().toLowerCase();
    let wash = 'ok';
    if (st === 'notconfigured') wash = 'warn';
    else if (st === 'degraded') wash = 'warn';
    else if (st === 'unavailable') wash = 'bad';
    else if (st === 'ok') wash = 'ok';
    else if (st) wash = 'warn';

    let glanceLine = '';
    if (wash === 'warn' && st === 'notconfigured') {
        glanceLine = 'Mastodon · Not set · add URL + token';
    } else if (wash === 'warn' && st === 'degraded' && msg.includes('missing access token')) {
        glanceLine = 'Mastodon · Partial · missing access token';
    } else if (wash === 'warn' && st === 'degraded' && msg.includes('missing instance url')) {
        glanceLine = 'Mastodon · Partial · missing instance URL';
    } else if (wash === 'bad') {
        const bit = msg ? msg.slice(0, 24) : 'check config';
        glanceLine = `Mastodon · Unavailable · ${bit}`;
    } else if (wash === 'warn' && st === 'degraded') {
        const bit = msg ? msg.slice(0, 28) : 'check config';
        glanceLine = `Mastodon · Partial · ${bit}`;
    } else if (wash === 'warn' && msg) {
        glanceLine = `Mastodon · ${st} · ${msg.slice(0, 24)}`;
    } else if (wash === 'warn') {
        glanceLine = 'Mastodon · check config';
    }
    return { st, msg, wash, glanceLine };
}

/**
 * Mastodon Not set/Partial attention glance under Perplexity (feature_health parity).
 * Visible on every Agent Ops tab when Mastodon probe is not ok.
 */
function ensureOpsMastodonAttentionGlance() {
    ensureOpsPerplexityAttentionGlance();
    const perplexityAtt = document.getElementById('ops-perplexity-attention-glance');
    const cursorAtt = document.getElementById('ops-cursor-attention-glance');
    const mcpAtt = document.getElementById('ops-mcp-attention-glance');
    const browserAtt = document.getElementById('ops-browser-attention-glance');
    const braveAtt = document.getElementById('ops-brave-attention-glance');
    const ollamaAtt = document.getElementById('ops-ollama-attention-glance');
    const redmineAtt = document.getElementById('ops-redmine-attention-glance');
    const discordAtt = document.getElementById('ops-discord-attention-glance');
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor =
        perplexityAtt ||
        cursorAtt ||
        mcpAtt ||
        browserAtt ||
        braveAtt ||
        ollamaAtt ||
        redmineAtt ||
        discordAtt ||
        digestAtt ||
        runsAtt ||
        refresh ||
        health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-mastodon-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-mastodon-attention-glance';
        glance.className = 'ops-mastodon-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-mastodon-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsMastodonAttentionGlanceClick(glance);
    } else if (perplexityAtt && glance.previousElementSibling !== perplexityAtt) {
        perplexityAtt.insertAdjacentElement('afterend', glance);
    } else if (!perplexityAtt && cursorAtt && glance.previousElementSibling !== cursorAtt) {
        cursorAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsMastodonAttentionGlanceState() {
    const glance = ensureOpsMastodonAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-mastodon-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set', 'has-partial');
        return;
    }
    const parsed = parseOpsMastodonHealth(opsMastodonHealthCache);
    if (parsed.wash === 'ok' || !parsed.glanceLine) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set', 'has-partial');
        return;
    }
    const isPartial = parsed.glanceLine.includes('Partial');
    glance.hidden = false;
    glance.classList.toggle('has-not-set', parsed.st === 'notconfigured');
    glance.classList.toggle('has-partial', isPartial);
    glance.classList.toggle('has-warn', parsed.wash === 'warn' && parsed.st !== 'notconfigured' && !isPartial);
    glance.classList.toggle('has-bad', parsed.wash === 'bad');
    if (text) text.textContent = parsed.glanceLine;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (parsed.st === 'notconfigured') {
        glance.title = 'Mastodon needs a URL and access token. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Mastodon needs a URL and access token. Click to open Settings Credentials'
        );
    } else if (isPartial) {
        glance.title = 'Mastodon needs the missing field. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Mastodon needs the missing field. Click to open Settings Credentials'
        );
    } else {
        glance.title = 'Mastodon probe failed. Click to check credentials in Settings';
        glance.setAttribute(
            'aria-label',
            'Mastodon probe failed. Click to open Settings Credentials'
        );
    }
}

function activateOpsMastodonAttentionGlance() {
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    document.getElementById('settings-btn')?.click();
    requestAnimationFrame(() => {
        setTimeout(() => {
            const parsed = parseOpsMastodonHealth(opsMastodonHealthCache);
            const msg = String(parsed.msg || '').toLowerCase();
            let targetId = 'mastodon-url-input';
            if (msg.includes('missing access token') || msg.includes('url set')) {
                targetId = 'mastodon-token-input';
            }
            document.getElementById(targetId)?.focus?.();
        }, 80);
    });
}

function wireOpsMastodonAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsMastodonAttentionWired === '1') return;
    glance.dataset.opsMastodonAttentionWired = '1';
    const activate = () => activateOpsMastodonAttentionGlance();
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

/** Parse Telegram feature-health (get_feature_health probe; Agent Ops attention glance). */
function parseOpsTelegramHealth(telegram) {
    const st = String(telegram?.status || '').toLowerCase();
    const msg = String(telegram?.message || '').trim().toLowerCase();
    let wash = 'ok';
    if (st === 'notconfigured') wash = 'warn';
    else if (st === 'degraded') wash = 'warn';
    else if (st === 'unavailable') wash = 'bad';
    else if (st === 'ok') wash = 'ok';
    else if (st) wash = 'warn';

    let glanceLine = '';
    if (wash === 'warn' && st === 'notconfigured') {
        glanceLine = 'Telegram · Not set · add bot token + chat id';
    } else if (wash === 'warn' && st === 'degraded' && msg.includes('missing chat id')) {
        glanceLine = 'Telegram · Partial · missing chat id';
    } else if (wash === 'warn' && st === 'degraded' && msg.includes('missing bot token')) {
        glanceLine = 'Telegram · Partial · missing bot token';
    } else if (wash === 'bad') {
        const bit = msg ? msg.slice(0, 24) : 'check config';
        glanceLine = `Telegram · Unavailable · ${bit}`;
    } else if (wash === 'warn' && st === 'degraded') {
        const bit = msg ? msg.slice(0, 28) : 'check config';
        glanceLine = `Telegram · Partial · ${bit}`;
    } else if (wash === 'warn' && msg) {
        glanceLine = `Telegram · ${st} · ${msg.slice(0, 24)}`;
    } else if (wash === 'warn') {
        glanceLine = 'Telegram · check config';
    }
    return { st, msg, wash, glanceLine };
}

/**
 * Telegram Not set/Partial attention glance under Mastodon (feature_health parity).
 * Visible on every Agent Ops tab when Telegram probe is not ok.
 */
function ensureOpsTelegramAttentionGlance() {
    ensureOpsMastodonAttentionGlance();
    const mastodonAtt = document.getElementById('ops-mastodon-attention-glance');
    const perplexityAtt = document.getElementById('ops-perplexity-attention-glance');
    const cursorAtt = document.getElementById('ops-cursor-attention-glance');
    const mcpAtt = document.getElementById('ops-mcp-attention-glance');
    const browserAtt = document.getElementById('ops-browser-attention-glance');
    const braveAtt = document.getElementById('ops-brave-attention-glance');
    const ollamaAtt = document.getElementById('ops-ollama-attention-glance');
    const redmineAtt = document.getElementById('ops-redmine-attention-glance');
    const discordAtt = document.getElementById('ops-discord-attention-glance');
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor =
        mastodonAtt ||
        perplexityAtt ||
        cursorAtt ||
        mcpAtt ||
        browserAtt ||
        braveAtt ||
        ollamaAtt ||
        redmineAtt ||
        discordAtt ||
        digestAtt ||
        runsAtt ||
        refresh ||
        health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-telegram-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-telegram-attention-glance';
        glance.className = 'ops-telegram-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-telegram-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsTelegramAttentionGlanceClick(glance);
    } else if (mastodonAtt && glance.previousElementSibling !== mastodonAtt) {
        mastodonAtt.insertAdjacentElement('afterend', glance);
    } else if (!mastodonAtt && perplexityAtt && glance.previousElementSibling !== perplexityAtt) {
        perplexityAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsTelegramAttentionGlanceState() {
    const glance = ensureOpsTelegramAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-telegram-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set', 'has-partial');
        return;
    }
    const parsed = parseOpsTelegramHealth(opsTelegramHealthCache);
    if (parsed.wash === 'ok' || !parsed.glanceLine) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set', 'has-partial');
        return;
    }
    const isPartial = parsed.glanceLine.includes('Partial');
    glance.hidden = false;
    glance.classList.toggle('has-not-set', parsed.st === 'notconfigured');
    glance.classList.toggle('has-partial', isPartial);
    glance.classList.toggle('has-warn', parsed.wash === 'warn' && parsed.st !== 'notconfigured' && !isPartial);
    glance.classList.toggle('has-bad', parsed.wash === 'bad');
    if (text) text.textContent = parsed.glanceLine;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (parsed.st === 'notconfigured') {
        glance.title = 'Telegram needs a bot token and chat id. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Telegram needs a bot token and chat id. Click to open Settings Credentials'
        );
    } else if (isPartial) {
        glance.title = 'Telegram needs the missing field. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Telegram needs the missing field. Click to open Settings Credentials'
        );
    } else {
        glance.title = 'Telegram probe failed. Click to check credentials in Settings';
        glance.setAttribute(
            'aria-label',
            'Telegram probe failed. Click to open Settings Credentials'
        );
    }
}

function activateOpsTelegramAttentionGlance() {
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    document.getElementById('settings-btn')?.click();
    requestAnimationFrame(() => {
        setTimeout(() => {
            const parsed = parseOpsTelegramHealth(opsTelegramHealthCache);
            const msg = String(parsed.msg || '').toLowerCase();
            let targetId = 'telegram-bot-token-input';
            if (msg.includes('missing chat id') || msg.includes('token set')) {
                targetId = 'telegram-chat-id-input';
            }
            document.getElementById(targetId)?.focus?.();
        }, 80);
    });
}

function wireOpsTelegramAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsTelegramAttentionWired === '1') return;
    glance.dataset.opsTelegramAttentionWired = '1';
    const activate = () => activateOpsTelegramAttentionGlance();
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

/** Parse Slack feature-health (get_feature_health probe; Agent Ops attention glance). */
function parseOpsSlackHealth(slack) {
    const st = String(slack?.status || '').toLowerCase();
    const msg = String(slack?.message || '').trim().toLowerCase();
    let wash = 'ok';
    if (st === 'notconfigured') wash = 'warn';
    else if (st === 'degraded') wash = 'warn';
    else if (st === 'unavailable') wash = 'bad';
    else if (st === 'ok') wash = 'ok';
    else if (st) wash = 'warn';

    let glanceLine = '';
    if (wash === 'warn' && st === 'notconfigured') {
        glanceLine = 'Slack · Not set · add webhook URL';
    } else if (wash === 'warn' && st === 'degraded' && msg.includes('save again to register')) {
        glanceLine = 'Slack · Partial · save again to register';
    } else if (wash === 'warn' && st === 'degraded' && msg.includes('missing webhook')) {
        glanceLine = 'Slack · Partial · missing webhook';
    } else if (wash === 'bad') {
        const bit = msg ? msg.slice(0, 24) : 'check config';
        glanceLine = `Slack · Unavailable · ${bit}`;
    } else if (wash === 'warn' && st === 'degraded') {
        const bit = msg ? msg.slice(0, 28) : 'check config';
        glanceLine = `Slack · Partial · ${bit}`;
    } else if (wash === 'warn' && msg) {
        glanceLine = `Slack · ${st} · ${msg.slice(0, 24)}`;
    } else if (wash === 'warn') {
        glanceLine = 'Slack · check config';
    }
    return { st, msg, wash, glanceLine };
}

/**
 * Slack Not set/Partial attention glance under Telegram (feature_health parity).
 * Visible on every Agent Ops tab when Slack probe is not ok.
 */
function ensureOpsSlackAttentionGlance() {
    ensureOpsTelegramAttentionGlance();
    const telegramAtt = document.getElementById('ops-telegram-attention-glance');
    const mastodonAtt = document.getElementById('ops-mastodon-attention-glance');
    const perplexityAtt = document.getElementById('ops-perplexity-attention-glance');
    const cursorAtt = document.getElementById('ops-cursor-attention-glance');
    const mcpAtt = document.getElementById('ops-mcp-attention-glance');
    const browserAtt = document.getElementById('ops-browser-attention-glance');
    const braveAtt = document.getElementById('ops-brave-attention-glance');
    const ollamaAtt = document.getElementById('ops-ollama-attention-glance');
    const redmineAtt = document.getElementById('ops-redmine-attention-glance');
    const discordAtt = document.getElementById('ops-discord-attention-glance');
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor =
        telegramAtt ||
        mastodonAtt ||
        perplexityAtt ||
        cursorAtt ||
        mcpAtt ||
        browserAtt ||
        braveAtt ||
        ollamaAtt ||
        redmineAtt ||
        discordAtt ||
        digestAtt ||
        runsAtt ||
        refresh ||
        health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-slack-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-slack-attention-glance';
        glance.className = 'ops-slack-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-slack-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsSlackAttentionGlanceClick(glance);
    } else if (telegramAtt && glance.previousElementSibling !== telegramAtt) {
        telegramAtt.insertAdjacentElement('afterend', glance);
    } else if (!telegramAtt && mastodonAtt && glance.previousElementSibling !== mastodonAtt) {
        mastodonAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsSlackAttentionGlanceState() {
    const glance = ensureOpsSlackAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-slack-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set', 'has-partial');
        return;
    }
    const parsed = parseOpsSlackHealth(opsSlackHealthCache);
    if (parsed.wash === 'ok' || !parsed.glanceLine) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set', 'has-partial');
        return;
    }
    const isPartial = parsed.glanceLine.includes('Partial');
    glance.hidden = false;
    glance.classList.toggle('has-not-set', parsed.st === 'notconfigured');
    glance.classList.toggle('has-partial', isPartial);
    glance.classList.toggle('has-warn', parsed.wash === 'warn' && parsed.st !== 'notconfigured' && !isPartial);
    glance.classList.toggle('has-bad', parsed.wash === 'bad');
    if (text) text.textContent = parsed.glanceLine;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (parsed.st === 'notconfigured') {
        glance.title = 'Slack needs an incoming webhook URL. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Slack needs an incoming webhook URL. Click to open Settings Credentials'
        );
    } else if (isPartial) {
        glance.title = 'Slack needs the webhook saved. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Slack needs the webhook saved. Click to open Settings Credentials'
        );
    } else {
        glance.title = 'Slack probe failed. Click to check credentials in Settings';
        glance.setAttribute(
            'aria-label',
            'Slack probe failed. Click to open Settings Credentials'
        );
    }
}

function activateOpsSlackAttentionGlance() {
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    document.getElementById('settings-btn')?.click();
    requestAnimationFrame(() => {
        setTimeout(() => {
            document.getElementById('slack-webhook-input')?.focus?.();
        }, 80);
    });
}

function wireOpsSlackAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsSlackAttentionWired === '1') return;
    glance.dataset.opsSlackAttentionWired = '1';
    const activate = () => activateOpsSlackAttentionGlance();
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

/** Parse Signal feature-health (get_feature_health probe; Agent Ops attention glance). */
function parseOpsSignalHealth(signal) {
    const st = String(signal?.status || '').toLowerCase();
    const msg = String(signal?.message || '').trim().toLowerCase();
    let wash = 'ok';
    if (st === 'notconfigured') wash = 'warn';
    else if (st === 'degraded') wash = 'warn';
    else if (st === 'unavailable') wash = 'bad';
    else if (st === 'ok') wash = 'ok';
    else if (st) wash = 'warn';

    let glanceLine = '';
    if (wash === 'warn' && st === 'notconfigured') {
        glanceLine = 'Signal · Not set yet · coming soon';
    } else if (wash === 'warn' && st === 'degraded' && msg.includes('channel')) {
        const m = String(signal?.message || '').match(/(\d+)\s+channel/);
        const n = m ? m[1] : '?';
        glanceLine = `Signal · Partial · ${n} channel(s) · coming soon`;
    } else if (wash === 'warn' && st === 'degraded') {
        const bit = msg ? msg.slice(0, 28) : 'coming soon';
        glanceLine = `Signal · Partial · ${bit}`;
    } else if (wash === 'bad') {
        const bit = msg ? msg.slice(0, 24) : 'check config';
        glanceLine = `Signal · Unavailable · ${bit}`;
    } else if (wash === 'warn' && msg) {
        glanceLine = `Signal · ${st} · ${msg.slice(0, 24)}`;
    } else if (wash === 'warn') {
        glanceLine = 'Signal · Not set yet · coming soon';
    }
    return { st, msg, wash, glanceLine };
}

/**
 * Signal Not set yet/Partial attention glance under Slack (feature_health parity).
 * Visible on every Agent Ops tab when Signal probe is not ok (REST API coming soon).
 */
function ensureOpsSignalAttentionGlance() {
    ensureOpsSlackAttentionGlance();
    const slackAtt = document.getElementById('ops-slack-attention-glance');
    const telegramAtt = document.getElementById('ops-telegram-attention-glance');
    const mastodonAtt = document.getElementById('ops-mastodon-attention-glance');
    const perplexityAtt = document.getElementById('ops-perplexity-attention-glance');
    const cursorAtt = document.getElementById('ops-cursor-attention-glance');
    const mcpAtt = document.getElementById('ops-mcp-attention-glance');
    const browserAtt = document.getElementById('ops-browser-attention-glance');
    const braveAtt = document.getElementById('ops-brave-attention-glance');
    const ollamaAtt = document.getElementById('ops-ollama-attention-glance');
    const redmineAtt = document.getElementById('ops-redmine-attention-glance');
    const discordAtt = document.getElementById('ops-discord-attention-glance');
    const digestAtt = document.getElementById('ops-digest-attention-glance');
    const runsAtt = document.getElementById('ops-runs-attention-glance');
    const refresh = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    const anchor =
        slackAtt ||
        telegramAtt ||
        mastodonAtt ||
        perplexityAtt ||
        cursorAtt ||
        mcpAtt ||
        browserAtt ||
        braveAtt ||
        ollamaAtt ||
        redmineAtt ||
        discordAtt ||
        digestAtt ||
        runsAtt ||
        refresh ||
        health;
    if (!anchor) return null;
    let glance = document.getElementById('ops-signal-attention-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'ops-signal-attention-glance';
        glance.className = 'ops-signal-attention-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="ops-signal-attention-glance-text"></span>';
        anchor.insertAdjacentElement('afterend', glance);
        wireOpsSignalAttentionGlanceClick(glance);
    } else if (slackAtt && glance.previousElementSibling !== slackAtt) {
        slackAtt.insertAdjacentElement('afterend', glance);
    } else if (!slackAtt && telegramAtt && glance.previousElementSibling !== telegramAtt) {
        telegramAtt.insertAdjacentElement('afterend', glance);
    }
    return glance;
}

function applyOpsSignalAttentionGlanceState() {
    const glance = ensureOpsSignalAttentionGlance();
    if (!glance) return;
    const text = document.getElementById('ops-signal-attention-glance-text');
    if (agentOpsCollapsed) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set', 'has-partial', 'has-not-wired');
        return;
    }
    const parsed = parseOpsSignalHealth(opsSignalHealthCache);
    if (parsed.wash === 'ok' || !parsed.glanceLine) {
        glance.hidden = true;
        glance.classList.remove('has-warn', 'has-bad', 'has-not-set', 'has-partial', 'has-not-wired');
        return;
    }
    const isPartial = parsed.glanceLine.includes('Partial');
    const isNotSetYet =
        parsed.glanceLine.includes('Not set yet') ||
        parsed.glanceLine.includes('Not wired') ||
        parsed.st === 'notconfigured';
    glance.hidden = false;
    glance.classList.toggle('has-not-wired', isNotSetYet && !isPartial);
    glance.classList.toggle('has-not-set', isNotSetYet && !isPartial);
    glance.classList.toggle('has-partial', isPartial);
    glance.classList.toggle(
        'has-warn',
        parsed.wash === 'warn' && !isNotSetYet && !isPartial
    );
    glance.classList.toggle('has-bad', parsed.wash === 'bad');
    if (text) text.textContent = parsed.glanceLine;
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    if (isNotSetYet) {
        glance.title = 'Signal alerts are not set up yet. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Signal alerts are not set up yet. Click to open Settings Credentials'
        );
    } else if (isPartial) {
        glance.title = 'Signal REST API is coming soon. Click to open Settings';
        glance.setAttribute(
            'aria-label',
            'Signal REST API is coming soon. Click to open Settings Credentials'
        );
    } else {
        glance.title = 'Signal probe failed. Click to check Settings';
        glance.setAttribute(
            'aria-label',
            'Signal probe failed. Click to open Settings Credentials'
        );
    }
}

function activateOpsSignalAttentionGlance() {
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    document.getElementById('settings-btn')?.click();
    requestAnimationFrame(() => {
        setTimeout(() => {
            const note =
                document.getElementById('signal-settings-note') ||
                document.getElementById('signal-setting');
            if (note && typeof note.scrollIntoView === 'function') {
                try {
                    note.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                } catch (_) {
                    /* ignore */
                }
            }
            if (note && typeof note.focus === 'function') {
                try {
                    if (!note.hasAttribute('tabindex')) note.tabIndex = -1;
                    note.focus();
                } catch (_) {
                    /* ignore */
                }
            }
        }, 80);
    });
}

function wireOpsSignalAttentionGlanceClick(glance) {
    if (!glance || glance.dataset.opsSignalAttentionWired === '1') return;
    glance.dataset.opsSignalAttentionWired = '1';
    const activate = () => activateOpsSignalAttentionGlance();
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

function runsRowMatchesLane(r, mode) {
    const lane = String(r?.lane || '').toLowerCase();
    const want = mode || opsRunsLaneFilter;
    if (want === 'instant') return lane === 'instant';
    if (want === 'lite') return lane === 'lite';
    if (want === 'direct') return lane === 'direct';
    if (want === 'slow') return runsRowIsSlow(r);
    if (want === 'fail') return runsRowIsFail(r);
    return true;
}

function runsRowMatchesFilter(haystack) {
    if (!opsRunsFilterQ) return true;
    return String(haystack || '').toLowerCase().includes(opsRunsFilterQ);
}

function ensureOpsAgentsFilter() {
    const panel = document.getElementById('ops-panel-agents');
    if (!panel) return;
    let input = document.getElementById('ops-agents-filter');
    if (!input) {
        const row = document.createElement('div');
        row.className = 'ops-filter-row';
        input = document.createElement('input');
        input.type = 'search';
        input.id = 'ops-agents-filter';
        input.className = 'ops-filter-input';
        input.placeholder = 'Filter agents by name, slug, model… (/ focus, Esc clears)';
        input.autocomplete = 'off';
        input.spellcheck = false;
        row.appendChild(input);
        ensureOpsFilterMatchChip(input);
        ensureOpsFilterClearBtn(input);
        const list = document.getElementById('ops-agents-list');
        if (list) panel.insertBefore(row, list);
        else panel.insertBefore(row, panel.firstChild);
        wireOpsFilterRowToolbarKeyboard(row);
    }
    ensureOpsAgentsEnabledChips();
    if (input.dataset.opsBound === '1') return;
    input.dataset.opsBound = '1';
    ensureOpsFilterMatchChip(input);
    ensureOpsFilterClearBtn(input);
    input.addEventListener('input', () => {
        opsAgentsFilterQ = (input.value || '').trim().toLowerCase();
        renderOpsAgents(opsAgentsCache);
    });
    bindOpsFilterEscape(input, () => {
        opsAgentsFilterQ = '';
        renderOpsAgents(opsAgentsCache);
    });
}

/** Flash Cleared on Agents enabled Clear (Sessions / Processes / Disk parity). */
function flashOpsAgentsEnabledFilterClearBtn(btn) {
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
        syncOpsAgentsEnabledFilterClearBtn();
    }, 1600);
}

/** Show Clear beside All·On·Off when On or Off is active. */
function syncOpsAgentsEnabledFilterClearBtn() {
    const btn = document.getElementById('ops-agents-enabled-filter-clear');
    if (!btn) return;
    if (btn._clearFlashTimer) return;
    const active = !!opsAgentsFilterAttentionLabel();
    btn.hidden = !active;
    if (!active) {
        btn.classList.remove('is-just-saved');
        btn.textContent = btn.dataset.idleLabel || 'Clear';
    }
}

function ensureOpsAgentsEnabledFilterClearBtn(wrap) {
    if (!wrap) return null;
    let btn = document.getElementById('ops-agents-enabled-filter-clear');
    if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'ops-agents-enabled-filter-clear';
        btn.className = 'ops-agents-enabled-filter-clear';
        btn.hidden = true;
        btn.dataset.idleLabel = 'Clear';
        btn.setAttribute('aria-label', 'Clear filter');
        btn.textContent = 'Clear';
        const hint = wrap.querySelector(
            ':scope > .toolbar-kb-hint, :scope > .filter-chip-kb-hint'
        );
        if (hint) wrap.insertBefore(btn, hint);
        else wrap.appendChild(btn);
    }
    btn.title = 'Clear filter. Show every agent (All)';
    return btn;
}

/** All · On · Off chips (Sessions / Monitors filter parity). */
function ensureOpsAgentsEnabledChips() {
    const panel = document.getElementById('ops-panel-agents');
    const filterRow = panel && panel.querySelector('.ops-filter-row');
    if (!panel || !filterRow) return;
    let wrap = document.getElementById('ops-agents-enabled-chips');
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'ops-agents-enabled-chips';
        wrap.className = 'ops-agents-enabled-chips';
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', 'Agent enabled filter');
        wrap.innerHTML =
            '<button type="button" class="ops-agents-enabled-chip is-active" data-ops-agents-enabled="all" aria-pressed="true" title="Show every agent">All</button>' +
            '<button type="button" class="ops-agents-enabled-chip" data-ops-agents-enabled="on" aria-pressed="false" title="Show enabled agents only">On <span class="ops-agents-enabled-count is-zero" data-ops-agents-enabled-count="on">None yet</span></button>' +
            '<button type="button" class="ops-agents-enabled-chip" data-ops-agents-enabled="off" aria-pressed="false" title="Show disabled agents only">Off <span class="ops-agents-enabled-count is-zero" data-ops-agents-enabled-count="off">None yet</span></button>';
        filterRow.insertAdjacentElement('afterend', wrap);
    }
    if (wrap.dataset.opsAgentsEnabledBound !== '1') {
        wrap.dataset.opsAgentsEnabledBound = '1';
        wrap.addEventListener('click', (e) => {
            const clearBtn =
                e.target &&
                e.target.closest &&
                e.target.closest(
                    '#ops-agents-enabled-filter-clear, .ops-agents-enabled-filter-clear'
                );
            if (clearBtn && wrap.contains(clearBtn)) {
                e.preventDefault();
                e.stopPropagation();
                setOpsAgentsEnabledFilter('all');
                flashOpsAgentsEnabledFilterClearBtn(clearBtn);
                return;
            }
            const btn =
                e.target && e.target.closest && e.target.closest('[data-ops-agents-enabled]');
            if (!btn || !wrap.contains(btn)) return;
            setOpsAgentsEnabledFilter(btn.getAttribute('data-ops-agents-enabled') || 'all');
        });
    }
    ensureOpsAgentsEnabledFilterClearBtn(wrap);
    syncOpsAgentsEnabledFilterClearBtn();
    if (typeof window.wireFilterChipToolbarKeyboard === 'function') {
        window.wireFilterChipToolbarKeyboard(wrap);
    }
    paintOpsAgentsEnabledChips();
}

function setOpsAgentsEnabledFilter(mode) {
    const next = mode === 'on' || mode === 'off' || mode === 'all' ? mode : 'all';
    opsAgentsEnabledFilter = next;
    paintOpsAgentsEnabledChips();
    renderOpsAgents(opsAgentsCache);
}

function paintOpsAgentsEnabledChips() {
    const wrap = document.getElementById('ops-agents-enabled-chips');
    if (!wrap) return;
    ensureOpsAgentsEnabledFilterClearBtn(wrap);
    const all = opsAgentsCache || [];
    const onN = all.filter((a) => a.enabled).length;
    const offN = all.length - onN;
    const onEl = wrap.querySelector('[data-ops-agents-enabled-count="on"]');
    const offEl = wrap.querySelector('[data-ops-agents-enabled-count="off"]');
    paintOpsKindCount(onEl, onN);
    paintOpsKindCount(offEl, offN);
    wrap.querySelectorAll('[data-ops-agents-enabled]').forEach((btn) => {
        const key = btn.getAttribute('data-ops-agents-enabled');
        const active = key === opsAgentsEnabledFilter;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        if (key === 'on') {
            btn.classList.toggle('has-hits', onN > 0);
        } else if (key === 'off') {
            btn.classList.toggle('has-hits', offN > 0);
        }
    });
    syncOpsAgentsEnabledFilterClearBtn();
    applyOpsAgentsFilterAttentionGlanceState();
}

/** Overview Agents open → On when any enabled, else Off when agents exist (Sessions Live/Files parity). */
function preferOpsAgentsEnabledFromOverview() {
    const rows = opsAgentsCache || [];
    if (!rows.length) {
        setOpsAgentsEnabledFilter('all');
        return;
    }
    const onN = rows.filter((a) => a.enabled).length;
    setOpsAgentsEnabledFilter(onN === 0 ? 'off' : 'on');
}

function agentsRowMatchesEnabled(a) {
    if (opsAgentsEnabledFilter === 'on') return !!a.enabled;
    if (opsAgentsEnabledFilter === 'off') return !a.enabled;
    return true;
}

function agentsRowMatchesFilter(haystack) {
    if (!opsAgentsFilterQ) return true;
    return String(haystack || '').toLowerCase().includes(opsAgentsFilterQ);
}

function ensureOpsSchedulesFilter() {
    const panel = document.getElementById('ops-panel-schedules');
    if (!panel) return;
    let input = document.getElementById('ops-schedules-filter');
    if (!input) {
        const row = document.createElement('div');
        row.className = 'ops-filter-row';
        input = document.createElement('input');
        input.type = 'search';
        input.id = 'ops-schedules-filter';
        input.className = 'ops-filter-input';
        input.placeholder = 'Filter schedules + deliveries… (/ focus, Esc clears)';
        input.autocomplete = 'off';
        input.spellcheck = false;
        row.appendChild(input);
        ensureOpsFilterMatchChip(input);
        ensureOpsFilterClearBtn(input);
        const list = document.getElementById('ops-schedules-list');
        const sub = panel.querySelector('.ops-subhead');
        if (sub) panel.insertBefore(row, sub);
        else if (list) panel.insertBefore(row, list);
        else panel.insertBefore(row, panel.firstChild);
        wireOpsFilterRowToolbarKeyboard(row);
    }
    ensureOpsSchedulesKindChips();
    if (input.dataset.opsBound === '1') return;
    input.dataset.opsBound = '1';
    ensureOpsFilterMatchChip(input);
    ensureOpsFilterClearBtn(input);
    input.addEventListener('input', () => {
        opsSchedulesFilterQ = (input.value || '').trim().toLowerCase();
        renderOpsSchedulesTab(opsSchedulesCache, opsDeliveriesCache);
    });
    bindOpsFilterEscape(input, () => {
        opsSchedulesFilterQ = '';
        renderOpsSchedulesTab(opsSchedulesCache, opsDeliveriesCache);
    });
}

/** Flash Cleared on Schedules kind Clear (Knowledge / Runs / Sessions parity). */
function flashOpsSchedulesKindFilterClearBtn(btn) {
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
        syncOpsSchedulesKindFilterClearBtn();
    }, 1600);
}

/** Show Clear beside All·Jobs·Deliveries when Jobs or Deliveries is active. */
function syncOpsSchedulesKindFilterClearBtn() {
    const btn = document.getElementById('ops-schedules-kind-filter-clear');
    if (!btn) return;
    if (btn._clearFlashTimer) return;
    const active = !!opsSchedulesFilterAttentionLabel();
    btn.hidden = !active;
    if (!active) {
        btn.classList.remove('is-just-saved');
        btn.textContent = btn.dataset.idleLabel || 'Clear';
    }
}

function ensureOpsSchedulesKindFilterClearBtn(wrap) {
    if (!wrap) return null;
    let btn = document.getElementById('ops-schedules-kind-filter-clear');
    if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'ops-schedules-kind-filter-clear';
        btn.className = 'ops-schedules-kind-filter-clear';
        btn.hidden = true;
        btn.dataset.idleLabel = 'Clear';
        btn.setAttribute('aria-label', 'Clear filter');
        btn.textContent = 'Clear';
        const hint = wrap.querySelector(
            ':scope > .toolbar-kb-hint, :scope > .filter-chip-kb-hint'
        );
        if (hint) wrap.insertBefore(btn, hint);
        else wrap.appendChild(btn);
    }
    btn.title = 'Clear filter. Show jobs and deliveries (All)';
    return btn;
}

/** All · Jobs · Deliveries chips (Sessions Live/Files parity). */
function ensureOpsSchedulesKindChips() {
    const panel = document.getElementById('ops-panel-schedules');
    const filterRow = panel && panel.querySelector('.ops-filter-row');
    if (!panel || !filterRow) return;
    let wrap = document.getElementById('ops-schedules-kind-chips');
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'ops-schedules-kind-chips';
        wrap.className = 'ops-schedules-kind-chips';
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', 'Schedule kind filter');
        wrap.innerHTML =
            '<button type="button" class="ops-schedules-kind-chip is-active" data-ops-schedules-kind="all" aria-pressed="true" title="Show active schedules and recent deliveries">All</button>' +
            '<button type="button" class="ops-schedules-kind-chip" data-ops-schedules-kind="jobs" aria-pressed="false" title="Show active schedules only">Jobs <span class="ops-schedules-kind-count is-zero" data-ops-schedules-kind-count="jobs">None yet</span></button>' +
            '<button type="button" class="ops-schedules-kind-chip" data-ops-schedules-kind="deliveries" aria-pressed="false" title="Show recent deliveries only">Deliveries <span class="ops-schedules-kind-count is-zero" data-ops-schedules-kind-count="deliveries">None yet</span></button>';
        filterRow.insertAdjacentElement('afterend', wrap);
    }
    if (wrap.dataset.opsSchedulesKindClearBound !== '1') {
        wrap.dataset.opsSchedulesKindClearBound = '1';
        wrap.addEventListener('click', (e) => {
            const clearBtn =
                e.target &&
                e.target.closest &&
                e.target.closest(
                    '#ops-schedules-kind-filter-clear, .ops-schedules-kind-filter-clear'
                );
            if (clearBtn && wrap.contains(clearBtn)) {
                e.preventDefault();
                e.stopPropagation();
                setOpsSchedulesKindFilter('all');
                flashOpsSchedulesKindFilterClearBtn(clearBtn);
                return;
            }
            const btn =
                e.target && e.target.closest && e.target.closest('[data-ops-schedules-kind]');
            if (!btn || !wrap.contains(btn)) return;
            setOpsSchedulesKindFilter(btn.getAttribute('data-ops-schedules-kind') || 'all');
        });
    }
    ensureOpsSchedulesKindFilterClearBtn(wrap);
    syncOpsSchedulesKindFilterClearBtn();
    if (typeof window.wireFilterChipToolbarKeyboard === 'function') {
        window.wireFilterChipToolbarKeyboard(wrap);
    }
    paintOpsSchedulesKindChips();
    applyOpsSchedulesKindVisibility();
}

function setOpsSchedulesKindFilter(mode) {
    const next =
        mode === 'jobs' || mode === 'deliveries' || mode === 'all' ? mode : 'all';
    opsSchedulesKindFilter = next;
    paintOpsSchedulesKindChips();
    applyOpsSchedulesKindVisibility();
    renderOpsSchedulesTab(opsSchedulesCache, opsDeliveriesCache);
}

function paintOpsSchedulesKindChips() {
    const wrap = document.getElementById('ops-schedules-kind-chips');
    if (!wrap) return;
    ensureOpsSchedulesKindFilterClearBtn(wrap);
    const jobsAll = opsSchedulesCache || [];
    const delAll = opsDeliveriesCache || [];
    const jobsEl = wrap.querySelector('[data-ops-schedules-kind-count="jobs"]');
    const delEl = wrap.querySelector('[data-ops-schedules-kind-count="deliveries"]');
    paintOpsKindCount(jobsEl, jobsAll.length);
    paintOpsKindCount(delEl, delAll.length);
    wrap.querySelectorAll('[data-ops-schedules-kind]').forEach((btn) => {
        const key = btn.getAttribute('data-ops-schedules-kind');
        const on = key === opsSchedulesKindFilter;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (key === 'jobs') {
            btn.classList.toggle('has-hits', jobsAll.length > 0);
        } else if (key === 'deliveries') {
            btn.classList.toggle('has-hits', delAll.length > 0);
        }
    });
    syncOpsSchedulesKindFilterClearBtn();
    applyOpsSchedulesFilterAttentionGlanceState();
}

/** Hide Jobs or Deliveries blocks when a kind chip narrows the Schedules tab. */
function applyOpsSchedulesKindVisibility() {
    const jobList = document.getElementById('ops-schedules-list');
    const delList = document.getElementById('ops-deliveries-list');
    if (!jobList || !delList) return;
    const jobHead = jobList.previousElementSibling;
    const delHead = delList.previousElementSibling;
    const showJobs = opsSchedulesKindFilter === 'all' || opsSchedulesKindFilter === 'jobs';
    const showDel = opsSchedulesKindFilter === 'all' || opsSchedulesKindFilter === 'deliveries';
    if (jobHead && jobHead.classList && jobHead.classList.contains('ops-subhead')) {
        jobHead.hidden = !showJobs;
    }
    jobList.hidden = !showJobs;
    if (delHead && delHead.classList && delHead.classList.contains('ops-subhead')) {
        delHead.hidden = !showDel;
    }
    delList.hidden = !showDel;
}

/** Overview Schedules open → Jobs when any else Deliveries (Sessions Live/Files parity). */
function preferOpsSchedulesKindFromOverview() {
    const jobs = opsSchedulesCache || [];
    const dels = opsDeliveriesCache || [];
    if (jobs.length) {
        setOpsSchedulesKindFilter('jobs');
        return;
    }
    if (dels.length) {
        setOpsSchedulesKindFilter('deliveries');
        return;
    }
    setOpsSchedulesKindFilter('all');
}

function schedulesRowMatchesFilter(haystack) {
    if (!opsSchedulesFilterQ) return true;
    return String(haystack || '').toLowerCase().includes(opsSchedulesFilterQ);
}

/** Combined live + files match count for the shared Sessions filter chip. */
function paintOpsSessionFilterFromCaches() {
    ensureOpsSessionKindChips();
    const liveAll = opsLiveCache || [];
    const liveShown = liveAll.filter((r) =>
        sessionRowMatchesFilter(
            `${r.source} ${r.session_id} ${r.preview || ''} ${r.last_activity || ''}`
        )
    ).length;
    const filesAll = opsSessionFilesCache || [];
    const filesShown = filesAll.filter((f) =>
        sessionRowMatchesFilter(
            `${f.slug || ''} ${f.name || ''} ${f.source_hint || ''} ${f.preview || ''}`
        )
    ).length;
    let total = liveAll.length + filesAll.length;
    let shown = liveShown + filesShown;
    if (opsSessionKindFilter === 'live') {
        total = liveAll.length;
        shown = liveShown;
    } else if (opsSessionKindFilter === 'files') {
        total = filesAll.length;
        shown = filesShown;
    }
    paintOpsFilterMatch(
        'ops-session-filter',
        total,
        shown,
        opsSessionFilterQ
    );
    paintOpsSessionKindChips();
    applyOpsSessionKindVisibility();
}

function agentOpsWorkPaused() {
    try {
        if (typeof window.__macStatsWindowWorkPaused === 'function') {
            return !!window.__macStatsWindowWorkPaused();
        }
    } catch (_) {
        /* ignore */
    }
    return !!document.hidden;
}

function startAgentOpsAutoRefresh() {
    if (agentOpsInterval) return;
    agentOpsInterval = setInterval(() => {
        // macOS often keeps visibilityState=visible when another app is frontmost (#14).
        if (agentOpsWorkPaused() || agentOpsCollapsed || opsRefreshInFlight) return;
        refreshAgentOps();
    }, OPS_REFRESH_INTERVAL);
}

function stopAgentOpsAutoRefresh() {
    if (agentOpsInterval) {
        clearInterval(agentOpsInterval);
        agentOpsInterval = null;
    }
}

function stopOpsUpdatedAgoTimer() {
    if (opsUpdatedAgoTimer) {
        clearInterval(opsUpdatedAgoTimer);
        opsUpdatedAgoTimer = null;
    }
}

window.__macStatsPauseAgentOpsPolls = function () {
    stopAgentOpsAutoRefresh();
    stopOpsGlancePoll();
    stopOpsUpdatedAgoTimer();
    // Drop pending init idle so blur does not still wire Agent Ops DOM (#14).
    if (typeof window.__macStatsCancelAgentOpsInit === 'function') {
      window.__macStatsCancelAgentOpsInit();
    }
  };

window.__macStatsResumeAgentOpsPolls = function () {
    if (agentOpsWorkPaused()) return;
    // Collapsed Agent Ops is display:none (icon pane). Glance IPC only woke
    // Tauri while nothing was on screen (#14). Poll only when the pane is open.
    if (!agentOpsCollapsed) {
        startAgentOpsAutoRefresh();
    }
    if (opsLastRefreshMs) {
        paintOpsUpdatedAgo();
        if (!opsUpdatedAgoTimer) {
            opsUpdatedAgoTimer = setInterval(() => {
                if (agentOpsWorkPaused() || !opsLastRefreshMs) return;
                paintOpsUpdatedAgo();
            }, 3_600_000);
        }
    }
};

/** Parse Discord gateway insight string (health card + collapsed glance). */
function parseOpsDiscordGateway(dgRaw) {
    const dg = String(dgRaw || '').trim();
    const readyMatch = dg.match(/last Ready\s+([^·]+)/i);
    const discMatch = dg.match(/disconnect×(\d+)/i);
    const resumeMatch = dg.match(/resume×(\d+)/i);
    const stageMatch = dg.match(/stage=([^\s·]+)/i);
    const lastDiscMatch = dg.match(/last disc\s+([^·]+)/i);
    const lastResumeMatch = dg.match(/last resume\s+([^·]+)/i);
    const lastReconnectMatch = dg.match(/last reconnect\s+(\d+)\s*s/i);
    const discN = discMatch ? Number(discMatch[1]) : 0;
    const resumeN = resumeMatch ? Number(resumeMatch[1]) : 0;
    const stage = (stageMatch ? stageMatch[1] : '').trim();
    const lastDisc = lastDiscMatch ? lastDiscMatch[1].trim() : '';
    const lastResume = lastResumeMatch ? lastResumeMatch[1].trim() : '';
    const lastReconnect = lastReconnectMatch ? `${lastReconnectMatch[1]}s` : '';
    // Empty Discord: match health strip "None yet" (bare Unknown / em dash reads cold).
    let healthText = readyMatch ? readyMatch[1].trim() : dg ? 'see Runs' : 'None yet';
    if (discN > 0) {
        healthText = lastDisc
            ? `${healthText} · disc×${discN} (${lastDisc})`
            : `${healthText} · disc×${discN}`;
    }
    if (resumeN > 0) {
        healthText = lastResume
            ? `${healthText} · res×${resumeN} (${lastResume})`
            : `${healthText} · res×${resumeN}`;
    }
    if (lastReconnect) {
        healthText = `${healthText} · reconnect ${lastReconnect}`;
    }
    const stageLower = stage.toLowerCase();
    let wash = 'empty';
    if (!dg || healthText === 'None yet') {
        wash = 'empty';
    } else if (stageLower === 'disconnected') {
        wash = 'offline';
    } else if (discN > 0 || resumeN > 0 || stageLower === 'resuming') {
        wash = 'warn';
    } else if (stageLower === 'connected' || readyMatch) {
        wash = 'ready';
    }
    let glanceLine = 'Discord · None yet';
    if (wash === 'offline') {
        glanceLine = lastDisc
            ? `Discord · Offline · last disc ${lastDisc}`
            : 'Discord · Offline';
        if (lastReconnect) {
            glanceLine = `${glanceLine} · reconnect ${lastReconnect}`;
        }
    } else if (readyMatch) {
        const age = readyMatch[1].trim();
        glanceLine =
            discN > 0
                ? lastDisc
                    ? `Discord · Ready · ${age} · disc×${discN} · ${lastDisc}`
                    : `Discord · Ready · ${age} · disc×${discN}`
                : `Discord · Ready · ${age}`;
        if (wash === 'warn' && discN <= 0 && resumeN > 0) {
            glanceLine = lastResume
                ? `Discord · Resuming · ${age} · ${lastResume}`
                : `Discord · Resuming · ${age}`;
        }
        if (lastReconnect) {
            glanceLine = `${glanceLine} · reconnect ${lastReconnect}`;
        }
    } else if (dg) {
        glanceLine = `Discord · ${healthText}`;
    }
    return {
        dg,
        healthText,
        wash,
        glanceLine,
        stage,
        discN,
        resumeN,
        readyMatch,
        lastDisc,
        lastResume,
        lastReconnect,
    };
}

/** Collapsed-section glance under Agent Ops header (Discord Ready / Monitors parity). */
function ensureOpsCollapsedGlance() {
    const header = document.getElementById('agent-ops-header');
    if (!header) return null;
    let glance = document.getElementById('agent-ops-collapsed-glance');
    if (!glance) {
        glance = document.createElement('div');
        glance.id = 'agent-ops-collapsed-glance';
        glance.className = 'agent-ops-collapsed-glance';
        glance.hidden = true;
        glance.innerHTML = '<span id="agent-ops-collapsed-glance-text"></span>';
        header.insertAdjacentElement('afterend', glance);
        wireOpsCollapsedGlanceClick(glance);
    }
    return glance;
}

function syncOpsCollapsedGlance() {
    const glance = ensureOpsCollapsedGlance();
    if (!glance) return;
    const glanceText = document.getElementById('agent-ops-collapsed-glance-text');
    if (!agentOpsCollapsed) {
        glance.hidden = true;
        return;
    }
    const parsed = parseOpsDiscordGateway(opsRunsInsightsCache?.discord_gateway);
    glance.hidden = false;
    if (glanceText) glanceText.textContent = parsed.glanceLine;
    glance.classList.toggle('is-ready', parsed.wash === 'ready');
    glance.classList.toggle('is-warn', parsed.wash === 'warn');
    glance.classList.toggle('is-offline', parsed.wash === 'offline');
    glance.classList.toggle('is-empty', parsed.wash === 'empty');
    glance.setAttribute('role', 'button');
    glance.tabIndex = 0;
    const chainHint = ' · ↑ → Agent Ops icon · ↓ → footer';
    const chainAria = ' · ↑ Agent Ops icon · ↓ footer';
    if (parsed.wash === 'offline') {
        glance.title = `Open Agent Ops. Discord is offline${chainHint}`;
        glance.setAttribute(
            'aria-label',
            `${parsed.glanceLine}. Click to expand and preview gateway${chainAria}`
        );
    } else if (parsed.wash === 'warn') {
        glance.title = `Open Agent Ops. Discord reconnect noise${chainHint}`;
        glance.setAttribute(
            'aria-label',
            `${parsed.glanceLine}. Click to expand and preview gateway${chainAria}`
        );
    } else if (parsed.wash === 'ready') {
        glance.title = `Show Agent Ops Discord gateway${chainHint}`;
        glance.setAttribute(
            'aria-label',
            `${parsed.glanceLine}. Click to expand and preview${chainAria}`
        );
    } else {
        glance.title = `Show Agent Ops${chainHint}`;
        glance.setAttribute(
            'aria-label',
            `${parsed.glanceLine}. Click to expand Agent Ops${chainAria}`
        );
    }
}

function activateOpsCollapsedGlance() {
    const gw = String(opsRunsInsightsCache?.discord_gateway || '').trim();
    if (gw && openOpsDiscordGatewayPreviewNavigate(gw)) {
        syncOpsCollapsedGlance();
        return;
    }
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    selectOpsTab('runs');
    syncOpsCollapsedGlance();
}

function wireOpsCollapsedGlanceClick(glance) {
    if (!glance || glance.dataset.opsCollapsedGlanceWired === '1') return;
    glance.dataset.opsCollapsedGlanceWired = '1';
    const activate = () => {
        activateOpsCollapsedGlance();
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
            if (tryChainOpsGlanceToIconLine()) {
                e.preventDefault();
                e.stopPropagation();
            }
            return;
        }
        if (e.key === 'ArrowDown' || e.key === 'j') {
            if (tryChainOpsGlanceToFooter()) {
                e.preventDefault();
                e.stopPropagation();
            }
        }
    });
}

/** Agent Ops Discord glance visible (keep-header collapse; content hidden). */
function isOpsCollapsedGlanceVisible() {
    if (!agentOpsCollapsed) return false;
    const glance = document.getElementById('agent-ops-collapsed-glance');
    return !!(
        glance &&
        !glance.hidden &&
        glance.tabIndex >= 0 &&
        (glance.getClientRects().length > 0 || glance.offsetParent !== null)
    );
}

function focusOpsCollapsedGlance() {
    if (!isOpsCollapsedGlanceVisible()) return false;
    const glance = document.getElementById('agent-ops-collapsed-glance');
    glance.focus();
    return true;
}

/** Agent Ops collapsed glance ↑ → icon-line Agent Ops icon. */
function tryChainOpsGlanceToIconLine() {
    const icon = document.getElementById('icon-agent-ops');
    if (!icon || icon.hidden) return false;
    if (typeof window.refreshIconLineRovingTabindex === 'function') {
        window.refreshIconLineRovingTabindex(icon);
    }
    icon.focus();
    return true;
}

/** Agent Ops collapsed glance ↓ → footer toolbar. */
function tryChainOpsGlanceToFooter() {
    if (typeof window.tryChainFilterChipToFooterFirst === 'function') {
        return window.tryChainFilterChipToFooterFirst();
    }
    return false;
}

function stopOpsGlancePoll() {
    if (agentOpsGlanceInterval) {
        clearInterval(agentOpsGlanceInterval);
        agentOpsGlanceInterval = null;
    }
}

async function pollOpsCollapsedGlance() {
    if (!agentOpsCollapsed) return;
    // Auto glance while parked: skip IPC (#14).
    if (agentOpsWorkPaused()) return;
    try {
        const insights = await invoke('get_runs_insights', { limit: 8 });
        // Alt-tab during glance IPC: drop DOM sync (#14).
        if (agentOpsWorkPaused()) return;
        if (insights && typeof insights === 'object') {
            opsRunsInsightsCache = {
                ...(opsRunsInsightsCache || {}),
                ...insights,
            };
        }
        syncOpsCollapsedGlance();
    } catch (_) {
        /* glance poll is best-effort */
        if (agentOpsWorkPaused()) return;
        syncOpsCollapsedGlance();
    }
}

function startOpsGlancePoll() {
    stopOpsGlancePoll();
    ensureOpsCollapsedGlance();
    void pollOpsCollapsedGlance();
    agentOpsGlanceInterval = setInterval(() => {
        if (agentOpsWorkPaused()) return;
        if (!agentOpsCollapsed) {
            stopOpsGlancePoll();
            return;
        }
        void pollOpsCollapsedGlance();
    }, OPS_GLANCE_POLL_INTERVAL);
}

function setOpsDigestRefreshBusy(busy) {
    const btn = document.getElementById('ops-digest-refresh-btn');
    if (!btn) return;
    if (opsDigestRefreshFlashTimer) {
        clearTimeout(opsDigestRefreshFlashTimer);
        opsDigestRefreshFlashTimer = null;
    }
    btn.classList.remove('is-just-saved');
    if (!btn.dataset.idleLabel) {
        btn.dataset.idleLabel = btn.textContent || 'Refresh digest';
    }
    if (busy) {
        btn.disabled = true;
        btn.textContent = 'Refreshing…';
        btn.title = 'Digest refresh in progress';
    } else {
        btn.disabled = false;
        btn.textContent = btn.dataset.idleLabel || 'Refresh digest';
        btn.title = 'Refresh agent digest';
    }
}

function flashOpsDigestRefreshed() {
    const btn = document.getElementById('ops-digest-refresh-btn');
    if (!btn) return;
    if (opsDigestRefreshFlashTimer) {
        clearTimeout(opsDigestRefreshFlashTimer);
        opsDigestRefreshFlashTimer = null;
    }
    const idle = btn.dataset.idleLabel || 'Refresh digest';
    btn.disabled = false;
    btn.classList.add('is-just-saved');
    btn.textContent = 'Refreshed';
    btn.title = 'Digest refresh complete';
    opsDigestRefreshFlashTimer = setTimeout(() => {
        btn.classList.remove('is-just-saved');
        btn.textContent = idle;
        btn.title = 'Refresh agent digest';
        opsDigestRefreshFlashTimer = null;
    }, 1600);
}

async function refreshOpsDigest() {
    if (opsDigestRefreshInFlight) return;
    // Parked: do not start digest IPC / busy chrome (#14).
    if (agentOpsWorkPaused()) return;
    opsDigestRefreshInFlight = true;
    const digestEl = document.getElementById('ops-health-digest');
    setOpsDigestRefreshBusy(true);
    let ok = false;
    try {
        const msg = await invoke('refresh_agent_digest');
        // Alt-tab during digest refresh: drop digest DOM + fan-out (#14).
        if (agentOpsWorkPaused()) return;
        if (digestEl) digestEl.textContent = String(msg).slice(0, 80);
        // User clicked Refresh digest — finish Ops fan-out like manual Refresh (#14).
        await refreshAgentOps({ userTriggered: true });
        if (agentOpsWorkPaused()) return;
        ok = true;
    } catch (err) {
        console.warn('[Agent Ops] digest refresh', err);
        if (agentOpsWorkPaused()) return;
        if (digestEl) digestEl.textContent = `Refresh failed`;
    } finally {
        opsDigestRefreshInFlight = false;
        // Always clear busy so the button does not stick on "Refreshing…".
        // Skip the success flash while parked (extra paint) (#14).
        setOpsDigestRefreshBusy(false);
        if (ok && !agentOpsWorkPaused()) flashOpsDigestRefreshed();
    }
}

function fmtBytes(n) {
    const v = Number(n);
    // Empty size: match health strip "None yet" (bare Unknown reads cold).
    if (!Number.isFinite(v) || v < 0) return 'None yet';
    if (v < 1024) return `${Math.round(v)} B`;
    if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
    return `${(v / (1024 * 1024)).toFixed(1)} MB`;
}

/** Empty count label (msgs / lines): match size "None yet". */
function fmtCountLabel(n, unit) {
    const v = Number(n);
    if (!Number.isFinite(v) || v < 0) return `None yet · ${unit}`;
    return `${Math.floor(v)} ${unit}`;
}

/** Empty row preview snippet: match schedule task "None yet" (omit left a thinner meta). */
function fmtPreviewSnippet(preview) {
    const t = String(preview || '').trim();
    return t || 'None yet';
}

/** Hermes `/insights` tool share — `name×N (P%)` of all tool calls. */
function formatToolShare(name, count, total) {
    const n = Number(count) || 0;
    const t = Number(total) || 0;
    const pct = t > 0 ? (n * 100) / t : 0;
    return `${name}×${n} (${pct.toFixed(1)}%)`;
}

/** Hermes overview leftover — total tool calls (sum of runs.jsonl `tool_steps`). */
function formatToolCallsInsightsLine(insights) {
    const n = Number(insights?.total_tool_calls) || 0;
    if (n <= 0) return 'none yet';
    return String(n);
}

/** Hermes overview leftover — pre-routed share · avg tool steps · verify pass. */
function formatRoutingInsightsLine(insights) {
    const turns = Math.max(1, Number(insights?.turns) || 0);
    const pre = Number(insights?.pre_routed_count) || 0;
    const pct = (pre * 100) / turns;
    const avg = Number(insights?.avg_tool_steps);
    const avgBit = Number.isFinite(avg) ? avg.toFixed(1) : '0.0';
    let line = `pre-routed ${pre} (${pct.toFixed(1)}%) · avg tools ${avgBit}`;
    const scored = Number(insights?.verify_scored) || 0;
    const passed = Number(insights?.verify_pass_count) || 0;
    if (scored > 0) line += ` · verify ${passed}/${scored}`;
    return line;
}

/** Hermes Notable leftover — Most tool calls turn (steps · lane · wall · preview). */
function formatNotableInsightsLine(insights) {
    const steps = Number(insights?.most_tools_steps) || 0;
    if (steps <= 0) return 'no tools yet';
    const wallMs = Number(insights?.most_tools_wall_ms) || 0;
    const wall = wallMs >= 1000 ? `${(wallMs / 1000).toFixed(1)}s` : `${Math.round(wallMs)} ms`;
    const lane = String(insights?.most_tools_lane || '').trim() || '?';
    const preview = String(insights?.most_tools_preview || '').trim() || '(empty)';
    return `most tools ${steps} · ${lane} · ${wall} · ${preview}`;
}

/** Compact wall for Longest glance (`45ms` / `3.2s` / `12m` / `2h`). */
function formatWallDurationMs(ms) {
    const n = Number(ms) || 0;
    if (n < 1000) return `${Math.round(n)}ms`;
    if (n < 60_000) {
        const secs = n / 1000;
        return secs >= 10 ? `${Math.round(secs)}s` : `${secs.toFixed(1)}s`;
    }
    if (n < 3_600_000) return `${Math.max(1, Math.floor(n / 60_000))}m`;
    return `${Math.round((n + 1_800_000) / 3_600_000)}h`;
}

/** Hermes Notable leftover — Longest session → longest turn by wall_ms. */
function formatLongestInsightsLine(insights) {
    const wallMs = Number(insights?.longest_wall_ms) || 0;
    if (wallMs <= 0) return 'no time yet';
    const lane = String(insights?.longest_wall_lane || '').trim() || '?';
    const preview = String(insights?.longest_wall_preview || '').trim() || '(empty)';
    return `${formatWallDurationMs(wallMs)} · ${lane} · ${preview}`;
}

/** Hermes Notable leftover — Most messages → most reply_chars turn. */
function formatMostReplyInsightsLine(insights) {
    const chars = Number(insights?.most_reply_chars) || 0;
    if (chars <= 0) return 'no replies yet';
    const lane = String(insights?.most_reply_lane || '').trim() || '?';
    const preview = String(insights?.most_reply_preview || '').trim() || '(empty)';
    const wallMs = Number(insights?.most_reply_wall_ms) || 0;
    const wallBit = wallMs > 0 ? ` · ${formatWallDurationMs(wallMs)}` : '';
    return `${chars} chars · ${lane}${wallBit} · ${preview}`;
}

/** CapEx leftover — skipped_*_llm shares (plan · verify · criteria · topic). */
function formatLlmSkipsInsightsLine(insights) {
    const turns = Math.max(1, Number(insights?.turns) || 0);
    const bit = (label, n) => {
        const count = Number(n) || 0;
        const pct = Math.round((count * 100) / turns);
        return `${label} ${count} (${pct}%)`;
    };
    return [
        bit('plan', insights?.skipped_plan_count),
        bit('verify', insights?.skipped_verify_count),
        bit('criteria', insights?.skipped_criteria_count),
        bit('topic', insights?.skipped_topic_count),
    ].join(' · ');
}

/** Hermes overview leftover — reply size from runs.jsonl `reply_chars`. */
function formatRepliesInsightsLine(insights) {
    const mean = Number(insights?.reply_chars_mean) || 0;
    const p50 = Number(insights?.reply_chars_p50) || 0;
    const max = Number(insights?.reply_chars_max) || 0;
    if (mean <= 0 && max <= 0) return 'no replies yet';
    return `mean ${mean} · p50 ${p50} · max ${max}`;
}

/** Hermes Period leftover — first → last local day from runs.jsonl `ts`. */
function formatPeriodInsightsLine(insights) {
    const start = String(insights?.period_start || '').trim();
    const end = String(insights?.period_end || '').trim();
    if (!start || !end) return 'no dates yet';
    if (start === end) return start;
    return `${start} — ${end}`;
}

/** Hermes Platforms leftover — distinct Discord channel_id + busiest share. */
function formatChannelsInsightsLine(insights) {
    const n = Number(insights?.channel_count) || 0;
    if (n <= 0) return 'no channels yet';
    const ch = String(insights?.busiest_channel || '').trim();
    const chN = Number(insights?.busiest_channel_count) || 0;
    const turns = Math.max(1, Number(insights?.turns) || 0);
    if (ch && chN > 0) {
        const pct = Math.round((chN * 100) / turns);
        return `Channels: ${n} · busiest ${ch}×${chN} (${pct}%)`;
    }
    return `Channels: ${n}`;
}

/** Notable / Longest / Most reply → run preview shape (Slowest / Latency parity). */
function formatOpsInsightTurnAsSummary(opts) {
    const preview = String(opts?.preview || '').trim() || 'None yet';
    const wall = Number(opts?.wall_ms);
    return {
        ts: String(opts?.ts || '').trim(),
        lane: String(opts?.lane || '').trim() || 'None yet',
        wall_ms: Number.isFinite(wall) ? wall : 0,
        tools: Array.isArray(opts?.tools) ? opts.tools : [],
        question_preview: preview,
        ok: opts?.ok !== false,
        request_id: String(opts?.request_id || '').trim(),
    };
}

/** Compact wall duration for Active time / avg turn (`450ms` / `3.2s` / `12m` / `2h`). */
function formatWallDurationMs(ms) {
    const n = Math.max(0, Math.floor(Number(ms) || 0));
    if (n < 1000) return `${n}ms`;
    if (n < 60_000) {
        const secs = n / 1000;
        return secs >= 10 ? `${Math.round(secs)}s` : `${secs.toFixed(1)}s`;
    }
    if (n < 3_600_000) return `${Math.max(1, Math.floor(n / 60_000))}m`;
    return `${Math.round((n + 1_800_000) / 3_600_000)}h`;
}

/** Hermes Active time leftover — sum + mean of runs.jsonl `wall_ms`. */
function formatActiveTimeInsightsLine(insights) {
    const active = Number(insights?.active_wall_ms) || 0;
    const avg = Number(insights?.avg_wall_ms) || 0;
    if (active <= 0) return 'no time yet';
    return `Active: ${formatWallDurationMs(active)} · avg turn ${formatWallDurationMs(avg)}`;
}

function fmtAge(ms) {
    // Empty age: match health strip "None yet" (bare Unknown reads cold).
    if (!ms) return 'None yet';
    const age = Date.now() - ms;
    if (age < 60_000) return 'just now';
    if (age < 3600_000) return `${Math.floor(age / 60_000)}m ago`;
    if (age < 86400_000) return `${Math.floor(age / 3600_000)}h ago`;
    return `${Math.floor(age / 86400_000)}d ago`;
}

/** Live session `last_activity` (RFC3339) → relative age (saved files already use fmtAge(modified_ms)). */
function fmtActivityIsoAge(iso) {
    const raw = String(iso || '').trim();
    if (!raw) return 'None yet';
    const t = Date.parse(raw);
    if (Number.isNaN(t)) return raw;
    return fmtAge(t);
}

function fmtUptimeSecs(secs) {
    const s = Math.max(0, Math.floor(Number(secs) || 0));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    const rm = m % 60;
    if (h < 48) return rm ? `${h}h ${rm}m` : `${h}h`;
    return `${Math.floor(h / 24)}d`;
}

function fmtProcessUptime(secs) {
    const s = Number(secs) || 0;
    // Empty uptime: match Digest empty age "None yet" (omit left a thinner Version line).
    if (s <= 0) return ' · None yet';
    return ` · ${fmtUptimeSecs(s)}`;
}

function fmtScheduleEta(sched) {
    // Unloaded schedule: match health strip "None yet" (bare Unknown reads cold).
    if (!sched || sched.totalEntries == null) return 'None yet';
    // Empty Next schedule: match overview head "None yet" (raw "None" reads like an error).
    if (sched.totalEntries === 0) return 'None yet';
    if (sched.secondsUntilNextFire == null) return `${sched.totalEntries} jobs`;
    const secs = Number(sched.secondsUntilNextFire);
    const when =
        secs < 3600
            ? `${Math.max(1, Math.round(secs / 60))}m`
            : `${Math.round(secs / 3600)}h`;
    // Empty next-task preview: match Live/Sessions "None yet" (omit left a thinner ETA).
    const preview = fmtPreviewSnippet(
        sched.nextTaskPreview ? String(sched.nextTaskPreview).slice(0, 32) : ''
    );
    return `${when} · ${preview}`;
}

function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

/** OpenClaw session keyed-queue bit for titles (busy N/M · wait W · or queue clear). */
function formatOpsSessionQueueBit(pressure) {
    const sq = pressure?.sessionKeyedQueue || pressure?.session_keyed_queue || null;
    if (!sq) return '';
    const busy = Number(sq.busySessionKeys ?? sq.busy_session_keys) || 0;
    const tracked = Number(sq.trackedSessionKeys ?? sq.tracked_session_keys) || 0;
    const wait = Number(sq.waitingSessionRefs ?? sq.waiting_session_refs) || 0;
    if (busy <= 0) {
        return tracked > 0 ? `queue clear · tracked ${tracked}` : 'queue clear';
    }
    const waitBit = wait > 0 ? ` · wait ${wait}` : '';
    return `sess busy ${busy}/${tracked || busy}${waitBit}`;
}

function renderOpsHealth({ version, insights, sched, deliveries, agents, live, redmine, ollama, brave, browser, mcp, cursor, perplexity, mastodon, telegram, slack, signal, sessionFiles, pressure }) {
    const enabled = (agents || []).filter((a) => a.enabled).length;
    const sessionN = (sessionFiles || []).length;
    setText(
        'ops-health-version',
        // Unloaded version: match health strip "None yet" (bare Unknown reads cold).
        version ? `v${version}${fmtProcessUptime(insights?.process_uptime_secs)}` : 'None yet'
    );
    const agentsHint = document.getElementById('ops-health-version');
    if (agentsHint) {
        if (version) {
            const sessLabel =
                sessionN >= 40 ? `${sessionN}+ session files` : `${sessionN} session file${sessionN === 1 ? '' : 's'}`;
            const up = Number(insights?.process_uptime_secs) || 0;
            const upBit = up > 0 ? ` · up ${fmtUptimeSecs(up)}` : '';
            const queueBit = formatOpsSessionQueueBit(pressure);
            const queueTitle = queueBit ? ` · ${queueBit}` : '';
            agentsHint.title = `${enabled}/${(agents || []).length} agents · ${(live || []).length} live · ${sessLabel}${upBit}${queueTitle}`;
        }
        const card = agentsHint.closest('.ops-health-card');
        if (card) {
            card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
            if (!version) {
                card.classList.add('ops-health-bad');
            } else if (enabled === 0 || sessionN >= 40) {
                card.classList.add('ops-health-warn');
            } else {
                card.classList.add('ops-health-ok');
            }
        }
    }
    wireOpsHealthCardNavigation();

    const parsedDiscord = parseOpsDiscordGateway(insights?.discord_gateway);
    setText('ops-health-discord', parsedDiscord.healthText);
    const discordEl = document.getElementById('ops-health-discord');
    if (discordEl) {
        discordEl.title = parsedDiscord.dg || '';
        const card = discordEl.closest('.ops-health-card');
        if (card) {
            card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
            if (parsedDiscord.wash === 'offline') {
                card.classList.add('ops-health-bad');
            } else if (parsedDiscord.wash === 'warn') {
                card.classList.add('ops-health-warn');
            } else if (parsedDiscord.wash === 'ready') {
                card.classList.add('ops-health-ok');
            }
        }
    }
    if (insights?.discord_gateway != null) {
        opsRunsInsightsCache = {
            ...(opsRunsInsightsCache || {}),
            discord_gateway: insights.discord_gateway,
        };
    }
    syncOpsCollapsedGlance();

        if (redmine) {
        const st = String(redmine.status || '').toLowerCase();
        const msg = String(redmine.message || '').trim();
        // Unloaded / empty Redmine: match health strip "None yet" (bare Unknown reads cold).
        let text = 'None yet';
        if (st === 'ok') text = msg || 'Ok';
        else if (st === 'notconfigured') text = 'Not configured';
        else if (st) text = msg ? `${st}: ${msg}`.slice(0, 36) : st;
        setText('ops-health-redmine', text);
        const el = document.getElementById('ops-health-redmine');
        if (el) {
            el.title = msg || st || '';
            const card = el.closest('.ops-health-card');
            if (card) {
                card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
                if (st === 'ok') card.classList.add('ops-health-ok');
                else if (st === 'notconfigured' || st === 'degraded') card.classList.add('ops-health-warn');
                else if (st === 'unavailable') card.classList.add('ops-health-bad');
            }
        }
        if (typeof syncOpsIconHealth === 'function') syncOpsIconHealth(redmine);
        opsRedmineHealthCache = redmine;
    } else {
        opsRedmineHealthCache = null;
        setText('ops-health-redmine', 'None yet');
        const el = document.getElementById('ops-health-redmine');
        if (el) {
            el.title = '';
            const card = el.closest('.ops-health-card');
            if (card) {
                card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
            }
        }
    }
    applyOpsRedmineAttentionGlanceState();
    if (ollama) {
        opsOllamaHealthCache = ollama;
    } else {
        opsOllamaHealthCache = null;
    }
    applyOpsOllamaAttentionGlanceState();
    if (brave) {
        opsBraveHealthCache = brave;
    } else {
        opsBraveHealthCache = null;
    }
    applyOpsBraveAttentionGlanceState();
    if (browser) {
        opsBrowserHealthCache = browser;
    } else {
        opsBrowserHealthCache = null;
    }
    applyOpsBrowserAttentionGlanceState();
    if (mcp) {
        opsMcpHealthCache = mcp;
    } else {
        opsMcpHealthCache = null;
    }
    applyOpsMcpAttentionGlanceState();
    if (cursor) {
        opsCursorHealthCache = cursor;
    } else {
        opsCursorHealthCache = null;
    }
    applyOpsCursorAttentionGlanceState();
    if (perplexity) {
        opsPerplexityHealthCache = perplexity;
    } else {
        opsPerplexityHealthCache = null;
    }
    applyOpsPerplexityAttentionGlanceState();
    if (mastodon) {
        opsMastodonHealthCache = mastodon;
    } else {
        opsMastodonHealthCache = null;
    }
    applyOpsMastodonAttentionGlanceState();
    if (telegram) {
        opsTelegramHealthCache = telegram;
    } else {
        opsTelegramHealthCache = null;
    }
    applyOpsTelegramAttentionGlanceState();
    if (slack) {
        opsSlackHealthCache = slack;
    } else {
        opsSlackHealthCache = null;
    }
    applyOpsSlackAttentionGlanceState();
    if (signal) {
        opsSignalHealthCache = signal;
    } else {
        opsSignalHealthCache = null;
    }
    applyOpsSignalAttentionGlanceState();

    setText('ops-health-schedule', fmtScheduleEta(sched));
    const scheduleEl = document.getElementById('ops-health-schedule');
    if (scheduleEl) {
        const card = scheduleEl.closest('.ops-health-card');
        if (card) {
            card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
            if (sched && sched.totalEntries != null) {
                if (Number(sched.totalEntries) === 0) {
                    card.classList.add('ops-health-warn');
                } else if (sched.secondsUntilNextFire != null) {
                    card.classList.add('ops-health-ok');
                } else {
                    card.classList.add('ops-health-warn');
                }
            }
        }
    }

    // Empty Last delivery: match overview "None yet" (bare em dash reads like missing data).
    let deliveryText = 'None yet';
    let deliveryAgeMs = NaN;
    if (Array.isArray(deliveries) && deliveries.length) {
        const newest = deliveries[0];
        const t = newest?.utc ? Date.parse(newest.utc) : NaN;
        deliveryAgeMs = !Number.isNaN(t) ? Date.now() - t : NaN;
        const age = !Number.isNaN(t) ? fmtAge(t) : (newest.utc || 'None yet');
        // Empty delivery summary preview: match Next schedule "None yet" (omit left a thinner age).
        const preview = fmtPreviewSnippet(
            newest.summary ? String(newest.summary).slice(0, 32) : ''
        );
        deliveryText = `${age} · ${preview}`;
    } else if (!Array.isArray(deliveries)) {
        // Unloaded deliveries: match health strip "None yet".
        deliveryText = 'None yet';
    }
    setText('ops-health-delivery', deliveryText);
    const deliveryEl = document.getElementById('ops-health-delivery');
    if (deliveryEl) {
        const card = deliveryEl.closest('.ops-health-card');
        if (card) {
            card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
            if (Array.isArray(deliveries) && deliveries.length) {
                const dayMs = 24 * 60 * 60 * 1000;
                if (!Number.isNaN(deliveryAgeMs) && deliveryAgeMs >= 0 && deliveryAgeMs < dayMs) {
                    card.classList.add('ops-health-ok');
                } else if (!Number.isNaN(deliveryAgeMs) && deliveryAgeMs >= 7 * dayMs) {
                    card.classList.add('ops-health-bad');
                } else {
                    card.classList.add('ops-health-warn');
                }
            } else if (Array.isArray(deliveries)) {
                card.classList.add('ops-health-warn');
            }
        }
    }

    // Unloaded digest: match health strip "None yet" (bare Unknown reads cold).
    let digestText = 'None yet';
    if (insights) {
        const open = insights.digest_open_count ?? 0;
        const stale = insights.digest_stale_count ?? 0;
        // Empty digest age: match Last delivery "None yet" (omit left a thinner open/stale line).
        let age = ' · None yet';
        if (insights.digest_generated_at) {
            const t = Date.parse(insights.digest_generated_at);
            if (!Number.isNaN(t)) age = ` · ${fmtAge(t)}`;
        }
        let p50 = '';
        const p50Ms = Number(insights.p50_ms);
        const latSample = Number(insights.latency_sample);
        const hasLatency =
            insights.turns > 0
            && Number.isFinite(p50Ms)
            && p50Ms > 0
            && (Number.isNaN(latSample) || latSample > 0);
        if (hasLatency) {
            p50 =
                p50Ms >= 1000
                    ? ` · p50 ${(p50Ms / 1000).toFixed(1)}s`
                    : ` · p50 ${Math.round(p50Ms)}ms`;
        } else if (Number(insights.turns) > 0) {
            p50 = ' · p50 n/a';
        }
        let fails = '';
        const failN = Number(insights.fail_count) || 0;
        if (failN > 0) fails = ` · ${failN} fail`;
        digestText = `${formatOpsDigestOpenBit(open)} / ${formatOpsDigestStaleBit(stale)}${p50}${fails}${age}`;
    }
    setText('ops-health-digest', digestText);
    const digestEl = document.getElementById('ops-health-digest');
    if (digestEl) {
        const openN = insights?.digest_open_count ?? 0;
        const hints = insights?.digest_open_hints || [];
        const latBits = [];
        if (insights?.turns > 0) {
            if (Number(insights.latency_sample) > 0 || (insights.p50_ms > 0 && insights.latency_sample == null)) {
                if (insights.p50_ms != null) latBits.push(`p50 ${insights.p50_ms} ms`);
                if (insights.mean_ms != null) latBits.push(`mean ${insights.mean_ms} ms`);
                if (insights.max_ms != null) latBits.push(`max ${insights.max_ms} ms`);
            } else {
                latBits.push('p50 n/a (noise filtered)');
            }
            if (insights.latency_sample != null) {
                latBits.push(`latency ${insights.latency_sample}/${insights.turns}`);
            } else {
                latBits.push(`${insights.turns} turns`);
            }
            const lanes = (insights.by_lane || [])
                .map((pair) => (Array.isArray(pair) ? `${pair[0]}:${pair[1]}` : String(pair)))
                .join(' · ');
            if (lanes) latBits.push(lanes);
            const sources = (insights.by_entry || [])
                .map((pair) => (Array.isArray(pair) ? `${pair[0]}:${pair[1]}` : String(pair)))
                .join(' · ');
            if (sources) latBits.push(`src ${sources}`);
            if (Number(insights.channel_count) > 0) {
                latBits.push(formatChannelsInsightsLine(insights));
            }
            if (Number(insights.total_tool_calls) > 0) {
                latBits.push(`tools ${formatToolCallsInsightsLine(insights)}`);
            }
            if (insights.busiest_day && insights.busiest_hour != null) {
                const hr = Number(insights.busiest_hour);
                const display = ((hr % 12) || 12);
                const ampm = hr < 12 ? 'AM' : 'PM';
                latBits.push(`busy ${insights.busiest_day}s · ${display}${ampm}`);
            }
            if (Number(insights.turns) > 0) {
                latBits.push(`route ${formatRoutingInsightsLine(insights)}`);
            }
            if (Number(insights.most_tools_steps) > 0) {
                latBits.push(`notable ${formatNotableInsightsLine(insights)}`);
            }
            if (Number(insights.turns) > 0 && Number(insights.longest_wall_ms) > 0) {
                latBits.push(`longest ${formatLongestInsightsLine(insights)}`);
            }
            if (Number(insights.turns) > 0 && Number(insights.most_reply_chars) > 0) {
                latBits.push(`most-reply ${formatMostReplyInsightsLine(insights)}`);
            }
            if (Number(insights.turns) > 0) {
                latBits.push(`skips ${formatLlmSkipsInsightsLine(insights)}`);
            }
            if (Number(insights.turns) > 0) {
                latBits.push(`replies ${formatRepliesInsightsLine(insights)}`);
            }
            if (Number(insights.turns) > 0 && Number(insights.active_wall_ms) > 0) {
                latBits.push(`active ${formatActiveTimeInsightsLine(insights)}`);
            }
            if (Number(insights.turns) > 0 && (insights.period_start || insights.period_end)) {
                latBits.push(`period ${formatPeriodInsightsLine(insights)}`);
            }
        }
        const hintLines = hints.length ? hints.slice(0, 5) : [];
        digestEl.title = [...latBits, ...hintLines].join('\n')
            || (insights?.digest_generated_at ? `Generated ${insights.digest_generated_at}` : '');
        const card = digestEl.closest('.ops-health-card');
        if (card) {
            card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
            const failN = Number(insights?.fail_count) || 0;
            if (openN > 0 || failN > 0) card.classList.add('ops-health-warn');
            else if (insights) card.classList.add('ops-health-ok');
        }
    }
}

/** Open Runs + preview a digest-open hint (Slowest/Candidates parity). */
function openOpsDigestHintPreviewNavigate(hint) {
    const text = String(hint || '').trim();
    if (!text) return false;
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    selectOpsTab('runs');
    const card = document.getElementById('ops-runs-insights');
    let line = null;
    card?.querySelectorAll('.ops-insight-line[data-digest-hint]').forEach((el) => {
        if (line) return;
        if (String(el.dataset.digestHint || '') === text) line = el;
    });
    previewOpsRunFromInsight(formatOpsDigestHintAsSummary(text), line);
    if (line) {
        try {
            line.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        } catch (_) {
            /* ignore */
        }
    }
    return true;
}

/** Open Schedules + select/preview a schedule (overview / health parity). */
function openOpsSchedulePreviewNavigate(s) {
    if (!s) return false;
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    selectOpsTab('schedules');
    setOpsSchedulesKindFilter('jobs');
    // Empty id: match schedule list "Unknown" (bare (no id) reads like missing data).
    const id = s.id || 'Unknown';
    const fullTask = String(s?.task || '').trim();
    showOpsSchedulePreview(formatOpsSchedulePreview(s), s.id || '', fullTask);
    const list = document.getElementById('ops-schedules-list');
    const delList = document.getElementById('ops-deliveries-list');
    list?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
    delList?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
    list?.querySelectorAll('.ops-row').forEach((row) => {
        const title = row.querySelector('.ops-row-title');
        if (title && title.textContent === id) {
            row.classList.add('is-selected');
            row.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        }
    });
    return true;
}

/** Open Schedules + select/preview a delivery (overview / health parity). */
function openOpsDeliveryPreviewNavigate(d) {
    if (!d) return false;
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    selectOpsTab('schedules');
    setOpsSchedulesKindFilter('deliveries');
    // Empty schedule id: match schedule list "Unknown" (bare "schedule" reads like missing data).
    const id = String(d.schedule_id || '').trim() || 'Unknown';
    const summary = String(d.summary || '').trim();
    showOpsSchedulePreview(formatOpsDeliveryPreview(d), d.schedule_id || '', summary);
    const list = document.getElementById('ops-schedules-list');
    const delList = document.getElementById('ops-deliveries-list');
    list?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
    delList?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
    let matched = false;
    delList?.querySelectorAll('.ops-row').forEach((row) => {
        if (matched) return;
        const title = row.querySelector('.ops-row-title');
        if (title && title.textContent === id) {
            matched = true;
            row.classList.add('is-selected');
            row.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        }
    });
    return true;
}

/** Soonest schedule from cache (for health Next schedule preview). */
function findOpsNextSchedule() {
    const rows = opsSchedulesCache || [];
    if (!rows.length) return null;
    let best = null;
    let bestTs = Infinity;
    rows.forEach((s) => {
        const raw = s?.next_run || s?.nextRun || '';
        const t = raw ? Date.parse(raw) : NaN;
        if (!Number.isNaN(t) && t < bestTs) {
            bestTs = t;
            best = s;
        }
    });
    return best || rows[0];
}

/** Prefer enabled orchestrator, else first enabled, else first agent (health Version). */
function findOpsPrimaryAgent() {
    const rows = opsAgentsCache || [];
    if (!rows.length) return null;
    const orch = rows.find((a) => a.enabled && a.orchestrator);
    if (orch) return orch;
    const on = rows.find((a) => a.enabled);
    if (on) return on;
    return rows[0];
}

/** Prefer slug/name/id “redmine” for health Redmine (Version uses primary). */
function findOpsRedmineAgent() {
    const rows = opsAgentsCache || [];
    if (!rows.length) return null;
    const match = (a) => {
        const slug = String(a?.slug || '').toLowerCase();
        const id = String(a?.id || '').toLowerCase();
        const name = String(a?.name || '').toLowerCase();
        return slug === 'redmine' || name === 'redmine' || id.includes('redmine');
    };
    const on = rows.find((a) => a.enabled && match(a));
    if (on) return on;
    return rows.find(match) || null;
}

/** Open Agents + select/open a row (health Version parity with schedule/delivery). */
function openOpsAgentPreviewNavigate(a) {
    if (!a || !(a.id || a.slug)) return false;
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    selectOpsTab('agents');
    const list = document.getElementById('ops-agents-list');
    const detail = document.getElementById('ops-agent-detail');
    if (detail && !detail.hidden && list?.style.display === 'none') {
        /* keep detail open; openOpsAgent replaces contents */
    } else if (list) {
        list.style.display = '';
    }
    const id = String(a.id || '');
    const slug = String(a.slug || a.id || '');
    const name = String(a.name || '');
    list?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
    let matched = null;
    list?.querySelectorAll('.ops-row').forEach((row) => {
        if (matched) return;
        const title = row.querySelector('.ops-row-title');
        const text = title ? title.textContent || '' : '';
        if (
            (slug && text.includes(slug)) ||
            (name && text.includes(name)) ||
            (id && text.includes(id))
        ) {
            matched = row;
            row.classList.add('is-selected');
            try {
                row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            } catch (_) {
                /* ignore */
            }
        }
    });
    const selector = id || slug;
    if (selector) void openOpsAgent(selector);
    return true;
}

/** Click overview cards (chrome / empty body) to open the linked tab — health-card parity. */
function wireOpsOverviewCardNavigation() {
    const grid = document.getElementById('ops-overview-grid');
    if (!grid || grid.dataset.opsOverviewNav === '1') return;
    grid.dataset.opsOverviewNav = '1';
    grid.querySelectorAll('.ops-overview-card').forEach((card) => {
        const link = card.querySelector('.ops-overview-link[data-goto-tab]');
        const tab = link?.dataset?.gotoTab || '';
        if (!tab) return;
        card.classList.add('ops-overview-clickable');
        card.setAttribute('role', 'button');
        if (!card.getAttribute('aria-label')) {
            card.setAttribute('aria-label', `Open ${tab} tab`);
        }
        const openTab = () => {
            if (agentOpsCollapsed) applyOpsCollapsed(false);
            if (tab === 'agents') preferOpsAgentsEnabledFromOverview();
            if (tab === 'runs') preferOpsRunsLaneFromOverview();
            if (tab === 'schedules') preferOpsSchedulesKindFromOverview();
            if (tab === 'memory') preferOpsMemoryKindFromOverview();
            selectOpsTab(tab);
        };
        card.addEventListener('click', (e) => {
            if (
                e.target.closest(
                    '.ops-row, .ops-overview-link, .ops-clear-filter, button, a, input, textarea, select'
                )
            ) {
                return;
            }
            openTab();
        });
        card.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            if (e.target !== card) return;
            e.preventDefault();
            openTab();
        });
    });
    ensureOpsOverviewToolbarKeyboard();
}

/** Focusable overview cards in DOM order (Agents · Schedules · Live · Knowledge · Recent · Runs · Digest). */
function getOpsOverviewCards() {
    const grid = document.getElementById('ops-overview-grid');
    if (!grid) return [];
    return Array.from(grid.querySelectorAll(':scope > .ops-overview-card.ops-overview-clickable')).filter(
        (el) => {
            if (!el || el.hidden) return false;
            return el.getClientRects().length > 0 || el.offsetParent !== null || grid.contains(el);
        }
    );
}

function refreshOpsOverviewRovingTabindex(preferred) {
    const cards = getOpsOverviewCards();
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

/** Theme HTML ships the hint under the overview cards. Create it only on older shells. */
function ensureOpsOverviewKbHint() {
    const grid = document.getElementById('ops-overview-grid');
    if (!grid) return;
    let hint = document.getElementById('ops-overview-kb-hint');
    if (!hint) {
        hint = document.createElement('div');
        hint.id = 'ops-overview-kb-hint';
        hint.className = 'ops-overview-kb-hint';
        hint.setAttribute('aria-hidden', 'true');
        grid.appendChild(hint);
    }
    if (hint.parentElement !== grid) {
        grid.appendChild(hint);
    }
    /* Design-review feature-agent-ops: shorter, warmer overview hint (KISS). */
    hint.textContent =
        'Tab a card · ← → / h l · Home/End · Enter / Space opens the linked tab';
}

/**
 * Overview-card toolbar keyboard — focus Agents · Schedules · Live · Knowledge ·
 * Recent · Runs · Digest, then ←→ / h l / Home/End (health-strip / power-strip parity).
 * Enter/Space keep existing card activate.
 */
function ensureOpsOverviewToolbarKeyboard() {
    const grid = document.getElementById('ops-overview-grid');
    if (!grid) return;
    ensureOpsOverviewKbHint();
    refreshOpsOverviewRovingTabindex();
    if (grid.dataset.opsOverviewKbWired === '1') return;
    grid.dataset.opsOverviewKbWired = '1';
    if (!grid.getAttribute('role')) {
        grid.setAttribute('role', 'toolbar');
    }
    if (!grid.getAttribute('aria-label')) {
        grid.setAttribute('aria-label', 'Agent Ops overview cards');
    }
    grid.addEventListener('focusin', (e) => {
        const cards = getOpsOverviewCards();
        if (cards.includes(e.target)) refreshOpsOverviewRovingTabindex(e.target);
    });
    grid.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const cards = getOpsOverviewCards();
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
        refreshOpsOverviewRovingTabindex(cards[next]);
        cards[next].focus();
    });
}

function isAgentOpsSectionOpen() {
    if (agentOpsCollapsed) return false;
    const section =
        document.getElementById('agent-ops-section') ||
        document.querySelector('.agent-ops-section');
    if (!section || section.hidden || section.style.display === 'none') return false;
    const content = document.getElementById('agent-ops-content');
    if (
        content?.classList.contains('collapsed') &&
        content.style.display === 'none'
    ) {
        return false;
    }
    return true;
}

function focusOpsHealthFirst() {
    const cards = getOpsHealthCards();
    if (!cards.length) return false;
    refreshOpsHealthRovingTabindex(cards[0]);
    cards[0].focus();
    return true;
}

function focusOpsRefreshFirst() {
    const items = getOpsRefreshRowItems();
    if (!items.length) return false;
    refreshOpsRefreshRowRovingTabindex(items[0]);
    items[0].focus();
    return true;
}

function focusOpsTabBarFirst() {
    const buttons = getOpsTabBarButtons();
    if (!buttons.length) return false;
    refreshOpsTabBarRovingTabindex(buttons[0]);
    buttons[0].focus();
    return true;
}

/** Agent Ops icon-line ↓ → health strip, refresh row, or tab bar when open. */
function focusOpsSectionFirstOrEmpty() {
    if (focusOpsHealthFirst()) return true;
    if (focusOpsRefreshFirst()) return true;
    return focusOpsTabBarFirst();
}

function tryChainIconAgentOpsToSectionFirst() {
    if (agentOpsCollapsed) {
        return focusOpsCollapsedGlance();
    }
    if (!isAgentOpsSectionOpen()) return false;
    return focusOpsSectionFirstOrEmpty();
}

/** Agent Ops health strip first ↑ → icon-line Agent Ops icon. */
function tryChainAgentOpsSectionToIconLine() {
    if (!isAgentOpsSectionOpen()) return false;
    const icon = document.getElementById('icon-agent-ops');
    if (!icon || icon.hidden) return false;
    if (typeof window.refreshIconLineRovingTabindex === 'function') {
        window.refreshIconLineRovingTabindex(icon);
    }
    icon.focus();
    return true;
}

/** Focusable health cards in DOM order (Version · Discord · Redmine · Schedule · Delivery · Digest). */
function getOpsHealthCards() {
    const row = document.getElementById('ops-health-row');
    if (!row) return [];
    return Array.from(row.querySelectorAll(':scope > .ops-health-card[data-health]')).filter(
        (el) => {
            if (!el || el.hidden) return false;
            return el.getClientRects().length > 0 || el.offsetParent !== null || row.contains(el);
        }
    );
}

function refreshOpsHealthRovingTabindex(preferred) {
    const cards = getOpsHealthCards();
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

/** Theme HTML ships the hint under the health cards. Create it only on older shells. */
function ensureOpsHealthKbHint() {
    const row = document.getElementById('ops-health-row');
    if (!row) return;
    let hint = document.getElementById('ops-health-kb-hint');
    if (!hint) {
        hint = document.createElement('div');
        hint.id = 'ops-health-kb-hint';
        hint.className = 'ops-health-kb-hint';
        hint.setAttribute('aria-hidden', 'true');
        row.appendChild(hint);
    }
    if (hint.parentElement !== row) {
        row.appendChild(hint);
    }
    /* Design-review feature-agent-ops: shorter, warmer health hint (KISS). */
    hint.textContent =
        'Tab a card · ← → / h l · Home/End · Enter / Space opens the tab or preview';
}

/**
 * Health-strip toolbar keyboard — focus Version · Discord · Redmine · Schedule ·
 * Delivery · Digest, then ←→ / h l / Home/End (Disk Cleanup meta-card / power-strip parity).
 * Enter/Space keep existing card activate.
 */
function ensureOpsHealthToolbarKeyboard() {
    const row = document.getElementById('ops-health-row');
    if (!row) return;
    ensureOpsHealthKbHint();
    refreshOpsHealthRovingTabindex();
    if (row.dataset.opsHealthKbWired === '1') return;
    row.dataset.opsHealthKbWired = '1';
    if (!row.getAttribute('role')) {
        row.setAttribute('role', 'toolbar');
    }
    if (!row.getAttribute('aria-label')) {
        row.setAttribute('aria-label', 'Agent Ops health summary');
    }
    row.addEventListener('focusin', (e) => {
        const cards = getOpsHealthCards();
        if (cards.includes(e.target)) refreshOpsHealthRovingTabindex(e.target);
    });
    row.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const cards = getOpsHealthCards();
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
            if (
                idx === 0 &&
                (e.key === 'ArrowUp' || e.key === 'k') &&
                tryChainAgentOpsSectionToIconLine()
            ) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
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
        refreshOpsHealthRovingTabindex(cards[next]);
        cards[next].focus();
    });
}

/** Click health cards to jump to the related Agent Ops tab (once). */
function wireOpsHealthCardNavigation() {
    const row = document.getElementById('ops-health-row');
    if (!row || row.dataset.opsHealthNav === '1') return;
    row.dataset.opsHealthNav = '1';
    row.querySelectorAll('.ops-health-card[data-health]').forEach((card) => {
        const key = card.dataset.health;
        const tab = OPS_HEALTH_TAB_BY_KEY[key];
        if (!tab) return;
        card.dataset.gotoTab = tab;
        card.classList.add('ops-health-clickable');
        card.setAttribute('role', 'button');
        if (key === 'schedule') {
            card.title = 'Open Schedules · preview next job · load into AI Chat from that tab';
        } else if (key === 'delivery') {
            card.title =
                'Open Schedules · preview last delivery · load into AI Chat from that tab';
        } else if (key === 'digest') {
            card.title =
                'Open Runs · preview first open hint · load into AI Chat from that tab';
        } else if (key === 'version') {
            card.title =
                'Open Agents · open primary agent · load soul/skill/mood into AI Chat from that tab';
        } else if (key === 'discord') {
            card.title =
                'Open Runs · preview Discord gateway status · load into AI Chat from that tab';
        } else if (key === 'redmine') {
            card.title =
                'Open Agents · open Redmine agent · load soul/skill/mood into AI Chat from that tab';
        } else {
            card.title = card.title || `Open ${tab}`;
        }
        const openTab = () => {
            if (agentOpsCollapsed) applyOpsCollapsed(false);
            if (key === 'schedule') {
                const next = findOpsNextSchedule();
                if (next && openOpsSchedulePreviewNavigate(next)) return;
            }
            if (key === 'delivery') {
                const newest =
                    Array.isArray(opsDeliveriesCache) && opsDeliveriesCache.length
                        ? opsDeliveriesCache[0]
                        : null;
                if (newest && openOpsDeliveryPreviewNavigate(newest)) return;
            }
            if (key === 'digest') {
                const hints = opsRunsInsightsCache?.digest_open_hints || [];
                const first = hints.length ? String(hints[0] || '').trim() : '';
                if (first && openOpsDigestHintPreviewNavigate(first)) return;
            }
            if (key === 'version') {
                const primary = findOpsPrimaryAgent();
                if (primary && openOpsAgentPreviewNavigate(primary)) return;
            }
            if (key === 'discord') {
                const gw = String(opsRunsInsightsCache?.discord_gateway || '').trim();
                if (gw && openOpsDiscordGatewayPreviewNavigate(gw)) return;
            }
            if (key === 'redmine') {
                const redmineAgent = findOpsRedmineAgent();
                if (redmineAgent && openOpsAgentPreviewNavigate(redmineAgent)) return;
            }
            selectOpsTab(tab);
        };
        card.addEventListener('click', openTab);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openTab();
            }
        });
    });
    syncOpsHealthCardActive(opsActiveTab);
    ensureOpsHealthToolbarKeyboard();
}

/** Overview Agents card: ok/warn/bad wash (health Version agent-count parity). */
function setOverviewAgentsStatus(agents) {
    const card = document.getElementById('ops-overview-agents');
    if (!card) return;
    card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
    const rows = Array.isArray(agents) ? agents : [];
    if (!rows.length) {
        // Idle Agents is calm (Quiet board parity) — empty roster is Ready, not amber warn.
        card.classList.add('ops-health-ok');
        card.title = 'Empty roster — add folders under ~/.mac-stats/agents';
        return;
    }
    const enabledN = rows.filter((a) => a.enabled).length;
    if (enabledN === 0) {
        card.classList.add('ops-health-warn');
        card.title = 'Agents present but none enabled';
        return;
    }
    const hasOrch = rows.some((a) => a.enabled && a.orchestrator);
    card.classList.add('ops-health-ok');
    card.title = hasOrch
        ? `${enabledN}/${rows.length} agents on · orchestrator ready`
        : `${enabledN}/${rows.length} agents on`;
}

/** Overview Agents card: enabled/orchestrator first; click → Agents + Load into AI Chat. */
function renderOverviewAgents(agents) {
    ensureOpsOverviewAgentsCard();
    const body = document.getElementById('ops-overview-agents-body');
    if (!body) return;
    body.innerHTML = '';
    const rows = Array.isArray(agents) ? agents.slice() : [];
    setOverviewAgentsStatus(rows);
    if (!rows.length) {
        // Design-review feature-agent-ops: warm Agents empty (Quiet board parity; drop stacked "No agents…").
        paintOpsOverviewHeadCount('ops-overview-agents', 'Ready', { zero: true });
        body.innerHTML = opsOverviewEmptyHtml(
            'Add folders under ~/.mac-stats/agents when you are ready',
            'agents',
            'Open Agents',
            'Empty roster'
        );
        return;
    }
    rows.sort((a, b) => {
        const ae = a.enabled ? 1 : 0;
        const be = b.enabled ? 1 : 0;
        if (be !== ae) return be - ae;
        const ao = a.orchestrator ? 1 : 0;
        const bo = b.orchestrator ? 1 : 0;
        if (bo !== ao) return bo - ao;
        return String(a.name || '').localeCompare(String(b.name || ''));
    });
    const enabledN = rows.filter((a) => a.enabled).length;
    paintOpsOverviewHeadCount(
        'ops-overview-agents',
        `${enabledN}/${rows.length} on`,
        { zero: enabledN === 0 }
    );
    rows.slice(0, 4).forEach((a) => {
        const row = document.createElement('div');
        row.className = 'ops-row';
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
        // Empty name / slug: match Live "Unknown" (bare blank reads like missing data).
        const slug = String(a.slug || a.id || '').trim() || 'Unknown';
        const title = String(a.name || '').trim() || slug;
        const metaBits = [
            a.model || 'default model',
            a.orchestrator ? 'orchestrator' : '',
        ].filter(Boolean);
        const on = !!a.enabled;
        row.innerHTML =
            `<div><div class="ops-row-title">${escapeHtml(title)}` +
            ` <span class="ops-row-meta">· ${escapeHtml(slug)}</span>` +
            `</div><div class="ops-row-meta">${escapeHtml(metaBits.join(' · '))}</div></div>` +
            `<button type="button" class="ops-badge ${on ? '' : 'off'}" data-ops-agent-toggle="${escapeHtml(a.id)}" aria-pressed="${on ? 'true' : 'false'}" title="${on ? 'Turn agent off' : 'Turn agent on'}">${on ? 'on' : 'off'}</button>`;
        const toggle = row.querySelector('[data-ops-agent-toggle]');
        if (toggle) {
            toggle.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                void toggleOpsAgentEnabled(a.id, !!a.enabled);
            });
        }
        const openRow = () => {
            body.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            row.classList.add('is-selected');
            openOpsAgentPreviewNavigate(a);
        };
        row.addEventListener('click', (e) => {
            if (e.target.closest && e.target.closest('[data-ops-agent-toggle]')) return;
            openRow();
        });
        row.addEventListener('keydown', (e) => {
            if (e.target.closest && e.target.closest('[data-ops-agent-toggle]')) return;
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            openRow();
        });
        row.title = 'Open in Agents · click on/off to enable or disable';
        body.appendChild(row);
    });
}

/** Open Runs + preview a turn (overview / Insights Slowest parity). */
function openOpsRunPreviewNavigate(summary) {
    if (!summary) return false;
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    const lane = String(summary?.lane || '').toLowerCase();
    if (lane === 'instant' || lane === 'lite' || lane === 'direct') {
        setOpsRunsLaneFilter(lane);
    }
    selectOpsTab('runs');
    previewOpsRunFromInsight(summary, null);
    return true;
}

/** Overview Runs card: ok/warn/bad wash (health Digest fail/open parity). */
function setOverviewRunsStatus(insights) {
    const card = document.getElementById('ops-overview-runs');
    if (!card) return;
    card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
    const recent = Array.isArray(insights?.recent) ? insights.recent : [];
    const failN = Number(insights?.fail_count) || 0;
    const openN = Number(insights?.digest_open_count) || 0;
    if (!insights || (!recent.length && !(Number(insights?.turns) > 0))) {
        // Idle Runs is calm (Empty roster parity) — empty ledger is Ready, not amber warn.
        card.classList.add('ops-health-ok');
        card.title = 'Empty ledger — turns land after Discord or chat';
        return;
    }
    if (failN > 0) {
        card.classList.add('ops-health-warn');
        card.title = `${failN} failed turn${failN === 1 ? '' : 's'} in the window`;
        return;
    }
    if (openN > 0) {
        card.classList.add('ops-health-warn');
        card.title = `${openN} open candidate${openN === 1 ? '' : 's'}`;
        return;
    }
    card.classList.add('ops-health-ok');
    const turns = Number(insights?.turns) || recent.length;
    card.title = turns > 0 ? `${turns} turn${turns === 1 ? '' : 's'} · no fails` : 'Runs healthy';
}

/** Overview Runs card: recent turns snapshot; click → Runs + Load into AI Chat. */
function renderOverviewRuns(insights) {
    ensureOpsOverviewRunsCard();
    const body = document.getElementById('ops-overview-runs-body');
    if (!body) return;
    body.innerHTML = '';
    const recent = Array.isArray(insights?.recent) ? insights.recent : [];
    setOverviewRunsStatus(insights);
    if (!recent.length) {
        // Design-review feature-agent-ops: warm Runs empty (Empty roster parity; drop stacked "No runs…").
        paintOpsOverviewHeadCount('ops-overview-runs', 'Ready', { zero: true });
        body.innerHTML = opsOverviewEmptyHtml(
            'Quiet for now — turns land here after Discord or chat',
            'runs',
            'Open Runs',
            'Empty ledger'
        );
        return;
    }
    const turns = Number(insights?.turns) || recent.length;
    const okN = Number(insights?.ok_count);
    const failN = Number(insights?.fail_count) || 0;
    const okLabel = Number.isFinite(okN) ? okN : recent.filter((r) => r.ok).length;
    paintOpsOverviewHeadCount(
        'ops-overview-runs',
        failN > 0 ? `${okLabel}/${turns} ok · ${failN} fail` : `${okLabel}/${turns} ok`,
        { zero: turns === 0 }
    );
    recent.slice(0, 3).forEach((r) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ops-row';
        // Empty question: match run list "None yet" (bare (empty) reads like missing data).
        const q = String(r?.question_preview || '').trim() || 'None yet';
        // Empty run meta: match health strip "None yet" (bare Unknown / em dash reads cold).
        const toolsJoined = (r?.tools || []).slice(0, 3).join(', ') || 'None yet';
        const wall = typeof r?.wall_ms === 'number' ? `${r.wall_ms} ms` : 'None yet';
        btn.innerHTML =
            `<div><div class="ops-row-title">${escapeHtml(q.slice(0, 72))}</div>` +
            `<div class="ops-row-meta">${escapeHtml(r?.lane || 'None yet')} · ${escapeHtml(wall)} · ${escapeHtml(toolsJoined)}` +
            `${r?.ok === false ? ' · FAIL' : ''}</div></div>`;
        btn.addEventListener('click', () => {
            body.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            btn.classList.add('is-selected');
            openOpsRunPreviewNavigate(r);
        });
        btn.title =
            'Open in Runs · preview question/tools · load into AI Chat from that tab';
        body.appendChild(btn);
    });
}

/** Fail count words. Zero is calm (no fails), not a problem count. */
function formatOpsFailBit(failN) {
    const n = Number(failN);
    const count = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    if (count === 0) return 'no fails';
    return count === 1 ? '1 fail' : `${count} fails`;
}

/** Digest count words. Zero is calm (Queue clear / Nothing stale), not a problem count. */
function formatOpsDigestOpenBit(openN) {
    const n = Number(openN);
    const count = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    if (count === 0) return 'queue clear';
    return count === 1 ? '1 open' : `${count} open`;
}

function formatOpsDigestStaleBit(staleN) {
    const n = Number(staleN);
    const count = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    if (count === 0) return 'nothing stale';
    return count === 1 ? '1 stale' : `${count} stale`;
}

/** Insights Digest header: open · stale · when. Provenance (python / rust-native) stays internal. */
function formatOpsDigestHeaderLine(insights, withWhen) {
    const bits = [
        formatOpsDigestOpenBit(insights?.digest_open_count),
        formatOpsDigestStaleBit(insights?.digest_stale_count),
    ];
    if (withWhen) {
        const gen = String(insights?.digest_generated_at || '').trim();
        if (gen) bits.push(gen.slice(0, 19));
    }
    return `Digest: ${bits.join(' · ')}`;
}

/** Overview Digest card: ok/warn/bad wash (health Digest fail/open parity). */
function setOverviewDigestStatus(insights) {
    const card = document.getElementById('ops-overview-digest');
    if (!card) return;
    card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
    if (!insights) {
        card.classList.add('ops-health-warn');
        card.title = 'Digest not loaded yet';
        return;
    }
    const openN = Number(insights.digest_open_count) || 0;
    const failN = Number(insights.fail_count) || 0;
    const staleN = Number(insights.digest_stale_count) || 0;
    if (openN > 0 || failN > 0) {
        card.classList.add('ops-health-warn');
        const bits = [];
        if (openN > 0) bits.push(`${openN} open candidate${openN === 1 ? '' : 's'}`);
        if (failN > 0) bits.push(`${failN} fail${failN === 1 ? '' : 's'}`);
        card.title = bits.join(' · ');
        return;
    }
    card.classList.add('ops-health-ok');
    card.title =
        staleN > 0
            ? `Digest clear · ${staleN} stale ignored`
            : 'Digest clear — no open candidates';
}

/** Overview Digest card: digester open hints; click → Runs + Load into AI Chat. */
function renderOverviewDigest(insights) {
    ensureOpsOverviewDigestCard();
    const body = document.getElementById('ops-overview-digest-body');
    if (!body) return;
    body.innerHTML = '';
    setOverviewDigestStatus(insights);
    const hints = (insights?.digest_open_hints || [])
        .map((h) => String(h || '').trim())
        .filter(Boolean);
    const openN = Number(insights?.digest_open_count);
    const staleN = Number(insights?.digest_stale_count) || 0;
    const openLabel = Number.isFinite(openN) ? openN : hints.length;
    if (!hints.length && openLabel === 0) {
        paintOpsOverviewHeadCount('ops-overview-digest', 'Queue clear', { zero: true });
        body.innerHTML = opsOverviewEmptyHtml(
            'Quiet for now. Open candidates land here when a turn needs a look.',
            'runs',
            'Open Runs',
            'Queue clear'
        );
        return;
    }
    if (!hints.length && openLabel > 0) {
        paintOpsOverviewHeadCount(
            'ops-overview-digest',
            staleN > 0 ? `${openLabel} open · ${staleN} stale` : `${openLabel} open`
        );
        body.innerHTML = opsOverviewEmptyHtml(
            `${openLabel} open in digest — open Runs Insights for the list`,
            'runs',
            'Open Runs'
        );
        return;
    }
    paintOpsOverviewHeadCount(
        'ops-overview-digest',
        staleN > 0 ? `${openLabel} open · ${staleN} stale` : `${openLabel} open`,
        { zero: openLabel === 0 }
    );
    hints.slice(0, 4).forEach((text) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ops-row';
        const title = text.length > 72 ? `${text.slice(0, 72)}…` : text;
        btn.innerHTML =
            `<div><div class="ops-row-title">${escapeHtml(title)}</div>` +
            `<div class="ops-row-meta">Open candidate</div></div>`;
        btn.addEventListener('click', () => {
            body.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            btn.classList.add('is-selected');
            openOpsDigestHintPreviewNavigate(text);
        });
        btn.title =
            'Open in Runs · preview this hint · load into AI Chat from that tab';
        body.appendChild(btn);
    });
}

/** Overview Schedules card: ok/warn/bad wash (health schedule + delivery parity). */
function setOverviewSchedulesStatus(schedules, deliveries) {
    const card = document.getElementById('ops-overview-schedules');
    if (!card) return;
    card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
    if (!schedules || !schedules.length) {
        // Idle Schedules is calm (Quiet vault parity) — empty board is Ready, not amber warn.
        card.classList.add('ops-health-ok');
        card.title = 'Quiet board — cron and at-jobs show up when you add them';
        return;
    }
    let deliveryAgeMs = NaN;
    if (Array.isArray(deliveries) && deliveries.length) {
        const t = deliveries[0]?.utc ? Date.parse(deliveries[0].utc) : NaN;
        deliveryAgeMs = !Number.isNaN(t) ? Date.now() - t : NaN;
    }
    const dayMs = 24 * 60 * 60 * 1000;
    const hasNext = schedules.some(
        (s) => s.next_run || s.nextRun || s.secondsUntilNextFire != null
    );
    if (!Number.isNaN(deliveryAgeMs) && deliveryAgeMs >= 7 * dayMs) {
        card.classList.add('ops-health-bad');
        card.title = 'Last delivery is a week or older';
        return;
    }
    if (hasNext && !Number.isNaN(deliveryAgeMs) && deliveryAgeMs >= 0 && deliveryAgeMs < dayMs) {
        card.classList.add('ops-health-ok');
        card.title = 'Schedules armed · last delivery under 24h';
        return;
    }
    card.classList.add('ops-health-warn');
    if (!hasNext) {
        card.title = 'Schedules present but no next fire time';
    } else if (!Array.isArray(deliveries) || !deliveries.length) {
        card.title = 'Schedules armed · Empty tray';
    } else {
        card.title = 'Schedules armed · last delivery older than 24h';
    }
}

function renderOverviewSchedules(schedules, deliveries) {
    const body = document.getElementById('ops-overview-schedules-body');
    if (!body) return;
    body.innerHTML = '';
    setOverviewSchedulesStatus(schedules, deliveries);
    if (!schedules || !schedules.length) {
        // Design-review feature-agent-ops: warm Schedules empty (Quiet vault parity; drop stacked "No schedules…").
        paintOpsOverviewHeadCount('ops-overview-schedules', 'Quiet', { zero: true });
        body.innerHTML = opsOverviewEmptyHtml(
          'Quiet for now — cron and at-jobs land here when you add them',
          'schedules',
          'Open Schedules',
          'Quiet board'
        );
        return;
    }
    paintOpsOverviewHeadCount(
        'ops-overview-schedules',
        `${schedules.length} active`,
        { zero: false }
    );
    schedules.slice(0, 3).forEach((s) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ops-row';
        // Empty id: match schedule list "Unknown" (bare (no id) reads like missing data).
        const id = s.id || 'Unknown';
        // Empty next run: match health Next schedule "None yet" (bare em dash reads like missing data).
        const next = s.next_run || s.nextRun || 'None yet';
        // Empty task: match schedule preview "None yet" (bare blank after · reads like missing data).
        const taskRaw = String(s.task || '').trim() || 'None yet';
        const task = taskRaw.slice(0, 40);
        btn.innerHTML = `<div><div class="ops-row-title">${escapeHtml(id)}</div><div class="ops-row-meta">next ${escapeHtml(next)} · ${escapeHtml(task)}${taskRaw.length > 40 ? '…' : ''}</div></div>`;
        btn.addEventListener('click', () => {
            body.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            btn.classList.add('is-selected');
            openOpsSchedulePreviewNavigate(s);
        });
        btn.title = 'Open in Schedules · preview task · load into AI Chat from that tab';
        body.appendChild(btn);
    });
    if (Array.isArray(deliveries) && deliveries.length) {
        appendOverviewLastDeliveryRow(body, deliveries[0]);
    }
}

/** Overview Schedules: last delivery as a clickable row (schedule-row preview parity). */
function appendOverviewLastDeliveryRow(body, d) {
    if (!body || !d) return;
    const t = d.utc ? Date.parse(d.utc) : NaN;
    // Empty schedule id: match schedule list "Unknown" (bare "schedule" reads like missing data).
    const id = String(d.schedule_id || '').trim() || 'Unknown';
    // Empty when: match health Last delivery "None yet".
    const ageLabel = !Number.isNaN(t) ? fmtAge(t) : d.utc || 'None yet';
    // Empty summary: match delivery preview "None yet" (omit left a gap vs preview).
    const summaryRaw = String(d.summary || '').trim() || 'None yet';
    const summary = summaryRaw.slice(0, 40);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ops-row';
    const metaBits = [id, ageLabel, summary];
    btn.innerHTML =
        `<div><div class="ops-row-title">Last delivery</div>` +
        `<div class="ops-row-meta">${escapeHtml(metaBits.join(' · '))}${summaryRaw.length > 40 ? '…' : ''}</div></div>`;
    btn.addEventListener('click', () => {
        body.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
        btn.classList.add('is-selected');
        openOpsDeliveryPreviewNavigate(d);
    });
    btn.title = 'Open in Schedules · preview last delivery · load into AI Chat from that tab';
    body.appendChild(btn);
}

/** Overview Live card: ok/warn/bad wash (health Discord gateway parity). */
function setOverviewLiveStatus(rows, insights, pressure) {
    const card = document.getElementById('ops-overview-live');
    if (!card) return;
    card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
    const live = Array.isArray(rows) ? rows : [];
    const dg = insights?.discord_gateway || '';
    const stageMatch = dg.match(/stage=([^\s·]+)/i);
    const stage = (stageMatch ? stageMatch[1] : '').trim().toLowerCase();
    const discMatch = dg.match(/disconnect×(\d+)/i);
    const discN = discMatch ? Number(discMatch[1]) : 0;
    const resumeMatch = dg.match(/resume×(\d+)/i);
    const resumeN = resumeMatch ? Number(resumeMatch[1]) : 0;
    const readyMatch = /last Ready/i.test(dg);
    const liveLabel =
        live.length === 1 ? '1 live session' : `${live.length} live sessions`;
    const queueBit = formatOpsSessionQueueBit(pressure);
    const queueSuffix = queueBit ? ` · ${queueBit}` : '';
    const sq = pressure?.sessionKeyedQueue || pressure?.session_keyed_queue || null;
    const busyN = Number(sq?.busySessionKeys ?? sq?.busy_session_keys) || 0;

    if (stage === 'disconnected') {
        card.classList.add('ops-health-bad');
        card.title = live.length
            ? `Discord disconnected · ${liveLabel} still listed${queueSuffix}`
            : `Quiet desk — Discord disconnected${queueSuffix}`;
        return;
    }
    if (discN > 0 || resumeN > 0 || stage === 'resuming') {
        card.classList.add('ops-health-warn');
        card.title = live.length
            ? `Gateway reconnect noise · ${liveLabel}${queueSuffix}`
            : `Quiet desk — gateway reconnect noise${queueSuffix}`;
        return;
    }
    if (!live.length) {
        // Idle + Discord Ready is calm — not amber “warn” (false alarm when nothing is wrong).
        const ready = stage === 'connected' || readyMatch;
        if (busyN > 0) {
            // Turns still serialized with no listed live row (e.g. ui-chat / scheduler).
            card.classList.add('ops-health-warn');
            card.title = `Session queue busy · no live chats listed${queueSuffix}`;
            return;
        }
        if (ready) {
            card.classList.add('ops-health-ok');
            card.title = `Quiet desk — gateway ready · live chats land while agents run${queueSuffix}`;
        } else {
            card.classList.add('ops-health-warn');
            // Quiet desk parity (body empty title) — drop cold "No live sessions".
            card.title = `Quiet desk — gateway still waking${queueSuffix}`;
        }
        return;
    }
    if (busyN > 0) {
        card.classList.add('ops-health-warn');
        card.title = `${liveLabel}${queueSuffix}`;
        return;
    }
    card.classList.add('ops-health-ok');
    card.title =
        stage === 'connected' || readyMatch
            ? `${liveLabel} · gateway ready${queueSuffix}`
            : `${liveLabel}${queueSuffix}`;
}

function renderOverviewLive(rows, insights, pressure) {
    const body = document.getElementById('ops-overview-live-body');
    if (!body) return;
    body.innerHTML = '';
    setOverviewLiveStatus(rows, insights, pressure);
    if (!rows || !rows.length) {
        // Idle Live is calm (v0.1.919) — "Quiet" matches Ready wash, not a bare 0.
        paintOpsOverviewHeadCount('ops-overview-live', 'Quiet', { zero: true });
        const dg = insights?.discord_gateway || '';
        const ready =
            /last Ready/i.test(dg) || /stage=connected/i.test(dg);
        // Design-review feature-agent-ops: warm Live empty (drop stacked "Nothing…"; Quiet head already signals idle).
        body.innerHTML = opsOverviewEmptyHtml(
          ready
            ? 'Quiet for now — live chats land here while agents run'
            : 'Gateway still waking — check Discord Ready, then peek back',
          'sessions',
          'Open Sessions',
          'Quiet desk'
        );
        return;
    }
    const idleN = rows.filter((r) => r && r.idle).length;
    const liveHead =
        idleN > 0 ? `${rows.length} live · idle ${idleN}` : `${rows.length} live`;
    paintOpsOverviewHeadCount('ops-overview-live', liveHead);
    rows.slice(0, 3).forEach((r) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ops-row';
        // Empty source / session id: match Runs meta "None yet" (bare Unknown reads cold).
        const source = String(r.source || '').trim() || 'None yet';
        const sessionId = String(r.session_id || '').trim() || 'None yet';
        // Empty message count: match size "None yet" (bare undefined msgs reads like missing data).
        const msgs = fmtCountLabel(r.message_count, 'msgs');
        const activityRaw = String(r.last_activity || '').trim();
        const activity = fmtActivityIsoAge(activityRaw);
        const idleBit = r.idle ? ' · idle' : '';
        // Empty preview: match schedule task "None yet" (omit left thinner meta).
        const previewBit = fmtPreviewSnippet(r.preview);
        btn.innerHTML = `<div><div class="ops-row-title">${escapeHtml(source)} · ${escapeHtml(sessionId)}</div><div class="ops-row-meta">${escapeHtml(msgs)} · ${escapeHtml(activity)}${escapeHtml(idleBit)} · ${escapeHtml(previewBit)}</div></div>`;
        if (activityRaw) {
            btn.title = r.idle
                ? `Last activity ${activityRaw} · idle past 30m compaction`
                : `Last activity ${activityRaw}`;
        }
        btn.addEventListener('click', async () => {
            body.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            btn.classList.add('is-selected');
            selectOpsTab('sessions');
            setOpsSessionKindFilter('live');
            const matchTitle = `${source} · ${sessionId}`;
            const liveList = document.getElementById('ops-live-sessions');
            const fileList = document.getElementById('ops-session-files');
            fileList?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            liveList?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            let matchedRow = null;
            liveList?.querySelectorAll('.ops-row').forEach((row) => {
                const title = row.querySelector('.ops-row-title');
                if (title && title.textContent === matchTitle) {
                    matchedRow = row;
                    row.classList.add('is-selected');
                    row.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
                }
            });
            try {
                const msgs = await invoke('read_live_session_messages', {
                    source: r.source,
                    sessionId: r.session_id,
                });
                // Alt-tab during live session read: drop preview paint (#14).
                if (agentOpsWorkPaused()) return;
                if (matchedRow) markOpsSessionRowSelected(matchedRow);
                showOpsSessionPreview(msgs, `Live ${source} · ${sessionId}`, r.session_id);
                showOpsSessionStatus(
                    'Preview ready — Enter / Space or “Load into AI Chat” · double-click also loads.',
                    true
                );
            } catch (err) {
                if (agentOpsWorkPaused()) return;
                showOpsSessionPreview([], String(err), null);
                showOpsSessionStatus(String(err), false);
            }
        });
        btn.title = 'Open in Sessions · preview live chat · load into AI Chat from that tab';
        body.appendChild(btn);
    });
}

/** Overview Knowledge card: ok/warn/bad wash (health Version session-file count parity). */
function setOverviewKnowledgeStatus(files) {
    const card = document.getElementById('ops-overview-knowledge');
    if (!card) return;
    card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
    const rows = Array.isArray(files) ? files : [];
    if (!rows.length) {
        // Idle Knowledge is calm (Quiet shelf parity) — empty vault is Ready, not amber warn.
        card.classList.add('ops-health-ok');
        card.title = 'Quiet vault — soul and memory show up when agents write them';
        return;
    }
    const n = rows.length;
    const fileLabel = n === 1 ? '1 knowledge file' : `${n} knowledge files`;
    if (n >= 40) {
        card.classList.add('ops-health-warn');
        card.title = `${fileLabel} — vault is getting crowded`;
        return;
    }
    card.classList.add('ops-health-ok');
    card.title = fileLabel;
}

function renderOverviewKnowledge(files) {
    const body = document.getElementById('ops-overview-knowledge-body');
    if (!body) return;
    body.innerHTML = '';
    setOverviewKnowledgeStatus(files);
    if (!files || !files.length) {
        // Design-review feature-agent-ops: warm Knowledge empty (Quiet shelf parity; drop stacked "No knowledge…").
        paintOpsOverviewHeadCount('ops-overview-knowledge', 'Quiet', { zero: true });
        body.innerHTML = opsOverviewEmptyHtml(
          'Quiet for now — soul and memory land here when agents write them',
          'memory',
          'Open Knowledge',
          'Quiet vault'
        );
        return;
    }
    const sorted = [...files].sort((a, b) => (b.modified_ms || 0) - (a.modified_ms || 0));
    paintOpsOverviewHeadCount('ops-overview-knowledge', `${files.length} files`);
    sorted.slice(0, 4).forEach((f) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ops-row';
        // Empty kind / age / name: match run meta "Unknown".
        const kind = String(f.kind || '').trim() || 'Unknown';
        const fileTitle = String(f.name || '').trim() || 'Unknown';
        btn.innerHTML = `<div><div class="ops-row-title">${escapeHtml(fileTitle)}</div><div class="ops-row-meta">${escapeHtml(kind)} · ${fmtAge(f.modified_ms)}</div></div>`;
        btn.addEventListener('click', async () => {
            body.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            btn.classList.add('is-selected');
            const kindFilter = String(f.kind || '').toLowerCase();
            setOpsMemoryKindFilter(kindFilter === 'discord' ? 'discord' : 'core');
            selectOpsTab('memory');
            const matchTitle = fileTitle === 'Unknown' ? '' : fileTitle;
            const list = document.getElementById('ops-memory-list');
            list?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            list?.querySelectorAll('.ops-row').forEach((row) => {
                const title = row.querySelector('.ops-row-title');
                if (title && title.textContent === matchTitle) {
                    row.classList.add('is-selected');
                    row.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
                }
            });
            const preview = document.getElementById('ops-memory-preview');
            const copyPath = f.path || (fileTitle === 'Unknown' ? '' : fileTitle);
            const label = fileTitle === 'Unknown' ? (f.path || 'knowledge') : fileTitle;
            try {
                const text = await invoke('read_memory_file', { path: f.path });
                // Alt-tab during knowledge read: drop preview paint (#14).
                if (agentOpsWorkPaused()) return;
                const bodyText = String(text || '').slice(0, 12000);
                if (preview) {
                    preview.hidden = false;
                    preview.textContent = bodyText;
                }
                setOpsMemoryCopyChip(copyPath);
                const loadBody = bodyText.trim();
                if (loadBody) {
                    opsMemoryLoadText = `Knowledge: ${label}\n\n${loadBody}`;
                    setOpsMemoryLoadChatVisible(true);
                    showOpsMemoryLoadStatus(
                        'Preview ready — Enter / Space or “Load into AI Chat” · double-click also loads.',
                        true
                    );
                } else {
                    opsMemoryLoadText = null;
                    setOpsMemoryLoadChatVisible(false);
                    showOpsMemoryLoadStatus('File is empty.', false);
                }
            } catch (err) {
                if (agentOpsWorkPaused()) return;
                if (preview) {
                    preview.hidden = false;
                    preview.textContent = String(err);
                }
                opsMemoryLoadText = null;
                setOpsMemoryCopyChip(null);
                setOpsMemoryLoadChatVisible(false);
                showOpsMemoryLoadStatus(String(err), false);
            }
        });
        btn.title = 'Open in Knowledge · preview file · load into AI Chat from that tab';
        body.appendChild(btn);
    });
}

/** Overview Recent card: ok/warn/bad wash (health Last delivery age parity). */
function setOverviewRecentStatus(files) {
    const card = document.getElementById('ops-overview-recent');
    if (!card) return;
    card.classList.remove('ops-health-ok', 'ops-health-warn', 'ops-health-bad');
    const rows = Array.isArray(files) ? files : [];
    if (!rows.length) {
        // Idle Recent is calm (Quiet desk parity) — empty shelf is Ready, not amber warn.
        card.classList.add('ops-health-ok');
        card.title = 'Quiet shelf — session memory shows up after chats land';
        return;
    }
    const newestMs = rows.reduce((max, f) => {
        const m = Number(f?.modified_ms) || 0;
        return m > max ? m : max;
    }, 0);
    const n = rows.length;
    const chatLabel = n === 1 ? '1 recent chat' : `${n} recent chats`;
    if (!newestMs) {
        card.classList.add('ops-health-warn');
        card.title = `${chatLabel} — age unknown`;
        return;
    }
    const ageMs = Date.now() - newestMs;
    const dayMs = 24 * 60 * 60 * 1000;
    const ageLabel = fmtAge(newestMs);
    if (ageMs >= 0 && ageMs < dayMs) {
        card.classList.add('ops-health-ok');
        card.title = `${chatLabel} · newest ${ageLabel}`;
        return;
    }
    if (ageMs >= 7 * dayMs) {
        card.classList.add('ops-health-bad');
        card.title = `${chatLabel} — newest is ${ageLabel} (stale)`;
        return;
    }
    card.classList.add('ops-health-warn');
    card.title = `${chatLabel} · newest ${ageLabel}`;
}

function renderOverviewRecent(files) {
    const body = document.getElementById('ops-overview-recent-body');
    if (!body) return;
    body.innerHTML = '';
    setOverviewRecentStatus(files);
    if (!files || !files.length) {
        // Design-review feature-agent-ops: warm Recent empty (Quiet desk parity; drop stacked "No recent…").
        paintOpsOverviewHeadCount('ops-overview-recent', 'Quiet', { zero: true });
        body.innerHTML = opsOverviewEmptyHtml(
          'Quiet for now — session memory lands here after Discord chats',
          'sessions',
          'Open Sessions',
          'Quiet shelf'
        );
        return;
    }
    paintOpsOverviewHeadCount(
        'ops-overview-recent',
        `${Math.min(5, files.length)} of ${files.length}`
    );
    files.slice(0, 5).forEach((f) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ops-row';
        // Empty source / age / title: match Live source "None yet" (bare Unknown reads cold).
        const sourceHint = String(f.source_hint || '').trim() || 'None yet';
        const fileTitle = String(f.slug || f.name || '').trim() || 'None yet';
        btn.innerHTML = `<div><div class="ops-row-title">${escapeHtml(fileTitle)}</div><div class="ops-row-meta">${escapeHtml(sourceHint)} · ${fmtAge(f.modified_ms)}</div></div>`;
        btn.addEventListener('click', async () => {
            body.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            btn.classList.add('is-selected');
            selectOpsTab('sessions');
            setOpsSessionKindFilter('files');
            const matchTitle = fileTitle === 'None yet' ? '' : fileTitle;
            const list = document.getElementById('ops-session-files');
            const liveList = document.getElementById('ops-live-sessions');
            liveList?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            list?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            let matchedRow = null;
            list?.querySelectorAll('.ops-row').forEach((row) => {
                const title = row.querySelector('.ops-row-title');
                if (title && title.textContent === matchTitle) {
                    matchedRow = row;
                    row.classList.add('is-selected');
                    row.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
                }
            });
            try {
                const msgs = await invoke('read_session_file_messages', { path: f.path });
                // Alt-tab during session-file read: drop preview paint (#14).
                if (agentOpsWorkPaused()) return;
                const copyId = fileTitle === 'None yet' ? '' : fileTitle;
                if (msgs && msgs.length) {
                    if (matchedRow) markOpsSessionRowSelected(matchedRow);
                    showOpsSessionPreview(msgs, fileTitle === 'None yet' ? '' : f.name, copyId);
                    showOpsSessionStatus(
                        'Preview ready — Enter / Space or “Load into AI Chat” · double-click also loads.',
                        true
                    );
                } else {
                    const text = await invoke('read_session_file', { path: f.path });
                    if (agentOpsWorkPaused()) return;
                    const preview = document.getElementById('ops-session-preview');
                    const loadBtn = document.getElementById('ops-session-load-chat');
                    if (preview) {
                        preview.hidden = false;
                        preview.textContent = text.slice(0, 12000);
                    }
                    opsSessionLoadRows = null;
                    if (loadBtn) loadBtn.hidden = true;
                    setOpsSessionCopyChip(copyId);
                    showOpsSessionStatus('No messages to load — raw file preview only.', false);
                }
            } catch (err) {
                if (agentOpsWorkPaused()) return;
                showOpsSessionPreview([], String(err), null);
                showOpsSessionStatus(String(err), false);
            }
        });
        btn.title = 'Open in Sessions · preview chat · load into AI Chat from that tab';
        body.appendChild(btn);
    });
}

/** Show full schedule or delivery text (rows truncate task/summary). */
function showOpsSchedulePreview(text, copyValue, loadText) {
    // Alt-tab during schedule/delivery open: do not mount preview DOM (#14).
    if (agentOpsWorkPaused()) return;
    const preview = document.getElementById('ops-schedule-preview');
    if (!preview) return;
    const body = String(text || '').trim();
    if (!body) {
        preview.hidden = true;
        preview.textContent = '';
        opsScheduleLoadText = null;
        setOpsScheduleCopyChip(null);
        setOpsScheduleLoadChatVisible(false);
        showOpsScheduleLoadStatus('', true);
        return;
    }
    preview.hidden = false;
    preview.textContent = body.slice(0, 12000);
    setOpsScheduleCopyChip(copyValue);
    const q = String(loadText || '').trim();
    // Empty task/summary placeholders are not loadable (match "None yet" calm).
    opsScheduleLoadText = q && q !== 'None yet' ? q : null;
    setOpsScheduleLoadChatVisible(!!opsScheduleLoadText);
    if (opsScheduleLoadText) {
        showOpsScheduleLoadStatus('Preview ready — Enter / Space or “Load into AI Chat” · double-click also loads.', true);
    } else {
        showOpsScheduleLoadStatus('', true);
    }
}

/** Load-into-chat control under the Schedules preview (Sessions/Runs parity). */
function ensureOpsScheduleLoadChatBtn() {
    let el = document.getElementById('ops-schedules-load-chat');
    if (el) return el;
    const preview = document.getElementById('ops-schedule-preview');
    if (!preview || !preview.parentNode) return null;
    el = document.createElement('button');
    el.type = 'button';
    el.id = 'ops-schedules-load-chat';
    el.className = 'btn-secondary ops-schedules-load-chat';
    el.hidden = true;
    el.textContent = 'Load into AI Chat';
    el.title = 'Put this schedule task or delivery summary into AI Chat (Enter / Space)';
    el.setAttribute('aria-label', 'Load schedule task into AI Chat');
    preview.parentNode.insertBefore(el, preview.nextSibling);
    el.addEventListener('click', () => loadOpsScheduleIntoChat());
    return el;
}

function setOpsScheduleLoadChatVisible(visible) {
    const el = ensureOpsScheduleLoadChatBtn();
    if (!el) return;
    el.hidden = !visible;
    if (!visible) {
        el.classList.remove('is-just-saved');
        if (!el._saveFlashOriginalLabel) {
            el.textContent = 'Load into AI Chat';
        }
    }
    refreshAllOpsPreviewRowRovingTabindex({ schedules: 'ops-schedules-load-chat' });
    ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[2]);
}

function showOpsScheduleLoadStatus(msg, ok) {
    let el = document.getElementById('ops-schedules-load-status');
    const loadBtn = ensureOpsScheduleLoadChatBtn();
    if (!el) {
        el = document.createElement('div');
        el.id = 'ops-schedules-load-status';
        el.className = 'ops-row-meta';
        el.style.margin = '6px 4px 0';
        if (loadBtn?.parentNode) {
            loadBtn.parentNode.insertBefore(el, loadBtn.nextSibling);
        }
    }
    el.textContent = msg || '';
    el.style.opacity = msg ? '0.9' : '0';
    el.style.color = ok === false ? 'rgba(200,60,60,0.95)' : '';
}

/** Put the previewed schedule task or delivery summary into AI Chat. */
function loadOpsScheduleIntoChat() {
    const loadBtn = ensureOpsScheduleLoadChatBtn();
    if (loadBtn?.classList.contains('is-just-saved')) return;
    const q = String(opsScheduleLoadText || '').trim();
    if (!q) {
        showOpsScheduleLoadStatus('Select a schedule or delivery with text first.', false);
        return;
    }
    const aiOff =
        document.getElementById('icon-ollama')?.style.pointerEvents === 'none' ||
        document.getElementById('ollama-section')?.style.display === 'none';
    if (aiOff) {
        showOpsScheduleLoadStatus('Enable local AI agent in Settings to load into chat.', false);
        return;
    }
    const input = document.getElementById('chat-input');
    if (!input) {
        showOpsScheduleLoadStatus('AI Chat input not ready — open AI Chat once, then retry.', false);
        return;
    }
    input.value = q;
    try {
        input.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (_) {
        /* ignore */
    }
    const section = document.querySelector('.ollama-section');
    const themeCollapsed =
        section?.classList.contains('collapsed') ||
        localStorage.getItem('ollama_collapsed') === 'true';
    if (themeCollapsed) {
        document.getElementById('ollama-header')?.click();
    }
    const content = document.getElementById('ollama-content');
    const btn = document.getElementById('ollama-collapse-btn');
    if (content) {
        content.classList.remove('collapsed');
        if (content.style.display === 'none') content.style.display = '';
    }
    if (section) section.classList.remove('collapsed');
    if (btn) btn.textContent = '−';
    section?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    setTimeout(() => {
        input.focus();
        try {
            const len = input.value.length;
            input.setSelectionRange(len, len);
        } catch (_) {
            /* ignore */
        }
    }, 80);
    showOpsScheduleLoadStatus('Loaded into AI Chat.', true);
    if (loadBtn && !loadBtn.hidden) {
        if (typeof window.flashSaveButton === 'function') {
            window.flashSaveButton(loadBtn, { savedLabel: 'Loaded', durationMs: 1600 });
        } else {
            const idle = loadBtn.textContent || 'Load into AI Chat';
            loadBtn.classList.add('is-just-saved');
            loadBtn.textContent = 'Loaded';
            setTimeout(() => {
                loadBtn.classList.remove('is-just-saved');
                loadBtn.textContent = idle;
            }, 1600);
        }
    }
}

/** Click-to-copy schedule id above the Schedules preview (Copied flash). */
function ensureOpsScheduleCopyChip() {
    let el = document.getElementById('ops-schedule-copy-chip');
    if (el) return el;
    const preview = document.getElementById('ops-schedule-preview');
    if (!preview || !preview.parentNode) return null;
    el = document.createElement('button');
    el.type = 'button';
    el.id = 'ops-schedule-copy-chip';
    el.className = 'ops-session-copy-chip ops-schedule-copy-chip';
    el.hidden = true;
    el.setAttribute('aria-label', 'Copy schedule id');
    preview.parentNode.insertBefore(el, preview);
    el.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (el.classList.contains('is-just-saved')) return;
        const value = el.dataset.copyValue || '';
        if (!value) return;
        const ok = await copyOpsTextToClipboard(value);
        if (!ok) return;
        if (typeof window.flashSaveButton === 'function') {
            window.flashSaveButton(el, { savedLabel: 'Copied', durationMs: 1600 });
        } else {
            const idle = el._saveFlashOriginalLabel || value;
            el._saveFlashOriginalLabel = idle;
            el.classList.add('is-just-saved');
            el.textContent = 'Copied';
            clearTimeout(el._saveFlashTimer);
            el._saveFlashTimer = setTimeout(() => {
                el.classList.remove('is-just-saved');
                el.textContent = idle;
                el._saveFlashOriginalLabel = null;
                el._saveFlashTimer = null;
            }, 1600);
        }
    });
    el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            el.click();
        }
    });
    return el;
}

function setOpsScheduleCopyChip(copyValue) {
    const el = ensureOpsScheduleCopyChip();
    if (!el) return;
    const value = String(copyValue || '').trim();
    if (!value || value === '—' || value === 'Unknown' || value === '(no id)') {
        el.hidden = true;
        el.dataset.copyValue = '';
        el.classList.remove('is-just-saved');
        el.textContent = '';
        refreshAllOpsPreviewRowRovingTabindex({ schedules: 'ops-schedule-copy-chip' });
        ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[2]);
        return;
    }
    el.hidden = false;
    el.dataset.copyValue = value;
    el.title = 'Click to copy schedule id (c)';
    el.setAttribute('aria-label', `Copy ${value}`);
    if (!el.classList.contains('is-just-saved')) {
        el.textContent = value;
        el._saveFlashOriginalLabel = value;
    }
    refreshAllOpsPreviewRowRovingTabindex({ schedules: 'ops-schedule-copy-chip' });
    ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[2]);
}

function formatOpsSchedulePreview(s) {
    // Empty id / task: match list "Unknown" / "None yet" (bare (no id)/(empty task) reads like missing data).
    const id = s?.id || 'Unknown';
    // Empty when / next: match health Next schedule "None yet".
    const when = s?.cron ? `cron ${s.cron}` : s?.at ? `at ${s.at}` : 'None yet';
    const next = s?.next_run || s?.nextRun || 'None yet';
    const task = String(s?.task || '').trim() || 'None yet';
    return `Schedule: ${id}\nWhen: ${when}\nNext: ${next}\n\nTask:\n${task}`;
}

function formatOpsDeliveryPreview(d) {
    // Empty schedule id: match schedule list "Unknown" (bare "schedule" reads like missing data).
    const id = String(d?.schedule_id || '').trim() || 'Unknown';
    // Empty when: match health Last delivery "None yet" (bare em dash reads like missing data).
    const utc = d?.utc || 'None yet';
    const t = d?.utc ? Date.parse(d.utc) : NaN;
    const age = !Number.isNaN(t) ? fmtAge(t) : '';
    const whenLine = age ? `${utc} (${age})` : utc;
    // Empty summary: match schedule task "None yet".
    const summary = String(d?.summary || '').trim() || 'None yet';
    return `Delivery: ${id}\nWhen: ${whenLine}\n\nSummary:\n${summary}`;
}

function renderOpsSchedulesTab(schedules, deliveries) {
    const list = document.getElementById('ops-schedules-list');
    const delList = document.getElementById('ops-deliveries-list');
    showOpsSchedulePreview('');
    const schedAll = schedules || [];
    const schedFiltered = schedAll.filter((s) => {
        const when = s.cron ? `cron ${s.cron}` : s.at ? `at ${s.at}` : '';
        return schedulesRowMatchesFilter(
            `${s.id || ''} ${when} ${s.next_run || s.nextRun || ''} ${s.task || ''}`
        );
    });
    const delAll = deliveries || [];
    const delFiltered = delAll.filter((d) =>
        schedulesRowMatchesFilter(`${d.schedule_id || ''} ${d.summary || ''} ${d.utc || ''}`)
    );
    if (list) {
        list.innerHTML = '';
        if (!schedAll.length) {
            // Tab empty title matches Overview Quiet board (v0.1.3140).
            list.innerHTML = opsTabEmptyHtml(
              'Quiet board',
              'Quiet for now — cron and at-jobs land here when you add them'
            );
        } else if (!schedFiltered.length) {
            list.innerHTML = opsFilterMissHtml(
              'Nothing matches this filter. Click Clear filter for All',
              'schedules'
            );
        } else {
            schedFiltered.forEach((s) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'ops-row';
                // Empty id: match Overview schedule "Unknown".
                const id = s.id || 'Unknown';
                // Empty when / next: match health Next schedule "None yet".
                const when = s.cron ? `cron ${s.cron}` : s.at ? `at ${s.at}` : 'None yet';
                const next = s.next_run || s.nextRun || 'None yet';
                // Empty task: match schedule preview "None yet" (bare blank meta reads like missing data).
                const task = String(s.task || '').trim() || 'None yet';
                btn.innerHTML = `<div><div class="ops-row-title">${escapeHtml(id)}</div><div class="ops-row-meta">${escapeHtml(when)} · next ${escapeHtml(next)}</div><div class="ops-row-meta">${escapeHtml(task.slice(0, 80))}${task.length > 80 ? '…' : ''}</div></div>`;
                setOpsRowCopyValue(btn, id === 'Unknown' ? '' : s.id);
                btn.title = 'Click to preview · c copies id · Enter / Space / double-click to load task into AI Chat';
                const openPreview = () => {
                    list.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
                    delList?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
                    btn.classList.add('is-selected');
                    const task = String(s?.task || '').trim();
                    showOpsSchedulePreview(formatOpsSchedulePreview(s), s.id || '', task);
                };
                btn.addEventListener('click', openPreview);
                btn.addEventListener('dblclick', (e) => {
                    e.preventDefault();
                    openPreview();
                    loadOpsScheduleIntoChat();
                });
                list.appendChild(btn);
            });
        }
    }
    if (delList) {
        delList.innerHTML = '';
        if (!delAll.length) {
            // Empty tray — deliveries empty (Empty ledger / Quiet board parity; drop cold "No deliveries yet").
            delList.innerHTML = opsTabEmptyHtml(
              'Empty tray',
              'Quiet for now — delivery results land here after a schedule runs'
            );
        } else if (!delFiltered.length) {
            delList.innerHTML = opsFilterMissHtml(
              'Nothing matches this filter. Click Clear filter for All',
              'schedules'
            );
        } else {
            delFiltered.slice(0, 8).forEach((d) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'ops-row';
                const t = d.utc ? Date.parse(d.utc) : NaN;
                // Empty when: match health Last delivery "None yet".
                const age = !Number.isNaN(t) ? fmtAge(t) : d.utc || 'None yet';
                // Empty summary: match delivery preview "None yet" (bare blank after · reads like missing data).
                const summary = String(d.summary || '').trim() || 'None yet';
                // Empty schedule id: match schedule list "Unknown" (bare "schedule" reads like missing data).
                const delId = String(d.schedule_id || '').trim() || 'Unknown';
                btn.innerHTML = `<div><div class="ops-row-title">${escapeHtml(delId)}</div><div class="ops-row-meta">${escapeHtml(age)} · ${escapeHtml(summary.slice(0, 72))}${summary.length > 72 ? '…' : ''}</div></div>`;
                setOpsRowCopyValue(btn, delId === 'Unknown' ? '' : d.schedule_id);
                btn.title = 'Click to preview · c copies id · Enter / Space / double-click to load summary into AI Chat';
                const openPreview = () => {
                    delList.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
                    list?.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
                    btn.classList.add('is-selected');
                    const summary = String(d?.summary || '').trim();
                    showOpsSchedulePreview(formatOpsDeliveryPreview(d), d.schedule_id || '', summary);
                };
                btn.addEventListener('click', openPreview);
                btn.addEventListener('dblclick', (e) => {
                    e.preventDefault();
                    openPreview();
                    loadOpsScheduleIntoChat();
                });
                delList.appendChild(btn);
            });
        }
    }
    paintOpsFilterMatch(
        'ops-schedules-filter',
        (() => {
            if (opsSchedulesKindFilter === 'jobs') return schedAll.length;
            if (opsSchedulesKindFilter === 'deliveries') return delAll.length;
            return schedAll.length + delAll.length;
        })(),
        (() => {
            if (opsSchedulesKindFilter === 'jobs') return schedFiltered.length;
            if (opsSchedulesKindFilter === 'deliveries') return delFiltered.length;
            return schedFiltered.length + delFiltered.length;
        })(),
        opsSchedulesFilterQ
    );
    paintOpsSchedulesKindChips();
    applyOpsSchedulesKindVisibility();
}

/** Focusable refresh-row items in DOM order (Refresh · Refresh digest · Updated when visible). */
function getOpsRefreshRowItems() {
    const row = document.querySelector('.ops-refresh-row');
    if (!row) return [];
    const items = [];
    const refresh = document.getElementById('ops-refresh-btn');
    const digest = document.getElementById('ops-digest-refresh-btn');
    const updated = document.getElementById('ops-updated-ago');
    if (refresh && !refresh.hidden) items.push(refresh);
    if (digest && !digest.hidden) items.push(digest);
    if (updated && !updated.hidden && (updated.textContent || '').trim()) {
        if (!updated.getAttribute('role')) updated.setAttribute('role', 'button');
        if (!updated.getAttribute('tabindex')) updated.tabIndex = -1;
        if (!updated.title || updated.title.indexOf('Enter') < 0) {
            updated.title = `${updated.title || 'Last refresh'} · Enter / Space refreshes`;
        }
        items.push(updated);
    }
    return items.filter((el) => {
        if (!el || el.hidden) return false;
        return el.getClientRects().length > 0 || el.offsetParent !== null || row.contains(el);
    });
}

function refreshOpsRefreshRowRovingTabindex(preferred) {
    const items = getOpsRefreshRowItems();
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

/** Theme HTML ships the hint under Refresh · Refresh digest · Updated. Create it only on older shells. */
function ensureOpsRefreshRowKbHint() {
    const row = document.querySelector('.ops-refresh-row');
    if (!row) return;
    let hint = document.getElementById('ops-refresh-row-kb-hint');
    if (!hint) {
        hint = document.createElement('div');
        hint.id = 'ops-refresh-row-kb-hint';
        hint.className = 'ops-refresh-row-kb-hint';
        hint.setAttribute('aria-hidden', 'true');
        row.appendChild(hint);
    }
    if (hint.parentElement !== row) {
        row.appendChild(hint);
    }
    /* Design-review feature-agent-ops: shorter, warmer refresh-row hint (KISS). */
    hint.textContent =
        'Tab Refresh · digest · Updated · ← → / h l · Home/End · Enter / Space runs it';
}

/**
 * Refresh-row toolbar keyboard — focus Refresh · Refresh digest · Updated,
 * then ←→ / h l / Home/End (tab-bar / health-strip parity). Enter/Space keeps
 * existing button activate; Updated stamp triggers full refresh.
 */
function ensureOpsRefreshRowToolbarKeyboard() {
    const row = document.querySelector('.ops-refresh-row');
    if (!row) return;
    ensureOpsRefreshRowKbHint();
    refreshOpsRefreshRowRovingTabindex();
    if (row.dataset.opsRefreshRowKbWired === '1') return;
    row.dataset.opsRefreshRowKbWired = '1';
    if (!row.getAttribute('role')) {
        row.setAttribute('role', 'toolbar');
    }
    if (!row.getAttribute('aria-label')) {
        row.setAttribute('aria-label', 'Agent Ops refresh controls');
    }
    row.addEventListener('focusin', (e) => {
        const items = getOpsRefreshRowItems();
        if (items.includes(e.target)) refreshOpsRefreshRowRovingTabindex(e.target);
    });
    row.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const items = getOpsRefreshRowItems();
        if (!items.length) return;
        const idx = items.indexOf(document.activeElement);
        if (idx < 0) return;
        if (e.key === 'Enter' || e.key === ' ') {
            const el = items[idx];
            if (el?.id === 'ops-updated-ago') {
                e.preventDefault();
                e.stopPropagation();
                refreshAgentOps({ userTriggered: true });
            }
            return;
        }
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
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (next === idx) return;
        refreshOpsRefreshRowRovingTabindex(items[next]);
        items[next].focus();
    });
}

/**
 * Keep Refresh / Updated under the health strip (not buried under tab panels).
 * Theme HTML ships the row there. Move it only when an older shell left it at the bottom.
 */
function ensureOpsRefreshRowPlacement() {
    const row = document.querySelector('.ops-refresh-row');
    const health = document.getElementById('ops-health-row');
    if (!row || !health) return null;
    if (health.nextElementSibling === row) return row;
    health.insertAdjacentElement('afterend', row);
    row.classList.add('ops-refresh-row-top');
    return row;
}

/**
 * Relative age stamp beside Refresh so operators see Command Center freshness.
 * Theme HTML ships None yet. Create the stamp only when an older shell omitted it.
 * Keep it visible so a later refresh does not grow the row.
 */
function ensureOpsUpdatedAgo() {
    ensureOpsRefreshRowPlacement();
    const row = document.querySelector('.ops-refresh-row');
    if (!row) return null;
    let el = document.getElementById('ops-updated-ago');
    if (el) return el;
    el = document.createElement('span');
    el.id = 'ops-updated-ago';
    el.className = 'ops-row-meta ops-updated-ago';
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('role', 'button');
    el.tabIndex = -1;
    el.textContent = 'None yet';
    el.title = 'No refresh yet · Enter / Space refreshes';
    row.appendChild(el);
    return el;
}

function paintOpsUpdatedAgo() {
    const el = ensureOpsUpdatedAgo();
    if (!el) return;
    if (!el.getAttribute('role')) el.setAttribute('role', 'button');
    if (el.tabIndex !== 0 && el.tabIndex !== -1) el.tabIndex = -1;
    if (!opsLastRefreshMs) {
        el.hidden = false;
        el.textContent = 'None yet';
        el.title = 'No refresh yet · Enter / Space refreshes';
        refreshOpsRefreshRowRovingTabindex();
        return;
    }
    const age = fmtAge(opsLastRefreshMs) || 'just now';
    el.hidden = false;
    el.textContent = `Updated ${age}`;
    const when = new Date(opsLastRefreshMs).toLocaleTimeString();
    el.title = `Last refresh ${when} · Enter / Space refreshes`;
    refreshOpsRefreshRowRovingTabindex();
}

function markOpsRefreshedAt(ms) {
    opsLastRefreshMs = ms || Date.now();
    paintOpsUpdatedAgo();
    if (opsUpdatedAgoTimer) return;
    opsUpdatedAgoTimer = setInterval(() => {
        // Prefer shared pause — macOS alt-tab often keeps visibilityState=visible (#14).
        if (agentOpsWorkPaused() || !opsLastRefreshMs) return;
        paintOpsUpdatedAgo();
    }, 3_600_000);
}

function setOpsRefreshBusy(busy) {
    const btn = document.getElementById('ops-refresh-btn');
    if (!btn) return;
    if (opsRefreshFlashTimer) {
        clearTimeout(opsRefreshFlashTimer);
        opsRefreshFlashTimer = null;
    }
    btn.classList.remove('is-just-saved');
    if (!btn.dataset.idleLabel) {
        btn.dataset.idleLabel = btn.textContent || 'Refresh';
    }
    if (busy) {
        btn.disabled = true;
        btn.textContent = 'Refreshing…';
        btn.title = 'Refresh in progress';
    } else {
        btn.disabled = false;
        btn.textContent = btn.dataset.idleLabel || 'Refresh';
        btn.title = 'Refresh Agent Ops';
    }
}

function flashOpsRefreshed() {
    const btn = document.getElementById('ops-refresh-btn');
    if (!btn) return;
    if (opsRefreshFlashTimer) {
        clearTimeout(opsRefreshFlashTimer);
        opsRefreshFlashTimer = null;
    }
    const idle = btn.dataset.idleLabel || 'Refresh';
    btn.disabled = false;
    btn.classList.add('is-just-saved');
    btn.textContent = 'Refreshed';
    btn.title = 'Refresh complete';
    opsRefreshFlashTimer = setTimeout(() => {
        btn.classList.remove('is-just-saved');
        btn.textContent = idle;
        btn.title = 'Refresh Agent Ops';
        opsRefreshFlashTimer = null;
    }, 1600);
}

async function refreshAgentOps(opts = {}) {
    const userTriggered = !!opts.userTriggered;
    const healthRow = document.getElementById('ops-health-row');
    if (opsRefreshInFlight) return;
    // Auto refresh while parked: skip the IPC fan-out (#14). Manual Refresh still runs.
    if (!userTriggered && agentOpsWorkPaused()) return;
    opsRefreshInFlight = true;
    if (userTriggered) setOpsRefreshBusy(true);
    let ok = false;
    try {
        // Batched IPC so auto-refresh can abort between batches after alt-tab (#14).
        // Manual Refresh still runs the full fan-out even if focus blurs mid-flight.
        const batches = [
            [
                () => invoke('list_agents'),
                () => invoke('list_live_sessions'),
                () => invoke('list_session_files', { limit: 40 }),
            ],
            [
                () => invoke('list_memory_files'),
                () => invoke('get_runs_insights', { limit: 40 }),
                () => invoke('get_app_version').catch(() => null),
            ],
            [
                () => invoke('get_scheduler_snapshot').catch(() => null),
                () => invoke('list_scheduler_delivery_awareness').catch(() => null),
                () => invoke('list_schedules').catch(() => []),
                () => invoke('get_feature_health', { refresh: false }).catch(() => []),
                // OpenClaw session serialization — busy Discord/UI turns (not digester open).
                () => invoke('get_operator_task_pressure_summary').catch(() => null),
            ],
        ];
        const collected = [];
        for (const batch of batches) {
            if (!userTriggered && agentOpsWorkPaused()) return;
            collected.push(...(await Promise.all(batch.map((fn) => fn()))));
        }
        const [
            agents,
            live,
            files,
            memory,
            insights,
            version,
            sched,
            deliveries,
            schedules,
            features,
            pressure,
        ] = collected;
        // Alt-tab during Agent Ops IPC: drop the big DOM rebuild (#14).
        if (agentOpsWorkPaused()) {
            return;
        }
        const redmine = (features || []).find(
            (h) => String(h.name || '').toLowerCase() === 'redmine'
        );
        const ollama = (features || []).find(
            (h) => String(h.name || '').toLowerCase() === 'ollama'
        );
        const brave = (features || []).find((h) =>
            String(h.name || '').toLowerCase().includes('brave')
        );
        const browser = (features || []).find((h) =>
            String(h.name || '').toLowerCase().includes('browser')
        );
        const mcp = (features || []).find(
            (h) => String(h.name || '').toLowerCase() === 'mcp'
        );
        const cursor = (features || []).find((h) =>
            String(h.name || '').toLowerCase().includes('cursor')
        );
        const perplexity = (features || []).find((h) =>
            String(h.name || '').toLowerCase().includes('perplexity')
        );
        const mastodon = (features || []).find((h) =>
            String(h.name || '').toLowerCase() === 'mastodon'
        );
        const telegram = (features || []).find((h) =>
            String(h.name || '').toLowerCase() === 'telegram'
        );
        const slack = (features || []).find((h) =>
            String(h.name || '').toLowerCase() === 'slack'
        );
        const signal = (features || []).find((h) =>
            String(h.name || '').toLowerCase() === 'signal'
        );
        renderOpsHealth({
            version,
            insights,
            sched,
            deliveries,
            agents,
            live,
            redmine,
            ollama,
            brave,
            browser,
            mcp,
            cursor,
            perplexity,
            mastodon,
            telegram,
            slack,
            signal,
            sessionFiles: files || [],
            pressure,
        });
        opsAgentsCache = agents || [];
        renderOverviewAgents(opsAgentsCache);
        renderOverviewSchedules(schedules || [], deliveries || []);
        renderOverviewLive(live || [], insights, pressure);
        renderOverviewKnowledge(memory || []);
        renderOverviewRecent(files || []);
        renderOverviewRuns(insights);
        renderOverviewDigest(insights);
        opsSchedulesCache = schedules || [];
        opsDeliveriesCache = deliveries || [];
        renderOpsSchedulesTab(opsSchedulesCache, opsDeliveriesCache);
        renderOpsAgents(opsAgentsCache);
        opsLiveCache = live || [];
        opsSessionFilesCache = files || [];
        renderOpsLive(opsLiveCache);
        renderOpsSessionFiles(opsSessionFilesCache);
        opsMemoryCache = memory || [];
        renderOpsMemory(opsMemoryCache);
        opsRunsInsightsCache = insights;
        renderOpsRuns(opsRunsInsightsCache);
        paintOpsTabCounts({
            agents: (opsAgentsCache || []).length,
            sessions: (opsLiveCache || []).length + (opsSessionFilesCache || []).length,
            schedules: (opsSchedulesCache || []).length,
            memory: (opsMemoryCache || []).length,
            runs: Array.isArray(insights?.recent)
                ? insights.recent.length
                : Number(insights?.turns) || 0,
        });
        ok = true;
    } catch (err) {
        console.warn('[Agent Ops]', err);
        if (healthRow) {
            // Refresh fail: match health first paint "None yet" (bare Unavailable reads cold).
            setText('ops-health-version', 'None yet');
            setText('ops-health-discord', String(err).slice(0, 40) || 'None yet');
        }
    } finally {
        opsRefreshInFlight = false;
        if (ok) markOpsRefreshedAt(Date.now());
        if (userTriggered) {
            setOpsRefreshBusy(false);
            if (ok) flashOpsRefreshed();
        }
    }
}

function renderOpsAgents(agents) {
    const list = document.getElementById('ops-agents-list');
    list.innerHTML = '';
    const all = agents || [];
    ensureOpsAgentsEnabledChips();
    const kindPool = all.filter(agentsRowMatchesEnabled);
    const filtered = kindPool.filter((a) =>
        agentsRowMatchesFilter(
            `${a.name || ''} ${a.slug || ''} ${a.id || ''} ${a.model || ''} ${a.enabled ? 'on' : 'off'} ${a.orchestrator ? 'orchestrator' : ''}`
        )
    );
    if (!all.length) {
        list.innerHTML = opsTabEmptyHtml(
          'Empty roster',
          'Add folders under ~/.mac-stats/agents when you are ready'
        );
        paintOpsFilterMatch('ops-agents-filter', 0, 0, opsAgentsFilterQ);
        paintOpsAgentsEnabledChips();
        return;
    }
    if (!filtered.length) {
        list.innerHTML = opsFilterMissHtml(
          'Nothing matches this filter. Click Clear filter for All',
          'agents'
        );
        paintOpsFilterMatch('ops-agents-filter', kindPool.length, 0, opsAgentsFilterQ);
        paintOpsAgentsEnabledChips();
        return;
    }
    filtered.forEach((a) => {
        const row = document.createElement('div');
        row.className = 'ops-row';
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
        // Empty name / slug: match Live "Unknown" (bare blank reads like missing data).
        const slug = String(a.slug || a.id || '').trim() || 'Unknown';
        const title = String(a.name || '').trim() || slug;
        const on = !!a.enabled;
        row.innerHTML =
            `<div><div class="ops-row-title">${escapeHtml(title)} <span class="ops-row-meta">· ${escapeHtml(slug)}</span></div>` +
            `<div class="ops-row-meta">${escapeHtml(a.model || 'default model')}${a.orchestrator ? ' · orchestrator' : ''}</div></div>` +
            `<button type="button" class="ops-badge ${on ? '' : 'off'}" data-ops-agent-toggle="${escapeHtml(a.id)}" aria-pressed="${on ? 'true' : 'false'}" title="${on ? 'Turn agent off' : 'Turn agent on'}">${on ? 'on' : 'off'}</button>`;
        setOpsRowCopyValue(row, slug === 'Unknown' ? '' : slug);
        const toggle = row.querySelector('[data-ops-agent-toggle]');
        if (toggle) {
            toggle.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                void toggleOpsAgentEnabled(a.id, !!a.enabled);
            });
        }
        const openRow = () => {
            list.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            row.classList.add('is-selected');
            openOpsAgent(a.id);
        };
        row.addEventListener('click', (e) => {
            if (e.target.closest && e.target.closest('[data-ops-agent-toggle]')) return;
            openRow();
        });
        row.addEventListener('keydown', (e) => {
            if (e.target.closest && e.target.closest('[data-ops-agent-toggle]')) return;
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            openRow();
        });
        row.addEventListener('dblclick', async (e) => {
            if (e.target.closest && e.target.closest('[data-ops-agent-toggle]')) return;
            e.preventDefault();
            e.stopPropagation();
            list.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
            row.classList.add('is-selected');
            await openOpsAgent(a.id);
            loadOpsAgentIntoChat();
        });
        row.title =
            'Open agent · click on/off to enable or disable · c copies id · Enter / Space / double-click loads into AI Chat';
        list.appendChild(row);
    });
    paintOpsFilterMatch('ops-agents-filter', kindPool.length, filtered.length, opsAgentsFilterQ);
    paintOpsAgentsEnabledChips();
}

/** Flip agent enabled in agent.json via Tauri; refresh Agents list + overview. */
async function toggleOpsAgentEnabled(agentId, currentlyEnabled) {
    const id = String(agentId || '').trim();
    if (!id) return false;
    const next = !currentlyEnabled;
    const cmd = next ? 'enable_agent' : 'disable_agent';
    document.querySelectorAll(`[data-ops-agent-toggle="${CSS.escape(id)}"]`).forEach((el) => {
        el.disabled = true;
    });
    try {
        await invoke(cmd, { agentId: id });
        opsAgentsCache = (opsAgentsCache || []).map((a) =>
            a && String(a.id) === id ? { ...a, enabled: next } : a
        );
        if (opsAgentCache && String(opsAgentCache.id) === id) {
            opsAgentCache = { ...opsAgentCache, enabled: next };
            syncOpsAgentDetailEnabledUi();
        }
        renderOverviewAgents(opsAgentsCache);
        renderOpsAgents(opsAgentsCache);
        return true;
    } catch (err) {
        alert(`Could not ${next ? 'enable' : 'disable'} agent: ${err}`);
        renderOpsAgents(opsAgentsCache);
        return false;
    }
}

function syncOpsAgentDetailEnabledUi() {
    const meta = document.getElementById('ops-agent-meta');
    if (!meta || !opsAgentCache) return;
    // Empty name / slug: match Live "Unknown".
    const slug =
        String(opsAgentCache.slug || opsAgentCache.id || '').trim() || 'Unknown';
    const name = String(opsAgentCache.name || '').trim() || slug;
    meta.textContent =
        `${name} · ${slug} · ${opsAgentCache.model || 'default'} · ${opsAgentCache.enabled ? 'enabled' : 'disabled'}`;
    ensureOpsAgentEnabledToggle();
}

/** On/Off control in agent detail (same enable_agent / disable_agent path). */
function ensureOpsAgentEnabledToggle() {
    const detail = document.getElementById('ops-agent-detail');
    const meta = document.getElementById('ops-agent-meta');
    if (!detail || !meta || !opsAgentCache) return;
    let row = document.getElementById('ops-agent-meta-row');
    if (!row) {
        row = document.createElement('div');
        row.id = 'ops-agent-meta-row';
        row.className = 'ops-agent-meta-row';
        meta.replaceWith(row);
        row.appendChild(meta);
    } else if (!row.contains(meta)) {
        row.prepend(meta);
    }
    let toggle = document.getElementById('ops-agent-enabled-toggle');
    if (!toggle) {
        toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.id = 'ops-agent-enabled-toggle';
        toggle.className = 'ops-badge';
        row.appendChild(toggle);
        toggle.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!opsAgentCache) return;
            void toggleOpsAgentEnabled(opsAgentCache.id, !!opsAgentCache.enabled);
        });
    }
    const on = !!opsAgentCache.enabled;
    toggle.classList.toggle('off', !on);
    toggle.setAttribute('aria-pressed', on ? 'true' : 'false');
    toggle.title = on ? 'Turn agent off' : 'Turn agent on';
    toggle.textContent = on ? 'on' : 'off';
    toggle.disabled = false;
}

async function openOpsAgent(id) {
    try {
        opsAgentCache = await invoke('get_agent_details', { selector: id });
        document.getElementById('ops-agents-list').style.display = 'none';
        const detail = document.getElementById('ops-agent-detail');
        detail.hidden = false;
        // Empty name / slug: match Live "Unknown".
        const agentSlug =
            String(opsAgentCache.slug || opsAgentCache.id || '').trim() || 'Unknown';
        const agentName = String(opsAgentCache.name || '').trim() || agentSlug;
        document.getElementById('ops-agent-meta').textContent =
            `${agentName} · ${agentSlug} · ${opsAgentCache.model || 'default'} · ${opsAgentCache.enabled ? 'enabled' : 'disabled'}`;
        ensureOpsAgentEnabledToggle();
        setOpsAgentCopyChip(agentSlug === 'Unknown' ? '' : agentSlug);
        opsAgentFileTab = 'soul';
        opsAgentDirty = { soul: false, skill: false, mood: false };
        document.querySelectorAll('.ops-file-tab').forEach((b) => {
            b.classList.toggle('active', b.dataset.file === 'soul');
        });
        ensureOpsAgentEditor();
        ensureOpsFileTabToolbarKeyboard();
        ensureOpsAgentEditActionsToolbarKeyboard();
        refreshOpsFileTabRovingTabindex();
        refreshOpsAgentEditActionsRovingTabindex();
        renderOpsAgentPreview();
        setOpsAgentSaveStatus('');
        refreshOpsAgentLoadText();
    } catch (err) {
        opsAgentLoadText = null;
        setOpsAgentLoadChatVisible(false);
        showOpsAgentLoadStatus(String(err), false);
        alert(`Failed to load agent: ${err}`);
    }
}

function closeOpsAgentDetail() {
    const detail = document.getElementById('ops-agent-detail');
    if (detail) detail.hidden = true;
    const list = document.getElementById('ops-agents-list');
    if (list) list.style.display = '';
    opsAgentDirty = { soul: false, skill: false, mood: false };
    opsAgentLoadText = null;
    setOpsAgentSaveStatus('');
    setOpsAgentCopyChip(null);
    setOpsAgentLoadChatVisible(false);
    showOpsAgentLoadStatus('', true);
    const editor = document.getElementById('ops-agent-preview');
    if (editor) editor.classList.remove('is-dirty');
    const saveBtn = document.getElementById('ops-agent-save');
    if (saveBtn) saveBtn.disabled = true;
}

/** Ensure agent detail uses an editable textarea + Save (themes may still ship a read-only <pre>). */
function ensureOpsAgentEditor() {
    const detail = document.getElementById('ops-agent-detail');
    if (!detail) return;
    let editor = document.getElementById('ops-agent-preview');
    if (editor && editor.tagName === 'PRE') {
        const ta = document.createElement('textarea');
        ta.className = 'ops-preview ops-agent-editor';
        ta.id = 'ops-agent-preview';
        ta.spellcheck = false;
        ta.setAttribute('aria-label', 'Agent soul, skill, or mood');
        editor.replaceWith(ta);
        editor = ta;
    } else if (!editor) {
        editor = document.createElement('textarea');
        editor.className = 'ops-preview ops-agent-editor';
        editor.id = 'ops-agent-preview';
        editor.spellcheck = false;
        editor.setAttribute('aria-label', 'Agent soul, skill, or mood');
        const tabs = detail.querySelector('.ops-file-tabs');
        if (tabs) tabs.after(editor);
        else detail.prepend(editor);
    }
    if (!document.getElementById('ops-agent-edit-actions') && !document.querySelector('.ops-agent-edit-actions')) {
        const row = document.createElement('div');
        row.className = 'ops-agent-edit-actions';
        row.id = 'ops-agent-edit-actions';
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'btn-primary';
        save.id = 'ops-agent-save';
        save.textContent = 'Save';
        save.disabled = true;
        const status = document.createElement('span');
        status.className = 'ops-agent-save-status';
        status.id = 'ops-agent-save-status';
        status.setAttribute('aria-live', 'polite');
        let back = document.getElementById('ops-agent-back');
        if (!back) {
            back = document.createElement('button');
            back.type = 'button';
            back.className = 'btn-secondary';
            back.id = 'ops-agent-back';
            back.textContent = '← Back';
            back.addEventListener('click', () => {
                if (Object.values(opsAgentDirty).some(Boolean)) {
                    const ok = window.confirm('Discard unsaved soul/skill/mood changes?');
                    if (!ok) return;
                }
                closeOpsAgentDetail();
            });
        } else {
            back.remove();
        }
        row.appendChild(save);
        row.appendChild(status);
        row.appendChild(back);
        editor.after(row);
        save.addEventListener('click', () => saveOpsAgentFile());
    }
    ensureOpsAgentEditActionsRow();
    ensureOpsAgentLoadChatBtn();
    ensureOpsAgentEditActionsToolbarKeyboard();
    if (editor && editor.dataset.opsEditBound !== '1') {
        editor.dataset.opsEditBound = '1';
        editor.addEventListener('input', () => {
            if (!opsAgentCache) return;
            syncOpsAgentEditorToCache();
            opsAgentDirty[opsAgentFileTab] = true;
            editor.classList.add('is-dirty');
            const saveBtn = document.getElementById('ops-agent-save');
            if (saveBtn) saveBtn.disabled = false;
            setOpsAgentSaveStatus('Unsaved changes');
            refreshOpsAgentLoadText({ quiet: true });
        });
        editor.addEventListener('keydown', (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                saveOpsAgentFile();
            }
        });
    }
}

function opsAgentFileContent(kind) {
    if (!opsAgentCache) return '';
    if (kind === 'skill') return opsAgentCache.skill || '';
    if (kind === 'soul') return opsAgentCache.soul || '';
    if (kind === 'mood') return opsAgentCache.mood || '';
    return '';
}

function syncOpsAgentEditorToCache() {
    const editor = document.getElementById('ops-agent-preview');
    if (!editor || !opsAgentCache || editor.tagName === 'PRE') return;
    const text = editor.value;
    if (opsAgentFileTab === 'skill') opsAgentCache.skill = text;
    else if (opsAgentFileTab === 'soul') opsAgentCache.soul = text;
    else if (opsAgentFileTab === 'mood') opsAgentCache.mood = text;
}

function setOpsAgentSaveStatus(msg) {
    const el = document.getElementById('ops-agent-save-status');
    if (el) el.textContent = msg || '';
    if (opsAgentSaveStatusTimer) {
        clearTimeout(opsAgentSaveStatusTimer);
        opsAgentSaveStatusTimer = null;
    }
    if (msg && msg.startsWith('Saved')) {
        opsAgentSaveStatusTimer = setTimeout(() => {
            const cur = document.getElementById('ops-agent-save-status');
            if (cur && cur.textContent === msg) cur.textContent = '';
        }, 2500);
    }
}

function setOpsAgentSaveBusy(busy) {
    opsAgentSaveBusy = !!busy;
    const saveBtn = document.getElementById('ops-agent-save');
    if (!saveBtn) return;
    if (busy) {
        saveBtn.disabled = true;
        saveBtn.classList.remove('is-just-saved');
        if (saveBtn._saveFlashOriginalLabel == null) {
            saveBtn._saveFlashOriginalLabel = saveBtn.textContent || 'Save';
        }
        saveBtn.textContent = 'Saving…';
        return;
    }
    if (!saveBtn.classList.contains('is-just-saved')) {
        saveBtn.textContent = saveBtn._saveFlashOriginalLabel || 'Save';
        saveBtn._saveFlashOriginalLabel = null;
    }
}

function flashOpsAgentSaveBtn(saveBtn) {
    if (!saveBtn) return;
    if (typeof window.flashSaveButton === 'function') {
        window.flashSaveButton(saveBtn, { savedLabel: 'Saved', durationMs: 1600 });
        return;
    }
    const prev = saveBtn._saveFlashOriginalLabel || saveBtn.textContent || 'Save';
    saveBtn.classList.add('is-just-saved');
    saveBtn.textContent = 'Saved';
    setTimeout(() => {
        saveBtn.classList.remove('is-just-saved');
        saveBtn.textContent = prev;
        saveBtn._saveFlashOriginalLabel = null;
    }, 1600);
}

async function saveOpsAgentFile() {
    if (opsAgentSaveBusy) return;
    if (!opsAgentCache?.id) return;
    ensureOpsAgentEditor();
    syncOpsAgentEditorToCache();
    const kind = opsAgentFileTab;
    const content = opsAgentFileContent(kind);
    const cmd =
        kind === 'soul'
            ? 'update_agent_soul'
            : kind === 'mood'
              ? 'update_agent_mood'
              : 'update_agent_skill';
    const saveBtn = document.getElementById('ops-agent-save');
    setOpsAgentSaveBusy(true);
    setOpsAgentSaveStatus('Saving…');
    try {
        await invoke(cmd, { agentId: opsAgentCache.id, content });
        opsAgentDirty[kind] = false;
        const editor = document.getElementById('ops-agent-preview');
        if (editor) editor.classList.remove('is-dirty');
        const stillDirty = Object.values(opsAgentDirty).some(Boolean);
        setOpsAgentSaveBusy(false);
        if (saveBtn) saveBtn.disabled = !stillDirty;
        flashOpsAgentSaveBtn(saveBtn);
        setOpsAgentSaveStatus(`Saved ${kind}.md`);
    } catch (err) {
        setOpsAgentSaveBusy(false);
        if (saveBtn) saveBtn.disabled = false;
        setOpsAgentSaveStatus(`Save failed: ${err}`);
        alert(`Failed to save ${kind}.md: ${err}`);
    }
}

function renderOpsAgentPreview() {
    if (!opsAgentCache) return;
    ensureOpsAgentEditor();
    const editor = document.getElementById('ops-agent-preview');
    if (!editor) return;
    const text = opsAgentFileContent(opsAgentFileTab);
    if (editor.tagName === 'TEXTAREA') {
        editor.value = text;
        editor.placeholder = `Edit ${opsAgentFileTab}.md for this agent…`;
        editor.classList.toggle('is-dirty', !!opsAgentDirty[opsAgentFileTab]);
    } else {
        editor.textContent = text || `(empty ${opsAgentFileTab}.md)`;
    }
    const saveBtn = document.getElementById('ops-agent-save');
    if (saveBtn && !opsAgentSaveBusy && !saveBtn.classList.contains('is-just-saved')) {
        saveBtn.disabled = !Object.values(opsAgentDirty).some(Boolean);
        saveBtn.textContent = 'Save';
    }
    if (opsAgentSaveBusy) {
        setOpsAgentSaveStatus('Saving…');
    } else if (!opsAgentDirty[opsAgentFileTab]) {
        setOpsAgentSaveStatus('');
    } else {
        setOpsAgentSaveStatus('Unsaved changes');
    }
}

/** Esc closes agent detail when open (Agents tab). Filter Esc still clears first when focused. */
function tryOpsAgentDetailEscape(e) {
    if (agentOpsCollapsed) return false;
    const detail = document.getElementById('ops-agent-detail');
    if (!detail || detail.hidden) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable) return false;
    if (Object.values(opsAgentDirty).some(Boolean)) {
        const ok = window.confirm('Discard unsaved soul/skill/mood changes?');
        if (!ok) return true;
    }
    e.preventDefault();
    closeOpsAgentDetail();
    return true;
}

/** Esc hides session / knowledge / schedule / runs preview panes (Hermes-style dismiss). */
function tryOpsPreviewEscape(e) {
    if (agentOpsCollapsed) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable) return false;
    const sessionPreview = document.getElementById('ops-session-preview');
    const memoryPreview = document.getElementById('ops-memory-preview');
    const schedulePreview = document.getElementById('ops-schedule-preview');
    const runsPreview = document.getElementById('ops-runs-preview');
    const loadBtn = document.getElementById('ops-session-load-chat');
    let closed = false;
    if (sessionPreview && !sessionPreview.hidden) {
        sessionPreview.hidden = true;
        sessionPreview.textContent = '';
        opsSessionLoadRows = null;
        if (loadBtn) loadBtn.hidden = true;
        showOpsSessionStatus('', true);
        setOpsSessionCopyChip(null);
        closed = true;
    }
    if (memoryPreview && !memoryPreview.hidden) {
        memoryPreview.hidden = true;
        memoryPreview.textContent = '';
        opsMemoryLoadText = null;
        setOpsMemoryCopyChip(null);
        setOpsMemoryLoadChatVisible(false);
        showOpsMemoryLoadStatus('', true);
        closed = true;
    }
    if (schedulePreview && !schedulePreview.hidden) {
        showOpsSchedulePreview('');
        closed = true;
    }
    if (runsPreview && !runsPreview.hidden) {
        showOpsRunPreview('');
        closed = true;
    }
    if (closed) {
        e.preventDefault();
        return true;
    }
    return false;
}

/** Esc clears list row selection when nothing else to dismiss (Hermes Escape-skips). */
function tryOpsClearSelectionEscape(e) {
    if (agentOpsCollapsed) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable) return false;
    if (!document.getElementById('agent-ops') && !document.querySelector('.agent-ops-tabs')) {
        return false;
    }
    const selected = document.querySelectorAll('.ops-row.is-selected');
    const insightSel = document.querySelectorAll('.ops-insight-line.is-selected');
    if (!selected.length && !insightSel.length) return false;
    selected.forEach((el) => el.classList.remove('is-selected'));
    insightSel.forEach((el) => el.classList.remove('is-selected'));
    e.preventDefault();
    return true;
}

function formatSessionMessagesPreview(rows) {
    // Empty session body: match run question "None yet".
    if (!rows || !rows.length) return 'None yet';
    return rows
        .map((m) => `## ${m.role === 'user' ? 'User' : 'Assistant'}\n\n${m.content}`)
        .join('\n\n');
}

function markOpsSessionRowSelected(btn) {
    document
        .querySelectorAll('#ops-live-sessions .ops-row.is-selected, #ops-session-files .ops-row.is-selected')
        .forEach((el) => el.classList.remove('is-selected'));
    btn?.classList?.add('is-selected');
}

/** Enter loads the previewed session when Sessions tab is active and a load is ready. */
function tryOpsSessionEnterLoad(e) {
    if (agentOpsCollapsed) return false;
    const panel = document.getElementById('ops-panel-sessions');
    if (!panel || !panel.classList.contains('active')) return false;
    const loadBtn = document.getElementById('ops-session-load-chat');
    if (!loadBtn || loadBtn.hidden || !opsSessionLoadRows?.length) return false;
    if (loadBtn.classList.contains('is-just-saved')) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    // Allow Enter from filter / list / body; skip unrelated text fields.
    if (tag === 'TEXTAREA') return false;
    if (tag === 'INPUT' && t.id && t.id !== 'ops-session-filter') return false;
    e.preventDefault();
    loadOpsSessionIntoChat();
    return true;
}

/** Enter loads the previewed knowledge file into AI Chat when ready (Sessions/Runs parity). */
function tryOpsMemoryEnterLoad(e) {
    if (agentOpsCollapsed) return false;
    const panel = document.getElementById('ops-panel-memory');
    if (!panel || !panel.classList.contains('active')) return false;
    const loadBtn = document.getElementById('ops-memory-load-chat');
    if (!loadBtn || loadBtn.hidden || !opsMemoryLoadText) return false;
    if (loadBtn.classList.contains('is-just-saved')) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'TEXTAREA') return false;
    if (tag === 'INPUT' && t.id && t.id !== 'ops-memory-filter') return false;
    e.preventDefault();
    loadOpsMemoryIntoChat();
    return true;
}

/** Enter opens the selected Knowledge row (or first visible row) into the preview pane. */
function tryOpsMemoryEnter(e) {
    if (agentOpsCollapsed) return false;
    const panel = document.getElementById('ops-panel-memory');
    if (!panel || !panel.classList.contains('active')) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'TEXTAREA') return false;
    if (tag === 'INPUT' && t.id && t.id !== 'ops-memory-filter') return false;
    const list = document.getElementById('ops-memory-list');
    if (!list) return false;
    const selected =
        list.querySelector('.ops-row.is-selected') || list.querySelector('.ops-row');
    if (!selected) return false;
    e.preventDefault();
    selected.click();
    return true;
}

/** Enter loads the previewed run question into AI Chat when ready (Sessions parity). */
function tryOpsRunsEnterLoad(e) {
    if (agentOpsCollapsed) return false;
    const panel = document.getElementById('ops-panel-runs');
    if (!panel || !panel.classList.contains('active')) return false;
    const loadBtn = document.getElementById('ops-runs-load-chat');
    if (!loadBtn || loadBtn.hidden || !opsRunLoadQuestion) return false;
    if (loadBtn.classList.contains('is-just-saved')) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'TEXTAREA') return false;
    if (tag === 'INPUT' && t.id && t.id !== 'ops-runs-filter') return false;
    e.preventDefault();
    loadOpsRunIntoChat();
    return true;
}

/** Enter activates the selected (or first) Runs row. */
function tryOpsRunsEnter(e) {
    if (agentOpsCollapsed) return false;
    const panel = document.getElementById('ops-panel-runs');
    if (!panel || !panel.classList.contains('active')) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'TEXTAREA') return false;
    if (tag === 'INPUT' && t.id && t.id !== 'ops-runs-filter') return false;
    const list = document.getElementById('ops-runs-list') || panel.querySelector('.ops-list');
    if (!list) return false;
    const selected =
        list.querySelector('.ops-row.is-selected') || list.querySelector('.ops-row');
    if (!selected) return false;
    e.preventDefault();
    selected.click();
    return true;
}

/** Enter opens the selected (or first) Agents row detail. */
function tryOpsAgentsEnter(e) {
    if (agentOpsCollapsed) return false;
    const panel = document.getElementById('ops-panel-agents');
    if (!panel || !panel.classList.contains('active')) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'TEXTAREA') return false;
    if (tag === 'INPUT' && t.id && t.id !== 'ops-agents-filter') return false;
    const list = document.getElementById('ops-agents-list');
    if (!list || list.style.display === 'none') return false;
    const selected =
        list.querySelector('.ops-row.is-selected') || list.querySelector('.ops-row');
    if (!selected) return false;
    e.preventDefault();
    selected.click();
    return true;
}

/** Enter loads the open agent soul/skill/mood into AI Chat when ready (Sessions/Knowledge parity). */
function tryOpsAgentsEnterLoad(e) {
    if (agentOpsCollapsed) return false;
    const panel = document.getElementById('ops-panel-agents');
    if (!panel || !panel.classList.contains('active')) return false;
    const detail = document.getElementById('ops-agent-detail');
    if (!detail || detail.hidden) return false;
    const loadBtn = document.getElementById('ops-agent-load-chat');
    if (!loadBtn || loadBtn.hidden || !opsAgentLoadText) return false;
    if (loadBtn.classList.contains('is-just-saved')) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'TEXTAREA') return false;
    if (tag === 'INPUT' && t.id && t.id !== 'ops-agents-filter') return false;
    e.preventDefault();
    loadOpsAgentIntoChat();
    return true;
}

/** Enter loads the previewed schedule task / delivery summary when ready (Sessions/Runs parity). */
function tryOpsSchedulesEnterLoad(e) {
    if (agentOpsCollapsed) return false;
    const panel = document.getElementById('ops-panel-schedules');
    if (!panel || !panel.classList.contains('active')) return false;
    const loadBtn = document.getElementById('ops-schedules-load-chat');
    if (!loadBtn || loadBtn.hidden || !opsScheduleLoadText) return false;
    if (loadBtn.classList.contains('is-just-saved')) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'TEXTAREA') return false;
    if (tag === 'INPUT' && t.id && t.id !== 'ops-schedules-filter') return false;
    e.preventDefault();
    loadOpsScheduleIntoChat();
    return true;
}

/** Enter activates the selected (or first) Schedules/delivery row. */
function tryOpsSchedulesEnter(e) {
    if (agentOpsCollapsed) return false;
    const panel = document.getElementById('ops-panel-schedules');
    if (!panel || !panel.classList.contains('active')) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'TEXTAREA') return false;
    if (tag === 'INPUT' && t.id && t.id !== 'ops-schedules-filter') return false;
    const selected =
        panel.querySelector('.ops-row.is-selected') || panel.querySelector('.ops-row');
    if (!selected) return false;
    e.preventDefault();
    selected.click();
    return true;
}

/** ↑/↓ or j/k move selection; PageUp/PageDown jump ~5; Home/End first/last (Enter opens). */
function tryOpsArrowMoveSelection(e) {
    if (agentOpsCollapsed) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'TEXTAREA' || t?.isContentEditable) return false;
    if (tag === 'INPUT') {
        // Allow arrows in filters only when empty / not navigating text mid-word — keep simple: skip inputs.
        return false;
    }
    if (!document.getElementById('agent-ops') && !document.querySelector('.agent-ops-tabs')) {
        return false;
    }
    const panelIdByTab = {
        agents: 'ops-panel-agents',
        sessions: 'ops-panel-sessions',
        schedules: 'ops-panel-schedules',
        memory: 'ops-panel-memory',
        runs: 'ops-panel-runs',
    };
    const panel = document.getElementById(panelIdByTab[opsActiveTab] || '');
    if (!panel || !panel.classList.contains('active')) return false;
    const rows = Array.from(panel.querySelectorAll('.ops-row')).filter((el) => {
        if (el.offsetParent === null && el.style.display === 'none') return false;
        const list = el.closest('.ops-list, .ops-detail');
        if (list && list.style.display === 'none') return false;
        return true;
    });
    if (!rows.length) return false;
    let idx = rows.findIndex((r) => r.classList.contains('is-selected'));
    const page = 5;
    // No selection: ↓/j/Home/PgDn → first; ↑/k/End/PgUp → last (Monitors listbox chrome).
    if (e.key === 'Home') {
        idx = 0;
    } else if (e.key === 'End') {
        idx = rows.length - 1;
    } else if (e.key === 'PageDown') {
        idx = idx < 0 ? 0 : Math.min(idx + page, rows.length - 1);
    } else if (e.key === 'PageUp') {
        idx = idx < 0 ? rows.length - 1 : Math.max(idx - page, 0);
    } else if (e.key === 'ArrowDown' || e.key === 'j') {
        if (
            idx >= 0 &&
            idx === rows.length - 1 &&
            typeof window.tryChainSectionContentToFooter === 'function'
        ) {
            const listIdByTab = {
                agents: 'ops-agents-list',
                schedules: 'ops-schedules-list',
                memory: 'ops-memory-list',
                runs: 'ops-runs-list',
            };
            let listEl = document.getElementById(listIdByTab[opsActiveTab] || '');
            if (opsActiveTab === 'sessions') {
                const live = document.getElementById('ops-live-sessions');
                const files = document.getElementById('ops-session-files');
                if (live && live.style.display !== 'none' && live.offsetParent) listEl = live;
                else if (files && files.style.display !== 'none' && files.offsetParent) listEl = files;
                else listEl = live || files;
            }
            if (listEl && window.tryChainSectionContentToFooter(listEl)) {
                e.preventDefault();
                return true;
            }
        }
        idx = idx < 0 ? 0 : Math.min(idx + 1, rows.length - 1);
    } else {
        // ArrowUp or k
        if (
            idx === 0 &&
            typeof window.tryChainListboxToFilterChips === 'function'
        ) {
            const listIdByTab = {
                agents: 'ops-agents-list',
                schedules: 'ops-schedules-list',
                memory: 'ops-memory-list',
                runs: 'ops-runs-list',
            };
            let listEl = document.getElementById(listIdByTab[opsActiveTab] || '');
            if (opsActiveTab === 'sessions') {
                const live = document.getElementById('ops-live-sessions');
                const files = document.getElementById('ops-session-files');
                if (live && live.style.display !== 'none' && live.offsetParent) listEl = live;
                else if (files && files.style.display !== 'none' && files.offsetParent) listEl = files;
                else listEl = live || files;
            }
            if (listEl && window.tryChainListboxToFilterChips(listEl)) {
                e.preventDefault();
                return true;
            }
        }
        idx = idx < 0 ? rows.length - 1 : Math.max(idx - 1, 0);
    }
    panel.querySelectorAll('.ops-row.is-selected').forEach((el) => el.classList.remove('is-selected'));
    const next = rows[idx];
    next.classList.add('is-selected');
    if (typeof next.scrollIntoView === 'function') {
        next.scrollIntoView({ block: 'nearest' });
    }
    e.preventDefault();
    return true;
}

const OPS_COPY_CHIP_BY_TAB = {
    agents: 'ops-agent-copy-chip',
    sessions: 'ops-session-copy-chip',
    schedules: 'ops-schedule-copy-chip',
    memory: 'ops-memory-copy-chip',
    runs: 'ops-runs-copy-chip',
};

function setOpsRowCopyValue(btn, value) {
    if (!btn) return;
    const v = String(value || '').trim();
    // Empty / placeholder ids are not copyable (Unknown / None yet / (no id) / em dash).
    if (!v || v === '—' || v === '(no id)' || v === 'Unknown' || v === 'None yet') {
        delete btn.dataset.copyValue;
        return;
    }
    btn.dataset.copyValue = v;
}

function flashOpsRowCopied(row) {
    if (!row) return;
    document.querySelectorAll('.ops-row.is-copied').forEach((el) => {
        if (el === row) return;
        el.classList.remove('is-copied');
        if (el._opsCopiedTimer) {
            clearTimeout(el._opsCopiedTimer);
            el._opsCopiedTimer = null;
        }
    });
    row.classList.add('is-copied');
    if (row._opsCopiedTimer) clearTimeout(row._opsCopiedTimer);
    row._opsCopiedTimer = setTimeout(() => {
        row.classList.remove('is-copied');
        row._opsCopiedTimer = null;
    }, 1600);
}

function activeOpsPanelEl() {
    const panelIdByTab = {
        agents: 'ops-panel-agents',
        sessions: 'ops-panel-sessions',
        schedules: 'ops-panel-schedules',
        memory: 'ops-panel-memory',
        runs: 'ops-panel-runs',
    };
    return document.getElementById(panelIdByTab[opsActiveTab] || '');
}

/** c copies selected/previewed id (Top Processes name-copy parity). */
function tryOpsCopySelected(e) {
    if (agentOpsCollapsed) return false;
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || t?.isContentEditable) return false;
    if (!document.getElementById('agent-ops') && !document.querySelector('.agent-ops-tabs')) {
        return false;
    }
    const chip = document.getElementById(OPS_COPY_CHIP_BY_TAB[opsActiveTab] || '');
    const chipValue = String(chip?.dataset?.copyValue || '').trim();
    if (chip && !chip.hidden && chipValue) {
        e.preventDefault();
        chip.click();
        flashOpsRowCopied(activeOpsPanelEl()?.querySelector('.ops-row.is-selected'));
        return true;
    }
    const panel = activeOpsPanelEl();
    if (!panel || !panel.classList.contains('active')) return false;
    let row = panel.querySelector('.ops-row.is-selected');
    if (!row && t?.closest) {
        const maybe = t.closest('.ops-row');
        if (maybe && panel.contains(maybe)) row = maybe;
    }
    const value = String(row?.dataset?.copyValue || '').trim();
    if (!value) return false;
    e.preventDefault();
    void (async () => {
        const ok = await copyOpsTextToClipboard(value);
        if (!ok) return;
        flashOpsRowCopied(row);
    })();
    return true;
}

async function copyOpsTextToClipboard(text) {
    if (typeof copyTextToClipboard === 'function') {
        return copyTextToClipboard(text);
    }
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

/** Click-to-copy agent slug/id under Agents detail meta (Copied flash). */
function ensureOpsAgentCopyChip() {
    let el = document.getElementById('ops-agent-copy-chip');
    if (el) return el;
    const meta = document.getElementById('ops-agent-meta');
    if (!meta || !meta.parentNode) return null;
    el = document.createElement('button');
    el.type = 'button';
    el.id = 'ops-agent-copy-chip';
    el.className = 'ops-session-copy-chip ops-agent-copy-chip';
    el.hidden = true;
    el.setAttribute('aria-label', 'Copy agent id');
    meta.parentNode.insertBefore(el, meta.nextSibling);
    el.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (el.classList.contains('is-just-saved')) return;
        const value = el.dataset.copyValue || '';
        if (!value) return;
        const ok = await copyOpsTextToClipboard(value);
        if (!ok) return;
        if (typeof window.flashSaveButton === 'function') {
            window.flashSaveButton(el, { savedLabel: 'Copied', durationMs: 1600 });
        } else {
            const idle = el._saveFlashOriginalLabel || value;
            el._saveFlashOriginalLabel = idle;
            el.classList.add('is-just-saved');
            el.textContent = 'Copied';
            clearTimeout(el._saveFlashTimer);
            el._saveFlashTimer = setTimeout(() => {
                el.classList.remove('is-just-saved');
                el.textContent = idle;
                el._saveFlashOriginalLabel = null;
                el._saveFlashTimer = null;
            }, 1600);
        }
    });
    el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            el.click();
        }
    });
    return el;
}

function setOpsAgentCopyChip(copyValue) {
    const el = ensureOpsAgentCopyChip();
    if (!el) return;
    const value = String(copyValue || '').trim();
    if (!value) {
        el.hidden = true;
        el.dataset.copyValue = '';
        el.classList.remove('is-just-saved');
        el.textContent = '';
        return;
    }
    el.hidden = false;
    el.dataset.copyValue = value;
    el.title = 'Click to copy agent id (c)';
    el.setAttribute('aria-label', `Copy ${value}`);
    if (!el.classList.contains('is-just-saved')) {
        el.textContent = value;
        el._saveFlashOriginalLabel = value;
    }
}

/** Refresh Load-into-chat payload from the open agent file (current tab). */
function refreshOpsAgentLoadText(opts) {
    const quiet = !!(opts && opts.quiet);
    if (!opsAgentCache) {
        opsAgentLoadText = null;
        setOpsAgentLoadChatVisible(false);
        if (!quiet) showOpsAgentLoadStatus('', true);
        return;
    }
    syncOpsAgentEditorToCache();
    const kind = opsAgentFileTab || 'soul';
    const body = String(opsAgentFileContent(kind) || '')
        .trim()
        .slice(0, 12000);
    const label = opsAgentCache.name || opsAgentCache.slug || opsAgentCache.id || 'agent';
    if (body) {
        opsAgentLoadText = `Agent ${label} (${kind}.md)\n\n${body}`;
        setOpsAgentLoadChatVisible(true);
        if (!quiet) {
            showOpsAgentLoadStatus(
                'Detail ready — Enter / Space or “Load into AI Chat” · double-click a row also loads.',
                true
            );
        }
    } else {
        opsAgentLoadText = null;
        setOpsAgentLoadChatVisible(false);
        if (!quiet) showOpsAgentLoadStatus(`${kind}.md is empty.`, false);
    }
}

/** Load-into-chat control on Agents detail (Sessions/Knowledge parity). */
function ensureOpsAgentLoadChatBtn() {
    let el = document.getElementById('ops-agent-load-chat');
    if (el) return el;
    const actions = document.getElementById('ops-agent-edit-actions');
    const editor = document.getElementById('ops-agent-preview');
    const parent = actions || editor?.parentNode;
    if (!parent) return null;
    el = document.createElement('button');
    el.type = 'button';
    el.id = 'ops-agent-load-chat';
    el.className = 'btn-secondary ops-agent-load-chat';
    el.hidden = true;
    el.textContent = 'Load into AI Chat';
    el.title = 'Put this agent file into AI Chat (Enter / Space)';
    el.setAttribute('aria-label', 'Load agent file into AI Chat');
    if (actions) {
        const back = document.getElementById('ops-agent-back');
        if (back) actions.insertBefore(el, back);
        else actions.appendChild(el);
    } else {
        parent.insertBefore(el, editor?.nextSibling || null);
    }
    el.addEventListener('click', () => loadOpsAgentIntoChat());
    return el;
}

function setOpsAgentLoadChatVisible(visible) {
    const el = ensureOpsAgentLoadChatBtn();
    if (!el) return;
    el.hidden = !visible;
    refreshOpsAgentEditActionsRovingTabindex();
    if (!visible) {
        el.classList.remove('is-just-saved');
        if (!el._saveFlashOriginalLabel) {
            el.textContent = 'Load into AI Chat';
        }
    }
}

function showOpsAgentLoadStatus(msg, ok) {
    let el = document.getElementById('ops-agent-load-status');
    const loadBtn = ensureOpsAgentLoadChatBtn();
    if (!el) {
        el = document.createElement('div');
        el.id = 'ops-agent-load-status';
        el.className = 'ops-row-meta';
        el.style.margin = '6px 4px 0';
        const hint = document.getElementById('ops-agent-edit-actions-kb-hint');
        const actions = document.getElementById('ops-agent-edit-actions');
        const anchor = hint || actions;
        if (anchor?.parentNode) {
            anchor.parentNode.insertBefore(el, anchor.nextSibling);
        } else if (loadBtn?.parentNode) {
            loadBtn.parentNode.insertBefore(el, loadBtn.nextSibling);
        }
    }
    el.textContent = msg || '';
    el.style.opacity = msg ? '0.9' : '0';
    el.style.color = ok === false ? 'rgba(200,60,60,0.95)' : '';
}

/** Put the open agent soul/skill/mood into AI Chat for a quick follow-up. */
function loadOpsAgentIntoChat() {
    const loadBtn = ensureOpsAgentLoadChatBtn();
    if (loadBtn?.classList.contains('is-just-saved')) return;
    refreshOpsAgentLoadText({ quiet: true });
    const q = String(opsAgentLoadText || '').trim();
    if (!q) {
        showOpsAgentLoadStatus('Open an agent file first.', false);
        return;
    }
    const aiOff =
        document.getElementById('icon-ollama')?.style.pointerEvents === 'none' ||
        document.getElementById('ollama-section')?.style.display === 'none';
    if (aiOff) {
        showOpsAgentLoadStatus('Enable local AI agent in Settings to load into chat.', false);
        return;
    }
    const input = document.getElementById('chat-input');
    if (!input) {
        showOpsAgentLoadStatus('AI Chat input not ready — open AI Chat once, then retry.', false);
        return;
    }
    input.value = q;
    try {
        input.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (_) {
        /* ignore */
    }
    const section = document.querySelector('.ollama-section');
    const themeCollapsed =
        section?.classList.contains('collapsed') ||
        localStorage.getItem('ollama_collapsed') === 'true';
    if (themeCollapsed) {
        document.getElementById('ollama-header')?.click();
    }
    const content = document.getElementById('ollama-content');
    const btn = document.getElementById('ollama-collapse-btn');
    if (content) {
        content.classList.remove('collapsed');
        if (content.style.display === 'none') content.style.display = '';
    }
    if (section) section.classList.remove('collapsed');
    if (btn) btn.textContent = '−';
    section?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    setTimeout(() => {
        input.focus();
        try {
            const len = input.value.length;
            input.setSelectionRange(len, len);
        } catch (_) {
            /* ignore */
        }
    }, 80);
    showOpsAgentLoadStatus('Agent file loaded into AI Chat.', true);
    if (loadBtn && !loadBtn.hidden) {
        if (typeof window.flashSaveButton === 'function') {
            window.flashSaveButton(loadBtn, { savedLabel: 'Loaded', durationMs: 1600 });
        } else {
            const idle = loadBtn.textContent || 'Load into AI Chat';
            loadBtn.classList.add('is-just-saved');
            loadBtn.textContent = 'Loaded';
            setTimeout(() => {
                loadBtn.classList.remove('is-just-saved');
                loadBtn.textContent = idle;
            }, 1600);
        }
    }
}

/** Click-to-copy knowledge file path above the Knowledge preview (Copied flash). */
function ensureOpsMemoryCopyChip() {
    let el = document.getElementById('ops-memory-copy-chip');
    if (el) return el;
    const preview = document.getElementById('ops-memory-preview');
    if (!preview || !preview.parentNode) return null;
    el = document.createElement('button');
    el.type = 'button';
    el.id = 'ops-memory-copy-chip';
    el.className = 'ops-session-copy-chip';
    el.hidden = true;
    el.setAttribute('aria-label', 'Copy knowledge file path');
    preview.parentNode.insertBefore(el, preview);
    el.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (el.classList.contains('is-just-saved')) return;
        const value = el.dataset.copyValue || '';
        if (!value) return;
        const ok = await copyOpsTextToClipboard(value);
        if (!ok) return;
        if (typeof window.flashSaveButton === 'function') {
            window.flashSaveButton(el, { savedLabel: 'Copied', durationMs: 1600 });
        } else {
            const idle = el._saveFlashOriginalLabel || value;
            el._saveFlashOriginalLabel = idle;
            el.classList.add('is-just-saved');
            el.textContent = 'Copied';
            clearTimeout(el._saveFlashTimer);
            el._saveFlashTimer = setTimeout(() => {
                el.classList.remove('is-just-saved');
                el.textContent = idle;
                el._saveFlashOriginalLabel = null;
                el._saveFlashTimer = null;
            }, 1600);
        }
    });
    el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            el.click();
        }
    });
    return el;
}

function setOpsMemoryCopyChip(copyValue) {
    const el = ensureOpsMemoryCopyChip();
    if (!el) return;
    const value = String(copyValue || '').trim();
    if (!value) {
        el.hidden = true;
        el.dataset.copyValue = '';
        el.classList.remove('is-just-saved');
        el.textContent = '';
        refreshAllOpsPreviewRowRovingTabindex({ memory: 'ops-memory-copy-chip' });
        ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[3]);
        return;
    }
    el.hidden = false;
    el.dataset.copyValue = value;
    el.title = 'Click to copy path (c)';
    el.setAttribute('aria-label', `Copy ${value}`);
    if (!el.classList.contains('is-just-saved')) {
        el.textContent = value;
        el._saveFlashOriginalLabel = value;
    }
    refreshAllOpsPreviewRowRovingTabindex({ memory: 'ops-memory-copy-chip' });
    ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[3]);
}

/** Load-into-chat control under the Knowledge preview (Sessions/Runs/Schedules parity). */
function ensureOpsMemoryLoadChatBtn() {
    let el = document.getElementById('ops-memory-load-chat');
    if (el) return el;
    const preview = document.getElementById('ops-memory-preview');
    if (!preview || !preview.parentNode) return null;
    el = document.createElement('button');
    el.type = 'button';
    el.id = 'ops-memory-load-chat';
    el.className = 'btn-secondary ops-memory-load-chat';
    el.hidden = true;
    el.textContent = 'Load into AI Chat';
    el.title = 'Put this knowledge file into AI Chat (Enter / Space)';
    el.setAttribute('aria-label', 'Load knowledge file into AI Chat');
    preview.parentNode.insertBefore(el, preview.nextSibling);
    el.addEventListener('click', () => loadOpsMemoryIntoChat());
    return el;
}

function setOpsMemoryLoadChatVisible(visible) {
    const el = ensureOpsMemoryLoadChatBtn();
    if (!el) return;
    el.hidden = !visible;
    if (!visible) {
        el.classList.remove('is-just-saved');
        if (!el._saveFlashOriginalLabel) {
            el.textContent = 'Load into AI Chat';
        }
    }
    refreshAllOpsPreviewRowRovingTabindex({ memory: 'ops-memory-load-chat' });
    ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[3]);
}

function showOpsMemoryLoadStatus(msg, ok) {
    let el = document.getElementById('ops-memory-load-status');
    const loadBtn = ensureOpsMemoryLoadChatBtn();
    if (!el) {
        el = document.createElement('div');
        el.id = 'ops-memory-load-status';
        el.className = 'ops-row-meta';
        el.style.margin = '6px 4px 0';
        if (loadBtn?.parentNode) {
            loadBtn.parentNode.insertBefore(el, loadBtn.nextSibling);
        }
    }
    el.textContent = msg || '';
    el.style.opacity = msg ? '0.9' : '0';
    el.style.color = ok === false ? 'rgba(200,60,60,0.95)' : '';
}

/** Put the previewed knowledge file into AI Chat for a quick follow-up. */
function loadOpsMemoryIntoChat() {
    const loadBtn = ensureOpsMemoryLoadChatBtn();
    if (loadBtn?.classList.contains('is-just-saved')) return;
    const q = String(opsMemoryLoadText || '').trim();
    if (!q) {
        showOpsMemoryLoadStatus('Select a knowledge file first.', false);
        return;
    }
    const aiOff =
        document.getElementById('icon-ollama')?.style.pointerEvents === 'none' ||
        document.getElementById('ollama-section')?.style.display === 'none';
    if (aiOff) {
        showOpsMemoryLoadStatus('Enable local AI agent in Settings to load into chat.', false);
        return;
    }
    const input = document.getElementById('chat-input');
    if (!input) {
        showOpsMemoryLoadStatus('AI Chat input not ready — open AI Chat once, then retry.', false);
        return;
    }
    input.value = q;
    try {
        input.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (_) {
        /* ignore */
    }
    const section = document.querySelector('.ollama-section');
    const themeCollapsed =
        section?.classList.contains('collapsed') ||
        localStorage.getItem('ollama_collapsed') === 'true';
    if (themeCollapsed) {
        document.getElementById('ollama-header')?.click();
    }
    const content = document.getElementById('ollama-content');
    const btn = document.getElementById('ollama-collapse-btn');
    if (content) {
        content.classList.remove('collapsed');
        if (content.style.display === 'none') content.style.display = '';
    }
    if (section) section.classList.remove('collapsed');
    if (btn) btn.textContent = '−';
    section?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    setTimeout(() => {
        input.focus();
        try {
            const len = input.value.length;
            input.setSelectionRange(len, len);
        } catch (_) {
            /* ignore */
        }
    }, 80);
    showOpsMemoryLoadStatus('Knowledge loaded into AI Chat.', true);
    if (loadBtn && !loadBtn.hidden) {
        if (typeof window.flashSaveButton === 'function') {
            window.flashSaveButton(loadBtn, { savedLabel: 'Loaded', durationMs: 1600 });
        } else {
            const idle = loadBtn.textContent || 'Load into AI Chat';
            loadBtn.classList.add('is-just-saved');
            loadBtn.textContent = 'Loaded';
            setTimeout(() => {
                loadBtn.classList.remove('is-just-saved');
                loadBtn.textContent = idle;
            }, 1600);
        }
    }
}

/** Click-to-copy session id / file slug above the Sessions preview (Copied flash). */
function ensureOpsSessionCopyChip() {
    let el = document.getElementById('ops-session-copy-chip');
    if (el) return el;
    const preview = document.getElementById('ops-session-preview');
    if (!preview || !preview.parentNode) return null;
    el = document.createElement('button');
    el.type = 'button';
    el.id = 'ops-session-copy-chip';
    el.className = 'ops-session-copy-chip';
    el.hidden = true;
    el.setAttribute('aria-label', 'Copy session id');
    preview.parentNode.insertBefore(el, preview);
    el.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (el.classList.contains('is-just-saved')) return;
        const value = el.dataset.copyValue || '';
        if (!value) return;
        const ok = await copyOpsTextToClipboard(value);
        if (!ok) {
            showOpsSessionStatus('Could not copy.', false);
            return;
        }
        if (typeof window.flashSaveButton === 'function') {
            window.flashSaveButton(el, { savedLabel: 'Copied', durationMs: 1600 });
        } else {
            const idle = el._saveFlashOriginalLabel || value;
            el._saveFlashOriginalLabel = idle;
            el.classList.add('is-just-saved');
            el.textContent = 'Copied';
            clearTimeout(el._saveFlashTimer);
            el._saveFlashTimer = setTimeout(() => {
                el.classList.remove('is-just-saved');
                el.textContent = idle;
                el._saveFlashOriginalLabel = null;
                el._saveFlashTimer = null;
            }, 1600);
        }
    });
    el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            el.click();
        }
    });
    return el;
}

function setOpsSessionCopyChip(copyValue) {
    const el = ensureOpsSessionCopyChip();
    if (!el) return;
    const value = String(copyValue || '').trim();
    // Empty / placeholder ids are not copyable (None yet / Unknown / em dash).
    if (!value || value === '—' || value === 'Unknown' || value === 'None yet') {
        el.hidden = true;
        el.dataset.copyValue = '';
        el.classList.remove('is-just-saved');
        el.textContent = '';
        refreshAllOpsPreviewRowRovingTabindex({ sessions: 'ops-session-copy-chip' });
        ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[0]);
        return;
    }
    el.hidden = false;
    el.dataset.copyValue = value;
    el.title = 'Click to copy (c)';
    el.setAttribute('aria-label', `Copy ${value}`);
    if (!el.classList.contains('is-just-saved')) {
        el.textContent = value;
        el._saveFlashOriginalLabel = value;
    }
    refreshAllOpsPreviewRowRovingTabindex({ sessions: 'ops-session-copy-chip' });
    ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[0]);
}

function showOpsSessionPreview(rows, label, copyValue) {
    // Alt-tab during live/file session read: do not mount preview DOM (#14).
    if (agentOpsWorkPaused()) return;
    const preview = document.getElementById('ops-session-preview');
    const loadBtn = document.getElementById('ops-session-load-chat');
    opsSessionLoadRows = rows && rows.length ? rows : null;
    preview.hidden = false;
    preview.textContent = (label ? `${label}\n\n` : '') + formatSessionMessagesPreview(rows || []);
    if (loadBtn) loadBtn.hidden = !opsSessionLoadRows;
    setOpsSessionCopyChip(copyValue);
    refreshAllOpsPreviewRowRovingTabindex({ sessions: 'ops-session-load-chat' });
    ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[0]);
}

function showOpsSessionStatus(msg, ok) {
    let el = document.getElementById('ops-session-status');
    if (!el) {
        const loadBtn = document.getElementById('ops-session-load-chat');
        el = document.createElement('div');
        el.id = 'ops-session-status';
        el.className = 'ops-row-meta';
        el.style.margin = '6px 4px 0';
        loadBtn?.parentNode?.insertBefore(el, loadBtn.nextSibling);
    }
    el.textContent = msg || '';
    el.style.opacity = msg ? '0.9' : '0';
    el.style.color = ok === false ? 'rgba(200,60,60,0.95)' : '';
}

function loadOpsSessionIntoChat() {
    const loadBtn = document.getElementById('ops-session-load-chat');
    if (loadBtn?.classList.contains('is-just-saved')) return;
    if (!opsSessionLoadRows || !opsSessionLoadRows.length) {
        showOpsSessionStatus('Select a session with messages first.', false);
        return;
    }
    if (!window.Ollama?.replaceHistory) {
        showOpsSessionStatus('AI Chat module not ready — open AI Chat once, then retry.', false);
        console.warn('[Agent Ops] Ollama.replaceHistory unavailable');
        return;
    }
    // Ensure AI agent UI is usable
    const aiOff =
      document.getElementById('icon-ollama')?.style.pointerEvents === 'none' ||
      document.getElementById('ollama-section')?.style.display === 'none';
    if (aiOff) {
        showOpsSessionStatus('Enable local AI agent in Settings to load into chat.', false);
        return;
    }
    const msgCount = opsSessionLoadRows.length;
    window.Ollama.replaceHistory(opsSessionLoadRows);
    const section = document.querySelector('.ollama-section');
    const themeCollapsed =
      section?.classList.contains('collapsed') ||
      localStorage.getItem('ollama_collapsed') === 'true';
    if (themeCollapsed) {
      document.getElementById('ollama-header')?.click();
    }
    const content = document.getElementById('ollama-content');
    const btn = document.getElementById('ollama-collapse-btn');
    if (content) {
      content.classList.remove('collapsed');
      if (content.style.display === 'none') content.style.display = '';
    }
    if (section) section.classList.remove('collapsed');
    if (btn) btn.textContent = '−';
    section?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    setTimeout(() => document.getElementById('chat-input')?.focus(), 80);
    showOpsSessionStatus(`Loaded ${msgCount} message(s) into AI Chat.`, true);
    // Control feedback (status line alone is easy to miss) — block double Enter/click/dblclick.
    if (loadBtn && !loadBtn.hidden) {
        if (typeof window.flashSaveButton === 'function') {
            window.flashSaveButton(loadBtn, { savedLabel: 'Loaded', durationMs: 1600 });
        } else {
            const idle = loadBtn.textContent || 'Load into AI Chat';
            loadBtn.classList.add('is-just-saved');
            loadBtn.textContent = 'Loaded';
            setTimeout(() => {
                loadBtn.classList.remove('is-just-saved');
                loadBtn.textContent = idle;
            }, 1600);
        }
    }
}

function renderOpsLive(rows) {
    const el = document.getElementById('ops-live-sessions');
    if (!el) return;
    el.innerHTML = '';
    const all = rows || [];
    opsLiveCache = all;
    if (opsSessionKindFilter === 'files') {
        paintOpsSessionFilterFromCaches();
        return;
    }
    const filtered = all.filter((r) =>
        sessionRowMatchesFilter(
            `${r.source} ${r.session_id} ${r.preview || ''} ${r.last_activity || ''}${
                r.idle ? ' idle' : ''
            }`
        )
    );
    if (!all.length) {
        // Tab empty title matches Overview Quiet desk (v0.1.3130).
        el.innerHTML = opsTabEmptyHtml(
          'Quiet desk',
          'Quiet for now — live chats land here while agents run',
          { action: 'ai-chat', label: 'Open AI Chat' }
        );
        paintOpsSessionFilterFromCaches();
        return;
    }
    if (!filtered.length) {
        el.innerHTML = opsFilterMissHtml(
          'Nothing matches this filter. Click Clear filter for All',
          'sessions'
        );
        paintOpsSessionFilterFromCaches();
        return;
    }
    filtered.forEach((r) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ops-row';
        // Empty last activity / source / session id: match Runs meta "None yet".
        // Relative age (saved Files already use fmtAge) — raw RFC3339 stays on title for hover.
        const activityRaw = String(r.last_activity || '').trim();
        const activity = fmtActivityIsoAge(activityRaw);
        const idleBit = r.idle ? ' · idle' : '';
        const source = String(r.source || '').trim() || 'None yet';
        const sessionId = String(r.session_id || '').trim() || 'None yet';
        // Empty message count: match size "None yet" (bare undefined msgs reads like missing data).
        const msgs = fmtCountLabel(r.message_count, 'msgs');
        // Empty preview: match schedule task "None yet" (omit left thinner meta).
        const previewBit = fmtPreviewSnippet(r.preview);
        btn.innerHTML = `<div><div class="ops-row-title">${escapeHtml(source)} · ${escapeHtml(sessionId)}</div><div class="ops-row-meta">${escapeHtml(msgs)} · ${escapeHtml(activity)}${escapeHtml(idleBit)} · ${escapeHtml(previewBit)}</div></div>`;
        if (activityRaw) {
            btn.title = r.idle
                ? `Last activity ${activityRaw} · idle past 30m compaction`
                : `Last activity ${activityRaw}`;
        }
        setOpsRowCopyValue(btn, r.session_id || sessionId);
        const openLive = async () => {
            try {
                const msgs = await invoke('read_live_session_messages', {
                    source: r.source,
                    sessionId: r.session_id,
                });
                // Alt-tab during live session read: drop preview paint (#14).
                if (agentOpsWorkPaused()) return;
                markOpsSessionRowSelected(btn);
                showOpsSessionPreview(msgs, `Live ${source} · ${sessionId}`, r.session_id);
                showOpsSessionStatus('Preview ready — Enter / Space or “Load into AI Chat” · double-click also loads.', true);
            } catch (err) {
                if (agentOpsWorkPaused()) return;
                showOpsSessionPreview([], String(err), null);
                showOpsSessionStatus(String(err), false);
            }
        };
        btn.addEventListener('click', openLive);
        btn.addEventListener('dblclick', async () => {
            await openLive();
            loadOpsSessionIntoChat();
        });
        btn.title = 'Click to preview · c copies id · Enter / Space / double-click to load into AI Chat';
        el.appendChild(btn);
    });
    paintOpsSessionFilterFromCaches();
}

function renderOpsSessionFiles(files) {
    const el = document.getElementById('ops-session-files');
    const preview = document.getElementById('ops-session-preview');
    const loadBtn = document.getElementById('ops-session-load-chat');
    if (!el) return;
    el.innerHTML = '';
    preview.hidden = true;
    if (loadBtn) loadBtn.hidden = true;
    opsSessionLoadRows = null;
    setOpsSessionCopyChip(null);
    const all = files || [];
    opsSessionFilesCache = all;
    if (opsSessionKindFilter === 'live') {
        paintOpsSessionFilterFromCaches();
        return;
    }
    const filtered = all.filter((f) =>
        sessionRowMatchesFilter(
            `${f.slug || ''} ${f.name || ''} ${f.source_hint || ''} ${f.preview || ''}`
        )
    );
    if (!all.length) {
        el.innerHTML = opsTabEmptyHtml(
          'No saved session files',
          'session-memory-*.md appears after Discord chats land on disk',
          { action: 'ai-chat', label: 'Open AI Chat' }
        );
        paintOpsSessionFilterFromCaches();
        return;
    }
    if (!filtered.length) {
        el.innerHTML = opsFilterMissHtml(
          'Nothing matches this filter. Click Clear filter for All',
          'sessions'
        );
        paintOpsSessionFilterFromCaches();
        return;
    }
    filtered.forEach((f) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ops-row';
        // Empty source / age / title: match Live source "None yet" (bare Unknown reads cold).
        const sourceHint = String(f.source_hint || '').trim() || 'None yet';
        const fileTitle = String(f.slug || f.name || '').trim() || 'None yet';
        // Empty preview: match schedule task "None yet" (omit left thinner meta).
        const previewBit = fmtPreviewSnippet(f.preview);
        btn.innerHTML = `<div><div class="ops-row-title">${escapeHtml(fileTitle)}</div><div class="ops-row-meta">${escapeHtml(sourceHint)} · ${escapeHtml(fmtBytes(f.size_bytes))} · ${escapeHtml(fmtAge(f.modified_ms))} · ${escapeHtml(previewBit)}</div></div>`;
        setOpsRowCopyValue(btn, fileTitle === 'None yet' ? '' : fileTitle);
        const openFile = async () => {
            try {
                const copyId = fileTitle === 'None yet' ? '' : fileTitle;
                const msgs = await invoke('read_session_file_messages', { path: f.path });
                // Alt-tab during session-file read: drop preview paint (#14).
                if (agentOpsWorkPaused()) return;
                if (msgs && msgs.length) {
                    markOpsSessionRowSelected(btn);
                    showOpsSessionPreview(msgs, fileTitle === 'None yet' ? '' : f.name, copyId);
                    showOpsSessionStatus('Preview ready — Enter / Space or “Load into AI Chat” · double-click also loads.', true);
                } else {
                    markOpsSessionRowSelected(btn);
                    const text = await invoke('read_session_file', { path: f.path });
                    if (agentOpsWorkPaused()) return;
                    preview.hidden = false;
                    preview.textContent = text.slice(0, 12000);
                    opsSessionLoadRows = null;
                    if (loadBtn) loadBtn.hidden = true;
                    setOpsSessionCopyChip(copyId);
                    showOpsSessionStatus('No parseable turns — raw file shown.', false);
                }
            } catch (err) {
                if (agentOpsWorkPaused()) return;
                preview.hidden = false;
                preview.textContent = String(err);
                opsSessionLoadRows = null;
                if (loadBtn) loadBtn.hidden = true;
                setOpsSessionCopyChip(null);
                showOpsSessionStatus(String(err), false);
            }
        };
        btn.addEventListener('click', openFile);
        btn.addEventListener('dblclick', async () => {
            await openFile();
            loadOpsSessionIntoChat();
        });
        btn.title = 'Click to preview · c copies id · Enter / Space / double-click to load into AI Chat';
        el.appendChild(btn);
    });
    paintOpsSessionFilterFromCaches();
}

function renderOpsMemory(files) {
    const el = document.getElementById('ops-memory-list');
    const preview = document.getElementById('ops-memory-preview');
    el.innerHTML = '';
    preview.hidden = true;
    opsMemoryLoadText = null;
    setOpsMemoryCopyChip(null);
    setOpsMemoryLoadChatVisible(false);
    showOpsMemoryLoadStatus('', true);
    ensureOpsMemoryKindChips();
    const all = files || [];
    const kindPool = all.filter((f) => memoryRowMatchesKind(f));
    const filtered = kindPool.filter((f) =>
        memoryRowMatchesFilter(`${f.name || ''} ${f.kind || ''} ${f.path || ''}`)
    );
    if (!all.length) {
        // Tab empty title matches Overview Quiet vault (v0.1.3139).
        el.innerHTML = opsTabEmptyHtml(
          'Quiet vault',
          'Quiet for now — soul and memory land here when agents write them'
        );
        paintOpsFilterMatch('ops-memory-filter', 0, 0, opsMemoryFilterQ);
        return;
    }
    if (!filtered.length) {
        el.innerHTML = opsFilterMissHtml(
          'Nothing matches this filter. Click Clear filter for All',
          'memory'
        );
        paintOpsFilterMatch('ops-memory-filter', kindPool.length, 0, opsMemoryFilterQ);
        return;
    }
    filtered.forEach((f) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ops-row';
        // Empty kind / name: match run meta "Unknown".
        const kind = String(f.kind || '').trim() || 'Unknown';
        const fileTitle = String(f.name || '').trim() || 'Unknown';
        // Empty line count / size: match age "Unknown" (bare undefined lines / NaN MB reads like missing data).
        const lines = fmtCountLabel(f.line_count, 'lines');
        btn.innerHTML = `<div><div class="ops-row-title">${escapeHtml(fileTitle)}</div><div class="ops-row-meta">${escapeHtml(kind)} · ${escapeHtml(lines)} · ${escapeHtml(fmtBytes(f.size_bytes))}</div></div>`;
        setOpsRowCopyValue(btn, f.path || (fileTitle === 'Unknown' ? '' : fileTitle));
        const openFile = async () => {
            document
                .querySelectorAll('#ops-memory-list .ops-row.is-selected')
                .forEach((row) => row.classList.remove('is-selected'));
            btn.classList.add('is-selected');
            const copyPath = f.path || (fileTitle === 'Unknown' ? '' : fileTitle);
            const label = fileTitle === 'Unknown' ? (f.path || 'knowledge') : fileTitle;
            try {
                const text = await invoke('read_memory_file', { path: f.path });
                // Alt-tab during knowledge read: drop preview paint (#14).
                if (agentOpsWorkPaused()) return;
                const body = String(text || '').slice(0, 12000);
                preview.hidden = false;
                preview.textContent = body;
                setOpsMemoryCopyChip(copyPath);
                const loadBody = body.trim();
                if (loadBody) {
                    opsMemoryLoadText = `Knowledge: ${label}\n\n${loadBody}`;
                    setOpsMemoryLoadChatVisible(true);
                    showOpsMemoryLoadStatus(
                        'Preview ready — Enter / Space or “Load into AI Chat” · double-click also loads.',
                        true
                    );
                } else {
                    opsMemoryLoadText = null;
                    setOpsMemoryLoadChatVisible(false);
                    showOpsMemoryLoadStatus('File is empty.', false);
                }
            } catch (err) {
                if (agentOpsWorkPaused()) return;
                preview.hidden = false;
                preview.textContent = String(err);
                opsMemoryLoadText = null;
                setOpsMemoryCopyChip(null);
                setOpsMemoryLoadChatVisible(false);
                showOpsMemoryLoadStatus(String(err), false);
            }
        };
        btn.addEventListener('click', openFile);
        btn.addEventListener('dblclick', async () => {
            await openFile();
            loadOpsMemoryIntoChat();
        });
        btn.title = 'Click to preview · c copies path · Enter / Space / double-click to load into AI Chat';
        el.appendChild(btn);
    });
    paintOpsFilterMatch('ops-memory-filter', kindPool.length, filtered.length, opsMemoryFilterQ);
    if ((opsMemoryFilterQ || opsMemoryKindFilter !== 'all') && !el.querySelector('.ops-row')) {
        el.innerHTML = opsFilterMissHtml(
          'Nothing matches this filter. Click Clear filter for All',
          'memory'
        );
    }
}

/** Ensure Runs preview pane exists (themes + dashboard; create if HTML is stale). */
function ensureOpsRunsPreview() {
    let preview = document.getElementById('ops-runs-preview');
    if (preview) return preview;
    const panel = document.getElementById('ops-panel-runs');
    const list = document.getElementById('ops-runs-list');
    if (!panel && !list) return null;
    preview = document.createElement('pre');
    preview.id = 'ops-runs-preview';
    preview.className = 'ops-preview';
    preview.hidden = true;
    if (list && list.parentNode) {
        list.parentNode.insertBefore(preview, list.nextSibling);
    } else if (panel) {
        panel.appendChild(preview);
    }
    return preview;
}

/** Click-to-copy run request id above the Runs preview (Copied flash). */
function ensureOpsRunsCopyChip() {
    let el = document.getElementById('ops-runs-copy-chip');
    if (el) return el;
    const preview = ensureOpsRunsPreview();
    if (!preview || !preview.parentNode) return null;
    el = document.createElement('button');
    el.type = 'button';
    el.id = 'ops-runs-copy-chip';
    el.className = 'ops-session-copy-chip ops-runs-copy-chip';
    el.hidden = true;
    el.setAttribute('aria-label', 'Copy run request id');
    preview.parentNode.insertBefore(el, preview);
    el.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (el.classList.contains('is-just-saved')) return;
        const value = el.dataset.copyValue || '';
        if (!value) return;
        const ok = await copyOpsTextToClipboard(value);
        if (!ok) return;
        if (typeof window.flashSaveButton === 'function') {
            window.flashSaveButton(el, { savedLabel: 'Copied', durationMs: 1600 });
        } else {
            const idle = el._saveFlashOriginalLabel || value;
            el._saveFlashOriginalLabel = idle;
            el.classList.add('is-just-saved');
            el.textContent = 'Copied';
            clearTimeout(el._saveFlashTimer);
            el._saveFlashTimer = setTimeout(() => {
                el.classList.remove('is-just-saved');
                el.textContent = idle;
                el._saveFlashOriginalLabel = null;
                el._saveFlashTimer = null;
            }, 1600);
        }
    });
    el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            el.click();
        }
    });
    return el;
}

function setOpsRunsCopyChip(copyValue) {
    const el = ensureOpsRunsCopyChip();
    if (!el) return;
    const value = String(copyValue || '').trim();
    if (!value || value === '—' || value === 'Unknown' || value === 'None yet') {
        el.hidden = true;
        el.dataset.copyValue = '';
        el.classList.remove('is-just-saved');
        el.textContent = '';
        refreshAllOpsPreviewRowRovingTabindex({ runs: 'ops-runs-copy-chip' });
        ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[1]);
        return;
    }
    el.hidden = false;
    el.dataset.copyValue = value;
    el.title = 'Click to copy request id (c)';
    el.setAttribute('aria-label', `Copy ${value}`);
    if (!el.classList.contains('is-just-saved')) {
        el.textContent = value;
        el._saveFlashOriginalLabel = value;
    }
    refreshAllOpsPreviewRowRovingTabindex({ runs: 'ops-runs-copy-chip' });
    ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[1]);
}

/** Load-into-chat control under the Runs preview (Sessions parity). */
function ensureOpsRunsLoadChatBtn() {
    let el = document.getElementById('ops-runs-load-chat');
    if (el) return el;
    const preview = ensureOpsRunsPreview();
    if (!preview || !preview.parentNode) return null;
    el = document.createElement('button');
    el.type = 'button';
    el.id = 'ops-runs-load-chat';
    el.className = 'btn-secondary ops-runs-load-chat';
    el.hidden = true;
    el.textContent = 'Load into AI Chat';
    el.title = 'Put this run’s question into AI Chat (Enter / Space)';
    el.setAttribute('aria-label', 'Load run question into AI Chat');
    preview.parentNode.insertBefore(el, preview.nextSibling);
    el.addEventListener('click', () => loadOpsRunIntoChat());
    return el;
}

function setOpsRunsLoadChatVisible(visible) {
    const el = ensureOpsRunsLoadChatBtn();
    if (!el) return;
    el.hidden = !visible;
    if (!visible) {
        el.classList.remove('is-just-saved');
        if (!el._saveFlashOriginalLabel) {
            el.textContent = 'Load into AI Chat';
        }
    }
    refreshAllOpsPreviewRowRovingTabindex({ runs: 'ops-runs-load-chat' });
    ensureOpsPreviewRowKbHint(OPS_PREVIEW_ROW_SPECS[1]);
}

function showOpsRunLoadStatus(msg, ok) {
    let el = document.getElementById('ops-runs-load-status');
    const loadBtn = ensureOpsRunsLoadChatBtn();
    if (!el) {
        el = document.createElement('div');
        el.id = 'ops-runs-load-status';
        el.className = 'ops-row-meta';
        el.style.margin = '6px 4px 0';
        if (loadBtn?.parentNode) {
            loadBtn.parentNode.insertBefore(el, loadBtn.nextSibling);
        }
    }
    el.textContent = msg || '';
    el.style.opacity = msg ? '0.9' : '0';
    el.style.color = ok === false ? 'rgba(200,60,60,0.95)' : '';
}

/** Put the previewed run question into AI Chat for a quick retry. */
function loadOpsRunIntoChat() {
    const loadBtn = ensureOpsRunsLoadChatBtn();
    if (loadBtn?.classList.contains('is-just-saved')) return;
    const q = String(opsRunLoadQuestion || '').trim();
    if (!q) {
        showOpsRunLoadStatus('Select a run with a question first.', false);
        return;
    }
    const aiOff =
        document.getElementById('icon-ollama')?.style.pointerEvents === 'none' ||
        document.getElementById('ollama-section')?.style.display === 'none';
    if (aiOff) {
        showOpsRunLoadStatus('Enable local AI agent in Settings to load into chat.', false);
        return;
    }
    const input = document.getElementById('chat-input');
    if (!input) {
        showOpsRunLoadStatus('AI Chat input not ready — open AI Chat once, then retry.', false);
        return;
    }
    input.value = q;
    try {
        input.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (_) {
        /* ignore */
    }
    const section = document.querySelector('.ollama-section');
    const themeCollapsed =
        section?.classList.contains('collapsed') ||
        localStorage.getItem('ollama_collapsed') === 'true';
    if (themeCollapsed) {
        document.getElementById('ollama-header')?.click();
    }
    const content = document.getElementById('ollama-content');
    const btn = document.getElementById('ollama-collapse-btn');
    if (content) {
        content.classList.remove('collapsed');
        if (content.style.display === 'none') content.style.display = '';
    }
    if (section) section.classList.remove('collapsed');
    if (btn) btn.textContent = '−';
    section?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    setTimeout(() => {
        input.focus();
        try {
            const len = input.value.length;
            input.setSelectionRange(len, len);
        } catch (_) {
            /* ignore */
        }
    }, 80);
    showOpsRunLoadStatus('Question loaded into AI Chat.', true);
    if (loadBtn && !loadBtn.hidden) {
        if (typeof window.flashSaveButton === 'function') {
            window.flashSaveButton(loadBtn, { savedLabel: 'Loaded', durationMs: 1600 });
        } else {
            const idle = loadBtn.textContent || 'Load into AI Chat';
            loadBtn.classList.add('is-just-saved');
            loadBtn.textContent = 'Loaded';
            setTimeout(() => {
                loadBtn.classList.remove('is-just-saved');
                loadBtn.textContent = idle;
            }, 1600);
        }
    }
}

/** Clickable Runs Insights lines in DOM order (header · Discord · Digest · mix · Notable · Slowest · Candidates). */
function getOpsInsightsToolbarItems() {
    const card = document.getElementById('ops-runs-insights');
    if (!card || card.hidden) return [];
    return Array.from(card.querySelectorAll('.ops-insight-line.is-clickable')).filter((el) => {
        if (!el || el.hidden) return false;
        return el.getClientRects().length > 0 || el.offsetParent !== null;
    });
}

function refreshOpsInsightsRovingTabindex(preferred) {
    const items = getOpsInsightsToolbarItems();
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

/** Lift the pre-seeded Insights hint before a card innerHTML wipe. */
function parkOpsInsightsKbHint() {
    const hint = document.getElementById('ops-insights-kb-hint');
    if (!hint) return null;
    hint.remove();
    return hint;
}

function ensureOpsInsightsKbHint(parked) {
    const card = document.getElementById('ops-runs-insights');
    if (!card) return;
    let hint = document.getElementById('ops-insights-kb-hint');
    if (!hint && parked && parked.id === 'ops-insights-kb-hint') hint = parked;
    if (!hint) {
        hint = document.createElement('div');
        hint.id = 'ops-insights-kb-hint';
        hint.className = 'ops-insights-kb-hint';
        hint.setAttribute('aria-hidden', 'true');
        hint.hidden = true;
        /* Design-review feature-agent-ops: shorter, warmer Insights tip (KISS; overview parity). */
        hint.textContent =
            'Tab a line · ← → / h l · Home/End · Enter loads chat';
    }
    if (hint.parentNode !== card) card.appendChild(hint);
    const items = getOpsInsightsToolbarItems();
    hint.hidden = items.length < 2;
    /* Design-review feature-agent-ops: shorter, warmer Insights tip (KISS; overview parity). */
    hint.textContent =
        'Tab a line · ← → / h l · Home/End · Enter loads chat';
}

/**
 * Runs Insights toolbar keyboard — focus header · Discord · Digest open · mix · Notable ·
 * Slowest · Candidates lines, then ←→ / h l / Home/End (filter-row / preview-row parity).
 * Enter/Space keeps line preview; Enter also loads into AI Chat.
 */
function ensureOpsInsightsToolbarKeyboard(parked) {
    const card = document.getElementById('ops-runs-insights');
    if (!card) return;
    ensureOpsInsightsKbHint(parked);
    refreshOpsInsightsRovingTabindex();
    if (card.dataset.opsInsightsKbWired === '1') return;
    card.dataset.opsInsightsKbWired = '1';
    card.addEventListener('focusin', (e) => {
        const items = getOpsInsightsToolbarItems();
        if (items.includes(e.target)) {
            refreshOpsInsightsRovingTabindex(e.target);
            ensureOpsInsightsKbHint();
            const summary = opsInsightLineSummary.get(e.target);
            if (summary) previewOpsRunFromInsight(summary, e.target);
        }
    });
    card.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const items = getOpsInsightsToolbarItems();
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
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (next === idx) return;
        refreshOpsInsightsRovingTabindex(items[next]);
        const summary = opsInsightLineSummary.get(items[next]);
        if (summary) previewOpsRunFromInsight(summary, items[next]);
        items[next].focus();
    });
    const items = getOpsInsightsToolbarItems();
    if (items.length >= 2) {
        if (!card.getAttribute('role')) card.setAttribute('role', 'toolbar');
        if (!card.getAttribute('aria-label')) {
            card.setAttribute('aria-label', 'Runs Insights');
        }
    }
}

/** Preview a Slowest / Candidate insight line (select matching Runs row when present). */
function previewOpsRunFromInsight(summary, insightLine) {
    const card = document.getElementById('ops-runs-insights');
    card?.querySelectorAll('.ops-insight-line.is-selected').forEach((node) => {
        node.classList.remove('is-selected');
    });
    if (insightLine) insightLine.classList.add('is-selected');

    const el = document.getElementById('ops-runs-list');
    const rid = String(summary?.request_id || '').trim();
    const qPreview = String(summary?.question_preview || '').trim();
    let matched = null;
    if (el) {
        el.querySelectorAll('.ops-row.is-selected').forEach((node) => node.classList.remove('is-selected'));
        if (rid) {
            matched =
                Array.from(el.querySelectorAll('.ops-row')).find((btn) => btn.dataset.requestId === rid) ||
                null;
        }
        if (!matched && qPreview) {
            const needle = qPreview.slice(0, 48);
            el.querySelectorAll('.ops-row[data-question-preview]').forEach((btn) => {
                if (matched) return;
                const hay = String(btn.dataset.questionPreview || '');
                if (hay.startsWith(needle) || needle.startsWith(hay.slice(0, 48))) {
                    matched = btn;
                }
            });
        }
        if (matched) {
            matched.classList.add('is-selected');
            try {
                matched.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            } catch (_) {
                /* ignore */
            }
        }
    }

    // Empty question placeholder is not loadable (match "None yet" calm).
    const q = qPreview && qPreview !== 'None yet' ? qPreview : '';
    showOpsRunPreview(formatOpsRunPreview(summary), summary?.request_id, q);
}

/** Wire Slowest / Candidate lines: click preview, Enter/dblclick load (list-row parity). */
function wireOpsInsightRunLine(lineEl, summary) {
    if (!lineEl || !summary) return;
    opsInsightLineSummary.set(lineEl, summary);
    lineEl.classList.add('is-clickable');
    lineEl.setAttribute('role', 'button');
    lineEl.tabIndex = -1;
    lineEl.title = 'Click to preview · Enter / double-click to load question into AI Chat';
    const open = () => previewOpsRunFromInsight(summary, lineEl);
    lineEl.addEventListener('click', open);
    lineEl.addEventListener('dblclick', (e) => {
        e.preventDefault();
        open();
        loadOpsRunIntoChat();
    });
    lineEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open();
            if (e.key === 'Enter') loadOpsRunIntoChat();
        }
    });
}

function formatOpsCandidateAsSummary(c) {
    return {
        ts: '',
        // Empty lane: match health strip "None yet" (bare Unknown reads cold).
        lane: c?.lane || 'None yet',
        // Omit wall when missing so preview says None yet (not 0 ms).
        ...(typeof c?.wall_ms === 'number' ? { wall_ms: c.wall_ms } : {}),
        tools: [],
        // Empty question: match Slowest / Runs list "None yet".
        question_preview: String(c?.question_preview || '').trim() || 'None yet',
        ok: true,
        request_id: c?.request_id || '',
        // Empty kind / reason: kind stays Unknown (identity); reason waits with None yet.
        _candidateKind: String(c?.kind || '').trim() || 'Unknown',
        _candidateReason: String(c?.reason || '').trim() || 'None yet',
    };
}

/** Digest-open hint → run preview shape (Load into AI Chat). */
function formatOpsDigestHintAsSummary(hint) {
    const text = String(hint || '').trim();
    return {
        ts: '',
        lane: 'digest',
        tools: [],
        question_preview: text,
        ok: true,
        request_id: '',
        _candidateKind: 'digest-open',
        _candidateReason: 'Open candidate',
    };
}

/** Digest-stale hint → run preview shape (Load into AI Chat). */
function formatOpsDigestStaleHintAsSummary(hint) {
    const text = String(hint || '').trim();
    return {
        ts: '',
        lane: 'digest',
        tools: [],
        question_preview: text,
        ok: true,
        request_id: '',
        _candidateKind: 'digest-stale',
        _candidateReason: 'Skipped · already handled',
    };
}

/** Latency p50 / mean / max → run preview shape (Load into AI Chat). */
function formatOpsLatencyAsSummary(p50Ms, meanMs, maxMs, latSample, turns) {
    const fmt = (ms) =>
        Number(ms) >= 1000 ? `${(Number(ms) / 1000).toFixed(1)}s` : `${Math.round(Number(ms) || 0)} ms`;
    const sampleBit =
        Number.isFinite(Number(latSample)) && Number(latSample) > 0
            ? `\nsample: ${Number(latSample)}/${Number(turns) || 0}`
            : '';
    const text =
        `Latency\np50: ${fmt(p50Ms)}\nmean: ${fmt(meanMs)}\nmax: ${fmt(maxMs)}${sampleBit}`;
    return {
        ts: '',
        lane: 'latency',
        tools: [],
        question_preview: text,
        ok: true,
        request_id: '',
        _candidateKind: 'latency',
        _candidateReason: 'Agent Ops Runs latency summary',
    };
}

/** Mix / glance Insights line → run preview shape (Latency parity). */
function formatOpsInsightsMixAsSummary(kind, reason, heading, text) {
    const label = String(text || '').trim() || 'None yet';
    const head = String(heading || '').trim();
    const kindLabel = String(kind || '').trim() || 'insights';
    return {
        ts: '',
        lane: kindLabel,
        tools: [],
        question_preview: head ? `${head}\n${label}` : label,
        ok: true,
        request_id: '',
        _candidateKind: kindLabel,
        _candidateReason: String(reason || '').trim() || 'Agent Ops Runs insights summary',
    };
}

/** Insights header meta (ok/fail · Digest) used to sit as dead text. */
function wireOpsInsightsHeaderMeta(lineEl, kind, heading, insights) {
    if (!lineEl) return;
    const label = String(lineEl.textContent || '').trim() || 'None yet';
    /* ops-row-meta remaps beat clickable insight ink (esp. Dark CRT green 51%). */
    lineEl.classList.remove('ops-row-meta');
    lineEl.classList.add('ops-insight-line');
    const hints = Array.isArray(insights?.digest_open_hints)
        ? insights.digest_open_hints.map((h) => String(h || '').trim()).filter(Boolean)
        : [];
    if (kind === 'digest-header' && hints[0]) {
        lineEl.dataset.digestHint = hints[0];
        wireOpsInsightRunLine(lineEl, formatOpsDigestHintAsSummary(hints[0]));
        return;
    }
    if (kind === 'runs-header') {
        const fail = (insights?.recent || []).find((r) => r && r.ok === false);
        if (fail) {
            wireOpsInsightRunLine(lineEl, fail);
            return;
        }
    }
    wireOpsInsightRunLine(
        lineEl,
        formatOpsInsightsMixAsSummary(
            kind,
            `Agent Ops Runs ${heading} header`,
            heading,
            label
        )
    );
}

/** Discord gateway status → run preview shape (Load into AI Chat). */
function formatOpsDiscordGatewayAsSummary(gateway) {
    const text = String(gateway || '').trim();
    return {
        ts: '',
        lane: 'discord',
        tools: [],
        question_preview: text
            ? `Discord gateway status:\n${text}`
            : 'Discord · None yet',
        ok: true,
        request_id: '',
        _candidateKind: 'discord-gateway',
        _candidateReason: 'Agent Ops Discord health',
    };
}

/** Open Runs + preview Discord gateway insight (health Discord parity with Digest). */
function openOpsDiscordGatewayPreviewNavigate(gateway) {
    const text = String(gateway || '').trim();
    if (!text) return false;
    if (agentOpsCollapsed) applyOpsCollapsed(false);
    selectOpsTab('runs');
    const card = document.getElementById('ops-runs-insights');
    let line = card?.querySelector('.ops-insight-line[data-discord-gateway="1"]') || null;
    previewOpsRunFromInsight(formatOpsDiscordGatewayAsSummary(text), line);
    if (line) {
        try {
            line.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        } catch (_) {
            /* ignore */
        }
    }
    return true;
}

/** Show full run turn details (list rows truncate question / tools). */
function showOpsRunPreview(text, requestId, question) {
    // Alt-tab during run open: do not mount preview DOM (#14).
    if (agentOpsWorkPaused()) return;
    const preview = ensureOpsRunsPreview();
    if (!preview) return;
    const body = String(text || '').trim();
    if (!body) {
        preview.hidden = true;
        preview.textContent = '';
        opsRunLoadQuestion = null;
        setOpsRunsCopyChip(null);
        setOpsRunsLoadChatVisible(false);
        showOpsRunLoadStatus('', true);
        return;
    }
    preview.hidden = false;
    preview.textContent = body.slice(0, 12000);
    setOpsRunsCopyChip(requestId);
    const q = String(question || '').trim();
    // Empty question placeholder is not loadable (match "None yet" calm).
    opsRunLoadQuestion = q && q !== 'None yet' ? q : null;
    setOpsRunsLoadChatVisible(!!opsRunLoadQuestion);
    if (opsRunLoadQuestion) {
        showOpsRunLoadStatus('Preview ready — Enter / Space or “Load into AI Chat” · double-click also loads.', true);
    } else {
        showOpsRunLoadStatus('', true);
    }
}

function formatOpsRunPreview(r) {
    // Empty question: match Overview / Runs list "None yet".
    const q = String(r?.question_preview || '').trim() || 'None yet';
    // Empty run meta: match health strip "None yet" (bare Unknown reads cold).
    const laneRaw = String(r?.lane || '').trim();
    const lane =
        laneRaw === 'digest'
            ? 'Digest'
            : laneRaw === 'discord'
              ? 'Discord'
              : laneRaw === 'latency'
                ? 'Latency'
                : laneRaw || 'None yet';
    const wall = typeof r?.wall_ms === 'number' ? `${r.wall_ms} ms` : 'None yet';
    const tools = (r?.tools || []).length ? (r.tools || []).join(', ') : 'None yet';
    const ok = r?.ok ? 'ok' : 'FAIL';
    const ts = r?.ts || 'None yet';
    // Empty request: match other preview meta "None yet" (bare Unknown reads cold).
    const rid = String(r?.request_id || '').trim() || 'None yet';
    // Candidate rows always carry _candidateKind (even when Unknown).
    const isCandidate = r && Object.prototype.hasOwnProperty.call(r, '_candidateKind');
    const kindRaw = String(r?._candidateKind || '').trim() || 'Unknown';
    const kind =
        kindRaw === 'digest-open'
            ? 'open'
            : kindRaw === 'digest-stale'
              ? 'stale'
              : kindRaw === 'discord-gateway'
                ? 'Discord'
                : kindRaw === 'latency'
                  ? 'Latency'
                  : kindRaw;
    const reason = String(r?._candidateReason || '').trim() || 'None yet';
    const head = isCandidate
        ? `Candidate (${kind})\nWhy: ${reason}\n`
        : `Run (${ok})\n`;
    return `${head}Lane: ${lane}\nWall: ${wall}\nWhen: ${ts}\nRequest: ${rid}\nTools: ${tools}\n\nQuestion:\n${q}`;
}

function renderOpsRuns(insights) {
    const card = document.getElementById('ops-runs-insights');
    const el = document.getElementById('ops-runs-list');
    const parkedHint = parkOpsInsightsKbHint();
    el.innerHTML = '';
    if (card) card.innerHTML = '';
    showOpsRunPreview('');
    const gateway = insights?.discord_gateway || '';
    function appendOpsDiscordGatewayLine(parent, gwText) {
        const text = String(gwText || '').trim();
        if (!parent || !text) return;
        const sub = document.createElement('div');
        sub.className = 'ops-insight-sub';
        sub.textContent = 'Discord';
        parent.appendChild(sub);
        const line = document.createElement('div');
        line.className = 'ops-insight-line';
        line.textContent = text;
        line.dataset.discordGateway = '1';
        wireOpsInsightRunLine(line, formatOpsDiscordGatewayAsSummary(text));
        parent.appendChild(line);
    }
    if (!insights || !insights.turns) {
        if (card && gateway) {
            card.innerHTML = `<div class="ops-insight-title">Insights</div>`;
            appendOpsDiscordGatewayLine(card, gateway);
            const digestMeta = document.createElement('div');
            digestMeta.className = 'ops-insight-line';
            digestMeta.textContent = formatOpsDigestHeaderLine(insights, false);
            wireOpsInsightsHeaderMeta(digestMeta, 'digest-header', 'Digest', insights);
            card.appendChild(digestMeta);
            const empty = document.createElement('div');
            empty.className =
              'ops-empty ops-empty-compact ops-empty-tab ops-empty-filter-miss is-calm';
            empty.setAttribute('role', 'status');
            empty.title = 'Quiet for now — turns land here after Discord or chat';
            empty.innerHTML =
                `<div class="ops-empty-filter-title">Empty ledger</div>` +
                `<div class="ops-empty-tab-hint">Quiet for now — turns land here after Discord or chat</div>` +
                `<button type="button" class="ops-clear-filter" data-ops-open-ai-chat="1">Open AI Chat</button>`;
            card.appendChild(empty);
        } else {
            el.innerHTML = opsTabEmptyHtml(
              'Empty ledger',
              'Quiet for now — turns land here after Discord or chat',
              { action: 'ai-chat', label: 'Open AI Chat' }
            );
        }
        paintOpsFilterMatch('ops-runs-filter', 0, 0, opsRunsFilterQ);
        ensureOpsRunsLaneChips();
        ensureOpsInsightsToolbarKeyboard(parkedHint);
        applyOpsRunsAttentionGlanceState();
        applyOpsDigestAttentionGlanceState();
        applyOpsDiscordAttentionGlanceState();
        applyOpsRedmineAttentionGlanceState();
        applyOpsOllamaAttentionGlanceState();
        applyOpsBraveAttentionGlanceState();
        applyOpsBrowserAttentionGlanceState();
        applyOpsMcpAttentionGlanceState();
        applyOpsCursorAttentionGlanceState();
        applyOpsPerplexityAttentionGlanceState();
        applyOpsMastodonAttentionGlanceState();
        applyOpsTelegramAttentionGlanceState();
        applyOpsSlackAttentionGlanceState();
        return;
    }
    if (card) {
        // Header mean/max follow the Latency block: 0 ms is not a sample when noise filters clear p50.
        const headerLatSample = Number(insights.latency_sample);
        const headerP50 = Number(insights.p50_ms);
        const headerHasLatency =
            Number.isFinite(headerP50) &&
            headerP50 > 0 &&
            (Number.isNaN(headerLatSample) || headerLatSample > 0);
        const headerLat = headerHasLatency
            ? `mean ${insights.mean_ms} ms · max ${insights.max_ms} ms`
            : 'mean n/a · max n/a';
        card.innerHTML = `
            <div class="ops-insight-title">Insights</div>
            <div class="ops-row-meta">${insights.ok_count}/${insights.turns} ok · ${formatOpsFailBit(insights.fail_count)} · tools ${formatToolCallsInsightsLine(insights)} · ${headerLat}</div>
            <div class="ops-row-meta">${escapeHtml(formatOpsDigestHeaderLine(insights, true))}</div>
        `;
        const headerMetas = card.querySelectorAll(':scope > .ops-row-meta');
        wireOpsInsightsHeaderMeta(headerMetas[0], 'runs-header', 'Runs', insights);
        wireOpsInsightsHeaderMeta(headerMetas[1], 'digest-header', 'Digest', insights);
        appendOpsDiscordGatewayLine(card, gateway);
        const digestHints = insights.digest_open_hints || [];
        if (digestHints.length) {
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Open candidates';
            card.appendChild(sub);
            digestHints.slice(0, 3).forEach((h) => {
                const text = String(h || '').trim();
                if (!text) return;
                const line = document.createElement('div');
                line.className = 'ops-insight-line';
                line.textContent = text;
                line.dataset.digestHint = text;
                wireOpsInsightRunLine(line, formatOpsDigestHintAsSummary(text));
                card.appendChild(line);
            });
        } else if (Number(insights.digest_open_count) === 0) {
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Open candidates';
            card.appendChild(sub);
            const empty = document.createElement('div');
            empty.className =
              'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
            empty.setAttribute('role', 'status');
            empty.title =
              'Quiet for now. Open candidates land here when a turn needs a look.';
            empty.innerHTML =
              `<div class="ops-empty-filter-title">Queue clear</div>` +
              `<div class="ops-empty-tab-hint">Quiet for now. Open candidates land here when a turn needs a look.</div>`;
            card.appendChild(empty);
        }
        {
            // Lanes empty calm (Top tools / Digest Queue clear parity).
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Lanes';
            card.appendChild(sub);
            const laneRows = insights.by_lane || [];
            if (laneRows.length) {
                const lanesEl = document.createElement('div');
                lanesEl.className = 'ops-insight-line';
                const lanesText = laneRows
                    .map(([k, v]) => `${k}:${v}`)
                    .join(' · ');
                lanesEl.textContent = lanesText;
                wireOpsInsightRunLine(
                    lanesEl,
                    formatOpsInsightsMixAsSummary(
                        'lanes',
                        'Agent Ops Runs lane mix',
                        'Lanes',
                        lanesText
                    )
                );
                card.appendChild(lanesEl);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Lane mix appears after Discord or chat turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No lanes yet</div>` +
                    `<div class="ops-empty-tab-hint">Lane mix appears after Discord or chat turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Sources (Hermes platforms) — runs.jsonl `entry` mix; Lanes / Top tools parity.
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Sources';
            card.appendChild(sub);
            const entryRows = insights.by_entry || [];
            if (entryRows.length) {
                const entriesEl = document.createElement('div');
                entriesEl.className = 'ops-insight-line';
                const entriesText = entryRows
                    .map(([k, v]) => `${k}:${v}`)
                    .join(' · ');
                entriesEl.textContent = entriesText;
                wireOpsInsightRunLine(
                    entriesEl,
                    formatOpsInsightsMixAsSummary(
                        'sources',
                        'Agent Ops Runs source mix',
                        'Sources',
                        entriesText
                    )
                );
                card.appendChild(entriesEl);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Source mix appears after Discord or chat turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No sources yet</div>` +
                    `<div class="ops-empty-tab-hint">Source mix appears after Discord or chat turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Channels (Hermes Platforms leftover) — distinct Discord channel_id + busiest share.
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Channels';
            card.appendChild(sub);
            const turnsN = Number(insights.turns) || 0;
            const chN = Number(insights.channel_count) || 0;
            if (turnsN > 0 && chN > 0) {
                const chEl = document.createElement('div');
                chEl.className = 'ops-insight-line';
                const chText = formatChannelsInsightsLine(insights);
                chEl.textContent = chText;
                wireOpsInsightRunLine(
                    chEl,
                    formatOpsInsightsMixAsSummary(
                        'channels',
                        'Agent Ops Runs Discord channel mix',
                        'Channels',
                        chText
                    )
                );
                card.appendChild(chEl);
            } else if (turnsN > 0) {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Channels appear after Discord turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No channels yet</div>` +
                    `<div class="ops-empty-tab-hint">Distinct channel count appears after Discord turns land</div>`;
                card.appendChild(empty);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Channels appear after Discord turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No channels yet</div>` +
                    `<div class="ops-empty-tab-hint">Channel mix appears after Discord turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Activity (Hermes busiest day/hour · active days · streak).
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Activity';
            card.appendChild(sub);
            const day = insights.busiest_day;
            const hour = insights.busiest_hour;
            const dayN = Number(insights.busiest_day_count) || 0;
            const hourN = Number(insights.busiest_hour_count) || 0;
            const activeDays = Number(insights.active_days) || 0;
            const streak = Number(insights.max_streak) || 0;
            if (day && hour != null && dayN > 0 && hourN > 0) {
                const hr = Number(hour);
                const display = (hr % 12) || 12;
                const ampm = hr < 12 ? 'AM' : 'PM';
                const bits = [
                    `${day}s (${dayN})`,
                    `${display}${ampm} (${hourN})`,
                ];
                if (activeDays > 0) bits.push(`${activeDays} active day${activeDays === 1 ? '' : 's'}`);
                if (streak > 1) bits.push(`streak ${streak}`);
                const actEl = document.createElement('div');
                actEl.className = 'ops-insight-line';
                const actText = bits.join(' · ');
                actEl.textContent = actText;
                wireOpsInsightRunLine(
                    actEl,
                    formatOpsInsightsMixAsSummary(
                        'activity',
                        'Agent Ops Runs activity mix',
                        'Activity',
                        actText
                    )
                );
                card.appendChild(actEl);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Busiest day and hour appear after dated turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No activity yet</div>` +
                    `<div class="ops-empty-tab-hint">Busiest day · hour appear after dated turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Tool calls (Hermes overview leftover) — sum of runs.jsonl tool_steps.
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Tool calls';
            card.appendChild(sub);
            const turnsN = Number(insights.turns) || 0;
            const totalTools = Number(insights.total_tool_calls) || 0;
            if (turnsN > 0) {
                const toolsTotalEl = document.createElement('div');
                toolsTotalEl.className = 'ops-insight-line';
                const toolsTotalText =
                    totalTools > 0 ? String(totalTools) : 'none yet';
                toolsTotalEl.textContent = toolsTotalText;
                wireOpsInsightRunLine(
                    toolsTotalEl,
                    formatOpsInsightsMixAsSummary(
                        'tool-calls',
                        'Agent Ops Runs tool call total',
                        'Tool calls',
                        toolsTotalText
                    )
                );
                card.appendChild(toolsTotalEl);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Tool call totals appear after Discord or chat turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No tools yet</div>` +
                    `<div class="ops-empty-tab-hint">Tool totals appear after Discord or chat turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Top tools empty calm (Latency / Slowest / Digest Queue clear parity).
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Top tools';
            card.appendChild(sub);
            const toolRows = insights.by_tool || [];
            if (toolRows.length) {
                const toolsEl = document.createElement('div');
                toolsEl.className = 'ops-insight-line';
                const toolTotal = toolRows.reduce(
                    (sum, pair) => sum + (Number(Array.isArray(pair) ? pair[1] : 0) || 0),
                    0
                );
                const toolsText = toolRows
                    .slice(0, 6)
                    .map((pair) => {
                        const k = Array.isArray(pair) ? pair[0] : String(pair);
                        const v = Array.isArray(pair) ? pair[1] : 0;
                        return formatToolShare(k, v, toolTotal);
                    })
                    .join(', ');
                toolsEl.textContent = toolsText;
                wireOpsInsightRunLine(
                    toolsEl,
                    formatOpsInsightsMixAsSummary(
                        'top-tools',
                        'Agent Ops Runs top tools share',
                        'Top tools',
                        toolsText
                    )
                );
                card.appendChild(toolsEl);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Quiet for now. Tools show up when a turn uses them.';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No tools yet</div>` +
                    `<div class="ops-empty-tab-hint">Quiet for now. Tools show up when a turn uses them.</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Routing (Hermes overview leftover) — pre-routed · avg tools · verify.
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Routing';
            card.appendChild(sub);
            const turnsN = Number(insights.turns) || 0;
            if (turnsN > 0) {
                const routeEl = document.createElement('div');
                routeEl.className = 'ops-insight-line';
                const routeText = formatRoutingInsightsLine(insights);
                routeEl.textContent = routeText;
                wireOpsInsightRunLine(
                    routeEl,
                    formatOpsInsightsMixAsSummary(
                        'routing',
                        'Agent Ops Runs routing summary',
                        'Routing',
                        routeText
                    )
                );
                card.appendChild(routeEl);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Routing appears after Discord or chat turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No routing yet</div>` +
                    `<div class="ops-empty-tab-hint">Pre-routed share · avg tools · verify appear after turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Notable (Hermes leftover) — Most tool calls turn from runs.jsonl.
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Notable';
            card.appendChild(sub);
            const turnsN = Number(insights.turns) || 0;
            const mostSteps = Number(insights.most_tools_steps) || 0;
            if (turnsN > 0 && mostSteps > 0) {
                const notableEl = document.createElement('div');
                notableEl.className = 'ops-insight-line';
                notableEl.textContent = formatNotableInsightsLine(insights);
                notableEl.title = 'Click to preview · Enter to load into AI Chat';
                wireOpsInsightRunLine(
                    notableEl,
                    formatOpsInsightTurnAsSummary({
                        preview: insights.most_tools_preview,
                        lane: insights.most_tools_lane,
                        wall_ms: insights.most_tools_wall_ms,
                        ts: insights.most_tools_ts,
                        tools: insights.most_tools_tools,
                        ok: insights.most_tools_ok,
                        request_id: insights.most_tools_request_id,
                    })
                );
                card.appendChild(notableEl);
            } else if (turnsN > 0) {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Most-tools turn appears after a turn uses tools';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No tools yet</div>` +
                    `<div class="ops-empty-tab-hint">Most tool calls appears after a turn uses tools</div>`;
                card.appendChild(empty);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Notable appears after Discord or chat turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No notable yet</div>` +
                    `<div class="ops-empty-tab-hint">Most tool calls appears after turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Longest (Hermes Notable leftover) — max wall_ms turn from runs.jsonl.
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Longest';
            card.appendChild(sub);
            const turnsN = Number(insights.turns) || 0;
            const longestMs = Number(insights.longest_wall_ms) || 0;
            if (turnsN > 0 && longestMs > 0) {
                const longestEl = document.createElement('div');
                longestEl.className = 'ops-insight-line';
                longestEl.textContent = formatLongestInsightsLine(insights);
                longestEl.title = 'Click to preview · Enter to load into AI Chat';
                wireOpsInsightRunLine(
                    longestEl,
                    formatOpsInsightTurnAsSummary({
                        preview: insights.longest_wall_preview,
                        lane: insights.longest_wall_lane,
                        wall_ms: insights.longest_wall_ms,
                        ts: insights.longest_wall_ts,
                        tools: insights.longest_wall_tools,
                        ok: insights.longest_wall_ok,
                        request_id: insights.longest_wall_request_id,
                    })
                );
                card.appendChild(longestEl);
            } else if (turnsN > 0) {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Longest turn appears after a timed turn lands';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No time yet</div>` +
                    `<div class="ops-empty-tab-hint">Longest wall appears after turns land</div>`;
                card.appendChild(empty);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Longest appears after Discord or chat turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No longest yet</div>` +
                    `<div class="ops-empty-tab-hint">Longest wall appears after turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Most reply (Hermes Notable leftover) — max reply_chars turn from runs.jsonl.
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Most reply';
            card.appendChild(sub);
            const turnsN = Number(insights.turns) || 0;
            const mostReply = Number(insights.most_reply_chars) || 0;
            if (turnsN > 0 && mostReply > 0) {
                const replyEl = document.createElement('div');
                replyEl.className = 'ops-insight-line';
                replyEl.textContent = formatMostReplyInsightsLine(insights);
                replyEl.title = 'Click to preview · Enter to load into AI Chat';
                wireOpsInsightRunLine(
                    replyEl,
                    formatOpsInsightTurnAsSummary({
                        preview: insights.most_reply_preview,
                        lane: insights.most_reply_lane,
                        wall_ms: insights.most_reply_wall_ms,
                        ts: insights.most_reply_ts,
                        tools: insights.most_reply_tools,
                        ok: insights.most_reply_ok,
                        request_id: insights.most_reply_request_id,
                    })
                );
                card.appendChild(replyEl);
            } else if (turnsN > 0) {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Most reply appears after a reply lands';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No replies yet</div>` +
                    `<div class="ops-empty-tab-hint">Most reply turn appears after replies land</div>`;
                card.appendChild(empty);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Most reply appears after Discord or chat turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No most reply yet</div>` +
                    `<div class="ops-empty-tab-hint">Most reply appears after turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // LLM skips (CapEx leftover) — skipped_*_llm from runs.jsonl.
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'LLM skips';
            card.appendChild(sub);
            const turnsN = Number(insights.turns) || 0;
            if (turnsN > 0) {
                const skipsEl = document.createElement('div');
                skipsEl.className = 'ops-insight-line';
                const skipsText = formatLlmSkipsInsightsLine(insights);
                skipsEl.textContent = skipsText;
                wireOpsInsightRunLine(
                    skipsEl,
                    formatOpsInsightsMixAsSummary(
                        'llm-skips',
                        'Agent Ops Runs LLM skip shares',
                        'LLM skips',
                        skipsText
                    )
                );
                card.appendChild(skipsEl);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'LLM skips appear after Discord or chat turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No skips yet</div>` +
                    `<div class="ops-empty-tab-hint">Plan · verify · criteria · topic skip shares appear after turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Replies (Hermes overview leftover) — reply_chars from runs.jsonl.
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Replies';
            card.appendChild(sub);
            const turnsN = Number(insights.turns) || 0;
            const replyMax = Number(insights.reply_chars_max) || 0;
            const replyMean = Number(insights.reply_chars_mean) || 0;
            if (turnsN > 0 && (replyMax > 0 || replyMean > 0)) {
                const repliesEl = document.createElement('div');
                repliesEl.className = 'ops-insight-line';
                const repliesText = formatRepliesInsightsLine(insights);
                repliesEl.textContent = repliesText;
                wireOpsInsightRunLine(
                    repliesEl,
                    formatOpsInsightsMixAsSummary(
                        'replies',
                        'Agent Ops Runs reply size summary',
                        'Replies',
                        repliesText
                    )
                );
                card.appendChild(repliesEl);
            } else if (turnsN > 0) {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Reply sizes appear after replies land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No replies yet</div>` +
                    `<div class="ops-empty-tab-hint">Mean · p50 · max reply size appears after turns land</div>`;
                card.appendChild(empty);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Replies appear after Discord or chat turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No replies yet</div>` +
                    `<div class="ops-empty-tab-hint">Reply size appears after turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Active time (Hermes overview leftover) — sum + mean wall_ms from runs.jsonl.
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Active';
            card.appendChild(sub);
            const turnsN = Number(insights.turns) || 0;
            const activeMs = Number(insights.active_wall_ms) || 0;
            if (turnsN > 0 && activeMs > 0) {
                const activeEl = document.createElement('div');
                activeEl.className = 'ops-insight-line';
                const activeText = formatActiveTimeInsightsLine(insights);
                activeEl.textContent = activeText;
                wireOpsInsightRunLine(
                    activeEl,
                    formatOpsInsightsMixAsSummary(
                        'active',
                        'Agent Ops Runs active wall time',
                        'Active',
                        activeText
                    )
                );
                card.appendChild(activeEl);
            } else if (turnsN > 0) {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Active time appears after timed turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No time yet</div>` +
                    `<div class="ops-empty-tab-hint">Total · avg turn wall time appears after turns land</div>`;
                card.appendChild(empty);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Active time appears after Discord or chat turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No time yet</div>` +
                    `<div class="ops-empty-tab-hint">Active wall time appears after turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Period (Hermes overview leftover) — first → last local day from runs.jsonl `ts`.
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Period';
            card.appendChild(sub);
            const turnsN = Number(insights.turns) || 0;
            const periodLabel = formatPeriodInsightsLine(insights);
            if (turnsN > 0 && periodLabel !== 'no dates yet') {
                const periodEl = document.createElement('div');
                periodEl.className = 'ops-insight-line';
                periodEl.textContent = periodLabel;
                wireOpsInsightRunLine(
                    periodEl,
                    formatOpsInsightsMixAsSummary(
                        'period',
                        'Agent Ops Runs period span',
                        'Period',
                        periodLabel
                    )
                );
                card.appendChild(periodEl);
            } else if (turnsN > 0) {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Period appears after dated turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No dates yet</div>` +
                    `<div class="ops-empty-tab-hint">First → last day appears after turns land</div>`;
                card.appendChild(empty);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Period appears after Discord or chat turns land';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">No dates yet</div>` +
                    `<div class="ops-empty-tab-hint">Period span appears after turns land</div>`;
                card.appendChild(empty);
            }
        }
        {
            // Latency section — calm when digester noise filters leave p50 n/a (Slowest / Digest parity).
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Latency';
            card.appendChild(sub);
            const p50Ms = Number(insights.p50_ms);
            const latSample = Number(insights.latency_sample);
            const meanMs = Number(insights.mean_ms);
            const maxMs = Number(insights.max_ms);
            const hasLatency =
                Number.isFinite(p50Ms) &&
                p50Ms > 0 &&
                (Number.isNaN(latSample) || latSample > 0);
            if (hasLatency) {
                const line = document.createElement('div');
                line.className = 'ops-insight-line';
                const sampleBit =
                    Number.isFinite(latSample) && latSample > 0
                        ? ` · sample ${latSample}/${insights.turns}`
                        : '';
                const fmt = (ms) =>
                    ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)} ms`;
                line.textContent = `p50 ${fmt(p50Ms)} · mean ${fmt(meanMs)} · max ${fmt(maxMs)}${sampleBit}`;
                line.title = 'Click to preview · Enter / double-click to load into AI Chat';
                wireOpsInsightRunLine(
                    line,
                    formatOpsLatencyAsSummary(
                        p50Ms,
                        meanMs,
                        maxMs,
                        latSample,
                        insights.turns
                    )
                );
                card.appendChild(line);
            } else {
                const empty = document.createElement('div');
                empty.className =
                    'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title =
                    'Quiet for now. Remaining turns are fast enough that latency does not need a look.';
                empty.innerHTML =
                    `<div class="ops-empty-filter-title">Nothing to measure</div>` +
                    `<div class="ops-empty-tab-hint">Quiet for now. Turns are too fast to measure.</div>`;
                card.appendChild(empty);
            }
        }
        const slowRows = insights.slowest || [];
        {
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Slowest';
            card.appendChild(sub);
            if (slowRows.length) {
                slowRows.slice(0, 3).forEach((s) => {
                    const line = document.createElement('div');
                    line.className = 'ops-insight-line';
                    // Empty wall / lane / question: match health strip "None yet".
                    const wall =
                        typeof s.wall_ms === 'number' ? `${s.wall_ms} ms` : 'None yet';
                    const lane = String(s.lane || '').trim() || 'None yet';
                    const q = String(s.question_preview || '').trim() || 'None yet';
                    line.textContent = `${wall} · ${lane} · ${q}`;
                    wireOpsInsightRunLine(line, s);
                    card.appendChild(line);
                });
            } else {
                // True-empty Slowest calm (Digest Queue clear parity) — digester filtered all turns as fast.
                const empty = document.createElement('div');
                empty.className =
                  'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title = 'Quiet for now. Slow turns land here when they show up.';
                empty.innerHTML =
                  `<div class="ops-empty-filter-title">Nothing slow</div>` +
                  `<div class="ops-empty-tab-hint">Quiet for now. Slow turns land here when they show up.</div>`;
                card.appendChild(empty);
            }
        }
        const candRows = insights.candidates || [];
        {
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Candidates';
            card.appendChild(sub);
            if (candRows.length) {
                candRows.slice(0, 4).forEach((c) => {
                    const line = document.createElement('div');
                    line.className = 'ops-insight-line';
                    // Empty kind / reason / question: match Slowest / Runs calm (not blank).
                    const kind = String(c.kind || '').trim() || 'Unknown';
                    const reason = String(c.reason || '').trim() || 'None yet';
                    const q = String(c.question_preview || '').trim() || 'None yet';
                    const wall =
                        typeof c.wall_ms === 'number' ? `${c.wall_ms} ms` : 'None yet';
                    line.innerHTML = `<span class="ops-badge">${escapeHtml(kind)}</span> ${escapeHtml(wall)} — ${escapeHtml(reason)} · <em>${escapeHtml(q)}</em>`;
                    wireOpsInsightRunLine(line, formatOpsCandidateAsSummary(c));
                    card.appendChild(line);
                });
            } else {
                // True-empty Candidates calm (Slowest / Digest Queue clear parity) — digester open is empty.
                const empty = document.createElement('div');
                empty.className =
                  'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title =
                  'Quiet for now. Slow or failed turns land here when they need a look.';
                empty.innerHTML =
                  `<div class="ops-empty-filter-title">Nothing open</div>` +
                  `<div class="ops-empty-tab-hint">Quiet for now. Slow or failed turns land here when they need a look.</div>`;
                card.appendChild(empty);
            }
        }
        const staleHints = insights.digest_stale_hints || [];
        const staleN = Number(insights.digest_stale_count) || 0;
        {
            const sub = document.createElement('div');
            sub.className = 'ops-insight-sub';
            sub.textContent = 'Stale';
            card.appendChild(sub);
            if (staleHints.length) {
                staleHints.slice(0, 4).forEach((h) => {
                    const text = String(h || '').trim();
                    if (!text) return;
                    const line = document.createElement('div');
                    line.className = 'ops-insight-line';
                    line.textContent = text;
                    line.dataset.digestStaleHint = text;
                    wireOpsInsightRunLine(line, formatOpsDigestStaleHintAsSummary(text));
                    card.appendChild(line);
                });
            } else if (staleN > 0) {
                const line = document.createElement('div');
                line.className = 'ops-insight-line';
                line.textContent = `${staleN} stale ignored — already shipped or filtered`;
                wireOpsInsightRunLine(
                  line,
                  formatOpsDigestStaleHintAsSummary(
                    `${staleN} stale ignored — already shipped or filtered`
                  )
                );
                card.appendChild(line);
            } else {
                // True-empty Stale calm (Candidates / Slowest / Digest Queue clear parity).
                const empty = document.createElement('div');
                empty.className =
                  'ops-empty ops-empty-compact ops-empty-filter-miss is-calm';
                empty.setAttribute('role', 'status');
                empty.title =
                  'Quiet for now. Skipped hints land here after a refresh.';
                empty.innerHTML =
                  `<div class="ops-empty-filter-title">Nothing stale</div>` +
                  `<div class="ops-empty-tab-hint">Quiet for now. Skipped hints land here after a refresh.</div>`;
                card.appendChild(empty);
            }
        }
    }
    ensureOpsRunsLaneChips();
    const recentAll = insights.recent || [];
    const kindPool = recentAll.filter((r) => runsRowMatchesLane(r));
    let shown = 0;
    kindPool.forEach((r) => {
        // Empty tools: match Overview "None yet" (bare em dash reads like missing data).
        const toolsJoined = (r.tools || []).join(', ') || 'None yet';
        if (
            !runsRowMatchesFilter(
                `${r.question_preview || ''} ${r.lane || ''} ${toolsJoined} ${r.ok ? 'ok' : 'fail'}`
            )
        ) {
            return;
        }
        shown += 1;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ops-row';
        if (runsRowIsFail(r)) btn.classList.add('is-fail');
        else if (runsRowIsSlow(r)) btn.classList.add('is-slow');
        else if (String(r?.lane || '').toLowerCase() === 'lite') btn.classList.add('is-lite');
        const rid = String(r?.request_id || '').trim();
        if (rid) btn.dataset.requestId = rid;
        btn.dataset.questionPreview = String(r?.question_preview || '');
        setOpsRowCopyValue(btn, rid);
        const laneLabel = r.lane || 'None yet';
        const wallLabel =
            typeof r.wall_ms === 'number' ? `${r.wall_ms} ms` : 'None yet';
        btn.innerHTML = `<div><div class="ops-row-title">${escapeHtml(r.question_preview || 'None yet')}</div><div class="ops-row-meta">${escapeHtml(laneLabel)} · ${escapeHtml(wallLabel)} · ${escapeHtml(toolsJoined)}${r.ok ? '' : ' · FAIL'}</div></div>`;
        btn.title = 'Click to preview · c copies id · Enter / Space / double-click to load question into AI Chat';
        const openPreview = () => {
            document
                .getElementById('ops-runs-insights')
                ?.querySelectorAll('.ops-insight-line.is-selected')
                .forEach((node) => node.classList.remove('is-selected'));
            el.querySelectorAll('.ops-row.is-selected').forEach((node) => node.classList.remove('is-selected'));
            btn.classList.add('is-selected');
            const q = String(r?.question_preview || '').trim();
            showOpsRunPreview(formatOpsRunPreview(r), r?.request_id, q);
        };
        btn.addEventListener('click', openPreview);
        btn.addEventListener('dblclick', (e) => {
            e.preventDefault();
            openPreview();
            loadOpsRunIntoChat();
        });
        el.appendChild(btn);
    });
    paintOpsFilterMatch('ops-runs-filter', kindPool.length, shown, opsRunsFilterQ);
    paintOpsRunsLaneChips();
    if ((opsRunsFilterQ || opsRunsLaneFilter !== 'all') && !el.querySelector('.ops-row')) {
        const failEmpty = opsRunsLaneFilter === 'fail' && !opsRunsFilterQ;
        el.innerHTML = opsFilterMissHtml(
          failEmpty
            ? 'No failed turns. Click Clear filter for All'
            : 'Nothing matches this filter. Click Clear filter for All',
          'runs',
          {
            title: 'Nothing here yet',
            calmClass: failEmpty ? 'is-fail-empty' : 'is-calm',
          }
        );
        showOpsRunPreview('');
    }
    ensureOpsInsightsToolbarKeyboard(parkedHint);
    applyOpsRunsAttentionGlanceState();
    applyOpsDigestAttentionGlanceState();
    applyOpsDiscordAttentionGlanceState();
    applyOpsRedmineAttentionGlanceState();
    applyOpsOllamaAttentionGlanceState();
    applyOpsBraveAttentionGlanceState();
    applyOpsBrowserAttentionGlanceState();
    applyOpsMcpAttentionGlanceState();
    applyOpsCursorAttentionGlanceState();
    applyOpsPerplexityAttentionGlanceState();
    applyOpsMastodonAttentionGlanceState();
    applyOpsTelegramAttentionGlanceState();
    applyOpsSlackAttentionGlanceState();
}

function escapeHtml(s) {
    return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}



  function syncOpsIcon() {
    const icon = document.getElementById('icon-agent-ops');
    if (!icon) return;
    if (!icon.getAttribute('data-title-base')) {
      icon.setAttribute('data-title-base', icon.title || 'Agent Ops');
    }
    const open = !agentOpsCollapsed;
    if (typeof window.syncSectionIcon === 'function') {
      window.syncSectionIcon('icon-agent-ops', open);
    } else {
      icon.classList.toggle('section-open', open);
      icon.classList.toggle('status-good', open);
      icon.setAttribute('aria-pressed', open ? 'true' : 'false');
    }
    if (open) icon.classList.remove('status-warning');
    icon.title = open
      ? icon.getAttribute('data-title-base') || 'Hide Agent Ops'
      : 'Agent Ops · ↓ → glance';
  }

  function syncOpsIconHealth(redmine) {
    const icon = document.getElementById('icon-agent-ops');
    if (!icon) return;
    const st = String(redmine?.status || '').toLowerCase();
    const warn = st === 'notconfigured' || st === 'unavailable' || st === 'degraded';
    icon.classList.toggle('status-warning', warn && agentOpsCollapsed);
    if (warn && agentOpsCollapsed) {
      icon.title = `Agent Ops — Redmine ${st === 'notconfigured' ? 'not configured' : st}`;
    }
  }

  function restoreAgentOpsTab() {
    let tab = 'agents';
    if (typeof window.getCpuUiSectionValue === 'function') {
      tab = window.getCpuUiSectionValue('agent_ops_tab', 'agents') || 'agents';
    } else {
      try {
        tab = localStorage.getItem('agent_ops_tab') || 'agents';
      } catch (_) {}
    }
    if (document.getElementById(`ops-panel-${tab}`)) {
      selectOpsTab(tab);
    }
  }

  function applyOpsCollapsed(collapsed) {
    agentOpsCollapsed = collapsed;
    const section = document.getElementById('agent-ops-section') || document.querySelector('.agent-ops-section');
    const content = document.getElementById('agent-ops-content');
    const btn = document.getElementById('agent-ops-collapse-btn');
    if (typeof window.setIconPaneVisibility === 'function') {
      window.setIconPaneVisibility(section, content, collapsed, null);
    } else if (section) {
      section.classList.toggle('collapsed', collapsed);
      section.style.display = collapsed ? 'none' : '';
      if (collapsed) section.setAttribute('aria-hidden', 'true');
      else section.removeAttribute('aria-hidden');
      if (content) {
        content.classList.toggle('collapsed', collapsed);
        content.style.display = collapsed ? 'none' : '';
      }
    }
    if (btn) btn.textContent = collapsed ? '+' : '−';
    const header = document.getElementById('agent-ops-header');
    if (header) header.setAttribute('aria-expanded', String(!collapsed));
    stopOpsGlancePoll();
    const glance = document.getElementById('agent-ops-collapsed-glance');
    if (glance) glance.hidden = true;
    // Collapsed pane is display:none — do not create attention-glance nodes (#14).
    if (!collapsed) {
      applyOpsRunsAttentionGlanceState();
      applyOpsDigestAttentionGlanceState();
      applyOpsDiscordAttentionGlanceState();
      applyOpsRedmineAttentionGlanceState();
      applyOpsOllamaAttentionGlanceState();
      applyOpsBraveAttentionGlanceState();
      applyOpsBrowserAttentionGlanceState();
      applyOpsMcpAttentionGlanceState();
      applyOpsCursorAttentionGlanceState();
      applyOpsPerplexityAttentionGlanceState();
      applyOpsMastodonAttentionGlanceState();
      applyOpsTelegramAttentionGlanceState();
      applyOpsSlackAttentionGlanceState();
      refreshOpsPanelFilterAttentionGlances();
    }
    syncOpsIcon();
    if (typeof window.setSectionCollapsed === 'function') {
      window.setSectionCollapsed('agent_ops_collapsed', collapsed);
    } else {
      try {
        localStorage.setItem('agent_ops_collapsed', collapsed ? 'true' : 'false');
      } catch (_) {}
    }
    if (collapsed) {
      stopAgentOpsAutoRefresh();
    } else {
      ensureAgentOpsSetup();
      restoreAgentOpsTab();
      refreshAgentOps();
      startAgentOpsAutoRefresh();
      requestAnimationFrame(() => {
        section?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      });
    }
  }
  window.applyOpsCollapsed = applyOpsCollapsed;

  function toggleAgentOpsSection() {
    applyOpsCollapsed(!agentOpsCollapsed);
  }

  function wireCollapse() {
    const header = document.getElementById('agent-ops-header');
    const btn = document.getElementById('agent-ops-collapse-btn');
    const icon = document.getElementById('icon-agent-ops');

    if (icon && !icon.dataset.opsWired) {
      icon.dataset.opsWired = '1';
      const onIcon = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (icon.dataset.aiGated === '1') {
          const enabled =
            typeof window.tryEnableAiFromGatedIcon === 'function'
              ? await window.tryEnableAiFromGatedIcon()
              : false;
          if (!enabled) return;
        }
        toggleAgentOpsSection();
      };
      icon.addEventListener('click', onIcon);
      // SVG child clicks still hit the button; keep hit target large enough
      icon.style.pointerEvents = 'auto';
    }

    const closeBtn = document.getElementById('agent-ops-close-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        applyOpsCollapsed(true);
      });
    }

    if (header && !header.dataset.collapseA11y) {
      header.dataset.collapseA11y = '1';
      header.setAttribute('role', 'button');
      header.setAttribute('tabindex', '0');
      header.setAttribute('aria-controls', 'agent-ops-content');
      header.setAttribute('aria-expanded', String(!agentOpsCollapsed));
      header.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (e.target.closest?.('.collapse-btn, .ops-overview-link, .agent-ops-tab')) return;
        e.preventDefault();
        // Match click behavior: with icon present, keyboard collapses when open; toggles when closed/no icon
        if (icon && !agentOpsCollapsed) {
          applyOpsCollapsed(true);
          return;
        }
        if (icon && agentOpsCollapsed) {
          applyOpsCollapsed(false);
          return;
        }
        toggleAgentOpsSection();
      });
    }

    if (header) {
      header.addEventListener('click', (e) => {
        if (e.target.id === 'agent-ops-collapse-btn' || e.target.closest('.collapse-btn')) return;
        if (e.target.closest('.ops-overview-link') || e.target.closest('.agent-ops-tab')) return;
        // With an icon present, header click collapses (hide) only — open via icon
        if (icon && !agentOpsCollapsed) {
          applyOpsCollapsed(true);
          return;
        }
        if (!icon) toggleAgentOpsSection();
      });
    }
    if (btn) {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleAgentOpsSection();
      });
    }
    // Restore last open/closed from localStorage (no get_cpu_window_ui_state, #14).
    void (async () => {
      let startsCollapsed = true;
      if (typeof window.getSectionCollapsed === 'function') {
        startsCollapsed = window.getSectionCollapsed('agent_ops_collapsed');
      } else {
        try {
          const saved = localStorage.getItem('agent_ops_collapsed');
          if (saved !== null) startsCollapsed = saved === 'true';
        } catch (_) {
          startsCollapsed = true;
        }
      }
      // initAgentOps already applied localStorage; skip a second apply (#14).
      if (agentOpsCollapsed !== !!startsCollapsed) {
        applyOpsCollapsed(!!startsCollapsed);
      }
      // Capture / design-review: `?open=` is baked at window create (Rust take).
      // Skip take_open_ui_section IPC on the common collapsed path (#14).
      if (agentOpsWorkPaused()) return;
      const scrollStart = (el) => {
        try {
          el?.scrollIntoView?.({ behavior: 'auto', block: 'start' });
        } catch (_) {
          el?.scrollIntoView?.(true);
        }
      };
      let section = null;
      try {
        const raw = new URLSearchParams(window.location.search).get('open');
        const t = String(raw || '').trim();
        if (t && /^[A-Za-z0-9_-]+$/.test(t)) {
          section = t;
        }
      } catch (_) {
        section = null;
      }
      if (agentOpsWorkPaused()) return;
      if (!section) return;
      const key = String(section).trim().toLowerCase();
      if (key === 'agent-ops' || key === 'agent_ops' || key === 'ops') {
        // Expand + scroll into view (parity with ai-chat / monitors / processes).
        // Without scroll, design-review capture stays on metrics above the fold.
        applyOpsCollapsed(false);
        selectOpsTab('runs');
        const scrollOps = () => {
          const opsSection =
            document.getElementById('agent-ops-section') ||
            document.querySelector('.agent-ops-section');
          scrollStart(opsSection);
        };
        scrollOps();
        setTimeout(scrollOps, 400);
        setTimeout(scrollOps, 1200);
      } else if (
        key === 'ai-chat' ||
        key === 'ai_chat' ||
        key === 'ollama' ||
        key === 'chat'
      ) {
        applyOpsCollapsed(true);
        if (typeof window.setSectionCollapsed === 'function') {
          window.setSectionCollapsed('ollama_collapsed', false);
        } else {
          localStorage.setItem('ollama_collapsed', 'false');
        }
        const openOllama = () => {
          const ollamaSection = document.querySelector('.ollama-section');
          const ollamaContent = document.getElementById('ollama-content');
          const collapsed =
            ollamaSection?.classList.contains('collapsed') ||
            ollamaContent?.classList.contains('collapsed') ||
            ollamaContent?.style.display === 'none';
          // Expand only — icon-ollama toggles and would collapse an open section.
          if (collapsed) {
            document.getElementById('ollama-header')?.click();
          }
          try {
            ollamaSection?.scrollIntoView?.({ behavior: 'auto', block: 'start' });
          } catch (_) {
            ollamaSection?.scrollIntoView?.(true);
          }
          document.getElementById('chat-input')?.focus();
        };
        openOllama();
        setTimeout(openOllama, 400);
        setTimeout(openOllama, 1200);
      } else if (
        key === 'processes' ||
        key === 'process' ||
        key === 'process-list' ||
        key === 'process_list' ||
        key === 'top-processes'
      ) {
        applyOpsCollapsed(true);
        if (typeof window.showDetailsProcessesSections === 'function') {
          window.showDetailsProcessesSections();
        } else if (typeof window.setSectionCollapsed === 'function') {
          window.setSectionCollapsed('details_processes_collapsed', false);
        } else {
          localStorage.setItem('details_processes_collapsed', 'false');
        }
        const processesSection =
          document.getElementById('processes-section') ||
          document.querySelector(
            '.apple-processes, .arch-processes, .swiss-processes, .mat-processes, .cpu-processes, .processes-section'
          );
        setTimeout(() => {
          scrollStart(processesSection);
          const row =
            document.querySelector('#process-list .process-row[tabindex="0"]') ||
            document.querySelector('#process-list .process-row');
          row?.focus?.();
        }, 160);
      } else if (
        key === 'disk-cleanup' ||
        key === 'disk_cleanup' ||
        key === 'cleanup' ||
        key === 'disk'
      ) {
        applyOpsCollapsed(true);
        if (typeof window.setSectionCollapsed === 'function') {
          window.setSectionCollapsed('disk_cleanup_collapsed', false);
        } else {
          localStorage.setItem('disk_cleanup_collapsed', 'false');
        }
        const diskSection = document.querySelector('.disk-cleanup-section');
        const diskContent = document.getElementById('disk-cleanup-content');
        const isCollapsed =
          diskSection?.classList.contains('collapsed') ||
          diskContent?.classList.contains('collapsed');
        if (isCollapsed) {
          document.getElementById('icon-disk-cleanup')?.click();
        } else if (typeof window.refreshDiskCleanupPanel === 'function') {
          void window.refreshDiskCleanupPanel();
        }
        setTimeout(() => {
          scrollStart(document.querySelector('.disk-cleanup-section'));
          document.getElementById('disk-cleanup-run-btn')?.focus?.();
        }, 160);
      } else if (
        key === 'monitors' ||
        key === 'monitor' ||
        key === 'external' ||
        key === 'external-monitors' ||
        key === 'external_monitors'
      ) {
        applyOpsCollapsed(true);
        if (typeof window.setSectionCollapsed === 'function') {
          window.setSectionCollapsed('monitors_collapsed', false);
        } else {
          localStorage.setItem('monitors_collapsed', 'false');
        }
        const monitorsSection = document.querySelector('.monitors-section');
        const monitorsContent = document.getElementById('monitors-content');
        const isCollapsed =
          monitorsSection?.classList.contains('collapsed') ||
          monitorsContent?.classList.contains('collapsed');
        if (isCollapsed) {
          document.getElementById('icon-monitors')?.click();
        }
        setTimeout(() => {
          scrollStart(document.querySelector('.monitors-section'));
          const row =
            document.querySelector('#monitors-list .monitor-item[tabindex="0"]') ||
            document.querySelector('#monitors-list .monitor-item');
          (row || document.getElementById('monitors-menu-btn'))?.focus?.();
        }, 160);
      }
    })();
  }

  function readQuickAgentOpsCollapsed() {
    if (typeof window.getSectionCollapsed === 'function') {
      return window.getSectionCollapsed('agent_ops_collapsed');
    }
    try {
      const saved = localStorage.getItem('agent_ops_collapsed');
      if (saved !== null) return saved === 'true';
    } catch (_) {}
    return true;
  }

  function initAgentOps() {
    if (!document.getElementById('ops-health-row')) return;
    applyOpsCollapsed(readQuickAgentOpsCollapsed());
    wireCollapse();
    // Collapsed default: skip filter/keyboard/overview DOM wiring (#14).
    if (!agentOpsCollapsed) ensureAgentOpsSetup();
  }

  // Defer Agent Ops DOM wiring past first gauge paint (#14).
  // Do not arm on DOMContentLoaded — cpu.js schedules after focus/monitoring (#14).
  let agentOpsInitIdleHandle = null;
  let agentOpsInitTimeoutId = null;

  function cancelInitAgentOps() {
    if (
      agentOpsInitIdleHandle != null &&
      typeof window.cancelIdleCallback === 'function'
    ) {
      try {
        window.cancelIdleCallback(agentOpsInitIdleHandle);
      } catch (_) {
        /* ignore */
      }
    }
    agentOpsInitIdleHandle = null;
    if (agentOpsInitTimeoutId != null) {
      clearTimeout(agentOpsInitTimeoutId);
      agentOpsInitTimeoutId = null;
    }
    // Allow focus/resume to re-schedule after blur cancel (#14).
    if (!window.__macStatsAgentOpsInitArmed) {
      window.__macStatsAgentOpsInitScheduled = false;
    }
  }

  function scheduleInitAgentOps() {
    if (
      window.__macStatsAgentOpsInitScheduled ||
      window.__macStatsAgentOpsInitArmed
    ) {
      return;
    }
    window.__macStatsAgentOpsInitScheduled = true;
    const start = () => {
      agentOpsInitIdleHandle = null;
      agentOpsInitTimeoutId = null;
      // Still occluded: drop flag so focus/resume can re-schedule (#14).
      if (agentOpsWorkPaused()) {
        window.__macStatsAgentOpsInitScheduled = false;
        return;
      }
      window.__macStatsAgentOpsInitArmed = true;
      initAgentOps();
    };
    // Capture `?open=` / section intent calls start now. Do not use
    // requestIdleCallback here — its timeout fires as soon as idle (#14).
    start();
  }

  function startAgentOpsNow() {
    if (window.__macStatsAgentOpsInitArmed) return;
    cancelInitAgentOps();
    if (agentOpsWorkPaused()) return;
    window.__macStatsAgentOpsInitScheduled = true;
    window.__macStatsAgentOpsInitArmed = true;
    initAgentOps();
  }

  window.__macStatsScheduleAgentOpsInit = scheduleInitAgentOps;
  window.__macStatsStartAgentOpsNow = startAgentOpsNow;
  window.__macStatsCancelAgentOpsInit = cancelInitAgentOps;

  window.addEventListener('beforeunload', () => stopAgentOpsAutoRefresh());

  window.AgentOps = {
    refresh: refreshAgentOps,
    selectTab: selectOpsTab,
    toggle: toggleAgentOpsSection,
  };

  window.tryChainIconAgentOpsToSectionFirst = tryChainIconAgentOpsToSectionFirst;
  window.tryChainAgentOpsSectionToIconLine = tryChainAgentOpsSectionToIconLine;
  window.isOpsCollapsedGlanceVisible = isOpsCollapsedGlanceVisible;
  window.focusOpsCollapsedGlance = focusOpsCollapsedGlance;
})();
