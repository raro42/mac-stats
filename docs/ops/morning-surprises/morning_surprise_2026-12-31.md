# Morning surprise: 2026-12-31

Overnight Track B (mac-stats product ratchet, window 2026-12-30 20:00 to 2026-12-31 06:00) is still running. Digester was empty. Design review came due on Agent Ops. This night used the one design-review slot on Agent Ops. The Mac at 192.168.2.20 was still unreachable, so this was polish without a new capture. Layout daily stays used for 2026-12-30 on Data Poster.

GitHub Latest is v0.1.3673 (cut from v0.1.3649 at delta 24). CI run 52632997224 failed because the macOS runner was not acquired. Release run 52633020745 succeeded and the v0.1.3673 DMG is on the release. SHA256 is 4568fc400594190ed69a624e229d26c2e1dfb9b132e4b5a301b949969e0e7ae9. Docs-push Release run 52633018151 failed. Homebrew cask and tap now track v0.1.3673. Cargo.toml is v0.1.3698, twenty-five patches ahead of Latest, so the 20-patch gate is met. A release was already cut today, so another cut waits until the next local day.

## Shipped (keep)

- **v0.1.3690**: Agent Ops collapsed glance hover, when Discord is Ready, now says **Open Agent Ops. Discord gateway**. It used to say **Show Agent Ops Discord gateway**. The Ready collapsed glance aria already says the live glance line, then **Click to expand and preview**. Offline collapsed glance hover already says **Open Agent Ops. Discord is offline**. All themes. Design-review `feature-agent-ops`.
- **v0.1.3691**: Agent Ops collapsed glance hover, when Discord is empty, now says **Open Agent Ops.** It used to say **Show Agent Ops**. Ready collapsed glance hover already says **Open Agent Ops. Discord gateway**. Offline collapsed glance hover already says **Open Agent Ops. Discord is offline**. Empty collapsed glance aria already says the live glance line, then **Click to expand Agent Ops**. All themes. Discord `/logs warn` empty still joins **Nothing here yet** with an em dash.
- **v0.1.3692**: Discord `/logs warn` empty now says **Nothing here yet. No WARN lines in this tail.** It used to join **Nothing here yet** with an em dash. All themes. Discord `/logs error` empty already says **Nothing here yet. No ERROR lines in this tail.** Discord Top Processes empty still joins **Nothing here yet** with an em dash.
- **v0.1.3693**: Discord Top Processes empty now says **Nothing here yet. Open the CPU window so Top Processes can fill in.** It used to join **Nothing here yet** with an em dash. All themes. Discord `/logs warn` empty already says **Nothing here yet. No WARN lines in this tail.** Discord Top CPU empty still joins **nothing here yet** with an em dash.
- **v0.1.3694**: Discord Top CPU empty now says **Top CPU. Nothing here yet. Open the CPU window so Top Processes can fill in.** It used to join **nothing here yet** with an em dash. All themes. Discord Top Processes empty already says **Nothing here yet. Open the CPU window so Top Processes can fill in.** Discord Top RAM empty still joins **nothing here yet** with an em dash.
- **v0.1.3695**: Discord Top RAM empty now says **Top RAM. Nothing here yet. Open the CPU window so Top Processes can fill in.** It used to join **nothing here yet** with an em dash. All themes. Discord Top CPU empty already says **Top CPU. Nothing here yet. Open the CPU window so Top Processes can fill in.** Discord Top GPU empty still joins **nothing here yet** with an em dash.
- **v0.1.3696**: Discord Top GPU empty now says **Top GPU. Nothing here yet. Open the CPU window so Top Processes can fill in.** It used to join **nothing here yet** with an em dash. All themes. Discord Top RAM empty already says **Top RAM. Nothing here yet. Open the CPU window so Top Processes can fill in.** Discord Top GPU idle still joins **no process is using the GPU** with an em dash.
- **v0.1.3697**: Discord Top GPU idle now says **Top GPU. No process is using the GPU right now.** It used to join **no process is using the GPU** with an em dash. All themes. Discord Top GPU empty already says **Top GPU. Nothing here yet. Open the CPU window so Top Processes can fill in.** Discord Freq idle still joins **no frequency reading** with an em dash.
- **v0.1.3698**: Discord Freq idle now says **Freq. No frequency reading right now. Open the CPU window.** It used to join **no frequency reading** with an em dash. All themes. Discord Top GPU idle already says **Top GPU. No process is using the GPU right now.** Discord Temp idle still joins **no temperature reading** with an em dash.

## Tried / context

- Digester open: empty (0 Slowest / 7d).
- Design review: due=true at ~20:08 for feature-agent-ops (106d). This night used the one design-review slot. Later ticks this night should not take another design-review surface. Feature-agent-ops stays stale until a window-only shot lands. At ~23:17 design review recommended feature-ai-chat (138d).
- Layout daily: due=false on 2026-12-30 (data-poster already marked). Dark / Neon / Futuristic wait for a later layout day.
- Fuel latest tick: leftover after v0.1.3697. Discord Freq idle still joined **no frequency reading** with an em dash.
- Sibling: OpenClaw/Hermes missing git this host.
- Debug.log: no ERROR/WARN/panic clusters in window.
- Release: GitHub Latest is v0.1.3673. Cargo.toml is v0.1.3698, twenty-five patches ahead of Latest, so the 20-patch gate is met. A release was already cut today, so another cut waits until the next local day. CI stamp, release stamp, and flush stamp are 2026-12-30.
