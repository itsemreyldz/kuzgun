//! KUZGUN's own Windows notifications. The plug-in that shows them also puts a script into every webview, and with it into
//! every website: `Notification` was no longer the engine's, said "granted" to a site that had never asked, failed when it
//! did ask, and swallowed what it showed. Here the plug-in keeps its Windows side only.

use tauri::{
    plugin::{Plugin, TauriPlugin},
    AppHandle, Wry,
};

pub struct Notices(TauriPlugin<Wry>);

pub fn init() -> Notices {
    Notices(tauri_plugin_notification::init())
}

impl Plugin<Wry> for Notices {
    fn name(&self) -> &'static str {
        self.0.name()
    }

    fn initialize(&mut self, app: &AppHandle, config: serde_json::Value) -> Result<(), Box<dyn std::error::Error>> {
        self.0.initialize(app, config)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_page_is_given_the_plug_ins_script() {
        let notices = init();
        assert!(notices.0.initialization_script_2().is_some(), "the plug-in no longer brings one: this wrapper can go");
        assert!(notices.initialization_script_2().is_none());
    }
}
