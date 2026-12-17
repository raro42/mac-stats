# WIP-32 — clean up root 0001-docs patches

## Plan

- [x] Pick lowest GitHub WIP/FEAT: WIP-32 (issue #32)
- [x] Remove root `0001-*.patch` litter (morning-surprise format-patch dumps + sibling root patches)
- [x] Prevent recurrence: `.gitignore` root `/*.patch` + `scan_repo_quality.py` fail
- [x] Note in `docs/044_repo_quality_hygiene.md`, morning-surprises README, CHANGELOG `[Unreleased]`
- [x] `cargo check` in `src-tauri/`
- [x] Commit + push `origin/main`; rename `WIP-` → `UNTESTED-`; do not close #32

## Review

Removed 22 root `0001-*.patch` files (19 morning-surprise docs dumps + 3 scheduler format-patches). Real notes stay under `docs/ops/morning-surprises/`. Root `/*.patch` gitignored; quality scan fails on any root `.patch`. `cargo check` ok. Issue #32 left open for tester/004.
