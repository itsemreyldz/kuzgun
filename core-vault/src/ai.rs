//! Client side of a model server the user runs themself (Ollama, LM Studio,
//! llama.cpp, a local Whisper server): the OpenAI-compatible wire format and the
//! rule that keeps page text on the user's own machines.

use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::net::IpAddr;
use url::{Host, Url};

pub const DEFAULT_ENDPOINT: &str = "http://127.0.0.1:11434";
/// Longest text handed to a model in one request.
pub const MAX_PROMPT_CHARS: usize = 60_000;
/// Largest recording or media file sent for transcription.
pub const MAX_AUDIO_BYTES: usize = 100 * 1024 * 1024;
const MAX_MESSAGES: usize = 64;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Message {
    pub role: String,
    pub content: String,
}

/// An address on this computer or on the user's own network.
pub fn is_local(url: &Url) -> bool {
    match url.host() {
        Some(Host::Domain(d)) => {
            let d = d.trim_end_matches('.').to_ascii_lowercase();
            d == "localhost" || d.ends_with(".localhost") || d.ends_with(".local")
        }
        Some(Host::Ipv4(a)) => is_local_ip(a.into()),
        Some(Host::Ipv6(a)) => is_local_ip(a.into()),
        None => false,
    }
}

/// Address policy shared by URL checks and the desktop transport.
pub fn is_local_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => a.is_loopback() || a.is_private() || a.is_link_local(),
        IpAddr::V6(a) => {
            let first = a.segments()[0];
            // Loopback, unique local (fc00::/7) or link local (fe80::/10).
            a.is_loopback()
                || first & 0xfe00 == 0xfc00
                || first & 0xffc0 == 0xfe80
                || a.to_ipv4_mapped().is_some_and(|v| IpAddr::V4(v).is_loopback() || v.is_private())
        }
    }
}

/// Accept only `http(s)` servers on this computer or the local network.
pub fn check_endpoint(base: &str) -> Result<Url> {
    let url = Url::parse(base.trim()).map_err(|_| Error::InvalidInput("not a server address"))?;
    if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() {
        return Err(Error::InvalidInput("not a server address"));
    }
    if !is_local(&url) {
        return Err(Error::InvalidInput("the model server must be on this computer or your own network"));
    }
    Ok(url)
}

/// `base` + `/v1/<path>`, whether or not the user typed the `/v1`.
const MAX_EMBED_CHARS: usize = 4000;
const MAX_DIMENSIONS: usize = 8192;

pub fn api_url(base: &str, path: &str) -> Result<String> {
    let url = check_endpoint(base)?;
    let mut root = url.as_str().split(['?', '#']).next().unwrap_or_default().trim_end_matches('/').to_string();
    if !root.ends_with("/v1") {
        root.push_str("/v1");
    }
    Ok(format!("{root}/{path}"))
}

pub fn chat_body(model: &str, messages: &[Message]) -> Result<Value> {
    if model.trim().is_empty() {
        return Err(Error::InvalidInput("no model chosen"));
    }
    if messages.is_empty() || messages.len() > MAX_MESSAGES {
        return Err(Error::InvalidInput("nothing to ask"));
    }
    if messages.iter().any(|m| !matches!(m.role.as_str(), "system" | "user" | "assistant")) {
        return Err(Error::InvalidInput("unknown message role"));
    }
    if messages.iter().map(|m| m.content.chars().count()).sum::<usize>() > MAX_PROMPT_CHARS {
        return Err(Error::InvalidInput("text too long"));
    }
    Ok(json!({ "model": model.trim(), "messages": messages, "stream": false }))
}

/// Ask a model that can see about one picture (PNG as base64).
pub fn look_body(model: &str, question: &str, png: &str) -> Result<Value> {
    if model.trim().is_empty() {
        return Err(Error::InvalidInput("no model chosen"));
    }
    if question.trim().is_empty() || question.chars().count() > 2000 || png.is_empty() || !png.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'=')) {
        return Err(Error::InvalidInput("nothing to ask"));
    }
    Ok(json!({
        "model": model.trim(),
        "stream": false,
        "messages": [{ "role": "user", "content": [
            { "type": "text", "text": question.trim() },
            { "type": "image_url", "image_url": { "url": format!("data:image/png;base64,{png}") } },
        ] }],
    }))
}

/// Ask a model for the meaning of a text as a vector.
pub fn embed_body(model: &str, text: &str) -> Value {
    json!({ "model": model.trim(), "input": text.chars().take(MAX_EMBED_CHARS).collect::<String>() })
}

pub fn parse_embedding(body: &str) -> Result<Vec<f32>> {
    let value: Value = serde_json::from_str(body)?;
    let vector: Vec<f32> = value["data"][0]["embedding"].as_array().into_iter().flatten().filter_map(|n| n.as_f64().map(|n| n as f32)).collect();
    if vector.is_empty() || vector.len() > MAX_DIMENSIONS {
        return Err(Error::Corrupted("the model server sent no vector"));
    }
    Ok(vector)
}

/// The reply text; reasoning models' `<think>` block is dropped.
pub fn parse_chat(body: &str) -> Result<String> {
    let value: Value = serde_json::from_str(body)?;
    let text = value["choices"][0]["message"]["content"]
        .as_str()
        .ok_or(Error::Corrupted("the model server sent no answer"))?;
    let text = match (text.find("<think>"), text.find("</think>")) {
        (Some(start), Some(end)) if end > start => format!("{}{}", &text[..start], &text[end + 8..]),
        _ => text.to_string(),
    };
    Ok(text.trim().to_string())
}

pub fn parse_models(body: &str) -> Result<Vec<String>> {
    let value: Value = serde_json::from_str(body)?;
    let list = value["data"].as_array().ok_or(Error::Corrupted("the model server sent no model list"))?;
    Ok(list.iter().filter_map(|m| m["id"].as_str().map(str::to_string)).take(200).collect())
}

/// A `multipart/form-data` body with one file and a few text fields.
pub fn multipart(boundary: &str, fields: &[(&str, &str)], file_name: &str, mime: &str, file: &[u8]) -> Vec<u8> {
    let clean = |s: &str| s.chars().filter(|c| !c.is_control() && *c != '"').collect::<String>();
    let mut out = Vec::with_capacity(file.len() + 512);
    for (name, value) in fields {
        out.extend_from_slice(
            format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{}\r\n", clean(value))
                .as_bytes(),
        );
    }
    out.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{}\"\r\nContent-Type: {}\r\n\r\n",
            clean(file_name),
            clean(mime)
        )
        .as_bytes(),
    );
    out.extend_from_slice(file);
    out.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    out
}

/// `format` is what was asked for: `json` answers carry a `text` field, `srt`
/// and `text` answers are the document itself.
pub fn parse_transcript(format: &str, body: &str) -> Result<String> {
    if format != "json" {
        return Ok(body.trim().to_string());
    }
    let value: Value = serde_json::from_str(body)?;
    value["text"].as_str().map(|t| t.trim().to_string()).ok_or(Error::Corrupted("the speech server sent no text"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_question_about_a_picture_carries_only_that_picture() {
        let body = look_body("llava", " Ne yazıyor? ", "aGVsbG8=").unwrap();
        assert_eq!(body["messages"][0]["content"][0]["text"], "Ne yazıyor?");
        assert_eq!(body["messages"][0]["content"][1]["image_url"]["url"], "data:image/png;base64,aGVsbG8=");
        // Anything that is not base64 could point the server at an address.
        assert!(look_body("llava", "x", "https://example.com/a.png").is_err());
        assert!(look_body("llava", " ", "aGVsbG8=").is_err());
        assert!(look_body(" ", "x", "aGVsbG8=").is_err());
    }

    #[test]
    fn a_vector_is_read_from_the_servers_answer() {
        assert_eq!(embed_body(" nomic ", &"a".repeat(9000))["input"].as_str().unwrap().len(), 4000);
        assert_eq!(parse_embedding(r#"{"data":[{"embedding":[0.5,-1]}]}"#).unwrap(), [0.5, -1.0]);
        assert!(parse_embedding(r#"{"data":[]}"#).is_err());
        assert!(parse_embedding("{}").is_err());
    }

    #[test]
    fn only_servers_on_ones_own_network_are_accepted() {
        for ok in [
            "http://127.0.0.1:11434",
            "http://localhost:1234/v1",
            "http://192.168.1.20:8080",
            "http://10.0.0.5",
            "http://[::1]:11434",
            "http://[fd00::1]:80",
            "http://studio.local:1234",
        ] {
            assert!(check_endpoint(ok).is_ok(), "{ok}");
        }
        for no in [
            "https://api.openai.com/v1",
            "http://8.8.8.8",
            "http://localhost.evil.com",
            "http://127.0.0.1.nip.io",
            "ftp://127.0.0.1",
            "http://user:pw@127.0.0.1",
            "127.0.0.1:11434",
            "",
        ] {
            assert!(check_endpoint(no).is_err(), "{no}");
        }
    }

    #[test]
    fn the_api_path_is_added_once() {
        assert_eq!(api_url("http://127.0.0.1:11434", "models").unwrap(), "http://127.0.0.1:11434/v1/models");
        assert_eq!(api_url("http://127.0.0.1:1234/v1/", "chat/completions").unwrap(), "http://127.0.0.1:1234/v1/chat/completions");
    }

    #[test]
    fn requests_are_bounded_and_answers_read() {
        let ask = |content: &str| vec![Message { role: "user".into(), content: content.into() }];
        assert_eq!(chat_body("llama", &ask("hi")).unwrap()["messages"][0]["content"], "hi");
        assert!(chat_body("", &ask("hi")).is_err());
        assert!(chat_body("m", &[]).is_err());
        assert!(chat_body("m", &[Message { role: "tool".into(), content: "x".into() }]).is_err());
        assert!(chat_body("m", &ask(&"a".repeat(MAX_PROMPT_CHARS + 1))).is_err());

        let reply = r#"{"choices":[{"message":{"content":"<think>hm</think>\n Merhaba "}}]}"#;
        assert_eq!(parse_chat(reply).unwrap(), "Merhaba");
        assert!(parse_chat("{}").is_err());
        assert_eq!(parse_models(r#"{"data":[{"id":"a"},{"id":"b"}]}"#).unwrap(), ["a", "b"]);
        assert_eq!(parse_transcript("json", r#"{"text":" selam "}"#).unwrap(), "selam");
        assert_eq!(parse_transcript("srt", "1\n00:00 --> 00:01\nselam\n\n").unwrap(), "1\n00:00 --> 00:01\nselam");
    }

    #[test]
    fn uploads_cannot_break_out_of_their_part() {
        let body = multipart("XYZ", &[("model", "w\r\n--XYZ")], "a\"\r\nb.webm", "audio/webm", b"DATA");
        let text = String::from_utf8_lossy(&body);
        assert!(text.contains("filename=\"ab.webm\""));
        assert!(text.contains("name=\"model\"\r\n\r\nw--XYZ\r\n"));
        assert!(text.ends_with("DATA\r\n--XYZ--\r\n"));
    }
}
