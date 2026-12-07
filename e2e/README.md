# KUZGUN end-to-end suite

Drives the **real desktop app** (WebView2) with WebdriverIO through `tauri-driver` → `msedgedriver`.

```powershell
cd e2e
npm install
npm run drivers     # tauri-driver (cargo) + the msedgedriver that matches the installed WebView2 exactly
npm run all         # build the interface and the app (--features custom-protocol,e2e), then run the suite (~5 min)
```

Every run copies the exe to `e2e/run/` and starts it in portable mode (`KUZGUN_PORTABLE=1`), so it always
begins with an empty vault and never touches your real data. Screenshots land in `e2e/shots/`
(taken with `PrintWindow`, so other windows on your desktop never appear in them); a failing test also
dumps the native webview state.

## What it proves

* first-run wizard → strong password → vault → browser
* `https://www.youtube.com` and `https://www.google.com` (which sends `X-Frame-Options: SAMEORIGIN`) load in
  native child webviews, at exactly the placeholder's box (these two need internet access)
* tab switch hides/shows pages; split view lays two pages side by side
* every overlay (X-Ray, Theme Studio, Summary, Radial Ring, shield card, drawers, palette, dialogs,
  address suggestions, error page) hides the native pages
* Ghost Mode from the shell and from inside a page; a script-made key event inside a page is ignored

Against a local test site (`test/server.mjs`), which records what actually reaches the network:

* a blocked script is never requested; switching the shield off for the site lets it through
* third-party cookies are not sent
* unsolicited popups are refused, user-initiated ones become tabs
* browser shortcuts work while a page has the keyboard
* a download stays in the session cache until saved, and never reloads or renames the page under it
* bookmarks, local suggestions, Turkish error page, tab pin / label / sleep, session restore after
  locking, and "Oturumu Temizle"

## How it sees native webviews

WebDriver can only drive the main webview. Builds with `--features e2e` add three test-only commands
(`src-tauri/src/e2e.rs`): `e2e_views` reports each webview's *real* visibility, position and URL/title
(container window state + WebView2 `Source`/`DocumentTitle`), and `e2e_pane_eval` runs a script inside a
page, and `e2e_pane_key` sends a trusted key press through the engine. Release builds do not contain them.
Note that `ExecuteScript` (behind `e2e_pane_eval`) counts as a user gesture. `e2e` builds also pass msedgedriver's `--remote-debugging-port`
to WebView2 explicitly, because WebView2 ignores the environment variable once the app sets its own
browser arguments.

## Power tools, search and game mode (`test/tools.e2e.mjs`)

* bookmark import reads only the fixture folder named by `KUZGUN_E2E_IMPORT_ROOT`, and the clipboard
  is a test buffer, so the suite never touches your browsers or clipboard
* Alt+D is checked by reading pixels back, Alt+S by recognising a rendered page, Alt+Q by decoding the code
* game mode is triggered by a real full-screen window (`scripts/fake-game.ps1`); it covers the screen
  for a few seconds
* Google never finishes its bot check for a WebDriver-driven browser, so the real result page is
  checked in a second copy of the app started without WebDriver (`test/standalone.mjs`, needs internet)

## Passwords, sync and extensions (`test/vault.e2e.mjs`)

* a saved password is filled only on its own origin, is absent from the vault view, leaves the
  clipboard again and cannot be asked for by a page
* two copies of the app pair with a one-time code over 127.0.0.1 and exchange an encrypted package
  (a real two-machine network is not covered)
* an unpacked test extension: permission review, content script, worker, storage, popup without
  access to the vault, off in private tabs and in the browser UI, disable, remove
* msedgedriver forces **every webview into one profile folder**, while KUZGUN keeps its own screen
  and the pages apart when extensions are on. The extension tests therefore run on a standalone copy
  (`test/standalone.mjs`); under WebDriver, WebView2 refuses to create the pages.

Test builds only: `KUZGUN_E2E_PICK_DIR` replaces the file windows (`pick.txt` names what to open),
`KUZGUN_E2E_CLIPBOARD_SECONDS` shortens the clipboard timer, and `KUZGUN_E2E_CLIPBOARD_FILE` mirrors
the test clipboard so it can be read after the app has ended.

Windows only. Do not call `setWindowSize`: msedgedriver emulates the viewport instead of resizing the window.
