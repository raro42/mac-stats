# Morning surprise — 2026-12-01

Overnight autoresearch kept **v0.1.3216** (and earlier **v0.1.3215** / **v0.1.3214**).

## Shipped
- **RUN_CMD hang guard (v0.1.3216):** reject `git credential-store` / `credential-osxkeychain` / `credential-cache--daemon` / `send-email` / `imap-send` / `web--browse` / `fast-import` / `fsmonitor--daemon` — Discord cannot hang on leftover helpers, mail/browser, stdin forever, or the fsmonitor daemon after credential/GUI.
- **Instant create-tool date (v0.1.3215):** asks like **Can you create a tool that can extract today date?** answer with the clock stamp plus a short no-tool tip — Discord skips a second round-trip after the tip-only Instant reply.
- Digester now filters create-tool / time-date / prior-answer / tool-nudge historical Slowest noise (Latency sample cleaned).
- **RUN_CMD hang guard (v0.1.3214):** reject `git credential` / `credential-cache` / `difftool` / `mergetool` / `gui` / `citool`.

## Context
- Digester open stayed empty after create-tool clock+tip ship (create-tool + day/date + prior-answer Slowest → stale).
- Design-review stayed in grace (TCC / Display Shield).
- Layout-daily: Data Poster marked for 2026-12-01 (remaps already complete; one layout/day).

## Try next
- Dark layout-daily when the next calendar day opens (already spent today).
- Window-only `feature-*` recapture when Screen Recording TCC allows.
- Remote helper leftovers (`git remote-http` / `http-fetch` / kin) if still allowlisted.
- Not Quiet / Empty / create-tool-date / git-credential-gui / credential-helper-mail clones.
