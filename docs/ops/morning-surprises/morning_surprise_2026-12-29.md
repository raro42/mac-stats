# Morning surprise: 2026-12-29

Overnight Track B (mac-stats product ratchet, window 2026-12-28 20:00 to 2026-12-29 06:00) is still running. Digester was empty. Design review came due on Disk Cleanup. This night used the one design-review slot on Disk Cleanup. The Mac at 192.168.2.20 was still unreachable, so this was polish without a new capture. Layout daily was not due until midnight. After midnight on 2026-12-29 layout daily is due again.

## Shipped (keep)

- **v0.1.3639**: Disk Cleanup scopes empty hint now says **Add a path below. Built-ins show after a refresh**. It used to join **Add a path below** with an em dash. All themes. Disk Cleanup Last run first paint already says **Not yet this install. Will run on launch**. Design-review `feature-disk-cleanup`.
- **v0.1.3640**: Disk Cleanup icon title now says **Disk cleanup. 12 MB reclaimable** (size follows the live reclaimable total). It used to join **Disk cleanup** with an em dash. All themes. Disk Cleanup scopes empty hint already says **Add a path below. Built-ins show after a refresh**.
- **v0.1.3641**: Top CPU / GPU / RAM process glance arias now say **Top CPU process Safari at 12.3%. Click to open details** (GPU and RAM use the same period). They used to join **click to open details** with an em dash. All themes. Disk Cleanup icon title already says **Disk cleanup. 12 MB reclaimable**. Collapsed Top Processes empty aria still joins **nothing here yet** with an em dash.
- **v0.1.3642**: Collapsed Top Processes empty aria now says **Top Processes. Nothing here yet. Click to expand**. It used to join **nothing here yet** with an em dash. All themes. Top CPU / GPU / RAM process glance arias already say **Top CPU process Safari at 12.3%. Click to open details**. The Top Processes Hot attention aria still joins **click to open Hot filter** with an em dash.
- **v0.1.3643**: Top Processes Hot attention aria now says **Top Processes has 1 hot. Click to open Hot filter** (N hot uses the same period). It used to join **click to open Hot filter** with an em dash. All themes. Collapsed Top Processes empty aria already says **Top Processes. Nothing here yet. Click to expand**. The Monitors attention aria still joins **click to open Down filter** with an em dash.
- **v0.1.3644**: Monitors attention aria now says **Monitors has 1 down. Click to open Down filter** (slow uses the same period). It used to join **click to open Down filter** with an em dash. All themes. Top Processes Hot attention aria already says **Top Processes has 1 hot. Click to open Hot filter**. The Debug Log attention aria still joins **click to open Error filter** with an em dash.
- **v0.1.3645**: Debug Log attention aria now says **Debug Log has 1 error. Click to open Error filter** (warn uses the same period). It used to join **click to open Error filter** with an em dash. All themes. Monitors attention aria already says **Monitors has 1 down. Click to open Down filter**. The collapsed Debug Log glance aria still joins **click to expand** with an em dash.
- **v0.1.3646**: Collapsed Debug Log glance aria now says **Debug Log quiet. Click to expand**. It used to join **click to expand** with an em dash. All themes. Debug Log attention aria already says **Debug Log has 1 error. Click to open Error filter**. The collapsed Debug Log glance aria that reports errors still joins **click to filter** with an em dash.
- **v0.1.3647**: Collapsed Debug Log glance aria that reports errors now says **Debug Log tail has 1 error. Click to filter** (warn uses the same period). It used to join **click to filter** with an em dash. All themes. Collapsed Debug Log quiet aria already says **Debug Log quiet. Click to expand**. Last Perplexity search glance arias still join **click to focus query** / **click to open Top filter** with an em dash.
- **v0.1.3648**: Last Perplexity search glance arias now say **Last Perplexity search failed: weather. Click to focus query** and **Last Perplexity search has 12 results. Click to open Top filter**. They used to join **click to focus query** / **click to open Top filter** with an em dash. All themes. Collapsed Debug Log glance aria that reports errors already says **Debug Log tail has 1 error. Click to filter**. Monitors summary arias still join **click to add** / **click to open first DOWN site** with an em dash.
- **v0.1.3649**: Monitors summary arias now say **Nothing watching yet. Click to add**, **Monitors summary. Click to open first DOWN site**, **Monitors summary. Click to open slowest site**, and **Monitors summary. Click to open first site**. They used to join **click to add** / **click to open first DOWN site** with an em dash. All themes. Last Perplexity search glance arias already say **Last Perplexity search failed: weather. Click to focus query**. The collapsed Monitors glance fallback still joins **Monitors summary** with an em dash and **click to expand**.

## Tried / context

- Digester open: empty (0 Slowest / 7d).
- Design review: due=true at ~20:00 for feature-disk-cleanup (137d). This night used the one design-review slot. Later ticks this night should not take another design-review surface. After 3649 the recommended stale surface is still feature-disk-cleanup until a capture lands, then feature-monitors.
- Layout daily: due=false on 2026-12-28 (data-poster already marked). After midnight 2026-12-29 layout daily is due again. Recommended theme is data-poster.
- Fuel latest tick: leftover after v0.1.3648. Monitors summary arias still joined click to add / click to open first DOWN site with an em dash.
- Sibling: OpenClaw/Hermes missing git this host.
- Debug.log: no ERROR/WARN/panic clusters in window.
- Linux rack: no /Applications install/kickstart.
- GitHub Latest is v0.1.3624. Cargo.toml is v0.1.3649, twenty-five patches ahead of Latest, so the 20-patch gate is met. CI stamp and release stamp are still 2026-12-28, so this new local day can dispatch CI and cut a release. The v0.1.3624 release has the DMG. Homebrew cask and tap track v0.1.3624. The ~23:00 flush already stamped 2026-12-28.
- X: loops already live. 20:07, 20:30, 20:53, 21:17, 21:41, 22:04, 22:27, 22:50, 23:14, 23:37, and 00:01 ticks skimmed Notifications and Following. No new follower this tick (Tom Baker group already logged). Replies skipped, no send. Hour like 2/5. Like controls not visible, no new like. No send.

## Next

- Layout daily due on data-poster after midnight.
- Collapsed Monitors glance fallback still joins Monitors summary with an em dash and click to expand.
- Dark / Neon / Futuristic Monitors detail still sit on the 18% currentColor lift.
- After this ship's CI/release helpers, GitHub Latest may move if the new local day cut lands.
