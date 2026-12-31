# Morning surprise: 2027-01-01

Overnight Track B (mac-stats product ratchet, window 2026-12-31 20:00 to 2027-01-01 06:00) is still running. Digester was empty. Design review came due on AI Chat. This night used the one design-review slot on AI Chat. The Mac at 192.168.2.20 was still unreachable, so this was polish without a new capture. After midnight, layout daily came due again. The 2027-01-01 layout slot went to Data Poster. This tick shipped Data Poster AI Chat filter chip contrast.

GitHub Latest is v0.1.3700 (cut from v0.1.3673 at delta 27). CI run 52859403233 succeeded. Release run 52859420271 succeeded. Docs-push Release run 52859417399 succeeded. The v0.1.3700 release has `mac-stats_0.1.3700_aarch64.dmg`. SHA256 is `6632d77c5cb8c67f39f18245d474c6d392fcaec4698d7453113ce0293c66e985`. Homebrew cask in this checkout and the tap `raro42/homebrew-mac-stats` now track v0.1.3700. Cargo.toml is v0.1.3725, twenty-five patches ahead of Latest. CI stamp and release stamp are still 2026-12-31, so a new local day can dispatch CI and cut a release.

## Shipped (keep)

- **v0.1.3715**: Collapsed AI Chat glance hover, when Ready with a model and no turns, now says **Open AI Chat. Focus a starter**. It used to say **Show AI Chat and focus a starter**. The starter collapsed glance aria already says **Ready. Try a starter. Click to expand and try a starter**. Offline collapsed glance hover already says **Open AI Chat. Configure Ollama**. All themes. Design-review `feature-ai-chat`.
- **v0.1.3716**: Collapsed AI Chat glance hover, when there are turns, now says **Open AI Chat. Focus composer**. It used to say **Show AI Chat and focus composer**. The turns collapsed glance aria already says **1 turn. Click to expand and focus composer** (or **N turns**). Starter collapsed glance hover already says **Open AI Chat. Focus a starter**. All themes.
- **v0.1.3717**: Collapsed AI Chat glance hover, when Ready with no model, now says **Open AI Chat. Pick a model**. It used to say **Show AI Chat**. The collapsed glance aria already says **Ready. Pick a model. Click to expand**. Turns collapsed glance hover already says **Open AI Chat. Focus composer**. All themes.
- **v0.1.3718**: Collapsed AI Chat glance hover, when a filter is active, now says **Open AI Chat. You filter** (Assistant and Errors use the same period). It used to say **Show AI Chat**. The collapsed glance aria already says **You filter. Click to expand**. Collapsed glance hover when Ready with no model already says **Open AI Chat. Pick a model**. All themes.
- **v0.1.3719**: Collapsed AI Chat glance fallback hover now says **Open AI Chat.** It used to say **Show AI Chat**. The collapsed glance aria already says **AI Chat. Click to expand**. Filter collapsed glance hover already says **Open AI Chat. You filter**. All themes.
- **v0.1.3720**: Discord Cores idle now says **Cores. No core count right now.** It used to join **no core count** with an em dash. All themes. Discord Kernel idle already says **Kernel. No kernel release right now.**
- **v0.1.3721**: Discord Boot idle now says **Boot. No boot time right now.** It used to join **no boot time** with an em dash. All themes. Discord Cores idle already says **Cores. No core count right now.**
- **v0.1.3722**: Discord IP idle now says **IP. No local IPv4 right now.** It used to join **no local IPv4** with an em dash. All themes. Discord Boot idle already says **Boot. No boot time right now.**
- **v0.1.3723**: Discord Gateway idle now says **Gateway. No default gateway right now.** It used to join **no default gateway** with an em dash. All themes. Discord IP idle already says **IP. No local IPv4 right now.**
- **v0.1.3724**: Discord DNS idle now says **DNS. No nameservers right now.** It used to join **no nameservers** with an em dash. All themes. Discord Gateway idle already says **Gateway. No default gateway right now.**
- **v0.1.3725**: Data Poster AI Chat filter chips (All · You · Assistant · Errors) now rest on solid CRT **#0b0b10**. They used to sit on a 4% currentColor lift. Hover still uses a soft currentColor lift. Active / You / Assistant / Errors status washes stay. Data Poster Monitors and Perplexity filter chips already sit on solid CRT. Dark / Neon / Futuristic keep their own chip washes. Layout-daily `data-poster`. Data Poster Top Processes filter chips still sit on an 8% currentColor lift.

## Tried / context

- Digester open: empty (0 Slowest / 7d).
- Design review: due=true at ~20:00 for feature-ai-chat (139d). This night used the one design-review slot. Later ticks this night should not take another design-review surface. Feature-ai-chat stays stale until a window-only shot lands. After the polish grace, design review recommends feature-processes.
- Layout daily: due=true after midnight 2027-01-01. This tick used the day slot on data-poster. Dark / Neon / Futuristic wait for a later layout day.
- Fuel latest tick: layout daily after midnight. Data Poster AI Chat filter chips still sat on a 4% currentColor lift.
- Sibling: OpenClaw/Hermes missing git this host.
- Debug.log: no ERROR/WARN/panic clusters in window.
- Release: GitHub Latest is v0.1.3700. Cargo.toml is v0.1.3725, twenty-five patches ahead of Latest, so the 20-patch gate is met. CI stamp and release stamp are still 2026-12-31, so a new local day can dispatch CI and cut a release.
