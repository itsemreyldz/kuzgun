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
* **Bakılmayanlar:** yavaş bağlantı, eski ekran kartı, altyazı (sınanan videoda yoktu), ses ile görüntünün uyumu, Edge (bu bilgisayarda kurulu değil).
* **Gereken:** gecikmenin ana sayfada mı, videonun açılışında mı, oynatmada mı olduğu.

## 3. Sınanmamış durumlar

Gerçek ikinci Windows hesabı ve başka bilgisayar (Standart kullanım; anahtar dosyası bozularak benzetildi), Windows Hello, gerçek ekran okuyucu, ikinci
monitör, ekran ölçeği, uyku, dolu disk.

Yüksek karşıtlık, motorun kendi benzetimiyle sınandı; Windows'un gerçek karşıtlık teması seçilerek bakılmadı.

## 4. Bir kez görülen, yinelenemeyenler

* **Ödeme adresi bekçisi** (`z-page`): test bir kez kaldı. 643 denemede (yük altında ve yeni açılmış sayfada, iki derlemeyle) kayıp yok. Neden bilinmiyor;
  test yeniden kalırsa panonun mu bildirimin mi eksik olduğunu söyler.
* **Rafın üstündeki koyu şerit** (yeni sekme, "dağ" duvar kâğıdı, koyu): buzlu camın üst 19 satırı bir resimde iki kat koyu çizildi. 62 yeni açılışta (iki
  sürüm) ve sonraki tam resim turunda (açık ve koyu) görülmedi. Motorun kısmi çizimine benziyor, gösterilmedi.

## 5. Bilerek bırakılanlar

* Axe'ın tek bulgusu: sekme listesinin içinde kapatma düğmeleri var. 3.0.2'de de böyleydi. Çıkarılırsa ekran okuyucuyla sekme kapatmak zorlaşır.
* Arayüzde 46 döngüsel içe aktarma (çoğu mağaza ile özellikler arasında, işlev çağrısı anında çözülür). Çalışan kodu yalnız bunun için bölmek gerekmedi.

## 6. Eksik imzalar

Paketlerde Windows kod imzası (Authenticode) yok: sertifika yok. Android sürümü yok: kalıcı imza anahtarı yok.
