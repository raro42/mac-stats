# Morning surprise — 2026-12-01

Overnight autoresearch kept **v0.1.3224** (and earlier **v0.1.3223** / **v0.1.3222** / **v0.1.3221** / **v0.1.3220** / **v0.1.3219** / **v0.1.3218** / **v0.1.3217** / **v0.1.3216** / **v0.1.3215** / **v0.1.3214**).

## Shipped
- **RUN_CMD hang guard (v0.1.3224):** reject `git submodule` / `cat-file --batch*` / `hash-object --stdin` / `--stdin-paths` — Discord cannot hang on nested clone/update waits or stdin batch/hash pipes leftover after difftool--helper / hook / for-each-repo. Finite `git cat-file -t HEAD` and `git hash-object <file>` stay allowed.
- **RUN_CMD hang guard (v0.1.3223):** reject `git difftool--helper` / `hook` / `for-each-repo` — Discord cannot hang on GUI helper wait, hook runner wait, or multi-repo command fan-out leftover after maintenance / bisect / am.
- **RUN_CMD hang guard (v0.1.3222):** reject `git maintenance` / `bisect` / `am` — Discord cannot hang on background scheduler, interactive bisect, or mailbox/stdin apply leftover after cvsimport / svn.
- **RUN_CMD hang guard (v0.1.3221):** reject `git cvsimport` / `svn` — Discord cannot hang on CVS/SVN bridge network, auth, or long import streams leftover after request-pull / bundle.
- **RUN_CMD hang guard (v0.1.3220):** reject `git request-pull` / `bundle` — Discord cannot hang on remote pull-summary waits or huge/stdin bundle streams leftover after quiltimport / fast-export.
- **RUN_CMD hang guard (v0.1.3219):** reject `git quiltimport` / `fast-export` / `archimport` / `cvsexportcommit` — Discord cannot hang on quilt series, stream export, or Arch / CVS bridge leftover after filter-branch / askpass / p4.
- **RUN_CMD hang guard (v0.1.3218):** reject `git filter-branch` / `gui--askpass` / `p4` — Discord cannot hang on history rewrite, password GUI, or Perforce bridge leftover after remote-http helpers.
- **RUN_CMD hang guard (v0.1.3217):** reject `git remote-http` / `remote-https` / `remote-ftp` / `remote-ftps` / `remote-fd` / `remote-ext` / `http-fetch` / `http-push` — Discord cannot hang on leftover remote-http helpers or network waits after credential-helper/mail/daemon.
- **RUN_CMD hang guard (v0.1.3216):** reject `git credential-store` / `credential-osxkeychain` / `credential-cache--daemon` / `send-email` / `imap-send` / `web--browse` / `fast-import` / `fsmonitor--daemon`.
- **Instant create-tool date (v0.1.3215):** asks like **Can you create a tool that can extract today date?** answer with the clock stamp plus a short no-tool tip.
- Digester filters create-tool / time-date / prior-answer / tool-nudge historical Slowest noise.
- **RUN_CMD hang guard (v0.1.3214):** reject `git credential` / `credential-cache` / `difftool` / `mergetool` / `gui` / `citool`.

## Context
- Digester open stayed empty after create-tool clock+tip ship (create-tool + day/date + prior-answer Slowest → stale).
- Design-review stayed in grace (TCC / Display Shield).
- Layout-daily: Data Poster marked for 2026-12-01 (remaps already complete; one layout/day).

## Try next
- Dark layout-daily when the next calendar day opens (already spent today).
- Window-only `feature-*` recapture when Screen Recording TCC allows.
- Other forever-git leftovers if still allowlisted (`update-index --stdin` / `check-attr --stdin` / `check-ignore --stdin` / `column`) — not Quiet clones.
- Not Quiet / Empty / create-tool-date / credential-helper-mail / remote-http / filter-branch / quiltimport / request-pull / cvsimport / maintenance / difftool--helper / submodule clones.
