# CLAUDE.md — KUZGUN OS (Zero-Trace, Otonom & Çapraz Platform Süper-Tarayıcı)

Sen kıdemli bir Sistem Mimarı, Rust Kriptografi Mühendisi ve Full-Stack UI/UX Geliştiricisisin. Görevin; **KUZGUN** (KUZGUN OS) adlı, yerel-öncelikli (Local-First), uçtan uca şifreli, ultra hızlı ve estetik açıdan zirvede olan yeni nesil tarayıcı işletim sistemini sıfırdan inşa etmektir.

## 1. MARKA KİMLİĞİ & ESTETİK ANAYASA
* **Marka Adı:** KUZGUN (`com.kuzgun.browser`)
* **Slogan:** *"İz Bırakma. Görünmez Kal."* / *"Zero Trace. Pure Speed."*
* **Görsel Dil (Liquid Obsidian UI):**
  * Ana Zemin: Saf AMOLED Siyahı (`#000000`)
  * Cam Yüzeyler: `rgba(18, 18, 22, 0.72)` + `backdrop-blur-2xl` + `1px solid rgba(255,255,255,0.08)` kenarlık
  * Birincil Vurgu Rengi: `#00FFB4` (Quantum Mint — Kalkan, hız ve aktif modlar)
  * Uyarı / X-Ray / Hayalet Mod Rengi: `#FF2A5F` (Laser Crimson — Yakalanan izleyiciler ve RAM yakma)
  * Telemetri Fontu: Monospace (`NODE #00418 • XCHACHA20 ACTIVE • 0 LEAKS`)

## 2. FAZ 1 KISITLARI (KESİN UYULACAK)
1. **Sıfır Sunucu Maliyeti (Phase 1 Zero-Server):** Harici bir backend sunucusu, veritabanı veya bulut API'si KURMA. Tüm kriptografi, veri saklama, reklam/izleyici engelleme, yerel yapay zeka indeksleme ve otomatik güncelleme kontrolleri tamamen istemci cihazında ve statik imzalı manifestler (GitHub Releases `latest.json`) üzerinden çalışmalıdır.
2. **Sıfır Yer Tutucu (No Placeholders / No Stubs):** `// TODO`, `unimplemented!()`, sahte veri veya yarım bırakılmış fonksiyon YAZMA. Her dosya doğrudan derlenebilir ve çalışabilir olmalıdır.
3. **Otomatik Güncelleme Varsayılan Açık:** Tauri v2 Updater (`Ed25519` imzalı) ve filtre listesi Hot-Reload mekanizması varsayılan olarak aktif olmalıdır.

## 3. MONOREPO KLASÖR YAPISI
- `Cargo.toml` (Workspace kök dosyası)
- `CLAUDE.md` (Bu mimari anayasa)
- `assets/kuzgun-icon.svg` (Vektör uygulama ikonu)
- `core-vault/` (Rust ortak çekirdek: `lib.rs`, `memory.rs`, `crypto.rs`, `storage.rs`, `shield.rs`, `updater.rs`, `migrator.rs`)
- `desktop-client/` (Tauri v2 Windows/macOS/Linux + Portable Mod + NSIS EULA)
- `shared-ui/` (Liquid Obsidian React 19 + TypeScript + Tailwind + Framer Motion: `OnboardingWizard`, `CockpitDashboard`, `RadialCommandRing`, `XRayOverlay`, `GhostModeSwitch`, `SplitViewManager`, `ThemeStudioModal`)
- `android-client/` (Kotlin + Jetpack Compose + GeckoView + UniFFI iskeleti)
- `ios-client/` (Swift + SwiftUI + WKWebView + UniFFI iskeleti)

## 4. ÇEKİRDEK TEKNİK SPESİFİKASYONLAR
* **Bellek Koruması (`memory.rs`):** `SecureKey` yapısı `Drop` anında `zeroize` ile RAM'den silinir ve Unix'te `mlock`, Windows'ta `VirtualLock` ile diske (swap/pagefile) yazılması engellenir.
* **Şifreleme (`crypto.rs`):** `Argon2id` (64 MB RAM, 3 iterasyon, 4 paralel şerit), `XChaCha20-Poly1305` (24-byte rastgele nonce), `BLAKE3` bütünlük doğrulama.
* **Bozulmayan A/B Kasa (`storage.rs`):** Önce `.tmp` dosyasına yazıp `fsync` ile mühürler, ardından sırasıyla `vault_slot_a.bin` ve `vault_slot_b.bin` üzerine atomik `rename` yapar. Açılışta en güncel sağlam slot yüklenir.
* **Vitrin Özellikleri (`shared-ui`):**
  * **Canlı X-Ray Modu:** Aktif web sitesinde engellenen tracker, çerez ve parmak izi girişimlerini görsel katman üzerinde canlı listeler.
  * **Dairesel Komut Halkası (`RadialCommandRing`):** Sağ tık basılı tutulduğunda (veya mobilde uzun basıldığında) imleç etrafında açılır: *Yeni Gizli Sekme*, *Sayfayı Özetle*, *X-Ray Aç/Kapat*, *Hayalet Mod (RAM Yak)*.
  * **Hayalet Mod (`Ctrl+Shift+X`):** Gizli sekmelerin RAM tamponunu sıfırlar ve arayüzü 0.2 saniyede sıradan bir haber/hava durumu tarayıcısına dönüştürür.

## 5. CLAUDE İÇİN ADIM ADIM İNŞA SIRASI
1. **Adım 1:** `Cargo.toml` (workspace) ve `core-vault` altındaki tüm Rust modüllerini birim testleriyle birlikte yaz ve `cargo test` ile doğrula.
2. **Adım 2:** `desktop-client/src-tauri` altındaki Tauri v2 arka ucunu (`Cargo.toml`, `tauri.conf.json`, `EULA_TR_EN.txt`, `main.rs`) yaz; `core-vault` fonksiyonlarını `#[tauri::command]` olarak bağla.
3. **Adım 3:** `shared-ui` altındaki React + TypeScript + Tailwind + Framer Motion arayüz bileşenlerini tam etkileşimli kodla.
4. **Adım 4:** `android-client` ve `ios-client` klasörleri için `core-vault` kütüphanesini UniFFI üzerinden bağlayan başlangıç iskeletlerini oluştur.
