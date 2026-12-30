# Güncelleme testleri

Sürüm: 3.0.3, 26 Aralık 2026 (3.0.0, 3.0.1 ve 3.0.2’nin sonuçları da tablodadır). Pencere testleri her koşuda ürettiği **ayrı deneme anahtarlarını** ve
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
| **Yayımlanmış 2.0.1 → yayımlanmış 3.0.0, canlı GitHub üzerinden** | `live-update.yml`, temiz Windows: ekrandaki düğmelerle, içeriden sürmeden | geçti: 2.0.1 sürümü kendisi buldu, imzayı doğruladı, kurdu, 3.0.0 kendisi açıldı, 2.0.1’in kasası aynı parolayla açıldı |
| **Yayımlanmış 3.0.0 → yayımlanmış 3.0.1, canlı GitHub üzerinden** | `live-update.yml`, temiz Windows; NSIS, sessiz NSIS, MSI ve denetimi kapatmış kullanıcı ayrı ayrı | dördü de geçti: kendiliğinden denetim kartı ve menü işaretini gösterdi, Windows bildirimi sistemin listesinde bulundu, “Daha sonra” kartı kapatıp işareti bıraktı, kurulumdan sonra aynı parola, açık sayfa ve denetim tercihi yerindeydi, sürüm yeniden önerilmedi |
| **Yayımlanmış 3.2.0 → yayımlanmış 3.2.1, canlı GitHub üzerinden** | `live-update.yml`, temiz Windows; NSIS, sessiz NSIS, MSI, denetimi kapatmış kullanıcı ve taşınabilir kopya ayrı ayrı | beşi de geçti: kendiliğinden bulunan üç yolda Windows bildirimi sistemin listesinde; taşınabilir kopya yalnız haber verdi, hiçbir şey kurmadı |
| **Yayımlanmış 3.1.0 → yayımlanmış 3.2.0, canlı GitHub üzerinden** | `live-update.yml`, temiz Windows; NSIS, sessiz NSIS, MSI, denetimi kapatmış kullanıcı ve taşınabilir kopya ayrı ayrı | beşi de geçti: kendiliğinden bulunan üç yolda Windows bildirimi sistemin listesinde; kurulumdan sonra aynı parola, açık kalan sayfa ve seçimler yerinde; taşınabilir kopya yalnız haber verdi |
| **Yayımlanmış 3.0.3 → yayımlanmış 3.1.0, canlı GitHub üzerinden** | `live-update.yml`, temiz Windows; NSIS, sessiz NSIS, MSI, denetimi kapatmış kullanıcı ve taşınabilir kopya ayrı ayrı | beşi de geçti: kendiliğinden bulunan üç yolda Windows bildirimi sistemin listesinde; kurulumdan sonra aynı parola, açık kalan sayfa ve seçimler yerinde; taşınabilir kopya yalnız haber verdi |
| **Yayımlanmış 3.0.2 → yayımlanmış 3.0.3, canlı GitHub üzerinden** | `live-update.yml`, temiz Windows; NSIS, sessiz NSIS, MSI, denetimi kapatmış kullanıcı ve taşınabilir kopya ayrı ayrı | beşi de geçti: kurulumdan sonra aynı parola, açık kalan sayfa ve seçimler yerinde; taşınabilir kopya yalnız haber verdi |
| **Yayımlanmış 3.0.1 → yayımlanmış 3.0.2, canlı GitHub üzerinden** | `live-update.yml`, temiz Windows; NSIS, sessiz NSIS, MSI, denetimi kapatmış kullanıcı ve taşınabilir kopya ayrı ayrı | beşi de geçti: kendiliğinden bulunan üç yolda Windows bildirimi sistemin listesinde; kurulumdan sonra aynı parola, açık kalan sayfa ve seçimler yerinde; taşınabilir kopya yalnız haber verdi |
| Sessiz kurulu kopyanın güncellenirken dil sorması | aynı yürüyüşün `quiet` kolu; ikiz kimlikle pencere izlenerek | giderildi: soru çıkmıyor |
| Yayımlanan dosyaların imzası | 2.0.1’in içindeki anahtarlarla; bir biti değiştirilen paket reddedildi | geçti |
| 2.0.1’in üzerine kurma, temiz Windows | `clean-upgrade.ps1`, NSIS ve MSI | geçti; kullanıcının dosyaları değişmedi |
| NSIS ve MSI: üzerine kurma, kaldırma, kasanın kalması | `setup-walk.ps1`, `installed.mjs`, ikiz kimlikle | geçti (3.0.0-alpha.1 paketleri) |

Sekiz durumun (iniyor, bulundu, hazır, güncel, çevrimdışı, imza hatası, yenilikler, geldi) açık ve koyu temadaki gerçek pencere resimleri `e2e/shots/guncelleme-*` adıyla çıkar.

## Sınanmayanlar

* Windows kod imzası (Authenticode): sertifika yok, paketler imzasızdır. Güncelleme imzası bundan ayrıdır ve vardır.
* Dolu disk: gereken yer hesaplanıp denetleniyor, dolu bir diskte denenmedi.
* Kurulum sürerken elektrik kesilmesi ve başka bir programın kilitlediği dosya.
