// included by gateway.rs — agent_ops
/// Crash-safe text write (Hermes-style temp + fsync + rename).
pub(crate) fn write_text_atomic(path: &Path, text: &str) -> Result<(), String> {
    crate::config::write_text_atomic(path, text)
}


#[derive(Debug, Clone, Serialize)]
pub struct LiveSessionSummary {
    pub source: String,
    pub session_id: u64,
    pub message_count: usize,
    pub last_activity: String,
    pub preview: String,
    /// True when last activity is past the periodic compaction idle threshold (30m).
    pub idle: bool,
}


#[derive(Debug, Clone, Serialize)]
pub struct SessionMessageRow {
    pub role: String,
    pub content: String,
}


#[derive(Debug, Clone, Serialize)]
pub struct SessionFileSummary {
    pub name: String,
    pub path: String,
    pub source_hint: String,
    pub slug: String,
    pub modified_ms: u64,
    pub size_bytes: u64,
    /// Last user message preview (Agent Ops resume UX).
    pub preview: String,
}


#[derive(Debug, Clone, Serialize)]
pub struct MemoryFileSummary {
    pub name: String,
    pub path: String,
    pub kind: String,
    pub size_bytes: u64,
    pub line_count: usize,
    pub modified_ms: u64,
}


#[derive(Debug, Clone, Serialize)]
pub struct RunTurnSummary {
    pub ts: String,
    pub lane: String,
    pub wall_ms: u64,
    pub tools: Vec<String>,
    pub question_preview: String,
    pub ok: bool,
    pub request_id: String,
}


#[derive(Debug, Clone, Serialize)]
pub struct RunInsightCandidate {
    pub kind: String,
    pub reason: String,
    pub wall_ms: u64,
    pub lane: String,
    pub question_preview: String,
    pub request_id: String,
}


#[derive(Debug, Clone, Serialize)]
pub struct RunsInsights {
    pub turns: usize,
    pub ok_count: usize,
    pub fail_count: usize,
    pub p50_ms: u64,
    pub mean_ms: u64,
    pub max_ms: u64,
    /// Turns included in p50/mean/max/slowest after shipped-instant noise filters.
    pub latency_sample: usize,
    pub by_lane: Vec<(String, usize)>,
    /// Hermes-style platform/source mix (`entry` from runs.jsonl: discord, agent_router, …).
    pub by_entry: Vec<(String, usize)>,
    /// Hermes Platforms leftover: distinct Discord `channel_id` values (skip missing).
    pub channel_count: usize,
    /// Hermes Platforms leftover: short label of the busiest channel (`…3725`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub busiest_channel: Option<String>,
    /// Turn count on `busiest_channel`.
    pub busiest_channel_count: usize,
    /// Hermes Activity: weekday label of the busiest local day (`Mon`…`Sun`), when known.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub busiest_day: Option<String>,
    pub busiest_day_count: usize,
    /// Hermes Activity: local hour 0–23 of the busiest hour, when known.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub busiest_hour: Option<u32>,
    pub busiest_hour_count: usize,
    /// Distinct local calendar days with ≥1 turn.
    pub active_days: usize,
    /// Longest run of consecutive local calendar days with activity (Hermes best streak).
    pub max_streak: usize,
    pub by_tool: Vec<(String, usize)>,
    /// Hermes overview leftover: sum of `tool_steps` across turns (total tool calls).
    pub total_tool_calls: usize,
    /// Hermes overview leftover: turns with `pre_routed: true` (instant / slash adapters).
    pub pre_routed_count: usize,
    /// Mean `tool_steps` across turns (Hermes avg tools / session analogue).
    pub avg_tool_steps: f64,
    /// Turns where `verify_passed` was present (Some).
    pub verify_scored: usize,
    /// Among `verify_scored`, how many passed.
    pub verify_pass_count: usize,
    /// Hermes Notable leftover: max `tool_steps` on any turn (Most tool calls).
    pub most_tools_steps: usize,
    /// Preview of the most-tools turn (truncated question).
    pub most_tools_preview: String,
    /// Wall ms of the most-tools turn.
    pub most_tools_wall_ms: u64,
    /// Lane of the most-tools turn.
    pub most_tools_lane: String,
    /// Request id of the most-tools turn (Agent Ops preview / Load into AI Chat).
    pub most_tools_request_id: String,
    /// Whether the most-tools turn succeeded.
    pub most_tools_ok: bool,
    /// Timestamp of the most-tools turn.
    pub most_tools_ts: String,
    /// Tools used on the most-tools turn.
    pub most_tools_tools: Vec<String>,
    /// Hermes Notable leftover: max `wall_ms` on any turn (Longest session → longest turn).
    pub longest_wall_ms: u64,
    /// Preview of the longest-wall turn (truncated question).
    pub longest_wall_preview: String,
    /// Lane of the longest-wall turn.
    pub longest_wall_lane: String,
    /// Request id of the longest-wall turn (Agent Ops preview / Load into AI Chat).
    pub longest_wall_request_id: String,
    /// Whether the longest-wall turn succeeded.
    pub longest_wall_ok: bool,
    /// Timestamp of the longest-wall turn.
    pub longest_wall_ts: String,
    /// Tools used on the longest-wall turn.
    pub longest_wall_tools: Vec<String>,
    /// Turns that skipped plan LLM (`skipped_plan_llm` in runs.jsonl) — CapEx glance.
    pub skipped_plan_count: usize,
    /// Turns that skipped verify LLM.
    pub skipped_verify_count: usize,
    /// Turns that skipped criteria LLM.
    pub skipped_criteria_count: usize,
    /// Turns that skipped topic LLM.
    pub skipped_topic_count: usize,
    /// Mean `reply_chars` across turns (Hermes overview reply-size leftover).
    pub reply_chars_mean: u64,
    /// Median `reply_chars` across turns.
    pub reply_chars_p50: u64,
    /// Max `reply_chars` on any turn.
    pub reply_chars_max: u64,
    /// Hermes Notable leftover: max `reply_chars` turn (Most messages → most reply).
    pub most_reply_chars: u64,
    /// Preview of the most-reply turn (truncated question).
    pub most_reply_preview: String,
    /// Lane of the most-reply turn.
    pub most_reply_lane: String,
    /// Wall ms of the most-reply turn.
    pub most_reply_wall_ms: u64,
    /// Request id of the most-reply turn (Agent Ops preview / Load into AI Chat).
    pub most_reply_request_id: String,
    /// Whether the most-reply turn succeeded.
    pub most_reply_ok: bool,
    /// Timestamp of the most-reply turn.
    pub most_reply_ts: String,
    /// Tools used on the most-reply turn.
    pub most_reply_tools: Vec<String>,
    /// Hermes Active time leftover: sum of all `wall_ms` (burned wall clock).
    pub active_wall_ms: u64,
    /// Mean `wall_ms` across all turns (Hermes avg session / avg turn analogue).
    pub avg_wall_ms: u64,
    /// Hermes Period leftover: first local calendar day of turns (`Nov 20`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub period_start: Option<String>,
    /// Hermes Period leftover: last local calendar day of turns (`Nov 26`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub period_end: Option<String>,
    pub candidates: Vec<RunInsightCandidate>,
    pub slowest: Vec<RunTurnSummary>,
    pub recent: Vec<RunTurnSummary>,
    /// Discord gateway reconnect line (process lifetime).
    pub discord_gateway: String,
    /// From `~/.mac-stats/improvements/latest.json` (digester).
    pub digest_open_count: usize,
    pub digest_stale_count: usize,
    pub digest_generated_at: String,
    pub digest_open_hints: Vec<String>,
    /// Digester stale / already-shipped hints (ignored by overnight fuel).
    pub digest_stale_hints: Vec<String>,
    /// Digester provenance: `python`, `rust-native`, or empty if missing.
    pub digest_source: String,
    /// Seconds since this mac-stats process started (Agent Ops Version card).
    pub process_uptime_secs: u64,
    /// When set, stats cover only the last N days of runs.jsonl (Hermes `/insights [days]`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window_days: Option<u32>,
}


#[derive(Debug, Clone, Serialize, Default)]
pub struct DigestSummary {
    pub open_count: usize,
    pub stale_count: usize,
    pub turns: usize,
    pub generated_at: String,
    pub open_hints: Vec<String>,
    pub stale_hints: Vec<String>,
    pub path: String,
    pub source: String,
}


pub(super) fn file_mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}


pub fn parse_session_filename(name: &str) -> (String, String) {
    // session-memory-<sourceOrId>-<ts>-<slug>.md  or  session-memory-<id>-...
    let stem = name.trim_end_matches(".md");
    let rest = stem
        .strip_prefix("session-memory-")
        .unwrap_or(stem);
    let parts: Vec<&str> = rest.split('-').collect();
    if parts.len() >= 3 {
        let source = parts[0].to_string();
        let slug = parts[2..].join("-");
        (source, slug)
    } else {
        ("unknown".into(), rest.to_string())
    }
}


/// True when `last_activity` RFC3339 is at/past the periodic compaction idle threshold.
pub(crate) fn live_session_idle_from_rfc3339(ts: &str) -> bool {
    let Ok(parsed) = chrono::DateTime::parse_from_rfc3339(ts.trim()) else {
        return false;
    };
    let mins = chrono::Utc::now()
        .signed_duration_since(parsed.with_timezone(&chrono::Utc))
        .num_minutes();
    mins >= crate::commands::compaction::INACTIVE_THRESHOLD_MINUTES
}

/// In-memory Discord/UI sessions currently held by the process.
#[tauri::command]
pub fn list_live_sessions() -> Vec<LiveSessionSummary> {
    let mut rows: Vec<_> = crate::session_memory::list_sessions()
        .into_iter()
        .map(|e| {
            let last_activity = e.last_activity.to_rfc3339();
            let idle = live_session_idle_from_rfc3339(&last_activity);
            LiveSessionSummary {
                source: e.source,
                session_id: e.session_id,
                message_count: e.message_count,
                last_activity,
                preview: e.preview,
                idle,
            }
        })
        .collect();
    rows.sort_by(|a, b| b.last_activity.cmp(&a.last_activity));
    rows
}


/// Messages for a live in-memory session (Agent Ops resume / preview).
#[tauri::command]
pub fn read_live_session_messages(source: String, session_id: u64) -> Vec<SessionMessageRow> {
    crate::session_memory::get_messages(source.trim(), session_id)
        .into_iter()
        .map(|(role, content)| SessionMessageRow { role, content })
        .collect()
}


/// Parsed user/assistant turns from a session markdown file under ~/.mac-stats/session/.
#[tauri::command]
pub fn read_session_file_messages(path: String) -> Result<Vec<SessionMessageRow>, String> {
    let text = read_session_file(path)?;
    Ok(crate::session_memory::parse_session_markdown(&text)
        .into_iter()
        .map(|(role, content)| SessionMessageRow { role, content })
        .collect())
}


/// Recent persisted session markdown under ~/.mac-stats/session/.
#[tauri::command]
pub fn list_session_files(limit: Option<u32>) -> Result<Vec<SessionFileSummary>, String> {
    let dir = Config::session_dir();
    if !dir.is_dir() {
        return Ok(vec![]);
    }
    let lim = limit.unwrap_or(40).clamp(1, 200) as usize;
    let mut rows = Vec::new();
    for ent in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let ent = ent.map_err(|e| e.to_string())?;
        let path = ent.path();
        if path.extension().and_then(|e| e.to_str()) != Some("md") {
            continue;
        }
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        if !name.starts_with("session-memory-") {
            continue;
        }
        let meta = ent.metadata().map_err(|e| e.to_string())?;
        let (source_hint, slug) = parse_session_filename(&name);
        let size_bytes = meta.len();
        let preview =
            crate::session_memory::last_user_preview_from_session_path(&path, size_bytes);
        rows.push(SessionFileSummary {
            name,
            path: path.display().to_string(),
            source_hint,
            slug,
            modified_ms: file_mtime_ms(&meta),
            size_bytes,
            preview,
        });
    }
    rows.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    rows.truncate(lim);
    Ok(rows)
}


/// Read a session markdown file. Path must be under ~/.mac-stats/session/.
#[tauri::command]
pub fn read_session_file(path: String) -> Result<String, String> {
    let p = sanitize_under_dir(&path, &Config::session_dir())?;
    fs::read_to_string(&p).map_err(|e| e.to_string())
}


/// Global + Discord channel memory files.
#[tauri::command]
pub fn list_memory_files() -> Result<Vec<MemoryFileSummary>, String> {
    let dir = Config::agents_dir();
    if !dir.is_dir() {
        return Ok(vec![]);
    }
    let mut rows = Vec::new();
    for ent in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let ent = ent.map_err(|e| e.to_string())?;
        let path = ent.path();
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        let kind = if name == "memory.md" {
            "global"
        } else if name == "soul.md" {
            "soul"
        } else if name.starts_with("memory-discord-") {
            "discord"
        } else if name == "memory-main.md" {
            "main"
        } else {
            continue;
        };
        let meta = ent.metadata().map_err(|e| e.to_string())?;
        let content = fs::read_to_string(&path).unwrap_or_default();
        rows.push(MemoryFileSummary {
            name,
            path: path.display().to_string(),
            kind: kind.into(),
            size_bytes: meta.len(),
            line_count: content.lines().count(),
            modified_ms: file_mtime_ms(&meta),
        });
    }
    rows.sort_by(|a, b| a.kind.cmp(&b.kind).then(a.name.cmp(&b.name)));
    Ok(rows)
}


#[tauri::command]
pub fn read_memory_file(path: String) -> Result<String, String> {
    let p = sanitize_under_dir(&path, &Config::agents_dir())?;
    let name = p
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("");
    if !(name == "memory.md"
        || name == "soul.md"
        || name == "memory-main.md"
        || name.starts_with("memory-discord-"))
    {
        return Err("Not a memory/soul file".into());
    }
    fs::read_to_string(&p).map_err(|e| e.to_string())
}


/// Tail + Hermes-lite insights over ~/.mac-stats/runs.jsonl.
#[tauri::command]
pub fn get_runs_insights(limit: Option<u32>) -> Result<RunsInsights, String> {
    Ok(compute_runs_insights(limit.unwrap_or(50)))
}


/// Shared analytics used by Agent Ops UI and Discord `/insights`.
pub fn compute_runs_insights(limit: u32) -> RunsInsights {
    compute_runs_insights_for(limit, None)
}


/// Parse optional day window from `/insights 7`, `/failed 7`, `/slow 7`, `/instant 7`, etc.
pub fn parse_insights_days(content: &str) -> Option<u32> {
    let n = content
        .trim()
        .trim_start_matches('@')
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    let n = n
        .trim_start_matches("werner")
        .trim_start_matches(',')
        .trim()
        .trim_start_matches("please")
        .trim()
        .trim_start_matches("can you")
        .trim()
        .trim_start_matches("could you")
        .trim()
        .trim_start_matches("show me")
        .trim()
        .trim_start_matches("show")
        .trim()
        .trim_start_matches("view")
        .trim()
        .trim_start_matches("see")
        .trim()
        .trim_start_matches("open")
        .trim()
        .trim_start_matches("list")
        .trim()
        .trim_start_matches("the")
        .trim()
        .trim_end_matches('?')
        .trim();
    let rest = if let Some(r) = n.strip_prefix("/insights") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("insights") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("usage insights") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("usage analytics") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("/failed") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("/slow") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("/instant") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("/direct") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("/lite") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("failed runs") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("slow runs") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("instant runs") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("direct runs") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("lite runs") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("failed") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("failures") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("slow") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("instant") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("direct") {
        r.trim()
    } else if let Some(r) = n.strip_prefix("lite") {
        r.trim()
    } else {
        return None;
    };
    if rest.is_empty() {
        return None;
    }
    let parts: Vec<&str> = rest.split_whitespace().collect();
    let mut i = 0;
    while i < parts.len() {
        if parts[i] == "--days" && i + 1 < parts.len() {
            if let Ok(d) = parts[i + 1].parse::<u32>() {
                return Some(d.clamp(1, 90));
            }
            return None;
        }
        if let Ok(d) = parts[i].parse::<u32>() {
            return Some(d.clamp(1, 90));
        }
        i += 1;
    }
    None
}


/// `days`: when set, only include turns with `ts` within the last N days (1–90).
pub fn compute_runs_insights_for(limit: u32, days: Option<u32>) -> RunsInsights {
    let path = crate::commands::run_telemetry::runs_jsonl_path();
    let lim = limit.clamp(1, 200) as usize;
    let gateway = crate::discord::format_discord_gateway_insights_line();
    let digest = load_digest_summary();
    let window_days = days.map(|d| d.clamp(1, 90));
    let since = window_days.map(|d| chrono::Utc::now() - chrono::Duration::days(d as i64));
    let empty = RunsInsights {
        turns: 0,
        ok_count: 0,
        fail_count: 0,
        p50_ms: 0,
        mean_ms: 0,
        max_ms: 0,
        latency_sample: 0,
        by_lane: vec![],
        by_entry: vec![],
        channel_count: 0,
        busiest_channel: None,
        busiest_channel_count: 0,
        busiest_day: None,
        busiest_day_count: 0,
        busiest_hour: None,
        busiest_hour_count: 0,
        active_days: 0,
        max_streak: 0,
        by_tool: vec![],
        total_tool_calls: 0,
        pre_routed_count: 0,
        avg_tool_steps: 0.0,
        verify_scored: 0,
        verify_pass_count: 0,
        most_tools_steps: 0,
        most_tools_preview: String::new(),
        most_tools_wall_ms: 0,
        most_tools_lane: String::new(),
        most_tools_request_id: String::new(),
        most_tools_ok: true,
        most_tools_ts: String::new(),
        most_tools_tools: vec![],
        longest_wall_ms: 0,
        longest_wall_preview: String::new(),
        longest_wall_lane: String::new(),
        longest_wall_request_id: String::new(),
        longest_wall_ok: true,
        longest_wall_ts: String::new(),
        longest_wall_tools: vec![],
        skipped_plan_count: 0,
        skipped_verify_count: 0,
        skipped_criteria_count: 0,
        skipped_topic_count: 0,
        reply_chars_mean: 0,
        reply_chars_p50: 0,
        reply_chars_max: 0,
        most_reply_chars: 0,
        most_reply_preview: String::new(),
        most_reply_lane: String::new(),
        most_reply_wall_ms: 0,
        most_reply_request_id: String::new(),
        most_reply_ok: true,
        most_reply_ts: String::new(),
        most_reply_tools: vec![],
        active_wall_ms: 0,
        avg_wall_ms: 0,
        period_start: None,
        period_end: None,
        candidates: vec![],
        slowest: vec![],
        recent: vec![],
        discord_gateway: gateway.clone(),
        digest_open_count: digest.open_count,
        digest_stale_count: digest.stale_count,
        digest_generated_at: digest.generated_at.clone(),
        digest_open_hints: digest.open_hints.clone(),
        digest_stale_hints: digest.stale_hints.clone(),
        digest_source: digest.source.clone(),
        process_uptime_secs: crate::state::process_uptime_secs(),
        window_days,
    };
    if !path.is_file() {
        return empty;
    }
    let text = match fs::read_to_string(&path) {
        Ok(t) => t,
        Err(_) => return empty,
    };
    let mut recent = Vec::new();
    let mut walls: Vec<u64> = Vec::new();
    let mut latency_walls: Vec<u64> = Vec::new();
    let mut slowest_pool: Vec<RunTurnSummary> = Vec::new();
    let mut ok_count = 0usize;
    let mut fail_count = 0usize;
    let mut lane_counts: std::collections::BTreeMap<String, usize> =
        std::collections::BTreeMap::new();
    let mut entry_counts: std::collections::BTreeMap<String, usize> =
        std::collections::BTreeMap::new();
    let mut channel_counts: std::collections::BTreeMap<String, usize> =
        std::collections::BTreeMap::new();
    let mut tool_counts: std::collections::BTreeMap<String, usize> =
        std::collections::BTreeMap::new();
    let mut activity_tss: Vec<chrono::DateTime<chrono::Utc>> = Vec::new();
    let mut candidates: Vec<RunInsightCandidate> = Vec::new();
    let mut pre_routed_count = 0usize;
    let mut tool_steps_sum: u64 = 0;
    let mut verify_scored = 0usize;
    let mut verify_pass_count = 0usize;
    let mut most_tools_steps = 0usize;
    let mut most_tools_preview = String::new();
    let mut most_tools_wall_ms = 0u64;
    let mut most_tools_lane = String::new();
    let mut most_tools_request_id = String::new();
    let mut most_tools_ok = true;
    let mut most_tools_ts = String::new();
    let mut most_tools_tools: Vec<String> = Vec::new();
    let mut longest_wall_ms = 0u64;
    let mut longest_wall_preview = String::new();
    let mut longest_wall_lane = String::new();
    let mut longest_wall_request_id = String::new();
    let mut longest_wall_ok = true;
    let mut longest_wall_ts = String::new();
    let mut longest_wall_tools: Vec<String> = Vec::new();
    let mut most_reply_chars = 0u64;
    let mut most_reply_preview = String::new();
    let mut most_reply_lane = String::new();
    let mut most_reply_wall_ms = 0u64;
    let mut most_reply_request_id = String::new();
    let mut most_reply_ok = true;
    let mut most_reply_ts = String::new();
    let mut most_reply_tools: Vec<String> = Vec::new();
    let mut skipped_plan_count = 0usize;
    let mut skipped_verify_count = 0usize;
    let mut skipped_criteria_count = 0usize;
    let mut skipped_topic_count = 0usize;
    let mut reply_chars_vals: Vec<u64> = Vec::new();

    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let v: serde_json::Value = match serde_json::from_str(line) {
            Ok(v) => v,
            Err(_) => continue,
        };
        let parsed_ts = v
            .get("ts")
            .and_then(|x| x.as_str())
            .and_then(parse_run_ts);
        if let Some(since) = since {
            match parsed_ts {
                Some(t) if t >= since => {}
                Some(_) => continue,
                None => continue,
            }
        }
        if let Some(t) = parsed_ts {
            activity_tss.push(t);
        }
        let wall = v.get("wall_ms").and_then(|x| x.as_u64()).unwrap_or(0);
        walls.push(wall);
        let ok = v.get("ok").and_then(|x| x.as_bool()).unwrap_or(true);
        if ok {
            ok_count += 1;
        } else {
            fail_count += 1;
        }
        let lane = v
            .get("lane")
            .and_then(|x| x.as_str())
            .unwrap_or("?")
            .to_string();
        *lane_counts.entry(lane.clone()).or_default() += 1;
        let entry = v
            .get("entry")
            .and_then(|x| x.as_str())
            .unwrap_or("?")
            .to_string();
        *entry_counts.entry(entry).or_default() += 1;
        // Hermes Platforms leftover: distinct Discord channel_id (skip null / empty).
        let channel_id = v.get("channel_id").and_then(|x| {
            x.as_u64()
                .map(|n| n.to_string())
                .or_else(|| x.as_i64().map(|n| n.to_string()))
                .or_else(|| {
                    x.as_str()
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty() && s != "null" && s != "None")
                })
        });
        if let Some(ch) = channel_id {
            *channel_counts.entry(ch).or_default() += 1;
        }
        let tools = v
            .get("tools")
            .and_then(|t| t.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| x.as_str().map(|s| s.to_string()))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        for t in &tools {
            *tool_counts.entry(t.clone()).or_default() += 1;
        }
        if v.get("pre_routed")
            .and_then(|x| x.as_bool())
            .unwrap_or(false)
        {
            pre_routed_count += 1;
        }
        let tool_steps = v
            .get("tool_steps")
            .and_then(|x| x.as_u64())
            .unwrap_or(0);
        tool_steps_sum += tool_steps;
        if let Some(passed) = v.get("verify_passed").and_then(|x| x.as_bool()) {
            verify_scored += 1;
            if passed {
                verify_pass_count += 1;
            }
        }
        let question_preview = v
            .get("question_preview")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let request_id = v
            .get("request_id")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let ts = v
            .get("ts")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        // Hermes Notable: prefer tool_steps; fall back to tools.len() when steps missing.
        let notable_steps = (tool_steps as usize).max(tools.len());
        if notable_steps > most_tools_steps {
            most_tools_steps = notable_steps;
            most_tools_wall_ms = wall;
            most_tools_lane = lane.clone();
            most_tools_preview = question_preview.chars().take(48).collect();
            most_tools_request_id = request_id.clone();
            most_tools_ok = ok;
            most_tools_ts = ts.clone();
            most_tools_tools = tools.clone();
        }
        // Hermes Notable leftover: Longest session → longest turn by wall_ms.
        if wall > longest_wall_ms {
            longest_wall_ms = wall;
            longest_wall_lane = lane.clone();
            longest_wall_preview = question_preview.chars().take(48).collect();
            longest_wall_request_id = request_id.clone();
            longest_wall_ok = ok;
            longest_wall_ts = ts.clone();
            longest_wall_tools = tools.clone();
        }
        if v
            .get("skipped_plan_llm")
            .and_then(|x| x.as_bool())
            .unwrap_or(false)
        {
            skipped_plan_count += 1;
        }
        if v
            .get("skipped_verify_llm")
            .and_then(|x| x.as_bool())
            .unwrap_or(false)
        {
            skipped_verify_count += 1;
        }
        if v
            .get("skipped_criteria_llm")
            .and_then(|x| x.as_bool())
            .unwrap_or(false)
        {
            skipped_criteria_count += 1;
        }
        if v
            .get("skipped_topic_llm")
            .and_then(|x| x.as_bool())
            .unwrap_or(false)
        {
            skipped_topic_count += 1;
        }
        // runs.jsonl reply_chars may serialize as u64 or i64.
        let reply_chars = v
            .get("reply_chars")
            .and_then(|x| {
                x.as_u64()
                    .or_else(|| x.as_i64().map(|n| n.max(0) as u64))
                    .or_else(|| x.as_f64().map(|n| n.max(0.0) as u64))
            })
            .unwrap_or(0);
        reply_chars_vals.push(reply_chars);
        // Hermes Notable leftover: Most messages → most reply_chars turn.
        if reply_chars > most_reply_chars {
            most_reply_chars = reply_chars;
            most_reply_wall_ms = wall;
            most_reply_lane = lane.clone();
            most_reply_preview = question_preview.chars().take(48).collect();
            most_reply_request_id = request_id.clone();
            most_reply_ok = ok;
            most_reply_ts = ts.clone();
            most_reply_tools = tools.clone();
        }
        if let Some(c) = classify_candidate(&lane, wall, &tools, &question_preview, &request_id) {
            candidates.push(c);
        }
        let summary = RunTurnSummary {
            ts: ts.clone(),
            lane: lane.clone(),
            wall_ms: wall,
            tools: tools.clone(),
            question_preview: question_preview.clone(),
            ok,
            request_id,
        };
        // Digester Slowest parity: exclude shipped instant noise from latency + Slowest.
        if !is_insights_slowest_noise(&lane, wall, &tools, &question_preview) {
            latency_walls.push(wall);
            slowest_pool.push(summary.clone());
        }
        recent.push(summary);
    }

    let turns = walls.len();
    let latency_sample = latency_walls.len();
    let max_ms = latency_walls.iter().copied().max().unwrap_or(0);
    let mean_ms = if latency_sample == 0 {
        0
    } else {
        latency_walls.iter().sum::<u64>() / latency_sample as u64
    };
    let mut sorted = latency_walls;
    sorted.sort_unstable();
    let p50_ms = if sorted.is_empty() {
        0
    } else {
        sorted[sorted.len() / 2]
    };

    let mut slowest = slowest_pool;
    slowest.sort_by(|a, b| b.wall_ms.cmp(&a.wall_ms));
    slowest.truncate(5);

    candidates.sort_by(|a, b| b.wall_ms.cmp(&a.wall_ms));
    candidates.truncate(8);

    let mut by_tool: Vec<_> = tool_counts.into_iter().collect();
    by_tool.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    by_tool.truncate(12);

    if recent.len() > lim {
        recent = recent.split_off(recent.len() - lim);
    }
    recent.reverse();
    let by_lane: Vec<_> = lane_counts.into_iter().collect();
    let mut by_entry: Vec<_> = entry_counts.into_iter().collect();
    by_entry.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    let channel_count = channel_counts.len();
    let (busiest_channel, busiest_channel_count) = channel_counts
        .into_iter()
        .max_by(|a, b| a.1.cmp(&b.1).then(a.0.cmp(&b.0)))
        .map(|(id, n)| (Some(format_channel_short(&id)), n))
        .unwrap_or((None, 0));
    let activity = compute_runs_activity_patterns(&activity_tss);
    let total_tool_calls = tool_steps_sum as usize;
    let avg_tool_steps = if turns == 0 {
        0.0
    } else {
        tool_steps_sum as f64 / turns as f64
    };
    let reply_chars_max = reply_chars_vals.iter().copied().max().unwrap_or(0);
    let reply_chars_mean = if reply_chars_vals.is_empty() {
        0
    } else {
        reply_chars_vals.iter().sum::<u64>() / reply_chars_vals.len() as u64
    };
    let mut reply_sorted = reply_chars_vals;
    reply_sorted.sort_unstable();
    let reply_chars_p50 = if reply_sorted.is_empty() {
        0
    } else {
        reply_sorted[reply_sorted.len() / 2]
    };
    // Hermes Active time: sum of wall_ms (all turns) + mean wall (avg turn).
    let active_wall_ms = walls.iter().copied().sum::<u64>();
    let avg_wall_ms = if turns == 0 {
        0
    } else {
        active_wall_ms / turns as u64
    };
    // Hermes Period: first → last local calendar day from runs.jsonl `ts`.
    let (period_start, period_end) = period_labels_from_tss(&activity_tss);
    RunsInsights {
        turns,
        ok_count,
        fail_count,
        p50_ms,
        mean_ms,
        max_ms,
        latency_sample,
        by_lane,
        by_entry,
        channel_count,
        busiest_channel,
        busiest_channel_count,
        busiest_day: activity.busiest_day,
        busiest_day_count: activity.busiest_day_count,
        busiest_hour: activity.busiest_hour,
        busiest_hour_count: activity.busiest_hour_count,
        active_days: activity.active_days,
        max_streak: activity.max_streak,
        by_tool,
        total_tool_calls,
        pre_routed_count,
        avg_tool_steps,
        verify_scored,
        verify_pass_count,
        most_tools_steps,
        most_tools_preview,
        most_tools_wall_ms,
        most_tools_lane,
        most_tools_request_id,
        most_tools_ok,
        most_tools_ts,
        most_tools_tools,
        longest_wall_ms,
        longest_wall_preview,
        longest_wall_lane,
        longest_wall_request_id,
        longest_wall_ok,
        longest_wall_ts,
        longest_wall_tools,
        skipped_plan_count,
        skipped_verify_count,
        skipped_criteria_count,
        skipped_topic_count,
        reply_chars_mean,
        reply_chars_p50,
        reply_chars_max,
        most_reply_chars,
        most_reply_preview,
        most_reply_lane,
        most_reply_wall_ms,
        most_reply_request_id,
        most_reply_ok,
        most_reply_ts,
        most_reply_tools,
        active_wall_ms,
        avg_wall_ms,
        period_start,
        period_end,
        candidates,
        slowest,
        recent,
        discord_gateway: gateway,
        digest_open_count: digest.open_count,
        digest_stale_count: digest.stale_count,
        digest_generated_at: digest.generated_at,
        digest_open_hints: digest.open_hints,
        digest_stale_hints: digest.stale_hints,
        digest_source: digest.source,
        process_uptime_secs: crate::state::process_uptime_secs(),
        window_days,
    }
}

/// Compact Discord channel id for insights (`…3725` when longer than 6 chars).
pub(super) fn format_channel_short(id: &str) -> String {
    let id = id.trim();
    if id.is_empty() {
        return "?".into();
    }
    if id.chars().count() <= 6 {
        return id.to_string();
    }
    let tail: String = id.chars().rev().take(4).collect::<String>().chars().rev().collect();
    format!("…{tail}")
}

/// Hermes Period labels from UTC timestamps (`Nov 20`, `Nov 26, 2025` when year differs).
pub(super) fn period_labels_from_tss(
    tss: &[chrono::DateTime<chrono::Utc>],
) -> (Option<String>, Option<String>) {
    use chrono::Local;
    let Some(min_t) = tss.iter().min().copied() else {
        return (None, None);
    };
    let Some(max_t) = tss.iter().max().copied() else {
        return (None, None);
    };
    let start_local = min_t.with_timezone(&Local);
    let end_local = max_t.with_timezone(&Local);
    let start_y = start_local.format("%Y").to_string();
    let end_y = end_local.format("%Y").to_string();
    let start = if start_y == end_y {
        start_local.format("%b %d").to_string()
    } else {
        start_local.format("%b %d, %Y").to_string()
    };
    let end = if start_y == end_y {
        end_local.format("%b %d").to_string()
    } else {
        end_local.format("%b %d, %Y").to_string()
    };
    (Some(start), Some(end))
}

/// Hermes-style activity glance from turn timestamps (local weekday / hour / streak).
#[derive(Debug, Clone, Default)]
pub struct RunsActivityPatterns {
    pub busiest_day: Option<String>,
    pub busiest_day_count: usize,
    pub busiest_hour: Option<u32>,
    pub busiest_hour_count: usize,
    pub active_days: usize,
    pub max_streak: usize,
}

const WEEKDAY_LABELS: [&str; 7] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/// Compute busiest day/hour + active days + max consecutive-day streak (Hermes parity).
pub fn compute_runs_activity_patterns(
    tss: &[chrono::DateTime<chrono::Utc>],
) -> RunsActivityPatterns {
    use chrono::{Datelike, Local, Timelike};
    if tss.is_empty() {
        return RunsActivityPatterns::default();
    }
    let mut day_counts = [0usize; 7];
    let mut hour_counts = [0usize; 24];
    let mut daily: std::collections::BTreeSet<chrono::NaiveDate> =
        std::collections::BTreeSet::new();
    for ts in tss {
        let local = ts.with_timezone(&Local);
        day_counts[local.weekday().num_days_from_monday() as usize] += 1;
        hour_counts[local.hour() as usize] += 1;
        daily.insert(local.date_naive());
    }
    let (busiest_day_idx, busiest_day_count) = day_counts
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.cmp(b.1).then(b.0.cmp(&a.0)))
        .map(|(i, c)| (i, *c))
        .unwrap_or((0, 0));
    let (busiest_hour_idx, busiest_hour_count) = hour_counts
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.cmp(b.1).then(b.0.cmp(&a.0)))
        .map(|(i, c)| (i, *c))
        .unwrap_or((0, 0));
    let active_days = daily.len();
    let max_streak = max_consecutive_day_streak(&daily.into_iter().collect::<Vec<_>>());
    RunsActivityPatterns {
        busiest_day: if busiest_day_count > 0 {
            Some(WEEKDAY_LABELS[busiest_day_idx].to_string())
        } else {
            None
        },
        busiest_day_count,
        busiest_hour: if busiest_hour_count > 0 {
            Some(busiest_hour_idx as u32)
        } else {
            None
        },
        busiest_hour_count,
        active_days,
        max_streak,
    }
}

fn max_consecutive_day_streak(dates: &[chrono::NaiveDate]) -> usize {
    if dates.is_empty() {
        return 0;
    }
    let mut max_streak = 1usize;
    let mut current = 1usize;
    for w in dates.windows(2) {
        let gap = (w[1] - w[0]).num_days();
        if gap == 1 {
            current += 1;
            max_streak = max_streak.max(current);
        } else if gap > 1 {
            current = 1;
        }
        // gap == 0 (same day) should not happen with a set; ignore.
    }
    max_streak
}

/// Format local hour 0–23 as `12AM` / `1PM` (Hermes gateway glance).
pub fn format_busiest_hour_label(hour: u32) -> String {
    let h = hour % 24;
    let ampm = if h < 12 { "AM" } else { "PM" };
    let display = match h % 12 {
        0 => 12,
        n => n,
    };
    format!("{display}{ampm}")
}


pub(super) fn digest_json_path() -> PathBuf {
    if let Ok(p) = std::env::var("MAC_STATS_DIGEST_JSON") {
        let t = p.trim();
        if !t.is_empty() {
            return PathBuf::from(t);
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        PathBuf::from(home)
            .join(".mac-stats")
            .join("improvements")
            .join("latest.json")
    } else {
        std::env::temp_dir()
            .join("mac-stats-improvements")
            .join("latest.json")
    }
}


pub(super) fn digest_md_path() -> PathBuf {
    let json = digest_json_path();
    if json.file_name().and_then(|n| n.to_str()) == Some("latest.json") {
        return json.with_extension("md");
    }
    if let Ok(home) = std::env::var("HOME") {
        PathBuf::from(home)
            .join(".mac-stats")
            .join("improvements")
            .join("latest.md")
    } else {
        std::env::temp_dir()
            .join("mac-stats-improvements")
            .join("latest.md")
    }
}


/// Load digester summary written by `scripts/digest_agent_runs.py`.
pub fn load_digest_summary() -> DigestSummary {
    let path = digest_json_path();
    let mut summary = DigestSummary {
        path: path.display().to_string(),
        ..Default::default()
    };
    let Ok(text) = fs::read_to_string(&path) else {
        return summary;
    };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else {
        return summary;
    };
    summary.generated_at = v
        .get("generated_at")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    summary.turns = v.get("turns").and_then(|x| x.as_u64()).unwrap_or(0) as usize;
    summary.open_count = v.get("open_count").and_then(|x| x.as_u64()).unwrap_or(0) as usize;
    summary.stale_count = v.get("stale_count").and_then(|x| x.as_u64()).unwrap_or(0) as usize;
    summary.source = v
        .get("source")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    summary.open_hints = v
        .get("open")
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    item.get("hint")
                        .and_then(|h| h.as_str())
                        .map(|s| s.to_string())
                })
                .take(5)
                .collect()
        })
        .unwrap_or_default();
    summary.stale_hints = v
        .get("stale")
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    item.get("hint")
                        .and_then(|h| h.as_str())
                        .map(|s| s.to_string())
                })
                .take(5)
                .collect()
        })
        .unwrap_or_default();
    summary
}


#[tauri::command]
pub fn get_digest_summary() -> DigestSummary {
    load_digest_summary()
}


/// Candidate digester script locations (dev tree + optional override).
pub(super) fn digest_script_candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(p) = std::env::var("MAC_STATS_DIGEST_SCRIPT") {
        let t = p.trim();
        if !t.is_empty() {
            out.push(PathBuf::from(t));
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        let home = PathBuf::from(home);
        out.push(home.join("projects/mac-stats/scripts/digest_agent_runs.py"));
        out.push(home.join("src/mac-stats/scripts/digest_agent_runs.py"));
    }
    // Relative to cwd when running from repo
    out.push(PathBuf::from("scripts/digest_agent_runs.py"));
    out.push(PathBuf::from("../scripts/digest_agent_runs.py"));
    out
}


/// User-facing digest refresh line. Provenance (python path / rust-native) stays internal.
pub(super) fn format_digest_refreshed_line(open: usize, stale: usize, turns: usize) -> String {
    format!("Digest refreshed: {open} open · {stale} stale · {turns} turns")
}

/// User-facing digest refresh fail line. Provenance stays internal.
pub(super) fn format_digest_refresh_failed_line(err: &str) -> String {
    format!("Digest refresh failed: {err}")
}

/// Refresh `~/.mac-stats/improvements/latest.{md,json}` via Python digester when available,
/// otherwise a Rust-native fallback that writes `latest.json` (Agent Ops still works offline).
#[tauri::command]
pub fn refresh_agent_digest() -> String {
    let out_dir = digest_json_path()
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    let _ = fs::create_dir_all(&out_dir);

    if let Some(script) = digest_script_candidates().into_iter().find(|p| p.is_file()) {
        match std::process::Command::new("python3")
            .arg(&script)
            .arg("--days")
            .arg("7")
            .arg("--out")
            .arg(out_dir.join("latest.md"))
            .output()
        {
            Ok(o) if o.status.success() => {
                let summary = load_digest_summary();
                return format_digest_refreshed_line(
                    summary.open_count,
                    summary.stale_count,
                    summary.turns,
                );
            }
            Ok(o) => {
                let err = String::from_utf8_lossy(&o.stderr);
                tracing::warn!(
                    target: "mac_stats::digest",
                    "python digester failed (exit {:?}): {} — using Rust fallback",
                    o.status.code(),
                    err.chars().take(160).collect::<String>()
                );
            }
            Err(e) => {
                tracing::warn!(
                    target: "mac_stats::digest",
                    "python digester spawn failed: {} — using Rust fallback",
                    e
                );
            }
        }
    }

    match write_digest_native(7) {
        Ok(summary) => format_digest_refreshed_line(
            summary.open_count,
            summary.stale_count,
            summary.turns,
        ),
        Err(e) => format_digest_refresh_failed_line(&e),
    }
}


pub fn parse_run_ts(s: &str) -> Option<chrono::DateTime<chrono::Utc>> {
    let s = if s.ends_with('Z') {
        format!("{}+00:00", &s[..s.len().saturating_sub(1)])
    } else {
        s.to_string()
    };
    chrono::DateTime::parse_from_rfc3339(&s)
        .ok()
        .map(|dt| dt.with_timezone(&chrono::Utc))
        .or_else(|| {
            chrono::DateTime::parse_from_str(&s, "%Y-%m-%dT%H:%M:%S%.f%z")
                .ok()
                .map(|dt| dt.with_timezone(&chrono::Utc))
        })
}


pub(super) fn shipped_cutoffs() -> (
    chrono::DateTime<chrono::Utc>,
    chrono::DateTime<chrono::Utc>,
    chrono::DateTime<chrono::Utc>,
    chrono::DateTime<chrono::Utc>,
    chrono::DateTime<chrono::Utc>,
) {
    use chrono::{TimeZone, Utc};
    (
        Utc.with_ymd_and_hms(2026, 7, 20, 15, 45, 0).unwrap(),
        // Instant time/date lane: "what day is today?" + day/date starts (v0.1.3158).
        Utc.with_ymd_and_hms(2026, 11, 28, 19, 5, 0).unwrap(),
        Utc.with_ymd_and_hms(2026, 7, 20, 21, 0, 0).unwrap(),
        Utc.with_ymd_and_hms(2026, 7, 20, 14, 0, 0).unwrap(),
        Utc.with_ymd_and_hms(2026, 7, 21, 4, 30, 0).unwrap(),
    )
}


pub(super) fn is_stale_shipped_candidate(
    hint: &str,
    q: &str,
    ts: Option<chrono::DateTime<chrono::Utc>>,
) -> bool {
    let Some(ts) = ts else {
        return false;
    };
    let (ver, time, weather, greet, wakeup) = shipped_cutoffs();
    let hl = hint.to_lowercase();
    let ql = q.to_lowercase();
    if hl.contains("instant version") && ts < ver {
        return true;
    }
    if hl.contains("instant time") && ts < time {
        return true;
    }
    if hl.contains("greeting") && ts < greet {
        return true;
    }
    if ts < weather && (ql.contains("wether") || ql.contains("weather")) {
        if hl.contains("open-meteo")
            || hl.contains("weather via search")
            || hl.contains("brave")
            || hl.contains("zero-tool")
            || hl.contains("instant")
        {
            return true;
        }
    }
    if ts < wakeup
        && (ql.contains("wake-up") || ql.contains("wakeup") || ql.contains("wake up"))
        && (hl.contains("zero-tool") || hl.contains("instant") || hl.contains("wake"))
    {
        return true;
    }
    false
}


pub(super) fn hint_for_run(rec: &serde_json::Value) -> Option<String> {
    let q = rec
        .get("question_preview")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_lowercase();
    let wall = rec.get("wall_ms").and_then(|x| x.as_u64()).unwrap_or(0);
    let lane = rec.get("lane").and_then(|x| x.as_str()).unwrap_or("?");
    let tools = rec
        .get("tools")
        .and_then(|t| t.as_array())
        .map(|a| a.len())
        .unwrap_or(0);
    let tool_steps = rec.get("tool_steps").and_then(|x| x.as_u64()).unwrap_or(0);
    if wall >= 5_000 && matches!(lane, "lite" | "direct" | "full") && tools == 0 && tool_steps == 0
    {
        if q.contains("version") {
            return Some("Promote to INSTANT version lane".into());
        }
        if q.contains("wake-up") || q.contains("wakeup") || q.contains("wake up") {
            return Some("Promote to INSTANT wake-up / morning greeting lane".into());
        }
        if q.contains("time") || q.contains("uhr") || q.contains("hora") || q.contains("date")
            || q.contains("what day")
            || q.contains("which day")
        {
            // Build-a-tool asks are not clock fuel.
            let toolish = (q.contains("create") || q.contains("build") || q.contains("write"))
                && (q.contains("tool") || q.contains("function") || q.contains("script"));
            if !toolish {
                return Some("Promote to INSTANT time/date lane".into());
            }
        }
        if matches!(
            q.trim(),
            "ping" | "hi" | "hello" | "hey" | "thanks" | "thank you"
        ) {
            return Some("Promote to INSTANT greeting/thanks lane".into());
        }
        if wall >= 15_000 {
            return Some(
                "Zero-tool slow turn — consider instant/pre-route or smaller model".into(),
            );
        }
    }
    if wall >= 15_000
        && lane == "direct"
        && tools > 0
        && (q.contains("weather") || q.contains("wether"))
    {
        let tool_names = rec
            .get("tools")
            .and_then(|t| t.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| x.as_str())
                    .collect::<Vec<_>>()
                    .join(",")
                    .to_uppercase()
            })
            .unwrap_or_default();
        if tool_names.contains("BRAVE") || tool_names.contains("PERPLEXITY") {
            return Some(
                "Weather via search — prefer Open-Meteo INSTANT when place is clear".into(),
            );
        }
    }
    None
}


/// Write `latest.json` (+ short `latest.md`) without Python.
pub(super) fn write_digest_native(days: i64) -> Result<DigestSummary, String> {
    let path = crate::commands::run_telemetry::runs_jsonl_path();
    let since = chrono::Utc::now() - chrono::Duration::days(days);
    let mut latency_walls: Vec<u64> = Vec::new();
    let mut by_lane: std::collections::BTreeMap<String, usize> =
        std::collections::BTreeMap::new();
    let mut by_entry: std::collections::BTreeMap<String, usize> =
        std::collections::BTreeMap::new();
    let mut open: Vec<serde_json::Value> = Vec::new();
    let mut stale: Vec<serde_json::Value> = Vec::new();
    let mut turns = 0usize;

    if path.is_file() {
        let text = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        for line in text.lines() {
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            let Ok(rec) = serde_json::from_str::<serde_json::Value>(line) else {
                continue;
            };
            let ts = rec
                .get("ts")
                .and_then(|x| x.as_str())
                .and_then(parse_run_ts);
            if let Some(t) = ts {
                if t < since {
                    continue;
                }
            } else {
                continue;
            }
            turns += 1;
            let wall = rec.get("wall_ms").and_then(|x| x.as_u64()).unwrap_or(0);
            let lane = rec
                .get("lane")
                .and_then(|x| x.as_str())
                .unwrap_or("?")
                .to_string();
            *by_lane.entry(lane.clone()).or_default() += 1;
            let entry = rec
                .get("entry")
                .and_then(|x| x.as_str())
                .unwrap_or("?")
                .to_string();
            *by_entry.entry(entry).or_default() += 1;
            let tools = rec
                .get("tools")
                .and_then(|t| t.as_array())
                .map(|a| {
                    a.iter()
                        .filter_map(|x| x.as_str().map(|s| s.to_string()))
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let preview = rec
                .get("question_preview")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string();
            if !is_insights_slowest_noise(&lane, wall, &tools, &preview) {
                latency_walls.push(wall);
            }
            let rid = rec
                .get("request_id")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string();
            if let Some(hint) = hint_for_run(&rec) {
                let item = serde_json::json!({
                    "wall_ms": wall,
                    "hint": hint,
                    "question_preview": preview.chars().take(120).collect::<String>(),
                    "request_id": rid,
                    "ts": ts.map(|t| t.to_rfc3339()),
                });
                if is_stale_shipped_candidate(
                    item.get("hint").and_then(|h| h.as_str()).unwrap_or(""),
                    &preview,
                    ts,
                ) {
                    stale.push(item);
                } else {
                    open.push(item);
                }
            }
        }
    }

    latency_walls.sort_unstable();
    let p50 = if latency_walls.is_empty() {
        0
    } else {
        latency_walls[latency_walls.len() / 2]
    };
    let max_ms = latency_walls.iter().copied().max().unwrap_or(0);
    let generated = chrono::Utc::now().to_rfc3339();
    let payload = serde_json::json!({
        "generated_at": generated,
        "days": days,
        "turns": turns,
        "latency_sample": latency_walls.len(),
        "open_count": open.len(),
        "stale_count": stale.len(),
        "p50_ms": p50,
        "max_ms": max_ms,
        "by_lane": by_lane,
        "by_entry": by_entry,
        "open": open,
        "stale": stale,
        "markdown_path": digest_json_path().with_extension("md").display().to_string(),
        "source": "rust-native",
    });

    let json_path = digest_json_path();
    if let Some(parent) = json_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    write_text_atomic(
        &json_path,
        &(serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())? + "\n"),
    )?;

    let md_path = json_path.with_extension("md");
    let md = format!(
        "# Agent run digest ({days}d)\n\nGenerated: {generated}\nTurns: **{turns}**\n\n## Improvement candidates\n{}\n\n## Stale / already shipped\n{}\n",
        if open.is_empty() {
            "_None this window (open)._".to_string()
        } else {
            open.iter()
                .take(10)
                .filter_map(|i| {
                    Some(format!(
                        "- **{}** — {} ms",
                        i.get("hint")?.as_str()?,
                        i.get("wall_ms")?.as_u64()?
                    ))
                })
                .collect::<Vec<_>>()
                .join("\n")
        },
        if stale.is_empty() {
            "_None._".to_string()
        } else {
            format!("_{} stale candidate(s) ignored._", stale.len())
        }
    );
    let _ = write_text_atomic(&md_path, &md);

    // Build summary from this write — do not re-read shared latest.json (python
    // digester / parallel tests can race and flip source to "python").
    Ok(DigestSummary {
        open_count: open.len(),
        stale_count: stale.len(),
        turns,
        generated_at: generated,
        open_hints: open
            .iter()
            .filter_map(|item| {
                item.get("hint")
                    .and_then(|h| h.as_str())
                    .map(|s| s.to_string())
            })
            .take(5)
            .collect(),
        stale_hints: stale
            .iter()
            .filter_map(|item| {
                item.get("hint")
                    .and_then(|h| h.as_str())
                    .map(|s| s.to_string())
            })
            .take(5)
            .collect(),
        path: json_path.display().to_string(),
        source: "rust-native".to_string(),
    })
}


/// True for read-only digest open/candidate asks — cached summary only, no digester spawn.
/// View/see/show me/open/list-the NL (v0.1.1046). Exact `open digest` / `open the digest`
/// only for open. After normalize strips `show me` / `show`, prefer `the digest` so
/// `show me the digest` stays read-only (bare `show me digest` → `digest` still refreshes).
/// Does not steal `/digest` refresh, path/size/age, or digester spawn.
pub fn looks_like_digest_open_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 64 || n.contains(" this ") || n.contains("research") {
        return false;
    }
    // Refresh / path / size / age stay on their lanes (keyword-only; no nested looks_like_*).
    if n.contains("refresh")
        || n.contains("rerun")
        || n.contains("rescan")
        || n.contains("recompute")
        || n.contains("run digester")
        || n.contains("run digest")
        || n.contains("update digest")
        || n.contains("update digester")
        || n == "digest"
        || n == "/digest"
        || n.contains("size")
        || n.contains("big")
        || n.contains("large")
        || n.contains("bytes")
        || contains_age_token(&n)
        || n.contains("how old")
        || n.contains("stale")
        || n.contains("when")
        || n.contains("path")
        || n.contains("where")
        || n.contains("why")
        || n.contains("explain")
        || n.contains("fix")
    {
        return false;
    }
    matches!(
        n.as_str(),
        "digest open"
            | "open digest"
            | "open the digest"
            | "the digest"
            | "view digest"
            | "view the digest"
            | "see digest"
            | "see the digest"
            | "show the digest"
            | "show me the digest"
            | "list digest"
            | "list the digest"
            | "open candidates"
            | "digest candidates"
            | "open digest hints"
            | "any open candidates"
            | "show open candidates"
            | "view open candidates"
            | "see open candidates"
            | "list open candidates"
            | "list the open candidates"
            | "show me the open candidates"
            | "the open candidates"
            | "view digest open"
            | "see digest open"
            | "list digest open"
            | "view digest candidates"
            | "see digest candidates"
            | "list digest candidates"
            | "list the digest candidates"
            | "view open digest"
            | "see open digest"
            | "list open digest"
    )
}


/// True for `/digest` / `run digest` operator asks that re-run the digester.
/// View/see/list-the stay on open (read-only). Refresh phrases + bare `digest` / `/digest`
/// (and `show me digest` after normalize → `digest`) still re-run the digester.
pub fn looks_like_digest_refresh_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 64 || n.contains(" this ") || n.contains("research") {
        return false;
    }
    if looks_like_digest_open_request(content) {
        return false;
    }
    // Do not steal read-only size/age (keyword-only; no nested looks_like_*).
    if n.contains("size")
        || n.contains("big")
        || n.contains("large")
        || n.contains("bytes")
        || contains_age_token(&n)
        || n.contains("how old")
        || n.contains("stale")
        || n.contains("when")
        || n.contains("path")
        || n.contains("where")
    {
        return false;
    }
    matches!(
        n.as_str(),
        "digest"
            | "/digest"
            | "run digest"
            | "run the digest"
            | "refresh digest"
            | "refresh the digest"
            | "agent digest"
            | "run digester"
            | "run the digester"
            | "refresh digester"
            | "refresh the digester"
            | "update digest"
            | "update the digest"
            | "update digester"
            | "rerun digest"
            | "rerun the digest"
            | "rerun digester"
            | "rescan digest"
            | "rescan the digest"
            | "rescan digester"
            | "scan digester"
            | "recompute digest"
    )
}


/// True for any digest operator ask (refresh or read-only open).
pub fn looks_like_digest_request(content: &str) -> bool {
    looks_like_digest_open_request(content) || looks_like_digest_refresh_request(content)
}


/// Digest open words for status lines. Zero is calm (CPU window parity), not a problem count.
/// Inventory asks (“how many open”) still return a number.
pub(super) fn digest_open_status_bit(n: usize) -> String {
    if n == 0 {
        "**queue clear**".to_string()
    } else if n == 1 {
        "**1** open".to_string()
    } else {
        format!("**{n}** open")
    }
}


/// Digest stale words for status lines. Zero is calm (CPU window parity).
pub(super) fn digest_stale_status_bit(n: usize) -> String {
    if n == 0 {
        "**nothing stale**".to_string()
    } else if n == 1 {
        "**1** stale".to_string()
    } else {
        format!("**{n}** stale")
    }
}


/// Zero-LLM digest open snapshot from cached `latest.json` (no Python digester).
pub fn format_digest_open_gateway() -> String {
    let summary = load_digest_summary();
    if summary.open_count == 0 {
        // Keep calm "queue clear" and still say open candidates (operator / test parity).
        return format!(
            "**Digest:** {} · **0** open candidates · `/digest` for a fresh scan.",
            digest_open_status_bit(0)
        );
    }
    let mut reply = format!(
        "**Digest:** **{}** open candidate(s)",
        summary.open_count
    );
    if !summary.open_hints.is_empty() {
        reply.push_str("\n**Open:** ");
        reply.push_str(&summary.open_hints.join("; "));
    }
    if !summary.generated_at.is_empty() {
        let age = age_from_rfc3339(&summary.generated_at);
        reply.push_str(&format!(
            "\n_Cached {age} ago · `/digest` to refresh._"
        ));
    }
    reply
}


/// Zero-LLM digest age from cached `latest.json` (no Python digester).
pub fn format_digest_age_gateway() -> String {
    let summary = load_digest_summary();
    if summary.generated_at.is_empty() {
        return "**Digest:** no cached digest yet · run `/digest` first.".to_string();
    }
    let age = age_from_rfc3339(&summary.generated_at);
    let mut reply = format!(
        "**Digest:** cached **{age}** ago · {} · {}",
        digest_open_status_bit(summary.open_count),
        digest_stale_status_bit(summary.stale_count),
    );
    if summary.turns > 0 {
        reply.push_str(&format!(" · **{}** turns (7d window)", summary.turns));
    }
    reply.push_str("\n_`/digest` to refresh._");
    reply
}


/// Zero-LLM digest `latest.md` file size (stat only; no digester spawn / open dump).
pub fn format_digest_md_size_gateway() -> String {
    let path = digest_md_path();
    if !path.exists() {
        return "**Digest.md:** no `latest.md` yet · run `/digest` first · `digest size` for `latest.json`."
            .to_string();
    }
    match std::fs::metadata(&path).map(|m| m.len()) {
        Ok(0) => {
            "**Digest.md:** empty `latest.md` · `/digest` to refresh · `digest size` for `latest.json`."
                .to_string()
        }
        Ok(bytes) => {
            let label = crate::commands::disk_cleanup::format_bytes(bytes);
            format!(
                "**Digest.md:** **{label}** on disk (`latest.md`) · `digest.md age` for mtime · `digest size` for `latest.json` · `digest age` for cache age · `/digest` to refresh."
            )
        }
        Err(e) => format!("**Digest.md** — could not stat `latest.md`: {e}"),
    }
}


/// Zero-LLM digest `latest.md` age from file mtime (stat only; no digester spawn / open dump).
pub fn format_digest_md_age_gateway() -> String {
    let path = digest_md_path();
    if !path.exists() {
        return "**Digest.md:** no `latest.md` yet · run `/digest` first · `digest age` for cache age."
            .to_string();
    }
    match std::fs::metadata(&path).and_then(|m| m.modified()) {
        Ok(modified) => {
            let ms = modified
                .duration_since(std::time::SystemTime::UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            let age = age_from_ms(ms);
            format!(
                "**Digest.md:** last write **{age}** ago (`latest.md`) · `digest.md size` for on-disk bytes · `digest age` for cache age · `/digest` to refresh."
            )
        }
        Err(e) => format!("**Digest.md** — could not stat `latest.md`: {e}"),
    }
}


/// Zero-LLM digest `latest.json` file size (stat only; no digester spawn / open dump).
pub fn format_digest_size_gateway() -> String {
    let path = digest_json_path();
    if !path.exists() {
        return "**Digest:** no `latest.json` yet · run `/digest` first · `digest age` after a refresh."
            .to_string();
    }
    match std::fs::metadata(&path).map(|m| m.len()) {
        Ok(0) => {
            "**Digest:** empty `latest.json` · `/digest` to refresh · `digest age` for cache age."
                .to_string()
        }
        Ok(bytes) => {
            let label = crate::commands::disk_cleanup::format_bytes(bytes);
            format!(
                "**Digest:** **{label}** on disk (`latest.json`) · `digest age` for cache age · `digest open` for candidates · `/digest` to refresh."
            )
        }
        Err(e) => format!("**Digest** — could not stat `latest.json`: {e}"),
    }
}


/// Instant digest age reply (read-only cache; no digester spawn).
pub fn try_digest_age_instant_reply(content: &str) -> Option<String> {
    if looks_like_digest_age_request(content) {
        Some(format_digest_age_gateway())
    } else {
        None
    }
}


/// Instant digest reply: read-only size/open/age use cache; refresh re-runs digester.
pub fn try_digest_instant_reply(content: &str) -> Option<String> {
    // digest.md size before latest.json size (stat only; no digester spawn).
    if looks_like_digest_md_size_request(content) {
        return Some(format_digest_md_size_gateway());
    }
    // digest.md age before cache digest age (mtime; no digester spawn).
    if looks_like_digest_md_age_request(content) {
        return Some(format_digest_md_age_gateway());
    }
    // Size before age/open (stat only; no digester spawn).
    if looks_like_digest_size_request(content) {
        return Some(format_digest_size_gateway());
    }
    if looks_like_digest_age_request(content) {
        return Some(format_digest_age_gateway());
    }
    if looks_like_digest_open_request(content) {
        return Some(format_digest_open_gateway());
    }
    if !looks_like_digest_refresh_request(content) {
        return None;
    }
    let line = refresh_agent_digest();
    let summary = load_digest_summary();
    let mut reply = line;
    if summary.open_count > 0 {
        reply.push_str("\n**Open:** ");
        reply.push_str(&summary.open_hints.join("; "));
    }
    Some(reply)
}


/// True when the phrase asks how many digest open candidates, not a verb or open snapshot.
/// “Open digest” / “digest open” stay the read-only snapshot. “Delete open candidates” stays
/// with the agent.
pub(super) fn looks_like_digest_open_inventory_count(n: &str) -> bool {
    n.contains("how many")
        || n.contains("number of")
        || n.contains("open count")
        || n.contains("digest count")
        || n.contains("candidate count")
        || n.contains("count open")
        || n.contains("count the open")
        || n.contains("count of open")
        || n.contains("count candidate")
        || n.contains("count the candidate")
        || n.contains("count of candidate")
}


pub(super) fn age_from_rfc3339(ts: &str) -> String {
    let Ok(parsed) = chrono::DateTime::parse_from_rfc3339(ts.trim()) else {
        return "—".into();
    };
    let secs = chrono::Utc::now()
        .signed_duration_since(parsed.with_timezone(&chrono::Utc))
        .num_seconds()
        .max(0) as u64;
    if secs < 60 {
        format!("{secs}s")
    } else if secs < 3600 {
        format!("{}m", secs / 60)
    } else if secs < 86400 {
        format!("{}h", secs / 3600)
    } else {
        format!("{}d", secs / 86400)
    }
}

