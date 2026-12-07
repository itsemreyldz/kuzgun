# KUZGUN

**İz Bırakma. Görünmez Kal.** · *Zero Trace. Pure Speed.*

KUZGUN, Windows için **yerel öncelikli, sunucusuz ve telemetrisiz** bir masaüstü tarayıcısıdır.
Hesap açmazsınız; yer imleriniz, geçmişiniz ve ayarlarınız cihazınızdaki şifreli kasada durur.

[![Son sürüm](https://img.shields.io/github/v/release/itsemreyldz/kuzgun?label=son%20s%C3%BCr%C3%BCm&color=10B981&style=flat-square)](https://github.com/itsemreyldz/kuzgun/releases/latest)
[![Lisans: AGPL-3.0](https://img.shields.io/badge/lisans-AGPL--3.0-10B981?style=flat-square)](LICENSE)

![KUZGUN yeni sekme ekranı](website/assets/cockpit.png)

## İndirme ve kurulum

Tüm dosyalar [**GitHub Releases**](https://github.com/itsemreyldz/kuzgun/releases/latest) sayfasındadır:

| Dosya | Kime göre |
|---|---|
| `KUZGUN_<sürüm>_x64-setup.exe` | Çoğu kullanıcı: kurulum programı |
| `KUZGUN_<sürüm>_x64_tr-TR.msi` | Windows Installer paketi isteyenler |
| `KUZGUN-portable-<sürüm>.zip` | Kurulumsuz kullanım: tüm veri uygulamanın kendi klasöründe kalır |

* **Doğrulama:** indirdiğiniz dosyanın özetini `SHA256SUMS.txt` ile karşılaştırın:
  `Get-FileHash .\dosya -Algorithm SHA256`
* **SmartScreen:** dosyalar henüz bir Windows kod imzalama sertifikasıyla imzalı değildir. Uyarı
  çıkarsa önce özeti doğrulayın, ardından **Ek bilgi → Yine de çalıştır** deyin.
* **Gereksinim:** 64 bit Windows 10/11 ve Microsoft Edge WebView2 çalışma zamanı.

## Mimari

| Katman | Teknoloji |
|---|---|
| Çekirdek (`core-vault`) | Rust: kripto, kasa, filtre motoru, imzalı güncelleme |
| Kabuk (`desktop-client`) | Tauri v2; her sekme ayrı bir **WebView2** görünümü |
| Arayüz (`shared-ui`) | React 19, TypeScript, Tailwind CSS 4 |

* **Şifreli kasa:** Argon2id (64 MB, 3 tur, 4 şerit) ile türetilen anahtar, **XChaCha20-Poly1305**
  ile şifreleme, atomik A/B yazımı. Ana parola kurtarılamaz.
* **Sayfa ile kabuk ayrımı:** web sayfalarından gelen kabuk komutları reddedilir.
* **Sunucu yok:** güncellemeler ve filtre listesi GitHub Releases üzerindeki Ed25519 imzalı
  statik dosyalardan gelir.
* **Sıfır telemetri:** uygulama kendisi hakkında hiçbir yere veri göndermez. Tarayıcının kurduğu
  bağlantıların tamamı [PRIVACY.md](PRIVACY.md) dosyasında listelenir.

## Öne çıkan özellikler

### Kalkan ve DOM kalkanı

* Bilinen izleyici ve reklam istekleri ağa çıkmadan engellenir; üçüncü taraf çerezleri kapalıdır.
* Parmak izi koruması ve yenilenebilir **donanım profili** (User-Agent, Canvas, WebGL, ekran).
* Çerez onay kutuları reddedilir veya gizlenir; YouTube video reklamları atlanır.
* **KUZGUN Arama:** Google sonuçları cihazınızda temizlenir (reklam ve izleme parametreleri) ve
  KUZGUN görünümüyle gösterilir.

### Gamer Pulse oyun modu

Tam ekran bir oyun algılandığında (veya araç çubuğundan açtığınızda) arka plan sekmeleri uyutulur,
indirmeler kısılır ve durum çubuğunda **GAMER PULSE AKTİF** rozeti görünür. Algılama olay tabanlıdır.

### Yerleşik güç araçları

* Chrome, Edge ve Brave **yer imi aktarma**
* **Gece modu** (Alt+D), Windows OCR ile **sayfadan metin okuma** (Alt+S), cihazda üretilen
  **QR köprüsü** (Alt+Q)
* Geçici e-posta adresi üretici (adreslerin **gelen kutusu yoktur**)
* İsteğe bağlı **şifreli DNS (DoH) ve TLS parçalama**: varsayılan kapalı, yalnız tarayıcı
  trafiğine uygulanır, VPN değildir
* Bölünmüş görünüm, X-Ray engelleme izleyicisi, yerel sayfa özeti, komut paleti, sağ tuşu basılı
  tutunca açılan komut halkası ve **panik ekranı**

## Klavye kısayolları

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

## Bilinmesi gerekenler

* Şimdilik yalnızca **Windows**. Android ve iOS klasörleri iskelet aşamasındadır.
* Eklenti desteği, cihazlar arası eşitleme ve parola yöneticisi **yoktur**.
* Parmak izi koruması izlenmeyi zorlaştırır ama **anonimlik sağlamaz**; IP adresiniz gizlenmez.
* Videonun içine gömülü sponsor bölümleri atlanmaz.

## Kaynaktan derleme

Rust (stable), Node.js 22+ ve Windows gerekir.

```bash
npm --prefix shared-ui ci
npm --prefix desktop-client ci
cd desktop-client
npm run build -- --no-bundle     # target/release/kuzgun-desktop.exe
```

Kurulum paketleri (`npm run build`) güncelleme imza anahtarı ister.

```bash
cargo test --workspace
cd shared-ui && npm run typecheck && npm test
cd e2e && npm install && npm run drivers && npm run all   # gerçek WebView2 penceresi
```

## Lisans ve belgeler

KUZGUN, **GNU Affero Genel Kamu Lisansı v3.0 (AGPL-3.0-only)** ile dağıtılan özgür yazılımdır.
Ayrıntılar: [LICENSE](LICENSE) · [Gizlilik](PRIVACY.md) · [Kullanım şartları](TERMS.md) ·
[Güvenlik açığı bildirme](SECURITY.md)
