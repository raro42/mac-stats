# Morning surprise: 2026-12-27

Overnight Track B (mac-stats product ratchet, window 2026-12-26 20:00 to 2026-12-27 06:00) is still running. Digester was empty. Design review came due on Disk Cleanup. This night used the one design-review slot on Disk Cleanup. The Mac at 192.168.2.20 was still unreachable, so this was polish without a new capture. After midnight, layout daily came due on Data Poster.

## Shipped (keep)

- **v0.1.3587**: Disk Cleanup Reclaimable now card aria now says **Reclaimable now. Click to open the first reclaimable category**. Empty says **Nothing reclaimable. Click to review cleanup scopes**. It used to join **Reclaimable now** and **Nothing reclaimable** with an em dash. The card hover already says **Click to open the first reclaimable category** and **Click to review cleanup scopes**. Design-review `feature-disk-cleanup`.
- **v0.1.3588**: Disk Cleanup Next automatic run card aria now says **Next automatic run. Click to scroll to last run summary**. When cleanup is due it says **Next automatic run due. Click to focus Clean now**. It used to join **Next automatic run** and **Next automatic run due** with an em dash. The idle card hover already says **Click to scroll to last run summary**.
- **v0.1.3589**: Disk Cleanup Runs when card aria now says **Runs when. Click to review launch and scheduled scopes**. When periodic cleanup is off it says **Runs when periodic off. Click to review launch scopes**. It used to join **Runs when** with an em dash. The idle card hover already says **Click to review scopes that run on launch and on schedule**.
- **v0.1.3590**: Disk Cleanup Enabled scopes card aria now says **Enabled scopes N of M. Click to turn more on** when some scopes are off. When every scope is on it says **Enabled scopes N of M. Click to review**. Empty says **Nothing to tidy yet. Click to add a cleanup path**. It used to join **Enabled scopes** and **Nothing to tidy yet** with an em dash. The idle card hover already says **Click to review cleanup scopes**.
- **v0.1.3591**: Disk Cleanup collapsed glance aria now says **Disk Cleanup: …. Click to expand**. When reclaimable space is showing it says **Disk Cleanup: …. Click to open reclaimable**. When cleanup is due it says **Disk Cleanup is due. Click to open Clean now**. When some scopes are off it says **Some scopes are off. Click to review**. It used to join **Disk Cleanup**, **Disk Cleanup is due**, and **Some scopes are off** with an em dash. The idle glance hover already says **Show Disk Cleanup**.
- **v0.1.3592**: Disk Cleanup Enabled scopes some-off hover now says **Click to review scopes. Some are off**. It used to join **Click to review scopes** with an em dash. The some-off card aria already says **Enabled scopes N of M. Click to turn more on**.
- **v0.1.3593**: Disk Cleanup collapsed glance due hover now says **Open Disk Cleanup. Due now**. It used to join **Open Disk Cleanup** with an em dash. The due glance aria already says **Disk Cleanup is due. Click to open Clean now**.
- **v0.1.3594**: Disk Cleanup Runs when periodic-off hover now says **Periodic cleanup is off. Click to review scopes that run on launch**. It used to join **Periodic cleanup is off** with an em dash. The periodic-off card aria already says **Runs when periodic off. Click to review launch scopes**.
- **v0.1.3595**: Disk Cleanup Next automatic run due hover now says **Cleanup is due. Click to focus Clean now**. It used to join **Cleanup is due** with an em dash. The due card aria already says **Next automatic run due. Click to focus Clean now**.
- **v0.1.3596**: Disk Cleanup attention glance aria now says **Disk Cleanup has 1 big. Click to open Big filter** when reclaimable files are showing (Reclaim uses the same period). When cleanup is due it says **Disk Cleanup is due. Click to open Clean now**. It used to join **Disk Cleanup has** and **Disk Cleanup is due** with an em dash. The collapsed glance due aria already says **Disk Cleanup is due. Click to open Clean now**.
- **v0.1.3597**: Overview Schedules hover now says **Quiet board. Cron and at-jobs show up when you add them**. It used to join **Quiet board** with an em dash. The Overview Runs hover already says **Empty ledger. Turns land after Discord or chat**.
- **v0.1.3598**: Data Poster AI Chat empty shell now rests on solid CRT **#0b0b10**. It used to sit on a 6% currentColor lift inside the messages pane. Ready / offline / not-set keep their status washes. Dark / Neon / Futuristic keep their own empty washes. Layout-daily `data-poster`.
- **v0.1.3599**: Overview Knowledge hover now says **Quiet vault. Soul and memory show up when agents write them**. It used to join **Quiet vault** with an em dash. The Overview Schedules hover already says **Quiet board. Cron and at-jobs show up when you add them**. Overview Recent hover still joins **Quiet shelf** with an em dash.
- **v0.1.3600**: Overview Recent hover now says **Quiet shelf. Session memory shows up after chats land**. It used to join **Quiet shelf** with an em dash. The Overview Knowledge hover already says **Quiet vault. Soul and memory show up when agents write them**. Overview Knowledge crowded hover still joins **knowledge files** with an em dash.
- **v0.1.3601**: Overview Knowledge crowded hover now says **N knowledge files. Vault is getting crowded**. It used to join **knowledge files** with an em dash. The Overview Recent hover already says **Quiet shelf. Session memory shows up after chats land**. Overview Recent age-unknown hover still joins **recent chats** with an em dash.
- **v0.1.3602**: Overview Recent age-unknown hover now says **N recent chats. Age unknown**. It used to join **recent chats** with an em dash. The Overview Knowledge crowded hover already says **N knowledge files. Vault is getting crowded**. Overview Recent stale hover still joins **recent chats** with an em dash.
- **v0.1.3603**: Overview Recent stale hover now says **N recent chats. Newest is … (stale)**. It used to join **recent chats** with an em dash. The Overview Recent age-unknown hover already says **N recent chats. Age unknown**.
- **v0.1.3604**: Agent Ops Redmine icon title now says **Agent Ops. Redmine not configured**. Unavailable and degraded use the same period. It used to join **Agent Ops** with an em dash. The Overview Recent stale hover already says **N recent chats. Newest is … (stale)**. Settings Brave Search glance hover still joins **Brave Search needs an API key** with an em dash.
- **v0.1.3605**: Settings Brave Search glance hover now says **Brave Search needs an API key. Click to paste one**. It used to join **Brave Search needs an API key** with an em dash. The Agent Ops Redmine icon title already says **Agent Ops. Redmine not configured**. Settings Brave Search glance aria still joins **Brave Search API key not set** with an em dash.

## Tried / context

- Digester open: empty (0 Slowest / 7d).
- Design review: due=true at ~20:00 for feature-disk-cleanup (135d). This night used the one design-review slot. Later ticks this night should not take another design-review surface. After 3587 the recommended stale surface is still feature-disk-cleanup until a capture lands, then feature-monitors.
- Layout daily: due=true after midnight on 2026-12-27. This night used the day quota on data-poster (v0.1.3598). Dark / neon / futuristic wait for the next layout day.
- Fuel latest tick: leftover after 3604. Settings Brave Search glance hover still joined Brave Search needs an API key with an em dash.
- Sibling: OpenClaw/Hermes missing git this host.
- Debug.log: no ERROR/WARN/panic clusters in window.
- Linux rack: no /Applications install/kickstart.
- GitHub Latest is v0.1.3597. Cut from v0.1.3572 at delta 25. CI stamp and release stamp are 2026-12-27. Flush stamp is still 2026-12-26. CI run 52022106486 succeeded. Release run 52022116372 succeeded. Docs-push Release run 52022115011 failed. The DMG `mac-stats_0.1.3597_aarch64.dmg` is on the release. SHA256 `00300cc1a0182bd87bcf7e361b5dab607153b54201e9c6b6de68f6a48dbc995c`. Homebrew cask and tap now track v0.1.3597. Cargo.toml is v0.1.3605, eight patches ahead of Latest, so the 20-patch gate is not met.
- X: loops already live. One x.com page on CDP 9222. Notifications skim, new followers @jamesatseraphim @mesMntainG2 @shaunnn. Hour like 0/5. No send.

## Next

- Settings Brave Search glance aria still joins Brave Search API key not set with an em dash.
- Settings MCP glance hover still joins MCP needs an HTTP/SSE URL with an em dash.
- Dark / Neon / Futuristic Monitors detail still sit on the 18% currentColor lift.
- Layout-daily day quota used on data-poster. Dark waits for the next layout day.
