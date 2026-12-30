//! What the engine says of itself: its names and versions. Only a page can ask, so KUZGUN's own window does, once a run.

use serde_json::Value;
use std::sync::OnceLock;
use webview2_com::{CallDevToolsProtocolMethodCompletedHandler, Microsoft::Web::WebView2::Win32::ICoreWebView2, NavigationCompletedEventHandler};
use windows_core::HSTRING;

static TOLD: OnceLock<Vec<(String, String)>> = OnceLock::new();
const QUESTION: &str = r#"{"expression":"navigator.userAgentData.getHighEntropyValues(['fullVersionList']).then((v) => v.fullVersionList)","awaitPromise":true,"returnByValue":true}"#;

/// Empty until the engine has answered.
pub fn told() -> &'static [(String, String)] {
    TOLD.get().map_or(&[], Vec::as_slice)
}

fn read(answer: &str) -> Option<Vec<(String, String)>> {
    let answer: Value = serde_json::from_str(answer).ok()?;
    let list = answer.pointer("/result/value")?.as_array()?;
    let text = |entry: &Value, key: &str| entry[key].as_str().map(str::to_string);
    list.iter().map(|entry| Some((text(entry, "brand")?, text(entry, "version")?))).collect()
}

/// Asks when KUZGUN's own page has loaded; no other page can be open before that.
pub fn learn(core: &ICoreWebView2) -> windows_core::Result<()> {
    let mut token = 0;
    // SAFETY: registration and callbacks stay on the controller's thread.
    unsafe {
        core.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(|core, _| {
                let Some(core) = core.filter(|_| TOLD.get().is_none()) else { return Ok(()) };
                core.CallDevToolsProtocolMethod(
                    &HSTRING::from("Runtime.evaluate"),
                    &HSTRING::from(QUESTION),
                    &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, answer| {
                        if let Some(list) = read(&answer) {
                            let _ = TOLD.set(list);
                        }
                        Ok(())
                    })),
                )
            })),
            &mut token,
        )
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_the_list_and_nothing_else() {
        let good = r#"{"result":{"type":"object","value":[{"brand":"Chromium","version":"159.0.8154.113"}]}}"#;
        assert_eq!(super::read(good), Some(vec![("Chromium".into(), "159.0.8154.113".into())]));
        for bad in ["", "{}", r#"{"result":{"type":"undefined"}}"#, r#"{"result":{"value":[{"brand":1}]}}"#] {
            assert_eq!(super::read(bad), None);
        }
    }
}
