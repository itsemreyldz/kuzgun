# KUZGUN — Executive Dark Pro & Flagship Features

**Goal:** Turn the HUD prototype into a distributable, enterprise-looking browser with real
network-level blocking, eight browser modules and low idle GPU/CPU use.

## Findings that shape the work

- The desktop shell only applied the shield to top-level navigations. Sub-resources were never
  filtered and the "block third-party cookies" switch had no effect.
- `target=_blank` / `window.open` did nothing (wry swallows new-window requests by default).
- The UI ran a WebGL loop, several infinite CSS animations and a 1 s polling timer while idle.

## Order

1. `core-vault`: schema v3 (folders, history, session, site exceptions, performance settings),
   `library.rs`, zero-copy + indexed shield, per-site exceptions.
2. `desktop-client`: WebView2 hooks (`webview2.rs`: request blocking, accelerator keys, focus,
   load errors, popups, downloads, memory level), `downloads.rs`, `shortcuts.rs`, new commands.
3. `shared-ui`: Executive Dark Pro tokens, local Inter / JetBrains Mono, title bar + command bar +
   status bar, drawers, command palette, shield popover, split focus, session restore.
4. `e2e`: local HTTP server for deterministic blocking / cookie / popup / download checks.
5. Package NSIS + MSI + portable zip, commit.

## Decisions

- Downloads land in a session cache and are only kept when the user presses "Kaydet"; the cache is
  wiped on start and by "Oturumu Temizle". User-saved files are never deleted.
- Panic mode (Ctrl+Shift+X, decoy screen) stays; the toolbar button is now "Oturumu Temizle".
- Animations are CSS transform/opacity transitions only; Framer Motion, OGL and auto-animate go.
- Updates to shield telemetry are pushed by the shell; nothing polls while idle.
