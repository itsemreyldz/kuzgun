//! Who vouches for a site: what its certificate says, asked only when the user opens it in the Shield.

use super::wide_string;
use serde::Serialize;
use serde_json::Value;
use std::{cell::Cell, rc::Rc, sync::mpsc::Sender};
use tauri::webview::PlatformWebview;
use webview2_com::{CallDevToolsProtocolMethodCompletedHandler, DevToolsProtocolEventReceivedEventHandler};
use windows_core::HSTRING;

const NEWS: &str = "Security.visibleSecurityStateChanged";

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Certificate {
    /// The site the certificate was given to.
    pub name: String,
    pub issuer: String,
    /// Seconds since 1970.
    pub from: i64,
    pub to: i64,
    /// "TLS 1.3"
    pub protocol: String,
    /// The address the engine showed when it answered: the page may have been left meanwhile.
    pub page: String,
}

/// What the engine tells about the connection. Nothing for a page that came without one.
fn read(news: &str) -> Option<Certificate> {
    let told: Value = serde_json::from_str(news).ok()?;
    let c = told.pointer("/visibleSecurityState/certificateSecurityState")?;
    let text = |key: &str| c[key].as_str().unwrap_or_default().chars().take(200).collect::<String>();
    let time = |key: &str| c[key].as_f64().unwrap_or_default() as i64;
    let read = Certificate { name: text("subjectName"), issuer: text("issuer"), from: time("validFrom"), to: time("validTo"), protocol: text("protocol"), page: String::new() };
    (!read.issuer.is_empty() && read.to > 0).then_some(read)
}

/// Ask once: the engine answers with an event, after which nothing listens any more.
pub fn certificate(platform: &PlatformWebview, reply: Sender<Option<Certificate>>) {
    // SAFETY: called by `with_webview` on the owning thread; every handler runs on it as well.
    let begun = unsafe {
        platform.controller().CoreWebView2().and_then(|core| {
            let news = core.GetDevToolsProtocolEventReceiver(&HSTRING::from(NEWS))?;
            let token = Rc::new(Cell::new(0i64));
            let (mine, page, source, answer) = (token.clone(), core.clone(), news.clone(), reply.clone());
            let heard = DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let told = wide_string(|p| args.ParameterObjectAsJson(p))?;
                let shown = wide_string(|p| page.Source(p)).unwrap_or_default();
                let _ = answer.send(read(&told).map(|c| Certificate { page: shown, ..c }));
                let _ = source.remove_DevToolsProtocolEventReceived(mine.get());
                let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(())));
                page.CallDevToolsProtocolMethod(&HSTRING::from("Security.disable"), &HSTRING::from("{}"), &done)
            }));
            let mut given = 0i64;
            news.add_DevToolsProtocolEventReceived(&heard, &mut given)?;
            token.set(given);
            let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(())));
            core.CallDevToolsProtocolMethod(&HSTRING::from("Security.enable"), &HSTRING::from("{}"), &done)
        })
    };
    if begun.is_err() {
        let _ = reply.send(None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_certificate_is_read_and_a_page_without_one_says_nothing() {
        let told = r#"{"visibleSecurityState":{"securityState":"secure","certificateSecurityState":{"protocol":"TLS 1.3","subjectName":"a.example","issuer":"Deneme CA","validFrom":1766000000,"validTo":1774000000.5}}}"#;
        let c = read(told).unwrap();
        assert_eq!((c.name.as_str(), c.issuer.as_str(), c.from, c.to, c.protocol.as_str()), ("a.example", "Deneme CA", 1_766_000_000, 1_774_000_000, "TLS 1.3"));
        for nothing in ["", "{}", r#"{"visibleSecurityState":{"securityState":"neutral"}}"#, r#"{"visibleSecurityState":{"certificateSecurityState":{"issuer":""}}}"#] {
            assert_eq!(read(nothing), None);
        }
    }
}
