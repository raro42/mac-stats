# Morning surprise: 2026-12-24

Overnight Track B (mac-stats product ratchet, window 2026-12-23 20:00 to 2026-12-24 06:00) is still running. Digester was empty. Design review came due on process list, but the night already used the one design-review slot on AI Chat. The Mac at 192.168.2.20 was still unreachable.

## Shipped (keep)

- **v0.1.3511**: AI Chat empty titles now say **Nothing here yet. Set an Ollama URL**. Ready, pick a model, paused, and offline titles use the same period. They used to join **Nothing here yet** with an em dash. Ready copy now says **Ask about CPU, RAM, schedules, or tasks. Answers stay on this Mac**. First paint on every theme matches. Design-review `feature-ai-chat`.
- **v0.1.3512**: AI Chat filter-miss titles now say **Nothing here yet. No failed turns**. You, Assistant, and empty-filter titles use the same period. They used to join **Nothing here yet** with an em dash. Filter-miss hover now says **No failed turns. Click Clear filter for All** (other filters say **Nothing matches this filter. Click Clear filter for All**).
- **v0.1.3513**: AI Chat Clear filter hover now says **Clear filter. Show every message (All)**. It used to join **Clear filter** with an em dash and **show every message (All)**. Filter-miss hover already says **No failed turns. Click Clear filter for All**.
- **v0.1.3514**: Settings Discord glance aria now says **Discord bot token not set. Click to focus the token field**. It used to join **Discord bot token not set** with an em dash and **click to focus the token field**. The glance hover already says **Discord needs a bot token. Click to paste one**.
- **v0.1.3515**: AI Chat turn glance aria now says **No turns yet. Scroll to latest**. It used to join **No turns yet** with an em dash and **scroll to latest**. The glance hover already says **Scroll to latest message and focus composer**.
- **v0.1.3516**: AI Chat live turn glance title now says **Reply in flight. Scroll to latest**. It used to join **Reply in flight** with an em dash and **scroll to latest**. The glance aria already says **No turns yet. Scroll to latest** when idle.
- **v0.1.3517**: AI Chat live turn glance aria now says **Sending reply for "...". Scroll to latest**. It used to join **Sending reply for** with an em dash and **scroll to latest**. The glance hover already says **Reply in flight. Scroll to latest**.
- **v0.1.3518**: AI Chat idle turn glance aria now says **1 turn. Last question "...". Scroll to latest** (or **N turns**). It used to join the turn label with an em dash, then **last question**, then **scroll to latest**. The live glance aria already says **Sending reply for "...". Scroll to latest**.
- **v0.1.3519**: AI Chat sending glance hover now says **Reply in flight. Click to scroll to latest**. It used to join **Reply in flight** with an em dash and **click to scroll to latest**. The live turn glance hover already says **Reply in flight. Scroll to latest**.
- **v0.1.3520**: AI Chat sending glance aria now says **AI Chat is sending. Click to watch the reply**. It used to join **AI Chat is sending** with an em dash and **click to watch the reply**. The sending glance hover already says **Reply in flight. Click to scroll to latest**.
- **v0.1.3521**: Settings Perplexity glance hover now says **Perplexity needs an API key. Click to paste one**. It used to join **Perplexity needs an API key** with an em dash and **click to paste one**. The Discord glance hover already says **Discord needs a bot token. Click to paste one**.
- **v0.1.3522**: Data Poster Monitor Settings rows now rest on solid CRT **#0b0b10**. They used to sit on a 5% white lift next to the solid popover shell and URL field. Hover still uses a soft poster accent wash. Layout-daily `data-poster`.
- **v0.1.3523**: Settings Perplexity glance aria now says **Perplexity API key not set. Click to focus the key field**. It used to join **Perplexity API key not set** with an em dash and **click to focus the key field**. The glance hover already says **Perplexity needs an API key. Click to paste one**.
- **v0.1.3524**: CPU window Perplexity glance hover now says **Perplexity needs an API key. Click to paste one**. It used to join **Perplexity needs an API key** with an em dash and **click to paste one**. Settings Perplexity glance hover already says **Perplexity needs an API key. Click to paste one**.
- **v0.1.3525**: CPU window Perplexity glance aria now says **Perplexity API key not set. Click to focus the key field**. It used to join **Perplexity API key not set** with an em dash and **click to focus the key field**. The glance hover already says **Perplexity needs an API key. Click to paste one**. Settings Perplexity glance aria already says **Perplexity API key not set. Click to focus the key field**.
- **v0.1.3526**: CPU window collapsed Perplexity glance aria now says **Perplexity needs an API key. Click to set up**. It used to join **Perplexity needs an API key** with an em dash and **click to set up**. The CPU window Perplexity glance aria already says **Perplexity API key not set. Click to focus the key field**. Settings Perplexity glance aria already says **Perplexity API key not set. Click to focus the key field**.
- **v0.1.3527**: CPU window collapsed Perplexity ready glance aria now says **Perplexity ready. Click to expand and search**. It used to join **Perplexity ready** with an em dash and **click to expand and search**. The CPU window collapsed Perplexity glance aria already says **Perplexity needs an API key. Click to set up**.
- **v0.1.3528**: AI Chat filter-row glance hover now says **Errors filter active. Click to show All** (You / Assistant use the same period). It used to join **filter active** with an em dash and **click to show All**. The Agent Ops filter-row glance hover already says **Fail filter active. Click to show All**.
- **v0.1.3529**: AI Chat filter-row glance aria now says **AI Chat Errors filter. Click to clear** (You / Assistant use the same period). It used to join **filter** with an em dash and **click to clear**. The glance hover already says **Errors filter active. Click to show All**. The Agent Ops filter-row glance aria already says **Runs Fail filter. Click to clear**.
- **v0.1.3530**: Perplexity filter-row glance hover now says **Top filter active. Click to show All** (Snippet uses the same period). It used to join **filter active** with an em dash and **click to show All**. The AI Chat filter-row glance hover already says **Errors filter active. Click to show All**.
- **v0.1.3531**: Perplexity filter-row glance aria now says **Perplexity Top filter. Click to clear** (Snippet uses the same period). It used to join **filter** with an em dash and **click to clear**. The glance hover already says **Top filter active. Click to show All**. The AI Chat filter-row glance aria already says **AI Chat Errors filter. Click to clear**.
- **v0.1.3532**: Collapsed Perplexity filter glance hover now says **Top filter active. Click to expand and show All** (Snippet uses the same period). It used to join **filter active** with an em dash and **click to expand and show All**. The Perplexity filter-row glance hover already says **Top filter active. Click to show All**.
- **v0.1.3533**: Collapsed Perplexity filter glance aria now says **Perplexity Top filter. Click to expand and clear** (Snippet uses the same period). It used to join **filter** with an em dash and **click to expand and clear**. The glance hover already says **Top filter active. Click to expand and show All**. The Perplexity filter-row glance aria already says **Perplexity Top filter. Click to clear**.
- **v0.1.3534**: Top Processes filter glance hover now says **Pinned filter active. Click to show All** (Hot uses the same period). It used to join **filter active** with an em dash and **click to show All**. The Perplexity filter-row glance hover already says **Top filter active. Click to show All**.

## Tried / context

- Digester open: empty (0 Slowest / 7d).
- Design review: due=true at ~00:23 for feature-processes (132d). Night already used the one design-review slot on AI Chat at ~20:07. Later ticks this night should not take another design-review surface.
- Layout daily: due=true after midnight on 2026-12-24. Shipped data-poster Monitor Settings row fill. Marked data-poster 2026-12-24. Dark / neon / futuristic stay in the rotate for the next layout day.
- Fuel latest tick: leftover glance copy. Top Processes filter glance hover used to join **filter active** with an em dash.
- Sibling: OpenClaw/Hermes missing git this host.
- Debug.log: no ERROR/WARN/panic clusters in window.
- Linux rack: no /Applications install/kickstart.
- X: loops already live. One x.com/home page on CDP 9222. Notifications skim, no new follower (purpleprompt / kenoqqi already logged). Like controls not visible. No like. No send.

## Next

- Layout-daily day quota used on data-poster for 2026-12-24. Dark / neon / futuristic stay in the rotate for the next layout day.
- Mac feature-* / theme-data-poster window-only recapture when Screen Recording TCC allows.
- Mixed-field toolbars stay Enter-only. Insights stay Enter-only. Top Processes filter glance aria still joins filter with an em dash. Monitors filter glance hover still joins filter active with an em dash.
