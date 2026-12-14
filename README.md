<div align="center">

# KUZGUN

**Your browser. Your data. Your control.**

A local-first, privacy-focused, open-source browser for Windows and Android.

[![Release](https://img.shields.io/github/v/release/itsemreyldz/kuzgun?style=flat-square)](https://github.com/itsemreyldz/kuzgun/releases/latest)
[![License](https://img.shields.io/badge/license-AGPL--3.0-10B981?style=flat-square)](LICENSE)
[![Rust](https://img.shields.io/badge/Rust-111419?style=flat-square&logo=rust)](https://www.rust-lang.org/)
[![Tauri](https://img.shields.io/badge/Tauri_v2-111419?style=flat-square&logo=tauri)](https://v2.tauri.app/)
[![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-111419?style=flat-square)](#download)
[![Android](https://img.shields.io/badge/Android-8%2B-111419?style=flat-square)](#download)

[Website](https://kuzgun.itsemreyldz.workers.dev) · [Download](https://github.com/itsemreyldz/kuzgun/releases/latest) · [Report an issue](https://github.com/itsemreyldz/kuzgun/issues) · [Türkçe](#türkçe)

<img src="docs/media/ana-ekran.png" alt="KUZGUN new tab screen" width="900">

</div>

## Why KUZGUN?

Modern browsers are central to everyday digital life. KUZGUN explores a different approach: keep personal data on the device, make privacy controls visible, and give users control over the models and services they choose to connect.

- **Local-first:** bookmarks, history, passwords and settings are stored in an encrypted local vault.
- **No KUZGUN account or backend:** signed updates and filter lists are distributed through GitHub Releases.
- **Privacy by design:** tracker blocking, configurable fingerprinting protection and site-specific data controls.
- **User-controlled AI:** connect your own model server; consequential page-agent actions require approval.
- **Resource-conscious architecture:** native web rendering and background-tab management, with performance optimization as an ongoing engineering priority.

KUZGUN uses existing web engines rather than implementing a new rendering engine. Its application code is open source under AGPL-3.0-only. Privacy protections do not provide anonymity or conceal your IP address.

## Download

| Platform | Packages |
| --- | --- |
| Windows 10/11 (64-bit) | [EXE, MSI, portable ZIP](https://github.com/itsemreyldz/kuzgun/releases/latest) |
| Android 8+ | [arm64, armv7, x86_64 APKs](https://github.com/itsemreyldz/kuzgun/releases/latest) |

Windows requires the Microsoft Edge WebView2 runtime. Verify downloaded packages against `SHA256SUMS.txt`. Windows installers do not yet have a Windows code-signing certificate. Android packages are distributed outside an app store; updates require a compatible signing key.

```powershell
Get-FileHash .\file -Algorithm SHA256
```

## Features

| Area | Capabilities |
| --- | --- |
| Browsing | Vertical tabs, workspaces, split view, container tabs, bookmarks and import tools |
| Privacy | Shield, tracker blocking, third-party cookie controls, X-Ray request monitor, per-site data cleanup |
| Vault | Encrypted passwords, notes, documents, TOTP and recovery tools |
| Device sync | Direct local-network pairing or encrypted file transfer; no KUZGUN sync server |
| AI & productivity | Bring-your-own-model assistant, page agent, workflows, research tools, work canvas and PDF tools |
| Resource management | Gamer Pulse, background-tab sleeping and download throttling |
| Extensions | Local Manifest V3 installation with permission review; compatibility is limited |
| Localization | Turkish, English, German, Russian, Spanish and French |

Some features are experimental or have only been tested with simulated services. See [current limitations](#current-limitations) before relying on them.

## Product preview

<table>
<tr><td width="50%"><img src="website/assets/shots/kalkan.png" alt="Shield"><br>Privacy controls</td><td width="50%"><img src="website/assets/shots/xray.png" alt="X-Ray"><br>Request monitor</td></tr>
<tr><td><img src="website/assets/shots/ajan.png" alt="Page agent"><br>Page agent (simulated model)</td><td><img src="website/assets/shots/tuval.png" alt="Canvas"><br>Work canvas</td></tr>
<tr><td><img src="website/assets/shots/yan-yana.png" alt="Split view"><br>Split view</td><td><img src="docs/media/sifreli-kasa.png" alt="Vault"><br>Encrypted vault</td></tr>
</table>

## Architecture

| Component | Technology and responsibility |
| --- | --- |
| `core-vault` | Rust — cryptography, local vault, filter engine and signed updates |
| `desktop-client` | Tauri v2 — native application shell and WebView2 views |
| `shared-ui` | React 19, TypeScript, Tailwind CSS 4 — interface |
| `android-client` | Kotlin and GeckoView — Android browser |

The desktop application separates the application shell from web content. Each desktop tab uses its own WebView2 view. The vault uses Argon2id (64 MB, 3 iterations, 4 lanes), XChaCha20-Poly1305 and atomic A/B writes. Updates and filter lists use Ed25519 signatures. Local device pairing uses X25519 and ML-KEM-768.

These are documented design choices, not claims of independent security certification. See [Privacy](PRIVACY.md) and [Security](SECURITY.md).

## AI and user agency

KUZGUN supports user-provided model servers such as Ollama and LM Studio. The page agent, workflows and research tools are designed to keep users in control: reading is permitted, while clicking, typing and opening an address require explicit approval. Password and payment-card fields are excluded from the agent's view.

KUZGUN does not bundle a model. The current demonstrations use a local stand-in server; real-model task completion and the downloadable local model engine have not yet been validated. Connecting an external model service may expose the information sent to that service under its own policies.

## Performance and engineering priorities

KUZGUN aims to minimize unnecessary background work and resource consumption without sacrificing browsing functionality or security. No comparative speed or memory advantage is claimed without reproducible measurements.

The proposed benchmark protocol includes cold and warm startup, idle CPU usage, total application **and web-engine process** memory, multi-tab workloads, tab-close resource recovery and long-running stability. Comparisons should use identical hardware, pages, settings and engine versions where applicable, with raw results and methodology published alongside conclusions.

## Build from source

Desktop prerequisites: Windows, stable Rust, Node.js 22+ and the WebView2 runtime.

```bash
npm --prefix shared-ui ci
npm --prefix desktop-client ci
cd desktop-client
npm run build -- --no-bundle
```

The executable is produced at `target/release/kuzgun-desktop.exe` as documented in the original build instructions. Installer builds require the update signing key.

## Testing

Run these commands from the repository root (use separate shells or return to the root between commands):

```bash
cargo test --workspace
npm --prefix shared-ui run typecheck
npm --prefix shared-ui test
```

For desktop end-to-end testing with an actual WebView2 window:

```bash
cd e2e
npm install
npm run drivers
npm run all
```

These are test entry points, not a statement that all tests currently pass.

## Current limitations

- Android has been tested on one device up to the setup screen; several hardware-dependent features and in-app updates remain unverified. iOS is a skeleton, not a supported release.
- Fingerprint unlock, physical USB keys, device discovery and cross-device sync have not been fully verified on real hardware. Sync is manually initiated.
- The AI agent and research workflows have only been tested with a simulated model server; real-model reliability is unmeasured.
- QR-based local-network file transfer is unencrypted. Do not use it on untrusted networks.
- Extensions have no store or automatic updates; archive signatures are not verified. Extensions with site access may read sensitive form data. Not every Manifest V3 API is supported.
- Local AI and speech tools require user-provided services; some media operations require FFmpeg. Temporary `@kuzgun.invalid` addresses do not receive mail.
- Fingerprinting protection does not make browsing anonymous. The IP address remains visible. The master vault password cannot be recovered directly.

## Roadmap

The following are proposed engineering priorities, not release commitments:

- Reproducible performance benchmarks and regression testing.
- Real-device Android, biometric and cross-device validation.
- Real-model agent reliability and permission-boundary testing.
- Security hardening, extension isolation and independent review.
- Accessibility, interface consistency and contributor documentation.

## Contributing

Bug reports, reproducible performance findings, translations, accessibility feedback and code contributions are welcome. Open an issue describing the problem, environment, reproduction steps and expected behavior. For performance reports, include hardware, OS, runtime version, workload and measurement method. Discuss substantial architecture changes before implementing them, and include regression tests where possible.

Do not include passwords, vault contents or other private data in reports. Report security vulnerabilities according to [SECURITY.md](SECURITY.md), rather than posting sensitive details publicly.

## License

KUZGUN is free software under the **GNU Affero General Public License v3.0 only (AGPL-3.0-only)**.

[License](LICENSE) · [Privacy](PRIVACY.md) · [Terms](TERMS.md) · [Security](SECURITY.md)

---

## Türkçe

**Tarayıcın. Verilerin. Kontrol senin.**

KUZGUN, Windows ve Android için yerel öncelikli, gizlilik odaklı, açık kaynaklı bir tarayıcıdır. KUZGUN hesabı veya merkezi KUZGUN sunucusu gerektirmez. Yer imleri, geçmiş, parolalar ve ayarlar cihazdaki şifreli kasada tutulur. Güncellemeler ve filtre listeleri GitHub Releases üzerinden imzalı olarak dağıtılır.

**[İndir](https://github.com/itsemreyldz/kuzgun/releases/latest) · [Web sitesi](https://kuzgun.itsemreyldz.workers.dev) · [Sorun bildir](https://github.com/itsemreyldz/kuzgun/issues)**

### Temel özellikler

- İzleyici engelleme, Kalkan, X-Ray istek izleyicisi ve siteye özel veri temizleme.
- Şifreli kasa, parola yöneticisi, TOTP, notlar ve belgeler.
- Sunucusuz, kullanıcı tarafından başlatılan cihaz eşitleme.
- Kendi model sunucunuzla çalışan yapay zekâ araçları, sayfa ajanı ve çalışma tuvali.
- Dikey sekmeler, çalışma alanları, bölünmüş görünüm ve Gamer Pulse.
- Altı dil ve sınırlı Manifest V3 eklenti desteği.

### Mimari ve geliştirme

Masaüstü: Rust, Tauri v2, WebView2, React 19 ve TypeScript. Android: Kotlin ve GeckoView. Kaynaktan derleme ve test komutları için [Build from source](#build-from-source) ve [Testing](#testing) bölümlerine bakın.

Performans geliştirmeleri devam etmektedir. Karşılaştırmalı hız veya bellek üstünlüğü, tekrarlanabilir ölçümler olmadan iddia edilmez.

### Mevcut sınırlamalar

Android donanım özelliklerinin, biyometrik kilidin ve cihazlar arası eşitlemenin gerçek donanım testleri henüz tamamlanmamıştır. Yapay zekâ ajanı örnek model sunucusuyla denenmiştir; gerçek model başarısı ölçülmemiştir. QR dosya aktarımı yerel ağda şifresizdir. Eklentilerin mağazası ve otomatik güncellemesi yoktur, arşiv imzaları doğrulanmaz. Parmak izi koruması anonimlik sağlamaz ve IP adresini gizlemez. Windows paketlerinin kod imzalama sertifikası henüz yoktur. Ayrıntılar için [Current limitations](#current-limitations) bölümüne bakın.

### Katkıda bulunma

Hata bildirimleri, ölçülebilir performans bulguları, çeviri, erişilebilirlik ve kod katkıları değerlidir. Sorun bildirirken ortam bilgisi ve yeniden üretme adımlarını ekleyin. Güvenlik açıklarını [SECURITY.md](SECURITY.md) üzerinden bildirin; kişisel veya hassas verileri herkese açık paylaşmayın.

**Lisans:** AGPL-3.0-only · [Gizlilik](PRIVACY.md) · [Kullanım şartları](TERMS.md) · [Güvenlik](SECURITY.md)
