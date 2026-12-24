# Güncelleme mimarisi

Sunucu yoktur. GitHub Releases'taki imzalı `latest.json` okunur; ikinci bir güncelleyici eklenmedi.

```
updates/center.rs   durum, tempo, komutlar      core_vault::updater          imza, sürüm kuralı, özet
updates.rs          teklif, indirme, geri dönüş core_vault::updater::journal kayıt, bekleme süreleri
features/updates    ekran, kart, yenilikler     scripts/release*             yayın
```

## Akış

`Aranıyor → bulundu → indiriliyor → doğrulanıyor → hazır → kuruluyor`; yan durumlar `güncel`, `çevrimdışı`, `başarısız`.
Kabuk her değişikliği `kuzgun://update-status` ile söyler; arayüz tahmin yürütmez. "Güncel" yalnız imzası doğrulanmış bir
yanıttan sonra yazılır. Yüzde, imzalı bilgideki boydan hesaplanır; boyu olmayan adımda belirsiz çubuk görünür.

| Karar | Uygulama |
|---|---|
| Ne zaman | açılıştan 20 sn sonra, sonra 6 saatte bir; ±%20 dağıtılır. Hatada 15 dk'dan başlayıp ikiye katlanır, 6 saati geçmez |
| Aynı anda iki istek | tek kilit: ikincisi sürene katılır, aynı sürüm iki kez inmez |
| Zaman aşımı | bağlantı ve okuma sınırlı; yarım kalan indirme kullanılmaz |
| Ölçülü bağlantı | Windows'un kendi bilgisi; indirme kullanıcıya bırakılır (ayarla açılır) |
| Disk | paketin 4 katı + 200 MB yoksa indirme başlamaz |
| Kurulum | yalnız kullanıcının düğmesiyle; önce kaydedilmemiş çizim, PDF ve indirme adıyla söylenir, oturum kaydedilir |
| Bildirim | sürüm başına bir kez; oyunda, kayıtta ve odakta kart çıkmaz. Menüde küçük nokta kalır, alt çubuk yoktur |
| Yenilikler | imzalı bilgideki not `updates.json`'da durur; yalnız düz yazı gösterilir. Büyük/ara sürümde bir satır, bir kez; düzeltmede hiç |

## Güven

1. `latest.json` Ed25519 ile, programın içindeki açık anahtara karşı doğrulanır; imzasız veya yabancı imzalı bilgi okunmaz.
2. Adres `https` olmak zorundadır; boy ve BLAKE3 özeti imzalı bilgiyle aynı olmalıdır.
3. Paketin ayrı minisign imzası, sürüm numarasıyla birlikte doğrulanır.
4. Kurulum anında kanal ve sürüm kuralı bir kez daha sorulur.

`updates.json` yalnız son denetim zamanını, hata sayısını ve kurulan sürümün notunu tutar; adres, kimlik ve gezinme bilgisi yoktur.
`e2e` özelliğiyle derlenen deneme sürümü `http://127.0.0.1` sunucusunu ve deneme anahtarını kabul eder; bu kod yayın derlemesine girmez.

## Kurtarma

Başlamayan veya sürümünü getirmeyen kurulum açılışta anlaşılır: çalışan sürüm ve kasa olduğu gibi kalır, ekran nedenini söyler. Aynı sürüm iki
kez başaramazsa kendiliğinden yeniden denenmez. Geri dönüş önce imzalı kurulumu indirir, sonra kasayı o sürümün biçimine getirir; kurulum
başlamazsa kasayı geri koyar.

## Bilerek yapılmayanlar

* **Kapatırken güncelle:** Windows kurulum programı işini bitirince KUZGUN'u yeniden açıyor; "kapat" diyen kullanıcıya program geri
  gelirdi. Kurulum yalnız "Yeniden başlat ve güncelle" ile yapılır.
* **ETag:** bilgi dosyası 4 KB'ın altında ve altı saatte bir okunuyor; kazancı yok, saklanan bir izi olurdu.
* **Taşınabilir kopyada kurulum:** kendi klasörünü değiştirmez; yeni sürümü söyler ve indirme sayfasını açar.
* **Sürüm başına kullanıcı oranı (kademeli dağıtım):** kopyaları saymak gerekir; telemetri yok.

## Paket türleri

| Tür | Güncelleme |
|---|---|
| NSIS (`-setup.exe`) | kendi içinden, NSIS paketiyle |
| MSI | kendi içinden, MSI paketiyle; ön sürüm MSI olarak yayımlanmaz |
| Taşınabilir (`.zip`) | yalnız haber verir |
| Android APK | kendi akışı: APK'nın SHA-256 özeti ve imza kimliği |
