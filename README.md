<div align="center">

# KUZGUN

**İz Bırakma. Görünmez Kal.** · *Zero Trace. Pure Speed.*

[![Son sürüm / Latest release](https://img.shields.io/github/v/release/itsemreyldz/kuzgun?label=release&color=10B981&style=flat-square)](https://github.com/itsemreyldz/kuzgun/releases/latest)
[![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-10B981?style=flat-square)](LICENSE)
![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-111419?style=flat-square)
![Android 8+](https://img.shields.io/badge/Android-8%2B-111419?style=flat-square&logo=android&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-111419?style=flat-square&logo=rust&logoColor=white)
![Tauri v2](https://img.shields.io/badge/Tauri_v2-111419?style=flat-square&logo=tauri&logoColor=white)

### [Web sitesi · Website](https://kuzgun.itsemreyldz.workers.dev)

**İndir · Download (v2.0.0)**<br>
**Windows:** [Kurulum · Installer (.exe)](https://github.com/itsemreyldz/kuzgun/releases/download/v2.0.0/KUZGUN_2.0.0_x64-setup.exe) ·
[MSI](https://github.com/itsemreyldz/kuzgun/releases/download/v2.0.0/KUZGUN_2.0.0_x64_tr-TR.msi) ·
[Taşınabilir · Portable (.zip)](https://github.com/itsemreyldz/kuzgun/releases/download/v2.0.0/KUZGUN-portable-2.0.0.zip)<br>
**Android:** [arm64 (çoğu telefon · most phones)](https://github.com/itsemreyldz/kuzgun/releases/download/v2.0.0/KUZGUN_2.0.0_arm64.apk) ·
[armv7 (32 bit)](https://github.com/itsemreyldz/kuzgun/releases/download/v2.0.0/KUZGUN_2.0.0_armv7.apk) ·
[x86_64](https://github.com/itsemreyldz/kuzgun/releases/download/v2.0.0/KUZGUN_2.0.0_x86_64.apk)<br>
[Tüm sürümler · All releases](https://github.com/itsemreyldz/kuzgun/releases)

**[ [Türkçe](#türkçe) | [English](#english) ]**

<img src="docs/media/ana-ekran.png" alt="KUZGUN yeni sekme ekranı · KUZGUN new tab screen" width="900">

</div>

---

## Türkçe

KUZGUN, Windows ve Android için **yerel öncelikli, sunucusuz ve telemetrisiz** bir tarayıcıdır.
Hesap açmazsınız; yer imleriniz, geçmişiniz, parolalarınız ve ayarlarınız cihazınızdaki şifreli kasada durur.
Güncellemeler ve filtre listesi GitHub Releases üzerindeki imzalı statik dosyalardan gelir;
arada bir KUZGUN sunucusu yoktur.

### Ekran görüntüleri

Aşağıdaki görsellerin tümü çalışan 1.0 uygulamasından, birkaç örnek yer imi olan bir deneme kasasıyla
alınmıştır.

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

### KUZGUN 2.0: tanıtım videoları

Videolar çalışan uygulamanın kendi penceresinden kaydedildi (`node scripts/render-promo-videos.mjs`); ekranda başka
bir şey yoktur. Ajan gösterilerindeki yanıtlar gerçek bir yapay zekâ modelinden değil, uygulamayı denemek için
yazılmış yerel bir örnek sunucudandır. Videolarda ses yoktur.

| | |
|---|---|
| [![Tanıtım filmi](website/assets/videos/kuzgun-v2-hero-trailer.jpg)](assets/videos/kuzgun-v2-hero-trailer.mp4)<br>**Tanıtım filmi** · 57 sn · 16:9 · 1080p60 | [![Yapay zekâ, ajan ve tuval](website/assets/videos/kuzgun-v2-ai-canvas-demo.jpg)](assets/videos/kuzgun-v2-ai-canvas-demo.mp4)<br>**Yapay zekâ, ajan ve tuval** · 30 sn |
| [![Gizlilik ve biyometrik kasa](website/assets/videos/kuzgun-v2-privacy-biometric.jpg)](assets/videos/kuzgun-v2-privacy-biometric.mp4)<br>**Gizlilik ve biyometrik kasa** · 25 sn | [![Dikey kısa video](website/assets/videos/kuzgun-v2-vertical-reel.jpg)](assets/videos/kuzgun-v2-vertical-reel.mp4)<br>**Dikey kısa video** · 29 sn · 9:16 |

<table>
<tr>
<td width="50%"><img src="website/assets/shots/kalkan.png" alt="Kalkan denetimi"><br><sub>Kalkan denetimi ve otomatik silme</sub></td>
<td width="50%"><img src="website/assets/shots/xray.png" alt="X-Ray paneli"><br><sub>X-Ray: engellenen istekler</sub></td>
</tr>
<tr>
<td><img src="website/assets/shots/ajan.png" alt="Sayfa ajanı"><br><sub>Sayfa ajanı: adımlar ve sonuç (örnek model)</sub></td>
<td><img src="website/assets/shots/tuval.png" alt="Çalışma tuvali"><br><sub>Çalışma tuvali</sub></td>
</tr>
<tr>
<td><img src="website/assets/shots/yan-yana.png" alt="Yan yana görünüm"><br><sub>Yan yana görünüm</sub></td>
<td><img src="website/assets/shots/biyometrik-kasa.png" alt="Parmak iziyle aç ayarı"><br><sub>Parmak iziyle aç ayarı (PIN tek başına yetmez)</sub></td>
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

### 2.0 ile gelenler

* **Çalışma tuvali** (`kuzgun://canvas`): canlı web, not, alıntı ve tablo kartları, bağlantı çizgileri; panolar kasada.
* **Sayfa ajanı, iş akışları, gece araştırmacısı:** kendi modelinizle çalışır; okumak serbesttir, basmak, yazmak ve
  adres açmak her seferinde onay ister. Parola ve kart kutuları ajana görünmez.
* **X-Ray ve istek duvarı**, siteye özel **otomatik silme** (sekme kapanınca çerez ve yerel veri), parmak izi
  gürültüsü, takma kimlik, passkey, taklit adres.
* **Yerel hafıza** (kapalı gelir), PDF işaretleme ve karartma, tablo okuyucu, API istasyonu, ekran kaydı, imzalı
  sayfa kanıtı.
* **Model merkezi** (sabit adres, boyut ve SHA-256 ile indirme), iki cihaz arası şifreli köprü, 10 kapalı gelen
  yerleşik eklenti, eklenti SDK'sı, Alt+Space hızlı çubuk, Shamir parçalarıyla parola kurtarma.
* **Kasa:** son 5 sağlam anlık görüntü, tek `.kuzgun-vault` dosyasıyla taşıma, `kuzgun://health` sistem durumu.
* **Yalnız parmak iziyle açılan kasa:** Windows PIN'i kabul edilmez (Android'de yalnız `BIOMETRIC_STRONG`).
* **Android uygulaması** (`android-client/`, Kotlin + GeckoView): tek satırlık alt çubuk (geri, adres/arama, sekmeler, menü), tam ekran Ayarlar (arama motoru, biyometrik kilit, çerez ve site verisi temizleme, tema, dil), kart destesi, arka planda oynatma ve
  yüzen pencere, sallayarak imha, belge tarama, çevrimdışı sayfalar, veri tasarrufu, altı dil, varsayılan tarayıcı
  seçimi, uygulama içi güncelleme.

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
  yanıltma kasası, parmak iziyle açma, kurtarma paketi.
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
| Android (arm64) | `KUZGUN_<sürüm>_arm64.apk` | Çoğu telefon |
| Android (armv7) | `KUZGUN_<sürüm>_armv7.apk` | Eski 32 bit telefonlar |
| Android (x86_64) | `KUZGUN_<sürüm>_x86_64.apk` | Öykünücü, ChromeOS |

* **Doğrulama:** indirdiğiniz dosyanın özetini `SHA256SUMS.txt` ile karşılaştırın:
  `Get-FileHash .\dosya -Algorithm SHA256`
* **SmartScreen:** dosyalar henüz bir Windows kod imzalama sertifikasıyla imzalı değildir. Uyarı
  çıkarsa önce özeti doğrulayın, ardından **Ek bilgi → Yine de çalıştır** deyin.
* **Gereksinim:** 64 bit Windows 10/11 ve Microsoft Edge WebView2 çalışma zamanı.
* **Android:** 8.0 ve üstü. APK'yı açarken "bilinmeyen kaynaklardan yükleme" izni istenir; mağaza yoktur. Uygulama
  güncellemeyi indirmeden önce paket adını ve imzayı denetler; bu yüzden bir sürümün APK'ları hep aynı anahtarla
  imzalanır. İmzası "geçici anahtar" olan (`…_temporary-key.apk`) bir derleme sonradan güncellenemez, kaldırılıp
  yeniden kurulur.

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

* **Windows ve Android.** iOS klasörü iskelet aşamasındadır (bu bilgisayarda derlenemedi). Android uygulaması ilk kez
  yayımlanıyor: bir telefonda açılıp kurulum ekranına kadar denendi; parmak izi, dokunma hareketleri, medya servisi,
  kamera, ses tanıma, veri tasarrufu eklentisi ve uygulama içi güncelleme gerçek cihazda henüz denenmedi.
* Sayfa ajanı, iş akışları ve gece araştırmacısı yalnız örnek bir model sunucusuyla sınandı; gerçek bir modelin görevi
  başarma oranı ölçülmedi. Model merkezinin yerel motoru hiç indirilip çalıştırılmadı.
* Parmak iziyle açma, bu bilgisayarda parmak izi okuyucu olmadığı için gerçek parmakla denenmedi; iki cihaz arası
  köprü ve eşitleme iki ayrı makinede denenmedi.
* Eşitleme **kendiliğinden çalışmaz**: her seferinde siz başlatır ve kodu yazarsınız. 0.2 sürümüyle ağ
  üzerinden eşleşmez; iki bilgisayarı da güncelleyin.
* Parola yöneticisi formları kendiliğinden doldurmaz; başka tarayıcıdan parolalar yalnız onun CSV
  dışa aktarımıyla alınır.
* Yerel yardımcı, altyazı ve sesli komut için sunucuyu **siz** kurarsınız; KUZGUN model içermez. HLS
  yayınları ve MP3/FLAC dönüştürme için kendi `ffmpeg` programınız gerekir.
* QR ile telefona gönderme yerel ağda **şifresizdir**; güvenmediğiniz ağda kullanmayın.
* Parmak iziyle açma, USB bellek anahtarı, açık Wi-Fi algılama, iki bilgisayar arasında cihaz bulma,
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

KUZGUN is a **local-first, serverless, telemetry-free** browser for Windows and Android. There is no
account; your bookmarks, history, passwords and settings stay in an encrypted vault on your device. Updates
and the filter list are signed static files on GitHub Releases, with no KUZGUN server in between.

The interface is available in Turkish, English, German, Russian, Spanish and French; the screenshots
show it in Turkish.

### Screenshots

All images below come from the running 1.0 app, with a throw-away vault holding a few example
bookmarks.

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

### KUZGUN 2.0: promo videos

The videos were recorded from the running app's own window (`node scripts/render-promo-videos.mjs`); nothing else is on
screen. The agent's answers in the demos come from a small local stand-in server written to try the app, not from a
real AI model. The videos have no sound.

| | |
|---|---|
| [![Hero trailer](website/assets/videos/kuzgun-v2-hero-trailer.jpg)](assets/videos/kuzgun-v2-hero-trailer.mp4)<br>**Hero trailer** · 57 s · 16:9 · 1080p60 | [![AI, agent and canvas](website/assets/videos/kuzgun-v2-ai-canvas-demo.jpg)](assets/videos/kuzgun-v2-ai-canvas-demo.mp4)<br>**AI, agent and canvas** · 30 s |
| [![Privacy and biometric vault](website/assets/videos/kuzgun-v2-privacy-biometric.jpg)](assets/videos/kuzgun-v2-privacy-biometric.mp4)<br>**Privacy and biometric vault** · 25 s | [![Vertical reel](website/assets/videos/kuzgun-v2-vertical-reel.jpg)](assets/videos/kuzgun-v2-vertical-reel.mp4)<br>**Vertical reel** · 29 s · 9:16 |

<table>
<tr>
<td width="50%"><img src="website/assets/shots/kalkan.png" alt="Shield card"><br><sub>Shield card and auto-shred</sub></td>
<td width="50%"><img src="website/assets/shots/xray.png" alt="X-Ray panel"><br><sub>X-Ray: blocked requests</sub></td>
</tr>
<tr>
<td><img src="website/assets/shots/ajan.png" alt="Page agent"><br><sub>Page agent: steps and result (stand-in model)</sub></td>
<td><img src="website/assets/shots/tuval.png" alt="Work canvas"><br><sub>Work canvas</sub></td>
</tr>
<tr>
<td><img src="website/assets/shots/yan-yana.png" alt="Split view"><br><sub>Split view</sub></td>
<td><img src="website/assets/shots/biyometrik-kasa.png" alt="Unlock with fingerprint setting"><br><sub>Unlock with fingerprint (a PIN alone is not enough)</sub></td>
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

### New in 2.0

* **Work canvas** (`kuzgun://canvas`): live web, note, quote and table cards with connecting lines; boards live in the vault.
* **Page agent, workflows, night researcher:** runs on your own model; reading is free, while pressing, typing and
  opening an address each ask for your approval every time. Password and card fields are never shown to the agent.
* **X-Ray and request wall**, per-site **auto-shred** (cookies and local data when the tab closes), fingerprint
  noise, burner identity, passkeys, look-alike address warnings.
* **Local memory** (off by default), PDF marking and redaction, table reader, API station, screen recording, signed
  page proof.
* **Model hub** (fixed address, size and SHA-256), encrypted device-to-device bridge, 10 built-in add-ons that ship
  disabled, add-on SDK, Alt+Space quick bar, password recovery with Shamir shares.
* **Vault:** the last 5 healthy snapshots, one `.kuzgun-vault` file to move everything, `kuzgun://health` system status.
* **Fingerprint-only quick unlock:** the Windows PIN is refused (Android: `BIOMETRIC_STRONG` only).
* **Android app** (`android-client/`, Kotlin + GeckoView): one-line bottom bar (back, address/search, tabs, menu), full-screen settings (search engine, biometric lock, clearing cookies and site data, theme, language), tab deck, background playback and
  picture-in-picture, shake to wipe, document scanning, offline pages, data saver, six languages, default-browser
  role, in-app updates.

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
  check, a decoy vault, fingerprint unlock, a recovery package.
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
| Android (arm64) | `KUZGUN_<version>_arm64.apk` | Most phones |
| Android (armv7) | `KUZGUN_<version>_armv7.apk` | Older 32-bit phones |
| Android (x86_64) | `KUZGUN_<version>_x86_64.apk` | Emulators, ChromeOS |

* **Verify:** compare the digest of your download with `SHA256SUMS.txt`:
  `Get-FileHash .\file -Algorithm SHA256`
* **SmartScreen:** the files are not yet signed with a Windows code-signing certificate. If you get
  the warning, check the digest first, then choose **More info → Run anyway**.
* **Requirements:** 64-bit Windows 10/11 and the Microsoft Edge WebView2 runtime.
* **Android:** 8.0 and later. Opening the APK asks for "install unknown apps" permission; there is no store. The app
  checks the package name and the signature before it installs an update, so all APKs of a release are signed with the
  same key. A build signed with a one-time key (`…_temporary-key.apk`) cannot be updated in place: remove it and
  install again.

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

* **Windows and Android.** The iOS folder is a skeleton (it could not be built on the development computer). The
  Android app is shipping for the first time: it was opened on one phone and tried as far as the setup screen; fingerprint,
  touch gestures, the media service, camera, speech recognition, the data-saver extension and in-app updates have not
  been tried on a real device yet.
* The page agent, workflows and night researcher were tested only with a stand-in model server; how often a real
  model completes a task was not measured. The model hub's local engine was never downloaded and run.
* Unlocking with a fingerprint was not tried with a real finger (the development computer has no fingerprint reader);
  the device-to-device bridge and sync were not tried on two separate machines.
* Sync is **not automatic**: you start it each time and type the code. It cannot pair over the network
  with 0.2; update both computers.
* The password manager does not fill forms by itself; passwords move from another browser only
  through its CSV export.
* The local assistant, captions and voice commands need a server **you** run; KUZGUN ships no model. HLS
  streams and MP3/FLAC conversion need your own `ffmpeg`.
* Sending to a phone by QR code is **not encrypted** on the local network; do not use it on a network you
  do not trust.
* Fingerprint unlock, the USB key, open Wi-Fi detection, device discovery between two computers,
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
