# Open UI incelemesi — 3.0.3

Bu belge, 3.0.3'te hangi gerçek ürün kayıtlarına bakıldığını, onlardan ne öğrenildiğini ve KUZGUN'da neyin değiştiğini
anlatır. Hiçbir çizim, simge, logo veya metin alınmadı; yalnız **çözülen kullanıcı sorunu** ve çözme biçimi incelendi.

* Kaynak: yerel `open-ui` kopyası (commit `9cb21bd`), 2.475 kayıt. Geliştirme aracıdır, ürün paketine girmez.
* Yöntem: her videodan süresine eşit dağılmış sekiz kare çıkarıldı ve kareler gözle incelendi. Yalnız adı okunan kayıt
  "incelendi" sayılmadı.
* Kaynak yolları `library/by-app/` altındadır.
* Kütüphanede **bulunmayan** ürünler: Raycast, Figma, Zen. Arc'ın masaüstü sürümü yok, yalnız Arc Search var. Superhuman
  için yalnız bir marka filmi var. Bu ürünler hakkında buradan sonuç çıkarılmadı.
* Kayıtların çoğu telefon ekranıdır: ölçü ve dokunma hareketleri masaüstüne taşınmadı, yalnız karar alındı.

## Uygulananlar

### 1. Sayfa boyutu görünür bir yerde durur
* **Kaynak:** Safari, "Hide Items" — `Safari/shots/0528-safari-hide-items-animation` (2. kare: sayfa menüsünün altında `100%`).
* **Çözdüğü sorun:** Yazı küçük gelen kullanıcı kısayolu bilmez; menüde görünen yüzde hem ayarı hem şu anki durumu söyler.
* **Neden kolay:** Tek yer; değer ve düğme aynı şeydir.
* **KUZGUN'da:** Yakınlaştırma **hiç yoktu**: pencere kitaplığı kapalı bırakıyordu, Ctrl+tekerlek ve Ctrl++ de çalışmıyordu.
* **Uyarlama:** "Bu sayfa" menüsünde Büyüt / Küçült / Gerçek boyut; adres alanında yalnız boyut %100 değilken görünen yüzde,
  basınca %100'e döner. Boyut site başına hatırlanır, yalnız bellekte tutulur ve kilitte unutulur (hangi siteye girildiğini
  diske yazmamak için).
* **Maliyet:** boşta sıfır; yalnız motorun boyut olayı dinlenir. Klavye: Ctrl++, Ctrl+−, Ctrl+0 (Türkçe klavye dahil).

### 2. Aranan şey sayfanın üstünde, sayfayı kapatmadan aranır
* **Kaynak:** Bear — `Bear/shots/0679-bear-pull-down-to-search-interaction` (6.–8. kare: metin yerinde kalır, arama satırı ok
  düğmeleriyle altta açılır).
* **Çözdüğü sorun:** Arama, okunan yeri kaybettirmez; sonuçlar arasında gezmek tek elle yapılır.
* **KUZGUN'da:** Sayfada arama ve yazdırma yalnız Ctrl+F / Ctrl+P bilen için vardı; hiçbir menüde yoktu.
* **Uyarlama:** İkisi de "Bu sayfa" menüsünde, kısayoluyla birlikte. Motorun kendi arama çubuğu açılır; ikinci bir arama
  arayüzü yazılmadı (daha az kod, ekran okuyucu desteği hazır).

### 3. İnen dosya haber verir ve kaybolmaz
* **Kaynak:** Telegram, "Copy Link Toast" — `Telegram/shots/0295-telegram-copy-link-toast` (5.–8. kare: işlemden hemen sonra,
  işin yapıldığı yerin yanında tek cümle); Super, "Story Download Progress" — `Super/shots/0302-super-story-download-progress`.
* **Çözdüğü sorun:** "Oldu mu?" sorusu yanıtsız kalmaz.
* **KUZGUN'da:** İndirme bitince hiçbir şey söylenmiyordu; dosya geçiciydi ve pencere kapanınca **sormadan siliniyordu**.
* **Uyarlama:** Bitince "… indi. Kaydetmezseniz kapanışta silinir." ve **Kaydet**. Kaydedilmemiş indirme, çizim veya PDF varken
  pencere kapatılırsa bir kez sorulur; ikinci kapatma isteği her zaman kapatır (çıkmaz yok).
* **Maliyet:** yalnız indirme bitince çalışır. Soru klavyeyle yanıtlanır, güvenli seçenek önceden seçilidir.

### 4. Uzun menü önce sık kullanılanı gösterir
* **Kaynak:** Craft, "Floating Menu" — `Craft/shots/0222-craft-floating-menu` (3.–6. kare: üç komut ve "More"); Linear, "Issue
  Actions" — `Linear/shots/1627-linear-issue-actions-popup-interaction` (4., 7. ve 8. kare: her soru kendi küçük listesinde);
  Telegram'da silme satırı ayrı renktedir.
* **Çözdüğü sorun:** On sekiz satırlık menüde aranan satır okunarak bulunur.
* **KUZGUN'da:** Sekme menüsü 18 satırdı; "Kapatılan sekmeyi geri aç" yoktu.
* **Uyarlama:** Seyrek komutlar "Sakla veya gönder" ve "Bu site için kural" altında toplandı, geri açma eklendi, kapatma grubu
  sonda. Komut silinmedi; hepsine en çok bir adım daha eklendi.

### 5. Gizli sekme aranmadan bulunur
* **Kaynak:** Arc Search, "Incognito Toggle" — `Arc Search/shots/0337-arc-search-incognito-toggle` (3.–5. kare: arama alanının
  içindeki tek düğme bütün yüzeyi koyultur ve durumu yazar).
* **KUZGUN'da:** Durum zaten iyi anlatılıyordu (boyanan plaka); ama gizli sekme ana menüde yoktu.
* **Uyarlama:** Ana menünün ilk satırı. Yüzey değişimi alınmadı: KUZGUN'un kendi gizli plakası aynı işi görüyor.

### 6. Enter'ın ne yapacağı yazılır
* **Kaynak:** Arc Search'ün aynı kaydında ilk öneri satırı yazılanın kendisidir ve sağında arama işareti durur.
* **KUZGUN'da:** Öneri listesi açıkken Enter'ın yazılanı mı, listedeki ilk satırı mı açacağı anlaşılmıyordu.
* **Uyarlama:** İlk satır yazılanı gösterir ve ne olacağını söyler ("Google ile ara" veya "Adresi aç"); ok tuşu ona geri döner.

### 7. Bağlantı yokken eldekini gösterir
* **Kaynak:** District, "No Internet Connection" — `District/shots/2060-district-no-internet-connection-empty-state-animation`
  (bütün kareler: açıklama, "Try again" ve altında **internetsiz de açılan bilet**).
* **Çözdüğü sorun:** Çıkmaz ekranı kullanılabilir bir ekrana çevirir.
* **KUZGUN'da:** "İnternet bağlantısı yok" sayfası yalnız "Yeniden dene" diyordu; oysa çevrimdışı çanta vardı.
* **Uyarlama:** Bu sayfanın çantada kopyası varsa tarihiyle "Kopyayı oku"; yoksa çantada başka sayfa varsa "Çantayı aç"; çanta boşsa
  hiçbir şey eklenmez. Kaydın sallanan feneri alınmadı: KUZGUN'da boşta süren animasyon yoktur.

### 8. Kaydedilen dosya bir adımda açılır
* **Kaynak:** Telegram ve Super kayıtları (3. madde): işin sonucu, söylendiği yerden kullanılabilir.
* **KUZGUN'da:** Kaydedilen dosya İndirilenler'den açılamıyordu; klasöre gidip bulmak gerekiyordu. Birden çok dosya tek tek kaydediliyordu.
* **Uyarlama:** Kaydedince bildirimde ve listede **Aç** (belge, resim, ses, video). Program, betik ve web sayfası buradan açılmaz; klasöründe
  gösterilir. Birden çok geçici dosya varsa **Hepsini kaydet**.

## Kayıtlardan bağımsız bulunan ve düzeltilenler

* Yüksek karşıtlık kipinde ayar anahtarları görünmüyor, seçili seçenek ayırt edilmiyor, adres alanında iki yazı yan yana duruyor, arama
  kutusunun odağı görünmüyordu (`contrast.css`, `zz-look` testi).
* Üç sekme açıkken adlar "Geç…", "İndir…" diye kesiliyordu; yerlerini görünmeyen kapatma düğmesi tutuyordu. Kapatma düğmesi yalnız üzerine
  gelince yer kaplar.
* Dar pencerede adres alanı yer olduğu hâlde "İndirme…" yazıyordu; artık boş yeri kullanır, dar alanda site adı sayfa boyutundan önce gelir.

## Adım sayıları

Fareyle, açık bir sayfadan başlayarak; her basış bir adımdır.

| İş | 3.0.2 | 3.0.3 |
|---|---|---|
| Sayfayı büyütmek | yapılamıyordu | 3 (menü, Bu sayfa, Büyüt) veya Ctrl++ |
| Sayfada aramak, yazdırmak | yalnız kısayol | 3 veya kısayol |
| Gizli sekme | düzene göre kısayol veya simge | 2 (menü, ilk satır) |
| Kapatılan sekmeyi geri açmak | yalnız kısayol | 2 (sekme menüsü) |
| İnen dosyayı kaydetmek | 2 (İndirilenler, Kaydet) | 1 (bildirimde Kaydet) |
| Kaydedilen dosyayı açmak | 3 (Klasörde göster, dosyayı bul, çift tıkla) | 1 |
| N dosyayı kaydetmek | N | 1 |
| Bağlantı yokken saklanan kopyayı okumak | 4 (menü, Araçlar, çanta, kayıt) | 1 |

## Bakılan, ama değiştirilmeyenler

| Kaynak | Görülen | Karar |
|---|---|---|
| Safari `0967-apple-safari-tab-switch-interaction`, Chrome `0839-google-chrome-tabs-switch-scale-interaction` | Sekme kendi küçük resminden büyüyerek açılır | Alınmadı. Masaüstünde sekme değişimi günde yüzlerce kez ve çoğunlukla klavyeyle yapılır; bekletir. KUZGUN'daki sekme kayması da tersine azaltıldı: yalnız gerçekten yer değişince ve görülebiliyorken çalışır. |
| Chrome `0840-google-chrome-drag-tabs-to-arrange-interaction` | Sürüklerken beliren "buraya bırakıp sabitle" alanı | KUZGUN'da sürüklerken beliren bölme alanları aynı ilkeyi kullanıyor. İkinci bir hedef şeridi kalabalıklaştırırdı; sabitleme menüde kaldı. |
| Instagram `1962-instagram-instant-feature-coachmark-interaction`, Spotify `0603-spotify-swipe-up-tooltip`, Arc Search `0968-…-pinch-to-summarize-…-tip-animation` | Yeni özelliği ekranı karartarak öğretmek | Alınmadı: işi böler ve bir kez görülür. KUZGUN'da küçük oynatıcı düğmesi yalnız sayfada video varken belirir; geç belirmesi düzeltildi. |
| Queue `0726-queue-bottom-mini-player-morph`, [untitled] `0525-untitled-mini-player-to-popup-morph` | Küçük oynatıcı ile büyük oynatıcı arasında biçim değiştirme | Küçük oynatıcı Windows'un kendi penceresidir; biçimi KUZGUN çizmez. |
| Opal `2049-opal-code-copied-text-pop-interaction` | "Kopyalandı" yazısı kopyalanan şeyin yerinde belirir | KUZGUN'da her kopyalama zaten bildiriliyor. İki ayrı geri bildirim biçimi tutarsızlık olurdu. |
| Cobot `1484-cobot-toast-expand-shrink-interaction`, Numo `1127-numo-toast-slide-interaction` | Bildirimin genişleyip toplanması | KUZGUN'un bildirimi kısa bir geçişle gelir; uzun gösteri eklenmedi. |
| Craft `0652-craft-zoom-slider-interaction` | Noktalı büyütme kaydırıcısı | Adımlı komut ve yüzde aynı işi klavyeyle de görür. |
| Apple `0432-apple-airpods-pro-noise-control-slider-settings`, Revolut `2097-revolut-number-of-transactions-interaction` | Az sayıda seçenek yan yana ve adıyla | KUZGUN'un bölmeli seçicileri zaten böyle. |
| Things 3 `1645-things-3-drag-to-create-to-do-interaction`, Family `1387-family-browser-animated-arrow-empty-state` | Boş ekranda ne yapılacağını söyleyen tek satır | KUZGUN'un boş ekranlarında satır var; hareketli ok alınmadı. |
| Amie `0325-amie-search-sheet` | Aramanın klavyeyle birlikte açılması | KUZGUN'da yeni sekme zaten yazmaya hazır açılır. |
