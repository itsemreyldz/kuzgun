# Açık görevler

Çözülmemiş veya yeterince sınanmamış konular. Bir madde ancak yinelenip düzeltildiği ve yeniden sınandığı zaman kapanır.

## 1. Bir kullanıcının bildirdiği beklenmeyen kapanma

* **Durum:** açık; bizde yinelenemedi, nedeni bilinmiyor.
* **Bakılanlar (çoğu 3.0.1 ile):** 60 dakikalık kesintisiz koşu, 100 sekme, video ve küçük oynatıcı, sekme geçişi, arayüz veya motor sürecinin ölmesi.
* **3.0.3'te çürütülenler:** Windows'un kapanması çökme sayılmıyor; motor ölünce yeniden başlatma tek kopya kilidine takılmıyor.
* **3.0.3'te bulunan ve düzeltilen iki ayrı kusur:** sayfa motoru üst üste durunca KUZGUN kendini sınırsız yeniden açıyordu (6/6); kendi motoru olan
  sekmenin (başka hesap, tünel) motoru durunca sekme sessizce boş kalıyordu. Bildirilen kapanmanın bunlardan biri olduğu **gösterilmedi**.
* **Zorlanınca kapanmayanlar:** ekran kartı ve ağ süreçlerinin ikişer kez öldürülmesi; sayfa, yazılan metin ve KUZGUN süreci yerinde kaldı.
* **Bakılmayanlar:** uyku ve uyanma, ikinci monitör, başka ekran kartı ve sürücüler.
* **Gereken:** kapanmanın saati, son yapılan işlem, bütün programın mı tek sekmenin mi kapandığı, küçük oynatıcının açık olup olmadığı. KUZGUN
  beklenmeyen kapanmayı o bilgisayarda not eder, hiçbir yere göndermez (Sistem Durumu › Hata raporu). 3.0.3'ten başlayarak not, duran parçayı doğru söyler ve
  hata kodunu, kitaplığın adını taşır; yeni bir bildirimde önce bu not istenir. Windows'un kendi günlüğünün okunması gerçek bir çökme kaydıyla sınanmadı
  (geliştirme bilgisayarında Windows Hata Bildirimi hizmeti yok).

## 2. YouTube'un yavaş açılması

* **Durum:** kısmen çözüldü; bildiren kullanıcıdaki gecikmenin aynı neden olduğu doğrulanmadığı için açık kalır.
* **Bulunan ve düzeltilen (3.0.3):** YouTube açılırken adres çubuğuna yazılan yeni adres bazen kayboluyor, eski sayfa kalıyordu. Sayfanın kabuğa
  gönderdiği ileti süren gezinmeyi iptal ediyordu. Eşlenmiş ölçümde kaybolan adres 10 açılışta 3'ten 0'a indi (`e2e/test/zz-moving.e2e.mjs`).
* **Ölçülen (tek bilgisayar, beş eş çift, soğuk ve sıcak):** açılış ve ilk kare süresinde 3.0.2'ye göre sapmayı aşan bir hız kazancı yok. 1080p'de en
  çok 2/361 kare düştü. Kalkan sıcak açılışta ana içeriği yaklaşık 0,1 saniye geciktirir.
* **11,1 saniyelik ilk kare:** uzun beklemeler yinelendi ve KUZGUN'a özgü olmadıkları görüldü. Aynı anda koşan üç tarayıcıda soğuk açılışta 5 saniyeyi aşan
  bekleme: KUZGUN 1/78, Kalkan kapalı 3/60, Brave 2/59. O açılışlarda YouTube'un video sunucusu 403 verdi, adı çözülemedi veya hiç video istenmedi.
* **Videodan videoya:** ortanca KUZGUN 615, Kalkan kapalı 661, Brave 574 ms. Üçünde de tek tük uzun bekleme var: YouTube reklam yeri açıyor, reklam başlamıyor.
  Kalkan açıkken video 4,9 saniyede geldi, öbür ikisinde 12 saniyede gelmedi.
* **4K (2160p60):** 2x hızda, tam ekranda ve başka sekme öndeyken düşen kare 0; 3.0.2 ile aynı.
* **3.2.0'da düzeltilen:** reklam atlama betiği takılan reklamda durmadan yeniden atlıyordu (4,5 saniyede 93.031 atlama); artık reklam başına bir kez. Reklamın son
  karesi ve düğmeleri ekranda kalmıyor.
* **3.2.0'da YouTube'a ait olduğu görülen:** atlanan reklamdan sonra oynatıcıyı YouTube kendisi 4 – 9 saniye bekletiyor; bazen “Atla” kartı koyuyor ve betiğin basışını
  kabul etmiyor. Yeni profilde ilk video sayfasını iki kez yüklemesi düz Chromium'da da aynı.
* **3.2.1'de değişen:** bekletmenin nedeni KUZGUN'un reklamı sona sarmasıydı: sarmadan sonra film 3 – 7,4 saniye geç başlıyordu, sarmayınca reklam bitince hemen
  başlıyor. Sarma ve basma kaldırıldı; reklam kendi süresince oynar, video reklamının sesi kısılır, kutular gizlenir.
* **3.2.1'de YouTube'a ait olduğu görülen, açık:** birkaç kopya aynı anda aynı ağdan açılınca YouTube'un kendi betiği (`pauseVideo`) reklamı ortasında birkaç kez durdurdu;
  Kalkan ve reklam ayarı kapalıyken de oldu, tek kopyada ve sonraki üç koşuda görülmedi. KUZGUN reklamı onun yerine başlatmaz.
* **Bakılmayanlar:** oturum açılmış YouTube hesabı, yavaş bağlantı, eski ekran kartı, altyazı (sınanan videoda yoktu), ses ile görüntünün uyumu, Edge (bu bilgisayarda kurulu değil).
* **Gereken:** gecikmenin ana sayfada mı, videonun açılışında mı, oynatmada mı olduğu.

## 3. Sınanmamış durumlar

3.1.0'ın YouTube'daki ilk kare süresi 3.0.3 ile karşılaştırılamadı: YouTube sınama ağında doğrulama sayfası gösterdi, aşılmaya çalışılmadı.

Gerçek ikinci Windows hesabı ve başka bilgisayar (Standart kullanım; anahtar dosyası bozularak benzetildi), Windows Hello, gerçek ekran okuyucu, ikinci
monitör, ekran ölçeği, uyku, dolu disk.

Yüksek karşıtlık, motorun kendi benzetimiyle sınandı; Windows'un gerçek karşıtlık teması seçilerek bakılmadı.

## 4. Bir kez görülen, yinelenemeyenler

* **Ödeme adresi bekçisi** (`z-page`): test, altı tam pakette iki kez kaldı. Paket dışında 1595 denemede ve sayfadan kabuğa giden 4112 iletide
  kayıp yok; iki hatanın nedeni **gösterilemedi**. Test o zaman sayfanın gerçekten kopyaladığını sormuyordu, artık önce bunu soruyor. Kod okunurken aynı
  korumada üç kusur bulundu ve 3.0.3'te düzeltildi: ileti cevapsız kalınca yinelenmiyordu, pano o an kilitliyse geri koymaktan vazgeçiliyordu, geri konan
  adres yeniden değiştirilince fark edilmiyordu.

## 5. Bilerek bırakılanlar

* **Yoğun kullanımda bellek (3.1.0'da ölçüldü):** 24 sekmede saatte yaklaşık 1900 gezinme ve 970 küçük oynatıcı açılışıyla özel bellek bir saatte %13–18
  büyüdü; hedef en çok %10'du, **tutmadı**. 3.0.3 yan yana koşuda %12,5, 3.1.0 %13,0 büyüdü. Büyümenin yarısı arayüz sürecinde (78 → 115 MB). Arayüzün
  çöp toplandıktan sonraki canlı belleği 600 işlemden sonra 5,1 MB'ta durdu; kalan artışın yerel bellekte nerede olduğu **bulunmadı**. Çökme ve kayıp adres 0.
  **3.2.0:** neden bulundu. Canlı veri büyümüyor; motor, sekme hareketlerinin bıraktığı çöp için ayırdığı alanı geri vermiyor. Gereksiz çöpün üç kaynağı
  düzeltildi. Aynı ölçütle bir saatte %3,5 (yan yana koşan 3.1.0 %7,4): hedef **tuttu**. Artış bitmedi: arayüz süreci hâlâ saatte yaklaşık 24 MB büyür.
* **Küçük oynatıcının çarpısı:** canlı yayında ve kendi oynatma düğmelerini yöneten sitelerde motor çarpıyı “sekmeye geri dön”den ayırt ettirmiyor; video
  durmayabilir, sekmesi öne gelebilir. Kendi küçük penceresini açmak isteyen site (`documentPictureInPicture`) bunu WebView2'de yapamaz.
* **Windows'un `ctfmon` sürecinde biriken bellek:** varsayılan çizim kipinde, adres alanından sayfa açtıkça pencere öndeyken sayfa başına yaklaşık 1 MB, arkadayken
  üçte bir MB kalır ve ancak Windows oturumu kapanınca boşalır (3.0.2'de de böyle). Otomatik ve Optimize bitirir (bir saatte 0,9 MB). Otomatik, yardımcı araç
  veya kalem varsa eski yolda kalır; varsayılan yapılması için Narrator ve NVDA ile gerçek dinleme gerekir (`docs/lykia/DENEYLER.md`).
* **Görsel kipte kalemle el yazısı:** Microsoft bunun için `msAbydosForWindowlessWV2` anahtarını gösteriyor. Kalemli bir bilgisayarda ölçülmeden eklenmedi.
* Axe'ın tek bulgusu: sekme listesinin içinde kapatma düğmeleri var. 3.0.2'de de böyleydi. Çıkarılırsa ekran okuyucuyla sekme kapatmak zorlaşır.
* Arayüzde 46 döngüsel içe aktarma (çoğu mağaza ile özellikler arasında, işlev çağrısı anında çözülür). Çalışan kodu yalnız bunun için bölmek gerekmedi.

* **İlk tepki (3.2.0'da ölçüldü):** 280 Hz'te basıştan görüntüye p95 iki yenileme aralığı (7,14 ms) hedefi **tutmadı**: sekme eylemleri yaklaşık 10 – 11, Ayarlar'ın
  açılışı yaklaşık 20 ms. Aynı pencerede yalnız rengi değişen çıplak bir kare p95 6,9 – 7,1 ms'dir: hedef, motorun kendi tabanına eşittir. Ekran dışını çizmemek
  (`content-visibility`) ve evrensel CSS kurallarını sökmek denendi, kazanç ölçülmedi.
* **Hızlı çubuk, küçük pencere ve eklenti penceresi** her açılışta yeniden kurulur; menü penceresi gibi saklanmaz (3.2.0).

## 6. 3.2.2 görev listesi

3.2.1'de yapılanlar `CHANGELOG.md` içindedir. Açık kalanlar; yayımı durduran bir hata yok:

* **YouTube:** oturum açılmış hesapla ve oynarken görüntü kalitesi değiştirilerek sınanmadı. Video reklamları artık sonuna kadar oynar; “Atla” düğmesine kullanıcı basar.
* **Ayarlar'ın açılışı** 3.1.0'dan yaklaşık 2 ms geç (ortanca 16,3 → 18,0 ms). 3.2.1, 3.2.0 ile aynı sürede açılıyor (dörder tur); 3.1.0 ile aradaki farkın nedeni bulunmadı.
* **Arayüzün belleği** yoğun kullanımda saatte yaklaşık 24 MB büyüyor (3.1.0'da 31). En uzun koşu 60 dakika ve tek koşuydu: yinelenmeli, bir saatten uzunu ölçülmeli.
* **Bildirilen beklenmeyen kapanma** (1. bölüm): 3.2.0'da düzeltilen pano çökmesi uygun bir aday, o kapanmanın bu olduğu gösterilmedi. Gelen notlara bakılmalı.
* **Bütün masaüstünü isteyen pencere sınamaları** (`zu-front`, `zv-fullscreen`, `zw-player-front`, `zz-everyday`): başka bir pencere odağı tutarken yarısı kalıyor.
  Temiz Windows'ta geçici bir dalda koşuyorlar; elle başlatılan kalıcı bir iş akışı olmalı.
* **`zz-feel`:** şeritte dört canlandırma bir kez görüldü, 79 yinelemede çıkmadı.
* **`review-surfaces.mjs`** 3.0'da kaldırılan sekme parıltısını aradığı için duruyor; ürün hatası değil.

Daha sonrası, bir sürüme bağlı değil:

* İlk tepkide 7,14 ms hedefi. 3.2.0'da tutmadı (5. bölüm).
* Gerçek dokunmatik ekran ve kalem.
* Ekran okuyucuyla (Narrator, NVDA) gerçek dinleme.
* 60 – 165 Hz ekranlar; ölçümlerin hepsi 280 Hz'te yapıldı.
* Tümleşik ekran kartı; ölçümlerin hepsi ayrı kartla yapıldı.

## 7. Eksik imzalar

Paketlerde Windows kod imzası (Authenticode) yok: sertifika yok. Android sürümü yok: kalıcı imza anahtarı yok.
