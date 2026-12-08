<div align="center">

# KUZGUN

**İz Bırakma. Görünmez Kal.** · *Zero Trace. Pure Speed.*

[![Son sürüm / Latest release](https://img.shields.io/github/v/release/itsemreyldz/kuzgun?label=release&color=10B981&style=flat-square)](https://github.com/itsemreyldz/kuzgun/releases/latest)
[![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-10B981?style=flat-square)](LICENSE)
![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-111419?style=flat-square)
![Rust](https://img.shields.io/badge/Rust-111419?style=flat-square&logo=rust&logoColor=white)
![Tauri v2](https://img.shields.io/badge/Tauri_v2-111419?style=flat-square&logo=tauri&logoColor=white)

### [Web sitesi · Website](https://kuzgun.itsemreyldz.workers.dev)

**İndir · Download (v1.0.0)**<br>
[Kurulum · Installer (.exe)](https://github.com/itsemreyldz/kuzgun/releases/download/v1.0.0/KUZGUN_1.0.0_x64-setup.exe) ·
[MSI](https://github.com/itsemreyldz/kuzgun/releases/download/v1.0.0/KUZGUN_1.0.0_x64_tr-TR.msi) ·
[Taşınabilir · Portable (.zip)](https://github.com/itsemreyldz/kuzgun/releases/download/v1.0.0/KUZGUN-portable-1.0.0.zip) ·
[Tüm sürümler · All releases](https://github.com/itsemreyldz/kuzgun/releases)

**[ [Türkçe](#türkçe) | [English](#english) ]**

<img src="docs/media/ana-ekran.png" alt="KUZGUN yeni sekme ekranı · KUZGUN new tab screen" width="900">

</div>

---

## Türkçe

KUZGUN, Windows için **yerel öncelikli, sunucusuz ve telemetrisiz** bir masaüstü tarayıcısıdır.
Hesap açmazsınız; yer imleriniz, geçmişiniz, parolalarınız ve ayarlarınız cihazınızdaki şifreli kasada durur.
Güncellemeler ve filtre listesi GitHub Releases üzerindeki imzalı statik dosyalardan gelir;
arada bir KUZGUN sunucusu yoktur.

### Ekran görüntüleri

Aşağıdaki görsellerin tümü çalışan uygulamadan, boş bir deneme kasasıyla alınmıştır (0.2 sürümünden;
1.0 ile görünümde temalar ve yeni düğmeler eklendi).

**Şifreli kasa ve araçlar:** kasayı açma, komut paleti, geçici adres, Kalkan kartı, araç menüsü

![Şifreli kasa ve araç çekmeceleri](docs/media/kasa-ve-araclar.webp)

**Gamer Pulse oyun modu:** araç çubuğundan açılıp kapatılır, durum çubuğunda rozet görünür

![Gamer Pulse oyun modunun açılıp kapanması](docs/media/gamer-pulse.webp)

![GAMER PULSE AKTİF rozeti, yakın plan](docs/media/gamer-pulse-rozet.png)

**Gezinme:** KUZGUN içinde açılmış tanıtım sitesi

![KUZGUN'da açık bir web sayfası](docs/media/web-sayfasi.png)

<table>
<tr>
<td width="50%"><img src="docs/media/sifreli-kasa.png" alt="Kilitli kasa ekranı"><br><sub>Kilitli kasa</sub></td>
<td width="50%"><img src="docs/media/komut-paleti.png" alt="Komut paleti"><br><sub>Komut paleti (Ctrl+K)</sub></td>
</tr>
<tr>
<td><img src="docs/media/kalkan-karti.png" alt="Kalkan kartı"><br><sub>Kalkan kartı ve donanım profili</sub></td>
<td><img src="docs/media/arac-menusu.png" alt="Araç menüsü"><br><sub>Araç menüsü</sub></td>
</tr>
<tr>
<td><img src="docs/media/gecici-adres.png" alt="Geçici e-posta adresi penceresi"><br><sub>Geçici adres üretici (gelen kutusu yoktur)</sub></td>
<td><img src="docs/media/gamer-pulse.png" alt="Oyun modu açıkken yeni sekme"><br><sub>Oyun modu açık</sub></td>
</tr>
</table>

### Öne çıkan özellikler

**Kalkan ve DOM kalkanı**

* Bilinen izleyici ve reklam istekleri ağa çıkmadan engellenir; üçüncü taraf çerezleri kapalıdır.
* Parmak izi koruması ve yenilenebilir **donanım profili** (User-Agent, Canvas, WebGL, ekran).
* Çerez onay kutuları reddedilir veya gizlenir; YouTube video reklamları atlanır.
* **KUZGUN Arama:** Google sonuçları cihazınızda temizlenir (reklam ve izleme parametreleri) ve
  KUZGUN görünümüyle gösterilir.

**Parola yöneticisi**

* Kayıtlar şifreli kasanın içindedir; kasa kilitliyken hiçbiri okunamaz
* 8–128 karakterlik güçlü parola üretici ve iki adımlı doğrulama (TOTP) kodları
* Doldurma ve kaydetme yalnız siz istediğinizde olur; parola yalnız kayıtlı olduğu sitenin adresine
  yazılır
* Kopyalananlar Windows pano geçmişine ve bulut panosuna alınmaz, 30 saniye sonra panodan silinir

**Sunucusuz cihaz eşitleme**

* Aynı ağdaki iki bilgisayar birbirini bulur ve ekrandaki tek seferlik kodla doğrudan eşleşir
  (X25519 + ML-KEM-768), ya da şifreli bir `.kuzgun-sync` dosyası taşırsınız. Sunucu ve hesap yoktur.
* Yer imleri, klasörler, parolalar, ayarlar, tema, Kalkan istisnaları ve açık sekmeler eşitlenir;
  geçmiş gönderilmez. Aynı kayıt iki yerde değiştiyse yeni olan kalır.

**Eklentiler**

* **Manifest V3** eklentileri klasörden veya `.zip` / `.crx` arşivinden yüklenir; izinler kurulumdan
  önce gösterilir
* Varsayılan olarak kapalıdır. Gizli sekmelerde ve KUZGUN arayüzünde çalışmaz, şifreli kasaya
  erişemez.

**Gamer Pulse**

Tam ekran bir oyun algılandığında (veya araç çubuğundan açtığınızda) arka plan sekmeleri uyutulur,
indirmeler kısılır ve **GAMER PULSE AKTİF** rozeti görünür. Algılama olay tabanlıdır.

**Yerleşik güç araçları**

* Chrome, Edge ve Brave **yer imi aktarma**
* **Gece modu**, Windows OCR ile **sayfadan metin okuma**, cihazda üretilen **QR köprüsü**
* Geçici e-posta adresi üretici: adresler ayrılmış `@kuzgun.invalid` uzantısındadır, **gelen
  kutusu yoktur** ve gönderilen ileti kimseye ulaşmaz
* İsteğe bağlı **şifreli DNS (DoH) ve TLS parçalama**: varsayılan kapalı, yalnız tarayıcı
  trafiğine uygulanır, VPN değildir
* Bölünmüş görünüm, X-Ray engelleme izleyicisi, yerel sayfa özeti, komut paleti, sağ tuşu basılı
  tutunca açılan komut halkası ve **panik ekranı**

### 1.0 ile gelenler

* **Altı dil:** Türkçe, English, Deutsch, Русский, Español, Français; ayarlardan seçince hemen değişir.
* **Görünüm:** dört tema, cam yüzeyler, sayfayı daraltan yan paneller, 30 saniyelik açılış sihirbazı ve
  gizlilik düzeyleri.
* **Sekmeler:** dikey sekmeler ve site grupları, sürükleyerek yan yana açma, Ctrl+Tab küçük resimleri,
  erteleme, geri sayım, çalışma alanları, ayrı hesaplar için konteyner sekmeleri, hızlı dok.
* **Ana sayfa:** sabitlenen siteler, istek üzerine haber akışı, hızlı not; başka tarayıcıdan yer imi,
  açık sekme ve (CSV ile) parola taşıma.
* **Adres çubuğu:** hesap, birim, renk ve döviz (Merkez Bankası kuru) cevabı.
* **Koruma:** takip eklerini silme, taklit adres uyarısı, çift uzantılı dosyaları engelleme, parola
  ekranlarını ekran görüntüsünden gizleme, parolasız Wi-Fi'de ek önlem, USB bellekle fiziksel anahtar.
* **Kasa:** şifreli notlar ve belgeler, ödeme kartı doldurma (güvenlik kodu saklanmaz), parola analizi,
  yanıltma kasası, Windows Hello, kurtarma paketi.
* **Medya:** resim içinde resim, video ve ses indirme, sesli okuma, sinema modu, görsel dönüştürücü, PDF
  ve medya istasyonu.
* **Yerel yardımcı:** kendi bilgisayarınızdaki model sunucusuyla (Ollama, LM Studio vb.) özet, soru-cevap,
  iki dilli okuma, koşul taraması; ses tanıma sunucusuyla altyazı ve sesli komut.
* **Sayfa araçları:** öğe gizleyici, çevrimdışı çanta, değer takipçisi, makrolar, tam sayfa görüntü, form
  kurtarma, fare hareketleri, ürün karşılaştırma, QR ile telefona dosya gönderme.

### Mimari

| Katman | Teknoloji |
|---|---|
| Çekirdek (`core-vault`) | Rust: kripto, kasa, filtre motoru, imzalı güncelleme |
| Kabuk (`desktop-client`) | Tauri v2; her sekme ayrı bir **WebView2** görünümü |
| Arayüz (`shared-ui`) | React 19, TypeScript, Tailwind CSS 4 |

* **Şifreli kasa:** Argon2id (64 MB, 3 tur, 4 şerit) ile türetilen anahtar, **XChaCha20-Poly1305**
  ile şifreleme, atomik A/B yazımı. Ana parola kurtarılamaz.
* **Sayfa ile kabuk ayrımı:** web sayfalarından ve eklentilerden gelen kabuk komutları reddedilir.
* **Sunucu yok:** güncellemeler ve filtre listesi Ed25519 imzalıdır.
* **Sıfır telemetri:** uygulama kendisi hakkında hiçbir yere veri göndermez. Tarayıcının kurduğu
  bağlantıların tamamı [PRIVACY.md](PRIVACY.md) dosyasında listelenir.

### Kurulum seçenekleri

| Paket | Dosya | Kime göre |
|---|---|---|
| Kurulum sihirbazı | `KUZGUN_<sürüm>_x64-setup.exe` | Çoğu kullanıcı |
| Kurumsal paket | `KUZGUN_<sürüm>_x64_tr-TR.msi` | Windows Installer ile dağıtım yapanlar |
| Taşınabilir | `KUZGUN-portable-<sürüm>.zip` | Kurulumsuz kullanım: veri uygulamanın klasöründe kalır |

* **Doğrulama:** indirdiğiniz dosyanın özetini `SHA256SUMS.txt` ile karşılaştırın:
  `Get-FileHash .\dosya -Algorithm SHA256`
* **SmartScreen:** dosyalar henüz bir Windows kod imzalama sertifikasıyla imzalı değildir. Uyarı
  çıkarsa önce özeti doğrulayın, ardından **Ek bilgi → Yine de çalıştır** deyin.
* **Gereksinim:** 64 bit Windows 10/11 ve Microsoft Edge WebView2 çalışma zamanı.

### Klavye kısayolları

| Kısayol | İşlev |
|---|---|
| `Ctrl+T` | Yeni sekme |
| `Ctrl+Shift+N` | Yeni gizli sekme |
| `Ctrl+W` | Sekmeyi kapat |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Sonraki / önceki sekme |
| `Ctrl+L` | Adres çubuğu |
| `Ctrl+R` veya `F5` | Yenile |
| `Ctrl+K` | Komut paleti |
| `Ctrl+D` | Yer imi ekle |
| `Ctrl+B` | Yer imleri |
| `Ctrl+H` | Geçmiş |
| `Ctrl+J` | İndirmeler |
| `Alt+D` | Gece modu |
| `Alt+S` | Sayfadan metin oku (OCR) |
| `Alt+Q` | QR kod |
| `Ctrl+Shift+X` | Panik ekranı |

### Bilinmesi gerekenler

* Şimdilik yalnızca **Windows**. Android ve iOS klasörleri iskelet aşamasındadır; parola yöneticisi
  ve eşitleme ekranları orada yoktur.
* Eşitleme **kendiliğinden çalışmaz**: her seferinde siz başlatır ve kodu yazarsınız. 0.2 sürümüyle ağ
  üzerinden eşleşmez; iki bilgisayarı da güncelleyin.
* Parola yöneticisi formları kendiliğinden doldurmaz; başka tarayıcıdan parolalar yalnız onun CSV
  dışa aktarımıyla alınır.
* Yerel yardımcı, altyazı ve sesli komut için sunucuyu **siz** kurarsınız; KUZGUN model içermez. HLS
  yayınları ve MP3/FLAC dönüştürme için kendi `ffmpeg` programınız gerekir.
* QR ile telefona gönderme yerel ağda **şifresizdir**; güvenmediğiniz ağda kullanmayın.
* Windows Hello penceresi, USB bellek anahtarı, açık Wi-Fi algılama, iki bilgisayar arasında cihaz bulma,
  gerçek `ffmpeg` ve gerçek bir telefonla aktarım yalnız yerine geçen düzeneklerle sınandı; gerçek
  donanımda denenmedi.
* Eklentiler için **mağaza ve otomatik güncelleme yoktur**, arşiv imzaları doğrulanmaz ve her Chrome
  eklenti özelliği çalışmayabilir. Bir siteye erişim verdiğiniz eklenti, orada yazdığınız veya
  doldurduğunuz parolaları da okuyabilir. Konteyner sekmelerinde eklentiler çalışmaz.
* Parmak izi koruması izlenmeyi zorlaştırır ama **anonimlik sağlamaz**; IP adresiniz gizlenmez.
* Videonun içine gömülü sponsor bölümleri atlanmaz.

### Kaynaktan derleme

Rust (stable), Node.js 22+ ve Windows gerekir.

```bash
npm --prefix shared-ui ci
npm --prefix desktop-client ci
cd desktop-client
npm run build -- --no-bundle     # target/release/kuzgun-desktop.exe
```

Kurulum paketleri (`npm run build`) güncelleme imza anahtarı ister. Testler:

```bash
cargo test --workspace
cd shared-ui && npm run typecheck && npm test
cd e2e && npm install && npm run drivers && npm run all   # gerçek WebView2 penceresi
```

### Lisans

KUZGUN, **GNU Affero Genel Kamu Lisansı v3.0 (AGPL-3.0-only)** ile dağıtılan özgür yazılımdır.
Ayrıntılar: [LICENSE](LICENSE) · [Gizlilik](PRIVACY.md) · [Kullanım şartları](TERMS.md) ·
[Güvenlik açığı bildirme](SECURITY.md)

---

## English

KUZGUN is a **local-first, serverless, telemetry-free** desktop browser for Windows. There is no
account; your bookmarks, history, passwords and settings stay in an encrypted vault on your device. Updates
and the filter list are signed static files on GitHub Releases, with no KUZGUN server in between.

The interface is available in Turkish, English, German, Russian, Spanish and French; the screenshots
show it in Turkish.

### Screenshots

All images below come from the running app, with an empty throw-away vault (taken with 0.2; 1.0 added
themes and new buttons).

**Encrypted vault and tools:** unlocking, command palette, throw-away address, Shield card, tool menu

![Encrypted vault and tool drawers](docs/media/kasa-ve-araclar.webp)

**Gamer Pulse game mode:** switched from the toolbar, with a badge in the status bar

![Gamer Pulse switching on and off](docs/media/gamer-pulse.webp)

![Close-up of the "GAMER PULSE AKTİF" (active) badge](docs/media/gamer-pulse-rozet.png)

**Browsing:** the project website open in KUZGUN

![A web page open in KUZGUN](docs/media/web-sayfasi.png)

<table>
<tr>
<td width="50%"><img src="docs/media/sifreli-kasa.png" alt="Locked vault screen"><br><sub>Locked vault</sub></td>
<td width="50%"><img src="docs/media/komut-paleti.png" alt="Command palette"><br><sub>Command palette (Ctrl+K)</sub></td>
</tr>
<tr>
<td><img src="docs/media/kalkan-karti.png" alt="Shield card"><br><sub>Shield card and hardware profile</sub></td>
<td><img src="docs/media/arac-menusu.png" alt="Tool menu"><br><sub>Tool menu</sub></td>
</tr>
<tr>
<td><img src="docs/media/gecici-adres.png" alt="Throw-away e-mail address dialog"><br><sub>Throw-away address generator (it has no inbox)</sub></td>
<td><img src="docs/media/gamer-pulse.png" alt="New tab with game mode on"><br><sub>Game mode on</sub></td>
</tr>
</table>

### Features

**Shield and DOM shield**

* Known tracker and ad requests are blocked before they reach the network; third-party cookies are off.
* Fingerprinting protection and a **hardware profile** you can renew (User-Agent, Canvas, WebGL, screen).
* Cookie consent banners are rejected or hidden; YouTube video ads are skipped.
* **KUZGUN Search:** Google results are cleaned on your device (ads and tracking parameters) and
  shown in the KUZGUN style.

**Password manager**

* Logins live inside the encrypted vault; none of them can be read while the vault is locked
* A strong password generator (8–128 characters) and two-step verification (TOTP) codes
* Filling and saving happen only when you ask, and a password is typed only into the address it was
  saved for
* Copied values stay out of Windows clipboard history and cloud clipboard, and are cleared after 30
  seconds

**Serverless device sync**

* Two computers on the same network find each other and pair directly with the one-time code on
  screen (X25519 + ML-KEM-768), or you carry an encrypted `.kuzgun-sync` file across. No server, no
  account.
* Bookmarks, folders, passwords, settings, theme, Shield exceptions and open tabs are synced; history
  is not sent. If a record changed on both sides, the newer one wins.

**Extensions**

* **Manifest V3** extensions install from a folder or a `.zip` / `.crx` archive; permissions are
  shown before installing
* Off by default. They do not run in private tabs or in KUZGUN's own interface, and cannot reach the
  encrypted vault.

**Gamer Pulse**

When a full-screen game is detected (or when you switch it on from the toolbar), background tabs are
put to sleep, downloads are slowed down and a **GAMER PULSE AKTİF** badge appears. Detection is
event-based.

**Built-in power tools**

* **Bookmark import** from Chrome, Edge and Brave
* **Night mode**, **reading text from a page** with Windows OCR, and a **QR bridge** generated on
  the device
* Throw-away e-mail address generator: addresses use the reserved `@kuzgun.invalid` domain, **have
  no inbox**, and mail sent to them reaches nobody
* Optional **encrypted DNS (DoH) and TLS fragmentation**: off by default, applies to the browser's
  traffic only, and is not a VPN
* Split view, X-Ray blocking monitor, on-device page summary, command palette, a command ring on
  holding the right mouse button, and a **panic screen**

### New in 1.0

* **Six languages:** Türkçe, English, Deutsch, Русский, Español, Français; the change is immediate.
* **Look:** four themes, glass surfaces, side panels that narrow the page, a 30-second first-run wizard
  with privacy levels.
* **Tabs:** vertical tabs and per-site groups, drag to split the view, Ctrl+Tab thumbnails, snoozing,
  countdowns, work spaces, container tabs for separate accounts, a quick dock.
* **New tab page:** pinned sites, a news feed on request, a quick note; move bookmarks, open tabs and (by
  CSV) passwords from another browser.
* **Address bar:** sums, units, colours and currency (Turkish central bank rates) answered as you type.
* **Protection:** tracking parameters removed, imitation-address warning, double-extension downloads
  blocked, password screens hidden from screenshots, extra care on password-less Wi-Fi, a USB stick as a
  physical key.
* **Vault:** encrypted notes and documents, payment card filling (no security code stored), password
  check, a decoy vault, Windows Hello, a recovery package.
* **Media:** picture-in-picture, video and audio download, read aloud, cinema mode, image converter, a PDF
  and media station.
* **Local assistant:** with a model server on your own computer (Ollama, LM Studio and the like):
  summaries, questions, bilingual reading, terms check; with a speech server: captions and voice commands.
* **Page tools:** element hider, offline bag, value watcher, macros, full-page capture, form recovery,
  mouse gestures, product comparison, sending a file to your phone by QR code.

### Architecture

| Layer | Technology |
|---|---|
| Core (`core-vault`) | Rust: cryptography, vault, filter engine, signed updates |
| Shell (`desktop-client`) | Tauri v2; every tab is its own **WebView2** view |
| Interface (`shared-ui`) | React 19, TypeScript, Tailwind CSS 4 |

* **Encrypted vault:** key derived with Argon2id (64 MB, 3 iterations, 4 lanes), encryption with
  **XChaCha20-Poly1305**, atomic A/B writes. The master password cannot be recovered.
* **Pages are separated from the shell:** shell commands coming from web pages and extensions are refused.
* **No server:** updates and the filter list are signed with Ed25519.
* **Zero telemetry:** the app sends no data about itself anywhere. Every connection the browser
  makes is listed in [PRIVACY.md](PRIVACY.md) (in Turkish).

### Installation options

| Package | File | For |
|---|---|---|
| Setup wizard | `KUZGUN_<version>_x64-setup.exe` | Most people |
| Enterprise package | `KUZGUN_<version>_x64_tr-TR.msi` | Deployment with Windows Installer |
| Portable | `KUZGUN-portable-<version>.zip` | No installation: data stays in the app's own folder |

* **Verify:** compare the digest of your download with `SHA256SUMS.txt`:
  `Get-FileHash .\file -Algorithm SHA256`
* **SmartScreen:** the files are not yet signed with a Windows code-signing certificate. If you get
  the warning, check the digest first, then choose **More info → Run anyway**.
* **Requirements:** 64-bit Windows 10/11 and the Microsoft Edge WebView2 runtime.

### Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+T` | New tab |
| `Ctrl+Shift+N` | New private tab |
| `Ctrl+W` | Close tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Ctrl+L` | Address bar |
| `Ctrl+R` or `F5` | Reload |
| `Ctrl+K` | Command palette |
| `Ctrl+D` | Add bookmark |
| `Ctrl+B` | Bookmarks |
| `Ctrl+H` | History |
| `Ctrl+J` | Downloads |
| `Alt+D` | Night mode |
| `Alt+S` | Read text from the page (OCR) |
| `Alt+Q` | QR code |
| `Ctrl+Shift+X` | Panic screen |

### Good to know

* **Windows only** for now. The Android and iOS folders are skeletons; they have no password manager or
  sync screens.
* Sync is **not automatic**: you start it each time and type the code. It cannot pair over the network
  with 0.2; update both computers.
* The password manager does not fill forms by itself; passwords move from another browser only
  through its CSV export.
* The local assistant, captions and voice commands need a server **you** run; KUZGUN ships no model. HLS
  streams and MP3/FLAC conversion need your own `ffmpeg`.
* Sending to a phone by QR code is **not encrypted** on the local network; do not use it on a network you
  do not trust.
* The Windows Hello prompt, the USB key, open Wi-Fi detection, device discovery between two computers,
  a real `ffmpeg` and a transfer to a real phone were tested against stand-ins only, not on real hardware.
* Extensions have **no store and no automatic updates**, archive signatures are not verified, and not
  every Chrome extension feature works. An extension you give access to a site can also read the
  passwords typed or filled there. Extensions do not run in container tabs.
* Fingerprinting protection makes tracking harder but **does not make you anonymous**; your IP
  address is not hidden.
* Sponsor segments embedded in a video are not skipped.

### Building from source

You need Rust (stable), Node.js 22+ and Windows.

```bash
npm --prefix shared-ui ci
npm --prefix desktop-client ci
cd desktop-client
npm run build -- --no-bundle     # target/release/kuzgun-desktop.exe
```

Installer packages (`npm run build`) require the update signing key. Tests:

```bash
cargo test --workspace
cd shared-ui && npm run typecheck && npm test
cd e2e && npm install && npm run drivers && npm run all   # a real WebView2 window
```

### License

KUZGUN is free software distributed under the **GNU Affero General Public License v3.0
(AGPL-3.0-only)**. Details: [LICENSE](LICENSE) · [Privacy](PRIVACY.md) · [Terms](TERMS.md) ·
[Reporting a vulnerability](SECURITY.md) (privacy and terms are in Turkish)
