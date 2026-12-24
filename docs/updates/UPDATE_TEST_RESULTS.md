# Güncelleme testleri

Aday: `lykia/3.0.0` dalı, 24 Aralık 2026. Gerçek yayın yapılmadı. Pencere testleri her koşuda ürettiği **ayrı deneme anahtarlarını** ve
`127.0.0.1` üzerindeki yerel bir sürüm sunucusunu kullanır (`e2e/test/releases.mjs`); ürünün anahtarları hiçbir testte yoktur.

| Durum | Nasıl sınandı | Sonuç |
|---|---|---|
| 2.0.1 → 3.0.0, 3.0.0 → 3.0.1, 3.0.1 → 3.1.0, beta → beta → RC → kararlı | sürüm kuralı, `each_channel_goes_forward_only` | geçti |
| 2.0.1 → 3.0 → 2.0.1 → 3.0, iki gerçek program ve kasa | `e2e/scripts/from-two.mjs` | geçti (24 Aralık, 5/5; iki taraf da test komutlu derleme) |
| Kararlı kanala beta ve RC sunulmaz; aynı ve eski sürüm sunulmaz | aynı kural testi, `zz-updates` | geçti |
| Yanlış imza, değiştirilmiş paket, eksik veya bozuk bilgi | `updater/tests`, `updates/tests`, `zz-updates` | geçti; hiçbiri kurulmadı |
| Yarıda kesilen bağlantı, yavaş indirme, iptal | `zz-updates` | geçti; yarım dosya kullanılmadı |
| İnternet yok ile “güncel” ayrımı | `zz-updates` | geçti |
| Ölçülü bağlantı | `zz-updates` | geçti; indirme kullanıcıya bırakıldı |
| Başlamayan kurulum; yeniden açılınca eski sürüm | `zz-updates`, `journal` testleri | geçti; iki başarısızlıktan sonra kendiliğinden denenmiyor |
| Kasa, tema, ayar, yer imi ve oturumun korunması | `from-two.mjs`, `migrator` testleri, `zz-recover` | geçti |
| Gizli sekmenin oturuma yazılmaması | oturum testleri | geçti |
| Bildirim sürüm başına bir kez; oyun, kayıt ve odakta sessiz | `updates.test`, `journal` testleri | geçti |
| Yenilikler bir kez, düzeltme sürümünde hiç | `zz-updates`, `updates.test` | geçti |
| Taşınabilir kopya kendini kurmaz | `zs-updates` | geçti |
| NSIS ve MSI: üzerine kurma, kaldırma, kasanın kalması | `setup-walk.ps1`, `installed.mjs`, ikiz kimlikle | geçti (3.0.0-alpha.1 paketleri) |

Sekiz durumun (iniyor, bulundu, hazır, güncel, çevrimdışı, imza hatası, yenilikler, geldi) açık ve koyu temadaki gerçek pencere resimleri `e2e/shots/guncelleme-*` adıyla çıkar.

## Sınanmayanlar

* **Gerçek imzalı yayınla uçtan uca güncelleme.** Authenticode sertifikası ve bir yayın gerekir; ikisi de bu çalışmanın dışında.
* `release.yml` ve `verify.yml` GitHub'da koşulmadı; yalnız yapıları ve betikleri yerelde sınandı.
* Dolu disk: gereken yer hesaplanıp denetleniyor, dolu bir diskte denenmedi.
* Kurulum sürerken elektrik kesilmesi ve başka bir programın kilitlediği dosya.
