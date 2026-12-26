// Free voice: the Microsoft Edge "read aloud" neural speech service. It needs
// no API key and no Microsoft account, only an internet connection. The
// Pakistani male voice `ur-PK-AsadNeural` reads Roman Urdu (Urdu written in
// Latin letters) in one natural voice, so "parhy" is not spelled letter by
// letter. Without internet the app uses the device voice instead.
//
// The service speaks a small WebSocket protocol: connect, send a config frame,
// send the text as SSML, then collect MP3 frames until `turn.end`.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use futures_util::{SinkExt, StreamExt};
use sha2::{Digest, Sha256};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::{HeaderName, HeaderValue};
use tokio_tungstenite::tungstenite::Message;

const TOKEN: &str = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const WSS_URL: &str = "wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1";
// The user agent and this version string must name the same Edge build, or
// the service refuses the connection with 403.
const EDGE_VERSION: &str = "159.0.0.0";
const GEC_VERSION: &str = "1-159.0.4402.55";
const OUTPUT_FORMAT: &str = "audio-24khz-48kbitrate-mono-mp3";
const IDLE_TIMEOUT: Duration = Duration::from_secs(20);
const WINDOWS_EPOCH_OFFSET: u64 = 11_644_473_600;
const COUNTER: AtomicU64 = AtomicU64::new(0);

fn unix_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs())
}

// The service checks a time based signature. It is valid for five minutes, so
// the value is rounded down to a five minute bucket.
fn sec_ms_gec() -> String {
    let mut ticks = unix_seconds() + WINDOWS_EPOCH_OFFSET;
    ticks -= ticks % 300;
    let digest = Sha256::digest(format!("{}{TOKEN}", ticks * 10_000_000));
    digest.iter().map(|byte| format!("{byte:02X}")).collect()
}

// A connection id and a cookie value only have to be unique, not secret.
fn pseudo_hex(bytes: usize) -> String {
    let mut state = unix_seconds()
        .wrapping_mul(1_000_000_007)
        ^ COUNTER.fetch_add(1, Ordering::Relaxed).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    let mut out = String::with_capacity(bytes * 2);
    while out.len() < bytes * 2 {
        state = state
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        out.push_str(&format!("{:02x}", (state >> 33) as u8));
    }
    out
}

fn timestamp() -> String {
    const WEEKDAYS: [&str; 7] = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let secs = unix_seconds();
    let days = (secs / 86_400) as i64;
    // Days since 1970-01-01 to year, month and day.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{} {} {day:02} {year} {:02}:{:02}:{:02} GMT+0000 (Coordinated Universal Time)",
        WEEKDAYS[(days % 7) as usize],
        MONTHS[(month - 1) as usize],
        secs / 3600 % 24,
        secs / 60 % 60,
        secs % 60,
    )
}

fn xml_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            // A control character makes the service close the connection.
            c if c < ' ' && !matches!(c, '\t' | '\n' | '\r') => out.push(' '),
            c => out.push(c),
        }
    }
    out
}

fn config_message() -> String {
    format!(
        "X-Timestamp:{}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n\
         {{\"context\":{{\"synthesis\":{{\"audio\":{{\"metadataoptions\":{{\"sentenceBoundaryEnabled\":false,\"wordBoundaryEnabled\":false}},\"outputFormat\":\"{OUTPUT_FORMAT}\"}}}}}}}}",
        timestamp()
    )
}

fn ssml_message(text: &str, voice: &str) -> String {
    let ssml = format!(
        "<speak version=\"1.0\" xmlns=\"http://www.w3.org/2001/10/synthesis\" \
         xmlns:mstts=\"https://www.w3.org/2001/mstts\" xml:lang=\"en-US\">\
         <voice name=\"{}\"><prosody pitch=\"+0Hz\" rate=\"+0%\" volume=\"+0%\">{}</prosody></voice></speak>",
        xml_escape(voice),
        xml_escape(text)
    );
    format!(
        "X-RequestId:{}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:{}\r\nPath:ssml\r\n\r\n{ssml}",
        pseudo_hex(16),
        timestamp()
    )
}

fn header_path(head: &str) -> String {
    head.split("\r\n")
        .find_map(|line| match line.split_once(':') {
            Some(("Path", value)) => Some(value.trim().to_string()),
            _ => None,
        })
        .unwrap_or_default()
}

// A text frame holds its headers, then an empty line, then the body.
fn text_path(data: &str) -> String {
    let head = data.split("\r\n\r\n").next().unwrap_or(data);
    header_path(head)
}

// A binary frame starts with the length of its headers as a big-endian u16.
fn binary_audio(data: &[u8]) -> Option<&[u8]> {
    if data.len() < 2 {
        return None;
    }
    let n = usize::from(u16::from_be_bytes([data[0], data[1]]));
    let rest = &data[2..];
    if rest.len() < n {
        return None;
    }
    let head = std::str::from_utf8(&rest[..n]).ok()?;
    if header_path(head) == "audio" {
        Some(&rest[n..])
    } else {
        None
    }
}

/// Reads text with one Edge neural voice and returns MP3 audio bytes.
pub async fn say(text: &str, voice: &str) -> Result<Vec<u8>, String> {
    let text = text.trim();
    if text.is_empty() {
        return Err("Nothing to read aloud.".to_string());
    }
    let connector = native_tls::TlsConnector::builder()
        .build()
        .map_err(|error| format!("TLS setup failed: {error}"))?;
    let url = format!(
        "{WSS_URL}?Ocp-Apim-Subscription-Key={TOKEN}&Sec-MS-GEC={}&Sec-MS-GEC-Version={GEC_VERSION}&ConnectionId={}",
        sec_ms_gec(),
        pseudo_hex(16)
    );
    let mut request = url
        .into_client_request()
        .map_err(|error| format!("The Edge voice URL is not valid: {error}"))?;
    let headers = request.headers_mut();
    let mut set = |name: &'static str, value: String| {
        if let (Ok(name), Ok(value)) = (HeaderName::from_bytes(name.as_bytes()), HeaderValue::from_str(&value)) {
            headers.insert(name, value);
        }
    };
    set(
        "User-Agent",
        format!(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{EDGE_VERSION} Safari/537.36 Edg/{EDGE_VERSION}"
        ),
    );
    set("Pragma", "no-cache".to_string());
    set("Cache-Control", "no-cache".to_string());
    set(
        "Origin",
        "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold".to_string(),
    );
    set("Accept-Language", "en-US,en;q=0.9".to_string());
    set("Cookie", format!("MUID={}", pseudo_hex(16).to_uppercase()));

    let (mut socket, _) = tokio_tungstenite::connect_async_tls_with_config(
        request,
        None,
        false,
        Some(tokio_tungstenite::Connector::NativeTls(connector)),
    )
    .await
    .map_err(|error| format!("The Edge voice could not connect: {error}"))?;

    socket
        .send(Message::text(config_message()))
        .await
        .map_err(|error| format!("The Edge voice refused the request: {error}"))?;
    socket
        .send(Message::text(ssml_message(text, voice)))
        .await
        .map_err(|error| format!("The Edge voice refused the request: {error}"))?;

    let mut audio: Vec<u8> = Vec::new();
    loop {
        let message = match tokio::time::timeout(IDLE_TIMEOUT, socket.next()).await {
            Err(_) => return Err("The Edge voice stopped answering.".to_string()),
            Ok(None) => break,
            Ok(Some(Err(error))) => {
                if audio.is_empty() {
                    return Err(format!("The Edge voice failed: {error}"));
                }
                break;
            }
            Ok(Some(Ok(message))) => message,
        };
        match message {
            Message::Text(frame) => {
                if text_path(frame.as_str()) == "turn.end" {
                    break;
                }
            }
            Message::Binary(frame) => {
                if let Some(chunk) = binary_audio(&frame) {
                    audio.extend_from_slice(chunk);
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }
    let _ = socket.close(None).await;

    if audio.is_empty() {
        return Err(format!("The Edge voice {voice} returned no audio."));
    }
    Ok(audio)
}
