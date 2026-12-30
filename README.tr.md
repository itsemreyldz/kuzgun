<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/signature-dark.svg">
  <img src="docs/media/signature-light.svg" alt="KUZGUN Lykia" width="340">
</picture>

**Alan senin.**

Yer imlerini, geçmişini ve parolalarını kendi cihazındaki şifreli kasada tutan, Windows için açık kaynaklı tarayıcı.

[Web sitesi](https://kuzgun.itsemreyldz.workers.dev/) · [İndir](https://github.com/itsemreyldz/kuzgun/releases/latest) · [English](README.md) · [Güvenlik açığı bildir](https://github.com/itsemreyldz/kuzgun/security/advisories/new)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/tr-dark/hero-1600.webp">
  <img src="website/assets/shots/tr-light/hero-1600.webp" alt="KUZGUN Lykia'nın yeni sekmesi: tek satırlık çubuk, arama alanı ve Lykia kıyısı çizimi" width="920">
</picture>

</div>

<!-- status:start -->
> **Durum.** Kararlı sürüm: **KUZGUN Lykia (3.2.1)**.
<!-- status:end -->

## Neden KUZGUN?

- **Verin sende kalır.** Yer imleri, geçmiş, parolalar ve notlar bilgisayarındaki tek bir şifreli kasada durur. KUZGUN hesabı ve sunucusu yoktur.
- **Koruma görünür.** Kalkan, listesindeki reklam ve izleyici isteklerini cihazdan çıkmadan durdurur, kaçını durdurduğunu söyler ve tek bir site için gevşetilebilir.
- **Pencere sana benzer.** Açık ve koyu temalar, kendi duvar kâğıdın, yeni sekmede sakin ortamlar, sadeleştirip genişletebildiğin bir düzen.
- **Yapay zekâ senin şartlarınla.** Sayfa özeti dışındaki araçlar yalnız senin çalıştırdığın model sunucusuyla konuşur; sayfa ajanı basmadan ve yazmadan önce sorar.

KUZGUN seni anonim yapmaz ve VPN değildir: siteler IP adresini görür. Sayfaları hazır bir motor çizer (Windows'ta Microsoft Edge WebView2); KUZGUN'un kendi işi kasa, Kalkan ve arayüzdür.

## İndir

| Platform | Paket | Durum |
| --- | --- | --- |
| Windows 10/11, 64 bit | [Kurulum programı, MSI veya taşınabilir ZIP](https://github.com/itsemreyldz/kuzgun/releases/latest) | Kararlı |
| Android 8+ | [2.0.1 APK dosyaları](https://github.com/itsemreyldz/kuzgun/releases/tag/v2.0.1) | Deneme; geçici anahtarla imzalı, sonraki sürüme güncellenemeyebilir |
| iOS, macOS, Linux | – | Yok |

Windows'ta Microsoft Edge WebView2 bileşeni gerekir; çoğu bilgisayarda hazır gelir. Paketlerde henüz Windows kod imzalama sertifikası yoktur, bu yüzden Windows bilinmeyen yayımcı uyarısı gösterebilir. İndirdiğin dosyanın özetini aynı sürüm sayfasındaki `SHA256SUMS.txt` ile karşılaştır, tutmayan dosyayı açma:

```powershell
Get-FileHash .\indirdigin-dosya -Algorithm SHA256
```

Uygulama içi güncellemeler Ed25519 imzasıyla denetlenir ve ancak sen onaylayınca kurulur.

## Neler yapar?

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/tr-dark/split-960.webp"><img src="website/assets/shots/tr-light/split-960.webp" alt="Tek pencerede yan yana iki sayfa"></picture><br><b>Sekmeler.</b> Adlı gruplar, yan yana iki sayfa, çalışma alanları, uyuyan sekmeler, dikey veya yatay şerit.</td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/tr-dark/shield-960.webp"><img src="website/assets/shots/tr-light/shield-960.webp" alt="Bir sayfanın üstünde Kalkan kartı"></picture><br><b>Kalkan.</b> Bulunduğun sitenin durdurulan izleyicileri, izinleri ve verisi tek kartta.</td>
</tr>
<tr>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/tr-dark/lock-960.webp"><img src="website/assets/shots/tr-light/lock-960.webp" alt="Kasanın kilit ekranı"></picture><br><b>Kasa.</b> Ana parolayla veya Windows hesabınla açılan parolalar, kodlar, notlar ve belgeler; iki kopya, beş anlık görüntü ve isteğe bağlı kurtarma parçaları.</td>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/tr-dark/draw-960.webp"><img src="website/assets/shots/tr-light/draw-960.webp" alt="Örnek bir faturanın satırları karartılmış çizim düzenleyicisi"></picture><br><b>Çizim ve PDF.</b> Resim ve PDF'leri işaretle. Karartılan yazı dışa aktarılan dosyada bulunmaz.</td>
</tr>
</table>

<picture><source media="(prefers-color-scheme: dark)" srcset="website/assets/shots/tr-dark/player-1600.webp"><img src="website/assets/shots/tr-light/player-1600.webp" alt="Bir sayfanın üstünde küçük oynatıcı"></picture>

**Küçük oynatıcı.** Videonun yanındaki tek düğme onu baştan yüklemeden ayrı bir pencereye alır. Yerini ve boyutunu hatırlar, istersen üstte kalır, geldiği sekmeye geri döner. Korumalı yayınlarda ve izin vermeyen sitelerde çalışmayabilir.

**Hareketin ölçüsü senin.** Kapalı’dan kendi sayılarına kadar yedi profil. Windows’ta hareket azaltılmışsa o geçerlidir.

Arayüz Türkçe, İngilizce, Almanca, Rusça, İspanyolca ve Fransızcadır.

## Gizlilik

KUZGUN'un ne sakladığı, kendi kurduğu her bağlantı ve her birinin nasıl kapatılacağı [Gizlilik Politikası](PRIVACY.md)'nda yazılıdır. Kısaca: telemetri, reklam kimliği ve gönderilen çökme raporu yoktur. Uygulama yaklaşık altı saatte bir GitHub'dan yeni sürüm ve filtre listesi sorar; bunu kapatabilirsin.

Çerezler ve önbellek web motoruna aittir. Windows hesabınla korunur, kasayla şifrelenmez.

## Yapay zekâ ve izinler

KUZGUN model içermez. Özet, model olmadan cihazda çıkarılır; soru, çeviri, sayfa ajanı ve araştırma için bu bilgisayarda veya kendi ağında çalıştırdığın bir sunucu (örneğin Ollama veya LM Studio) gerekir.

Açık sayfayı okumak serbesttir. Basmak, yazmak ve adres açmak her seferinde onayını ister. Parola ve ödeme kartı kutuları listelenmez ve doldurulmaz. Bu araçlar şimdiye kadar örnek bir sunucuyla denendi; gerçek modellerin görevleri ne kadar iyi bitirdiği ölçülmedi.

## Mimari

| Bileşen | Sorumluluk |
| --- | --- |
| `core-vault` | Rust: şifreleme, kasa, filtre motoru, imzalı güncellemeler |
| `desktop-client` | Tauri v2: Windows kabuğu ve her sekme için bir WebView2 görünümü |
| `shared-ui` | React 19, TypeScript ve Tailwind CSS 4: arayüz |
| `android-client` | Kotlin ve GeckoView: Android uygulaması |
| `e2e` | Gerçek pencereyi süren WebdriverIO testleri |

Kasa Argon2id (64 MB, 3 geçiş, 4 kol) ve XChaCha20-Poly1305 kullanır, iki kopyaya atomik yazılır. Güncellemeler ve filtre listeleri Ed25519 imzalıdır. Cihaz eşleştirme X25519 ile ML-KEM-768'i birlikte kullanır. Web sayfaları kabuğun komutlarını çağıramaz. Bunlar kodda anlatılan tasarım kararlarıdır, bir belge değildir: bağımsız denetim yapılmadı.

## Kaynaktan derleme

Windows, kararlı Rust, Node.js 22 veya yenisi ve WebView2 bileşeni gerekir.

```bash
npm --prefix shared-ui ci
npm --prefix desktop-client ci
npm --prefix desktop-client run build -- --no-bundle
```

Program `target/release/kuzgun-desktop.exe` olarak yazılır. Güncelleme dosyalarıyla birlikte kurulum paketi üretmek için kendi imza anahtarın gerekir.

## Testler

```bash
cargo test --workspace
npm --prefix shared-ui run typecheck
npm --prefix shared-ui test
node --test "website/test/*.test.mjs" "scripts/test/*.test.mjs"
```

Pencere testleri gerçek programı açar:

```bash
npm --prefix e2e ci
npm --prefix e2e run drivers
npm --prefix e2e run all
```

## Bilinen sınırlar

- Windows paketlerinde henüz kod imzalama sertifikası yok.
- Arayüzün adları, kontrastı ve klavye kullanımı denetlendi; gerçek bir ekran okuyucu kullanıcısıyla henüz denenmedi.
- Parmak iziyle açma, USB anahtarı ve cihazlar arası eşitleme farklı gerçek donanımlarda denenmedi.
- Eşitlemeyi yalnız sen başlatırsın. QR koduyla telefona dosya aktarma şifresizdir; güvenmediğin ağda kullanma.
- Eklentiler: Manifest V3'ün bir bölümü çalışır. Eklenti mağazası ve otomatik güncelleme yoktur; bir sitede izin verdiğin eklenti orada yazdıklarını okuyabilir.
- Bazı ses ve video dönüştürmeleri bilgisayarında FFmpeg ister.
- Önceden kurtarma parçası oluşturmadıysan unutulan ana parola kurtarılamaz.
- Parolasız açılış (Standart kullanım), Windows hesabını kullanabilen herkesin KUZGUN’u da açabilmesi demektir. O hesap veya bilgisayar değişirse önceden alınmış kurtarma kodu, kasanın parolası varsa o parola gerekir. Taşınabilir sürüm her zaman parola ister.
- Bir kişinin bildirdiği beklenmeyen kapanma yinelenemedi. YouTube’da kaybolan adresin nedeni 3.0.3’te bulunup düzeltildi; yavaşlığı bildiren kişide de aynı neden miydi, doğrulanmadı. Açık kalanlar: [docs/ACIK-GOREVLER.md](docs/ACIK-GOREVLER.md).
- Motorun SmartScreen adres denetimi, adresler Microsoft'a gitmesin diye kapalıdır; bu yüzden onun zararlı site uyarılarını almazsın.
- Çok sayfa açılan uzun oturumlarda Windows'un yazı girişi (`ctfmon`) bellek biriktirebilir ve bu, Windows oturumu kapanınca boşalır. Ayarlar › Performans › Sayfa çizimi › Otomatik çoğu bilgisayarda önler; Optimize'ın kısıtlamaları orada yazar.

## Yol haritası

Tarihsiz niyetler: Windows kod imzalama sertifikası, şifrelemenin bağımsız incelemesi, kalıcı Android imza anahtarı ve daha çok cihazda deneme, ekran okuyucu kullananlarla denemeler (ardından daha az bellek biriktiren sayfa çiziminin varsayılan yapılması), kalemli bilgisayarda deneme. Bilinen küçük işler: [docs/ACIK-GOREVLER.md](docs/ACIK-GOREVLER.md).

## Katkıda bulunma

Hata bildirimi, çeviri, erişilebilirlik bulgusu ve kod katkısı değerlidir. Büyük bir değişiklikten önce [kayıt aç](https://github.com/itsemreyldz/kuzgun/issues); kullandığın sürümü, Windows'u ve sorunun nasıl yeniden oluşturulacağını yaz, yapabiliyorsan test ekle. Parola, kasa dosyası veya kişisel bilgi ekleme. Güvenlik sorunlarını [özel olarak](SECURITY.md) bildir.

## Lisans

[AGPL-3.0-only](LICENSE) · [Gizlilik](PRIVACY.md) · [Kullanım şartları](TERMS.md) · [Güvenlik](SECURITY.md)
