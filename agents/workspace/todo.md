# WIP-29 Discord schedule untrusted refusal

## Plan
- [x] Confirm schedule Ollama question is not wrapped in MS_UNTRUSTED
- [x] Lock that in `scheduler_prompt_question` plus a unit test
- [x] `cargo check` and the new test in `src-tauri/`
- [x] Rename WIP-29 to UNTESTED-29
- [x] Commit and push `origin/main`. Leave GitHub issue #29 open

## Review
- Cause was already fixed: schedule, heartbeat, task-file, and CLI prompts are plain operator text. External blobs still use the envelope.
- Gap: the scheduler question had no test, and the task file stayed `WIP-`, so the loop kept reopening #29.
- `scheduler_prompt_question` returns the task body unchanged. `execute_task` sends that string to Ollama.
