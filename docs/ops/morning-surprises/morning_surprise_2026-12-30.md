# Morning surprise: 2026-12-30

Overnight Track B (mac-stats product ratchet, window 2026-12-29 20:00 to 2026-12-30 06:00) is still running. Digester was empty. Design review came due on Disk Cleanup. This night used the one design-review slot on Disk Cleanup. The Mac at 192.168.2.20 was still unreachable, so this was polish without a new capture. Layout daily is not due until midnight.

## Shipped (keep)

- **v0.1.3664**: Disk Cleanup scope and category path hover now says **~/Library/Caches/foo. Click to copy** (the live path, then the period). After a copy flash, restore uses the same title. It used to say **Click to copy path**. All themes. Debug Log path hint title already says **path. Click to copy**. Design-review `feature-disk-cleanup`. Perplexity / Debug Log empty-state fallbacks still join **Nothing here yet** with an em dash.
- **v0.1.3665**: Perplexity empty-state fallback now says **Nothing here yet. Search the web**. Debug Log empty-state fallback now says **Nothing here yet. Loads when you open Debug Log**. They used to keep an em dash copy so old first paint could rewrite. All themes. Disk Cleanup scope and category path hover already says **~/Library/Caches/foo. Click to copy**. The Monitors detail note still joins **Nothing checked yet** with an em dash.
- **v0.1.3666**: Monitors detail note now says **Nothing checked yet. Press Check now. Results stay on this Mac.** It used to join **Nothing checked yet** with an em dash. All themes. Perplexity / Debug Log empty-state fallbacks already say **Nothing here yet. Search the web**. Agent Ops Preview ready still joins with an em dash.
- **v0.1.3667**: Agent Ops Preview ready status now says **Preview ready. Enter / Space or “Load into AI Chat” · double-click also loads.** It used to join **Preview ready** with an em dash. All themes. Monitors detail note already says **Nothing checked yet. Press Check now. Results stay on this Mac.** The Monitors icon title still joins **one or more down** with an em dash.
- **v0.1.3668**: Monitors icon title now says **Monitors: 2/3 up. One or more down**. Collapsed adds **↓ → glance**. It used to join **one or more down** with an em dash. All themes. Agent Ops Preview ready already says **Preview ready. Enter / Space or “Load into AI Chat” · double-click also loads.** Agent Ops Detail ready still joins with an em dash.
- **v0.1.3669**: Agent Ops Detail ready status now says **Detail ready. Enter / Space or “Load into AI Chat” · double-click a row also loads.** It used to join **Detail ready** with an em dash. All themes. Monitors icon title already says **Monitors: 2/3 up. One or more down**. The **AI Chat input not ready** status still joins with an em dash.
- **v0.1.3670**: Agent Ops load-into-chat status now says **AI Chat input not ready. Open AI Chat once, then retry.** It used to join **AI Chat input not ready** with an em dash. All themes. Agent Ops Detail ready already says **Detail ready. Enter / Space or “Load into AI Chat” · double-click a row also loads.** The **AI Chat module not ready** status still joins with an em dash.
- **v0.1.3671**: Agent Ops session load status now says **AI Chat module not ready. Open AI Chat once, then retry.** It used to join **AI Chat module not ready** with an em dash. All themes. Agent Ops load-into-chat status already says **AI Chat input not ready. Open AI Chat once, then retry.** The **No messages to load** status still joins with an em dash.
- **v0.1.3672**: Agent Ops session preview status now says **No messages to load. Raw file preview only.** It used to join **No messages to load** with an em dash. All themes. Agent Ops session load status already says **AI Chat module not ready. Open AI Chat once, then retry.** The **No parseable turns** status still joins with an em dash.
- **v0.1.3673**: Agent Ops session preview status now says **No parseable turns. Raw file shown.** It used to join **No parseable turns** with an em dash. All themes. Agent Ops session preview status already says **No messages to load. Raw file preview only.** Insights Period still joins the start and end dates with an em dash.

## Tried / context

- Digester open: empty (0 Slowest / 7d).
- Design review: due=true at ~20:08 for feature-disk-cleanup (138d). This night used the one design-review slot. Later ticks this night should not take another design-review surface. After 3664 the recommended stale surface is feature-agent-ops (Disk Cleanup in polish grace). Feature-disk-cleanup stays stale until a window-only shot lands.
- Layout daily: due=false on 2026-12-29 (data-poster already marked). After midnight 2026-12-30 layout daily comes due again. Recommended theme is dark.
- Fuel latest tick: leftover after v0.1.3672. Agent Ops session preview status still joined **No parseable turns** with an em dash.
- Sibling: OpenClaw/Hermes missing git this host.
- Debug.log: no ERROR/WARN/panic clusters in window.
