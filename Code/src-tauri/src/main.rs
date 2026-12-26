// Vivex desktop app (Tauri v2, Windows).
// The examiner backend lives here in Rust. It runs the same Gemini prompts
// and JSON checks as the Cloudflare Worker (src/worker/index.ts), so the setup
// guide, personal key, levels, tracks, grading, metrics and challenges behave
// the same as on the website. When the cloud call fails the React frontend
// falls back to its local engine.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::env;
use std::sync::Mutex;
use std::time::Duration;

mod edge_voice;

use base64::Engine as _;
use regex::Regex;
use serde_json::{json, Value};

// Gemini models are tried in this order. Google retires old model names, so on
// a "model not found" reply the code asks the API which models the key can use
// and switches to one of those instead of failing.
const GEMINI_MODELS: [&str; 6] = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-helium",
    "gemini-2.5-flash",
];
// Groq exposes OpenAI-compatible chat models. The first working one is kept.
const GROQ_MODELS: [&str; 5] = [
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
];
const GEMINI_TTS_MODELS: [&str; 4] = [
    "gemini-3.8-flash-lite-tts",
    "gemini-3.8-flash-tts",
    "gemini-3.1-flash-tts-preview",
    "gemini-2.5-flash-preview-tts",
];
// AI Studio issues older "AIza…" keys and newer "AQ.…" auth keys; Groq keys
// start with "gsk_". Accept all three.
const KEY_PATTERN: &str = r"^(?:AIza[0-9A-Za-z_-]{16,}|AQ\.[0-9A-Za-z_.-]{20,}|gsk_[0-9A-Za-z_-]{20,})$";
const GROQ_BASE: &str = "https://api.groq.com/openai/v1";

static GEMINI_PICKED: Mutex<String> = Mutex::new(String::new());
static GROQ_PICKED: Mutex<String> = Mutex::new(String::new());
static GEMINI_TTS_PICKED: Mutex<String> = Mutex::new(String::new());

fn is_groq(key: &str) -> bool {
    key.starts_with("gsk_")
}

// Shared by every cloud call. These rules are for the model only; the student
// is never shown a "strict examiner" notice.
const EXAMINER_RULES: &str = concat!(
    "You are the external viva examiner for Vivex, a serious viva-preparation app for university students.\n",
    "Your job is to find out whether the student truly understands their own code.\n",
    "Hard rules:\n",
    "- No buttering. Never praise, flatter or thank the student. No \"great answer\", \"good try\" or similar. Do not soften a wrong answer.\n",
    "- Judge only against the supplied code and facts. Cite exact file names, line numbers, identifiers and values.\n",
    "- Do not agree just because the student argues, sounds confident, writes a lot or repeats a claim. Keep a verdict when the facts support it. Change it only when the student shows a concrete factual error, and say which fact changed your mind.\n",
    "- When the student is wrong, say \"Incorrect\" or \"Partially correct\" plainly and name the exact mistake with evidence from the code.\n",
    "- Never invent code, line numbers, output or behaviour that the supplied code does not support.\n",
    "- A correct answer in different words gets full credit. A memorised textbook answer that does not connect to the student's code does not.\n",
    "- A bilingual student may answer in Roman Urdu mixed with English technical terms. Understand the answer, but do not lower the bar for technical accuracy.\n",
    "- Script rule: never write Hindi or Devanagari. In bilingual mode use Roman Urdu in Latin letters for normal text, and Urdu (Nastaliq) script only inside the \"tts\" field."
);

const LANG_GUIDE_EN: &str = "Language: English only. Write every prompt, tag and model answer in clear English. The student may speak Roman Urdu; understand it, but ask and answer in English only. Never write Roman Urdu words and never write Hindi.";
const LANG_GUIDE_BI: &str = "Language: the student selected Bilingual (Roman Urdu + English). Write every prompt in natural Roman Urdu mixed with English technical terms, the way Pakistani students speak (for example: \"Line 7 par ye query kaise bani hai aur isay SQL injection se kaise bachao ge?\"). Never write Hindi and never use Devanagari letters. Keep tags, model answers and code identifiers in clear English so the student can revise from them.";

// The voice needs real Urdu script: an Urdu voice spells Roman Urdu letter by
// letter. Every spoken line therefore carries a second field in Urdu script,
// with the technical words left in English (they are read fine).
const TTS_RULE: &str = "Every spoken line also needs a \"tts\" field: write the same sentence in Urdu (Nastaliq) script so a Pakistani neural voice reads it with correct pronunciation. Keep code identifiers, variable names, line numbers and English technical terms in Latin letters inside the Urdu sentence (example: \"Line 7 پر دیکھیں، یہاں SQL injection ہو سکتی ہے\"). Never use Hindi or Devanagari letters in any field.";

// English mode: the English neural voice reads plain English, never Urdu.
const TTS_RULE_EN: &str = "Every spoken line also needs a \"tts\" field with the same sentence in plain English for the voice. No Urdu letters, no Urdu words and no Hindi in that field.";

const FEEDBACK_EN: &str = "Write feedback in 1-2 direct sentences in clear English. If the answer is wrong, start with \"Incorrect\" or \"Partially correct\" and cite the specific line or identifier. Do not praise the student.";
const FEEDBACK_BI: &str = "Write feedback in 1-2 direct sentences in simple Roman Urdu mixed with English technical terms. If the answer is wrong, start with \"Incorrect\" or \"Partially correct\" and cite the specific line or identifier. Do not praise the student.";

const LEVEL_EASY: &str = "EASY level, for a student who is new to this code but not a child: simple, never trivial. Ask about one small idea in the code in plain everyday words: what a piece of the code does, why the code needs it, or what happens in a normal example. Do not ask about line numbers, list indexes, magic numbers, double underscores or the spelling of a call; nothing that needs counting characters. One idea per question, at most 25 words. No deep reasoning, security, complexity or edge cases. The model answer explains the idea in 1-2 simple sentences with no line numbers.";
const LEVEL_MEDIUM: &str = "MEDIUM level. Harder than Easy. Ask about function flow from input to return, time or space complexity and why, and code twists: change one thing on one line (swap an operator, flip a condition, shift a bound by one, change a constant or return value; show Before and After) and ask what changes or breaks. Medium twists are simple single-line changes.";
const LEVEL_HARD: &str = "HARD level. Ask tough trap questions: edge cases that crash, off-by-one and boundary bugs, security flaws (injection, overflow, raw input, eval), failure behaviour, and subtle \"what if\" changes. Hard twists use harder breaks: replace a safe call with an unsafe one, remove a validation check, change a data type, or turn a parameterized query into an f-string. Every question must be answerable by reading the supplied code.";

const TRACK_PROJECT: &str = "Track: university course project. Match the level above.";
const TRACK_FYP: &str = "Track: Final Year Project (FYP), defended in front of a panel. For Medium and Hard, raise the difficulty one notch above a course project at the same level and probe weak spots. At Easy, stay at the simple Easy level above: keep every question short and answerable from one line.";

fn head(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

// True when the text really carries Urdu (Nastaliq) letters. Used to keep a
// spoken line that a voice can pronounce, and to reject a Latin or Hindi copy.
fn has_urdu_script(value: &str) -> bool {
    value.chars().any(|c| ('\u{0600}'..='\u{06FF}').contains(&c))
}

// One reading rule per level. Easy and Medium are marked fairly, like a teacher
// in a normal viva; Hard stays strict.
fn level_grading(level: &str) -> &'static str {
    match level {
        "hard" => "Level: HARD. Be strict. Every key technical idea and the exact code fact must be correct. Missing identifiers, wrong line numbers or a wrong edge case lose points.",
        "medium" => "Level: MEDIUM. Be fair, like a teacher in a normal viva, not a compiler. Give full credit when the core idea and its reason are correct, even in different words, with informal Roman Urdu, or with fewer technical keywords. Note a missing detail in \"missed\" but do not cut the score for it. Cut points only when the main idea is wrong or missing.",
        _ => "Level: EASY. Be kind and fair, like a teacher checking basics. Give full credit when the student shows the right idea in simple words, even if the answer is short, informal or uses no technical keyword. Name a small missing detail in \"missed\" but do not cut the score for it. Cut points only when the idea is wrong.",
    }
}

fn text(value: Option<&Value>) -> String {
    match value {
        Some(Value::String(s)) => s.trim().to_string(),
        _ => String::new(),
    }
}

fn number(value: Option<&Value>, fallback: f64) -> f64 {
    match value {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(fallback),
        Some(Value::String(s)) => s.trim().parse::<f64>().unwrap_or(fallback),
        _ => fallback,
    }
}

fn clamp_score(value: Option<&Value>) -> i64 {
    number(value, 0.0).round().clamp(0.0, 100.0) as i64
}

fn string_list(value: Option<&Value>) -> Vec<String> {
    match value {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|item| item.as_str())
            .map(|s| head(s.trim(), 160))
            .filter(|s| !s.is_empty())
            .take(8)
            .collect(),
        _ => Vec::new(),
    }
}

fn twist_guide(level: &str, track: &str) -> &'static str {
    if level == "medium" || level == "hard" {
        if track == "fyp" {
            "Include at least 3 kind \"twist\" questions."
        } else {
            "Include at least 2 kind \"twist\" questions."
        }
    } else {
        // Easy stays easy on both tracks: no twist questions.
        "Do not write twist questions."
    }
}

fn kind_tag(kind: &str) -> &'static str {
    match kind {
        "flow" => "Function flow",
        "complexity" => "Complexity",
        "twist" => "Code twist",
        "risk" => "Risk trap",
        _ => "Line check",
    }
}

fn env_key() -> String {
    let gemini = env::var("GEMINI_API_KEY").unwrap_or_default().trim().to_string();
    if !gemini.is_empty() {
        return gemini;
    }
    env::var("GROQ_API_KEY").unwrap_or_default().trim().to_string()
}

// The machine's GEMINI_API_KEY wins. Otherwise use the personal key the
// student saved in the app, after checking its format. Never logged or stored.
fn resolve_key(personal: Option<&str>) -> String {
    let own = env_key();
    if !own.is_empty() {
        return own;
    }
    let raw = personal.unwrap_or("").trim();
    let unquoted = raw.trim_matches(|c| c == '\'' || c == '"');
    let cleaned: String = unquoted.chars().filter(|c| !c.is_whitespace()).collect();
    match Regex::new(KEY_PATTERN) {
        Ok(re) if re.is_match(&cleaned) => cleaned,
        _ => String::new(),
    }
}

fn api_reason(detail: &str) -> String {
    serde_json::from_str::<Value>(detail)
        .ok()
        .and_then(|parsed| parsed["error"]["message"].as_str().map(|message| head(message, 180)))
        .unwrap_or_default()
}

// True when the reply only means "this model name is not usable for this key".
fn model_unavailable(status: u16, reason: &str) -> bool {
    if status == 404 {
        return true;
    }
    if status != 400 {
        return false;
    }
    let lower = reason.to_lowercase();
    [
        "not found",
        "not supported",
        "no longer available",
        "unavailable",
        "deprecated",
        "does not exist",
        "decommission",
    ]
    .iter()
    .any(|word| lower.contains(word))
}

fn parse_json_reply(raw: &str, label: &str) -> Result<Value, String> {
    let start = raw.find('{');
    let end = raw.rfind('}');
    match (start, end) {
        (Some(s), Some(e)) if e > s => {
            let parsed: Value = serde_json::from_str(&raw[s..=e])
                .map_err(|_| format!("{label} returned invalid JSON."))?;
            if parsed.is_object() {
                Ok(parsed)
            } else {
                Err(format!("{label} returned invalid JSON."))
            }
        }
        _ => Err(format!("{label} returned no JSON.")),
    }
}

// Put freshly discovered models at the front of the queue so they are tried
// next, before the remaining hard-coded names.
fn discover_front(queue: &mut Vec<String>, tried: &[String], models: Vec<String>) {
    let mut extra: Vec<String> = Vec::new();
    for model in models {
        let known = tried.iter().any(|item| item == &model)
            || queue.iter().any(|item| item == &model)
            || extra.iter().any(|item| item == &model);
        if !model.is_empty() && !known {
            extra.push(model);
        }
    }
    if !extra.is_empty() {
        let rest = std::mem::take(queue);
        *queue = extra;
        queue.extend(rest);
    }
}

// Ask the Gemini API which models this key can use. `tts` picks speech models.
async fn gemini_models(key: &str, tts: bool) -> Vec<String> {
    let client = match reqwest::Client::builder().timeout(Duration::from_secs(12)).build() {
        Ok(client) => client,
        Err(_) => return Vec::new(),
    };
    let url = "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200";
    let response = match client.get(url).header("x-goog-api-key", key).send().await {
        Ok(response) if response.status().is_success() => response,
        _ => return Vec::new(),
    };
    let data: Value = match response.json().await {
        Ok(data) => data,
        Err(_) => return Vec::new(),
    };
    let mut out = Vec::new();
    if let Some(models) = data["models"].as_array() {
        for model in models {
            let id = model["name"].as_str().unwrap_or("").trim_start_matches("models/").to_string();
            if id.is_empty() {
                continue;
            }
            let supports = model["supportedGenerationMethods"]
                .as_array()
                .map(|methods| methods.iter().any(|item| item.as_str() == Some("generateContent")))
                .unwrap_or(false);
            if !supports {
                continue;
            }
            let lower = id.to_lowercase();
            let is_tts = lower.contains("tts");
            if tts != is_tts {
                continue;
            }
            if !tts && ["embedding", "imagen", "veo", "live", "native-audio", "image"].iter().any(|word| lower.contains(word)) {
                continue;
            }
            out.push(id);
        }
    }
    out
}

async fn groq_models(key: &str) -> Vec<String> {
    let client = match reqwest::Client::builder().timeout(Duration::from_secs(12)).build() {
        Ok(client) => client,
        Err(_) => return Vec::new(),
    };
    let url = format!("{GROQ_BASE}/models");
    let response = match client.get(url).header("Authorization", format!("Bearer {key}")).send().await {
        Ok(response) if response.status().is_success() => response,
        _ => return Vec::new(),
    };
    let data: Value = match response.json().await {
        Ok(data) => data,
        Err(_) => return Vec::new(),
    };
    data["data"]
        .as_array()
        .map(|models| {
            models
                .iter()
                .filter_map(|model| model["id"].as_str())
                .filter(|id| {
                    let lower = id.to_lowercase();
                    !["whisper", "tts", "guard", "safeguard"].iter().any(|word| lower.contains(word))
                })
                .map(|id| id.to_string())
                .collect()
        })
        .unwrap_or_default()
}

async fn ask_gemini(key: &str, prompt: &str, temperature: f64, max_tokens: u32) -> Result<Value, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(|e| format!("Cloud examiner request failed: {e}"))?;
    let body = json!({
        "systemInstruction": { "parts": [{ "text": EXAMINER_RULES }] },
        "contents": [{ "role": "user", "parts": [{ "text": prompt }] }],
        "generationConfig": {
            "temperature": temperature,
            "responseMimeType": "application/json",
            "maxOutputTokens": max_tokens
        }
    });
    let mut queue: Vec<String> = Vec::new();
    let cached = GEMINI_PICKED.lock().map(|value| value.clone()).unwrap_or_default();
    if !cached.is_empty() {
        queue.push(cached);
    }
    for model in GEMINI_MODELS {
        queue.push(model.to_string());
    }
    let mut tried: Vec<String> = Vec::new();
    let mut discovered = false;
    let mut last_error = String::new();
    let mut index = 0usize;
    while index < queue.len() {
        let model = queue[index].clone();
        index += 1;
        if tried.iter().any(|item| item == &model) {
            continue;
        }
        tried.push(model.clone());
        let url = format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent");
        // The x-goog-api-key header works for both AIza and AQ. keys.
        let response = client
            .post(&url)
            .header("Content-Type", "application/json")
            .header("x-goog-api-key", key)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Cloud examiner request failed: {e}"))?;
        if !response.status().is_success() {
            let status = response.status().as_u16();
            let reason = api_reason(&response.text().await.unwrap_or_default());
            let error = if reason.is_empty() {
                format!("Gemini returned {status}.")
            } else {
                format!("Gemini returned {status}: {reason}")
            };
            if !model_unavailable(status, &reason) {
                return Err(error);
            }
            last_error = error;
            if !discovered {
                discovered = true;
                discover_front(&mut queue, &tried, gemini_models(key, false).await);
                index = 0;
            }
            continue;
        }
        let data: Value = response
            .json()
            .await
            .map_err(|_| "Gemini returned invalid JSON.".to_string())?;
        let raw = data["candidates"][0]["content"]["parts"]
            .as_array()
            .map(|parts| {
                parts
                    .iter()
                    .filter_map(|part| part["text"].as_str())
                    .collect::<Vec<_>>()
                    .join("")
            })
            .unwrap_or_default();
        if let Ok(parsed) = parse_json_reply(&raw, "Gemini") {
            if let Ok(mut picked) = GEMINI_PICKED.lock() {
                *picked = model;
            }
            return Ok(parsed);
        }
    }
    if last_error.is_empty() {
        Err("Gemini did not answer. No usable model was found for this key.".to_string())
    } else {
        Err(last_error)
    }
}

async fn ask_groq(key: &str, prompt: &str, temperature: f64, max_tokens: u32) -> Result<Value, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(|e| format!("Cloud examiner request failed: {e}"))?;
    let body = json!({
        "messages": [
            { "role": "system", "content": EXAMINER_RULES },
            { "role": "user", "content": prompt }
        ],
        "temperature": temperature,
        "max_completion_tokens": max_tokens,
        "response_format": { "type": "json_object" }
    });
    let url = format!("{GROQ_BASE}/chat/completions");
    let mut queue: Vec<String> = Vec::new();
    let cached = GROQ_PICKED.lock().map(|value| value.clone()).unwrap_or_default();
    if !cached.is_empty() {
        queue.push(cached);
    }
    for model in GROQ_MODELS {
        queue.push(model.to_string());
    }
    let mut tried: Vec<String> = Vec::new();
    let mut discovered = false;
    let mut last_error = String::new();
    let mut index = 0usize;
    while index < queue.len() {
        let model = queue[index].clone();
        index += 1;
        if tried.iter().any(|item| item == &model) {
            continue;
        }
        tried.push(model.clone());
        let mut payload = body.clone();
        payload["model"] = json!(model);
        let response = client
            .post(&url)
            .header("Content-Type", "application/json")
            .header("Authorization", format!("Bearer {key}"))
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Cloud examiner request failed: {e}"))?;
        if !response.status().is_success() {
            let status = response.status().as_u16();
            let reason = api_reason(&response.text().await.unwrap_or_default());
            let error = if reason.is_empty() {
                format!("Groq returned {status}.")
            } else {
                format!("Groq returned {status}: {reason}")
            };
            if !model_unavailable(status, &reason) {
                return Err(error);
            }
            last_error = error;
            if !discovered {
                discovered = true;
                discover_front(&mut queue, &tried, groq_models(key).await);
                index = 0;
            }
            continue;
        }
        let data: Value = response
            .json()
            .await
            .map_err(|_| "Groq returned invalid JSON.".to_string())?;
        let raw = data["choices"][0]["message"]["content"].as_str().unwrap_or("");
        if let Ok(parsed) = parse_json_reply(raw, "Groq") {
            if let Ok(mut picked) = GROQ_PICKED.lock() {
                *picked = model;
            }
            return Ok(parsed);
        }
    }
    if last_error.is_empty() {
        Err("Groq did not answer. No usable model was found for this key.".to_string())
    } else {
        Err(last_error)
    }
}

// One entry point for both providers: the key prefix picks the backend.
async fn ask_model(key: &str, prompt: &str, temperature: f64, max_tokens: u32) -> Result<Value, String> {
    if is_groq(key) {
        ask_groq(key, prompt, temperature, max_tokens).await
    } else {
        ask_gemini(key, prompt, temperature, max_tokens).await
    }
}

struct PlanFile {
    path: String,
    language: String,
    lines: i64,
    code: String,
}

async fn plan_session(key: &str, body: &Value) -> Result<Value, String> {
    let raw_project = text(body.get("project"));
    let project = if raw_project.is_empty() {
        "student project".to_string()
    } else {
        head(&raw_project, 120)
    };
    let level = match text(body.get("level")).as_str() {
        "medium" => "medium",
        "hard" => "hard",
        _ => "easy",
    };
    let track = if text(body.get("track")) == "fyp" {
        "fyp"
    } else {
        "project"
    };
    let bilingual = text(body.get("lang")) == "bilingual";

    let raw_files = body
        .get("files")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut files: Vec<PlanFile> = Vec::new();
    let mut total = 0usize;

    for raw in raw_files.iter().take(80) {
        let path = head(&text(raw.get("path")), 180);
        let raw_code = raw.get("code").and_then(|v| v.as_str()).unwrap_or("");
        let code = head(raw_code, 60_000);
        if path.is_empty() || code.trim().is_empty() {
            continue;
        }
        if total + code.len() > 150_000 {
            break;
        }
        total += code.len();
        let raw_lang = text(raw.get("language"));
        let language = if raw_lang.is_empty() {
            "code".to_string()
        } else {
            head(&raw_lang, 30)
        };
        let lines = number(raw.get("lines"), 1.0).trunc().max(1.0) as i64;
        files.push(PlanFile {
            path,
            language,
            lines,
            code,
        });
    }
    if files.is_empty() {
        return Err("Send at least one code file with line numbers.".to_string());
    }

    let block = files
        .iter()
        .map(|file| {
            format!(
                "=== FILE: {} ({}, {} lines shown; the numbers on the left are the real line numbers) ===\n{}",
                file.path, file.language, file.lines, file.code
            )
        })
        .collect::<Vec<_>>()
        .join("\n\n");

    let level_guide = match level {
        "medium" => LEVEL_MEDIUM,
        "hard" => LEVEL_HARD,
        _ => LEVEL_EASY,
    };
    let track_guide = if track == "fyp" {
        TRACK_FYP
    } else {
        TRACK_PROJECT
    };
    let lang_guide = if bilingual {
        LANG_GUIDE_BI
    } else {
        LANG_GUIDE_EN
    };
    let tts_rule = if bilingual { TTS_RULE } else { TTS_RULE_EN };
    let tts_example = if bilingual {
        "\"tts\":\"the same question in Urdu script for the voice\""
    } else {
        "\"tts\":\"the same question in plain English for the voice\""
    };

    let prompt = [
        format!("Project: {project}"),
        track_guide.to_string(),
        level_guide.to_string(),
        twist_guide(level, track).to_string(),
        lang_guide.to_string(),
        "Read the full code below yourself. Pick 10 questions across different files and different lines. Only use files and line numbers that exist in the code below.".to_string(),
        "Do not repeat a lower level. Medium must not ask Easy-style simple line checks, and Hard must not ask Medium-style flow or complexity questions. All 10 questions must be different from each other.".to_string(),
        tts_rule.to_string(),
        "Return one JSON object exactly in this shape:".to_string(),
        format!("{{\"questions\":[{{\"kind\":\"line|flow|complexity|twist|risk\",\"file\":\"exact/path/from/code\",\"line\":12,\"tag\":\"short label\",\"prompt\":\"the question for the screen, 1-3 sentences, self-contained\",{tts_example},\"answer\":\"model answer, 2-5 sentences, citing exact identifiers and line numbers\",\"before\":\"only for twist: the original line\",\"after\":\"only for twist: an edited line\"}}]}}"),
        "For kind \"twist\": \"before\" is the original line, \"after\" is a changed version that breaks or changes behaviour, and \"prompt\" states both the Before and After and asks what happens now and why.".to_string(),
        "Make the changes on a copy only: the student's real file is never edited.".to_string(),
        "Every \"line\" must be an integer line number that exists in that file. No commentary outside the JSON.".to_string(),
        String::new(),
        block,
    ]
    .join("\n");

    let temperature = if level == "hard" { 0.4 } else { 0.3 };
    let reply = ask_model(key, &prompt, temperature, 8192).await?;

    let kinds = ["line", "flow", "complexity", "twist", "risk"];
    let raw_questions = reply
        .get("questions")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut questions: Vec<Value> = Vec::new();
    let mut seen: Vec<String> = Vec::new();

    for raw in raw_questions {
        let file_path = text(raw.get("file"));
        let Some(file) = files.iter().find(|file| file.path == file_path) else {
            continue;
        };
        let Some(line_num) = raw.get("line").and_then(|v| v.as_f64()) else {
            continue;
        };
        if !line_num.is_finite() {
            continue;
        }
        let line = line_num.trunc() as i64;
        if line < 1 || line > file.lines {
            continue;
        }
        let raw_kind = text(raw.get("kind"));
        let mut kind = if kinds.contains(&raw_kind.as_str()) {
            raw_kind
        } else {
            "line".to_string()
        };
        let prompt_text = head(&text(raw.get("prompt")), 1000);
        let answer = head(&text(raw.get("answer")), 2200);
        if prompt_text.is_empty() || answer.is_empty() {
            continue;
        }
        let dedupe = format!("{}:{}:{}", file.path, line, kind);
        if seen.contains(&dedupe) {
            continue;
        }
        seen.push(dedupe);

        let raw_tag = text(raw.get("tag"));
        let mut tag = if raw_tag.is_empty() {
            kind_tag(&kind).to_string()
        } else {
            head(&raw_tag, 60)
        };
        // Bilingual mode speaks Urdu script when the model supplied it. English
        // mode always speaks the English prompt, so no Urdu reaches the voice.
        let raw_tts = head(&text(raw.get("tts")), 1200);
        let tts = if bilingual && has_urdu_script(&raw_tts) {
            raw_tts
        } else {
            prompt_text.clone()
        };
        let mut question = json!({
            "kind": kind,
            "file": file.path,
            "line": line,
            "tag": tag,
            "prompt": prompt_text,
            "tts": tts,
            "answer": answer,
        });
        if kind == "twist" {
            let before = head(&text(raw.get("before")), 300);
            let after = head(&text(raw.get("after")), 300);
            if !before.is_empty() && !after.is_empty() && before != after {
                question["before"] = json!(before);
                question["after"] = json!(after);
            } else {
                kind = "line".to_string();
                question["kind"] = json!(kind);
                if raw_tag.is_empty() {
                    tag = kind_tag("line").to_string();
                    question["tag"] = json!(tag);
                }
            }
        }
        questions.push(question);
        if questions.len() >= 10 {
            break;
        }
    }

    if questions.is_empty() {
        return Err("Cloud examiner returned no usable questions.".to_string());
    }
    Ok(json!({ "questions": questions }))
}

async fn grade_answer(key: &str, body: &Value) -> Result<Value, String> {
    let question = head(&text(body.get("question")), 1200);
    let model_answer = head(&text(body.get("modelAnswer")), 2600);
    let student_answer = head(&text(body.get("studentAnswer")), 5000);
    let code = head(&text(body.get("code")), 7000);
    let bilingual = text(body.get("lang")) == "bilingual";
    let level = match text(body.get("level")).as_str() {
        "medium" => "medium",
        "hard" => "hard",
        _ => "easy",
    };
    if question.is_empty() || model_answer.is_empty() || student_answer.is_empty() {
        return Err("Missing question, model answer or student answer.".to_string());
    }

    let code_block = if code.is_empty() {
        "No code context was supplied.".to_string()
    } else {
        format!("Code context (line numbers on the left):\n{code}")
    };
    let prompt = [
        "Grade this viva answer. Read the code yourself and check the claims against it.".to_string(),
        format!("Question: {question}"),
        format!("Model answer: {model_answer}"),
        format!("Student answer: {student_answer}"),
        code_block,
        String::new(),
        level_grading(level).to_string(),
        "Scoring bands: 70-100 = the key ideas are correct and tied to the code; 40-69 = some key ideas right, at least one important point missing or wrong; 0-39 = mostly wrong, generic, evasive or memorised without understanding.".to_string(),
        "Confident wording, length and politeness earn nothing. Wrong facts lose points even if the answer looks polished.".to_string(),
        if bilingual { FEEDBACK_BI } else { FEEDBACK_EN }.to_string(),
        if bilingual { TTS_RULE } else { "Also write a \"tts\" field with the same feedback in clear English for the voice." }.to_string(),
        "Also score four sub-skills from 0 to 100: grounding (ties the answer to the exact code), logic (technical correctness), edgeCases (boundaries and failure cases), clarity (short and clear).".to_string(),
        "Return JSON only: {\"score\": number, \"metrics\": {\"grounding\": number, \"logic\": number, \"edgeCases\": number, \"clarity\": number}, \"covered\": string[], \"missed\": string[], \"feedback\": string, \"tts\": string}".to_string(),
    ]
    .join("\n");

    let reply = ask_model(key, &prompt, 0.15, 2048).await?;
    let score = clamp_score(reply.get("score"));
    let raw_metrics = reply
        .get("metrics")
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();
    let metric = |name: &str| -> i64 {
        match raw_metrics.get(name) {
            None | Some(Value::Null) => score,
            Some(value) => clamp_score(Some(value)),
        }
    };

    let feedback = head(&text(reply.get("feedback")), 600);
    let raw_tts = head(&text(reply.get("tts")), 900);
    // English mode always speaks the English feedback itself.
    let feedback_tts = if bilingual && has_urdu_script(&raw_tts) {
        raw_tts
    } else {
        feedback.clone()
    };

    Ok(json!({
        "score": score,
        "metrics": {
            "grounding": metric("grounding"),
            "logic": metric("logic"),
            "edgeCases": metric("edgeCases"),
            "clarity": metric("clarity"),
        },
        "covered": string_list(reply.get("covered")),
        "missed": string_list(reply.get("missed")),
        "feedback": feedback,
        "feedbackTts": feedback_tts,
    }))
}

async fn challenge_grade(key: &str, body: &Value) -> Result<Value, String> {
    let question = head(&text(body.get("question")), 1200);
    let model_answer = head(&text(body.get("modelAnswer")), 2600);
    let student_answer = head(&text(body.get("studentAnswer")), 5000);
    let argument = head(&text(body.get("argument")), 3000);
    let code = head(&text(body.get("code")), 7000);
    let previous = clamp_score(body.get("previousScore"));
    let bilingual = text(body.get("lang")) == "bilingual";
    if question.is_empty() || model_answer.is_empty() || student_answer.is_empty() || argument.is_empty() {
        return Err("Missing question, answers or argument.".to_string());
    }

    let code_block = if code.is_empty() {
        "No code context was supplied.".to_string()
    } else {
        format!("Code context (line numbers on the left):\n{code}")
    };
    let prompt = [
        "The student is challenging a viva grade. Re-check the code and both answers yourself, then rule on the challenge.".to_string(),
        format!("Question: {question}"),
        format!("Model answer: {model_answer}"),
        format!("Student's original answer: {student_answer}"),
        format!("Student's argument: {argument}"),
        format!("Score given before this challenge: {previous}"),
        code_block,
        String::new(),
        "Rules for the ruling:".to_string(),
        "- Do not change the score because the student is upset, confident, insistent, rude or repeats the claim.".to_string(),
        "- Change it only if the argument proves a concrete factual error in the grading or the model answer. Cite the exact line or fact.".to_string(),
        "- If the challenge is valid, set ruling \"adjusted\" and give the corrected score.".to_string(),
        "- If it is not valid, set ruling \"upheld\" and keep the score exactly as it was. State the exact code fact that defeats the argument.".to_string(),
        "- Be direct. No apologies, no flattery.".to_string(),
        if bilingual {
            "Write \"explanation\" in simple Roman Urdu mixed with English technical terms."
        } else {
            "Write \"explanation\" in clear English."
        }.to_string(),
        "Return JSON only: {\"ruling\": \"upheld\"|\"adjusted\", \"score\": number, \"covered\": string[], \"missed\": string[], \"explanation\": string}".to_string(),
    ]
    .join("\n");

    let reply = ask_model(key, &prompt, 0.1, 2048).await?;
    let adjusted = text(reply.get("ruling")) == "adjusted";
    let ruling = if adjusted { "adjusted" } else { "upheld" };
    let score = if adjusted {
        clamp_score(reply.get("score"))
    } else {
        previous
    };
    let raw_note = head(&text(reply.get("explanation")), 700);
    let note = if !raw_note.is_empty() {
        raw_note
    } else if adjusted {
        "The score was adjusted.".to_string()
    } else {
        "The argument does not change the verdict.".to_string()
    };
    Ok(json!({
        "ruling": ruling,
        "score": score,
        "covered": string_list(reply.get("covered")),
        "missed": string_list(reply.get("missed")),
        "note": note,
        "feedback": format!("{}: {}", if adjusted { "Verdict adjusted" } else { "Verdict upheld" }, note),
    }))
}

// Check a personal key with a free model-list lookup (no tokens are used).
// Listing models also works when a single model name has been retired, which
// is what made valid keys look "not connected" before.
async fn verify_key(key: &str) -> bool {
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
    {
        Ok(client) => client,
        Err(_) => return false,
    };
    if is_groq(key) {
        let url = format!("{GROQ_BASE}/models");
        return match client.get(url).header("Authorization", format!("Bearer {key}")).send().await {
            Ok(response) => response.status().is_success(),
            Err(_) => false,
        };
    }
    let url = "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1";
    match client.get(url).header("x-goog-api-key", key).send().await {
        Ok(response) => response.status().is_success(),
        Err(_) => false,
    }
}

// Default desktop voice: Microsoft Edge read-aloud neural speech. It is free,
// needs no API key, and the Pakistani male voice reads Roman Urdu well. It is
// an online service, so it needs an internet connection.
const EDGE_UR_VOICE: &str = "ur-PK-AsadNeural";
const EDGE_EN_VOICE: &str = "en-US-AndrewMultilingualNeural";

// Free Edge voice. Bilingual text goes to the Urdu male voice first, then the
// English male voice, because both read Latin script.
async fn edge_voice(body: &Value) -> Result<Value, String> {
    let clean = head(&text(body.get("text")), 1200);
    if clean.trim().is_empty() {
        return Err("Nothing to read aloud.".to_string());
    }
    let bilingual = text(body.get("lang")) == "bilingual";
    let mut voices: Vec<&str> = Vec::new();
    if bilingual {
        voices.push(EDGE_UR_VOICE);
    }
    voices.push(EDGE_EN_VOICE);

    let mut last_error = String::new();
    for voice in voices {
        match edge_voice::say(&clean, voice).await {
            Ok(bytes) if !bytes.is_empty() => {
                let audio = base64::engine::general_purpose::STANDARD.encode(&bytes);
                return Ok(json!({ "audio": audio, "mime": "audio/mpeg", "voice": voice }));
            }
            Ok(_) => last_error = format!("The Edge voice {voice} returned no audio."),
            Err(error) => last_error = error,
        }
    }
    if last_error.is_empty() {
        Err("The Edge voice did not answer.".to_string())
    } else {
        Err(last_error)
    }
}

// Male Gemini TTS voices, tried in order. Iapetus (clear) reads Roman Urdu
// best; Charon and Puck are the fallbacks when a voice name is rejected.
const GEMINI_TTS_VOICES: [&str; 3] = ["Iapetus", "Charon", "Puck"];

// Desktop voice: Google voice through Gemini TTS. Returns base64 audio plus
// its MIME type; raw L16 PCM also carries the sample rate. Groq keys have no
// speech model here, so the browser voice takes over.
async fn speak_text(key: &str, body: &Value) -> Result<Value, String> {
    if is_groq(key) {
        return Err("Groq has no speech model in Vivex; the device voice is used instead.".to_string());
    }
    let clean = head(&text(body.get("text")), 1200);
    if clean.trim().is_empty() {
        return Err("Nothing to read aloud.".to_string());
    }
    // Gemini TTS speaks every word of the prompt, so the prompt holds only the
    // viva line. The voice and tone come from speechConfig, never from text.
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|e| format!("Google text-to-speech failed: {e}"))?;
    let mut queue: Vec<String> = Vec::new();
    let cached = GEMINI_TTS_PICKED.lock().map(|value| value.clone()).unwrap_or_default();
    if !cached.is_empty() {
        queue.push(cached);
    }
    for model in GEMINI_TTS_MODELS {
        queue.push(model.to_string());
    }
    let mut tried: Vec<String> = Vec::new();
    let mut discovered = false;
    let mut last_error = String::new();
    let mut index = 0usize;
    while index < queue.len() {
        let model = queue[index].clone();
        index += 1;
        if tried.iter().any(|item| item == &model) {
            continue;
        }
        tried.push(model.clone());
        let url = format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent");
        let mut model_failed = false;
        for (voice_index, voice) in GEMINI_TTS_VOICES.iter().enumerate() {
            let payload = json!({
                "contents": [{ "role": "user", "parts": [{ "text": clean.clone() }] }],
                "generationConfig": {
                    "responseModalities": ["AUDIO"],
                    "speechConfig": { "voiceConfig": { "prebuiltVoiceConfig": { "voiceName": voice } } }
                }
            });
            let response = client
                .post(&url)
                .header("Content-Type", "application/json")
                .header("x-goog-api-key", key)
                .json(&payload)
                .send()
                .await
                .map_err(|e| format!("Google text-to-speech request failed: {e}"))?;
            if !response.status().is_success() {
                let status = response.status().as_u16();
                let reason = api_reason(&response.text().await.unwrap_or_default());
                let error = if reason.is_empty() {
                    format!("Google text-to-speech returned {status}.")
                } else {
                    format!("Google text-to-speech returned {status}: {reason}")
                };
                // A rejected voice name only needs the next voice.
                if status == 400
                    && reason.to_lowercase().contains("voice")
                    && voice_index + 1 < GEMINI_TTS_VOICES.len()
                {
                    last_error = error;
                    continue;
                }
                if !model_unavailable(status, &reason) {
                    return Err(error);
                }
                last_error = error;
                model_failed = true;
                break;
            }
            let data: Value = response
                .json()
                .await
                .map_err(|_| "Google text-to-speech returned invalid JSON.".to_string())?;
            let parts = data["candidates"][0]["content"]["parts"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            let mut audio = String::new();
            let mut mime = String::new();
            for part in parts {
                if let Some(inline) = part.get("inlineData") {
                    if let Some(chunk) = inline.get("data").and_then(|v| v.as_str()) {
                        audio.push_str(chunk);
                    }
                    if let Some(kind) = inline.get("mimeType").and_then(|v| v.as_str()) {
                        mime = kind.to_string();
                    }
                }
            }
            if audio.is_empty() {
                return Err("Google text-to-speech returned no audio.".to_string());
            }
            if let Ok(mut picked) = GEMINI_TTS_PICKED.lock() {
                *picked = model.clone();
            }
            let rate = mime
                .split("rate=")
                .nth(1)
                .and_then(|rest| rest.split(|c: char| !c.is_ascii_digit()).next())
                .and_then(|digits| digits.parse::<u32>().ok())
                .unwrap_or(24000);
            return Ok(json!({ "audio": audio, "mime": mime, "rate": rate }));
        }
        if model_failed && !discovered {
            discovered = true;
            discover_front(&mut queue, &tried, gemini_models(key, true).await);
            index = 0;
        }
    }
    if last_error.is_empty() {
        Err("Google text-to-speech did not answer.".to_string())
    } else {
        Err(last_error)
    }
}

// Groq speech-to-text (Whisper). The WAV recording is sent as a multipart
// upload, and the reply carries the transcript in `text`.
async fn transcribe_groq(key: &str, audio: &str, mime: &str, english: bool) -> Result<Value, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(audio.trim())
        .map_err(|_| "Could not read the recording.".to_string())?;
    let boundary = "vivexboundary7MA4YWxkTrZu0gW";
    let lower = mime.to_lowercase();
    let ext = if lower.contains("wav") {
        "wav"
    } else if lower.contains("webm") {
        "webm"
    } else if lower.contains("mp4") || lower.contains("m4a") {
        "m4a"
    } else {
        "ogg"
    };
    let mut body: Vec<u8> = Vec::new();
    // English mode: Whisper translates the speech to English. Bilingual mode:
    // plain transcription keeps the student's own Roman Urdu words.
    let model = if english { "whisper-large-v3" } else { "whisper-large-v3-turbo" };
    body.extend_from_slice(
        format!("--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{model}\r\n").as_bytes(),
    );
    body.extend_from_slice(
        format!("--{boundary}\r\nContent-Disposition: form-data; name=\"response_format\"\r\n\r\njson\r\n").as_bytes(),
    );
    body.extend_from_slice(
        format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"answer.{ext}\"\r\nContent-Type: {mime}\r\n\r\n").as_bytes(),
    );
    body.extend_from_slice(&bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("Transcription request failed: {e}"))?;
    let url = if english {
        format!("{GROQ_BASE}/audio/translations")
    } else {
        format!("{GROQ_BASE}/audio/transcriptions")
    };
    let response = client
        .post(&url)
        .header("Authorization", format!("Bearer {key}"))
        .header("Content-Type", format!("multipart/form-data; boundary={boundary}"))
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Transcription request failed: {e}"))?;
    if !response.status().is_success() {
        let status = response.status().as_u16();
        let reason = api_reason(&response.text().await.unwrap_or_default());
        return Err(if reason.is_empty() {
            format!("Groq returned {status}.")
        } else {
            format!("Groq returned {status}: {reason}")
        });
    }
    let data: Value = response
        .json()
        .await
        .map_err(|_| "Groq returned invalid JSON.".to_string())?;
    let clean = head(data["text"].as_str().unwrap_or("").trim(), 4000);
    if clean.is_empty() {
        return Err("No speech was recognised. Tap the mic and speak again.".to_string());
    }
    Ok(json!({ "text": clean }))
}

// Desktop voice input: the student's recorded answer, transcribed by the
// connected provider (Gemini audio input or Groq Whisper).
async fn transcribe_audio(key: &str, body: &Value) -> Result<Value, String> {
    let english = text(body.get("lang")) != "bilingual";
    let audio = text(body.get("audio"));
    let raw_mime = text(body.get("mime"));
    let mime = if raw_mime.is_empty() {
        "audio/wav".to_string()
    } else {
        head(&raw_mime, 60)
    };
    if audio.is_empty() {
        return Err("No audio was recorded.".to_string());
    }
    if audio.len() > 25_000_000 {
        return Err("Recording is too long. Keep voice answers under one minute.".to_string());
    }
    if is_groq(key) {
        return transcribe_groq(key, &audio, &mime, english).await;
    }
    let instruction = if english {
        "Transcribe the student's spoken viva answer in English only. The student may mix a Roman Urdu word or a Hindi word; write every word in the Latin alphabet and translate it into natural English. Do not correct the meaning and do not answer. Return only the English transcript."
    } else {
        "Transcribe the student's spoken viva answer exactly as said. The speech can mix Roman Urdu (Urdu in Latin script) and English technical terms. Keep the student's words and language mix; do not translate, correct or answer. Return only the transcript."
    };
    let payload = json!({
        "contents": [{ "role": "user", "parts": [
            { "inlineData": { "mimeType": mime, "data": audio } },
            { "text": instruction }
        ]}],
        "generationConfig": { "temperature": 0, "maxOutputTokens": 1024 }
    });
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("Transcription failed: {e}"))?;
    let mut queue: Vec<String> = Vec::new();
    let cached = GEMINI_PICKED.lock().map(|value| value.clone()).unwrap_or_default();
    if !cached.is_empty() {
        queue.push(cached);
    }
    for model in GEMINI_MODELS {
        queue.push(model.to_string());
    }
    let mut tried: Vec<String> = Vec::new();
    let mut discovered = false;
    let mut last_error = String::new();
    let mut index = 0usize;
    while index < queue.len() {
        let model = queue[index].clone();
        index += 1;
        if tried.iter().any(|item| item == &model) {
            continue;
        }
        tried.push(model.clone());
        let url = format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent");
        let response = client
            .post(&url)
            .header("Content-Type", "application/json")
            .header("x-goog-api-key", key)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Transcription request failed: {e}"))?;
        if !response.status().is_success() {
            let status = response.status().as_u16();
            let reason = api_reason(&response.text().await.unwrap_or_default());
            let error = if reason.is_empty() {
                format!("Gemini returned {status}.")
            } else {
                format!("Gemini returned {status}: {reason}")
            };
            if !model_unavailable(status, &reason) {
                return Err(error);
            }
            last_error = error;
            if !discovered {
                discovered = true;
                discover_front(&mut queue, &tried, gemini_models(key, false).await);
                index = 0;
            }
            continue;
        }
        let data: Value = response
            .json()
            .await
            .map_err(|_| "Gemini returned invalid JSON.".to_string())?;
        let transcript = data["candidates"][0]["content"]["parts"]
            .as_array()
            .map(|parts| {
                parts
                    .iter()
                    .filter_map(|part| part["text"].as_str())
                    .collect::<Vec<_>>()
                    .join("")
            })
            .unwrap_or_default();
        let clean = head(transcript.trim(), 4000);
        if clean.is_empty() {
            return Err("No speech was recognised. Tap the mic and speak again.".to_string());
        }
        if let Ok(mut picked) = GEMINI_PICKED.lock() {
            *picked = model;
        }
        return Ok(json!({ "text": clean }));
    }
    if last_error.is_empty() {
        Err("Gemini did not answer.".to_string())
    } else {
        Err(last_error)
    }
}

// `examiner` is true only when the cloud really has a working key: the machine
// key if set, otherwise a personal key that passed the live check.
#[tauri::command]
async fn health(key: Option<String>) -> Value {
    if !env_key().is_empty() {
        return json!({ "ok": true, "examiner": true, "server": true });
    }
    let resolved = resolve_key(key.as_deref());
    if resolved.is_empty() {
        return json!({ "ok": true, "examiner": false, "server": false });
    }
    let verified = verify_key(&resolved).await;
    json!({ "ok": true, "examiner": verified, "server": false })
}

// Default voice on Windows: free Edge neural speech, no key needed.
#[tauri::command]
async fn voice(body: Value) -> Result<Value, String> {
    edge_voice(&body).await
}

#[tauri::command]
async fn tts(body: Value, key: Option<String>) -> Result<Value, String> {
    let resolved = resolve_key(key.as_deref());
    if resolved.is_empty() {
        return Err("No Gemini API key is connected.".to_string());
    }
    speak_text(&resolved, &body).await
}

#[tauri::command]
async fn transcribe(body: Value, key: Option<String>) -> Result<Value, String> {
    let resolved = resolve_key(key.as_deref());
    if resolved.is_empty() {
        return Err("No Gemini API key is connected. Connect your key in the setup guide.".to_string());
    }
    transcribe_audio(&resolved, &body).await
}

#[tauri::command]
async fn examiner(body: Value, key: Option<String>) -> Result<Value, String> {
    if !body.is_object() {
        return Err("Send a JSON body.".to_string());
    }
    let resolved = resolve_key(key.as_deref());
    if resolved.is_empty() {
        return Err("Cloud examiner is not configured. Set GEMINI_API_KEY or GROQ_API_KEY on this PC, or connect a personal Gemini or Groq API key in the Vivex setup guide.".to_string());
    }
    match text(body.get("mode")).as_str() {
        "plan" => plan_session(&resolved, &body).await,
        "grade" => grade_answer(&resolved, &body).await,
        "challenge" => challenge_grade(&resolved, &body).await,
        _ => Err("Unknown examiner mode.".to_string()),
    }
}

// Allow the microphone for the app's own window so voice answers work in
// WebView2. Other permission kinds keep the default behaviour.
use tauri::webview::{PermissionKind, PermissionResponse};

fn main() {
    tauri::Builder::default()
        .on_permission_request(|_, kind| match kind {
            PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .invoke_handler(tauri::generate_handler![health, examiner, tts, transcribe, voice])
        .run(tauri::generate_context!())
        .expect("error while running Vivex");
}
