//! Talking to the model and speech servers the user runs. Only addresses on this
//! computer or the local network are contacted, and redirects are not followed,
//! so page text cannot be bounced to the internet.

use crate::{tools, AppState, CmdError, CmdResult, VaultView};
use base64::Engine as _;
use core_vault::{
    ai::{self, Message},
    migrator::LocalConfig,
};
use std::time::Duration;
use tauri::State;

const MODEL_TIMEOUT: Duration = Duration::from_secs(180);
const LIST_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_REPLY_BYTES: u64 = 4 * 1024 * 1024;

use ureq::unversioned::{
    resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver},
    transport::{DefaultConnector, NextTimeout},
};

#[derive(Debug)]
struct LocalResolver;

fn check_addresses(addrs: &[std::net::SocketAddr]) -> Result<(), ureq::Error> {
    if addrs.is_empty() || addrs.iter().any(|a| !ai::is_local_ip(a.ip())) {
        return Err(ureq::Error::HostNotFound);
    }
    Ok(())
}

impl Resolver for LocalResolver {
    fn resolve(
        &self,
        uri: &ureq::http::Uri,
        config: &ureq::config::Config,
        timeout: NextTimeout,
    ) -> Result<ResolvedSocketAddrs, ureq::Error> {
        // Validate the exact addresses passed to TCP, without a second DNS lookup.
        let addrs = DefaultResolver::default().resolve(uri, config, timeout)?;
        check_addresses(&addrs)?;
        Ok(addrs)
    }
}

fn agent(timeout: Duration) -> ureq::Agent {
    let config = ureq::Agent::config_builder().timeout_global(Some(timeout)).max_redirects(0).proxy(None).build();
    ureq::Agent::with_parts(config, DefaultConnector::default(), LocalResolver)
}

/// Tell the user's own automation about something. Only ever on this computer or
/// network; the outcome does not matter to the browser.
pub fn post_json(address: &str, body: &serde_json::Value) {
    if let Ok(url) = tauri::Url::parse(address) {
        if core_vault::ai::is_local(&url) {
            let _ = agent(Duration::from_secs(10)).post(url.as_str()).header("content-type", "application/json").send(body.to_string());
        }
    }
}

fn offline(e: impl ToString) -> CmdError {
    CmdError::new("ai_offline", e.to_string())
}

fn read(mut response: ureq::http::Response<ureq::Body>) -> CmdResult<String> {
    if !response.status().is_success() {
        return Err(offline(format!("the server answered {}", response.status())));
    }
    response.body_mut().with_config().limit(MAX_REPLY_BYTES).read_to_string().map_err(offline)
}

/// Where questions go: KUZGUN's own engine while it runs, else the user's server.
fn target(config: &LocalConfig) -> (LocalConfig, Option<String>) {
    match crate::model_hub::running() {
        Some((address, key)) => (LocalConfig { ai_endpoint: address, ai_model: String::new(), ..config.clone() }, Some(key)),
        None => (config.clone(), None),
    }
}

fn list(endpoint: &str, key: Option<&str>) -> CmdResult<Vec<String>> {
    let url = ai::api_url(endpoint, "models")?;
    let mut request = agent(LIST_TIMEOUT).get(&url);
    if let Some(key) = key {
        request = request.header("authorization", format!("Bearer {key}"));
    }
    Ok(ai::parse_models(&read(request.call().map_err(offline)?)?)?)
}

pub(crate) fn models(config: &LocalConfig) -> CmdResult<Vec<String>> {
    let (config, key) = target(config);
    list(&config.ai_endpoint, key.as_deref())
}

/// The meaning of a text as a vector, from the user's own embedding model.
pub fn embed(config: &LocalConfig, text: &str) -> CmdResult<Vec<f32>> {
    let url = ai::api_url(&config.ai_endpoint, "embeddings")?;
    let body = ai::embed_body(&config.ai_embed_model, text).to_string();
    let response = agent(Duration::from_secs(30)).post(&url).header("content-type", "application/json").send(body).map_err(offline)?;
    Ok(ai::parse_embedding(&read(response)?)?)
}

/// With no model chosen, use the first one the server offers.
fn model(config: &LocalConfig, key: Option<&str>) -> CmdResult<String> {
    if !config.ai_model.is_empty() {
        return Ok(config.ai_model.clone());
    }
    list(&config.ai_endpoint, key)?.into_iter().next().ok_or_else(|| CmdError::new("ai_no_model", "no model is installed"))
}

fn complete(config: &LocalConfig, body: impl FnOnce(&str) -> core_vault::Result<serde_json::Value>) -> CmdResult<String> {
    let (config, key) = target(config);
    let url = ai::api_url(&config.ai_endpoint, "chat/completions")?;
    let body = body(&model(&config, key.as_deref())?)?.to_string();
    let mut request = agent(MODEL_TIMEOUT).post(&url).header("content-type", "application/json");
    if let Some(key) = &key {
        request = request.header("authorization", format!("Bearer {key}"));
    }
    Ok(ai::parse_chat(&read(request.send(body).map_err(offline)?)?)?)
}

pub(crate) fn chat(config: &LocalConfig, messages: &[Message]) -> CmdResult<String> {
    complete(config, |model| ai::chat_body(model, messages))
}

/// A question about a picture, for a model that can see.
#[tauri::command]
pub async fn ai_look(state: State<'_, AppState>, png: String, question: String) -> CmdResult<String> {
    let config = config(&state)?;
    blocking(move || complete(&config, |model| ai::look_body(model, &question, &png))).await
}

fn transcribe(config: &LocalConfig, audio: &[u8], file_name: &str, mime: &str, format: &str) -> CmdResult<String> {
    if config.speech_endpoint.is_empty() {
        return Err(CmdError::new("speech_unset", "no speech server is set up"));
    }
    if audio.is_empty() || audio.len() > ai::MAX_AUDIO_BYTES {
        return Err(CmdError::new("invalid_input", "the recording is empty or too large"));
    }
    let url = ai::api_url(&config.speech_endpoint, "audio/transcriptions")?;
    let mut random = [0u8; 12];
    getrandom::fill(&mut random).map_err(CmdError::internal)?;
    let boundary: String = random.iter().map(|b| format!("{b:02x}")).collect();
    let body = ai::multipart(
        &boundary,
        &[("model", &config.speech_model), ("response_format", format)],
        file_name,
        mime,
        audio,
    );
    let response = agent(MODEL_TIMEOUT)
        .post(&url)
        .header("content-type", &format!("multipart/form-data; boundary={boundary}"))
        .send(&body[..])
        .map_err(offline)?;
    Ok(ai::parse_transcript(format, &read(response)?)?)
}

fn config(state: &AppState) -> CmdResult<LocalConfig> {
    state.with_vault(|v| Ok(v.data().local.clone()))
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> CmdResult<T> + Send + 'static) -> CmdResult<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(CmdError::internal)?
}

#[tauri::command]
pub async fn local_config_set(state: State<'_, AppState>, config: LocalConfig) -> CmdResult<VaultView> {
    let config = config.validated()?;
    Ok(state
        .edit(|d| {
            // The program to run is only ever set by picking a file.
            let ffmpeg = std::mem::take(&mut d.local.ffmpeg);
            d.local = core_vault::migrator::LocalConfig { ffmpeg, ..config };
            Ok(())
        })?
        .1)
}

/// The models the configured server offers; an error means it is not reachable.
#[tauri::command]
pub async fn ai_models(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    let config = config(&state)?;
    blocking(move || models(&config)).await
}

#[tauri::command]
pub async fn ai_chat(state: State<'_, AppState>, messages: Vec<Message>) -> CmdResult<String> {
    let config = config(&state)?;
    blocking(move || chat(&config, &messages)).await
}

/// `format`: `json` for plain text, `srt` for timed subtitles.
#[tauri::command]
pub async fn ai_transcribe(state: State<'_, AppState>, audio: String, file_name: String, mime: String, format: String) -> CmdResult<String> {
    let config = config(&state)?;
    if !matches!(format.as_str(), "json" | "srt") {
        return Err(CmdError::new("invalid_input", "unknown format"));
    }
    if audio.len() > ai::MAX_AUDIO_BYTES / 3 * 4 + 4 {
        return Err(CmdError::new("invalid_input", "the recording is too large"));
    }
    let audio = base64::engine::general_purpose::STANDARD.decode(audio).map_err(|_| CmdError::new("invalid_input", "not a recording"))?;
    blocking(move || transcribe(&config, &audio, &file_name, &mime, &format)).await
}

#[derive(serde::Serialize)]
pub struct Subtitles {
    pub path: String,
    pub srt: String,
}

fn media_type(path: &std::path::Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() {
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("m4a") => "audio/mp4",
        Some("ogg") => "audio/ogg",
        Some("mp4") => "video/mp4",
        Some("mkv") => "video/x-matroska",
        _ => "video/webm",
    }
}

/// Pick a recording or video, have the speech server write timed subtitles and
/// save them. Nothing, if the user closed a window.
#[tauri::command]
pub async fn subtitle_file(app: tauri::AppHandle, state: State<'_, AppState>) -> CmdResult<Option<Subtitles>> {
    let config = config(&state)?;
    if config.speech_endpoint.is_empty() {
        return Err(CmdError::new("speech_unset", "no speech server is set up"));
    }
    let kinds = ["mp4", "webm", "mkv", "mp3", "wav", "m4a", "ogg"];
    let Some(source) = tools::pick_file(&app, core_vault::lang::tr("Ses veya video"), &kinds).await else { return Ok(None) };
    let io = |e: std::io::Error| CmdError::new("io", e.to_string());
    if std::fs::metadata(&source).map_err(io)?.len() > ai::MAX_AUDIO_BYTES as u64 {
        return Err(CmdError::new("invalid_input", "the file is larger than 100 MB"));
    }
    let audio = std::fs::read(&source).map_err(io)?;
    let file_name = source.file_name().and_then(|n| n.to_str()).unwrap_or("kayit").to_string();
    let mime = media_type(&source);
    let srt = blocking(move || transcribe(&config, &audio, &file_name, mime, "srt")).await?;
    let stem = source.file_stem().and_then(|n| n.to_str()).unwrap_or("altyazi");
    let name = tools::safe_name(stem, "srt");
    let Some(target) = tools::pick_save(&app, &name, core_vault::lang::tr("Altyazı"), "srt").await else { return Ok(None) };
    std::fs::write(&target, &srt).map_err(io)?;
    Ok(Some(Subtitles { path: target.display().to_string(), srt }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    /// A one-request HTTP server that records what it was sent.
    fn fake(status: &'static str, reply: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = Vec::new();
            let mut chunk = [0u8; 4096];
            loop {
                let n = stream.read(&mut chunk).unwrap();
                seen.extend_from_slice(&chunk[..n]);
                let text = String::from_utf8_lossy(&seen).into_owned();
                if let Some(end) = text.find("\r\n\r\n") {
                    let length = text
                        .lines()
                        .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap()))
                        .unwrap_or(0);
                    if seen.len() >= end + 4 + length {
                        break;
                    }
                }
                if n == 0 {
                    break;
                }
            }
            write!(stream, "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{reply}", reply.len()).unwrap();
            String::from_utf8_lossy(&seen).into_owned()
        });
        (address, handle)
    }

    fn config(endpoint: &str) -> LocalConfig {
        LocalConfig { ai_endpoint: endpoint.into(), ai_model: "m1".into(), speech_endpoint: endpoint.into(), ..Default::default() }
    }

    #[test]
    fn a_question_goes_to_the_local_server_and_the_answer_comes_back() {
        let (address, seen) = fake("200 OK", r#"{"choices":[{"message":{"content":"Merhaba"}}]}"#);
        let ask = [Message { role: "user".into(), content: "selam".into() }];
        assert_eq!(chat(&config(&address), &ask).unwrap(), "Merhaba");
        let request = seen.join().unwrap();
        assert!(request.starts_with("POST /v1/chat/completions"), "{request}");
        assert!(request.contains("\"model\":\"m1\"") && request.contains("selam"));
    }

    #[test]
    fn recordings_are_uploaded_and_redirects_are_not_followed() {
        let (address, seen) = fake("200 OK", r#"{"text":"yeni sekme"}"#);
        assert_eq!(transcribe(&config(&address), b"OggS", "a.webm", "audio/webm", "json").unwrap(), "yeni sekme");
        assert!(seen.join().unwrap().contains("name=\"response_format\"\r\n\r\njson"));

        let (address, seen) = fake("302 Found\r\nlocation: https://example.com/", "");
        assert_eq!(models(&config(&address)).unwrap_err().code, "ai_offline");
        seen.join().unwrap();
        assert_eq!(transcribe(&LocalConfig::default(), b"x", "a", "b", "json").unwrap_err().code, "speech_unset");
    }
}

#[cfg(test)]
#[path = "local_ai/tests.rs"]
mod transport_tests;
