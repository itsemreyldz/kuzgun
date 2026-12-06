# KUZGUN end-to-end suite

Drives the **real desktop app** (WebView2) with WebdriverIO through `tauri-driver` → `msedgedriver`.

```powershell
cd e2e
npm install
npm run drivers     # tauri-driver (cargo) + the msedgedriver that matches the installed WebView2 exactly
npm run all         # build the app with --features custom-protocol,e2e, then run the suite (~15 s)
```

Every run copies the exe to `e2e/run/` and starts it in portable mode (`KUZGUN_PORTABLE=1`), so it always
begins with an empty vault and never touches your real data. Screenshots land in `e2e/shots/`
(taken with `PrintWindow`, so other windows on your desktop never appear in them); a failing test also
dumps the native webview state.

## What it proves

* first-run wizard → strong password → vault → browser
* `https://www.youtube.com` and `https://www.google.com` (which sends `X-Frame-Options: SAMEORIGIN`) load in
  native child webviews, at exactly the placeholder's box
* tab switch hides/shows pages; split view lays two pages side by side
* X-Ray, Theme Studio, Summary and the Radial Ring hide every native page and the glass UI is on top
* right-button hold *inside a page* opens the ring, Ctrl+Shift+X inside a page triggers Ghost Mode
* Ghost Mode closes all pages and shows the decoy; locking closes all pages

## How it sees native webviews

WebDriver can only drive the main webview. Builds with `--features e2e` add two test-only commands
(`src-tauri/src/e2e.rs`): `e2e_views` reports each webview's *real* visibility, position and URL/title
(container window state + WebView2 `Source`/`DocumentTitle`), and `e2e_pane_eval` runs a script inside a
page. Release builds do not contain them. `e2e` builds also pass msedgedriver's `--remote-debugging-port`
to WebView2 explicitly, because WebView2 ignores the environment variable once the app sets its own
browser arguments.

Windows only. Do not call `setWindowSize`: msedgedriver emulates the viewport instead of resizing the window.
