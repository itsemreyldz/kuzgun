<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/signature-dark.svg">
  <img src="docs/media/signature-light.svg" alt="KUZGUN Lykia" width="340">
</picture>

**The space is yours.**

An open-source browser for Windows that keeps bookmarks, history and passwords in an encrypted vault on your own device.

[Website](https://kuzgun.itsemreyldz.workers.dev/en/) · [Download](https://github.com/itsemreyldz/kuzgun/releases/latest) · [Türkçe](README.tr.md) · [Report a vulnerability](https://github.com/itsemreyldz/kuzgun/security/advisories/new)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/en-dark/hero-1600.webp">
  <img src="website/assets/shots/en-light/hero-1600.webp" alt="The new tab of KUZGUN Lykia: a single row of controls, a search field and a drawing of the Lycian coast" width="920">
</picture>

</div>

<!-- status:start -->
> **Status.** The stable version is **KUZGUN Lykia (3.2.1)**.
<!-- status:end -->

## Why KUZGUN?

- **Your data stays with you.** Bookmarks, history, passwords and notes live in one encrypted vault on your computer. There is no KUZGUN account and no KUZGUN server.
- **Protection you can see.** Shield stops the ad and tracker requests on its list before they leave the device, tells you how many, and can be eased for one site at a time.
- **A window that looks the way you like.** Light and dark themes, your own wallpaper, quiet atmospheres on the new tab, and a layout you can simplify or extend.
- **AI on your terms.** Tools beyond page summaries talk only to a model server that you run, and the page agent asks before it clicks or types.

KUZGUN does not make you anonymous and is not a VPN: sites still see your IP address. Pages are drawn by an existing engine (Microsoft Edge WebView2 on Windows); KUZGUN's own work is the vault, Shield and the interface.

## Download

| Platform | Package | State |
| --- | --- | --- |
| Windows 10/11, 64-bit | [Installer, MSI or portable ZIP](https://github.com/itsemreyldz/kuzgun/releases/latest) | Stable |
| Android 8+ | [APK files of 2.0.1](https://github.com/itsemreyldz/kuzgun/releases/tag/v2.0.1) | Experimental, signed with a temporary key; may not update to a later version |
| iOS, macOS, Linux | – | Not available |

Windows needs the Microsoft Edge WebView2 runtime, which most computers already have. The packages do not yet carry a Windows code-signing certificate, so Windows may warn about an unknown publisher. Compare the digest of your download with `SHA256SUMS.txt` on the same release page, and do not open a file that does not match:

```powershell
Get-FileHash .\the-file-you-downloaded -Algorithm SHA256
```

Updates inside the app are checked with an Ed25519 signature and installed only after you agree.

## What it does

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/en-dark/split-960.webp"><img src="website/assets/shots/en-light/split-960.webp" alt="Two pages side by side in one window"></picture><br><b>Tabs.</b> Named groups, two pages side by side, workspaces, sleeping tabs, vertical or horizontal strip.</td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/en-dark/shield-960.webp"><img src="website/assets/shots/en-light/shield-960.webp" alt="The Shield card over a page"></picture><br><b>Shield.</b> Blocked trackers, permissions and data of the site you are on, in one card.</td>
</tr>
<tr>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/en-dark/lock-960.webp"><img src="website/assets/shots/en-light/lock-960.webp" alt="The lock screen of the vault"></picture><br><b>Vault.</b> Passwords, codes, notes and documents, opened with a master password or by your Windows account; two copies, five snapshots and optional recovery shares.</td>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/en-dark/draw-960.webp"><img src="website/assets/shots/en-light/draw-960.webp" alt="The drawing editor with redacted lines on a sample bill"></picture><br><b>Drawing and PDF.</b> Mark up pictures and PDFs. Redacted text is not in the exported file.</td>
</tr>
</table>

<picture><source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/en-dark/player-1600.webp"><img src="website/assets/shots/en-light/player-1600.webp" alt="The small player over a page"></picture>

**Small player.** One button next to the video takes it out into a window of its own, without loading it again. It remembers its place and size, stays on top if you want it to, and leads back to its tab. Protected streams and sites that do not allow it may not work.

**Motion you decide on.** Seven profiles, from Off to numbers of your own. Reduced motion in Windows always wins.

The interface speaks Turkish, English, German, Russian, Spanish and French.

## Privacy

What KUZGUN stores, every connection it makes by itself and how to turn each one off are listed in the [Privacy Policy](docs/legal/PRIVACY.en.md) ([Turkish original](PRIVACY.md)). In short: no telemetry, no advertising identifier, no crash reports sent. About every six hours the app asks GitHub for a new version and filter list; you can switch that off.

Cookies and the cache belong to the web engine. They are protected by your Windows account and are not encrypted with the vault.

## AI and permissions

KUZGUN does not include a model. Summaries are made on the device without one; questions, translation, the page agent and research need a server you run, such as Ollama or LM Studio, on this computer or your own network.

Reading an open page is allowed. Clicking, typing and opening an address need your approval each time. Password and payment card fields are neither listed nor filled. So far these tools have been tested with a stand-in server; how well real models complete tasks has not been measured.

## Architecture

| Component | Responsibility |
| --- | --- |
| `core-vault` | Rust: cryptography, vault, filter engine, signed updates |
| `desktop-client` | Tauri v2: the Windows shell and one WebView2 view per tab |
| `shared-ui` | React 19, TypeScript and Tailwind CSS 4: the interface |
| `android-client` | Kotlin and GeckoView: the Android app |
| `e2e` | WebdriverIO tests that drive a real window |

The vault uses Argon2id (64 MB, 3 passes, 4 lanes) and XChaCha20-Poly1305 with atomic writes to two copies. Updates and filter lists carry Ed25519 signatures. Pairing between devices uses X25519 together with ML-KEM-768. Web pages cannot call the commands of the shell. These are design choices described in the code, not a certification: no independent audit has been made.

## Build from source

You need Windows, stable Rust, Node.js 22 or newer and the WebView2 runtime.

```bash
npm --prefix shared-ui ci
npm --prefix desktop-client ci
npm --prefix desktop-client run build -- --no-bundle
```

The program is written to `target/release/kuzgun-desktop.exe`. Building the installers with update files needs a signing key of your own.

## Testing

```bash
cargo test --workspace
npm --prefix shared-ui run typecheck
npm --prefix shared-ui test
node --test "website/test/*.test.mjs" "scripts/test/*.test.mjs"
```

The window tests open the real program:

```bash
npm --prefix e2e ci
npm --prefix e2e run drivers
npm --prefix e2e run all
```

## Current limitations

- Windows packages have no code-signing certificate yet.
- The interface has been checked for names, contrast and keyboard use, but not yet in a session with a real screen reader user.
- Fingerprint unlock, USB keys and sync between devices have not been tried on a range of real hardware.
- Sync starts only when you start it. Sending a file to a phone with a QR code is not encrypted; do not use it on a network you do not trust.
- Extensions: a part of Manifest V3 works. There is no extension store and no automatic update, and an extension you allow on a site can read what you type there.
- Some audio and video conversions need FFmpeg on your computer.
- A forgotten master password cannot be recovered unless you made recovery shares beforehand.
- Opening without a password (Standard use) means that anyone who can use your Windows account can open KUZGUN too. If that account or the computer changes, you need a recovery code made beforehand, or the password if the vault has one. The portable version always asks for a password.
- An unexpected exit that one person reported could not be reproduced. Why addresses were lost on YouTube was found and fixed in 3.0.3; whether the person who reported slow opening had the same cause is not confirmed. What stays open is in [docs/ACIK-GOREVLER.md](docs/ACIK-GOREVLER.md) (Turkish).
- The engine's SmartScreen address check is off so that addresses are not sent to Microsoft; you therefore do not get its warnings about harmful sites.
- In long sessions with very many pages, Windows' text input (`ctfmon`) can gather memory, which signing out of Windows frees. Settings › Performance › Page drawing › Automatic prevents it on most computers; the limits of Optimized are listed there.

## Roadmap

Intentions, without dates: a Windows code-signing certificate, an independent review of the encryption, a permanent Android signing key with tests on more devices, trials with people who use screen readers (and then the page drawing that gathers less memory as the default), and trials with a pen. Smaller known work is in [docs/ACIK-GOREVLER.md](docs/ACIK-GOREVLER.md) (Turkish).

## Contributing

Bug reports, translations, accessibility findings and code are welcome. Please [open an issue](https://github.com/itsemreyldz/kuzgun/issues) before a large change, say which version and Windows you use and how to reproduce the problem, and add a test where you can. Do not attach passwords, vault files or personal details. Report security problems [privately](SECURITY.md).

## License

[AGPL-3.0-only](LICENSE) · [Privacy](docs/legal/PRIVACY.en.md) · [Terms](docs/legal/TERMS.en.md) · [Security](SECURITY.md)

## Türkçe

README'nin tamamının Türkçesi: **[README.tr.md](README.tr.md)**
