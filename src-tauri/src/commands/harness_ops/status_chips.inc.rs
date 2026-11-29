// included by gateway.rs — status_chips
/// Fail words for Insights and run counts. Zero is calm (overview “no fails”), not a problem count.
pub(super) fn fail_status_bit(n: usize) -> String {
    if n == 0 {
        "**no fails**".to_string()
    } else if n == 1 {
        "**1** fail".to_string()
    } else {
        format!("**{n}** fails")
    }
}


/// True for short `/status` / `/health` / `/version` operator asks — not free-form “status of …”.
/// View/see/show me/open/list-the NL (v0.1.1038). Exact `open status` / `open the status` only
/// (same for health / version). After normalize strips `show me` / `show`, prefer `the status`
/// etc. so `show me the status` still matches.
pub fn looks_like_status_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    if n.contains(" of ")
        || n.contains(" for ")
        || n.contains("ticket")
        || n.contains("redmine")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" about ")
        || n.contains("path")
        || n.contains("where")
        || n.contains("size")
        || contains_age_token(&n)
        || n.contains("changelog")
        || n.contains("ship")
        || n.contains("bump")
        || n.contains("release")
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/status"
            | "status"
            | "the status"
            | "bot status"
            | "app status"
            | "mac-stats status"
            | "system status"
            | "view status"
            | "view the status"
            | "see status"
            | "see the status"
            | "show status"
            | "show the status"
            | "show me status"
            | "show me the status"
            | "open status"
            | "open the status"
            | "list status"
            | "list the status"
            | "/health"
            | "health"
            | "the health"
            | "health check"
            | "bot health"
            | "system health"
            | "app health"
            | "mac-stats health"
            | "how healthy"
            | "are you healthy"
            | "view health"
            | "view the health"
            | "see health"
            | "see the health"
            | "show health"
            | "show the health"
            | "show me health"
            | "show me the health"
            | "open health"
            | "open the health"
            | "list health"
            | "list the health"
            | "/version"
            | "version"
            | "the version"
            | "app version"
            | "mac-stats version"
            | "what version"
            | "which version"
            | "view version"
            | "view the version"
            | "see version"
            | "see the version"
            | "show version"
            | "show the version"
            | "show me version"
            | "show me the version"
            | "open version"
            | "open the version"
            | "list version"
            | "list the version"
            | "is everything ok"
            | "everything ok"
            | "everything working"
            | "all systems go"
            | "systems ok"
            | "system ok"
            | "all good on your end"
            | "you all good"
            | "are you ok"
            | "are you okay"
    )
}


/// One-screen operator status: version, Discord gateway, digest, next schedule, last delivery.
/// OpenClaw-style session serialization glance — busy / tracked / wait depth from `keyed_queue`.
/// Calm when idle (`queue clear`); samples up to 3 busy keys when work is in flight.
pub fn format_session_queue_line(snap: &crate::keyed_queue::SessionQueueSnapshot) -> String {
    if snap.busy_session_keys == 0 && snap.tracked_session_keys == 0 {
        return "Session queue: **queue clear**".into();
    }
    if snap.busy_session_keys == 0 {
        return format!(
            "Session queue: **queue clear** · tracked **{}**",
            snap.tracked_session_keys
        );
    }
    let mut line = format!(
        "Session queue: busy **{}/{}**",
        snap.busy_session_keys, snap.tracked_session_keys
    );
    if snap.waiting_session_refs > 0 {
        line.push_str(&format!(" · wait **{}**", snap.waiting_session_refs));
    }
    if !snap.busy_key_sample.is_empty() {
        let sample = snap
            .busy_key_sample
            .iter()
            .take(3)
            .cloned()
            .collect::<Vec<_>>()
            .join(", ");
        line.push_str(&format!(" · {sample}"));
        if snap.busy_key_sample.len() > 3 {
            line.push_str(&format!(" · +{}", snap.busy_key_sample.len() - 3));
        }
    }
    line
}

/// Zero-LLM session keyed-queue report (Discord `/queue` · Agent Ops Live title parity).
pub fn format_session_queue_gateway() -> String {
    format_session_queue_line(&crate::keyed_queue::snapshot_session_queue())
}

/// True for `/queue` / `session queue` — keyed-queue busy glance; not digester “queue clear”.
/// View/see/show me/open/list-the NL. Exact `open queue` / `open the queue` only.
pub fn looks_like_session_queue_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Digester open/stale and free-form “why is the queue…” stay with agent / digest handlers.
    if n.contains("digest")
        || n.contains("open candidate")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains("ollama http")
        || n.contains("http queue")
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/queue"
            | "/session-queue"
            | "/sessionqueue"
            | "/keyed-queue"
            | "/keyedqueue"
            | "session queue"
            | "keyed queue"
            | "session keyed queue"
            | "show queue"
            | "show the queue"
            | "show me queue"
            | "show me the queue"
            | "show session queue"
            | "show the session queue"
            | "show me session queue"
            | "show me the session queue"
            | "view queue"
            | "view the queue"
            | "view session queue"
            | "view the session queue"
            | "see queue"
            | "see the queue"
            | "see session queue"
            | "see the session queue"
            | "open queue"
            | "open the queue"
            | "open session queue"
            | "open the session queue"
            | "list queue"
            | "list the queue"
            | "list session queue"
            | "list the session queue"
            | "the queue"
            | "the session queue"
            | "is the queue busy"
            | "is session queue busy"
            | "how's the queue"
            | "hows the queue"
            | "how's session queue"
            | "hows session queue"
    )
}

pub fn format_status_gateway() -> String {
    let version = crate::config::Config::version();
    let digest = load_digest_summary();
    let snap = crate::scheduler::scheduler_operator_snapshot();
    let mut lines = vec![
        format!("**mac-stats v{version}**"),
        crate::discord::format_discord_gateway_insights_line(),
        format!(
            "Digest: {} · {}{}",
            digest_open_status_bit(digest.open_count),
            digest_stale_status_bit(digest.stale_count),
            if digest.source.is_empty() {
                String::new()
            } else {
                format!(" · {}", digest.source)
            }
        ),
    ];
    let mut sched = format!("Schedules: **{}**", snap.total_entries);
    if let Some(secs) = snap.seconds_until_next_fire {
        let when = if secs < 3600 {
            format!("{}m", (secs / 60).max(1))
        } else {
            format!("{}h", (secs + 1800) / 3600)
        };
        let preview = snap
            .next_task_preview
            .as_deref()
            .map(|p| format!(" ({})", p.chars().take(36).collect::<String>()))
            .unwrap_or_default();
        sched.push_str(&format!(" · next {when}{preview}"));
    }
    lines.push(sched);
    if let Some(last) = crate::scheduler::list_scheduler_delivery_awareness()
        .into_iter()
        .next()
    {
        let preview: String = last.summary.chars().take(72).collect();
        lines.push(format!("Last delivery: {} · {}", last.utc, preview));
    }
    // OpenClaw session serialization — busy Discord/UI turns (not digester open).
    lines.push(format_session_queue_gateway());
    lines.join("\n")
}


/// True for focused Discord gateway asks (`/discord` · Ready/Offline) — not Knowledge Discord,
/// not free-form “post to Discord…”.
/// View/see/show me/open/list-the NL (v0.1.1037). Exact `open discord` / `open the discord` only.
pub fn looks_like_discord_gateway_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Knowledge / memory / post / message stay with their own handlers or the agent.
    // Path/json asks go to discord_channels.json instant (v0.1.837).
    if n.contains("knowledge")
        || n.contains("memory")
        || n.contains("post")
        || n.contains("send")
        || n.contains("message")
        || n.contains("channel list")
        || n.contains("list channel")
        || n.contains("guild")
        || n.contains("ticket")
        || n.contains("redmine")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains("path")
        || n.contains("where")
        || n.contains("location")
        || n.contains("folder")
        || n.contains("directory")
        || n.contains("json")
        || n.contains("discord_channels")
        || n.contains("channels.json")
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/discord"
            | "discord"
            | "discord status"
            | "discord gateway"
            | "discord ready"
            | "discord offline"
            | "gateway status"
            | "gateway ready"
            | "bot gateway"
            | "show discord"
            | "show the discord"
            | "show me discord"
            | "show me the discord"
            | "view discord"
            | "view the discord"
            | "see discord"
            | "see the discord"
            | "open discord"
            | "open the discord"
            | "list discord"
            | "list the discord"
            | "the discord"
            | "is discord ready"
            | "is discord online"
            | "is discord connected"
            | "is discord offline"
            | "is the bot ready"
            | "is the bot connected"
            | "is the gateway ready"
            | "is the gateway connected"
            | "discord connection"
            | "discord reconnect"
            | "discord disconnects"
            | "how's discord"
            | "hows discord"
            | "how's the discord"
            | "hows the discord"
            | "how's the gateway"
            | "hows the gateway"
    )
}


/// Zero-LLM Discord Ready / Offline chip (Agent Ops collapsed-glance parity).
/// Includes last disc / last resume ages and last reconnect recovery when present —
/// same cues as the insights line.
pub fn format_discord_gateway_chip() -> String {
    let ready = crate::discord::discord_bot_gateway_ready();
    let token = crate::discord::discord_bot_token_configured();
    let (ready_n, resume_n, disc_n) = crate::discord::discord_gateway_reconnect_stats();
    let stage = crate::discord::discord_last_shard_stage()
        .map(|s| format!("{:?}", s))
        .unwrap_or_else(|| "unknown".into());
    let ready_ago = crate::discord::discord_last_ready_at()
        .map(|t| format!("{}s ago", t.elapsed().as_secs()))
        .unwrap_or_else(|| "never".into());
    let disc_ago = crate::discord::discord_last_disconnect_at()
        .map(|t| format!("{}s ago", t.elapsed().as_secs()));
    let resume_ago = crate::discord::discord_last_resume_at()
        .map(|t| format!("{}s ago", t.elapsed().as_secs()));
    let reconnect = crate::discord::format_last_reconnect_cue(
        crate::discord::discord_last_reconnect_secs(),
    );
    let stage_lower = stage.to_lowercase();
    if !token {
        return "**Discord** · Offline · no token in Keychain".to_string();
    }
    if stage_lower == "disconnected" || !ready {
        let mut line = format!("**Discord** · Offline · last Ready {ready_ago}");
        if disc_n > 0 {
            line.push_str(&format!(" · disc×{disc_n}"));
            if let Some(ref ago) = disc_ago {
                line.push_str(&format!(" · last disc {ago}"));
            }
        }
        if resume_n > 0 {
            if let Some(ref ago) = resume_ago {
                line.push_str(&format!(" · last resume {ago}"));
            }
        }
        line.push_str(&reconnect);
        if !stage.is_empty() && stage != "unknown" {
            line.push_str(&format!(" · stage={stage}"));
        }
        return line;
    }
    let mut line = if resume_n > 0 && disc_n == 0 && stage_lower == "resuming" {
        format!("**Discord** · Resuming · {ready_ago}")
    } else {
        format!("**Discord** · Ready · {ready_ago}")
    };
    if disc_n > 0 {
        line.push_str(&format!(" · disc×{disc_n}"));
        if let Some(ref ago) = disc_ago {
            line.push_str(&format!(" · last disc {ago}"));
        }
    } else if resume_n > 0 && !line.contains("Resuming") {
        line.push_str(&format!(" · res×{resume_n}"));
    }
    if resume_n > 0 {
        if let Some(ref ago) = resume_ago {
            // Avoid duplicating when the Resuming headline already carries ready age only.
            if !line.contains("last resume") {
                line.push_str(&format!(" · last resume {ago}"));
            }
        }
    }
    line.push_str(&reconnect);
    line.push_str(&format!(" · stage={stage} · ready×{ready_n}"));
    line
}


/// True for focused Ollama Ready/Offline asks (`/ollama` · menu-bar ✕ / AI Chat glance parity) —
/// not pull/list/chat/API free-form.
/// View/see/show me/open/list-the NL (v0.1.1037). Exact `open ollama` / `open the ollama` /
/// `open llm` / `open the llm` only — not pull/list models/chat.
pub fn looks_like_ollama_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Pull / list / chat / configure stay with agent or OLLAMA_API pre-route.
    // Exact `list ollama` / `list the ollama` / `list llm` stay Ready chips (allow list).
    if n.contains("pull")
        || n.contains("push")
        || n.contains("list model")
        || n.contains("list models")
        || n.contains("unload")
        || n.contains("load model")
        || n.contains("embed")
        || n.contains("api")
        || n.contains("chat with")
        || n.contains("ask ollama")
        || n.contains("ask the model")
        || n.contains("install")
        || n.contains("download")
        || n.contains("change model")
        || n.contains("set model")
        || n.contains("set url")
        || n.contains("configure")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" ticket")
        || n.contains("redmine")
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/ollama"
            | "/llm"
            | "ollama"
            | "llm"
            | "ollama status"
            | "llm status"
            | "ollama ready"
            | "ollama offline"
            | "llm ready"
            | "llm offline"
            | "show ollama"
            | "show the ollama"
            | "show me ollama"
            | "show me the ollama"
            | "show llm"
            | "show the llm"
            | "show me llm"
            | "show me the llm"
            | "view ollama"
            | "view the ollama"
            | "view llm"
            | "view the llm"
            | "see ollama"
            | "see the ollama"
            | "see llm"
            | "see the llm"
            | "open ollama"
            | "open the ollama"
            | "open llm"
            | "open the llm"
            | "list ollama"
            | "list the ollama"
            | "list llm"
            | "list the llm"
            | "the ollama"
            | "the llm"
            | "is ollama ready"
            | "is ollama online"
            | "is ollama connected"
            | "is ollama offline"
            | "is ollama down"
            | "is the llm ready"
            | "is the llm online"
            | "is the llm connected"
            | "is the llm offline"
            | "is the llm down"
            | "ollama connection"
            | "llm connection"
            | "ollama circuit"
            | "how's ollama"
            | "hows ollama"
            | "how's the llm"
            | "hows the llm"
            | "how's ollama doing"
            | "hows ollama doing"
            | "/model"
            | "which model"
            | "what model"
            | "current model"
            | "your model"
            | "model name"
            | "ollama model"
            | "which model are you"
            | "what model are you"
            | "which model are you using"
            | "what model are you using"
            | "which model are you running"
            | "what model are you running"
            | "which model are you running on"
            | "what model are you running on"
            | "which model am i using"
            | "what model am i using"
            | "which model is configured"
            | "what model is configured"
            | "ollama endpoint"
            | "ollama url"
            | "ollama host"
            | "ollama address"
            | "ollama server"
            | "the ollama endpoint"
            | "the ollama url"
            | "the ollama host"
            | "the ollama server"
            | "llm endpoint"
            | "llm url"
            | "llm host"
            | "where is ollama"
            | "where's ollama"
            | "wheres ollama"
            | "where is the ollama"
            | "where is the llm"
            | "what is the ollama url"
            | "what's the ollama url"
            | "whats the ollama url"
            | "what is the ollama endpoint"
            | "what's the ollama endpoint"
            | "whats the ollama endpoint"
            | "what is the ollama host"
            | "what's the ollama host"
            | "whats the ollama host"
    )
}


/// Zero-LLM Ollama Ready / Offline chip (menu-bar Ollama ✕ + AI Chat model-glance parity).
pub fn format_ollama_ready_chip() -> String {
    let cfg = crate::commands::ollama_config::get_ollama_config();
    let circuit_open = crate::ollama::ollama_http_circuit_is_open_for_menu();
    let Some(c) = cfg else {
        return "**Ollama** · Not set · configure URL".to_string();
    };
    let ep = shorten_ollama_endpoint_for_chip(&c.endpoint);
    let model = {
        let m = c.model.trim();
        if m.is_empty() {
            "no model".to_string()
        } else {
            m.to_string()
        }
    };
    if circuit_open {
        return format!("**Ollama** · Offline · circuit open · {model} · {ep}");
    }
    let mut line = if model == "no model" {
        format!("**Ollama** · Ready · no model · pick one · {ep}")
    } else {
        format!("**Ollama** · Ready · {model} · {ep}")
    };
    if let Some(backend) = c.detected_backend.as_deref() {
        if !backend.is_empty() && backend != "unknown" {
            line.push_str(&format!(" · {backend}"));
        }
    }
    line
}


/// True for focused Redmine Ready/config asks (`/redmine` · Agent Ops health parity) —
/// not ticket/issue/time-entry/API free-form.
pub fn looks_like_redmine_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Tickets, issues, time, API how-to stay with pre-route / agent.
    if n.contains("ticket")
        || n.contains("issue")
        || n.contains("time entr")
        || n.contains("spent")
        || n.contains(" hours")
        || n.contains("api")
        || n.contains("create")
        || n.contains("update")
        || n.contains("comment")
        || n.contains("search")
        || n.contains("review")
        || n.contains("journal")
        || n.contains("attachment")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/redmine"
            | "redmine"
            | "redmine status"
            | "redmine ready"
            | "redmine offline"
            | "redmine configured"
            | "redmine health"
            | "show redmine"
            | "show the redmine"
            | "show me redmine"
            | "show me the redmine"
            | "view redmine"
            | "view the redmine"
            | "see redmine"
            | "see the redmine"
            | "open redmine"
            | "open the redmine"
            | "list redmine"
            | "list the redmine"
            | "the redmine"
            | "is redmine ready"
            | "is redmine online"
            | "is redmine connected"
            | "is redmine offline"
            | "is redmine configured"
            | "is redmine set up"
            | "is redmine setup"
            | "redmine connection"
            | "how's redmine"
            | "hows redmine"
            | "how's the redmine"
            | "hows the redmine"
            | "redmine url"
            | "redmine key"
    )
}


/// Zero-LLM Redmine Ready / Not set chip (Agent Ops health Redmine parity; config only).
pub fn format_redmine_ready_chip() -> String {
    let url = crate::redmine::get_redmine_url();
    let key = crate::redmine::get_redmine_api_key();
    match (url.as_deref(), key.as_deref()) {
        (None, None) => {
            "**Redmine** · Not set · add URL + API key (Settings or .config.env)".to_string()
        }
        (Some(_), None) => {
            "**Redmine** · Partial · URL set · missing API key (Settings)".to_string()
        }
        (None, Some(_)) => {
            "**Redmine** · Partial · API key set · missing URL (Settings)".to_string()
        }
        (Some(u), Some(_)) => {
            let host = shorten_redmine_url_for_chip(u);
            format!("**Redmine** · Ready · {host} · key set")
        }
    }
}


/// True for focused Brave Search key/config asks (`/brave` · Settings key parity) —
/// not web-search / BRAVE_SEARCH free-form.
pub fn looks_like_brave_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Search queries and tool how-to stay with pre-route / agent.
    if n.contains("search for")
        || n.contains("look up")
        || n.contains("look for")
        || n.contains("google")
        || n.contains("research")
        || n.contains("brave_search")
        || n.contains("find ")
        || n.contains("web search")
        || n.contains("query")
        || n.contains("results")
        || n.contains("create")
        || n.contains("update")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.starts_with("search ")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    // Bare "brave search" often means "search the web" — require status/key/ready cues.
    if n == "brave search" {
        return false;
    }
    matches!(
        n.as_str(),
        "/brave"
            | "brave"
            | "brave status"
            | "brave ready"
            | "brave offline"
            | "brave configured"
            | "brave health"
            | "brave key"
            | "show brave"
            | "show the brave"
            | "show me brave"
            | "show me the brave"
            | "show brave search"
            | "show the brave search"
            | "show me brave search"
            | "show me the brave search"
            | "view brave"
            | "view the brave"
            | "view brave search"
            | "view the brave search"
            | "see brave"
            | "see the brave"
            | "see brave search"
            | "see the brave search"
            | "open brave"
            | "open the brave"
            | "open brave search"
            | "open the brave search"
            | "list brave"
            | "list the brave"
            | "list brave search"
            | "list the brave search"
            | "the brave"
            | "the brave search"
            | "is brave ready"
            | "is brave online"
            | "is brave connected"
            | "is brave offline"
            | "is brave configured"
            | "is brave set up"
            | "is brave setup"
            | "brave connection"
            | "how's brave"
            | "hows brave"
            | "how's the brave"
            | "hows the brave"
            | "brave search status"
            | "brave search key"
            | "brave search ready"
            | "brave search health"
            | "brave search configured"
            | "is brave search ready"
            | "is brave search configured"
            | "is brave search set up"
            | "is brave search setup"
            | "how's brave search"
            | "hows brave search"
    )
}


/// Zero-LLM Brave Search Ready / Not set chip (config only; no live ping / quota burn).
pub fn format_brave_ready_chip() -> String {
    match crate::commands::brave::get_brave_api_key() {
        Some(_) => "**Brave Search** · Ready · key set".to_string(),
        None => "**Brave Search** · Not set · add API key (Settings or BRAVE_API_KEY)".to_string(),
    }
}


/// True for focused Perplexity API key/config asks (`/perplexity key` · Settings key parity) —
/// not last-search Top/Snippet (`/perplexity`) or new search free-form.
/// View/see/show me/open/list-the NL (v0.1.1037) — key phrases only (`view perplexity key`,
/// not bare `view perplexity` / `list perplexity` which stay last-search).
pub fn looks_like_perplexity_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Last-search list, live search, and how-to stay with `/perplexity` / pre-route / agent.
    if n.contains("search for")
        || n.contains("look up")
        || n.contains("look for")
        || n.contains("research")
        || n.contains("results")
        || n.contains("snippet")
        || n.contains(" last ")
        || n.starts_with("last ")
        || n.contains("top result")
        || n == "top results"
        || n.contains("query")
        || n.contains("find ")
        || n.contains("create")
        || n.contains("update")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.contains("path")
        || n.contains("where")
        || n.contains("location")
        || n.contains("folder")
        || n.contains("directory")
        || n.contains("json")
        || n.contains("perplexity_last")
        || n.contains("cache file")
        // Live search: "perplexity search for …" (status/key/ready stay in the allow list below).
        || (n.starts_with("perplexity search ")
            && !matches!(
                n.as_str(),
                "perplexity search status"
                    | "perplexity search key"
                    | "perplexity search ready"
                    | "perplexity search health"
                    | "perplexity search configured"
            ))
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    // Bare `/perplexity` / `perplexity` / `perplexity search` + view/see/open NL stay last-search list.
    if matches!(
        n.as_str(),
        "/perplexity"
            | "perplexity"
            | "the perplexity"
            | "perplexity search"
            | "/perplexity top"
            | "perplexity top"
            | "view perplexity top"
            | "see perplexity top"
            | "open perplexity top"
            | "list the perplexity top"
            | "/perplexity snippet"
            | "perplexity snippet"
            | "view perplexity snippet"
            | "see perplexity snippet"
            | "open perplexity snippet"
            | "list the perplexity snippet"
            | "/top"
            | "/snippet"
            | "snippet"
            | "snippets"
            | "last search"
            | "the last search"
            | "last perplexity"
            | "the last perplexity"
            | "list perplexity"
            | "list the perplexity"
            | "show perplexity"
            | "show the perplexity"
            | "show me perplexity"
            | "show me the perplexity"
            | "view perplexity"
            | "view the perplexity"
            | "see perplexity"
            | "see the perplexity"
            | "open perplexity"
            | "open the perplexity"
            | "view last search"
            | "see last search"
            | "open last search"
            | "list the last search"
            | "search results"
            | "perplexity results"
            | "view perplexity results"
            | "see perplexity results"
            | "open perplexity results"
            | "list the perplexity results"
            | "top results"
            | "the top results"
            | "view top results"
            | "see top results"
            | "open top results"
            | "list the top results"
            | "snippet results"
            | "the snippet results"
            | "view snippet results"
            | "see snippet results"
            | "open snippet results"
            | "list the snippet results"
    ) {
        return false;
    }
    matches!(
        n.as_str(),
        "/perplexity key"
            | "perplexity key"
            | "perplexity key status"
            | "perplexity status"
            | "perplexity ready"
            | "perplexity offline"
            | "perplexity configured"
            | "perplexity health"
            | "show perplexity key"
            | "show the perplexity key"
            | "show me perplexity key"
            | "show me the perplexity key"
            | "view perplexity key"
            | "view the perplexity key"
            | "see perplexity key"
            | "see the perplexity key"
            | "open perplexity key"
            | "open the perplexity key"
            | "list perplexity key"
            | "list the perplexity key"
            | "the perplexity key"
            | "is perplexity ready"
            | "is perplexity online"
            | "is perplexity connected"
            | "is perplexity offline"
            | "is perplexity configured"
            | "is perplexity set up"
            | "is perplexity setup"
            | "perplexity connection"
            | "how's perplexity"
            | "hows perplexity"
            | "how's the perplexity"
            | "hows the perplexity"
            | "perplexity search status"
            | "perplexity search key"
            | "perplexity search ready"
            | "perplexity search health"
            | "perplexity search configured"
            | "show perplexity search key"
            | "show the perplexity search key"
            | "view perplexity search key"
            | "view the perplexity search key"
            | "see perplexity search key"
            | "see the perplexity search key"
            | "open perplexity search key"
            | "open the perplexity search key"
            | "list perplexity search key"
            | "list the perplexity search key"
            | "the perplexity search key"
            | "is perplexity search ready"
            | "is perplexity search configured"
            | "is perplexity search set up"
            | "is perplexity search setup"
            | "how's perplexity search"
            | "hows perplexity search"
    )
}


/// Zero-LLM Perplexity Ready / Not set chip (Settings key parity; config only; no live probe).
pub fn format_perplexity_ready_chip() -> String {
    match crate::commands::perplexity::get_perplexity_api_key() {
        Some(_) => "**Perplexity Search** · Ready · key set".to_string(),
        None => "**Perplexity Search** · Not set · add API key".to_string(),
    }
}


/// True for focused Mastodon Ready/config asks (`/mastodon` · MASTODON_POST config parity) —
/// not toot/post/timeline free-form.
pub fn looks_like_mastodon_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Posts, toots, timeline, and tool how-to stay with pre-route / agent.
    if n.contains("post ")
        || n.starts_with("post ")
        || n.contains("toot")
        || n.contains("publish")
        || n.contains("timeline")
        || n.contains("follow")
        || n.contains("boost")
        || n.contains("favourite")
        || n.contains("favorite")
        || n.contains("mastodon_post")
        || n.contains("create")
        || n.contains("update")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/mastodon"
            | "mastodon"
            | "mastodon status"
            | "mastodon ready"
            | "mastodon offline"
            | "mastodon configured"
            | "mastodon health"
            | "mastodon key"
            | "mastodon token"
            | "mastodon url"
            | "show mastodon"
            | "show the mastodon"
            | "show me mastodon"
            | "show me the mastodon"
            | "view mastodon"
            | "view the mastodon"
            | "see mastodon"
            | "see the mastodon"
            | "open mastodon"
            | "open the mastodon"
            | "list mastodon"
            | "list the mastodon"
            | "the mastodon"
            | "is mastodon ready"
            | "is mastodon online"
            | "is mastodon connected"
            | "is mastodon offline"
            | "is mastodon configured"
            | "is mastodon set up"
            | "is mastodon setup"
            | "mastodon connection"
            | "how's mastodon"
            | "hows mastodon"
            | "how's the mastodon"
            | "hows the mastodon"
    )
}


/// Zero-LLM Mastodon Ready / Not set / Partial chip (config only; no live probe).
pub fn format_mastodon_ready_chip() -> String {
    let url = crate::commands::reply_helpers::get_mastodon_instance_url();
    let token = crate::commands::reply_helpers::get_mastodon_access_token();
    match (url.as_deref(), token.as_deref()) {
        (None, None) => {
            "**Mastodon** · Not set · add instance URL + access token (Settings or .config.env)"
                .to_string()
        }
        (Some(_), None) => {
            "**Mastodon** · Partial · URL set · missing access token (Settings)".to_string()
        }
        (None, Some(_)) => {
            "**Mastodon** · Partial · token set · missing instance URL (Settings)".to_string()
        }
        (Some(u), Some(_)) => {
            let host = shorten_redmine_url_for_chip(u);
            format!("**Mastodon** · Ready · {host} · token set")
        }
    }
}


/// True for focused MCP Ready/config asks (`/mcp` · MCP_SERVER_* config parity) —
/// not `MCP: <tool>` invocations or tool how-to.
pub fn looks_like_mcp_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Tool invocations and how-to stay with pre-route / agent.
    // Exact `list mcp` / `list the mcp` stay Ready chips (allow list); tool dumps stay out.
    if n.starts_with("mcp:")
        || n.contains("mcp:")
        || n.contains("mcp tool")
        || n.contains("list tools")
        || n.contains("list mcp tool")
        || n.contains("call mcp")
        || n.contains("use mcp")
        || n.contains("invoke")
        || n.contains("ori_")
        || n.contains("mnemos")
        || n.contains("create")
        || n.contains("update")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/mcp"
            | "mcp"
            | "mcp status"
            | "mcp ready"
            | "mcp offline"
            | "mcp configured"
            | "mcp health"
            | "mcp key"
            | "mcp url"
            | "mcp stdio"
            | "mcp server"
            | "mcp connection"
            | "show mcp"
            | "show the mcp"
            | "show me mcp"
            | "show me the mcp"
            | "show mcp server"
            | "show the mcp server"
            | "show me mcp server"
            | "show me the mcp server"
            | "view mcp"
            | "view the mcp"
            | "view mcp server"
            | "view the mcp server"
            | "see mcp"
            | "see the mcp"
            | "see mcp server"
            | "see the mcp server"
            | "open mcp"
            | "open the mcp"
            | "open mcp server"
            | "open the mcp server"
            | "list mcp"
            | "list the mcp"
            | "list mcp server"
            | "list the mcp server"
            | "the mcp"
            | "the mcp server"
            | "is mcp ready"
            | "is mcp online"
            | "is mcp connected"
            | "is mcp offline"
            | "is mcp configured"
            | "is mcp set up"
            | "is mcp setup"
            | "how's mcp"
            | "hows mcp"
            | "how's the mcp"
            | "hows the mcp"
            | "mcp server status"
            | "mcp server ready"
            | "mcp server health"
            | "mcp server configured"
            | "is mcp server ready"
            | "is mcp server configured"
            | "is mcp server set up"
            | "is mcp server setup"
            | "how's mcp server"
            | "hows mcp server"
    )
}


/// Zero-LLM MCP Ready / Not set chip (config only; no tools/list live probe).
pub fn format_mcp_ready_chip() -> String {
    match crate::mcp::get_mcp_server_url() {
        None => {
            "**MCP** · Not set · add MCP_SERVER_URL or MCP_SERVER_STDIO (Settings or .config.env)"
                .to_string()
        }
        Some(cfg) => {
            if let Some(rest) = cfg.strip_prefix("stdio:") {
                let cmd = rest
                    .split('|')
                    .next()
                    .unwrap_or("stdio")
                    .trim();
                let short = if cmd.chars().count() > 36 {
                    let mut s: String = cmd.chars().take(33).collect();
                    s.push('…');
                    s
                } else {
                    cmd.to_string()
                };
                format!("**MCP** · Ready · stdio · {short}")
            } else {
                let host = shorten_redmine_url_for_chip(&cfg);
                format!("**MCP** · Ready · http · {host}")
            }
        }
    }
}


/// True for focused Cursor agent Ready/PATH asks (`/cursor` · `/cursor-agent`) —
/// not `CURSOR_AGENT:` tool invocations or coding handoffs.
/// View/see/show me/open/list-the NL (v0.1.1037). Exact `open cursor` / `open the cursor` /
/// `open cursor agent` / `open cursor-agent` only — not CURSOR_AGENT: / ask/run/use.
pub fn looks_like_cursor_agent_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Tool invocations and coding tasks stay with pre-route / agent.
    if n.contains("cursor_agent:")
        || n.contains("cursor-agent:")
        || n.starts_with("cursor_agent ")
        || n.contains("run cursor")
        || n.contains("ask cursor")
        || n.contains("use cursor")
        || n.contains("invoke")
        || n.contains("implement")
        || n.contains("refactor")
        || n.contains("fix ")
        || n.contains("write ")
        || n.contains("commit")
        || n.contains("push")
        || n.contains("create")
        || n.contains("update")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/cursor"
            | "/cursor-agent"
            | "cursor"
            | "cursor agent"
            | "cursor-agent"
            | "cursor_agent"
            | "cursor status"
            | "cursor agent status"
            | "cursor-agent status"
            | "cursor ready"
            | "cursor agent ready"
            | "cursor-agent ready"
            | "cursor offline"
            | "cursor agent offline"
            | "cursor-agent offline"
            | "cursor configured"
            | "cursor agent configured"
            | "cursor-agent configured"
            | "cursor health"
            | "cursor agent health"
            | "cursor-agent health"
            | "cursor path"
            | "cursor agent path"
            | "cursor-agent path"
            | "show cursor"
            | "show the cursor"
            | "show me cursor"
            | "show me the cursor"
            | "show cursor agent"
            | "show the cursor agent"
            | "show me cursor agent"
            | "show me the cursor agent"
            | "show cursor-agent"
            | "show the cursor-agent"
            | "show me cursor-agent"
            | "show me the cursor-agent"
            | "view cursor"
            | "view the cursor"
            | "view cursor agent"
            | "view the cursor agent"
            | "view cursor-agent"
            | "view the cursor-agent"
            | "see cursor"
            | "see the cursor"
            | "see cursor agent"
            | "see the cursor agent"
            | "see cursor-agent"
            | "see the cursor-agent"
            | "open cursor"
            | "open the cursor"
            | "open cursor agent"
            | "open the cursor agent"
            | "open cursor-agent"
            | "open the cursor-agent"
            | "list cursor"
            | "list the cursor"
            | "list cursor agent"
            | "list the cursor agent"
            | "list cursor-agent"
            | "list the cursor-agent"
            | "the cursor"
            | "the cursor agent"
            | "the cursor-agent"
            | "is cursor ready"
            | "is cursor online"
            | "is cursor connected"
            | "is cursor offline"
            | "is cursor configured"
            | "is cursor set up"
            | "is cursor setup"
            | "is cursor agent ready"
            | "is cursor agent online"
            | "is cursor agent connected"
            | "is cursor agent offline"
            | "is cursor agent configured"
            | "is cursor agent set up"
            | "is cursor agent setup"
            | "is cursor-agent ready"
            | "is cursor-agent online"
            | "is cursor-agent connected"
            | "is cursor-agent offline"
            | "is cursor-agent configured"
            | "is cursor-agent set up"
            | "is cursor-agent setup"
            | "cursor connection"
            | "cursor agent connection"
            | "cursor-agent connection"
            | "how's cursor"
            | "hows cursor"
            | "how's the cursor"
            | "hows the cursor"
            | "how's cursor agent"
            | "hows cursor agent"
            | "how's the cursor agent"
            | "hows the cursor agent"
            | "how's cursor-agent"
            | "hows cursor-agent"
            | "how's the cursor-agent"
            | "hows the cursor-agent"
    )
}


/// Zero-LLM Cursor agent Ready / Not set chip (PATH / Settings path; no CLI probe).
pub fn format_cursor_agent_ready_chip() -> String {
    let ws = crate::commands::cursor_agent::cursor_agent_workspace();
    let ws_short = std::path::Path::new(&ws)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&ws);
    if crate::commands::cursor_agent::is_cursor_agent_available() {
        let bin = crate::commands::cursor_agent::cursor_agent_executable();
        let bin_short = std::path::Path::new(&bin)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&bin);
        if crate::commands::cursor_agent::cursor_agent_executable_configured() {
            format!("**Cursor agent** · Ready · `{bin_short}` · `{ws_short}`")
        } else {
            format!("**Cursor agent** · Ready · `{bin_short}` on PATH · `{ws_short}`")
        }
    } else {
        "**Cursor agent** · Not set · install `cursor-agent` on PATH or set path in Settings".to_string()
    }
}


/// True for focused Browser / CDP Ready asks (`/browser` · `/cdp`) —
/// not BROWSER_* tools, screenshots, or navigate/click tasks.
/// View/see/show me/open/list-the NL (v0.1.1028). Exact `open browser` / `open the browser` /
/// `open cdp` / `open the cdp` only — not `open page` / `open url` (already rejected).
/// Path/size/age / credentials / downloads / cookies lanes stay separate.
pub fn looks_like_browser_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Tool invocations and browse tasks stay with pre-route / agent.
    if n.starts_with("browser_")
        || n.contains("browser_")
        || n.contains("browser:")
        || n.contains("screenshot")
        || n.contains("navigate")
        || n.contains("click")
        || n.contains("scroll")
        || n.contains("hover")
        || n.contains("browse ")
        || n.contains("open page")
        || n.contains("open url")
        || n.contains("take a")
        || n.contains("capture")
        || n.contains("http://")
        || n.contains("https://")
        || n.contains("www.")
        || n.contains("launch chrome")
        || n.contains("start chrome")
        || n.contains("start chromium")
        || n.contains("invoke")
        || n.contains("create")
        || n.contains("update")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.contains("path")
        || n.contains("folder")
        || n.contains("directory")
        || n.contains("where")
        || n.contains("location")
        || n.contains("size")
        || n.contains("how big")
        || n.contains("how old")
        || n.ends_with(" age")
        || n.contains(" age ")
        || n.contains("credential")
        || n.contains("download")
        || n.contains("cookie")
        || n.contains("storage")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/browser"
            | "/cdp"
            | "browser"
            | "cdp"
            | "browser status"
            | "browser ready"
            | "browser offline"
            | "browser configured"
            | "browser health"
            | "browser tools"
            | "cdp status"
            | "cdp ready"
            | "cdp offline"
            | "cdp configured"
            | "cdp health"
            | "cdp port"
            | "chromium status"
            | "chromium ready"
            | "list browser"
            | "list the browser"
            | "list cdp"
            | "list the cdp"
            | "show browser"
            | "show the browser"
            | "show me browser"
            | "show me the browser"
            | "show cdp"
            | "show the cdp"
            | "show me cdp"
            | "show me the cdp"
            | "view browser"
            | "view the browser"
            | "view cdp"
            | "view the cdp"
            | "see browser"
            | "see the browser"
            | "see cdp"
            | "see the cdp"
            | "open browser"
            | "open the browser"
            | "open cdp"
            | "open the cdp"
            | "the browser"
            | "the cdp"
            | "is browser ready"
            | "is browser online"
            | "is browser connected"
            | "is browser offline"
            | "is browser configured"
            | "is browser set up"
            | "is browser setup"
            | "is browser enabled"
            | "is cdp ready"
            | "is cdp online"
            | "is cdp connected"
            | "is cdp offline"
            | "is cdp configured"
            | "is cdp set up"
            | "is cdp setup"
            | "how's browser"
            | "hows browser"
            | "how's the browser"
            | "hows the browser"
            | "how's cdp"
            | "hows cdp"
            | "how's the cdp"
            | "hows the cdp"
            | "browser connection"
            | "cdp connection"
            | "browser cdp"
            | "cdp browser"
    )
}


/// Zero-LLM Browser / CDP Ready chip (config + binary path; cached tab glance, no `/json/version` probe).
pub fn format_browser_ready_chip() -> String {
    let port = crate::config::Config::browser_cdp_port();
    if !crate::config::Config::browser_tools_enabled() {
        return format!(
            "**Browser** · Off · set `browserToolsEnabled` true · CDP {port}"
        );
    }
    let path = crate::config::Config::browser_chromium_executable_path();
    let chrome_ok = if path.is_absolute() {
        path.is_file()
    } else {
        // Relative / PATH-style name (Linux default): treat as present without probing PATH.
        true
    };
    let short = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("Chromium");
    let short = if short.chars().count() > 28 {
        let mut s: String = short.chars().take(25).collect();
        s.push('…');
        s
    } else {
        short.to_string()
    };
    if chrome_ok {
        let glance = crate::browser_agent::snapshot_cached_browser_session();
        let tracked = crate::browser_agent::session_tab_registry::count_tracked_tabs_total();
        let tracked_sessions =
            crate::browser_agent::session_tab_registry::count_tracked_sessions();
        let oldest = crate::browser_agent::session_tab_registry::oldest_tracked_age_secs();
        let owner = crate::browser_agent::session_tab_registry::active_session_owner();
        // OpenClaw detectError leftover — last CDP probe fail on Ready/Busy (omit when Warm).
        let last_fail = crate::browser_agent::last_cdp_probe_fail_summary();
        format_browser_ready_chip_with_glance(
            port,
            &short,
            glance,
            tracked,
            tracked_sessions,
            oldest,
            owner.as_deref(),
            last_fail.as_deref(),
        )
    } else if crate::config::Config::browser_chromium_executable_configured() {
        format!(
            "**Browser** · Not set · Chromium missing · CDP {port} · fix path in Settings or `browserChromiumExecutable`"
        )
    } else {
        format!(
            "**Browser** · Not set · install Google Chrome · CDP {port} (Settings or `browserChromiumExecutable`)"
        )
    }
}

/// Pure formatter for `/browser` · `/cdp` (OpenClaw session-tab warm/busy/absent).
/// `tracked` = automation `new_tab` targets queued for session-reset close (0 = omit).
/// `tracked_sessions` = session keys with ≥1 tracked tab (OpenClaw per-session map; calm omit when ≤1).
/// `oldest_tracked_secs` = age of the oldest tracked tab (OpenClaw `trackedAt`; omit when none).
/// `active_owner` = session key holding `ActiveBrowserSessionGuard` (calm omit when none).
/// `last_fail` = last CDP probe fail summary (OpenClaw detectError; Ready/Busy only; omit on Warm).
pub fn format_browser_ready_chip_with_glance(
    port: u16,
    short: &str,
    glance: crate::browser_agent::CachedBrowserSessionGlance,
    tracked: usize,
    tracked_sessions: usize,
    oldest_tracked_secs: Option<u64>,
    active_owner: Option<&str>,
    last_fail: Option<&str>,
) -> String {
    use crate::browser_agent::CachedBrowserSessionGlance;
    let owner_bit = format_browser_owner_bit(active_owner);
    let tracked_bit = if tracked > 0 {
        let mut bit = format!(" · tracked **{tracked}**");
        // Multi-session close queue: show sess N only when >1 (single-session stays calm).
        if tracked_sessions > 1 {
            bit.push_str(&format!(" · **{tracked_sessions}** sess"));
        }
        if let Some(secs) = oldest_tracked_secs {
            bit.push_str(&format!(" · oldest {}", format_tracked_age_secs(secs)));
        }
        bit
    } else {
        String::new()
    };
    match glance {
        CachedBrowserSessionGlance::Absent => {
            let fail_bit = format_browser_last_fail_bit(last_fail);
            format!(
                "**Browser** · Ready · CDP {port} · `{short}` · idle until BROWSER_*{owner_bit}{tracked_bit}{fail_bit}"
            )
        }
        CachedBrowserSessionGlance::Busy => {
            let fail_bit = format_browser_last_fail_bit(last_fail);
            format!(
                "**Browser** · Busy · CDP {port} · `{short}` · session locked{owner_bit}{tracked_bit}{fail_bit}"
            )
        }
        CachedBrowserSessionGlance::Warm {
            tab_count,
            focus_index,
            focus_host,
            focus_title,
            up_secs,
            idle_secs,
            headless,
            chrome_pid,
        } => {
            let mode = if headless { "headless" } else { "visible" };
            let up = format_tracked_age_secs(up_secs);
            let idle = format_tracked_age_secs(idle_secs);
            let title_bit = format_browser_focus_title_bit(focus_title.as_deref());
            let page_bit = format_browser_focus_page_bit(focus_host.as_deref());
            let pid_bit = chrome_pid
                .filter(|p| *p > 0)
                .map(|p| format!(" · pid **{p}**"))
                .unwrap_or_default();
            // Warm means a live session — omit stale last-fail noise.
            format!(
                "**Browser** · Warm · CDP {port} · `{short}` · tabs **{tab_count}** · focus **{focus_index}**{title_bit}{page_bit} · {mode} · up {up} · idle {idle}{pid_bit}{owner_bit}{tracked_bit}"
            )
        }
    }
}

/// Compact `· title **…**` for Warm focus title (OpenClaw browser-tabs title leftover; calm omit blank).
pub(crate) fn format_browser_focus_title_bit(focus_title: Option<&str>) -> String {
    let Some(raw) = focus_title.map(str::trim).filter(|s| !s.is_empty()) else {
        return String::new();
    };
    let short = if raw.chars().count() > 28 {
        let mut s: String = raw.chars().take(25).collect();
        s.push('…');
        s
    } else {
        raw.to_string()
    };
    format!(" · title **{short}**")
}

/// Compact `· page **host**` for Warm focus URL (OpenClaw session-tab page leftover; calm omit blank).
pub(crate) fn format_browser_focus_page_bit(focus_host: Option<&str>) -> String {
    let Some(raw) = focus_host.map(str::trim).filter(|s| !s.is_empty()) else {
        return String::new();
    };
    let short = if raw.chars().count() > 28 {
        let mut s: String = raw.chars().take(25).collect();
        s.push('…');
        s
    } else {
        raw.to_string()
    };
    format!(" · page **{short}**")
}

/// Compact `· last fail **summary**` when the last CDP probe failed (OpenClaw detectError).
pub(crate) fn format_browser_last_fail_bit(last_fail: Option<&str>) -> String {
    let Some(raw) = last_fail.map(str::trim).filter(|s| !s.is_empty()) else {
        return String::new();
    };
    let short = if raw.chars().count() > 36 {
        let mut s: String = raw.chars().take(33).collect();
        s.push('…');
        s
    } else {
        raw.to_string()
    };
    format!(" · last fail **{short}**")
}

/// Compact `· owner **key**` when an agent turn holds the browser (OpenClaw active session).
pub(crate) fn format_browser_owner_bit(active_owner: Option<&str>) -> String {
    let Some(raw) = active_owner.map(str::trim).filter(|s| !s.is_empty()) else {
        return String::new();
    };
    let short = if raw.chars().count() > 28 {
        let mut s: String = raw.chars().take(25).collect();
        s.push('…');
        s
    } else {
        raw.to_string()
    };
    format!(" · owner **{short}**")
}

/// Compact age for Warm up/idle / tracked oldest (secs → `45s` / `2m` / `1h`).
pub(crate) fn format_tracked_age_secs(secs: u64) -> String {
    if secs < 60 {
        format!("{secs}s")
    } else if secs < 3600 {
        format!("{}m", (secs / 60).max(1))
    } else {
        format!("{}h", (secs + 1800) / 3600)
    }
}


/// True for focused agent-judge Ready/config asks (`/judge`) —
/// not “run the judge”, score this turn, or enable/disable how-tos.
/// View/see/show me/open/list-the NL (v0.1.1029). Exact `open judge` / `open the judge` /
/// `open agent judge` only — not `judge this` / run / score / enable.
pub fn looks_like_judge_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Actions / how-tos stay with pre-route / agent.
    if n.contains("run judge")
        || n.contains("run the judge")
        || n.contains("judge this")
        || n.contains("judge that")
        || n.contains("judge my")
        || n.contains("judge the")
        || n.contains("score this")
        || n.contains("score the")
        || n.contains("verdict for")
        || n.contains("enable judge")
        || n.contains("disable judge")
        || n.contains("turn on")
        || n.contains("turn off")
        || n.contains("invoke")
        || n.contains("create")
        || n.contains("update")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/judge"
            | "judge"
            | "judge status"
            | "judge ready"
            | "judge offline"
            | "judge configured"
            | "judge health"
            | "judge mode"
            | "agent judge"
            | "agent judge status"
            | "agent judge ready"
            | "agent judge configured"
            | "agent judge health"
            | "agent judge mode"
            | "list judge"
            | "list the judge"
            | "list agent judge"
            | "list the agent judge"
            | "show judge"
            | "show the judge"
            | "show me judge"
            | "show me the judge"
            | "show agent judge"
            | "show the agent judge"
            | "show me agent judge"
            | "show me the agent judge"
            | "view judge"
            | "view the judge"
            | "view agent judge"
            | "view the agent judge"
            | "see judge"
            | "see the judge"
            | "see agent judge"
            | "see the agent judge"
            | "open judge"
            | "open the judge"
            | "open agent judge"
            | "open the agent judge"
            | "the judge"
            | "the agent judge"
            | "is judge ready"
            | "is judge online"
            | "is judge offline"
            | "is judge configured"
            | "is judge set up"
            | "is judge setup"
            | "is judge enabled"
            | "is agent judge ready"
            | "is agent judge configured"
            | "is agent judge enabled"
            | "how's judge"
            | "hows judge"
            | "how's the judge"
            | "hows the judge"
            | "how's agent judge"
            | "hows agent judge"
            | "judge connection"
            | "agent judge connection"
            | "failure only judge"
            | "failure-only judge"
            | "judge on failure"
            | "judge on failure only"
    )
}


/// Zero-LLM agent-judge Ready / Off chip (config only; does not run the judge).
pub fn format_judge_ready_chip() -> String {
    if !crate::config::Config::agent_judge_enabled() {
        return "**Judge** · Off · enable in Settings Product (or `agentJudgeEnabled` true)"
            .to_string();
    }
    if crate::config::Config::agent_judge_on_failure_only() {
        "**Judge** · Ready · failure-only (default) · Settings Product".to_string()
    } else {
        "**Judge** · Ready · every run · Settings Product".to_string()
    }
}


/// True for focused product AI On/Off asks (`/ai` · `/ai-agent`) —
/// not enable/disable how-tos, `/agents` catalog, or chat-with-AI tasks.
/// View/see/show me/open/list-the NL (v0.1.1029). Exact `open ai` / `open the ai` /
/// `open ai agent` / `open the ai agent` / `open ai-agent` only — not OpenAI / ask / chat /
/// `/agents` catalog.
pub fn looks_like_ai_agent_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Actions / how-tos / agent catalog stay with pre-route / agent / `/agents`.
    if n.contains("enable ai")
        || n.contains("disable ai")
        || n.contains("enable the ai")
        || n.contains("disable the ai")
        || n.contains("turn on")
        || n.contains("turn off")
        || n.contains("switch on")
        || n.contains("switch off")
        || n.starts_with("/agents")
        || n == "agents"
        || n.contains("list agents")
        || n.contains("openai")
        || n.contains("open ai api")
        || n.contains("chat with")
        || n.contains("talk to")
        || n.contains("ask ai")
        || n.contains("ask the ai")
        || n.contains("message ")
        || n.contains("invoke")
        || n.contains("create")
        || n.contains("update")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/ai"
            | "/ai-agent"
            | "ai"
            | "ai status"
            | "ai ready"
            | "ai offline"
            | "ai configured"
            | "ai health"
            | "ai mode"
            | "ai on"
            | "ai off"
            | "ai agent"
            | "ai agent status"
            | "ai agent ready"
            | "ai agent offline"
            | "ai agent configured"
            | "ai agent health"
            | "ai agent mode"
            | "ai agent on"
            | "ai agent off"
            | "local ai"
            | "local ai status"
            | "local ai agent"
            | "local ai ready"
            | "list ai"
            | "list the ai"
            | "list ai agent"
            | "list the ai agent"
            | "list ai-agent"
            | "show ai"
            | "show the ai"
            | "show me ai"
            | "show me the ai"
            | "show ai agent"
            | "show the ai agent"
            | "show me ai agent"
            | "show me the ai agent"
            | "show ai-agent"
            | "view ai"
            | "view the ai"
            | "view ai agent"
            | "view the ai agent"
            | "view ai-agent"
            | "see ai"
            | "see the ai"
            | "see ai agent"
            | "see the ai agent"
            | "see ai-agent"
            | "open ai"
            | "open the ai"
            | "open ai agent"
            | "open the ai agent"
            | "open ai-agent"
            | "the ai"
            | "the ai agent"
            | "is ai ready"
            | "is ai online"
            | "is ai offline"
            | "is ai configured"
            | "is ai set up"
            | "is ai setup"
            | "is ai enabled"
            | "is ai on"
            | "is ai off"
            | "is the ai on"
            | "is the ai off"
            | "is the ai ready"
            | "is the ai enabled"
            | "is ai agent ready"
            | "is ai agent configured"
            | "is ai agent enabled"
            | "is ai agent on"
            | "is ai agent off"
            | "how's ai"
            | "hows ai"
            | "how's the ai"
            | "hows the ai"
            | "how's ai agent"
            | "hows ai agent"
            | "ai connection"
            | "ai agent connection"
    )
}


/// Zero-LLM product AI On / Off chip (`aiAgentEnabled`; config only; does not toggle).
pub fn format_ai_agent_ready_chip() -> String {
    if crate::config::Config::ai_agent_enabled() {
        "**AI** · On · Discord · schedules · Ollama tools · Settings Product".to_string()
    } else {
        "**AI** · Off · monitor-only · enable in Settings Product (or `aiAgentEnabled` true)"
            .to_string()
    }
}


/// True for focused Settings Product compact asks (`/compact` · `/menu-bar` · `/cpu-window`) —
/// not session compaction, enable/disable how-tos, or layout redesign tasks.
/// View/see/show me/open/list-the NL (v0.1.1030). Exact `open compact` / `open menu-bar` /
/// `open cpu-window` (and close variants) only — not compaction / enable / open-page tasks.
pub fn looks_like_compact_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Compaction / memory / actions stay with pre-route / agent.
    if n.contains("compaction")
        || n.contains("compact memory")
        || n.contains("compact session")
        || n.contains("compact context")
        || n.contains("context compact")
        || n.contains("compact this")
        || n.contains("compact the")
        || n.contains("make compact")
        || n.contains("enable compact")
        || n.contains("disable compact")
        || n.contains("run compact")
        || n.contains("run compaction")
        || n.contains("turn on")
        || n.contains("turn off")
        || n.contains("switch on")
        || n.contains("switch off")
        || n.contains("invoke")
        || n.contains("create")
        || n.contains("update")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/compact"
            | "/compact menu"
            | "/compact window"
            | "/menu-bar"
            | "/menubar"
            | "/cpu-window"
            | "compact"
            | "compact status"
            | "compact mode"
            | "compact settings"
            | "compact ready"
            | "compact health"
            | "compact on"
            | "compact off"
            | "menu bar status"
            | "menu bar ready"
            | "menu bar compact"
            | "menubar status"
            | "menubar compact"
            | "cpu window status"
            | "cpu window ready"
            | "cpu window compact"
            | "cpu-window status"
            | "cpu-window compact"
            | "list compact"
            | "list the compact"
            | "list menu bar"
            | "list the menu bar"
            | "list menu-bar"
            | "list menubar"
            | "list cpu window"
            | "list the cpu window"
            | "list cpu-window"
            | "view compact"
            | "view the compact"
            | "view menu bar"
            | "view the menu bar"
            | "view menu-bar"
            | "view menubar"
            | "view cpu window"
            | "view the cpu window"
            | "view cpu-window"
            | "see compact"
            | "see the compact"
            | "see menu bar"
            | "see the menu bar"
            | "see menu-bar"
            | "see menubar"
            | "see cpu window"
            | "see the cpu window"
            | "see cpu-window"
            | "show compact"
            | "show the compact"
            | "show me compact"
            | "show me the compact"
            | "show menu bar"
            | "show the menu bar"
            | "show me menu bar"
            | "show me the menu bar"
            | "show menu-bar"
            | "show menubar"
            | "show me menu-bar"
            | "show me menubar"
            | "show cpu window"
            | "show the cpu window"
            | "show me cpu window"
            | "show me the cpu window"
            | "show cpu-window"
            | "show me cpu-window"
            | "show menu bar compact"
            | "show cpu window compact"
            | "open compact"
            | "open the compact"
            | "open menu bar"
            | "open the menu bar"
            | "open menu-bar"
            | "open menubar"
            | "open cpu window"
            | "open the cpu window"
            | "open cpu-window"
            | "open the cpu-window"
            | "the compact"
            | "the menu bar"
            | "the cpu window"
            | "is compact on"
            | "is compact off"
            | "is menu bar compact"
            | "is menubar compact"
            | "is cpu window compact"
            | "is cpu-window compact"
            | "how's compact"
            | "hows compact"
            | "how's the compact"
            | "hows the compact"
            | "how's menu bar"
            | "hows menu bar"
            | "how's the menu bar"
            | "hows the menu bar"
            | "how's menu bar compact"
            | "hows menu bar compact"
            | "how's cpu window"
            | "hows cpu window"
            | "how's the cpu window"
            | "hows the cpu window"
            | "how's cpu window compact"
            | "hows cpu window compact"
            | "compact menu bar"
            | "compact cpu window"
            | "compact cpu-window"
    )
}


/// Zero-LLM Settings Product compact chip (`menuBarCompact` · `cpuWindowCompact`; config only).
pub fn format_compact_ready_chip() -> String {
    let menu_on = crate::config::Config::menu_bar_compact();
    let window_on = crate::config::Config::cpu_window_compact();
    let menu = if menu_on {
        "Menu bar On"
    } else {
        "Menu bar Off"
    };
    let window = if window_on {
        "CPU window On"
    } else {
        "CPU window Off"
    };
    // When either compact toggle is On, point at the Product glance (expand for full UI).
    if menu_on || window_on {
        format!(
            "**Compact** · {menu} · {window} · expand in Settings Product (or turn toggles Off)"
        )
    } else {
        format!("**Compact** · {menu} · {window} · Settings Product (config only)")
    }
}


/// True for focused Downloads organizer Ready/config asks (`/downloads` · `/organizer`) —
/// not Disk Cleanup `/disk`, BROWSER_DOWNLOAD, run-now, or enable/disable how-tos.
/// View/see/show me/open/list-the NL (v0.1.1031). Exact `open downloads` / `open organizer`
/// (and close variants) only — not `open download …`, run-now, or path/size/age lanes.
pub fn looks_like_downloads_organizer_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Actions / other surfaces stay with pre-route / agent / `/disk`.
    // Path-only rules/state asks stay on the downloads-organizer-rules (and future state) lanes.
    if n.contains("browser_download")
        || n.contains("browser download")
        || n.contains("download file")
        || n.contains("download this")
        || n.contains("download the")
        || n.contains("download from")
        || n.contains("download url")
        || n.contains("download http")
        || n.contains("run organizer")
        || n.contains("run downloads")
        || n.contains("organize now")
        || n.contains("organize my")
        || n.contains("clean now")
        || n.contains("/disk")
        || n.contains("disk cleanup")
        || n.contains("enable download")
        || n.contains("disable download")
        || n.contains("enable organizer")
        || n.contains("disable organizer")
        || n.contains("turn on")
        || n.contains("turn off")
        || n.contains("switch on")
        || n.contains("switch off")
        || n.contains("invoke")
        || n.contains("create")
        || n.contains("update")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.contains("rules")
        || n.contains("rules.md")
        || n.contains("organizer-rules")
        || n.contains("organizer rules")
        || n.contains("downloads-organizer-rules")
        || n.contains("downloads organizer rules")
        || n.contains("state.json")
        || n.contains("organizer-state")
        || n.contains("organizer state")
        || n.contains("downloads-organizer-state")
        || n.contains("path")
        || n.contains("where is")
        || n.contains("where are")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/downloads"
            | "/organizer"
            | "/downloads-organizer"
            | "downloads"
            | "downloads organizer"
            | "downloads status"
            | "downloads ready"
            | "downloads health"
            | "downloads on"
            | "downloads off"
            | "organizer"
            | "organizer status"
            | "organizer ready"
            | "organizer health"
            | "organizer on"
            | "organizer off"
            | "list downloads"
            | "list the downloads"
            | "list organizer"
            | "list the organizer"
            | "list downloads organizer"
            | "list the downloads organizer"
            | "view downloads"
            | "view the downloads"
            | "view organizer"
            | "view the organizer"
            | "view downloads organizer"
            | "view the downloads organizer"
            | "see downloads"
            | "see the downloads"
            | "see organizer"
            | "see the organizer"
            | "see downloads organizer"
            | "see the downloads organizer"
            | "show downloads"
            | "show the downloads"
            | "show me downloads"
            | "show me the downloads"
            | "show organizer"
            | "show the organizer"
            | "show me organizer"
            | "show me the organizer"
            | "show downloads organizer"
            | "show the downloads organizer"
            | "show me downloads organizer"
            | "show me the downloads organizer"
            | "open downloads"
            | "open the downloads"
            | "open organizer"
            | "open the organizer"
            | "open downloads organizer"
            | "open the downloads organizer"
            | "the downloads"
            | "the organizer"
            | "is downloads ready"
            | "is downloads on"
            | "is downloads off"
            | "is downloads enabled"
            | "is organizer ready"
            | "is organizer on"
            | "is organizer off"
            | "is organizer enabled"
            | "how's downloads"
            | "hows downloads"
            | "how's the downloads"
            | "hows the downloads"
            | "how's organizer"
            | "hows organizer"
            | "how's the organizer"
            | "hows the organizer"
            | "downloads organizer status"
            | "downloads organizer ready"
    )
}


/// Zero-LLM Downloads organizer Ready chip (config + last-run summary; no run-now).
pub fn format_downloads_organizer_ready_chip() -> String {
    let st = crate::commands::downloads_organizer::get_downloads_organizer_status();
    if !st.enabled {
        return "**Downloads** · Off · enable in Settings Product (or `downloadsOrganizerEnabled` true)"
            .to_string();
    }
    let interval = st.interval.trim();
    let dry = if st.dry_run { "dry-run" } else { "live" };
    let path = {
        let raw = st.path_raw.trim();
        if raw.is_empty() {
            "~/Downloads".to_string()
        } else if let Ok(home) = std::env::var("HOME") {
            if raw.starts_with(&home) {
                format!("~{}", &raw[home.len()..])
            } else {
                raw.to_string()
            }
        } else {
            raw.to_string()
        }
    };
    let last = match st.last_run_utc.as_deref() {
        Some(ts) if !ts.is_empty() => {
            let short = ts.get(..19).unwrap_or(ts);
            format!(
                "last {short}Z · moved {} · skip {} · fail {}",
                st.moved, st.skipped, st.failed
            )
        }
        _ => "last · never".to_string(),
    };
    format!(
        "**Downloads** · On · {interval} · {dry} · {path} · {last} · Settings Product"
    )
}


/// True for focused Ori Mnemos lifecycle Ready/config asks (`/ori` · `/mnemos`) —
/// not MCP `ori_*` tools, markdown MEMORY_APPEND, scrub memory, or enable/disable how-tos.
pub fn looks_like_ori_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Tool / memory actions and how-tos stay with pre-route / agent / scrub / MCP.
    // Vault path/size/age asks go to looks_like_ori_vault_* (not Ready).
    if n.starts_with("mcp:")
        || n.contains("mcp:")
        || n.contains("ori_")
        || n.contains("memory_append")
        || n.contains("memory append")
        || n.contains("scrub memory")
        || n.contains("save memory")
        || n.contains("append memory")
        || n.contains("write memory")
        || n.contains("ori query")
        || n.contains("ori orient")
        || n.contains("ori add")
        || n.contains("ori promote")
        || n.contains("ori serve")
        || n.contains("run ori")
        || n.contains("call ori")
        || n.contains("use ori")
        || n.contains("enable ori")
        || n.contains("disable ori")
        || n.contains("enable mnemos")
        || n.contains("disable mnemos")
        || n.contains("turn on")
        || n.contains("turn off")
        || n.contains("switch on")
        || n.contains("switch off")
        || n.contains("invoke")
        || n.contains("create")
        || n.contains("update")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || ((n.contains("vault") || n.contains("ori-vault") || n.contains("orivault"))
            && (n.contains("path")
                || n.contains("where")
                || n.contains("location")
                || n.contains("folder")
                || n.contains("directory")
                || n.contains("dir")
                || n.contains("size")
                || n.contains("how big")
                || n.contains("bytes")
                || n.contains("capacity")
                || n.contains("age")
                || n.contains("how old")
                || n.contains("mtime")
                || n.contains("modified")))
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/ori"
            | "/mnemos"
            | "/ori-mnemos"
            | "ori"
            | "mnemos"
            | "ori mnemos"
            | "ori-mnemos"
            | "ori status"
            | "ori ready"
            | "ori health"
            | "ori on"
            | "ori off"
            | "ori vault"
            | "ori lifecycle"
            | "mnemos status"
            | "mnemos ready"
            | "mnemos health"
            | "mnemos on"
            | "mnemos off"
            | "mnemos vault"
            | "list ori"
            | "list the ori"
            | "list mnemos"
            | "list the mnemos"
            | "list ori mnemos"
            | "list the ori mnemos"
            | "list ori-mnemos"
            | "list the ori-mnemos"
            | "view ori"
            | "view the ori"
            | "view mnemos"
            | "view the mnemos"
            | "view ori mnemos"
            | "view the ori mnemos"
            | "view ori-mnemos"
            | "view the ori-mnemos"
            | "see ori"
            | "see the ori"
            | "see mnemos"
            | "see the mnemos"
            | "see ori mnemos"
            | "see the ori mnemos"
            | "see ori-mnemos"
            | "see the ori-mnemos"
            | "show ori"
            | "show the ori"
            | "show me ori"
            | "show me the ori"
            | "show mnemos"
            | "show the mnemos"
            | "show me mnemos"
            | "show me the mnemos"
            | "show ori mnemos"
            | "show the ori mnemos"
            | "show me ori mnemos"
            | "show me the ori mnemos"
            | "show ori-mnemos"
            | "show the ori-mnemos"
            | "show me ori-mnemos"
            | "show me the ori-mnemos"
            | "open ori"
            | "open the ori"
            | "open mnemos"
            | "open the mnemos"
            | "open ori mnemos"
            | "open the ori mnemos"
            | "open ori-mnemos"
            | "open the ori-mnemos"
            | "the ori"
            | "the mnemos"
            | "is ori ready"
            | "is ori on"
            | "is ori off"
            | "is ori enabled"
            | "is ori configured"
            | "is ori set up"
            | "is ori setup"
            | "is mnemos ready"
            | "is mnemos on"
            | "is mnemos off"
            | "is mnemos enabled"
            | "is mnemos configured"
            | "is mnemos set up"
            | "is mnemos setup"
            | "how's ori"
            | "hows ori"
            | "how's the ori"
            | "hows the ori"
            | "how's mnemos"
            | "hows mnemos"
            | "how's the mnemos"
            | "hows the mnemos"
            | "ori mnemos status"
            | "ori mnemos ready"
            | "ori lifecycle status"
            | "ori lifecycle ready"
    )
}


/// True for focused Having fun / idle-thought Ready/config asks (`/having_fun` · `/fun` · `/idle`) —
/// not send/post idle thoughts, enable/disable how-tos, or free-form “have fun …”.
pub fn looks_like_having_fun_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    if n.contains("send ")
        || n.contains("post ")
        || n.starts_with("post ")
        || n.contains("message ")
        || n.contains("reply to")
        || n.contains("have fun")
        || n.contains("having fun with")
        || n.contains("enable having")
        || n.contains("disable having")
        || n.contains("enable idle")
        || n.contains("disable idle")
        || n.contains("turn on")
        || n.contains("turn off")
        || n.contains("switch on")
        || n.contains("switch off")
        || n.contains("create")
        || n.contains("update")
        || n.contains("delete")
        || n.contains("remove")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/having_fun"
            | "/having-fun"
            | "/fun"
            | "/idle"
            | "/idle-thought"
            | "/idle-thoughts"
            | "having fun"
            | "having-fun"
            | "having_fun"
            | "having fun status"
            | "having fun ready"
            | "having fun health"
            | "having fun on"
            | "having fun off"
            | "idle thoughts"
            | "idle thought"
            | "idle thoughts status"
            | "idle thought status"
            | "idle status"
            | "idle ready"
            | "idle health"
            | "idle on"
            | "idle off"
            | "fun status"
            | "fun ready"
            | "fun health"
            | "fun on"
            | "fun off"
            | "show having fun"
            | "show the having fun"
            | "show me having fun"
            | "show me the having fun"
            | "show idle"
            | "show the idle"
            | "show me idle"
            | "show me the idle"
            | "show idle thoughts"
            | "show the idle thoughts"
            | "show me idle thoughts"
            | "show me the idle thoughts"
            | "show fun"
            | "show the fun"
            | "show me fun"
            | "show me the fun"
            | "view having fun"
            | "view the having fun"
            | "view idle"
            | "view the idle"
            | "view idle thoughts"
            | "view the idle thoughts"
            | "view fun"
            | "view the fun"
            | "see having fun"
            | "see the having fun"
            | "see idle"
            | "see the idle"
            | "see idle thoughts"
            | "see the idle thoughts"
            | "see fun"
            | "see the fun"
            | "open having fun"
            | "open the having fun"
            | "open idle"
            | "open the idle"
            | "open idle thoughts"
            | "open the idle thoughts"
            | "open fun"
            | "open the fun"
            | "list having fun"
            | "list the having fun"
            | "list idle"
            | "list the idle"
            | "list idle thoughts"
            | "list the idle thoughts"
            | "list fun"
            | "list the fun"
            | "the having fun"
            | "the fun"
            | "the idle"
            | "the idle thoughts"
            | "is having fun ready"
            | "is having fun on"
            | "is having fun off"
            | "is having fun enabled"
            | "is having fun configured"
            | "is having fun set up"
            | "is having fun setup"
            | "is idle ready"
            | "is idle on"
            | "is idle off"
            | "is idle enabled"
            | "is idle configured"
            | "how's having fun"
            | "hows having fun"
            | "how's the having fun"
            | "hows the having fun"
            | "how's idle"
            | "hows idle"
            | "how's the idle"
            | "hows the idle"
            | "how's idle thoughts"
            | "hows idle thoughts"
            | "how's fun"
            | "hows fun"
    )
}


/// Zero-LLM Having fun / idle-thought Ready chip (`discord_channels.json` only; no send).
pub fn format_having_fun_ready_chip() -> String {
    crate::discord::format_having_fun_ready_chip()
}


/// True for focused Discord voice STT Ready/config asks (`/voice` · `/stt`) —
/// not live transcription, send-voice, or how-to enable.
pub fn looks_like_voice_stt_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    if n.contains("transcribe")
        || n.contains("transcript")
        || n.contains("convert")
        || n.contains("send voice")
        || n.contains("post voice")
        || n.contains("voice note")
        || n.contains("voice message")
        || n.contains("voice memo")
        || n.contains("record ")
        || n.contains("listen")
        || n.contains("play ")
        || n.contains("enable voice")
        || n.contains("disable voice")
        || n.contains("enable stt")
        || n.contains("disable stt")
        || n.contains("turn on")
        || n.contains("turn off")
        || n.contains("switch on")
        || n.contains("switch off")
        || n.contains("create")
        || n.contains("update")
        || n.contains("delete")
        || n.contains("remove")
        || n.contains("talk to")
        || n.contains("chat with")
        || n.contains("message ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains(" for ")
        || n.contains(" about ")
        || n.contains(" of ")
        || n.chars().any(|c| c.is_ascii_digit())
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/voice"
            | "/stt"
            | "/speech"
            | "/transcription"
            | "voice"
            | "stt"
            | "speech"
            | "voice status"
            | "voice ready"
            | "voice health"
            | "voice on"
            | "voice off"
            | "stt status"
            | "stt ready"
            | "stt health"
            | "stt on"
            | "stt off"
            | "speech status"
            | "speech ready"
            | "speech health"
            | "speech to text"
            | "speech-to-text"
            | "voice stt"
            | "voice transcription"
            | "discord voice"
            | "discord stt"
            | "show voice"
            | "show the voice"
            | "show me voice"
            | "show me the voice"
            | "show stt"
            | "show the stt"
            | "show me stt"
            | "show me the stt"
            | "show speech"
            | "show the speech"
            | "show me speech"
            | "show me the speech"
            | "show speech to text"
            | "show the speech to text"
            | "show me speech to text"
            | "show me the speech to text"
            | "show speech-to-text"
            | "show the speech-to-text"
            | "show me speech-to-text"
            | "show me the speech-to-text"
            | "show voice stt"
            | "show the voice stt"
            | "show me voice stt"
            | "show me the voice stt"
            | "show discord voice"
            | "show the discord voice"
            | "show me discord voice"
            | "show me the discord voice"
            | "show discord stt"
            | "show the discord stt"
            | "show me discord stt"
            | "show me the discord stt"
            | "view voice"
            | "view the voice"
            | "view stt"
            | "view the stt"
            | "view speech"
            | "view the speech"
            | "view speech to text"
            | "view the speech to text"
            | "view speech-to-text"
            | "view the speech-to-text"
            | "view voice stt"
            | "view the voice stt"
            | "view discord voice"
            | "view the discord voice"
            | "view discord stt"
            | "view the discord stt"
            | "see voice"
            | "see the voice"
            | "see stt"
            | "see the stt"
            | "see speech"
            | "see the speech"
            | "see speech to text"
            | "see the speech to text"
            | "see speech-to-text"
            | "see the speech-to-text"
            | "see voice stt"
            | "see the voice stt"
            | "see discord voice"
            | "see the discord voice"
            | "see discord stt"
            | "see the discord stt"
            | "open voice"
            | "open the voice"
            | "open stt"
            | "open the stt"
            | "open speech"
            | "open the speech"
            | "open speech to text"
            | "open the speech to text"
            | "open speech-to-text"
            | "open the speech-to-text"
            | "open voice stt"
            | "open the voice stt"
            | "open discord voice"
            | "open the discord voice"
            | "open discord stt"
            | "open the discord stt"
            | "list voice"
            | "list the voice"
            | "list stt"
            | "list the stt"
            | "list speech"
            | "list the speech"
            | "list speech to text"
            | "list the speech to text"
            | "list speech-to-text"
            | "list the speech-to-text"
            | "list voice stt"
            | "list the voice stt"
            | "list discord voice"
            | "list the discord voice"
            | "list discord stt"
            | "list the discord stt"
            | "the voice"
            | "the stt"
            | "the speech"
            | "the speech to text"
            | "the speech-to-text"
            | "the voice stt"
            | "the discord voice"
            | "the discord stt"
            | "is voice ready"
            | "is voice on"
            | "is voice off"
            | "is voice enabled"
            | "is voice configured"
            | "is voice set up"
            | "is voice setup"
            | "is stt ready"
            | "is stt on"
            | "is stt off"
            | "is stt enabled"
            | "is stt configured"
            | "is speech ready"
            | "how's voice"
            | "hows voice"
            | "how's the voice"
            | "hows the voice"
            | "how's stt"
            | "hows stt"
            | "how's the stt"
            | "hows the stt"
            | "how's speech"
            | "hows speech"
    )
}


/// Zero-LLM Discord voice STT Ready chip (model + ffmpeg + Ollama config; no transcribe).
pub fn format_voice_stt_ready_chip() -> String {
    crate::discord::format_voice_stt_ready_chip()
}


/// Zero-LLM Ori Mnemos lifecycle Ready chip (env/config only; no `ori` subprocess / MCP probe).
pub fn format_ori_ready_chip() -> String {
    use crate::config::Config;
    if !Config::ori_lifecycle_enabled() {
        return "**Ori** · Off · enable in Settings Product (or `oriLifecycleEnabled` / `MAC_STATS_ORI_LIFECYCLE_ENABLED`)"
            .to_string();
    }
    let raw = Config::ori_vault_path_raw();
    let (vault_part, vault_ready) = if raw.trim().is_empty() {
        ("vault not set".to_string(), false)
    } else {
        match Config::expand_user_path_str(raw.trim()) {
            Some(p) if p.join(".ori").is_file() => (
                format!("vault {}", shorten_ori_vault_for_chip(&p)),
                true,
            ),
            Some(p) => (
                format!(
                    "vault {} · missing .ori",
                    shorten_ori_vault_for_chip(&p)
                ),
                false,
            ),
            None => ("vault path invalid".to_string(), false),
        }
    };
    let state = if vault_ready { "Ready" } else { "Partial" };
    let orient = if Config::ori_hook_orient_on_session_start() {
        "orient On"
    } else {
        "orient Off"
    };
    let prefetch = if Config::ori_prefetch_enabled() {
        "prefetch On"
    } else {
        "prefetch Off"
    };
    let capture = if Config::ori_hook_capture_on_compaction() {
        "capture On"
    } else {
        "capture Off"
    };
    let bin = Config::ori_binary();
    let bin_short = if bin.chars().count() > 24 {
        let mut s: String = bin.chars().take(21).collect();
        s.push('…');
        s
    } else {
        bin
    };
    format!(
        "**Ori** · {state} · {vault_part} · {orient} · {prefetch} · {capture} · `{bin_short}` · Settings Product"
    )
}


/// True for focused Telegram alert Ready/config asks (`/telegram`) — not send/post.
pub fn looks_like_telegram_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 || alert_ready_reject_noise(&n) {
        return false;
    }
    matches!(
        n.as_str(),
        "/telegram"
            | "telegram"
            | "telegram status"
            | "telegram ready"
            | "telegram offline"
            | "telegram configured"
            | "telegram health"
            | "telegram key"
            | "telegram token"
            | "telegram bot"
            | "telegram alert"
            | "telegram alerts"
            | "show telegram"
            | "show the telegram"
            | "show me telegram"
            | "show me the telegram"
            | "show telegram bot"
            | "show the telegram bot"
            | "show me telegram bot"
            | "show me the telegram bot"
            | "show telegram alerts"
            | "show the telegram alerts"
            | "show me telegram alerts"
            | "show me the telegram alerts"
            | "view telegram"
            | "view the telegram"
            | "view telegram bot"
            | "view the telegram bot"
            | "view telegram alerts"
            | "view the telegram alerts"
            | "see telegram"
            | "see the telegram"
            | "see telegram bot"
            | "see the telegram bot"
            | "see telegram alerts"
            | "see the telegram alerts"
            | "open telegram"
            | "open the telegram"
            | "open telegram bot"
            | "open the telegram bot"
            | "open telegram alerts"
            | "open the telegram alerts"
            | "list telegram"
            | "list the telegram"
            | "list telegram bot"
            | "list the telegram bot"
            | "list telegram alerts"
            | "list the telegram alerts"
            | "the telegram"
            | "the telegram bot"
            | "the telegram alerts"
            | "is telegram ready"
            | "is telegram online"
            | "is telegram connected"
            | "is telegram offline"
            | "is telegram configured"
            | "is telegram set up"
            | "is telegram setup"
            | "telegram connection"
            | "how's telegram"
            | "hows telegram"
            | "how's the telegram"
            | "hows the telegram"
            | "telegram bot status"
            | "telegram bot ready"
            | "is telegram bot ready"
            | "is telegram bot configured"
            | "how's telegram bot"
            | "hows telegram bot"
    )
}


/// Zero-LLM Telegram alert Ready / Not set / Partial chip (config only; no live send).
pub fn format_telegram_ready_chip() -> String {
    let registered =
        crate::commands::alerts::count_registered_alert_channels("Telegram");
    let tokens = crate::commands::alerts::count_alert_keychain_prefix("telegram_bot_");
    let chat = crate::commands::alerts::get_telegram_chat_id().is_some();
    match (registered > 0, tokens > 0, chat) {
        (false, false, false) => {
            "**Telegram** · Not set · add bot token + chat id (Settings)".to_string()
        }
        (true, false, _) => {
            format!(
                "**Telegram** · Partial · {registered} channel(s) · missing bot token (Settings)"
            )
        }
        (false, true, false) => {
            format!("**Telegram** · Partial · {tokens} token(s) · missing chat id (Settings)")
        }
        (false, true, true) => {
            "**Telegram** · Partial · token + chat set · Save again to register (Settings)"
                .to_string()
        }
        (false, false, true) => {
            "**Telegram** · Partial · chat id set · missing bot token (Settings)".to_string()
        }
        (true, true, _) => {
            format!("**Telegram** · Ready · {registered} channel(s) · token set")
        }
    }
}


/// True for focused Slack alert Ready/config asks (`/slack`) — not post/notify.
pub fn looks_like_slack_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 || alert_ready_reject_noise(&n) {
        return false;
    }
    matches!(
        n.as_str(),
        "/slack"
            | "slack"
            | "slack status"
            | "slack ready"
            | "slack offline"
            | "slack configured"
            | "slack health"
            | "slack key"
            | "slack token"
            | "slack webhook"
            | "slack alert"
            | "slack alerts"
            | "show slack"
            | "show the slack"
            | "show me slack"
            | "show me the slack"
            | "show slack webhook"
            | "show the slack webhook"
            | "show me slack webhook"
            | "show me the slack webhook"
            | "show slack alerts"
            | "show the slack alerts"
            | "show me slack alerts"
            | "show me the slack alerts"
            | "view slack"
            | "view the slack"
            | "view slack webhook"
            | "view the slack webhook"
            | "view slack alerts"
            | "view the slack alerts"
            | "see slack"
            | "see the slack"
            | "see slack webhook"
            | "see the slack webhook"
            | "see slack alerts"
            | "see the slack alerts"
            | "open slack"
            | "open the slack"
            | "open slack webhook"
            | "open the slack webhook"
            | "open slack alerts"
            | "open the slack alerts"
            | "list slack"
            | "list the slack"
            | "list slack webhook"
            | "list the slack webhook"
            | "list slack alerts"
            | "list the slack alerts"
            | "the slack"
            | "the slack webhook"
            | "the slack alerts"
            | "is slack ready"
            | "is slack online"
            | "is slack connected"
            | "is slack offline"
            | "is slack configured"
            | "is slack set up"
            | "is slack setup"
            | "slack connection"
            | "how's slack"
            | "hows slack"
            | "how's the slack"
            | "hows the slack"
            | "slack webhook status"
            | "slack webhook ready"
            | "is slack webhook ready"
            | "is slack webhook configured"
            | "how's slack webhook"
            | "hows slack webhook"
    )
}


/// Zero-LLM Slack alert Ready / Not set / Partial chip (config only; no live send).
pub fn format_slack_ready_chip() -> String {
    let registered = crate::commands::alerts::count_registered_alert_channels("Slack");
    let hooks = crate::commands::alerts::count_alert_keychain_prefix("slack_webhook_");
    let settings = crate::commands::alerts::get_slack_webhook().is_some();
    match (registered > 0, hooks > 0, settings) {
        (false, false, _) => {
            "**Slack** · Not set · add webhook URL (Settings)".to_string()
        }
        (true, false, _) => {
            format!(
                "**Slack** · Partial · {registered} channel(s) · missing webhook (Settings)"
            )
        }
        (false, true, true) => {
            "**Slack** · Partial · webhook set · Save again to register (Settings)".to_string()
        }
        (false, true, false) => {
            format!("**Slack** · Partial · {hooks} webhook(s) · register channel (Settings)")
        }
        (true, true, _) => {
            format!("**Slack** · Ready · {registered} channel(s) · webhook set")
        }
    }
}


/// True for focused Signal alert Ready/config asks (`/signal`) — not send.
pub fn looks_like_signal_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 || alert_ready_reject_noise(&n) {
        return false;
    }
    // OS signal / SIGTERM confusion stays with agent.
    if n.contains("sigterm")
        || n.contains("sigint")
        || n.contains("sighup")
        || n.contains("kill ")
        || n.contains("process signal")
        || n == "signal handler"
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/signal"
            | "signal"
            | "signal status"
            | "signal ready"
            | "signal offline"
            | "signal configured"
            | "signal health"
            | "signal key"
            | "signal token"
            | "signal alert"
            | "signal alerts"
            | "show signal"
            | "show the signal"
            | "show me signal"
            | "show me the signal"
            | "show signal app"
            | "show the signal app"
            | "show me signal app"
            | "show me the signal app"
            | "show signal alerts"
            | "show the signal alerts"
            | "show me signal alerts"
            | "show me the signal alerts"
            | "view signal"
            | "view the signal"
            | "view signal app"
            | "view the signal app"
            | "view signal alerts"
            | "view the signal alerts"
            | "see signal"
            | "see the signal"
            | "see signal app"
            | "see the signal app"
            | "see signal alerts"
            | "see the signal alerts"
            | "open signal"
            | "open the signal"
            | "open signal app"
            | "open the signal app"
            | "open signal alerts"
            | "open the signal alerts"
            | "list signal"
            | "list the signal"
            | "list signal app"
            | "list the signal app"
            | "list signal alerts"
            | "list the signal alerts"
            | "the signal"
            | "the signal app"
            | "the signal alerts"
            | "is signal ready"
            | "is signal online"
            | "is signal connected"
            | "is signal offline"
            | "is signal configured"
            | "is signal set up"
            | "is signal setup"
            | "signal connection"
            | "how's signal"
            | "hows signal"
            | "how's the signal"
            | "hows the signal"
            | "signal app"
            | "signal app status"
            | "is signal app ready"
            | "how's signal app"
            | "hows signal app"
    )
}


/// Zero-LLM Signal alert chip (placeholder channel; config only; no live send).
pub fn format_signal_ready_chip() -> String {
    let registered = crate::commands::alerts::count_registered_alert_channels("Signal");
    if registered > 0 {
        format!(
            "**Signal** · Partial · {registered} channel(s) · REST API not wired yet (Settings)"
        )
    } else {
        "**Signal** · Not wired · REST API not wired yet (Settings)".to_string()
    }
}


/// True for focused alert-channels summary asks (`/alerts`) — not fire/create rules.
pub fn looks_like_alerts_ready_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 || alert_ready_reject_noise(&n) {
        return false;
    }
    matches!(
        n.as_str(),
        "/alerts"
            | "alerts"
            | "alert channels"
            | "alert channel"
            | "alerts status"
            | "alert status"
            | "alerts ready"
            | "alerts configured"
            | "alerts health"
            | "show alerts"
            | "show the alerts"
            | "show me alerts"
            | "show me the alerts"
            | "show alert channels"
            | "show the alert channels"
            | "show me alert channels"
            | "show me the alert channels"
            | "view alerts"
            | "view the alerts"
            | "view alert channels"
            | "view the alert channels"
            | "see alerts"
            | "see the alerts"
            | "see alert channels"
            | "see the alert channels"
            | "open alerts"
            | "open the alerts"
            | "open alert channels"
            | "open the alert channels"
            | "list alerts"
            | "list the alerts"
            | "list alert channels"
            | "list the alert channels"
            | "the alerts"
            | "the alert channels"
            | "is alerts ready"
            | "is alerts configured"
            | "is alerts set up"
            | "is alerts setup"
            | "are alerts ready"
            | "are alerts configured"
            | "are alert channels ready"
            | "are alert channels configured"
            | "how's alerts"
            | "hows alerts"
            | "how's the alerts"
            | "hows the alerts"
            | "alert channels status"
            | "alert channels ready"
    )
}


/// Zero-LLM alert-channels summary (Telegram · Slack · Signal; config only).
pub fn format_alerts_ready_chip() -> String {
    let tg = format_telegram_ready_chip()
        .trim_start_matches("**Telegram** · ")
        .to_string();
    let sl = format_slack_ready_chip()
        .trim_start_matches("**Slack** · ")
        .to_string();
    let sg = format_signal_ready_chip()
        .trim_start_matches("**Signal** · ")
        .to_string();
    format!("**Alerts** · Telegram {tg} · Slack {sl} · Signal {sg}")
}


/// True for `/ops` / `/help` operator command list — not free-form “help me with …”.
/// View/see/show me/open/list-the NL (v0.1.1039). Exact `open help` / `open the help` only
/// (same for ops). After normalize strips `show me` / `show`, prefer `the help` / `the ops`
/// so `show me the help` still matches.
pub fn looks_like_ops_help_request(content: &str) -> bool {
    let n = normalize_operator_command(content);
    if n.chars().count() > 48 {
        return false;
    }
    // Free-form help (“help me write…”) stays with the agent.
    if n.starts_with("help me")
        || n.starts_with("help with")
        || n.contains(" write ")
        || n.contains(" about ")
        || n.contains(" for ")
        || n.contains("why")
        || n.contains("how to")
        || n.contains("explain")
        || n.contains("ticket")
        || n.contains("redmine")
    {
        return false;
    }
    matches!(
        n.as_str(),
        "/ops"
            | "ops"
            | "the ops"
            | "/ops help"
            | "ops help"
            | "view ops"
            | "view the ops"
            | "see ops"
            | "see the ops"
            | "show ops"
            | "show the ops"
            | "show me ops"
            | "show me the ops"
            | "open ops"
            | "open the ops"
            | "list ops"
            | "list the ops"
            | "/help"
            | "help"
            | "the help"
            | "operator help"
            | "operator commands"
            | "bot commands"
            | "/commands"
            | "commands"
            | "command list"
            | "list commands"
            | "command menu"
            | "what commands"
            | "what can you do"
            | "available commands"
            | "view help"
            | "view the help"
            | "see help"
            | "see the help"
            | "show help"
            | "show the help"
            | "show me help"
            | "show me the help"
            | "open help"
            | "open the help"
            | "list help"
            | "list the help"
            | "view commands"
            | "view the commands"
            | "see commands"
            | "see the commands"
            | "open commands"
            | "open the commands"
            | "list the commands"
    )
}


/// Short Discord menu of cheap operator commands (no Ollama).
pub fn format_ops_help_gateway() -> String {
    let version = crate::config::Config::version();
    format!(
        "**mac-stats v{version} — operator commands** (instant, no Ollama)\n\
• `/status` · `/health` · `/version` · `view status` · `see status` · `show me the status` · `open status` · `list the status` · `view health` · `open health` · `view version` · `open version` — one-screen health (exact open only; not ticket/status-of …)\n\
• `/queue` · `/session-queue` · `session queue` · `view queue` · `see session queue` · `show me the queue` · `open queue` · `list the session queue` — session keyed-queue busy/tracked (Discord channel serialization; not digester open)\n\
• `/discord` · `view discord` · `see discord` · `show me the discord` · `open discord` · `list the discord` — Discord Ready / Offline (Agent Ops glance; reconnect cues)\n\
• `/ollama` · `/llm` · `/model` · `which model` · `what model are you` · `ollama url` · `ollama endpoint` · `where is ollama` · `view ollama` · `see ollama` · `show me the ollama` · `open ollama` · `list the ollama` · `view llm` · `open llm` — Ollama Ready / Offline, including the configured model name and endpoint (menu-bar ✕ · AI Chat glance; circuit). Plural `which models` stays a model list, not this chip. `set url` stays a config change.\n\
• `/redmine` · `view redmine` · `see redmine` · `show me the redmine` · `open redmine` · `list the redmine` — Redmine Ready / Not set (Agent Ops health; URL + key; no live probe)\n\
• `/brave` · `view brave` · `see brave` · `show me the brave` · `open brave` · `list the brave` · `view brave search` · `open brave search` — Brave Search Ready / Not set (API key; no live probe)\n\
• `/perplexity key` · `view perplexity key` · `see perplexity key` · `show me the perplexity key` · `open perplexity key` · `list the perplexity key` — Perplexity Ready / Not set (API key; no live probe; does not steal `/perplexity` last-search)\n\
• `/mastodon` · `view mastodon` · `see mastodon` · `show me the mastodon` · `open mastodon` · `list the mastodon` — Mastodon Ready / Not set (instance URL + token; Settings or .config.env; no live probe)\n\
• `/mcp` · `view mcp` · `see mcp` · `show me the mcp` · `open mcp` · `list the mcp` · `view mcp server` · `open mcp server` — MCP Ready / Not set (MCP_SERVER_URL or MCP_SERVER_STDIO; Settings or .config.env; no live probe)\n\
• `/cursor` · `/cursor-agent` · `view cursor` · `see cursor` · `show me the cursor` · `open cursor` · `list the cursor` · `view cursor agent` · `open cursor-agent` — Cursor agent Ready / Not set (`cursor-agent` on PATH or Settings path; no CLI probe)\n\
• `/browser` · `/cdp` · `view browser` · `see browser` · `show me the browser` · `open browser` · `list the browser` · `view cdp` · `see cdp` · `show me the cdp` · `open cdp` · `list the cdp` — Browser / CDP Ready / Warm tabs·focus·title·page host·up·idle·pid (OpenClaw startedAt uptime + last-used idle + RunningChrome.pid when known + focused tab title when not blank/New Tab + focused tab host when not blank) / tracked N · N sess (when >1 session keys) · oldest (session-reset close queue + OpenClaw per-session map + trackedAt age) / owner (ActiveBrowserSessionGuard) / last fail (OpenClaw detectError leftover when last CDP probe failed; Ready/Busy only) / Busy / Off / Not set (Chromium path + port; cached session-tab glance; no `/json/version` probe)\n\
• `/judge` · `view judge` · `see judge` · `show me the judge` · `open judge` · `list the judge` — Judge Ready / Off (Settings Product · agentJudgeEnabled · failure-only; config only, no judge run)\n\
• `/ai` · `/ai-agent` · `view ai` · `see ai` · `show me the ai` · `open ai` · `list the ai` · `view ai agent` · `open ai agent` — AI On / Off (Settings Product · aiAgentEnabled; config only, no toggle; does not steal `/agents`)\n\
• `/compact` · `/menu-bar` · `/cpu-window` · `view compact` · `see compact` · `show me the compact` · `open compact` · `list the compact` · `view menu bar` · `open menu-bar` · `view cpu window` · `open cpu-window` — Compact Menu bar / CPU window On/Off (menuBarCompact · cpuWindowCompact; config only; does not steal compaction)\n\
• `/downloads` · `/organizer` · `view downloads` · `see downloads` · `show me the downloads` · `open downloads` · `list the downloads` · `view organizer` · `see organizer` · `show me the organizer` · `open organizer` · `list the organizer` — Downloads organizer On/Off (Settings Product · interval · dry-run · path · last run; config only; does not steal `/disk` or BROWSER_DOWNLOAD)\n\
• `/ori` · `/mnemos` · `view ori` · `see ori` · `show me the ori` · `open ori` · `list the ori` · `view mnemos` · `see mnemos` · `show me the mnemos` · `open mnemos` · `list the mnemos` — Ori Mnemos lifecycle Ready / Off / Partial (Settings Product · ORI_VAULT · orient · prefetch · capture; config only; does not steal MCP `ori_*` / MEMORY_APPEND / scrub / vault path·size·age)\n\
• `/ori-vault-size` · `/mnemos-vault-size` · `/vault-size` · `ori vault size` · `how big is ori vault` · `mnemos vault size` · `view ori vault size` · `open ori vault size` — Ori vault folder size on disk (recursive file bytes; no list/MCP; does not steal `ori vault path` / `/ori` Ready)\n\
• `/ori-vault-path` · `/vault-path` · `ori vault path` · `where is ori vault` · `ORI_VAULT path` · `view ori vault path` — Ori vault root path (config/env only; `ori vault size` for on-disk bytes; no list/MCP; does not steal `/ori` Ready)\n\
• `/ori-vault-age` · `/vault-age` · `ori vault age` · `how old is ori vault` · `view ori vault age` — Ori vault newest write age (mtime; no list/MCP; does not steal path / size / `/ori` Ready)\n\
• `/having_fun` · `/fun` · `/idle` · `view having fun` · `see having fun` · `show me the having fun` · `open having fun` · `list the having fun` · `view fun` · `open fun` · `view idle` · `see idle` · `show me the idle` · `open idle` · `list the idle` · `view idle thoughts` · `open idle thoughts` — Having fun / idle thoughts On/Off (Settings Product · channel count · idle · reply delays; config only; does not steal send/post)\n\
• `/voice` · `/stt` · `view voice` · `see voice` · `show me the voice` · `open voice` · `list the voice` · `view stt` · `see stt` · `show me the stt` · `open stt` · `list the stt` · `view speech` · `open speech to text` — Discord voice STT Ready / Off / Partial / Not set (Settings Product · model · ffmpeg · Ollama; config only; does not steal transcribe)\n\
• `/telegram` · `/slack` · `/signal` · `/alerts` · `view telegram` · `see telegram` · `show me the telegram` · `open telegram` · `list the telegram` · `view slack` · `see slack` · `show me the slack` · `open slack` · `list the slack` · `view signal` · `see signal` · `show me the signal` · `open signal` · `list the signal` · `view alerts` · `see alerts` · `show me the alerts` · `open alerts` · `list the alerts` — alert channel Ready / Not set (Keychain + registry; config only; no live send)\n\
• `/insights` · `/insights 7` · `view insights` · `see insights` · `show me the insights` · `open insights` · `list the insights` — runs.jsonl report (+ optional day window; exact open only — not insights on …)\n\
• `/failed` · `/failed 7` · `view failed` · `see failed` · `show me the failed` · `open failed` · `list the failed` — recent failed turns from runs.jsonl (exact open only — not why-did / ticket)\n\
• `/slow` · `/slow 7` · `view slow` · `see slow` · `show me the slow` · `open slow` · `list the slow` — recent slow turns (≥{slow_ms} ms wall time; exact open only — not why-is / monitor)\n\
• `/instant` · `/lite` · `/direct` · `/instant 7` · `view instant` · `see instant` · `open instant` · `list the instant` · `view lite` · `open lite` · `view direct` · `open direct` — recent instant-, lite-, or direct-lane turns (exact open only — not make-it)\n\
• `/agents` · `/agents on` · `/agents off` · `view agents` · `see agents` · `show me the agents` · `open agents` · `list the agents` — Agent Ops On/Off list (Empty roster when empty)\n\
• `/skills` · `view skills` · `see skills` · `show me the skills` · `open skills` · `list the skills` — installed skills catalog (Hermes skills_list; no SKILL: run)\n\
• `/tasks` · `/tasks all` · `view tasks` · `see tasks` · `show me the tasks` · `open tasks` · `list the tasks` — Active (open·WIP) or All task files under `~/.mac-stats/task/`\n\
• `/plugins` · `/plugins on` · `/plugins off` · `view plugins` · `see plugins` · `show me the plugins` · `open plugins` · `list the plugins` — registered script plugins On/Off list (no script run)\n\
• `/sessions` · `/sessions live` · `/sessions files` · `view sessions` · `see sessions` · `show me the sessions` · `open sessions` · `list the sessions` — Agent Ops Live/Files list (Quiet desk when empty; idle N = past 30m compaction threshold)\n\
• `/knowledge` · `/knowledge discord` · `/knowledge core` · `view knowledge` · `see knowledge` · `show me the knowledge` · `open knowledge` · `list the knowledge` — Agent Ops Knowledge list\n\
• `/schedules` · `/schedules jobs` · `/schedules deliveries` · `/cron list` · `view schedules` · `see schedules` · `show me the schedules` · `open schedules` · `list the schedules` — Agent Ops Jobs/Deliveries list (Quiet board / Empty tray when empty)\n\
• `/monitors` · `/monitors up` · `/monitors down` · `/monitors slow` · `view monitors` · `see monitors` · `show me the monitors` · `open monitors` · `list the monitors` — External / Monitors list (Nothing watching yet when empty)\n\
• `/disk` · `/disk on` · `/disk off` · `/disk reclaim` · `/disk big` · `/disk clean` · `view disk` · `see disk` · `show me the disk cleanup` · `open disk` · `list the disk cleanup` — Disk Cleanup list (Nothing to tidy yet / Nothing to reclaim yet when empty)\n\
• `/logs` · `/logs error` · `/logs warn` · `review logs` · `check logs` · `view logs` · `see logs` · `show me the logs` · `open logs` — Debug Log Error/Warn list\n\
• `/logstream` · `/streamlog` · `/followlog` · `stream the debug log` · `follow the debug log` · `tail -f debug.log` — SoftDisabled live debug-log follow (no LLM; returns `/logs` snapshot + tip; bare `stream` / `follow` stay with the agent; `/logs` stays the snapshot; RUN_CMD `tail -f` is rejected the same way)\n\
• `how many log errors` · `log warn count` · `count the errors` · `number of warnings` — Debug Log error/warn counts (tail; inventory count asks only — no line dump; `delete these errors` / `clear the log` / `export warnings` stay with the agent)\n\
• `log file size` · `how big is the log` — Debug Log file size on disk (stat only)\n\
• `where is the log` · `log file path` — Debug Log path on disk (config only)\n\
• `log age` · `how old is the log` — Debug Log last write age (mtime; stat only)\n\
• `where is config` · `config path` · `mac-stats home` — config.json + data home paths (config only; `config size` / `config age` for bytes / mtime)\n\
• `config size` · `config.json size` · `how big is config` — config.json file size on disk (stat only; no dump; does not steal `config path` / `config age` / `.config.env`)\n\
• `config age` · `config.json age` · `how old is config` · `when was config updated` — config.json last write age (mtime; no dump; does not steal `config path` / `config size` / `.config.env`)\n\
• `config.env size` · `.config.env size` · `how big is .config.env` · `secrets env size` — `.config.env` file size on disk (stat only; no key dump; does not steal `config.env path` / `config.env age` / `config size`)\n\
• `config.env age` · `.config.env age` · `how old is .config.env` · `when was config.env updated` — `.config.env` last write age (mtime; no key dump; does not steal `config.env path` / `config.env size` / `config age`)\n\
• `config.env path` · `where is .config.env` · `config env path` — `~/.mac-stats/.config.env` path only (no key dump; `config.env size` / `config.env age` for bytes / mtime)\n\
• `improvements path` · `where is the improvements folder` · `autoresearch path` — `~/.mac-stats/improvements/` path only (no list; does not steal overnight improvements asks; `improvements size` / `improvements age` for bytes / mtime)\n\
• `improvements size` · `how big is the improvements folder` · `improvements dir size` — improvements folder size on disk (recursive file bytes; no list dump; does not steal `improvements path` / `improvements age`)\n\
• `improvements age` · `how old is the improvements folder` · `improvements dir age` · `when was improvements updated` — improvements folder last write age (newest file mtime; no list dump; does not steal `improvements path` / size / `results.tsv age` / overnight content)\n\
• `results.tsv path` · `where is results.tsv` · `autoresearch results path` · `ratchet results path` — `~/.mac-stats/improvements/autoresearch/results.tsv` path only (no dump; does not steal `improvements path` / `loop backlog path`)\n\
• `/keeps` · `keeps tonight` · `keep count` · `how many keeps` · `count the keeps` · `number of keeps` · `discard count` · `count the discards` · `discards tonight` · `ratchet summary` · `view keeps` · `see keeps` · `show me the keeps` · `open keeps` · `list the keeps` — keep/discard counts from results.tsv (tonight since 20:00 + all-time; inventory count asks only — no row dump; `delete these keeps` / `clear the discards` / `export keeps` stay with the agent; not path/size/age / morning surprise)\n\
• `/longest-streak` · `longest streak` · `best streak` · `record streak` · `view longest streak` / `open longest streak` — longest keep/discard streak from results.tsv (all-time + tonight since 20:00 only — no row dump; not current streak / counts / rate / last-row / recent list / path/size/age / morning surprise)\n\
• `/keep-streak` · `keep streak` · `current streak` · `ratchet streak` · `view keep streak` / `open keep streak` — consecutive keep/discard streak from results.tsv (current + tonight since 20:00 only — no row dump; not counts / rate / last-row / recent list / path/size/age / morning surprise)\n\
• `/keep-rate` · `keep rate` · `hit rate` · `ratchet hit rate` · `keep percentage` · `view keep rate` / `open keep rate` — keep/discard hit rate from results.tsv (tonight + all-time percentages only — no row dump; not counts / last-row / recent list / path/size/age / morning surprise)\n\
• `/recent-keeps` · `recent keeps` · `list recent keeps` · `tonight keep list` · `/recent-discards` · `recent discards` — short tonight keep/discard list from results.tsv (newest first; capped at 5; not counts / last-row / path/size/age / morning surprise)\n\
• `/last-keep` · `last keep` · `latest keep` · `what was the last keep` · `view last keep` · `/last-discard` · `last discard` · `latest discard` · `what was the last discard` — newest keep or discard row from results.tsv (one description only — no full dump; not counts / path/size/age / morning surprise)\n\
• `/first-keep` · `first keep` · `first keep tonight` · `earliest keep` · `what was the first keep` · `view first keep` / `open first keep` · `/first-discard` · `first discard tonight` — earliest keep or discard row tonight since 20:00 (one description only — no full dump; not `/last-keep` / `/since-keep` / `/keep-pace` / `/keep-median` / recent / counts / rate / streak / path/size/age / morning surprise)\n\
• `/keep-p{{N}}` · `keep p{{N}}` · `p{{N}} keep gap` · `{{N}}th percentile keep gap` · `p{{N}} gap between keeps` · `view keep p{{N}}` / `open keep p{{N}}` · `/discard-p{{N}}` · `discard p{{N}}` · `p{{N}} discard gap` — nearest-rank p{{N}} (1–99) gap between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; one parameterized Instant lane; digit-safe; percentile only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-range` / `/keep-iqr` / `/keep-std` / `/keep-mad` / `/keep-cv` / `/keep-skew` / `/keep-kurtosis` / `/keep-entropy` / `/keep-mode` / `/keep-gini` / `/keep-histogram` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-histogram` · `keep histogram` · `gap histogram` · `keep gap histogram` · `histogram keep gap` · `view keep histogram` / `open keep histogram` · `/discard-histogram` · `discard histogram` · `discard gap histogram` — minute-bucket histogram (<5m · 5–10m · 10–20m · 20–30m · 30–60m · ≥60m) of gaps between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; histogram only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-range` / `/keep-p90` / `/keep-iqr` / `/keep-std` / `/keep-mad` / `/keep-cv` / `/keep-skew` / `/keep-kurtosis` / `/keep-entropy` / `/keep-mode` / `/keep-gini` / `/keep-histogram` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-gini` · `keep gini` · `gini keep gap` · `gini coefficient keep gap` · `gini gap between keeps` · `view keep gini` / `open keep gini` · `/discard-gini` · `discard gini` · `gini discard gap` — Gini coefficient (0–1) of gap lengths between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; Gini only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-range` / `/keep-p90` / `/keep-iqr` / `/keep-std` / `/keep-mad` / `/keep-cv` / `/keep-skew` / `/keep-kurtosis` / `/keep-entropy` / `/keep-mode` / `/keep-histogram` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-mode` · `keep mode` · `mode keep gap` · `modal keep gap` · `mode gap between keeps` · `view keep mode` / `open keep mode` · `/discard-mode` · `discard mode` · `mode discard gap` — modal (most frequent minute-bucketed) gap between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; mode only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-range` / `/keep-p90` / `/keep-iqr` / `/keep-std` / `/keep-mad` / `/keep-cv` / `/keep-skew` / `/keep-kurtosis` / `/keep-entropy` / `/keep-gini` / `/keep-histogram` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-entropy` · `keep entropy` · `entropy keep gap` · `shannon entropy keep gap` · `entropy gap between keeps` · `view keep entropy` / `open keep entropy` · `/discard-entropy` · `discard entropy` · `entropy discard gap` — Shannon entropy (bits) of minute-bucketed gaps between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; entropy only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-range` / `/keep-p90` / `/keep-iqr` / `/keep-std` / `/keep-mad` / `/keep-cv` / `/keep-skew` / `/keep-kurtosis` / `/keep-mode` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-kurtosis` · `keep kurtosis` · `kurtosis keep gap` · `excess kurtosis keep gap` · `kurtosis gap between keeps` · `view keep kurtosis` / `open keep kurtosis` · `/discard-kurtosis` · `discard kurtosis` · `kurtosis discard gap` — excess kurtosis (Fisher G2) gap between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; kurtosis only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-range` / `/keep-p90` / `/keep-iqr` / `/keep-std` / `/keep-mad` / `/keep-cv` / `/keep-skew` / `/keep-entropy` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-skew` · `keep skew` · `skew keep gap` · `skewness keep gap` · `skew gap between keeps` · `view keep skew` / `open keep skew` · `/discard-skew` · `discard skew` · `skew discard gap` — skewness (Fisher–Pearson G1) gap between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; skew only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-range` / `/keep-p90` / `/keep-iqr` / `/keep-std` / `/keep-mad` / `/keep-cv` / `/keep-kurtosis` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-cv` · `keep cv` · `cv keep gap` · `coefficient of variation keep gap` · `cv gap between keeps` · `view keep cv` / `open keep cv` · `/discard-cv` · `discard cv` · `cv discard gap` — CV (coefficient of variation = std/mean %) gap between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; CV only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-range` / `/keep-p90` / `/keep-iqr` / `/keep-std` / `/keep-mad` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-mad` · `keep mad` · `mad keep gap` · `median absolute deviation keep gap` · `mad gap between keeps` · `view keep mad` / `open keep mad` · `/discard-mad` · `discard mad` · `mad discard gap` — MAD (median absolute deviation) gap between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; MAD only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-range` / `/keep-p90` / `/keep-iqr` / `/keep-std` / `/keep-cv` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-std` · `keep std` · `std keep gap` · `standard deviation keep gap` · `std gap between keeps` · `view keep std` / `open keep std` · `/discard-std` · `discard std` · `std discard gap` — sample std gap between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; std only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-range` / `/keep-p90` / `/keep-iqr` / `/keep-mad` / `/keep-cv` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-iqr` · `keep iqr` · `iqr keep gap` · `interquartile keep gap` · `iqr gap between keeps` · `view keep iqr` / `open keep iqr` · `/discard-iqr` · `discard iqr` · `iqr discard gap` — IQR (Q3−Q1) gap between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; IQR only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-range` / `/keep-p90` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-range` · `keep range` · `keep gap range` · `min max keep gap` · `shortest and longest keep gap` · `view keep range` / `open keep range` · `/discard-range` · `discard range` · `discard gap range` — min–max gap between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; range only — no row dump; not `/keep-pace` / `/keep-median` / `/keep-p90` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-median` · `keep median` · `median keep gap` · `median gap between keeps` · `median time between keeps` · `view keep median` / `open keep median` · `/discard-median` · `discard median` · `median discard gap` — median gap between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; median only — no row dump; not `/keep-pace` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/keep-pace` · `keep pace` · `keep gap` · `time between keeps` · `average keep gap` · `average time between keeps` · `view keep pace` / `open keep pace` · `/discard-pace` · `discard pace` · `time between discards` — average gap between consecutive keep or discard rows from results.tsv (tonight since 20:00 + all-time; pace only — no row dump; not `/keep-median` / `/first-keep` / `/last-keep` / `/since-keep` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `/since-keep` · `since last keep` · `time since last keep` · `how long since last keep` · `how long ago was the last keep` · `view since keep` / `open since keep` · `/since-discard` · `since last discard` — age since newest keep or discard row (age only — no description dump; not `/last-keep` / `/first-keep` / `/keep-pace` / `/keep-median` / counts / rate / streak / recent / path/size/age / morning surprise)\n\
• `results.tsv size` · `how big is results.tsv` · `results file size` — results.tsv size on disk (stat only; no dump)\n\
• `results.tsv age` · `how old is results.tsv` · `when was results.tsv updated` — results.tsv last write age (mtime; no dump)\n\
• `loop backlog path` · `where is loop_backlog.md` · `harness tick log path` — `~/.mac-stats/improvements/loop_backlog.md` path only (no dump; does not steal `improvements path` / `results.tsv path`; `loop backlog size` for bytes · `loop backlog age` for mtime)\n\
• `loop backlog size` · `how big is loop_backlog.md` · `harness tick log size` — loop_backlog.md size on disk (stat only; no dump; does not steal `loop backlog path` / age / `improvements size` / `results.tsv size`)\n\
• `loop backlog age` · `how old is loop_backlog.md` · `harness tick log age` · `when was loop backlog updated` — loop_backlog.md last write age (mtime; no dump; does not steal path / size / `improvements age` / `results.tsv age`)\n\
• `sibling harness path` · `where is sibling_harness.md` · `openclaw hermes scan path` — `~/.mac-stats/improvements/sibling_harness.md` path only (no dump; does not steal `improvements path` / `loop backlog path` / standing backlog; `sibling harness size` for bytes · `sibling harness age` for mtime)\n\
• `sibling harness size` · `how big is sibling_harness.md` · `openclaw hermes scan size` · `overnight sibling harness size` — sibling_harness.md size on disk (stat only; no dump; does not steal `sibling harness path` / age / `improvements size` / `loop backlog size` / standing backlog)\n\
• `sibling harness age` · `how old is sibling_harness.md` · `openclaw hermes scan age` · `when was sibling harness updated` · `overnight sibling harness age` — sibling_harness.md last write age (mtime; no dump; does not steal path / size / `improvements age` / `loop backlog age` / standing backlog)\n\
• `standing backlog path` · `where is standing_backlog.md` · `overnight standing backlog path` · `track b backlog path` — `~/.mac-stats/improvements/standing_backlog.md` path only (no dump; does not steal `improvements path` / `loop backlog path` / `sibling harness path`; `standing backlog size` for bytes · `standing backlog age` for mtime)\n\
• `standing backlog size` · `how big is standing_backlog.md` · `overnight standing backlog size` · `track b backlog size` — standing_backlog.md size on disk (stat only; no dump; does not steal `standing backlog path` / age / `improvements size` / `loop backlog size` / `sibling harness size`)\n\
• `standing backlog age` · `how old is standing_backlog.md` · `overnight standing backlog age` · `when was standing backlog updated` · `track b backlog age` — standing_backlog.md last write age (mtime; no dump; does not steal path / size / `improvements age` / `loop backlog age` / `sibling harness age`)\n\
• `morning surprise path` · `where is morning_surprise.md` · `where is the morning surprise` · `overnight morning surprise path` — today's `morning_surprise_YYYY-MM-DD.md` path only (no dump; does not steal `improvements path` / standing / sibling / loop; `morning surprise size` for bytes · `morning surprise age` for mtime; ask *morning surprise?* for highlights)\n\
• `morning surprise size` · `how big is morning_surprise.md` · `overnight morning surprise size` · `today's morning surprise size` — today's morning surprise note size on disk (stat only; no dump; does not steal path / age / `improvements size` / standing / sibling / loop)\n\
• `morning surprise age` · `how old is morning_surprise.md` · `overnight morning surprise age` · `when was morning surprise updated` · `today's morning surprise age` — today's morning surprise note last write age (mtime; no dump; does not steal path / size / `improvements age` / standing / sibling / loop)\n\
• `overnight agent log path` · `where is overnight_agent.log` · `overnight_agent.log path` · `harness agent log path` — `~/.mac-stats/improvements/overnight_agent.log` path only (no dump/tail; does not steal `debug.log path` / morning surprise / improvements / loop / sibling / standing; `overnight agent log size` for bytes · `overnight agent log age` for mtime)\n\
• `overnight agent log size` · `how big is overnight_agent.log` · `overnight_agent.log size` · `harness agent log size` — overnight_agent.log size on disk (stat only; no dump/tail; does not steal path / age / `debug.log size` / morning surprise / improvements / loop / sibling / standing)\n\
• `overnight agent log age` · `how old is overnight_agent.log` · `overnight_agent.log age` · `harness agent log age` · `when was overnight agent log updated` — overnight_agent.log last write age (mtime; no dump/tail; does not steal path / size / `debug.log age` / morning surprise / improvements / loop / sibling / standing)\n\
• `harness loop stdout path` · `where is overnight_harness_loop.stdout.log` · `overnight_harness_loop.stdout.log path` · `harness stdout path` — `~/.mac-stats/improvements/overnight_harness_loop.stdout.log` path only (no dump/tail; does not steal overnight_agent.log / stderr / `debug.log path` / morning surprise / improvements / loop backlog / sibling / standing; `harness loop stdout size` for bytes · `harness loop stdout age` for mtime)\n\
• `harness loop stdout size` · `how big is overnight_harness_loop.stdout.log` · `overnight_harness_loop.stdout.log size` · `harness stdout size` — overnight_harness_loop.stdout.log size on disk (stat only; no dump/tail; does not steal path / age / overnight_agent.log / stderr / `debug.log size` / morning surprise / improvements / loop backlog / sibling / standing)\n\
• `harness loop stdout age` · `how old is overnight_harness_loop.stdout.log` · `overnight_harness_loop.stdout.log age` · `harness stdout age` · `when was harness loop stdout updated` — overnight_harness_loop.stdout.log last write age (mtime; no dump/tail; does not steal path / size / overnight_agent.log / stderr / `debug.log age` / morning surprise / improvements / loop backlog / sibling / standing)\n\
• `harness loop stderr path` · `where is overnight_harness_loop.stderr.log` · `overnight_harness_loop.stderr.log path` · `harness stderr path` — `~/.mac-stats/improvements/overnight_harness_loop.stderr.log` path only (no dump/tail; does not steal overnight_agent.log / stdout / `debug.log path` / morning surprise / improvements / loop backlog / sibling / standing; `harness loop stderr size` for bytes · `harness loop stderr age` for mtime)\n\
• `launchd stderr path` · `where is launchd.stderr.log` · `launchd.stderr.log path` · `mac-stats launchd stderr path` — `~/.mac-stats/launchd.stderr.log` path only (no dump/tail; does not steal harness loop stderr / LaunchAgent plist / `debug.log path` / morning surprise / improvements / loop backlog / sibling / standing; `launchd stderr size` / `launchd stderr age` for bytes / mtime)\n\
• `launchd stderr size` · `how big is launchd.stderr.log` · `launchd.stderr.log size` · `mac-stats launchd stderr size` — `~/.mac-stats/launchd.stderr.log` size on disk (stat only; no dump/tail; does not steal path / age / harness loop stderr / LaunchAgent plist / `debug.log size` / morning surprise / improvements / loop backlog / sibling / standing)\n\
• `launchd stderr age` · `how old is launchd.stderr.log` · `launchd.stderr.log age` · `mac-stats launchd stderr age` · `when was launchd stderr updated` — `~/.mac-stats/launchd.stderr.log` last write age (mtime; no dump/tail; does not steal path / size / harness loop stderr / LaunchAgent plist / `debug.log age` / morning surprise / improvements / loop backlog / sibling / standing)\n\
• `launchd stdout path` · `where is launchd.stdout.log` · `launchd.stdout.log path` · `mac-stats launchd stdout path` — `~/.mac-stats/launchd.stdout.log` path only (no dump/tail; does not steal harness loop stdout / launchd stderr / LaunchAgent plist / `debug.log path` / morning surprise / improvements / loop backlog / sibling / standing; `launchd stdout size` / `launchd stdout age` for bytes / mtime)\n\
• `launchd stdout size` · `how big is launchd.stdout.log` · `launchd.stdout.log size` · `mac-stats launchd stdout size` — `~/.mac-stats/launchd.stdout.log` size on disk (stat only; no dump/tail; does not steal path / age / harness loop stdout / launchd stderr / LaunchAgent plist / `debug.log size` / morning surprise / improvements / loop backlog / sibling / standing)\n\
• `launchd stdout age` · `how old is launchd.stdout.log` · `launchd.stdout.log age` · `mac-stats launchd stdout age` · `when was launchd stdout updated` — `~/.mac-stats/launchd.stdout.log` last write age (mtime; no dump/tail; does not steal path / size / harness loop stdout / launchd stderr / LaunchAgent plist / `debug.log age` / morning surprise / improvements / loop backlog / sibling / standing)\n\
• `harness loop stderr size` · `how big is overnight_harness_loop.stderr.log` · `overnight_harness_loop.stderr.log size` · `harness stderr size` — overnight_harness_loop.stderr.log size on disk (stat only; no dump/tail; does not steal path / age / overnight_agent.log / stdout / `debug.log size` / morning surprise / improvements / loop backlog / sibling / standing)\n\
• `harness loop stderr age` · `how old is overnight_harness_loop.stderr.log` · `overnight_harness_loop.stderr.log age` · `harness stderr age` · `when was harness loop stderr updated` — overnight_harness_loop.stderr.log last write age (mtime; no dump/tail; does not steal path / size / overnight_agent.log / stdout / `debug.log age` / morning surprise / improvements / loop backlog / sibling / standing)\n\
• `credential accounts size` · `credential_accounts.json size` · `how big is credential accounts` · `keychain accounts size` — credential_accounts.json file size on disk (stat only; no dump; does not steal `credential accounts path` / `credential accounts age` / browser credentials)\n\
• `credential accounts age` · `credential_accounts.json age` · `how old is credential accounts` · `when was credential accounts updated` — credential_accounts.json last write age (mtime; no dump; does not steal `credential accounts path` / `credential accounts size` / browser credentials)\n\
• `credential accounts path` · `where is credential_accounts.json` · `keychain accounts path` — Keychain account-name list file (config only; no list/dump; `credential accounts size` / `credential accounts age` for bytes / mtime; does not steal browser credentials)\n\
• `escalation size` · `escalation_patterns.md size` · `how big is escalation patterns` · `escalation patterns size` — escalation_patterns.md file size on disk (stat only; no dump; does not steal `escalation patterns path` / `escalation patterns age` / session-reset / cookie reject)\n\
• `escalation age` · `escalation_patterns.md age` · `how old is escalation patterns` · `when was escalation patterns updated` · `escalation patterns age` — escalation_patterns.md last write age (mtime; no dump; does not steal `escalation patterns path` / size / session-reset / cookie reject)\n\
• `escalation patterns path` · `where is escalation_patterns.md` · `escalation file path` — escalation phrases file (config only; no list/append; `escalation patterns size` / `escalation patterns age` for bytes / mtime; does not steal session-reset)\n\
• `session reset size` · `session_reset_phrases.md size` · `how big is session reset phrases` · `session reset phrases size` — session_reset_phrases.md file size on disk (stat only; no dump; does not steal `session reset phrases path` / `session reset phrases age` / escalation / cookie reject)\n\
• `session reset age` · `session_reset_phrases.md age` · `how old is session reset phrases` · `when was session reset phrases updated` · `session reset phrases age` — session_reset_phrases.md last write age (mtime; no dump; does not steal `session reset phrases path` / size / escalation / cookie reject)\n\
• `session reset phrases path` · `where is session_reset_phrases.md` · `reset phrases path` — session reset phrases file (config only; no list/clear; `session reset phrases size` / `session reset phrases age` for bytes / mtime; does not steal escalation)\n\
• `before reset transcript size` · `before-reset transcript size` · `how big is before reset transcript` · `last_session_before_reset.jsonl size` — before-reset transcript size on disk (stat only; no dump; does not steal `before reset transcript path` / `before reset transcript age` / before-compaction / session reset phrases)\n\
• `before reset transcript age` · `before-reset transcript age` · `how old is before reset transcript` · `when was before reset transcript updated` · `last_session_before_reset.jsonl age` — before-reset transcript last write age (mtime; no dump; does not steal `before reset transcript path` / size / before-compaction / session reset phrases)\n\
• `before reset transcript path` · `where is before reset transcript` · `last_session_before_reset.jsonl` — before-reset JSONL path (config/env only; no dump/hook; `before reset transcript size` / `before reset transcript age` for bytes / mtime; does not steal before-compaction)\n\
• `before compaction transcript size` · `before-compaction transcript size` · `how big is before compaction transcript` · `last_session_before_compaction.jsonl size` — before-compaction transcript size on disk (stat only; no dump; does not steal `before compaction transcript path` / `before compaction transcript age` / before-reset / session reset phrases)\n\
• `before compaction transcript age` · `before-compaction transcript age` · `how old is before compaction transcript` · `when was before compaction transcript updated` · `last_session_before_compaction.jsonl age` — before-compaction transcript last write age (mtime; no dump; does not steal `before compaction transcript path` / size / before-reset / session reset phrases)\n\
• `before compaction transcript path` · `where is before compaction transcript` · `last_session_before_compaction.jsonl` — before-compaction JSONL path (config/env only; no dump/hook; `before compaction transcript size` / `before compaction transcript age` for bytes / mtime; does not steal before-reset)\n\
• `cookie reject size` · `cookie_reject_patterns.md size` · `how big is cookie reject patterns` · `cookie reject patterns size` — cookie_reject_patterns.md file size on disk (stat only; no dump; does not steal `cookie reject patterns path` / `cookie reject patterns age` / session-reset / escalation)\n\
• `cookie reject age` · `cookie_reject_patterns.md age` · `how old is cookie reject patterns` · `when was cookie reject patterns updated` · `cookie reject patterns age` — cookie_reject_patterns.md last write age (mtime; no dump; does not steal `cookie reject patterns path` / size / session-reset / escalation)\n\
• `cookie reject patterns path` · `where is cookie_reject_patterns.md` · `cookie reject path` · `reject patterns path` — cookie reject patterns file (config only; no list/edit; `cookie reject patterns size` / `cookie reject patterns age` for bytes / mtime; does not steal browser cookies)\n\
• `organizer rules size` · `downloads-organizer-rules.md size` · `how big is downloads organizer rules` · `downloads organizer rules size` — downloads-organizer-rules.md file size on disk (stat only; no dump; does not steal `downloads organizer rules path` / `downloads organizer rules age` / organizer state / `/downloads`)\n\
• `organizer rules age` · `downloads-organizer-rules.md age` · `how old is downloads organizer rules` · `when was downloads organizer rules updated` · `downloads organizer rules age` — downloads-organizer-rules.md last write age (mtime; no dump; does not steal `downloads organizer rules path` / size / organizer state / `/downloads`)\n\
• `downloads organizer rules path` · `where is downloads-organizer-rules.md` · `organizer rules path` — Downloads organizer rules file (config only; no list/run; `downloads organizer rules size` / `downloads organizer rules age` for bytes / mtime; does not steal `/downloads`)\n\
• `organizer state size` · `downloads-organizer-state.json size` · `how big is downloads organizer state` · `downloads organizer state size` — downloads-organizer-state.json file size on disk (stat only; no dump; does not steal `downloads organizer state path` / `downloads organizer state age` / rules / `/downloads`)\n\
• `organizer state age` · `downloads-organizer-state.json age` · `how old is downloads organizer state` · `when was downloads organizer state updated` · `downloads organizer state age` — downloads-organizer-state.json last write age (mtime; no dump; does not steal `downloads organizer state path` / size / rules / `/downloads`)\n\
• `downloads organizer state path` · `where is downloads-organizer-state.json` · `organizer state path` — Downloads organizer state file (config only; no dump/run; `downloads organizer state size` / `downloads organizer state age` for bytes / mtime; does not steal `/downloads`)\n\
• `screenshot path` · `where are screenshots` · `screenshot folder` — BROWSER_SCREENSHOT save dir (config only; `screenshots size` / `screenshots age` for disk use / mtime)\n\
• `screenshots size` · `how big are screenshots` · `screenshots folder size` — screenshots folder size on disk (recursive file bytes; no list dump; does not steal `screenshot path` / `screenshots age` / take/list)\n\
• `screenshots age` · `how old are screenshots` · `screenshots folder age` · `when was screenshots updated` — screenshots folder last write age (newest file mtime; no list dump; does not steal `screenshot path` / size / take/list)\n\
• `runs path` · `where is runs.jsonl` · `runs file path` — runs.jsonl path (config only; no list/count)\n\
• `runs size` · `how big is runs.jsonl` · `runs file size` — runs.jsonl size on disk (stat only; no list/count)\n\
• `runs age` · `how old is runs.jsonl` · `when was runs updated` — runs.jsonl last write age (mtime; no list/count)\n\
• `task age` · `how old are tasks` · `task folder age` · `when was tasks updated` — task folder last write age (newest file mtime; no list dump; does not steal `task path` / size / `/tasks`)\n\
• `task size` · `how big are tasks` · `task folder size` — task folder size on disk (recursive file bytes; no list dump; does not steal `task path` / `task age` / `/tasks`)\n\
• `task path` · `where is the task folder` · `task directory` — `~/.mac-stats/task/` path (config only; no list/create; `task size` / `task age` for bytes / mtime)\n\
• `notes size` · `how big are notes` · `memory folder size` · `notes folder size` — notes folder size on disk (recursive file bytes; no list dump; does not steal `memory path` / `notes path` / `notes age` / scrub / bare `memory size` installed RAM)\n\
• `/ram-size` · `/ram-capacity` · `/memory-size` · `/total-ram` · `view ram size` · `see ram capacity` · `show me the ram size` · `open ram size` · `list memory capacity` · `memory size` · `how big is memory` · `how many gb of ram` · `ram capacity` — installed RAM plus used (no LLM; `how much ram` / bare `view ram` stay the % chip; notes size / `memory.md` size stay on disk; `why` stays with the agent)\n\
• `/chip` · `/chip-name` · `/processor` · `/cpu-name` · `/apple-chip` · `view chip` · `see processor` · `show me the chip` · `open chip` · `list cpu name` · `what chip is this` · `what processor` · `which chip` · `cpu name` — Apple chip name plus core count (no LLM; bare `/cpu` / `view cpu` / `what's the cpu` stay the CPU ring; `which model` stays Ollama; `why` and hot chips stay with the agent)\n\
• `/macos` · `/os` · `/os-version` · `/macos-version` · `/system-version` · `/sw-vers` · `/build` · `/build-version` · `view macos` · `see os version` · `show me the macos` · `open macos version` · `list system version` · `macos version` · `os version` · `system version` · `what macos` · `what os is this` — macOS ProductName · version · build (no LLM; bare `/version` / `view version` / `what version` stay app status; `why` stays with the agent)\n\
• `/hostname` · `/computer-name` · `/machine-name` · `/local-hostname` · `view hostname` · `see computer name` · `show me the hostname` · `open computer name` · `list machine name` · `hostname` · `computer name` · `what's my hostname` · `what computer name` — ComputerName · LocalHostName (no LLM; bare `host` / `view host` stay with the agent; monitor/website host questions stay with the agent; `why` stays with the agent)\n\
• `/mac-model` · `/hardware-model` · `/machine-model` · `/model-id` · `/hw-model` · `view mac model` · `see hardware model` · `show me the mac model` · `open machine model` · `list hardware model` · `mac model` · `what mac is this` · `what macbook` · `which mac` · `hardware model` — Mac marketing name · machine model (no LLM; bare `/model` / `which model` / `model name` stay Ollama; `/chip` stays Apple chip; `why` stays with the agent)\n\
• `/username` · `/whoami` · `/login-name` · `/account-name` · `view username` · `see login name` · `show me the username` · `open whoami` · `list login name` · `username` · `whoami` · `who am i` · `what's my username` · `login name` — login username (no LLM; bare `user` / `view user` stay with the agent; `user info` / `user-info.json` path·size·age stay the Discord map file; Guest Account stays `/guest` · `/guest-account`; `why` stays with the agent)\n\
• `/serial` · `/serial-number` · `/hw-serial` · `/hardware-serial` · `/device-serial` · `/sn` · `view serial` · `see serial number` · `show me the serial` · `open serial number` · `list serial` · `serial` · `serial number` · `what's my serial` · `what serial is this` — hardware serial number (no LLM; bare `sn` stays with the agent; `/mac-model` stays marketing name · machine model; `/chip` stays Apple chip; `why` stays with the agent)\n\
• `/timezone` · `/tz` · `/time-zone` · `/local-timezone` · `/local-tz` · `view timezone` · `see time zone` · `show me the timezone` · `open tz` · `list timezone` · `timezone` · `time zone` · `what's my timezone` · `what timezone am i in` — local timezone IANA · abbr · offset (no LLM; bare `/time` / `what time` / `view time` stay with the agent; `why` stays with the agent)\n\
• `/arch` · `/architecture` · `/uname-m` · `/machine-arch` · `/cpu-arch` · `/hw-arch` · `view arch` · `see architecture` · `show me the arch` · `open architecture` · `list arch` · `arch` · `architecture` · `cpu architecture` · `what architecture` · `what's my arch` — machine arch from `uname -m` (no LLM; bare `architect` / theme Architect stay out; `/chip` stays Apple chip; `why` stays with the agent)\n\
• `/locale` · `/lang` · `/language` · `/apple-locale` · `/system-locale` · `/system-language` · `view locale` · `see language` · `show me the locale` · `open language` · `list locale` · `locale` · `language` · `system language` · `what's my locale` · `what language is this` — system locale from AppleLocale / LANG (no LLM; bare `lang` stays with the agent; programming language / language model stay with the agent; `/tz` stays timezone; `why` stays with the agent)\n\
• `/kernel` · `/kernel-release` · `/kernel-version` · `/uname-r` · `/kern` · `view kernel` · `see kernel release` · `show me the kernel` · `open kernel` · `list kernel` · `kernel` · `kernel release` · `kernel version` · `what's my kernel` · `what kernel is this` — kernel release from `uname -r` (no LLM; bare `uname` / `/uname` stay with the agent; `/uname-m` / `/arch` stay machine arch; `/macos` stays ProductVersion; `why` stays with the agent)\n\
• `/cores` · `/ncpu` · `/cpu-count` · `/core-count` · `/cpu-cores` · `/logical-cpus` · `/hw-ncpu` · `view cores` · `see core count` · `show me the cores` · `open ncpu` · `list cpu cores` · `cores` · `core count` · `how many cores` · `what's the core count` — CPU core count from profiler / sysctl (no LLM; `/p-core` · `/e-core` stay cluster clocks; `/chip` stays Apple chip name; bare `core` / bare `/cpu` stay with the agent / CPU ring; `why` stays with the agent)\n\
• `/boot` · `/boot-time` · `/last-boot` · `/last-reboot` · `/reboot-time` · `view boot time` · `see last reboot` · `show me the boot time` · `open last boot` · `list boot time` · `boot time` · `last reboot` · `when did this mac boot` · `when was the last reboot` · `what's the boot time` — last boot wall-clock from uptime + local clock (no LLM; bare `/uptime` / `view uptime` / `what's the uptime` stay Mac Up duration; `/app-uptime` stays process uptime; `/boot-volume` · `/startup-disk` stay boot volume name; bare `boot` stays with the agent; `why` stays with the agent)\n\
• `/boot-volume` · `/boot-disk` · `/startup-disk` · `/startup-volume` · `/volume-name` · `/boot-volume-name` · `view boot volume` · `see startup disk` · `show me the boot volume` · `open startup disk` · `list boot disk` · `boot volume` · `startup disk` · `what's my startup disk` · `what's the boot volume` — boot volume / startup disk name from `diskutil info /` (Linux: findmnt/lsblk LABEL) (no LLM; bare `boot` / `volume` / `disk` stay with the agent; `/boot` stays boot time; `view disk` stays Disk Cleanup; `/ssd` · `/free` stay capacity · free; `why` stays with the agent)\n\
• `/filevault` · `/file-vault` · `/fv` · `/fv-status` · `/fde` · `/disk-encryption` · `/encryption-status` · `view filevault` · `see encryption` · `show me the filevault` · `open filevault status` · `list encryption` · `filevault status` · `is filevault on` · `what's my filevault` · `what's the filevault status` — FileVault full-disk encryption status from `fdesetup status` (no LLM; bare `filevault` / `fv` / `encryption` stay with the agent; `/boot-volume` stays volume name; `view disk` stays Disk Cleanup; `/ssd` · `/free` stay capacity · free; `why` stays with the agent)\n\
• `/sip` · `/sip-status` · `/csrutil` · `/csrutil-status` · `/system-integrity` · `/system-integrity-protection` · `/sip-protection` · `view sip` · `see system integrity` · `show me the sip` · `open sip status` · `list sip` · `sip status` · `is sip on` · `is sip enabled` · `what's my sip` · `what's the sip status` — System Integrity Protection status from `csrutil status` (no LLM; bare `sip` / `csrutil` stay with the agent; `/filevault` stays FileVault; `/gatekeeper` stays Gatekeeper; `why` stays with the agent)\n\
• `/gatekeeper` · `/gatekeeper-status` · `/gk` · `/gk-status` · `/spctl` · `/spctl-status` · `/assessments` · `/assessments-status` · `view gatekeeper` · `see gk` · `show me the gatekeeper` · `open gatekeeper status` · `list spctl` · `gatekeeper status` · `is gatekeeper on` · `is gatekeeper enabled` · `what's my gatekeeper` · `what's the gatekeeper status` — Gatekeeper assessment status from `spctl --status` (no LLM; bare `gatekeeper` / `spctl` stay with the agent; `/sip` stays SIP; `/filevault` stays FileVault; `/firewall` stays Application Firewall; `why` stays with the agent)\n\
• `/spotlight` · `/spotlight-status` · `/spotlight-state` · `/mdutil` · `/mdutil-status` · `/mdutil-state` · `/spotlight-index` · `/spotlight-indexing` · `/mac-spotlight` · `/mac-mdutil` · `/mac-spotlight-status` · `/mac-mdutil-status` · `view spotlight` · `see mdutil` · `show me the spotlight` · `open spotlight status` · `list spotlight indexing` · `spotlight status` · `is spotlight on` · `is spotlight enabled` · `what's my spotlight` · `what's the spotlight status` — Spotlight indexing from `mdutil -s /` (no LLM; bare `spotlight` / `mdutil` / `indexing` stay with the agent; `/timemachine` stays Time Machine; `/ssd` · `/free` stay capacity · free; `view disk` stays Disk Cleanup; `/gatekeeper` stays Gatekeeper; `/sip` stays SIP; `/filevault` stays FileVault; `why` stays with the agent)\n\
• `/firewall` · `/firewall-status` · `/fw` · `/fw-status` · `/afw` · `/afw-status` · `/app-firewall` · `/application-firewall` · `/socketfilterfw` · `view firewall` · `see application firewall` · `show me the firewall` · `open firewall status` · `list app firewall` · `firewall status` · `is firewall on` · `is firewall enabled` · `what's my firewall` · `what's the firewall status` — Application Firewall global state from `socketfilterfw --getglobalstate` (no LLM; bare `firewall` / `afw` stay with the agent; `/gatekeeper` stays Gatekeeper; `/sip` stays SIP; `/filevault` stays FileVault; `/stealth` stays stealth; `/firewall-logging` stays logging; `/allow-signed` stays allow-signed; `/block-all` stays block-all; `/listapps` stays listed apps; `why` stays with the agent)\n\
• `/stealth` · `/stealth-mode` · `/stealth-status` · `/firewall-stealth` · `/fw-stealth` · `/afw-stealth` · `/app-firewall-stealth` · `/application-firewall-stealth` · `/socketfilterfw-stealth` · `view stealth` · `see stealth mode` · `show me the stealth` · `open stealth status` · `list firewall stealth` · `stealth status` · `is stealth on` · `is stealth enabled` · `what's my stealth` · `what's the stealth mode` — Application Firewall stealth mode from `socketfilterfw --getstealthmode` (no LLM; bare `stealth` / `stealth mode` stay with the agent; `/firewall` stays global Firewall; `/firewall-logging` stays logging; `/allow-signed` stays allow-signed; `/block-all` stays block-all; `/gatekeeper` stays Gatekeeper; `/sip` stays SIP; `/filevault` stays FileVault; `why` stays with the agent)\n\
• `/firewall-logging` · `/firewalllogging` · `/firewall-logging-status` · `/firewall-log` · `/fw-logging` · `/fw-log` · `/afw-logging` · `/afw-log` · `/app-firewall-logging` · `/application-firewall-logging` · `/socketfilterfw-logging` · `/logging-mode` · `/logging-opt` · `/mac-firewall-logging` · `/mac-fw-logging` · `view firewall logging` · `see fw logging` · `show me the firewall logging` · `open logging mode` · `list firewall logging` · `firewall logging status` · `is firewall logging on` · `is firewall logging enabled` · `what's my firewall logging` · `what's the logging mode` — Application Firewall logging from `socketfilterfw --getloggingmode` (+ `--getloggingopt`) (no LLM; bare `logging` / `firewall logging` stay with the agent; `/firewall` stays global Firewall; `/stealth` stays stealth; `/allow-signed` stays allow-signed; `/block-all` stays block-all; `/logs` stays debug log; `/gatekeeper` stays Gatekeeper; `/sip` stays SIP; `/filevault` stays FileVault; `why` stays with the agent)\n\
• `/allow-signed` · `/allowsigned` · `/allow-signed-status` · `/allow-signed-apps` · `/allow-signed-software` · `/fw-allow-signed` · `/afw-allow-signed` · `/firewall-allow-signed` · `/app-firewall-allow-signed` · `/application-firewall-allow-signed` · `/socketfilterfw-allow-signed` · `/getallowsigned` · `/mac-allow-signed` · `/mac-fw-allow-signed` · `view allow signed` · `see allow signed apps` · `show me the allow signed` · `open fw allow signed` · `list allow signed` · `allow signed status` · `is allow signed on` · `is allow signed enabled` · `what's my allow signed` · `what's the allow signed status` — Application Firewall allow signed software from `socketfilterfw --getallowsigned` (no LLM; bare `allow signed` / `signed` / `signed software` / `signed apps` stay with the agent; `/firewall` stays global Firewall; `/stealth` stays stealth; `/firewall-logging` stays logging; `/block-all` stays block-all; `/gatekeeper` stays Gatekeeper; `/sip` stays SIP; `/filevault` stays FileVault; `why` stays with the agent)\n\
• `/block-all` · `/blockall` · `/block-all-status` · `/block-all-state` · `/block-all-incoming` · `/fw-block-all` · `/afw-block-all` · `/firewall-block-all` · `/app-firewall-block-all` · `/application-firewall-block-all` · `/socketfilterfw-block-all` · `/getblockall` · `/mac-block-all` · `/mac-fw-block-all` · `view block all` · `see fw block all` · `show me the block all` · `open fw block all` · `list block all` · `block all status` · `is block all on` · `is block all enabled` · `what's my block all` · `what's the block all status` — Application Firewall block all incoming from `socketfilterfw --getblockall` (no LLM; bare `block all` / `blockall` stay with the agent; `/firewall` stays global Firewall; `/stealth` stays stealth; `/firewall-logging` stays logging; `/allow-signed` stays allow-signed; `/listapps` stays listed apps; `/gatekeeper` stays Gatekeeper; `/sip` stays SIP; `/filevault` stays FileVault; `why` stays with the agent)\n\
• `/listapps` · `/list-apps` · `/firewall-apps` · `/firewall-listapps` · `/fw-apps` · `/afw-apps` · `/app-firewall-apps` · `/application-firewall-apps` · `/socketfilterfw-listapps` · `/mac-firewall-apps` · `/mac-fw-apps` · `/mac-listapps` · `view firewall apps` · `see fw apps` · `show me the firewall apps` · `open fw apps` · `list firewall apps` · `firewall apps status` · `what's my firewall apps` · `what's the firewall apps status` — Application Firewall listed apps from `socketfilterfw --listapps` (no LLM; bare `list apps` / `firewall apps` / `apps` stay with the agent; `/firewall` stays global Firewall; `/stealth` stays stealth; `/firewall-logging` stays logging; `/allow-signed` stays allow-signed; `/block-all` stays block-all; `list allow signed apps` stays allow-signed; `list app firewall` stays global Firewall; `/gatekeeper` stays Gatekeeper; `/sip` stays SIP; `/filevault` stays FileVault; `why` stays with the agent)\n\
• `/timemachine` · `/time-machine` · `/tm` · `/tm-status` · `/tmutil` · `/backup-status` · `/tm-backup` · `view time machine` · `see backup status` · `show me the time machine` · `open tm status` · `list time machine` · `time machine status` · `is time machine running` · `what's my time machine` · `what's the time machine status` — Time Machine session + destination from `tmutil status` / `destinationinfo` (no LLM; bare `backup` / `tm` / `time machine` stay with the agent; `view disk` stays Disk Cleanup; `/ssd` · `/free` stay capacity · free; `/boot-volume` stays startup disk; `why` stays with the agent)\n\
• `/remote-login` · `/remotelogin` · `/remote-login-status` · `/ssh` · `/sshd` · `/ssh-status` · `/sshd-status` · `/ssh-login` · `/remote-ssh` · `view remote login` · `see ssh status` · `show me the remote login` · `open ssh` · `list remote login` · `remote login status` · `is remote login on` · `is ssh enabled` · `what's my remote login` · `what's the remote login status` — Remote Login (SSH) from `systemsetup -getremotelogin` (no LLM; bare `ssh` / `sshd` / `remote login` stay with the agent; `/vpn` stays VPN; `/firewall` stays Firewall; `/timemachine` stays Time Machine; Screen Sharing stays `/screen-sharing`; `why` stays with the agent)\n\
• `/screen-sharing` · `/screensharing` · `/screen-sharing-status` · `/screen-share` · `/vnc` · `/vnc-status` · `/vnc-state` · `/mac-vnc` · `view screen sharing` · `see vnc status` · `show me the screen sharing` · `open vnc` · `list screen sharing` · `screen sharing status` · `is screen sharing on` · `is vnc enabled` · `what's my screen sharing` · `what's the screen sharing status` — Screen Sharing from `launchctl` print-disabled + daemon state (no LLM; bare `screen sharing` / `vnc` stay with the agent; `/remote-login` · `/ssh` stay Remote Login; `/screen` · `/screens` stay display resolution; File Sharing stays `/file-sharing`; `why` stays with the agent)\n\
• `/file-sharing` · `/filesharing` · `/file-sharing-status` · `/file-share` · `/smb` · `/smb-status` · `/smb-state` · `/smbd` · `/smbd-status` · `/mac-smb` · `view file sharing` · `see smb status` · `show me the file sharing` · `open smb` · `list file sharing` · `file sharing status` · `is file sharing on` · `is smb enabled` · `what's my file sharing` · `what's the file sharing status` — File Sharing (SMB) from `launchctl` print-disabled + daemon state (no LLM; bare `file sharing` / `smb` / `smbd` stay with the agent; `/screen-sharing` · `/vnc` stay Screen Sharing; `/remote-login` · `/ssh` stay Remote Login; `/filevault` stays FileVault; Printer Sharing stays `/printer-sharing`; SMB Guest stays `/smb-guest` · `/guest-access`; `why` stays with the agent)\n\
• `/printer-sharing` · `/printersharing` · `/printer-sharing-status` · `/printer-share` · `/share-printers` · `/cups-share` · `/cups-sharing` · `/mac-printer-sharing` · `view printer sharing` · `see share printers` · `show me the printer sharing` · `open cups share` · `list printer sharing` · `printer sharing status` · `is printer sharing on` · `is cups sharing enabled` · `what's my printer sharing` · `what's the printer sharing status` — Printer Sharing from `cupsctl` `_share_printers` (no LLM; bare `printer` / `printers` / `cups` stay with the agent; `/file-sharing` · `/smb` stay File Sharing; `/screen-sharing` · `/vnc` stay Screen Sharing; `/remote-login` · `/ssh` stay Remote Login; Remote Management stays `/remote-management` · `/ard`; `why` stays with the agent)\n\
• `/remote-management` · `/remotemanagement` · `/remote-management-status` · `/ard` · `/ard-status` · `/ard-state` · `/apple-remote-desktop` · `/mac-ard` · `/ard-agent` · `view remote management` · `see ard status` · `show me the remote management` · `open ard` · `list remote management` · `remote management status` · `is remote management on` · `is ard enabled` · `what's my remote management` · `what's the ard status` — Remote Management (ARD) from `RemoteManagement.launchd` + `ARDAgent` (no LLM; bare `ard` / `remote management` / `remote desktop` stay with the agent; `/screen-sharing` · `/vnc` stay Screen Sharing; `/remote-login` · `/ssh` stay Remote Login; `/file-sharing` · `/smb` stay File Sharing; `/printer-sharing` stays Printer Sharing; Content Caching stays `/content-caching` · `/asset-cache`; `why` stays with the agent)\n\
• `/content-caching` · `/contentcaching` · `/content-caching-status` · `/content-cache` · `/contentcache` · `/asset-cache` · `/assetcache` · `/asset-caching` · `/mac-content-caching` · `/mac-asset-cache` · `view content caching` · `see asset cache status` · `show me the content caching` · `open asset cache` · `list content caching` · `content caching status` · `is content caching on` · `is asset cache enabled` · `what's my content caching` · `what's the asset cache status` — Content Caching from `AssetCacheManagerUtil` / AssetCache prefs + `AssetCache` (no LLM; bare `caching` / `content caching` / `asset cache` stay with the agent; `/remote-management` · `/ard` stay Remote Management; `/file-sharing` · `/smb` stay File Sharing; `/printer-sharing` stays Printer Sharing; `/screen-sharing` · `/vnc` stay Screen Sharing; `/remote-login` · `/ssh` stay Remote Login; Internet Sharing stays `/internet-sharing` · `/ics`; `why` stays with the agent)\n\
• `/internet-sharing` · `/internetsharing` · `/internet-sharing-status` · `/internet-share` · `/network-sharing` · `/ics` · `/ics-status` · `/nat-sharing` · `/mac-internet-sharing` · `/mac-ics` · `view internet sharing` · `see ics status` · `show me the internet sharing` · `open ics` · `list internet sharing` · `internet sharing status` · `is internet sharing on` · `is ics enabled` · `what's my internet sharing` · `what's the ics status` — Internet Sharing from NAT plist `:NAT:Enabled` + `com.apple.NetworkSharing` (no LLM; bare `internet` / `nat` / `ics` / `internet sharing` stay with the agent; `/vpn` stays VPN; `/content-caching` · `/asset-cache` stay Content Caching; `/file-sharing` · `/smb` stay File Sharing; `/remote-management` · `/ard` stay Remote Management; `/ip` stays LAN; Bluetooth Sharing stays `/bluetooth-sharing` · `/bt-sharing`; `why` stays with the agent)\n\
• `/bluetooth-sharing` · `/bluetoothsharing` · `/bluetooth-sharing-status` · `/bluetooth-share` · `/bt-sharing` · `/bt-share` · `/bts` · `/bts-status` · `/obex` · `/obex-sharing` · `/file-exchange` · `/bluetooth-file-exchange` · `/mac-bluetooth-sharing` · `/mac-bt-sharing` · `view bluetooth sharing` · `see bts status` · `show me the bluetooth sharing` · `open bts` · `list bluetooth sharing` · `bluetooth sharing status` · `is bluetooth sharing on` · `is bts enabled` · `what's my bluetooth sharing` · `what's the bts status` — Bluetooth Sharing from Bluetooth prefs `FileTransferEnabledServer` + `BluetoothFileExchange` (no LLM; bare `bluetooth` / `bluetooth sharing` / `obex` / `bts` stay with the agent; `/internet-sharing` · `/ics` stay Internet Sharing; `/file-sharing` · `/smb` stay File Sharing; `/wifi` stays SSID; `/content-caching` · `/asset-cache` stay Content Caching; Media Sharing stays `/media-sharing` · `/home-sharing`; `why` stays with the agent)\n\
• `/media-sharing` · `/mediasharing` · `/media-sharing-status` · `/media-share` · `/home-sharing` · `/homesharing` · `/home-share` · `/itunes-sharing` · `/amp-sharing` · `/mac-media-sharing` · `/mac-home-sharing` · `view media sharing` · `see home sharing` · `show me the media sharing` · `open home sharing` · `list media sharing` · `media sharing status` · `is media sharing on` · `is home sharing enabled` · `what's my media sharing` · `what's the home sharing status` — Media Sharing from `com.apple.amp.mediasharingd` Home Sharing / Photos prefs (no LLM; bare `media` / `media sharing` / `home sharing` stay with the agent; `/bluetooth-sharing` · `/bts` stay Bluetooth Sharing; `/file-sharing` · `/smb` stay File Sharing; `/internet-sharing` · `/ics` stay Internet Sharing; `/wifi` stays SSID; Remote Apple Events stays `/remote-apple-events` · `/rae` · `/eppc`; `why` stays with the agent)\n\
• `/remote-apple-events` · `/remoteappleevents` · `/remote-apple-events-status` · `/remote-apple-event` · `/apple-events` · `/appleevents` · `/apple-events-status` · `/rae` · `/rae-status` · `/rae-state` · `/eppc` · `/eppc-status` · `/aeserver` · `/ae-server` · `/mac-rae` · `/mac-eppc` · `/mac-remote-apple-events` · `/mac-apple-events` · `view remote apple events` · `see rae status` · `show me the remote apple events` · `open eppc` · `list remote apple events` · `remote apple events status` · `is remote apple events on` · `is rae enabled` · `what's my remote apple events` · `what's the rae status` — Remote Apple Events from `systemsetup -getremoteappleevents` (no LLM; bare `apple events` / `remote apple events` / `eppc` / `rae` stay with the agent; `/remote-login` · `/ssh` stay Remote Login; `/remote-management` · `/ard` stay Remote Management; `/screen-sharing` · `/vnc` stay Screen Sharing; `/media-sharing` · `/home-sharing` stay Media Sharing; AirPlay Receiver stays `/airplay` · `/airplay-receiver`; `why` stays with the agent)\n\
• `/airplay` · `/airplay-status` · `/airplay-state` · `/airplay-receiver` · `/airplayreceiver` · `/airplay-receiver-status` · `/airplay-recv` · `/airplay-rx` · `/ap-receiver` · `/mac-airplay` · `/mac-airplay-receiver` · `view airplay` · `see airplay receiver` · `show me the airplay` · `open airplay receiver` · `list airplay` · `airplay status` · `is airplay on` · `is airplay receiver enabled` · `what's my airplay` · `what's the airplay receiver status` — AirPlay Receiver from Control Center host prefs `AirplayReceiverEnabled` / `AirplayReceiverAdvertising` + listen ports 5000/7000 (no LLM; bare `airplay` / `airplay receiver` stay with the agent; `/media-sharing` · `/home-sharing` stay Media Sharing; `/remote-apple-events` · `/rae` · `/eppc` stay Remote Apple Events; `/screen-sharing` · `/vnc` stay Screen Sharing; `/display` stays connected displays; DVD/CD Sharing stays `/dvd-sharing` · `/cd-sharing` · `/ods`; AirDrop stays `/airdrop` · `/air-drop`; `why` stays with the agent)\n\
• `/dvd-sharing` · `/dvdsharing` · `/dvd-sharing-status` · `/dvd-share` · `/cd-sharing` · `/cdsharing` · `/cd-share` · `/dvd-cd-sharing` · `/dvd-or-cd-sharing` · `/optical-sharing` · `/optical-disk-sharing` · `/ods` · `/ods-status` · `/ods-state` · `/odsagent` · `/ods-agent` · `/mac-dvd-sharing` · `/mac-cd-sharing` · `/mac-ods` · `/mac-optical-sharing` · `view dvd sharing` · `see cd sharing` · `show me the dvd sharing` · `open ods` · `list dvd sharing` · `dvd sharing status` · `is dvd sharing on` · `is cd sharing enabled` · `is ods enabled` · `what's my dvd sharing` · `what's the ods status` — DVD or CD Sharing from `com.apple.ODSAgent` launchd (no LLM; bare `dvd` / `cd` / `dvd sharing` / `cd sharing` / `ods` stay with the agent; `/media-sharing` · `/home-sharing` stay Media Sharing; `/airplay` · `/airplay-receiver` stay AirPlay Receiver; `/file-sharing` · `/smb` stay File Sharing; `/screen-sharing` · `/vnc` stay Screen Sharing; AirDrop stays `/airdrop` · `/air-drop`; `why` stays with the agent)\n\
• `/airdrop` · `/air-drop` · `/airdrop-status` · `/air-drop-status` · `/airdrop-state` · `/air-drop-state` · `/airdrop-mode` · `/air-drop-mode` · `/mac-airdrop` · `/mac-air-drop` · `view airdrop` · `see air drop` · `open airdrop` · `list airdrop` · `airdrop status` · `is airdrop on` · `is air drop enabled` · `what's my airdrop` · `what's the air drop status` — AirDrop from `com.apple.sharingd` DiscoverableMode (+ NetworkBrowser `DisableAirDrop`) (no LLM; bare `airdrop` / `air drop` stay with the agent; `/airplay` · `/airplay-receiver` stay AirPlay Receiver; `/bluetooth-sharing` · `/bts` stay Bluetooth Sharing; `/media-sharing` · `/home-sharing` stay Media Sharing; `/file-sharing` · `/smb` stay File Sharing; `/dvd-sharing` · `/ods` stay DVD/CD Sharing; Guest Account stays `/guest` · `/guest-account`; `why` stays with the agent)\n\
• `/guest` · `/guest-account` · `/guestaccount` · `/guest-status` · `/guest-account-status` · `/guest-state` · `/guest-account-state` · `/guest-user` · `/guestuser` · `/guest-login` · `/guestlogin` · `/mac-guest` · `/mac-guest-account` · `/mac-guest-user` · `view guest account` · `see guest user` · `show me the guest account status` · `open guest account` · `list guest account` · `guest account status` · `is guest account on` · `is guest enabled` · `what's my guest account` · `what's the guest account status` — Guest Account from loginwindow `GuestEnabled` (+ `sysadminctl -guestAccount status` fallback) (no LLM; bare `guest` / `guest account` / `guest user` stay with the agent; `/username` · `/whoami` stay login name; `/airdrop` · `/air-drop` stay AirDrop; Automatic Login stays `/autologin` · `/auto-login`; SMB Guest stays `/smb-guest` · `/guest-access`; `/filevault` stays FileVault; `/sip` stays SIP; `why` stays with the agent)\n\
• `/autologin` · `/auto-login` · `/automatic-login` · `/automaticlogin` · `/autologin-status` · `/auto-login-status` · `/automatic-login-status` · `/autologin-state` · `/auto-login-state` · `/automatic-login-state` · `/mac-autologin` · `/mac-auto-login` · `/mac-automatic-login` · `view automatic login` · `see auto login` · `show me the automatic login status` · `open automatic login` · `list automatic login` · `automatic login status` · `is automatic login on` · `is autologin enabled` · `what's my automatic login` · `what's the automatic login status` — Automatic Login from loginwindow `autoLoginUser` (+ `sysadminctl -autologin status`; FileVault reason when applicable) (no LLM; bare `autologin` / `auto login` / `automatic login` stay with the agent; `/guest` · `/guest-login` stay Guest Account; `/username` · `/whoami` stay login name; `/remote-login` · `/ssh` stay Remote Login; `/filevault` stays FileVault; Screen Lock stays `/screen-lock` · `/lock-screen`; `why` stays with the agent)\n\
• `/screen-lock` · `/screenlock` · `/lock-screen` · `/lockscreen` · `/screen-lock-status` · `/lock-screen-status` · `/screen-lock-state` · `/lock-screen-state` · `/mac-screen-lock` · `/mac-lock-screen` · `view screen lock` · `see lock screen` · `show me the screen lock status` · `open screen lock` · `list lock screen` · `screen lock status` · `is screen lock on` · `is lock screen enabled` · `what's my screen lock` · `what's the lock screen status` — Screen Lock from `com.apple.screensaver` `askForPassword` (+ `askForPasswordDelay`; `-currentHost` then user domain) (no LLM; bare `screen lock` / `lock screen` / `lock` / `screensaver` stay with the agent; `/screen-sharing` · `/vnc` stay Screen Sharing; `/screen` · `/screens` · `/display` stay display resolution; `/autologin` · `/auto-login` stay Automatic Login; Screensaver idle stays `/screensaver` · `/idle-time`; `/filevault` stays FileVault; SMB Guest stays `/smb-guest` · `/guest-access`; `why` stays with the agent)\n\
• `/smb-guest` · `/smbguest` · `/smb-guest-access` · `/smbguestaccess` · `/smb-guest-status` · `/smb-guest-state` · `/guest-access` · `/guestaccess` · `/guest-access-status` · `/mac-smb-guest` · `/mac-guest-access` · `/mac-smb-guest-access` · `view smb guest` · `see guest access` · `show me the smb guest status` · `open smb guest` · `list guest access` · `smb guest status` · `is smb guest on` · `is guest access enabled` · `what's my smb guest` · `what's the guest access status` — SMB Guest Access from `sysadminctl -smbGuestAccess status` (+ smb.server `AllowGuestAccess` when set) (no LLM; bare `smb guest` / `guest access` / `smb guest access` stay with the agent; `/smb` · `/file-sharing` stay File Sharing; `/guest` · `/guest-account` stay Guest Account; `/screen-lock` · `/lock-screen` stay Screen Lock; Screensaver idle stays `/screensaver` · `/idle-time`; `why` stays with the agent)\n\
• `/screensaver` · `/screen-saver` · `/screensaver-idle` · `/screensaveridle` · `/screen-saver-idle` · `/screensaver-idle-status` · `/screensaver-status` · `/screensaver-state` · `/idle-time` · `/idletime` · `/idle-time-status` · `/screensaver-time` · `/mac-screensaver` · `/mac-screen-saver` · `/mac-screensaver-idle` · `/mac-idle-time` · `view screensaver` · `see screen saver` · `show me the screensaver status` · `open screensaver idle` · `list idle time` · `screensaver status` · `is screensaver on` · `is screen saver enabled` · `what's my screensaver` · `what's the idle time status` — Screensaver idle from `com.apple.screensaver` `idleTime` (seconds; 0 = Never; `-currentHost` then user domain) (no LLM; bare `screensaver` / `screen saver` / `idle time` / `idle` stay with the agent; `/screen-lock` · `/lock-screen` stay Screen Lock; `/screen-sharing` · `/vnc` stay Screen Sharing; `/screen` · `/screens` · `/display` stay display resolution; `/smb-guest` · `/guest-access` stay SMB Guest; Power Nap stays `/powernap` · `/power-nap`; `why` stays with the agent)\n\
• `/powernap` · `/power-nap` · `/powernap-status` · `/power-nap-status` · `/powernap-state` · `/power-nap-state` · `/mac-powernap` · `/mac-power-nap` · `/mac-powernap-status` · `/mac-power-nap-status` · `view power nap` · `see powernap` · `show me the power nap status` · `open power nap` · `list powernap` · `power nap status` · `is power nap on` · `is powernap enabled` · `what's my power nap` · `what's the powernap status` — Power Nap from `pmset -g custom` Battery/AC `powernap` (+ active `pmset -g`) (no LLM; bare `powernap` / `power nap` stay with the agent; `/lpm` stays Low Power Mode; `/power` stays the strip; `/watts` · `/power-draw` stay draw; `/screensaver` · `/idle-time` stay Screensaver idle; Wake for network stays `/womp` · `/wake-for-network`; `/battery` stays Bat %; `why` stays with the agent)\n\
• `/womp` · `/womp-status` · `/womp-state` · `/wake-for-network` · `/wake-for-network-status` · `/wake-for-network-state` · `/wake-on-lan` · `/wake-on-lan-status` · `/wake-on-lan-state` · `/wake-on-network` · `/wake-on-network-status` · `/wol` · `/wol-status` · `/wol-state` · `/mac-womp` · `/mac-womp-status` · `/mac-wake-for-network` · `/mac-wake-on-lan` · `/mac-wol` · `view wake for network` · `see womp` · `show me the wake for network status` · `open wake on lan` · `list wol` · `womp status` · `is wake for network on` · `is womp enabled` · `what's my womp` · `what's the wake for network status` — Wake for network access from `pmset -g custom` Battery/AC `womp` (+ active `pmset -g`) (no LLM; bare `womp` / `wake for network` / `wake on lan` / `wol` stay with the agent; `/powernap` · `/power-nap` stay Power Nap; `/lpm` stays Low Power Mode; `/power` stays the strip; `/wifi` stays SSID; `/vpn` stays VPN; `why` stays with the agent)\n\
• `/displaysleep` · `/display-sleep` · `/displaysleep-status` · `/display-sleep-status` · `/displaysleep-state` · `/display-sleep-state` · `/displaysleep-timer` · `/display-sleep-timer` · `/screen-sleep` · `/screensleep` · `/screen-sleep-status` · `/screen-sleep-timer` · `/mac-displaysleep` · `/mac-display-sleep` · `/mac-displaysleep-status` · `/mac-display-sleep-status` · `/mac-screen-sleep` · `view display sleep` · `see displaysleep` · `show me the display sleep status` · `open display sleep` · `list screen sleep` · `displaysleep status` · `is display sleep on` · `is displaysleep enabled` · `what's my display sleep` · `what's the displaysleep status` — Display Sleep from `pmset -g custom` Battery/AC `displaysleep` minutes (+ active `pmset -g`; 0 = Never) (no LLM; bare `displaysleep` / `display sleep` / `screen sleep` stay with the agent; `/screensaver` · `/idle-time` stay Screensaver idle; `/display` · `/screen` stay resolution; `/powernap` · `/power-nap` stay Power Nap; `/womp` · `/wake-for-network` stay Wake for network; Disk Sleep stays `/disksleep` · `/disk-sleep`; `why` stays with the agent)\n\
• `/disksleep` · `/disk-sleep` · `/disksleep-status` · `/disk-sleep-status` · `/disksleep-state` · `/disk-sleep-state` · `/disksleep-timer` · `/disk-sleep-timer` · `/hard-disk-sleep` · `/harddisksleep` · `/hard-disk-sleep-status` · `/hdd-sleep` · `/hddsleep` · `/hdd-sleep-status` · `/mac-disksleep` · `/mac-disk-sleep` · `/mac-disksleep-status` · `/mac-disk-sleep-status` · `/mac-hard-disk-sleep` · `/mac-hdd-sleep` · `view disk sleep` · `see disksleep` · `show me the disk sleep status` · `open hard disk sleep` · `list hdd sleep` · `disksleep status` · `is disk sleep on` · `is disksleep enabled` · `what's my disk sleep` · `what's the disksleep status` — Disk Sleep from `pmset -g custom` Battery/AC `disksleep` minutes (+ active `pmset -g`; 0 = Never) (no LLM; bare `disksleep` / `disk sleep` / `hard disk sleep` / `hdd sleep` stay with the agent; `/displaysleep` · `/display-sleep` · `/screen-sleep` stay Display Sleep; `/screensaver` · `/idle-time` stay Screensaver idle; Disk Cleanup / `/ssd` / `/free` stay put; system sleep stays out; Proximity Wake stays `/proximitywake` · `/proximity-wake`; `why` stays with the agent)\n\
• `/proximitywake` · `/proximity-wake` · `/proximitywake-status` · `/proximity-wake-status` · `/proximitywake-state` · `/proximity-wake-state` · `/mac-proximitywake` · `/mac-proximity-wake` · `/mac-proximitywake-status` · `/mac-proximity-wake-status` · `view proximity wake` · `see proximitywake` · `show me the proximity wake status` · `open proximity wake` · `list proximitywake` · `proximitywake status` · `is proximity wake on` · `is proximitywake enabled` · `what's my proximity wake` · `what's the proximitywake status` — Proximity Wake from `pmset -g custom` Battery/AC `proximitywake` (+ active `pmset -g`) (no LLM; bare `proximitywake` / `proximity wake` stay with the agent; `/womp` · `/wake-for-network` stay Wake for network; `/powernap` · `/power-nap` stay Power Nap; `/displaysleep` · `/disksleep` stay sleep timers; system sleep / ttyskeepawake stay out; `why` stays with the agent)\n\
• `/ttyskeepawake` · `/ttys-keep-awake` · `/tty-keep-awake` · `/ttykeepawake` · `/ttyskeepawake-status` · `/ttys-keep-awake-status` · `/tty-keep-awake-status` · `/ttyskeepawake-state` · `/ttys-keep-awake-state` · `/tty-keep-awake-state` · `/mac-ttyskeepawake` · `/mac-ttys-keep-awake` · `/mac-tty-keep-awake` · `/mac-ttyskeepawake-status` · `/mac-tty-keep-awake-status` · `view tty keep awake` · `see ttyskeepawake` · `show me the tty keep awake status` · `open ttys keep awake` · `list tty-keep-awake` · `ttyskeepawake status` · `is tty keep awake on` · `is ttyskeepawake enabled` · `what's my tty keep awake` · `what's the ttyskeepawake status` — TTY keep awake from `pmset -g custom` Battery/AC `ttyskeepawake` (+ active `pmset -g`) (no LLM; bare `ttyskeepawake` / `tty keep awake` / `ttys keep awake` stay with the agent; `/proximitywake` · `/proximity-wake` stay Proximity Wake; `/womp` · `/wake-for-network` stay Wake for network; `/powernap` · `/power-nap` stay Power Nap; `/displaysleep` · `/disksleep` stay sleep timers; System Sleep stays `/systemsleep` · `/system-sleep`; `why` stays with the agent)\n\
• `/systemsleep` · `/system-sleep` · `/systemsleep-status` · `/system-sleep-status` · `/systemsleep-state` · `/system-sleep-state` · `/systemsleep-timer` · `/system-sleep-timer` · `/computer-sleep` · `/computersleep` · `/computer-sleep-status` · `/computer-sleep-timer` · `/mac-systemsleep` · `/mac-system-sleep` · `/mac-systemsleep-status` · `/mac-system-sleep-status` · `/mac-computer-sleep` · `/mac-computersleep` · `/sleep` · `/sleep-status` · `/sleep-state` · `/sleep-timer` · `view system sleep` · `see systemsleep` · `show me the system sleep status` · `open computer sleep` · `list system-sleep` · `systemsleep status` · `is system sleep on` · `is systemsleep enabled` · `what's my system sleep` · `what's the systemsleep status` — System Sleep from `pmset -g custom` Battery/AC `sleep` minutes (+ active `pmset -g`; 0 = Never) (no LLM; bare `systemsleep` / `system sleep` / `computer sleep` / `sleep` stay with the agent; `/displaysleep` · `/display-sleep` · `/screen-sleep` stay Display Sleep; `/disksleep` · `/disk-sleep` stay Disk Sleep; `/screensaver` · `/idle-time` stay Screensaver idle; `/ttyskeepawake` · `/tty-keep-awake` stay TTY keep awake; TCP Keep Alive stays `/tcpkeepalive` · `/tcp-keep-alive`; `why` stays with the agent)\n\
• `/tcpkeepalive` · `/tcp-keep-alive` · `/tcpkeepalive-status` · `/tcp-keep-alive-status` · `/tcpkeepalive-state` · `/tcp-keep-alive-state` · `/tcp-keepalive` · `/tcp-keepalive-status` · `/mac-tcpkeepalive` · `/mac-tcp-keep-alive` · `/mac-tcpkeepalive-status` · `/mac-tcp-keep-alive-status` · `view tcp keep alive` · `see tcpkeepalive` · `show me the tcp keep alive status` · `open tcp-keep-alive` · `list tcp keep alive` · `tcpkeepalive status` · `is tcp keep alive on` · `is tcpkeepalive enabled` · `what's my tcp keep alive` · `what's the tcpkeepalive status` — TCP Keep Alive from `pmset -g custom` Battery/AC `tcpkeepalive` (+ active `pmset -g`) (no LLM; bare `tcpkeepalive` / `tcp keep alive` stay with the agent; `/ttyskeepawake` · `/tty-keep-awake` stay TTY keep awake; `/womp` · `/wake-for-network` stay Wake for network; `/systemsleep` · `/system-sleep` stay System Sleep; Network over sleep stays `/networkoversleep` · `/network-over-sleep`; `why` stays with the agent)\n\
• `/networkoversleep` · `/network-over-sleep` · `/networkoversleep-status` · `/network-over-sleep-status` · `/networkoversleep-state` · `/network-over-sleep-state` · `/network-oversleep` · `/network-oversleep-status` · `/mac-networkoversleep` · `/mac-network-over-sleep` · `/mac-networkoversleep-status` · `/mac-network-over-sleep-status` · `view network over sleep` · `see networkoversleep` · `show me the network over sleep status` · `open network-over-sleep` · `list network over sleep` · `networkoversleep status` · `is network over sleep on` · `is networkoversleep enabled` · `what's my network over sleep` · `what's the networkoversleep status` — Network over sleep from `pmset -g custom` Battery/AC `networkoversleep` (+ active `pmset -g`) (no LLM; bare `networkoversleep` / `network over sleep` stay with the agent; `/tcpkeepalive` · `/tcp-keep-alive` stay TCP Keep Alive; `/womp` · `/wake-for-network` stay Wake for network; `/systemsleep` · `/system-sleep` stay System Sleep; Hibernate mode stays `/hibernatemode` · `/hibernate`; `why` stays with the agent)\n\
• `/hibernatemode` · `/hibernate-mode` · `/hibernatemode-status` · `/hibernate-mode-status` · `/hibernatemode-state` · `/hibernate-mode-state` · `/hibernate` · `/hibernate-status` · `/hibernate-state` · `/mac-hibernatemode` · `/mac-hibernate-mode` · `/mac-hibernatemode-status` · `/mac-hibernate-mode-status` · `/mac-hibernate` · `/mac-hibernate-status` · `view hibernate mode` · `see hibernatemode` · `show me the hibernate mode status` · `open hibernate` · `list hibernate mode` · `hibernatemode status` · `is hibernate mode on` · `is hibernatemode enabled` · `what's my hibernate mode` · `what's the hibernatemode status` — Hibernate mode from `pmset -g custom` Battery/AC `hibernatemode` (+ active `pmset -g`; 0 = Sleep only · 3 = Safe Sleep · 25 = Hibernate only) (no LLM; bare `hibernatemode` / `hibernate` / `hibernate mode` stay with the agent; `/hibernatefile` · `/sleepimage` stay Hibernate file; `/systemsleep` · `/system-sleep` stay System Sleep; `/networkoversleep` · `/network-over-sleep` stay Network over sleep; `/tcpkeepalive` · `/tcp-keep-alive` stay TCP Keep Alive; `/womp` · `/wake-for-network` stay Wake for network; Standby stays `/standby` · `/stand-by`; `why` stays with the agent)\n\
• `/hibernatefile` · `/hibernatefile-status` · `/hibernatefile-state` · `/hibernate-file` · `/hibernate-file-status` · `/hibernate-file-state` · `/sleepimage` · `/sleepimage-status` · `/sleepimage-state` · `/sleep-image` · `/sleep-image-status` · `/sleep-image-state` · `/mac-hibernatefile` · `/mac-hibernate-file` · `/mac-sleepimage` · `/mac-sleep-image` · `/mac-hibernatefile-status` · `/mac-hibernate-file-status` · `/mac-sleepimage-status` · `view hibernatefile` · `see hibernate file` · `show me the hibernatefile status` · `open sleepimage` · `list hibernate file` · `hibernatefile status` · `what's my hibernatefile` · `what's the sleep image` — Hibernate file from `pmset -g custom` Battery/AC `hibernatefile` (+ active `pmset -g`; sleepimage path) (no LLM; bare `hibernatefile` / `hibernate file` / `sleepimage` / `sleep image` stay with the agent; `/hibernatemode` · `/hibernate` stay Hibernate mode; `/systemsleep` · `/system-sleep` stay System Sleep; `/standby` · `/stand-by` stay Standby; `/halfdim` · `/half-dim` stay Half Dim; `/standbydelay` · `/standby-delay` stay Standby delay; `/autopoweroff` · `/auto-power-off` stay Auto Power Off; `why` stays with the agent)\n\
• `/standbydelay` · `/standbydelay-status` · `/standbydelay-state` · `/standby-delay` · `/standby-delay-status` · `/standby-delay-state` · `/mac-standbydelay` · `/mac-standby-delay` · `/mac-standbydelay-status` · `/mac-standby-delay-status` · `view standbydelay` · `see standby delay` · `show me the standbydelay status` · `open standby-delay` · `list standbydelay` · `standbydelay status` · `what's my standby delay` · `what's the standbydelay` — Standby delay from `pmset -g custom` Battery/AC `standbydelay` (+ active `pmset -g`; seconds; often absent on Apple Silicon) (no LLM; bare `standbydelay` / `standby delay` stay with the agent; `/standby` · `/stand-by` stay Standby; `/hibernatefile` · `/sleepimage` stay Hibernate file; `/standbydelayhigh` · `/standby-delay-high` stay Standby delay high; `/standbydelaylow` · `/standby-delay-low` stay Standby delay low; `/autopoweroff` · `/auto-power-off` stay Auto Power Off; `why` stays with the agent)\n\
• `/standbydelayhigh` · `/standbydelayhigh-status` · `/standbydelayhigh-state` · `/standby-delay-high` · `/standby-delay-high-status` · `/standby-delay-high-state` · `/mac-standbydelayhigh` · `/mac-standby-delay-high` · `/mac-standbydelayhigh-status` · `/mac-standby-delay-high-status` · `view standbydelayhigh` · `see standby delay high` · `show me the standbydelayhigh status` · `open standby-delay-high` · `list standbydelayhigh` · `standbydelayhigh status` · `what's my standby delay high` · `what's the standbydelayhigh` — Standby delay high from `pmset -g custom` Battery/AC `standbydelayhigh` (+ active `pmset -g`; seconds; often absent on Apple Silicon) (no LLM; bare `standbydelayhigh` / `standby delay high` stay with the agent; `/standbydelay` · `/standby-delay` stay Standby delay; `/standby` · `/stand-by` stay Standby; `/standbydelaylow` · `/standby-delay-low` stay Standby delay low; `/autopoweroffdelay` · `/auto-power-off-delay` stay Autopower Off delay; `why` stays with the agent)\n\
• `/standbydelaylow` · `/standbydelaylow-status` · `/standbydelaylow-state` · `/standby-delay-low` · `/standby-delay-low-status` · `/standby-delay-low-state` · `/standbydelay-low` · `/standbydelay-low-status` · `/mac-standbydelaylow` · `/mac-standby-delay-low` · `/mac-standbydelaylow-status` · `/mac-standby-delay-low-status` · `view standbydelaylow` · `see standby delay low` · `show me the standbydelaylow status` · `open standby-delay-low` · `list standbydelaylow` · `standbydelaylow status` · `what's my standby delay low` · `what's the standbydelaylow` — Standby delay low from `pmset -g custom` Battery/AC `standbydelaylow` (+ active `pmset -g`; seconds; often absent on Apple Silicon) (no LLM; bare `standbydelaylow` / `standby delay low` stay with the agent; `/standbydelay` · `/standby-delay` stay Standby delay; `/standbydelayhigh` · `/standby-delay-high` stay Standby delay high; `/standby` · `/stand-by` stay Standby; `/highstandbythreshold` · `/high-standby-threshold` stay High Standby Threshold; `/autopoweroffdelay` · `/auto-power-off-delay` stay Autopower Off delay; `why` stays with the agent)\n\
• `/highstandbythreshold` · `/highstandbythreshold-status` · `/highstandbythreshold-state` · `/high-standby-threshold` · `/high-standby-threshold-status` · `/high-standby-threshold-state` · `/standbythreshold` · `/standbythreshold-status` · `/standby-threshold` · `/standby-threshold-status` · `/mac-highstandbythreshold` · `/mac-high-standby-threshold` · `/mac-highstandbythreshold-status` · `/mac-high-standby-threshold-status` · `/mac-standbythreshold` · `/mac-standby-threshold` · `view highstandbythreshold` · `see high standby threshold` · `show me the highstandbythreshold status` · `open high-standby-threshold` · `list standby threshold` · `highstandbythreshold status` · `what's my high standby threshold` · `what's the standby threshold` — High Standby Threshold from `pmset -g custom` Battery/AC `highstandbythreshold` (+ active `pmset -g`; battery % switching standbydelayhigh vs low; often absent on Apple Silicon) (no LLM; bare `highstandbythreshold` / `high standby threshold` / `standby threshold` stay with the agent; `/standbydelay` · `/standby-delay` stay Standby delay; `/standbydelayhigh` · `/standby-delay-high` stay Standby delay high; `/standbydelaylow` · `/standby-delay-low` stay Standby delay low; `/standby` · `/stand-by` stay Standby; `why` stays with the agent)\n\
• `/destroyfvkeyonstandby` · `/destroyfvkeyonstandby-status` · `/destroyfvkeyonstandby-state` · `/destroy-fv-key-on-standby` · `/destroy-fv-key-on-standby-status` · `/destroy-fv-key-on-standby-state` · `/destroyfvkey` · `/destroyfvkey-status` · `/destroyfvkey-state` · `/destroy-fv-key` · `/destroy-fv-key-status` · `/destroy-fv-key-state` · `/fvkeyonstandby` · `/fvkeyonstandby-status` · `/fvkeyonstandby-state` · `/fv-key-on-standby` · `/fv-key-on-standby-status` · `/fv-key-on-standby-state` · `/mac-destroyfvkeyonstandby` · `/mac-destroy-fv-key-on-standby` · `/mac-destroyfvkey` · `/mac-destroy-fv-key` · `/mac-fvkeyonstandby` · `/mac-fv-key-on-standby` · `/mac-destroyfvkeyonstandby-status` · `/mac-destroy-fv-key-on-standby-status` · `view destroyfvkeyonstandby` · `see destroy fv key on standby` · `show me the destroyfvkeyonstandby status` · `open destroy-fv-key-on-standby` · `list fv key on standby` · `destroyfvkeyonstandby status` · `is destroy fv key on standby on` · `what's my destroyfvkeyonstandby` · `what's the destroy fv key on standby` — Destroy FileVault key on standby from `pmset -g custom` Battery/AC `destroyfvkeyonstandby` (+ active `pmset -g`; often absent on Apple Silicon) (no LLM; bare `destroyfvkeyonstandby` / `destroy fv key on standby` / `destroyfvkey` / `fv key on standby` stay with the agent; `/filevault` · `/fv` stay FileVault; `/standby` · `/stand-by` stay Standby; `/highstandbythreshold` · `/high-standby-threshold` stay High Standby Threshold; `/hibernatemode` · `/hibernate` stay Hibernate mode; acwake / lidwake stay out; `why` stays with the agent)\n\
• `/acwake` · `/acwake-status` · `/acwake-state` · `/ac-wake` · `/ac-wake-status` · `/ac-wake-state` · `/wake-on-ac` · `/wake-on-ac-status` · `/wake-on-ac-state` · `/wakeonac` · `/wakeonac-status` · `/mac-acwake` · `/mac-ac-wake` · `/mac-wake-on-ac` · `/mac-acwake-status` · `/mac-ac-wake-status` · `view acwake` · `see ac wake` · `show me the acwake status` · `open ac-wake` · `list wake on ac` · `acwake status` · `is ac wake on` · `is acwake enabled` · `what's my acwake` · `what's the ac wake` — AC Wake from `pmset -g custom` Battery/AC `acwake` (+ active `pmset -g`; wake when power source changes; often absent on Apple Silicon) (no LLM; bare `acwake` / `ac wake` stay with the agent; `/womp` · `/wake-for-network` stay Wake for network; `/proximitywake` · `/proximity-wake` stay Proximity Wake; `/lidwake` · `/lid-wake` stay Lid Wake; `/standby` · `/stand-by` stay Standby; `/destroyfvkeyonstandby` · `/destroyfvkey` stay Destroy FV key on standby; `why` stays with the agent)\n\
• `/lidwake` · `/lidwake-status` · `/lidwake-state` · `/lid-wake` · `/lid-wake-status` · `/lid-wake-state` · `/wake-on-lid` · `/wake-on-lid-status` · `/wake-on-lid-state` · `/wakeonlid` · `/wakeonlid-status` · `/mac-lidwake` · `/mac-lid-wake` · `/mac-wake-on-lid` · `/mac-lidwake-status` · `/mac-lid-wake-status` · `view lidwake` · `see lid wake` · `show me the lidwake status` · `open lid-wake` · `list wake on lid` · `lidwake status` · `is lid wake on` · `is lidwake enabled` · `what's my lidwake` · `what's the lid wake` — Lid Wake from `pmset -g custom` Battery/AC `lidwake` (+ active `pmset -g`; wake when lid opens; often absent on Apple Silicon) (no LLM; bare `lidwake` / `lid wake` stay with the agent; `/womp` · `/wake-for-network` stay Wake for network; `/proximitywake` · `/proximity-wake` stay Proximity Wake; `/acwake` · `/ac-wake` stay AC Wake; `/standby` · `/stand-by` stay Standby; `/destroyfvkeyonstandby` · `/destroyfvkey` stay Destroy FV key on standby; `why` stays with the agent)\n\
• `/gpuswitch` · `/gpuswitch-status` · `/gpuswitch-state` · `/gpu-switch` · `/gpu-switch-status` · `/gpu-switch-state` · `/graphics-switching` · `/graphics-switching-status` · `/graphics-switching-state` · `/graphicswitching` · `/graphicswitching-status` · `/mac-gpuswitch` · `/mac-gpu-switch` · `/mac-graphics-switching` · `/mac-gpuswitch-status` · `/mac-gpu-switch-status` · `view gpuswitch` · `see gpu switch` · `show me the gpuswitch status` · `open gpu-switch` · `list graphics switching` · `gpuswitch status` · `is gpu switch on` · `is graphics switching enabled` · `what's my gpuswitch` · `what's the gpu switch` — GPU Switch from `pmset -g custom` Battery/AC `gpuswitch` (+ active `pmset -g`; 0 Integrated · 1 Discrete · 2 Auto; often absent on Apple Silicon) (no LLM; bare `gpuswitch` / `gpu switch` / `graphics switching` stay with the agent; `/gpu` stays GPU usage ring; `/gpu-name` · `/gpu-model` stay GPU identity; `/autorestart` · `/auto-restart` stay Auto Restart; `/powermode` · `/power-mode` stay Power Mode; darkwakes stays out; `why` stays with the agent)\n\
• `/darkwakes` · `/darkwakes-status` · `/darkwakes-state` · `/dark-wakes` · `/dark-wakes-status` · `/dark-wakes-state` · `/darkwake` · `/darkwake-status` · `/darkwake-state` · `/dark-wake` · `/dark-wake-status` · `/dark-wake-state` · `/mac-darkwakes` · `/mac-dark-wakes` · `/mac-darkwake` · `/mac-dark-wake` · `/mac-darkwakes-status` · `/mac-dark-wakes-status` · `view darkwakes` · `see dark wakes` · `show me the darkwakes status` · `open dark-wakes` · `list dark wake` · `darkwakes status` · `is dark wakes on` · `is darkwakes enabled` · `what's my darkwakes` · `what's the dark wakes` — Dark Wakes from `pmset -g custom` Battery/AC `darkwakes` (+ active `pmset -g`; legacy dark wake; often absent on Apple Silicon) (no LLM; bare `darkwakes` / `dark wakes` stay with the agent; `/gpuswitch` · `/gpu-switch` stay GPU Switch; `/autorestart` · `/auto-restart` stay Auto Restart; `/lidwake` · `/lid-wake` stay Lid Wake; `/acwake` · `/ac-wake` stay AC Wake; `/standby` · `/stand-by` stay Standby; `why` stays with the agent)\n\\n\
• `/ttysclobber` · `/ttysclobber-status` · `/ttysclobber-state` · `/ttys-clobber` · `/ttys-clobber-status` · `/ttys-clobber-state` · `/tty-clobber` · `/tty-clobber-status` · `/tty-clobber-state` · `/ttyclobber` · `/ttyclobber-status` · `/mac-ttysclobber` · `/mac-ttys-clobber` · `/mac-tty-clobber` · `/mac-ttysclobber-status` · `/mac-ttys-clobber-status` · `view ttysclobber` · `see ttys clobber` · `show me the ttysclobber status` · `open ttys-clobber` · `list tty clobber` · `ttysclobber status` · `is ttys clobber on` · `is ttysclobber enabled` · `what's my ttysclobber` · `what's the ttys clobber` — TTY Clobber from `pmset -g custom` Battery/AC `ttysclobber` (+ active `pmset -g`; often absent on Apple Silicon) (no LLM; bare `ttysclobber` / `ttys clobber` / `tty clobber` stay with the agent; `/ttyskeepawake` · `/tty-keep-awake` stay TTY keep awake; `/darkwakes` · `/dark-wakes` stay Dark Wakes; `/tcpkeepalive` · `/tcp-keep-alive` stay TCP Keep Alive; `why` stays with the agent)\n\
• `/norestoresleep` · `/norestoresleep-status` · `/norestoresleep-state` · `/no-restore-sleep` · `/no-restore-sleep-status` · `/no-restore-sleep-state` · `/norestore-sleep` · `/norestore-sleep-status` · `/norestore-sleep-state` · `/no-restoresleep` · `/no-restoresleep-status` · `/mac-norestoresleep` · `/mac-no-restore-sleep` · `/mac-norestore-sleep` · `/mac-norestoresleep-status` · `/mac-no-restore-sleep-status` · `view norestoresleep` · `see no restore sleep` · `show me the norestoresleep status` · `open no-restore-sleep` · `list no restore sleep` · `norestoresleep status` · `is no restore sleep on` · `is norestoresleep enabled` · `what's my norestoresleep` · `what's the no restore sleep` — No Restore Sleep from `pmset -g custom` Battery/AC `norestoresleep` (+ active `pmset -g`; often absent on Apple Silicon) (no LLM; bare `norestoresleep` / `no restore sleep` stay with the agent; `/systemsleep` · `/system-sleep` · `/sleep` stay System Sleep; `/ttysclobber` · `/ttys-clobber` stay TTY Clobber; `/ttyskeepawake` · `/tty-keep-awake` stay TTY keep awake; `/tcpkeepalive` · `/tcp-keep-alive` stay TCP Keep Alive; reducebrightness stays out; `why` stays with the agent)\n\
• `/autorestart` · `/autorestart-status` · `/autorestart-state` · `/auto-restart` · `/auto-restart-status` · `/auto-restart-state` · `/restart-on-power-loss` · `/restart-on-power-loss-status` · `/restart-on-power-loss-state` · `/restartonpowerloss` · `/restartonpowerloss-status` · `/mac-autorestart` · `/mac-auto-restart` · `/mac-restart-on-power-loss` · `/mac-autorestart-status` · `/mac-auto-restart-status` · `view autorestart` · `see auto restart` · `show me the autorestart status` · `open auto-restart` · `list restart on power loss` · `autorestart status` · `is auto restart on` · `is autorestart enabled` · `what's my autorestart` · `what's the auto restart` — Auto Restart from `pmset -g custom` Battery/AC `autorestart` (+ active `pmset -g`; automatic restart on power loss; often absent on Apple Silicon) (no LLM; bare `autorestart` / `auto restart` stay with the agent; `/autopoweroff` · `/auto-power-off` stay Auto Power Off; `/autopoweroffdelay` · `/auto-power-off-delay` stay Autopower Off delay; `/lidwake` · `/lid-wake` stay Lid Wake; `/acwake` · `/ac-wake` stay AC Wake; `/standby` · `/stand-by` stay Standby; `why` stays with the agent)\n\
• `/autopoweroff` · `/autopoweroff-status` · `/autopoweroff-state` · `/auto-power-off` · `/auto-power-off-status` · `/auto-power-off-state` · `/auto-poweroff` · `/auto-poweroff-status` · `/auto-poweroff-state` · `/autopower-off` · `/autopower-off-status` · `/autopower-off-state` · `/mac-autopoweroff` · `/mac-auto-power-off` · `/mac-auto-poweroff` · `/mac-autopower-off` · `/mac-autopoweroff-status` · `/mac-auto-power-off-status` · `view autopoweroff` · `see auto power off` · `show me the autopoweroff status` · `open auto-power-off` · `list auto power off` · `autopoweroff status` · `is auto power off on` · `is autopoweroff enabled` · `what's my autopoweroff` · `what's the auto power off` — Auto Power Off from `pmset -g custom` Battery/AC `autopoweroff` (+ active `pmset -g`; often absent on Apple Silicon) (no LLM; bare `autopoweroff` / `auto power off` stay with the agent; `/standby` · `/stand-by` stay Standby; `/standbydelay` · `/standby-delay` stay Standby delay; `/autopoweroffdelay` · `/auto-power-off-delay` stay Autopower Off delay; `why` stays with the agent)\n\
• `/autopoweroffdelay` · `/autopoweroffdelay-status` · `/autopoweroffdelay-state` · `/auto-power-off-delay` · `/auto-power-off-delay-status` · `/auto-power-off-delay-state` · `/autopower-off-delay` · `/auto-poweroff-delay` · `/mac-autopoweroffdelay` · `/mac-auto-power-off-delay` · `/mac-autopoweroffdelay-status` · `/mac-auto-power-off-delay-status` · `view autopoweroffdelay` · `see auto power off delay` · `show me the autopoweroffdelay status` · `open auto-power-off-delay` · `list autopoweroffdelay` · `autopoweroffdelay status` · `what's my autopoweroffdelay` · `what's the auto power off delay` — Autopower Off delay from `pmset -g custom` Battery/AC `autopoweroffdelay` (+ active `pmset -g`; seconds; often absent on Apple Silicon) (no LLM; bare `autopoweroffdelay` / `auto power off delay` stay with the agent; `/autopoweroff` · `/auto-power-off` stay Auto Power Off; `/standbydelay` · `/standby-delay` stay Standby delay; `/standbydelayhigh` · `/standby-delay-high` stay Standby delay high; `/standbydelaylow` · `/standby-delay-low` stay Standby delay low; `why` stays with the agent)\n\
• `/standby` · `/standby-status` · `/standby-state` · `/stand-by` · `/stand-by-status` · `/stand-by-state` · `/mac-standby` · `/mac-stand-by` · `/mac-standby-status` · `/mac-stand-by-status` · `view standby` · `see stand by` · `show me the standby status` · `open standby` · `list stand-by` · `standby status` · `is standby on` · `is stand by enabled` · `what's my standby` · `what's the standby status` — Standby from `pmset -g custom` Battery/AC `standby` (+ active `pmset -g`) (no LLM; bare `standby` / `stand by` stay with the agent; `/hibernatemode` · `/hibernate` stay Hibernate mode; `/systemsleep` · `/system-sleep` stay System Sleep; `/powernap` · `/power-nap` stay Power Nap; `/networkoversleep` · `/network-over-sleep` stay Network over sleep; `/standbydelay` · `/standby-delay` stay Standby delay; `/autopoweroff` · `/auto-power-off` stay Auto Power Off; Sleep On Power Button stays `/sleep-on-power-button` · `/sopb`; `why` stays with the agent)\n\
• `/sleep-on-power-button` · `/sleep-on-power-button-status` · `/sleep-on-power-button-state` · `/sleep-on-power` · `/sleep-on-power-status` · `/sleep-on-power-state` · `/power-button-sleep` · `/power-button-sleep-status` · `/power-button-sleep-state` · `/sopb` · `/sopb-status` · `/sopb-state` · `/mac-sleep-on-power-button` · `/mac-sleep-on-power` · `/mac-power-button-sleep` · `/mac-sopb` · `/mac-sleep-on-power-button-status` · `/mac-sopb-status` · `view sleep on power button` · `see power button sleep` · `show me the sleep on power button status` · `open sopb` · `list sleep-on-power-button` · `sleep on power button status` · `is sleep on power button on` · `is power button sleep enabled` · `what's my sopb` · `what's the sleep on power button status` — Sleep On Power Button from `pmset -g custom` Battery/AC `Sleep On Power Button` (+ active `pmset -g`) (no LLM; bare `sleep on power button` / `power button sleep` / `sopb` stay with the agent; `/sleep` · `/systemsleep` · `/system-sleep` stay System Sleep; `/standby` · `/stand-by` stay Standby; `/hibernatemode` · `/hibernate` stay Hibernate mode; `/powernap` · `/power-nap` stay Power Nap; Less Bright stays `/lessbright` · `/less-bright`; `why` stays with the agent)\n\
• `/lessbright` · `/lessbright-status` · `/lessbright-state` · `/less-bright` · `/less-bright-status` · `/less-bright-state` · `/slightly-dim` · `/slightly-dim-status` · `/slightly-dim-state` · `/dim-display` · `/dim-display-status` · `/dim-display-state` · `/mac-lessbright` · `/mac-less-bright` · `/mac-slightly-dim` · `/mac-dim-display` · `/mac-lessbright-status` · `/mac-less-bright-status` · `view lessbright` · `see less bright` · `show me the lessbright status` · `open slightly-dim` · `list dim-display` · `lessbright status` · `is less bright on` · `is slightly dim enabled` · `what's my lessbright` · `what's the less bright status` — Less Bright from `pmset -g custom` Battery/AC `lessbright` (+ active `pmset -g`; often Battery-only) (no LLM; bare `lessbright` / `less bright` / `slightly dim` / `dim display` stay with the agent; `/displaysleep` · `/display-sleep` stay Display Sleep; `/display` · `/screen` stay resolution; `/lpm` stays Low Power Mode; `/sopb` · `/sleep-on-power-button` stay Sleep On Power Button; `why` stays with the agent)\n\
• `/reducebrightness` · `/reducebrightness-status` · `/reducebrightness-state` · `/reduce-brightness` · `/reduce-brightness-status` · `/reduce-brightness-state` · `/reducebright` · `/reducebright-status` · `/reducebright-state` · `/reduce-bright` · `/reduce-bright-status` · `/mac-reducebrightness` · `/mac-reduce-brightness` · `/mac-reducebright` · `/mac-reduce-bright` · `/mac-reducebrightness-status` · `/mac-reduce-brightness-status` · `view reducebrightness` · `see reduce brightness` · `show me the reducebrightness status` · `open reduce-brightness` · `list reduce brightness` · `reducebrightness status` · `is reduce brightness on` · `is reducebrightness enabled` · `what's my reducebrightness` · `what's the reduce brightness` — Reduce Brightness from `pmset -g custom` Battery/AC `reducebrightness` (+ active `pmset -g`; often absent on Apple Silicon) (no LLM; bare `reducebrightness` / `reduce brightness` stay with the agent; `/lessbright` · `/less-bright` stay Less Bright; `/halfdim` · `/half-dim` stay Half Dim; `/dim-display` stays Less Bright; `/displaysleep` · `/display-sleep` stay Display Sleep; `/norestoresleep` · `/no-restore-sleep` stay No Restore Sleep; `why` stays with the agent)\n\
• `/sms` · `/sms-status` · `/sms-state` · `/sudden-motion` · `/sudden-motion-status` · `/sudden-motion-state` · `/suddenmotion` · `/suddenmotion-status` · `/suddenmotion-state` · `/sudden-motion-sensor` · `/sudden-motion-sensor-status` · `/mac-sms` · `/mac-sudden-motion` · `/mac-suddenmotion` · `/mac-sudden-motion-sensor` · `/mac-sms-status` · `/mac-sudden-motion-status` · `view sms` · `see sudden motion` · `show me the sms status` · `open sudden-motion` · `list sudden motion sensor` · `sms status` · `is sudden motion on` · `is sms enabled` · `what's my sms` · `what's the sudden motion` — Sudden Motion Sensor from `pmset -g custom` Battery/AC `sms` (+ active `pmset -g`; often absent on Apple Silicon / SSDs) (no LLM; bare `sms` / `sudden motion` / `sudden motion sensor` stay with the agent; `/systemsleep` · `/system-sleep` · `/sleep` stay System Sleep; `/reducebrightness` · `/reduce-brightness` stay Reduce Brightness; `/halfdim` · `/half-dim` stay Half Dim; `/lessbright` · `/less-bright` stay Less Bright; Wake on Modem Ring stays `/ring` · `/modem-ring`; `why` stays with the agent)\n\
• `/ring` · `/ring-status` · `/ring-state` · `/modem-ring` · `/modem-ring-status` · `/modem-ring-state` · `/modemring` · `/modemring-status` · `/modemring-state` · `/wake-on-ring` · `/wake-on-ring-status` · `/wake-on-ring-state` · `/wakeonring` · `/wakeonring-status` · `/wake-on-modem-ring` · `/wake-on-modem-ring-status` · `/mac-ring` · `/mac-modem-ring` · `/mac-modemring` · `/mac-wake-on-ring` · `/mac-wake-on-modem-ring` · `/mac-ring-status` · `/mac-modem-ring-status` · `view ring` · `see modem ring` · `show me the ring status` · `open modem-ring` · `list wake on ring` · `ring status` · `is modem ring on` · `is ring enabled` · `what's my ring` · `what's the modem ring` — Wake on Modem Ring from `pmset -g custom` Battery/AC `ring` (+ active `pmset -g`; often absent on Apple Silicon) (no LLM; bare `ring` / `modem ring` / `wake on ring` stay with the agent; `/rings` · `/cpu-ring` · `/gpu-ring` · `/ram-ring` · `/freq-ring` · `/temp-ring` stay CPU rings; `/sms` · `/sudden-motion` stay Sudden Motion Sensor; `/womp` · `/wake-for-network` stay Wake for network; `/systemsleep` · `/system-sleep` · `/sleep` stay System Sleep; `why` stays with the agent)\n\
• `/sleepdisabled` · `/sleepdisabled-status` · `/sleepdisabled-state` · `/sleep-disabled` · `/sleep-disabled-status` · `/sleep-disabled-state` · `/sleepdisable` · `/sleepdisable-status` · `/sleepdisable-state` · `/disablesleep` · `/disablesleep-status` · `/disablesleep-state` · `/disable-sleep` · `/disable-sleep-status` · `/disable-sleep-state` · `/mac-sleepdisabled` · `/mac-sleep-disabled` · `/mac-sleepdisable` · `/mac-disablesleep` · `/mac-disable-sleep` · `/mac-sleepdisabled-status` · `/mac-sleep-disabled-status` · `view sleepdisabled` · `see sleep disabled` · `show me the sleepdisabled status` · `open sleep-disabled` · `list disable sleep` · `sleepdisabled status` · `is sleep disabled` · `is sleepdisabled enabled` · `what's my sleepdisabled` · `what's the sleep disabled` — Sleep Disabled from `pmset -g custom` Battery/AC `SleepDisabled` (+ active `pmset -g`; often absent on Apple Silicon) (no LLM; bare `sleepdisabled` / `sleep disabled` / `disable sleep` stay with the agent; `/systemsleep` · `/system-sleep` · `/sleep` stay System Sleep; `/ring` · `/modem-ring` stay Wake on Modem Ring; `/displaysleep` · `/display-sleep` stay Display Sleep; `/disksleep` · `/disk-sleep` stay Disk Sleep; `/norestoresleep` · `/no-restore-sleep` stay No Restore Sleep; Sleep assertions stay `/assertions` · `/sleep-preventers`; `why` stays with the agent)\n\
• `/assertions` · `/assertions-status` · `/assertions-state` · `/assertion` · `/assertion-status` · `/assertion-state` · `/sleep-assertions` · `/sleep-assertions-status` · `/sleep-assertions-state` · `/sleepassertions` · `/sleepassertions-status` · `/sleep-preventers` · `/sleep-preventers-status` · `/sleep-preventers-state` · `/sleeppreventers` · `/sleeppreventers-status` · `/preventers` · `/preventers-status` · `/preventers-state` · `/preventer` · `/preventer-status` · `/who-keeps-awake` · `/who-keeps-awake-status` · `/keeps-awake` · `/keeps-awake-status` · `/mac-assertions` · `/mac-assertion` · `/mac-sleep-assertions` · `/mac-sleep-preventers` · `/mac-preventers` · `/mac-who-keeps-awake` · `/mac-assertions-status` · `/mac-sleep-preventers-status` · `view assertions` · `see sleep preventers` · `show me the assertions status` · `open sleep-preventers` · `list preventers` · `assertions status` · `is sleep prevented` · `what's my assertions` · `what's the sleep preventers` — Sleep assertions from `pmset -g assertions` (who keeps the Mac awake) (no LLM; bare `assertions` / `sleep preventers` / `preventers` / `who keeps awake` stay with the agent; `/systemsleep` · `/system-sleep` · `/sleep` stay System Sleep; `/sleepdisabled` · `/sleep-disabled` stay Sleep Disabled; `/displaysleep` · `/display-sleep` stay Display Sleep; `/disksleep` · `/disk-sleep` stay Disk Sleep; `/norestoresleep` · `/no-restore-sleep` stay No Restore Sleep; `/assertionslog` SoftDisabled → Sleep assertions snapshot here; `why` stays with the agent)\n\
• `/assertionslog` · `/assertionslog-status` · `/assertionslog-state` · `/assertions-log` · `/assertions-log-status` · `/pmset-assertionslog` · `/pm-assertionslog` · `/sleep-assertionslog` · `/mac-assertionslog` · `/mac-assertions-log` · `view assertionslog` · `see assertions log` · `open assertionslog` · `list assertionslog` · `assertionslog status` · `is assertionslog ok` · `what's my assertionslog` · `what's the assertionslog` — SoftDisabled streaming `pmset -g assertionslog` (no LLM; returns Sleep assertions snapshot like `/assertions` · `/sleep-preventers` + `/systemsleep` · `/sleep` tip; bare `assertionslog` / `assertions log` stay with the agent; `/assertions` · `/sleep-preventers` stay the snapshot; `/systemsleep` · `/sleep` stay System Sleep; `/rawlog` SoftDisabled stays Raw battery log; `why` stays with the agent)\n\
• `/powersched` · `/powersched-status` · `/powersched-state` · `/power-sched` · `/power-sched-status` · `/power-sched-state` · `/power-schedule` · `/power-schedule-status` · `/power-schedule-state` · `/powerschedule` · `/powerschedule-status` · `/powerschedule-state` · `/pmset-sched` · `/pmset-sched-status` · `/pmset-schedule` · `/pmset-schedule-status` · `/scheduled-power` · `/scheduled-power-status` · `/scheduledpower` · `/scheduledpower-status` · `/mac-powersched` · `/mac-power-sched` · `/mac-power-schedule` · `/mac-powerschedule` · `/mac-pmset-sched` · `/mac-scheduled-power` · `/mac-powersched-status` · `/mac-power-schedule-status` · `view powersched` · `see power schedule` · `show me the powersched status` · `open power-schedule` · `list scheduled power` · `powersched status` · `any power schedule` · `what's my power schedule` · `what's the powersched` — Power schedule from `pmset -g sched` (one-shot + repeating wake/sleep) (no LLM; bare `powersched` / `power schedule` / `scheduled power` stay with the agent; `/schedules` · `/cron` stay Agent Ops jobs; `/assertions` · `/sleep-preventers` stay Sleep assertions; `/systemsleep` · `/system-sleep` · `/sleep` stay System Sleep; `/sleepdisabled` · `/sleep-disabled` stay Sleep Disabled; `why` stays with the agent)\n\
• `/sysload` · `/sysload-status` · `/sysload-state` · `/sys-load` · `/sys-load-status` · `/sys-load-state` · `/pmset-sysload` · `/pmset-sysload-status` · `/pmset-sysload-state` · `/pmsetsysload` · `/pmsetsysload-status` · `/load-level` · `/load-level-status` · `/load-level-state` · `/loadlevel` · `/loadlevel-status` · `/system-load-level` · `/system-load-level-status` · `/systemloadlevel` · `/mac-sysload` · `/mac-sys-load` · `/mac-load-level` · `/mac-pmset-sysload` · `/mac-sysload-status` · `/mac-load-level-status` · `view sysload` · `see load level` · `show me the sysload status` · `open load-level` · `list system load level` · `sysload status` · `is sysload ok` · `what's my sysload` · `what's the load level` — System load levels from `pmset -g sysload` (combined / user / battery / thermal) (no LLM; bare `sysload` / `sys load` / `load level` stay with the agent; `/sysloadlog` SoftDisabled → System load snapshot here; `/load` · `/load-1m` · `/load-5m` · `/load-15m` stay Details load averages; `/thermal` · `/heat` stay Heat; `/battery` · `/bat` stay Bat %; `/powersched` · `/power-schedule` stay Power schedule; `why` stays with the agent)\n\
• `/sysloadlog` · `/sysloadlog-status` · `/sysloadlog-state` · `/sysload-log` · `/sysload-log-status` · `/pmset-sysloadlog` · `/pm-sysloadlog` · `/load-level-log` · `/system-load-log` · `/mac-sysloadlog` · `/mac-sysload-log` · `view sysloadlog` · `see sysload log` · `open sysloadlog` · `list sysloadlog` · `sysloadlog status` · `is sysloadlog ok` · `what's my sysloadlog` · `what's the sysloadlog` — SoftDisabled streaming `pmset -g sysloadlog` (no LLM; returns System load snapshot like `/sysload` · `/load-level` + `/load` · `/thermal` tip; bare `sysloadlog` / `sysload log` stay with the agent; `/sysload` · `/load-level` stay the snapshot; `/load` · `/thermal` stay Details / Heat; `/assertionslog` SoftDisabled stays Sleep assertions log; `why` stays with the agent)\n\
• `/ups` · `/ups-status` · `/ups-state` · `/ups-settings` · `/ups-settings-status` · `/ups-settings-state` · `/upssettings` · `/upssettings-status` · `/pmset-ups` · `/pmset-ups-status` · `/pmset-ups-state` · `/pmsetups` · `/pmsetups-status` · `/uninterruptible-power` · `/uninterruptible-power-status` · `/uninterruptible` · `/uninterruptible-status` · `/mac-ups` · `/mac-ups-status` · `/mac-ups-settings` · `/mac-pmset-ups` · `/mac-uninterruptible-power` · `view ups` · `see ups settings` · `show me the ups status` · `open ups-settings` · `list ups` · `ups status` · `is ups attached` · `what's my ups` · `what's the ups settings` — UPS settings from `pmset -g ups` (haltlevel / haltafter / haltremain) (no LLM; bare `ups` / `ups settings` stay with the agent; `/battery` · `/bat` stay Bat %; `/charger` · `/adapter` stay AC charger; `/sysload` · `/load-level` stay System load; `/powersched` · `/power-schedule` stay Power schedule; `why` stays with the agent)\n\
• `/pmlog` · `/pmlog-status` · `/pmlog-state` · `/pm-log` · `/pm-log-status` · `/pm-log-state` · `/powerlog` · `/powerlog-status` · `/powerlog-state` · `/power-log` · `/power-log-status` · `/power-log-state` · `/powermanagement-log` · `/powermanagement-log-status` · `/powermanagementlog` · `/powermanagementlog-status` · `/pmset-log` · `/pmset-log-status` · `/pmsetlog` · `/pmsetlog-status` · `/sleep-wake-log` · `/sleep-wake-log-status` · `/sleepwakelog` · `/sleepwakelog-status` · `/mac-pmlog` · `/mac-pm-log` · `/mac-powerlog` · `/mac-power-log` · `/mac-powermanagement-log` · `/mac-pmset-log` · `/mac-sleep-wake-log` · `/mac-pmlog-status` · `/mac-powerlog-status` · `view pmlog` · `see power log` · `show me the pmlog status` · `open powerlog` · `list power management log` · `pmlog status` · `is pmlog ok` · `what's my pmlog` · `what's the power log` — Power management log from `pmset -g log` (recent Sleep / Wake / DarkWake / Notification) (no LLM; bare `pmlog` / `power log` / `power management log` stay with the agent; `/logs` stays Debug Log; `/assertions` · `/sleep-preventers` stay Sleep assertions; `/sysload` · `/load-level` stay System load; `/powersched` · `/power-schedule` stay Power schedule; `/ups` · `/ups-settings` stay UPS; `/thermal` · `/heat` stay Heat; `why` stays with the agent)\n\
• `/therm` · `/therm-status` · `/therm-state` · `/pmset-therm` · `/pmset-therm-status` · `/pmset-therm-state` · `/pmsettherm` · `/pmsettherm-status` · `/cpu-speed-limit` · `/cpu-speed-limit-status` · `/cpu-speed-limit-state` · `/cpuspeedlimit` · `/cpuspeedlimit-status` · `/speed-limit` · `/speed-limit-status` · `/speed-limit-state` · `/speedlimit` · `/speedlimit-status` · `/thermal-limits` · `/thermal-limits-status` · `/thermal-limits-state` · `/thermallimits` · `/thermallimits-status` · `/thermal-limit` · `/thermal-limit-status` · `/thermallimit` · `/thermallimit-status` · `/sched-limit` · `/sched-limit-status` · `/scheduler-limit` · `/scheduler-limit-status` · `/mac-therm` · `/mac-therm-status` · `/mac-pmset-therm` · `/mac-cpu-speed-limit` · `/mac-speed-limit` · `/mac-thermal-limits` · `/mac-thermal-limit` · `/mac-sched-limit` · `view therm` · `see cpu speed limit` · `show me the therm status` · `open thermal-limits` · `list speed limit` · `therm status` · `is therm ok` · `what's my therm` · `what's the cpu speed limit` — Thermal / CPU speed limits from `pmset -g therm` (scheduler · speed · available CPUs) (no LLM; bare `therm` / `cpu speed limit` / `thermal limits` stay with the agent; `/thermal` · `/heat` stay Heat; `/thermlog` SoftDisabled → Therm snapshot here; `/pmlog` · `/powerlog` stay Power log; `/sysload` · `/load-level` stay System load; `/ups` · `/ups-settings` stay UPS; `why` stays with the agent)\n\
• `/thermlog` · `/thermlog-status` · `/thermlog-state` · `/therm-log` · `/therm-log-status` · `/pmset-thermlog` · `/pm-thermlog` · `/thermal-log` · `/thermallog` · `/thermal-notifications` · `/mac-thermlog` · `/mac-therm-log` · `view thermlog` · `see therm log` · `open thermlog` · `list thermlog` · `thermlog status` · `is thermlog ok` · `what's my thermlog` · `what's the thermlog` — SoftDisabled streaming `pmset -g thermlog` (no LLM; returns Therm snapshot like `/therm` + `/thermal` · `/heat` tip; bare `thermlog` / `therm log` stay with the agent; `/therm` · `/cpu-speed-limit` stay the snapshot; `/thermal` · `/heat` stay Heat; `/pmlog` stays Power log; `why` stays with the agent)\n\
• `/pmstats` · `/pmstats-status` · `/pmstats-state` · `/pm-stats` · `/pm-stats-status` · `/pm-stats-state` · `/powerstats` · `/powerstats-status` · `/powerstats-state` · `/power-stats` · `/power-stats-status` · `/power-stats-state` · `/sleepstats` · `/sleepstats-status` · `/sleepstats-state` · `/sleep-stats` · `/sleep-stats-status` · `/sleep-stats-state` · `/wakestats` · `/wakestats-status` · `/wakestats-state` · `/wake-stats` · `/wake-stats-status` · `/wake-stats-state` · `/sleep-wake-stats` · `/sleep-wake-stats-status` · `/sleepwakestats` · `/sleepwakestats-status` · `/pmset-stats` · `/pmset-stats-status` · `/pmsetstats` · `/pmsetstats-status` · `/mac-pmstats` · `/mac-pm-stats` · `/mac-powerstats` · `/mac-power-stats` · `/mac-sleep-stats` · `/mac-wake-stats` · `/mac-sleep-wake-stats` · `/mac-pmset-stats` · `/mac-pmstats-status` · `/mac-power-stats-status` · `view pmstats` · `see power stats` · `show me the pmstats status` · `open power-stats` · `list sleep stats` · `pmstats status` · `is pmstats ok` · `what's my pmstats` · `what's the power stats` — Power stats from `pmset -g stats` (Sleep / Dark Wake / User Wake counts) (no LLM; bare `pmstats` / `power stats` / `sleep stats` / `wake stats` stay with the agent; `/pmlog` · `/powerlog` stay Power log; `/darkwakes` · `/dark-wakes` stay Dark Wakes; `/therm` · `/cpu-speed-limit` stay Therm; `/assertions` · `/sleep-preventers` stay Sleep assertions; `/sysload` · `/load-level` stay System load; `/powersched` · `/power-schedule` stay Power schedule; `/ups` · `/ups-settings` stay UPS; `/thermal` · `/heat` stay Heat; `why` stays with the agent)\n\
• `/pmcap` · `/pmcap-status` · `/pmcap-state` · `/pm-cap` · `/pm-cap-status` · `/pm-cap-state` · `/pmset-cap` · `/pmset-cap-status` · `/pmset-cap-state` · `/pmsetcap` · `/pmsetcap-status` · `/power-cap` · `/power-cap-status` · `/power-cap-state` · `/powercap` · `/powercap-status` · `/power-capabilities` · `/power-capabilities-status` · `/powercapabilities` · `/powercapabilities-status` · `/pm-capabilities` · `/pm-capabilities-status` · `/mac-pmcap` · `/mac-pm-cap` · `/mac-pmset-cap` · `/mac-power-cap` · `/mac-power-capabilities` · `/mac-pmcap-status` · `/mac-power-cap-status` · `view pmcap` · `see power capabilities` · `show me the pmcap status` · `open power-cap` · `list power capabilities` · `pmcap status` · `is pmcap ok` · `what's my pmcap` · `what's the power capabilities` — Power capabilities from `pmset -g cap` (supported settings list) (no LLM; bare `pmcap` / `power cap` / `power capabilities` / `pmset cap` stay with the agent; `/pmstats` · `/power-stats` stay Power stats; `/therm` · `/cpu-speed-limit` stay Therm; `/pmlog` · `/powerlog` stay Power log; `/adapter` · `/charger` stay AC charger; `/ram-capacity` · `/disk-capacity` stay size lanes; `/thermal` · `/heat` stay Heat; `why` stays with the agent)\n\
• `/useractivity` · `/useractivity-status` · `/useractivity-state` · `/user-activity` · `/user-activity-status` · `/user-activity-state` · `/pmset-useractivity` · `/pmset-useractivity-status` · `/pmset-useractivity-state` · `/pmsetuseractivity` · `/pmsetuseractivity-status` · `/pmset-user-activity` · `/pmset-user-activity-status` · `/useractivitylevel` · `/useractivitylevel-status` · `/user-activity-level` · `/user-activity-level-status` · `/user-activity-level-state` · `/activity-level` · `/activity-level-status` · `/activity-level-state` · `/activitylevel` · `/activitylevel-status` · `/mac-useractivity` · `/mac-user-activity` · `/mac-pmset-useractivity` · `/mac-user-activity-level` · `/mac-activity-level` · `/mac-useractivity-status` · `/mac-user-activity-status` · `view useractivity` · `see user activity` · `show me the useractivity status` · `open user-activity` · `list activity level` · `useractivity status` · `is useractivity ok` · `what's my user activity` · `what's the activity level` — User activity from `pmset -g useractivity` (Level / MostSignificant / idle hint) (no LLM; bare `useractivity` / `user activity` / `activity level` stay with the agent; `/useractivitylog` SoftDisabled → User activity snapshot here; `/idle-time` · `/screensaver` stay Screensaver idle; `/username` · `/whoami` stay Username; `/pmcap` · `/power-cap` stay Power capabilities; `/pmstats` · `/power-stats` stay Power stats; `why` stays with the agent)\n\
• `/useractivitylog` · `/useractivitylog-status` · `/useractivitylog-state` · `/useractivity-log` · `/useractivity-log-status` · `/pmset-useractivitylog` · `/pm-useractivitylog` · `/activity-level-log` · `/mac-useractivitylog` · `/mac-useractivity-log` · `view useractivitylog` · `see useractivity log` · `open useractivitylog` · `list useractivitylog` · `useractivitylog status` · `is useractivitylog ok` · `what's my useractivitylog` · `what's the useractivitylog` — SoftDisabled streaming `pmset -g useractivitylog` (no LLM; returns User activity snapshot like `/useractivity` · `/activity-level` + `/idle-time` · `/screensaver` · `/whoami` tip; bare `useractivitylog` / `useractivity log` stay with the agent; `/useractivity` · `/activity-level` stay the snapshot; `/idle-time` · `/screensaver` stay Screensaver idle; `/pslog` SoftDisabled stays Power source log; `why` stays with the agent)\n\
• `/pmps` · `/pmps-status` · `/pmps-state` · `/pm-ps` · `/pm-ps-status` · `/pm-ps-state` · `/pmset-ps` · `/pmset-ps-status` · `/pmset-ps-state` · `/pmsetps` · `/pmsetps-status` · `/power-source` · `/power-source-status` · `/power-source-state` · `/powersource` · `/powersource-status` · `/powersource-state` · `/now-drawing` · `/now-drawing-status` · `/now-drawing-state` · `/nowdrawing` · `/nowdrawing-status` · `/drawing-from` · `/drawing-from-status` · `/drawingfrom` · `/drawingfrom-status` · `/ps` · `/ps-status` · `/ps-state` · `/mac-pmps` · `/mac-pm-ps` · `/mac-pmset-ps` · `/mac-power-source` · `/mac-powersource` · `/mac-now-drawing` · `/mac-drawing-from` · `/mac-pmps-status` · `/mac-power-source-status` · `view pmps` · `see power source` · `show me the pmps status` · `open power-source` · `list now drawing` · `pmps status` · `is pmps ok` · `what's my power source` · `what's the now drawing` — Power source from `pmset -g ps` (now drawing + battery row) (no LLM; bare `pmps` / `power source` / `now drawing` stay with the agent; `/battery` · `/bat` stay Bat %; `/adapter` · `/charger` stay AC charger; `/ups` · `/ups-settings` stay UPS; `/useractivity` · `/user-activity` stay User activity; `/processes` · `/top` stay Top Processes; `/pslog` SoftDisabled → Power source snapshot here; `why` stays with the agent)\n\
• `/pslog` · `/pslog-status` · `/pslog-state` · `/ps-log` · `/ps-log-status` · `/pmset-pslog` · `/pm-pslog` · `/power-source-log` · `/powersource-log` · `/mac-pslog` · `/mac-ps-log` · `view pslog` · `see ps log` · `open pslog` · `list pslog` · `pslog status` · `is pslog ok` · `what's my pslog` · `what's the pslog` — SoftDisabled streaming `pmset -g pslog` (no LLM; returns Power source snapshot like `/pmps` · `/ps` + `/battery` · `/bat` tip; bare `pslog` / `ps log` stay with the agent; `/pmps` · `/ps` · `/power-source` stay the snapshot; `/battery` · `/bat` stay Bat %; `/adapter` · `/charger` stay AC charger; `why` stays with the agent)\n\
• `/pmcustom` · `/pmcustom-status` · `/pmcustom-state` · `/pm-custom` · `/pm-custom-status` · `/pm-custom-state` · `/pmset-custom` · `/pmset-custom-status` · `/pmset-custom-state` · `/pmsetcustom` · `/pmsetcustom-status` · `/power-custom` · `/power-custom-status` · `/power-custom-state` · `/powercustom` · `/powercustom-status` · `/power-profiles` · `/power-profiles-status` · `/power-profiles-state` · `/powerprofiles` · `/powerprofiles-status` · `/battery-ac` · `/battery-ac-status` · `/battery-ac-profiles` · `/battery-ac-profiles-status` · `/bat-ac-profiles` · `/bat-ac-profiles-status` · `/mac-pmcustom` · `/mac-pm-custom` · `/mac-pmset-custom` · `/mac-power-custom` · `/mac-power-profiles` · `/mac-battery-ac` · `/mac-battery-ac-profiles` · `/mac-pmcustom-status` · `/mac-power-profiles-status` · `view pmcustom` · `see power profiles` · `show me the pmcustom status` · `open power-custom` · `list power profiles` · `pmcustom status` · `is pmcustom ok` · `what's my pmcustom` · `what's the power profiles` — Power custom profiles from `pmset -g custom` (Battery vs AC diffs) (no LLM; bare `pmcustom` / `power custom` / `power profiles` stay with the agent; per-key soft-state `/powernap` · `/womp` · `/displaysleep` stay put; `/pmcap` · `/power-cap` stay Power capabilities; `/useractivity` · `/user-activity` stay User activity; `/pmps` · `/power-source` stay Power source; `/pmstats` · `/power-stats` stay Power stats; `/adapter` · `/charger` stay AC charger; `why` stays with the agent)\n\
• `/pmadapters` · `/pmadapters-status` · `/pmadapters-state` · `/pm-adapters` · `/pm-adapters-status` · `/pm-adapters-state` · `/pmset-adapters` · `/pmset-adapters-status` · `/pmset-adapters-state` · `/pmsetadapters` · `/pmsetadapters-status` · `/power-adapters` · `/power-adapters-status` · `/power-adapters-state` · `/poweradapters` · `/poweradapters-status` · `/adapters` · `/adapters-status` · `/adapters-state` · `/adapter-list` · `/adapter-list-status` · `/mac-pmadapters` · `/mac-pm-adapters` · `/mac-pmset-adapters` · `/mac-power-adapters` · `/mac-adapters` · `/mac-pmadapters-status` · `/mac-power-adapters-status` · `view pmadapters` · `see power adapters` · `show me the pmadapters status` · `open power-adapters` · `list adapters` · `pmadapters status` · `is pmadapters ok` · `what's my pmadapters` · `what's the power adapters` — Power adapters from `pmset -g adapters` (wattage · description; fallback `pmset -g adapter`) (no LLM; bare `pmadapters` / `power adapters` / `adapters` stay with the agent; `/adapter` · `/charger` stay AC charger; `/pmps` · `/power-source` stay Power source; `/pmcustom` · `/power-profiles` stay Power custom; `/ups` · `/ups-settings` stay UPS; `/battery` · `/bat` stay Bat %; `why` stays with the agent)\n\
• `/pmlive` · `/pmlive-status` · `/pmlive-state` · `/pm-live` · `/pm-live-status` · `/pm-live-state` · `/pmset-live` · `/pmset-live-status` · `/pmset-live-state` · `/pmsetlive` · `/pmsetlive-status` · `/power-live` · `/power-live-status` · `/power-live-state` · `/powerlive` · `/powerlive-status` · `/currently-in-use` · `/currently-in-use-status` · `/currently-in-use-state` · `/in-use` · `/in-use-status` · `/in-use-state` · `/live-settings` · `/live-settings-status` · `/live-power` · `/live-power-status` · `/mac-pmlive` · `/mac-pm-live` · `/mac-pmset-live` · `/mac-power-live` · `/mac-currently-in-use` · `/mac-in-use` · `/mac-pmlive-status` · `/mac-power-live-status` · `view pmlive` · `see power live` · `show me the pmlive status` · `open currently-in-use` · `list live settings` · `pmlive status` · `is pmlive ok` · `what's my pmlive` · `what's the currently in use` — Power live from `pmset -g live` (Currently in use) (no LLM; bare `pmlive` / `power live` / `currently in use` stay with the agent; `/pmeverything` · `/power-everything` stay Power everything; `/pmcustom` · `/power-profiles` stay Power custom; `/pmadapters` · `/power-adapters` stay Power adapters; `/pmps` · `/power-source` stay Power source; `/pmcap` · `/power-cap` stay Power capabilities; `/pmstats` · `/power-stats` stay Power stats; per-key soft-state `/powernap` · `/womp` · `/displaysleep` stay put; `why` stays with the agent)\n\
• `/pmeverything` · `/pmeverything-status` · `/pmeverything-state` · `/pm-everything` · `/pm-everything-status` · `/pm-everything-state` · `/pmset-everything` · `/pmset-everything-status` · `/pmset-everything-state` · `/pmseteverything` · `/pmseteverything-status` · `/power-everything` · `/power-everything-status` · `/power-everything-state` · `/powereverything` · `/powereverything-status` · `/all-power-settings` · `/all-power-settings-status` · `/all-power-settings-state` · `/power-all-settings` · `/power-all-settings-status` · `/power-all-settings-state` · `/mac-pmeverything` · `/mac-pm-everything` · `/mac-pmset-everything` · `/mac-power-everything` · `/mac-all-power-settings` · `/mac-pmeverything-status` · `/mac-power-everything-status` · `view pmeverything` · `see power everything` · `show me the pmeverything status` · `open power-everything` · `list all power settings` · `pmeverything status` · `is pmeverything ok` · `what's my pmeverything` · `what's the all power settings` — Power everything from `pmset -g everything` (section labels + live snapshot) (no LLM; bare `pmeverything` / `power everything` stay with the agent; `/pmlive` · `/power-live` stay Power live; `/pmcustom` · `/power-profiles` stay Power custom; `/pmadapters` · `/power-adapters` stay Power adapters; health `is everything ok` stays put; `why` stays with the agent)\n\
• `/accps` · `/accps-status` · `/accps-state` · `/pmaccps` · `/pmaccps-status` · `/pmaccps-state` · `/pm-accps` · `/pm-accps-status` · `/pm-accps-state` · `/pmset-accps` · `/pmset-accps-status` · `/pmset-accps-state` · `/pmsetaccps` · `/pmsetaccps-status` · `/accessory-power` · `/accessory-power-status` · `/accessory-power-state` · `/accessorypower` · `/accessorypower-status` · `/accessory-batteries` · `/accessory-batteries-status` · `/accessory-batteries-state` · `/accessorybatteries` · `/accessorybatteries-status` · `/accessory-battery` · `/accessory-battery-status` · `/peripheral-batteries` · `/peripheral-batteries-status` · `/bt-batteries` · `/bt-batteries-status` · `/mac-accps` · `/mac-pmaccps` · `/mac-pm-accps` · `/mac-pmset-accps` · `/mac-accessory-power` · `/mac-accessory-batteries` · `/mac-accps-status` · `/mac-accessory-power-status` · `view accps` · `see accessory power` · `show me the accps status` · `open accessory-power` · `list accessory batteries` · `accps status` · `is accps ok` · `what's my accps` · `what's the accessory batteries` — Accessory power from `pmset -g accps` (InternalBattery + BT peripherals) (no LLM; bare `accps` / `accessory power` / `accessory batteries` stay with the agent; `/pmps` · `/power-source` stay Power source; `/battery` · `/bat` stay Bat %; `/ups` · `/ups-settings` stay UPS; `/adapter` · `/charger` stay AC charger; `/pmadapters` · `/power-adapters` stay Power adapters; `why` stays with the agent)\n\
• `/pmuuid` · `/pmuuid-status` · `/pmuuid-state` · `/pm-uuid` · `/pm-uuid-status` · `/pm-uuid-state` · `/pmset-uuid` · `/pmset-uuid-status` · `/pmset-uuid-state` · `/pmsetuuid` · `/pmsetuuid-status` · `/sleep-wake-uuid` · `/sleep-wake-uuid-status` · `/sleep-wake-uuid-state` · `/sleepwake-uuid` · `/sleepwake-uuid-status` · `/sleepwakeuuid` · `/sleepwakeuuid-status` · `/sw-uuid` · `/sw-uuid-status` · `/swuuid` · `/swuuid-status` · `/mac-pmuuid` · `/mac-pm-uuid` · `/mac-pmset-uuid` · `/mac-sleep-wake-uuid` · `/mac-sleepwake-uuid` · `/mac-sw-uuid` · `/mac-pmuuid-status` · `/mac-sleep-wake-uuid-status` · `view pmuuid` · `see sleep wake uuid` · `show me the pmuuid status` · `open sleep-wake-uuid` · `list sleep wake uuid` · `pmuuid status` · `is pmuuid ok` · `what's my pmuuid` · `what's the sleep wake uuid` — Sleep/Wake UUID from `pmset -g uuid` (active sleep cycle) (no LLM; bare `pmuuid` / `sleep wake uuid` stay with the agent; `/uuid` · `/hw-uuid` stay hardware UUID; `/uuidlog` SoftDisabled → active snapshot here; `/pmlog` · `/power-log` stay Power log; `/pmstats` · `/power-stats` stay Power stats; `/assertions` stay Sleep assertions; `why` stays with the agent)\n\
• `/uuidlog` · `/uuidlog-status` · `/uuidlog-state` · `/uuid-log` · `/uuid-log-status` · `/pmset-uuidlog` · `/pm-uuidlog` · `/sleep-wake-uuidlog` · `/mac-uuidlog` · `/mac-uuid-log` · `view uuidlog` · `see uuid log` · `open uuidlog` · `list uuidlog` · `uuidlog status` · `is uuidlog ok` · `what's my uuidlog` · `what's the uuidlog` — SoftDisabled streaming `pmset -g uuidlog` (no LLM; returns active UUID snapshot like `/pmuuid` + `/pmhistory` tip; bare `uuidlog` / `uuid log` stay with the agent; `/pmuuid` · `/sleep-wake-uuid` stay the snapshot; `/pmhistory` stays the timeline; `/uuid` · `/hw-uuid` stay hardware UUID; `why` stays with the agent)\n\
• `/rawbatt` · `/rawbatt-status` · `/rawbatt-state` · `/raw-batt` · `/raw-batt-status` · `/raw-batt-state` · `/pmset-rawbatt` · `/pmset-rawbatt-status` · `/pmset-rawbatt-state` · `/pmsetrawbatt` · `/pmsetrawbatt-status` · `/raw-battery` · `/raw-battery-status` · `/raw-battery-state` · `/rawbattery` · `/rawbattery-status` · `/battery-raw` · `/battery-raw-status` · `/batteryraw` · `/batteryraw-status` · `/mac-rawbatt` · `/mac-raw-batt` · `/mac-pmset-rawbatt` · `/mac-raw-battery` · `/mac-battery-raw` · `/mac-rawbatt-status` · `/mac-raw-battery-status` · `view rawbatt` · `see raw battery` · `show me the rawbatt status` · `open raw-battery` · `list raw battery` · `rawbatt status` · `is rawbatt ok` · `what's my rawbatt` · `what's the raw battery` — Raw battery from `pmset -g rawbatt` (Cap · FCC · Design · Cycles · mA) (no LLM; bare `rawbatt` / `raw battery` stay with the agent; `/battery` · `/bat` stay Bat %; `/cycles` · `/battery-health` stay SPPower cycles; `/battery-time` stays ETA; `/accps` · `/accessory-power` stay Accessory power; `/pmps` · `/power-source` stay Power source; `/rawlog` SoftDisabled → Raw battery snapshot here; `why` stays with the agent)\n\
• `/rawlog` · `/rawlog-status` · `/rawlog-state` · `/raw-log` · `/raw-log-status` · `/pmset-rawlog` · `/pm-rawlog` · `/battery-rawlog` · `/raw-battery-log` · `/mac-rawlog` · `/mac-raw-log` · `view rawlog` · `see raw log` · `open rawlog` · `list rawlog` · `rawlog status` · `is rawlog ok` · `what's my rawlog` · `what's the rawlog` — SoftDisabled streaming `pmset -g rawlog` (no LLM; returns Raw battery snapshot like `/rawbatt` · `/battery-raw` + `/battery` · `/bat` tip; bare `rawlog` / `raw log` stay with the agent; `/rawbatt` · `/battery-raw` stay the snapshot; `/battery` · `/bat` stay Bat %; `/pslog` SoftDisabled stays Power source log; `why` stays with the agent)\n\
• `/systemstate` · `/systemstate-status` · `/systemstate-state` · `/system-state` · `/system-state-status` · `/system-state-state` · `/pmset-systemstate` · `/pmset-systemstate-status` · `/pmset-systemstate-state` · `/pmsetsystemstate` · `/pmsetsystemstate-status` · `/pm-systemstate` · `/pm-systemstate-status` · `/sysstate` · `/sysstate-status` · `/sysstate-state` · `/system-power-state` · `/system-power-state-status` · `/system-capabilities` · `/system-capabilities-status` · `/mac-systemstate` · `/mac-system-state` · `/mac-pmset-systemstate` · `/mac-sysstate` · `/mac-system-power-state` · `/mac-system-capabilities` · `/mac-systemstate-status` · `/mac-sysstate-status` · `view systemstate` · `see system state` · `show me the systemstate status` · `open system-state` · `list system capabilities` · `systemstate status` · `is systemstate ok` · `what's my systemstate` · `what's the system state` — System state from `pmset -g systemstate` (power state + CPU/Graphics/Audio/Network caps) (no LLM; bare `systemstate` / `system state` / `sysstate` stay with the agent; `/pmcap` · `/power-capabilities` stay Power capabilities; `/sysload` · `/load-level` stay System load; `/pmlive` · `/power-live` stay Power live; `/powerstate` · `/iokit-drivers` stay IOKit driver summary; `why` stays with the agent)\n\
• `/battlimit` · `/battlimit-status` · `/battlimit-state` · `/batt-limit` · `/batt-limit-status` · `/batt-limit-state` · `/pmset-battlimit` · `/pmset-battlimit-status` · `/pmset-battlimit-state` · `/pmsetbattlimit` · `/pmsetbattlimit-status` · `/pm-battlimit` · `/pm-battlimit-status` · `/battery-limit` · `/battery-limit-status` · `/battery-limit-state` · `/batterylimit` · `/batterylimit-status` · `/battery-level-limit` · `/battery-level-limit-status` · `/battery-level-limits` · `/battery-level-limits-status` · `/charge-limit` · `/charge-limit-status` · `/charge-limit-state` · `/chargelimit` · `/chargelimit-status` · `/charge-limits` · `/charge-limits-status` · `/mac-battlimit` · `/mac-batt-limit` · `/mac-pmset-battlimit` · `/mac-battery-limit` · `/mac-charge-limit` · `/mac-battery-level-limit` · `/mac-battlimit-status` · `/mac-charge-limit-status` · `view battlimit` · `see battery limit` · `show me the battlimit status` · `open charge-limit` · `list battery level limits` · `battlimit status` · `is battlimit ok` · `what's my battlimit` · `what's the charge limit` — Battery charge limit from `pmset -g battlimit` (lower/upper % or none set) (no LLM; bare `battlimit` / `battery limit` / `charge limit` stay with the agent; `/battery` · `/bat` stay Bat %; `/cycles` · `/battery-health` stay SPPower cycles; `/battery-time` stays ETA; `/rawbatt` stays Raw battery; `/accps` · `/accessory-power` stay Accessory power; `why` stays with the agent)\n\
• `/userclients` · `/userclients-status` · `/userclients-state` · `/user-clients` · `/user-clients-status` · `/user-clients-state` · `/pmset-userclients` · `/pmset-userclients-status` · `/pmset-userclients-state` · `/pmsetuserclients` · `/pmsetuserclients-status` · `/pm-userclients` · `/pm-userclients-status` · `/power-clients` · `/power-clients-status` · `/power-clients-state` · `/powerclients` · `/powerclients-status` · `/pm-clients` · `/pm-clients-status` · `/pmclients` · `/pmclients-status` · `/iokit-clients` · `/iokit-clients-status` · `/iokitclients` · `/iokitclients-status` · `/mac-userclients` · `/mac-user-clients` · `/mac-pmset-userclients` · `/mac-power-clients` · `/mac-pm-clients` · `/mac-iokit-clients` · `/mac-userclients-status` · `/mac-power-clients-status` · `view userclients` · `see user clients` · `show me the userclients status` · `open power-clients` · `list user clients` · `userclients status` · `is userclients ok` · `what's my userclients` · `what's the power clients` — Power user-clients from `pmset -g userclients` (hold count · top procs) (no LLM; bare `userclients` / `user clients` / `power clients` stay with the agent; `/useractivity` · `/user-activity` stay User activity; `/assertions` · `/sleep-preventers` stay Sleep assertions; `/tasks` stays process list; `/powerstate` · `/iokit-drivers` stay IOKit driver summary; `why` stays with the agent)\n\
• `/powerstate` · `/powerstate-status` · `/powerstate-state` · `/power-state` · `/power-state-status` · `/power-state-state` · `/pmset-powerstate` · `/pmset-powerstate-status` · `/pmset-powerstate-state` · `/pmsetpowerstate` · `/pmsetpowerstate-status` · `/pm-powerstate` · `/pm-powerstate-status` · `/iokit-powerstate` · `/iokit-powerstate-status` · `/iokitpowerstate` · `/iokitpowerstate-status` · `/iokit-drivers` · `/iokit-drivers-status` · `/iokitdrivers` · `/iokitdrivers-status` · `/driver-power-state` · `/driver-power-state-status` · `/driverpowerstate` · `/driverpowerstate-status` · `/mac-powerstate` · `/mac-power-state` · `/mac-pmset-powerstate` · `/mac-iokit-powerstate` · `/mac-iokit-drivers` · `/mac-powerstate-status` · `/mac-iokit-drivers-status` · `view powerstate` · `see power state` · `show me the powerstate status` · `open iokit-drivers` · `list iokit drivers` · `powerstate status` · `is powerstate ok` · `what's my powerstate` · `what's the power state` — IOKit driver power states from `pmset -g powerstate` (driver count · root · top descs · below-max) (no LLM; bare `powerstate` / `power state` / `iokit drivers` stay with the agent; `/powerstatelog` SoftDisabled → Power state snapshot here; `/systemstate` · `/sysstate` stay System state; `/userclients` · `/power-clients` stay Power user-clients; `/assertions` · `/sleep-preventers` stay Sleep assertions; `/tasks` stays process list; `why` stays with the agent)\n\
• `/powerstatelog` · `/powerstatelog-status` · `/powerstatelog-state` · `/powerstate-log` · `/powerstate-log-status` · `/pmset-powerstatelog` · `/pm-powerstatelog` · `/iokit-powerstatelog` · `/mac-powerstatelog` · `/mac-powerstate-log` · `view powerstatelog` · `see powerstate log` · `open powerstatelog` · `list powerstatelog` · `powerstatelog status` · `is powerstatelog ok` · `what's my powerstatelog` · `what's the powerstatelog` — SoftDisabled streaming `pmset -g powerstatelog` (no LLM; returns Power state snapshot like `/powerstate` · `/iokit-drivers` + `/systemstate` · `/sysload` tip; bare `powerstatelog` / `powerstate log` stay with the agent; `/powerstate` · `/iokit-drivers` stay the snapshot; `/systemstate` stays System state; `/sysloadlog` SoftDisabled stays System load log; `why` stays with the agent)\n\
• `/pmhistory` · `/pmhistory-status` · `/pmhistory-state` · `/pm-history` · `/pm-history-status` · `/pm-history-state` · `/pmset-history` · `/pmset-history-status` · `/pmset-history-state` · `/pmsethistory` · `/pmsethistory-status` · `/power-history` · `/power-history-status` · `/power-history-state` · `/powerhistory` · `/powerhistory-status` · `/sleep-wake-history` · `/sleep-wake-history-status` · `/sleep-wake-history-state` · `/sleepwake-history` · `/sleepwake-history-status` · `/sleepwakehistory` · `/sleepwakehistory-status` · `/sw-history` · `/sw-history-status` · `/swhistory` · `/swhistory-status` · `/mac-pmhistory` · `/mac-pm-history` · `/mac-pmset-history` · `/mac-power-history` · `/mac-sleep-wake-history` · `/mac-sleepwake-history` · `/mac-pmhistory-status` · `/mac-power-history-status` · `view pmhistory` · `see power history` · `show me the pmhistory status` · `open power-history` · `list sleep wake history` · `pmhistory status` · `is pmhistory ok` · `what's my pmhistory` · `what's the power history` — Power history from `pmset -g history` (sleep/wake UUID timeline · none yet when disabled) (no LLM; bare `pmhistory` / `power history` / `sleep wake history` stay with the agent; `/pmlog` · `/powerlog` stay Power log; `/pmuuid` · `/sleep-wake-uuid` stay Sleep/Wake UUID; `/pmstats` · `/power-stats` stay Power stats; metrics `history path` / `history size` / `history age` stay put; `why` stays with the agent)\n\
• `/powermode` · `/powermode-status` · `/powermode-state` · `/power-mode` · `/power-mode-status` · `/power-mode-state` · `/mac-powermode` · `/mac-power-mode` · `/mac-powermode-status` · `/mac-power-mode-status` · `view power mode` · `see powermode` · `show me the power mode status` · `open power-mode` · `list powermode` · `powermode status` · `is power mode on` · `is powermode enabled` · `what's my power mode` · `what's the powermode status` — Power Mode from `pmset -g custom` Battery/AC `powermode` (+ active `pmset -g`; 0 = Automatic · 1 = Low Power · 2 = High Power) (no LLM; bare `powermode` / `power mode` stay with the agent; `/lpm` stays Low Power Mode; `/powernap` · `/power-nap` stay Power Nap; `/power` stays the strip; `/watts` · `/power-draw` stay draw; `/lessbright` · `/less-bright` stay Less Bright; `/halfdim` · `/half-dim` stay Half Dim; `why` stays with the agent)\n\
• `/halfdim` · `/halfdim-status` · `/halfdim-state` · `/half-dim` · `/half-dim-status` · `/half-dim-state` · `/half-brightness` · `/half-brightness-status` · `/half-brightness-state` · `/mac-halfdim` · `/mac-half-dim` · `/mac-half-brightness` · `/mac-halfdim-status` · `/mac-half-dim-status` · `view halfdim` · `see half dim` · `show me the halfdim status` · `open half-dim` · `list half brightness` · `halfdim status` · `is half dim on` · `is half brightness enabled` · `what's my halfdim` · `what's the half dim status` — Half Dim from `pmset -g custom` Battery/AC `halfdim` (+ active `pmset -g`; often absent on Apple Silicon) (no LLM; bare `halfdim` / `half dim` / `half brightness` stay with the agent; `/lessbright` · `/less-bright` stay Less Bright; `/displaysleep` · `/display-sleep` stay Display Sleep; `/powermode` · `/power-mode` stay Power Mode; `/dim-display` stays Less Bright; `/hibernatefile` · `/sleepimage` stay Hibernate file; `/standbydelay` · `/standby-delay` stay Standby delay; `/autopoweroff` · `/auto-power-off` stay Auto Power Off; `why` stays with the agent)\n\
• `/ip` · `/local-ip` · `/lan-ip` · `/ipv4` · `/primary-ip` · `/en0` · `view local ip` · `see lan ip` · `show me the local ip` · `open ipv4` · `list local ip` · `local ip` · `lan ip` · `what's my local ip` · `view ip` — primary local LAN IPv4 from default-route iface + ipconfig (no LLM; bare `ip` / `what's my ip` / public·wan·external stay with the agent; `/hostname` stays ComputerName; `why` stays with the agent)\n\
• `/gateway` · `/default-gateway` · `/router` · `/gw` · `/default-route` · `/router-ip` · `/gateway-ip` · `view default gateway` · `see gateway ip` · `show me the default gateway` · `open router` · `list gateway` · `default gateway` · `router ip` · `what's my gateway` · `what's the default gateway` — default IPv4 gateway from `route -n get default` (no LLM; Discord `/discord` · `gateway status` · `gateway ready` stay Discord; bare `gateway` / bare `router` stay with the agent; `/ip` stays LAN address; `why` stays with the agent)\n\
• `/dns` · `/dns-servers` · `/dns-server` · `/nameserver` · `/nameservers` · `/ns` · `/resolver` · `view dns servers` · `see nameserver` · `show me the dns` · `open dns servers` · `list nameservers` · `dns servers` · `dns server` · `what's my dns` · `what's my dns servers` · `which dns` — DNS nameservers from the first `scutil --dns` resolver (no LLM; bare `dns` / lookup·resolve·dig·flush stay with the agent; `/gateway` stays default route; `/ip` stays LAN address; `why` stays with the agent)\n\
• `/wifi` · `/wi-fi` · `/ssid` · `/wifi-ssid` · `/wifi-network` · `/airport` · `/wlan` · `view wifi` · `see ssid` · `show me the wifi` · `open wifi network` · `list ssid` · `wifi network` · `wifi name` · `what's my wifi` · `what's my ssid` · `which wifi` · `what wifi am i on` — current Wi-Fi SSID from `networksetup -getairportnetwork` (no LLM; bare `wifi` / `ssid` / password·settings·enable·disable stay with the agent; `/ip` stays LAN address; `/dns` stays nameservers; `/gateway` stays default route; `why` stays with the agent)\n\
• `/mac-address` · `/mac-addr` · `/ether` · `/ethernet` · `/ethernet-address` · `/hw-address` · `/hardware-address` · `/link-address` · `/en0-mac` · `view mac address` · `see ethernet address` · `show me the mac address` · `open ether` · `list ethernet` · `mac address` · `ethernet address` · `what's my mac address` · `which mac address` — primary interface MAC from default-route iface + `ifconfig ether` (no LLM; bare `mac` / `ether` / `ethernet` / `address` stay with the agent; `/mac-model` · `what's my mac` stay marketing name · machine model; `/serial` stays hardware serial; `/wifi` stays SSID; `/ip` stays LAN address; `why` stays with the agent)\n\
• `/mtu` · `/if-mtu` · `/iface-mtu` · `/interface-mtu` · `/link-mtu` · `/en0-mtu` · `/network-mtu` · `view mtu` · `see interface mtu` · `show me the mtu` · `open mtu` · `list mtu` · `mtu size` · `interface mtu` · `what's my mtu` · `what's the mtu` · `which mtu` — primary interface MTU from default-route iface + `ifconfig` (no LLM; bare `mtu` stays with the agent; `/mac-address` stays ethernet address; `/ip` stays LAN address; `/wifi` stays SSID; `why` stays with the agent)\n\
• `/netmask` · `/subnet` · `/subnet-mask` · `/network-mask` · `/ip-netmask` · `/lan-netmask` · `/cidr` · `/prefix-len` · `/prefix-length` · `view netmask` · `see subnet mask` · `show me the netmask` · `open subnet` · `list cidr` · `subnet mask` · `network mask` · `what's my netmask` · `what's my subnet mask` · `which netmask` — primary IPv4 netmask · CIDR from default-route iface + `ifconfig` (no LLM; bare `netmask` / `subnet` / `mask` / `cidr` stay with the agent; `/ip` stays LAN address; `/mac-address` stays ethernet; `/wifi` stays SSID; `/mtu` stays MTU; `/gateway` stays default route; `why` stays with the agent)\n\
• `/iface` · `/ifname` · `/if-name` · `/interface` · `/interface-name` · `/default-iface` · `/default-interface` · `/primary-iface` · `/primary-interface` · `/netif` · `/nic` · `view interface` · `see iface` · `show me the default interface` · `open iface` · `list interface` · `default interface` · `primary interface` · `network interface` · `what's my interface` · `which interface` · `what interface am i on` — primary / default-route interface name from `route -n get default` (no LLM; bare `iface` / `interface` / `nic` stay with the agent; `/iface-mtu` · `/interface-mtu` stay MTU; `/en0` stays LAN IP; `/ip` stays LAN address; `/mac-address` stays ethernet; `/mtu` stays MTU; `/netmask` stays subnet; `why` stays with the agent)\n\
• `/broadcast` · `/bcast` · `/ip-broadcast` · `/lan-broadcast` · `/broadcast-addr` · `/broadcast-address` · `/ipv4-broadcast` · `view broadcast` · `see broadcast address` · `show me the broadcast` · `open broadcast` · `list broadcast address` · `broadcast address` · `ip broadcast` · `lan broadcast` · `what's my broadcast` · `what's my broadcast address` · `which broadcast` — primary IPv4 broadcast from default-route iface + `ifconfig` (no LLM; bare `broadcast` / `bcast` stay with the agent; `/ip` stays LAN address; `/netmask` stays subnet mask; `/iface` stays interface name; `/gateway` stays default route; `why` stays with the agent)\n\
• `/link-status` · `/link-state` · `/if-status` · `/iface-status` · `/interface-status` · `/media` · `/link-media` · `/network-media` · `/link-speed` · `/if-speed` · `/iface-speed` · `/network-speed` · `view link status` · `see link speed` · `show me the link status` · `open media` · `list link status` · `link status` · `interface status` · `link speed` · `network speed` · `what's my link status` · `what's my link speed` · `is the link up` — primary link status · media / speed from default-route iface + `ifconfig` (no LLM; bare `status` / `media` / `speed` / `link` stay with the agent; `/link-mtu` stays MTU; `/link-address` stays MAC; `/iface` stays interface name; `/broadcast` stays broadcast; `why` stays with the agent)\n\
• `/cycles` · `/cycle-count` · `/battery-cycles` · `/battery-cycle-count` · `/bat-cycles` · `/battery-health` · `/battery-condition` · `/max-capacity` · `/battery-max-capacity` · `view cycle count` · `see battery cycles` · `show me the cycle count` · `open battery health` · `list cycles` · `cycle count` · `battery cycles` · `battery health` · `what's my cycle count` · `how many battery cycles` — battery cycle count · health · max capacity from `system_profiler SPPowerDataType` (no LLM; bare `cycles` / `health` stay with the agent; `/battery` · `view battery` · `how much battery` stay Bat %; `why` stays with the agent)\n\
• `/charger` · `/ac-charger` · `/adapter` · `/power-adapter` · `/ac-adapter` · `/charger-watts` · `/ac-watts` · `/adapter-watts` · `/charger-wattage` · `/adapter-wattage` · `view charger` · `see adapter` · `show me the charger` · `open charger watts` · `list adapter` · `charger watts` · `ac charger` · `power adapter` · `what's my charger` · `what's my adapter watts` — AC charger connected · wattage · charging from `system_profiler SPPowerDataType` (no LLM; bare `charger` / `adapter` stay with the agent; `/watts` · `how many watts` stay CPU+GPU draw; `/battery` · `is it charging` · `is it plugged in` stay Bat %; `why` stays with the agent)\n\
• `/battery-time` · `/bat-time` · `/time-remaining` · `/time-to-empty` · `/time-to-full` · `/eta-empty` · `/eta-full` · `view battery time` · `see time remaining` · `show me the battery time` · `open time to empty` · `list battery time` · `battery time` · `time remaining` · `time to empty` · `time to full` · `how long until empty` · `how long until full` · `what's my battery time` — battery time-to-empty / time-to-full from the `battery` crate (no LLM; bare `time` / `remaining` stay with the agent; `/battery` · `view battery` · `battery left` · `battery remaining` stay Bat %; `/cycles` stays cycle count · health; `why` stays with the agent)\n\
• `/display` · `/displays` · `/resolution` · `/screen-resolution` · `/display-resolution` · `/display-res` · `/screen-res` · `/pixel-resolution` · `/main-display` · `/screen` · `/screens` · `view display` · `see resolution` · `show me the display` · `open screen resolution` · `list displays` · `display resolution` · `screen resolution` · `what's my resolution` · `what's my display` · `what's my screen resolution` — connected display names · resolutions from `system_profiler SPDisplaysDataType` (no LLM; bare `display` / `resolution` / `screen` stay with the agent; `/gpu` · `view gpu` stay GPU ring; screenshot path/size/age stay screenshots; `view monitors` stays website Monitors; `why` stays with the agent)\n\
• `/gpu-name` · `/gpu-model` · `/gpu-chip` · `/gpu-chipset` · `/chipset` · `/gpu-cores` · `/metal` · `/metal-support` · `view gpu name` · `see gpu model` · `show me the chipset` · `open gpu cores` · `list gpu name` · `gpu name` · `gpu model` · `chipset` · `what gpu` · `what gpu do i have` · `what's my gpu` · `what's my gpu name` · `how many gpu cores` — GPU chipset · cores · Metal from `system_profiler SPDisplaysDataType` (no LLM; bare `gpu` / `view gpu` / `what's the gpu` stay GPU usage ring; `/chip` stays Apple CPU chip; `/display` stays displays; `why` stays with the agent)\n\
• `/vpn` · `/vpn-status` · `/vpn-state` · `/vpn-connection` · `/is-vpn` · `/on-vpn` · `view vpn` · `see vpn status` · `show me the vpn` · `open vpn status` · `list vpn` · `vpn status` · `am i on vpn` · `is vpn connected` · `what's my vpn` · `what's my vpn status` — VPN connection status from `scutil --nc list` (+ utun fallback) (no LLM; bare `vpn` stays with the agent; `/wifi` stays SSID; `/ip` stays LAN; `/link-status` stays primary link; `/signal` stays alerts; `why` stays with the agent)\n\
• `/uuid` · `/hw-uuid` · `/hardware-uuid` · `/platform-uuid` · `/device-uuid` · `/mac-uuid` · `view uuid` · `see hardware uuid` · `show me the uuid` · `open platform uuid` · `list hardware uuid` · `hardware uuid` · `platform uuid` · `what's my uuid` · `what's my hardware uuid` · `what's the platform uuid` — hardware UUID (platform UUID) from `system_profiler` / `ioreg` (no LLM; bare `uuid` stays with the agent; `/serial` stays hardware serial; `/udid` · provisioning UDID stay with the agent; `why` stays with the agent)\n\




• `/free` · `/ssd-free` · `/disk-free` · `/free-space` · `view free space` · `see free space` · `show me how much free space` · `open free space` · `list free space` · `how much free space` · `how much space is left` · `how many gb free` · `how much disk is free` — SSD free bytes (no LLM; `how much disk is used` and bare `free space` / `disk free` stay the % chip; Disk Cleanup stays on `/disk` / `view disk`; `why` stays with the agent)\n\
• `/ssd-size` · `/disk-size` · `/storage-size` · `/ssd-capacity` · `/disk-capacity` · `/storage-capacity` · `/total-ssd` · `/total-disk` · `/total-storage` · `view ssd size` · `see disk capacity` · `show me the ssd size` · `open storage size` · `list disk size` · `how big is the ssd` · `how big is the disk` · `ssd size` · `disk capacity` — SSD total capacity plus used (no LLM; bare `/ssd` / `/storage` / `how much storage` / `view ssd` stay the % chip; `/free` stays free-bytes; `view disk` stays Disk Cleanup; `disk cleanup size` stays the scopes file; `why` stays with the agent)\n\
• `notes age` · `how old are notes` · `memory folder age` · `notes folder age` — notes folder last write age (newest file mtime; no list dump; does not steal `memory path` / `notes path` / `notes size` / `memory.md age` / bare `memory age`)\n\
• `memory path` · `notes path` · `where are notes` · `notes folder` — `~/.mac-stats/agents/notes/` + `memory.md` (config only; no list/save; `notes size` / `notes age` for disk use / mtime)\n\
• `memory.md size` · `curated memory size` · `how big is memory.md` · `memory file size` — curated `agents/memory.md` size on disk (stat only; no dump; does not steal `memory.md path` / `memory.md age` / `notes size` / bare `memory size`)\n\
• `memory.md age` · `curated memory age` · `how old is memory.md` · `when was memory.md updated` — curated `agents/memory.md` last write age (mtime; no dump; does not steal `memory.md path` / `memory.md size` / notes folder / bare `memory age`)\n\
• `memory.md path` · `where is memory.md` · `curated memory path` — curated `agents/memory.md` only (config only; no dump/edit; `memory.md size` / `memory.md age` for bytes / mtime; does not steal `memory path` / notes folder)\n\
• `soul size` · `soul.md size` · `how big is soul` · `soul file size` — soul.md file size on disk (stat only; no dump; does not steal `soul path` / `soul age` / mood / agents)\n\
• `soul age` · `soul.md age` · `how old is soul` · `when was soul updated` — soul.md last write age (mtime; no dump; does not steal `soul path` / `soul size` / mood / agents)\n\
• `soul path` · `where is soul.md` · `soul file path` — shared `agents/soul.md` (config only; no dump/edit; `soul size` / `soul age` for bytes / mtime; does not steal `/agents`)\n\
• `mood size` · `mood.md size` · `how big is mood` · `mood file size` — per-agent mood.md size on disk (stat only; no dump; does not steal `mood path` / `mood age` / soul / agents)\n\
• `mood age` · `mood.md age` · `how old is mood` · `when was mood updated` — newest per-agent mood.md last write age (mtime; no dump; does not steal `mood path` / `mood size` / soul / agents)\n\
• `mood path` · `where is mood.md` · `mood file path` — per-agent `agent-<id>/mood.md` (config only; no dump/edit; `mood size` / `mood age` for bytes / mtime; does not steal `/agents`)\n\
• `skill.md size` · `skill file size` · `how big is skill.md` — per-agent skill.md size on disk (stat only; no dump; does not steal `skill.md path` / `skill.md age` / `skills size` / `/skills`)\n\
• `skill.md age` · `skill file age` · `how old is skill.md` · `when was skill.md updated` — newest per-agent skill.md last write age (mtime; no dump; does not steal `skill.md path` / `skill.md size` / `skills age` / mood / soul)\n\
• `skill.md` · `where is skill.md` · `skill file path` — per-agent `agent-<id>/skill.md` (config only; no dump/edit; `skill.md size` / `skill.md age` for bytes / mtime; does not steal `/skills`)\n\
• `testing size` · `testing.md size` · `how big is testing.md` · `testing file size` — per-agent testing.md size on disk (stat only; no dump; does not steal `testing.md path` / `testing.md age` / run tests / `/agents`)\n\
• `testing age` · `testing.md age` · `how old is testing` · `when was testing updated` — newest per-agent testing.md last write age (mtime; no dump; does not steal `testing.md path` / `testing.md size` / skill / mood / soul; does not run tests)\n\
• `testing.md` · `where is testing.md` · `testing path` · `testing file path` — per-agent `agent-<id>/testing.md` (config only; no dump/edit/run; `testing.md size` / `testing.md age` for bytes / mtime; does not steal `/agents`)\n\
• `agent.json size` · `agent config size` · `how big is agent.json` — per-agent agent.json size on disk (stat only; no dump; does not steal `agent.json path` / `agent.json age` / `agents size` / `config.json`)\n\
• `agent.json age` · `agent config age` · `how old is agent.json` · `when was agent.json updated` — newest per-agent agent.json last write age (mtime; no dump; does not steal `agent.json path` / `agent.json size` / agents / config.json)\n\
• `agent.json` · `where is agent.json` · `agent.json path` · `agent config path` — per-agent `agent-<id>/agent.json` (config only; no dump/edit; `agent.json size` / `agent.json age` for bytes / mtime; does not steal `agents path` / `config path`)\n\
• `discord memory size` · `memory-discord size` · `how big is discord memory` · `channel memory size` — Discord channel `memory-discord-*.md` size on disk (stat only; no dump; does not steal `discord memory path` / `discord memory age` / `/knowledge discord` / `memory.md size`)\n\
• `discord memory age` · `memory-discord age` · `how old is discord memory` · `when was discord memory updated` · `channel memory age` — newest `memory-discord-*.md` last write age (mtime; no dump; does not steal `discord memory path` / `discord memory size` / `/knowledge discord`)\n\
• `discord memory path` · `where is discord memory` · `memory-discord path` — Discord channel `memory-discord-<id>.md` under agents/ (config only; no list/dump; `discord memory size` / `discord memory age` for bytes / mtime; does not steal `/knowledge discord`)\n\
• `session memory size` · `session-memory size` · `how big is session memory` — `session-memory-*.md` size on disk (stat only; no dump; does not steal `session memory path` / `session memory age` / `session size` / `/sessions`)\n\
• `session memory age` · `session-memory age` · `how old is session memory` · `when was session memory updated` — newest `session-memory-*.md` last write age (mtime; no dump; does not steal `session memory path` / `session memory size` / `session size` / `/sessions`)\n\
• `session memory path` · `where is session memory` · `session-memory path` — `session/session-memory-<id>-<ts>-<topic>.md` (config only; no list/dump; `session memory size` / `session memory age` for bytes / mtime; does not steal `session path` / `/sessions`)\n\
• `launchagent age` · `how old is the launchagent` · `mac-stats.plist age` · `harness plist age` — LaunchAgent plist last write ages (mtime; no dump; does not steal `launchagent path` / size / load/unload)\n\
• `launchagent size` · `how big is the launchagent` · `mac-stats.plist size` · `harness plist size` — LaunchAgent plist sizes on disk (stat only; no dump; does not steal `launchagent path` / age / load/unload)\n\
• `launchagent path` · `where is launchagent` · `mac-stats.plist` · `harness plist` — `~/Library/LaunchAgents/com.raro42.mac-stats.plist` + overnight harness plist (path only; `launchagent size` / `launchagent age` for bytes / mtime; no load/unload)\n\
• `session age` · `how old are sessions` · `session folder age` · `when was sessions updated` — session folder last write age (newest file mtime; no list dump; does not steal `session path` / size / `session memory age` / `/sessions`)\n\
• `session size` · `how big are sessions` · `session folder size` — session folder size on disk (recursive file bytes; no list dump; does not steal `session path` / `session age` / `/sessions`)\n\
• `session path` · `where is the session folder` · `session directory` — `~/.mac-stats/session/` path (config only; no list/resume; `session size` / `session age` for bytes / mtime)\n\
• `agents age` · `how old are agents` · `agents folder age` · `when was agents updated` — agents folder last write age (newest file mtime; no list dump; does not steal `agents path` / size / `agent.json age` / `/agents`)\n\
• `agents size` · `how big are agents` · `agents folder size` — agents folder size on disk (recursive file bytes; no list dump; does not steal `agents path` / `agents age` / `/agents`)\n\
• `skills age` · `how old are skills` · `skills folder age` · `when was skills updated` — skills folder last write age (newest file mtime; no list dump; does not steal `skills path` / size / `skill.md age` / `/skills`)\n\
• `skills size` · `how big are skills` · `skills folder size` — skills folder size on disk (recursive file bytes; no list dump; does not steal `skills path` / `skills age` / `/skills` / `skill.md size`)\n\
• `plugins age` · `scripts age` · `how old are plugins` · `plugins folder age` · `when was plugins updated` — plugins/scripts folder last write age (newest file mtime; no list dump; does not steal `plugins path` / size / `/plugins`)\n\
• `plugins size` · `scripts size` · `how big are plugins` · `plugins folder size` — plugins/scripts folder size on disk (recursive file bytes; no list dump; does not steal `plugins path` / `plugins age` / `/plugins`)\n\
• `prompts age` · `how old are prompts` · `prompts folder age` · `when was prompts updated` — prompts folder last write age (newest file mtime; no list dump; does not steal `prompts path` / size / planning·execution file ages)\n\
• `prompts size` · `how big are prompts` · `prompts folder size` — prompts folder size on disk (recursive file bytes; no list dump; does not steal `prompts path` / `prompts age` / planning·execution file paths)\n\
• `planning size` · `planning_prompt.md size` · `how big is planning_prompt.md` · `planning prompt size` — planning_prompt.md size on disk (stat only; no dump; does not steal `planning_prompt.md path` / `planning_prompt.md age` / `prompts size`)\n\
• `planning age` · `planning_prompt.md age` · `how old is planning` · `when was planning updated` — planning_prompt.md last write age (mtime; no dump; does not steal `planning_prompt.md path` / `planning_prompt.md size` / `prompts path` / execution)\n\
• `planning_prompt.md` · `where is planning_prompt.md` · `planning prompt path` · `planning path` — `agents/prompts/planning_prompt.md` (config only; no dump/edit; `planning_prompt.md size` / `planning_prompt.md age` for bytes / mtime; does not steal `prompts path`)\n\
• `execution size` · `execution_prompt.md size` · `how big is execution_prompt.md` · `execution prompt size` — execution_prompt.md size on disk (stat only; no dump; does not steal `execution_prompt.md path` / `execution_prompt.md age` / `prompts size`)\n\
• `execution age` · `execution_prompt.md age` · `how old is execution` · `when was execution updated` — execution_prompt.md last write age (mtime; no dump; does not steal `execution_prompt.md path` / `execution_prompt.md size` / `prompts path` / planning)\n\
• `execution_prompt.md` · `where is execution_prompt.md` · `execution prompt path` · `execution path` — `agents/prompts/execution_prompt.md` (config only; no dump/edit; `execution_prompt.md size` / `execution_prompt.md age` for bytes / mtime; does not steal `prompts path`)\n\
• `agents path` · `where is the agents folder` · `agents directory` — `~/.mac-stats/agents/` path (config only; no list/create; `agents size` / `agents age` for disk use / mtime)\n\
• `skills path` · `where is the skills folder` · `skills directory` — `~/.mac-stats/agents/skills/` path (config only; no list/run; `skills size` / `skills age` for disk use / mtime)\n\
• `plugins path` · `scripts path` · `where is the plugins folder` — `~/.mac-stats/scripts/` path (config only; no list/run; `plugins size` / `plugins age` for disk use / mtime)\n\
• `prompts path` · `where is the prompts folder` · `prompts directory` — `~/.mac-stats/agents/prompts/` path (config only; no open/edit; `prompts size` / `prompts age` for disk use / mtime)\n\
• `tmp path` · `where is the tmp folder` · `temp directory` — `~/.mac-stats/tmp/` path (config only; no list/prune; `tmp size` / `tmp age` for bytes / mtime)\n\
• `tmp size` · `how big is tmp` · `tmp folder size` — tmp folder size on disk (recursive file bytes; no list dump; does not steal `tmp path` / `tmp age` / prune)\n\
• `tmp age` · `how old is tmp` · `tmp folder age` · `when was tmp updated` — tmp folder last write age (newest file mtime; no list dump; does not steal `tmp path` / `tmp size` / prune)\n\
• `uploads age` · `how old are uploads` · `uploads folder age` · `when was uploads updated` — uploads folder last write age (newest file mtime; no list dump; does not steal `uploads path` / `uploads size` / upload)\n\
• `uploads size` · `how big are uploads` · `uploads folder size` — uploads folder size on disk (recursive file bytes; no list dump; does not steal `uploads path` / `uploads age` / upload)\n\
• `uploads path` · `where is the uploads folder` · `upload directory` — `~/.mac-stats/uploads/` path (config only; no list/upload; `uploads size` / `uploads age` for bytes / mtime)\n\
• `traces age` · `how old are traces` · `traces folder age` · `when was traces updated` · `cdp traces age` — CDP traces folder last write age (newest file mtime; no list dump; does not steal `traces path` / `traces size` / prune)\n\
• `traces size` · `how big are traces` · `traces folder size` · `cdp traces size` — CDP traces folder size on disk (recursive file bytes; no list dump; does not steal `traces path` / `traces age` / prune)\n\
• `traces path` · `where is the traces folder` · `cdp traces` — `~/.mac-stats/traces/` path (config only; no list/prune; `traces size` / `traces age` for bytes / mtime)\n\
• `pdfs age` · `how old are pdfs` · `pdfs folder age` · `when was pdfs updated` · `pdf exports age` — PDF exports folder last write age (newest file mtime; no list dump; does not steal `pdfs path` / `pdfs size` / save)\n\
• `pdfs size` · `how big are pdfs` · `pdfs folder size` — PDF exports folder size on disk (recursive file bytes; no list dump; does not steal `pdfs path` / `pdfs age` / save)\n\
• `pdfs path` · `where is the pdfs folder` · `pdf directory` — `~/.mac-stats/pdfs/` path (config only; no list/save; `pdfs size` / `pdfs age` for bytes / mtime)\n\
• `browser credentials size` · `browser-credentials.toml size` · `how big are browser credentials` · `browser credentials file size` — browser-credentials.toml file size on disk (stat only; no dump; does not steal `browser credentials path` / `browser credentials age` / storage state / credential accounts)\n\
• `browser credentials age` · `browser-credentials.toml age` · `how old are browser credentials` · `when was browser credentials updated` — browser-credentials.toml last write age (mtime; no dump; does not steal `browser credentials path` / size / storage state / credential accounts)\n\
• `browser credentials path` · `where are browser credentials` · `browser-credentials.toml` — credentials TOML path (config only; no list/edit; `browser credentials size` / `browser credentials age` for bytes / mtime)\n\
• `storage state size` · `browser_storage_state.json size` · `how big are browser cookies` · `browser cookies size` — browser_storage_state.json file size on disk (stat only; no dump; does not steal `storage state path` / `storage state age` / cookie reject / browser credentials)\n\
• `storage state age` · `browser_storage_state.json age` · `how old are browser cookies` · `when was storage state updated` — browser_storage_state.json last write age (mtime; no dump; does not steal `storage state path` / size / cookie reject / browser credentials)\n\
• `storage state path` · `where are browser cookies` · `browser_storage_state.json` — cookie jar path (config only; no list/clear; `storage state size` / `storage state age` for bytes / mtime)\n\
• `browser downloads age` · `how old are browser downloads` · `browser-downloads age` · `when was browser downloads updated` · `cdp downloads age` — CDP download folder last write age (newest file mtime; no list dump; does not steal `browser downloads path` / `browser downloads size` / `/downloads`)\n\
• `browser downloads size` · `how big are browser downloads` · `browser-downloads size` — CDP download folder size on disk (recursive file bytes; no list dump; does not steal `browser downloads path` / `browser downloads age` / `/downloads`)\n\
• `browser downloads path` · `where are browser downloads` · `browser-downloads` — CDP download dir (config only; no list/prune; `browser downloads size` / `browser downloads age` for bytes / mtime; does not steal `/downloads`)\n\
• `cleanup quarantine size` · `how big is quarantine` · `quarantine folder size` — cleanup-quarantine folder size on disk (recursive file bytes; no list dump; does not steal `cleanup quarantine path` / `/disk`)\n\
• `cleanup quarantine path` · `where is cleanup-quarantine` · `quarantine folder` — Disk Cleanup soft-delete dir (config only; no list/prune; `cleanup quarantine size` for disk use; does not steal `/disk`)\n\
• `pinned processes size` · `pinned_processes.json size` · `how big is pinned processes` — pinned_processes.json file size on disk (stat only; no dump; does not steal `pinned processes path` / `pinned processes age` / `/pinned`)\n\
• `pinned processes age` · `pinned_processes.json age` · `how old is pinned processes` · `when was pinned processes updated` — pinned_processes.json last write age (mtime; no dump; does not steal `pinned processes path` / `pinned processes size` / `/pinned`)\n\
• `pinned processes path` · `where is pinned_processes.json` · `pin file path` — Top Processes favorites file (config only; no list/pin; `pinned processes size` / `pinned processes age` for bytes / mtime; does not steal `/pinned`)\n\
• `schedules size` · `schedules.json size` · `how big is schedules` — schedules.json file size on disk (stat only; no dump; does not steal `schedules path` / `schedules age` / `/schedules`)\n\
• `schedules age` · `schedules.json age` · `how old is schedules` · `when was schedules updated` — schedules.json last write age (mtime; no dump; does not steal `schedules path` / `schedules size` / `/schedules`)\n\
• `schedules path` · `where is schedules.json` · `schedule file path` — Jobs/deliveries config file (config only; no list/create; `schedules size` / `schedules age` for bytes / mtime; does not steal `/schedules`)\n\
• `monitors size` · `monitors.json size` · `how big is monitors` — monitors.json file size on disk (stat only; no dump; does not steal `monitors path` / `monitors age` / `/monitors`)\n\
• `monitors age` · `monitors.json age` · `how old is monitors` · `when was monitors updated` — monitors.json last write age (mtime; no dump; does not steal `monitors path` / `monitors size` / `/monitors`)\n\
• `monitors path` · `where is monitors.json` · `monitor file path` — External / website monitors config file (config only; no list/add/check; `monitors size` / `monitors age` for bytes / mtime; does not steal `/monitors`)\n\
• `history size` · `history.json size` · `how big is history` — history.json file size on disk (stat only; no dump; does not steal `history path` / `history age` / chat history)\n\
• `history age` · `history.json age` · `how old is history` · `when was history updated` — history.json last write age (mtime; no dump; does not steal `history path` / `history size` / chat history)\n\
• `history path` · `where is history.json` · `metrics history file` — CPU / metrics sparkline buffer file (config only; no dump/charts; `history size` / `history age` for bytes / mtime; does not steal chat history)\n\
• `disk cleanup size` · `disk_cleanup.json size` · `how big is disk cleanup` — disk_cleanup.json file size on disk (stat only; no dump; does not steal `disk cleanup path` / `disk cleanup age` / `/disk` / quarantine)\n\
• `disk cleanup age` · `disk_cleanup.json age` · `how old is disk cleanup` · `when was disk cleanup updated` — disk_cleanup.json last write age (mtime; no dump; does not steal `disk cleanup path` / `disk cleanup size` / `/disk`)\n\
• `disk cleanup path` · `where is disk_cleanup.json` · `cleanup file path` — Disk Cleanup scopes file (config only; no list/reclaim; `disk cleanup size` / `disk cleanup age` for bytes / mtime; does not steal `/disk`)\n\
• `perplexity last size` · `perplexity_last.json size` · `how big is perplexity last` — perplexity_last.json file size on disk (stat only; no dump; does not steal `perplexity last path` / `perplexity last age` / `/perplexity`)\n\
• `perplexity last age` · `perplexity_last.json age` · `how old is perplexity last` · `when was perplexity last updated` — perplexity_last.json last write age (mtime; no dump; does not steal `perplexity last path` / `perplexity last size` / `/perplexity`)\n\
• `perplexity last path` · `where is perplexity_last.json` · `last search file` — last Perplexity Search cache file (config only; no Top/Snippet dump; `perplexity last size` / `perplexity last age` for bytes / mtime; does not steal `/perplexity`)\n\
• `discord channels size` · `discord_channels.json size` · `how big is discord channels` — discord_channels.json file size on disk (stat only; no dump; does not steal `discord channels path` / `discord channels age` / `/discord`)\n\
• `discord channels age` · `discord_channels.json age` · `how old is discord channels` · `when was discord channels updated` — discord_channels.json last write age (mtime; no dump; does not steal `discord channels path` / `discord channels size` / `/discord`)\n\
• `discord channels path` · `where is discord_channels.json` · `channels.json` — Discord per-channel config file (config only; no list/edit; `discord channels size` / `discord channels age` for bytes / mtime; does not steal `/discord`)\n\
• `delivery awareness size` · `scheduler_delivery_awareness.json size` · `how big is delivery awareness` — scheduler_delivery_awareness.json file size on disk (stat only; no dump; does not steal `delivery awareness path` / `delivery awareness age` / `last delivery` / `/schedules`)\n\
• `delivery awareness age` · `scheduler_delivery_awareness.json age` · `how old is delivery awareness` · `when was delivery awareness updated` — scheduler_delivery_awareness.json last write age (mtime; no dump; does not steal `delivery awareness path` / `delivery awareness size` / `last delivery` / `/schedules`)\n\
• `delivery awareness path` · `where is scheduler_delivery_awareness.json` · `awareness file path` — scheduler Discord delivery log file (config only; no list; `delivery awareness size` / `delivery awareness age` for bytes / mtime; does not steal `last delivery` / `/schedules`)\n\
• `user info size` · `user-info.json size` · `how big is user info` — user-info.json file size on disk (stat only; no dump; does not steal `user info path` / `user info age` / who-am-i)\n\
• `user info age` · `user-info.json age` · `how old is user info` · `when was user info updated` — user-info.json last write age (mtime; no dump; does not steal `user info path` / `user info size` / who-am-i)\n\
• `user info path` · `where is user-info.json` · `user-info path` — Discord display-name map file (config only; no list/edit; `user info size` / `user info age` for bytes / mtime)\n\
• `/processes` · `/processes hot` · `/hot` · `/processes pinned` · `/pinned` · `view processes` · `see processes` · `show me the processes` · `open processes` · `list the processes` · `view hot` · `see hot` · `show me the hot` · `open hot` · `list the hot` · `view pinned` · `see pinned` · `show me the pinned` · `open pinned` · `list the pinned` — Top Processes Hot/Pinned list (exact open only — not rings/strip/details Hot · not pinned path/size/age)\n\
• `what's using the most cpu` · `which process is using the most cpu` · `what's eating the cpu` — one Top CPU process (no LLM; `/processes` stays the list; `hot processes` stays Hot; `how much cpu` stays the CPU ring; `why` stays with the agent)\n\
• `what's using the most ram` · `which process is using the most memory` · `what's eating the ram` — one Top RAM process (no LLM; `/processes` stays the list; `hot processes` stays Hot; `how much ram` stays the % chip; `how big is memory` stays installed RAM; `why` stays with the agent)\n\
• `what's using the most gpu` · `which process is using the most gpu` · `what's eating the gpu` — one Top GPU process (no LLM; `/processes` stays the list; `hot processes` stays Hot; `how much gpu` and `is the gpu hot` stay the GPU ring; `why` stays with the agent)\n\
• `/app-uptime` · `/process-uptime` · `/bot-uptime` · `/mac-stats-uptime` · `view app uptime` · `see process uptime` · `open app uptime` · `list bot uptime` · `how long have you been running` · `app uptime` · `process uptime` — mac-stats process uptime (no LLM; bare `/uptime` / `view uptime` / `what's the uptime` and `how long has the mac been up` stay the Up chip; `why` stays with the agent)\n\
• `/rings` · `/rings hot` · `view rings` · `see rings` · `show me the rings` · `open rings` · `list the rings` — CPU rings All/Hot list (menu-bar amber thresholds; exact open only)\n\
• `/cpu` · `/gpu` · `/freq` · `/temp` · `/cpu-ring` · `/gpu-ring` · `/freq-ring` · `/temp-ring` · `/ram-ring` · `view cpu` · `see cpu` · `show me the cpu` · `open cpu` · `list the cpu` · `view gpu` · `open freq` · `open temp` · `cpu ring` · `gpu ring` · `freq ring` · `temp ring` · `view cpu ring` · `open gpu ring` · `view freq ring` · `open temp ring` · `ram ring` · `how hot` · `is the cpu hot` · `is the gpu hot` · `how much cpu` · `is the cpu high` · `is the cpu busy` · `how much gpu` · `is the gpu high` · `is the gpu busy` · `how fast` · `clock speed` · `is the frequency high` · `/p-core` · `/e-core` · `view p core` · `open e core` · `p core frequency` · `e core frequency` · `how fast are the p cores` · `how fast are the e cores` — CPU · GPU · Freq · Temp · RAM ring chips (slash + `* ring` / `/*-ring` NL; plural `cpu rings` / `view cpu rings` stay `/rings`), plus P-core / E-core clocks (exact open only; not rings / details / cpu window; `why is the cpu hot`, `why is the cpu high`, `why is the gpu high`, `why is the frequency high`, and `why is the p core high` stay with the agent; `how fast is the cpu` / `view freq` stay the Freq ring; strip `/ram` stays the power-strip chip)\n\
• `/strip` · `/strip hot` · `/power` · `view strip` · `see strip` · `show me the strip` · `open strip` · `list the strip` · `view power` · `open power` — power strip All/Hot list (menu-bar amber / attention cues; exact open only)\n\
• `/battery` · `/bat` · `/heat` · `/thermal` · `/lpm` · `/ram` · `/ssd` · `/storage` · `/uptime` · `view battery` · `see battery` · `show me the battery` · `open battery` · `list the battery` · `how much battery` · `battery left` · `is the battery low` · `is it charging` · `is the battery charging` · `is it plugged in` · `how much ram` · `how much memory` · `is the ram high` · `how much disk` · `how much ssd` · `how much storage` · `is the disk full` · `how much power` · `power draw` · `how many watts` · `is the power high` · `/watts` · `/power-draw` · `view watts` · `open power draw` · `show me the watts` · `view heat` · `open thermal` · `is the heat high` · `is the thermal high` · `is it throttling` · `view lpm` · `open ram` · `view ssd` · `view storage` · `open storage` · `open uptime` — power-strip Bat · Heat · LPM · RAM · SSD · Up chips, plus Power watts (`/watts` · `/power-draw` · view/open watts · power draw; not `/power` / bare `power` / `view power` strip / low power mode / disk cleanup / details / path·size·age; `why is the battery low`, `why is it charging`, `why is the ram high`, `why is the disk full`, `why is the power high`, and `why is the heat high` stay with the agent; `is the cpu hot` stays the Temp ring)\n\
• `/details` · `/details hot` · `/load` · `view details` · `see details` · `show me the details` · `open details` · `list the details` · `view load` · `open load` · `is the load high` · `how's the load` · `how high is the load` · `how loaded` · `load 1` · `1-minute load` · `/load-1m` · `view load 1` · `open load 1m` · `/load-5m` · `/load-15m` · `5 minute load` · `15 minute load` · `load 5` · `load 15` · `view load 5` · `open load 15m` — Details Load · RAM · Up, plus Load 1m / 5m / 15m chips (Load≥4 hot; exact open only; `/load` stays the full panel; `load 1` / `view load 1` match `load 5` / `view load 5` chip shape; bare `view load` stays Details; `why is the load high` and `why is the 5 minute load high` stay with the agent)\n\
• `/perplexity` · `/perplexity top` · `/perplexity snippet` · `view perplexity` · `see perplexity` · `show me the perplexity` · `open perplexity` · `list the perplexity` · `view last search` · `open top results` · `list the snippet results` — last Perplexity Top/Snippet list (exact open only — not key / live search / path·size·age)\n\
• `/digest` · `refresh digest` · `run digester` · `rescan digest` — refresh digester (latest.md/json)\n\
• `digest open` · `view digest` · `see digest` · `show me the digest` · `open digest` · `list the digest` · `view open candidates` — cached open candidates (exact open only — no digester spawn; not path/size/age; bare `digest` / `show me digest` still refreshes)\n\
• `digest age` — cached digest timestamp (no digester spawn)\n\
• `digest size` · `how big is the digest` · `latest.json size` — digest `latest.json` size on disk (stat only; no digester spawn)\n\
• `digest.md size` · `latest.md size` · `how big is digest.md` — digest `latest.md` size on disk (stat only; no digester spawn; does not steal `digest size`)\n\
• `digest.md age` · `latest.md age` · `how old is digest.md` · `when was latest.md updated` — digest `latest.md` last write age (mtime; no digester spawn; does not steal `digest age`)\n\
• `scrub memory` — remove polluted memory lines\n\
• `stop` / `cancel` / `interrupt` — interrupt an in-flight run\n\
• `/ops` · `/help` · `view help` · `see help` · `show me the help` · `open help` · `list the help` · `view ops` · `open ops` · `list the ops` — this menu (exact open only — not help me / help with …)\n\
\n\
**Scheduled:** wake-up 06:00 · CHANGELOG hygiene Mondays 10:00 · UI review Wednesdays 11:00 (`docs/041_ui_command_center.md`)",
        slow_ms = OPS_RUNS_SLOW_MS,
    )
}

