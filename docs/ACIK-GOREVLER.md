# Açık görevler

Çözülmemiş veya yeterince sınanmamış konular. Bir madde ancak yinelenip düzeltildiği ve yeniden sınandığı zaman kapanır.

## 1. Bir kullanıcının bildirdiği beklenmeyen kapanma

* **Durum:** açık; bizde yinelenemedi, nedeni bilinmiyor.
* **Bakılanlar (çoğu 3.0.1 ile):** 60 dakikalık kesintisiz koşu, 100 sekme, video ve küçük oynatıcı, sekme geçişi, arayüz veya motor sürecinin ölmesi.
* **3.0.3'te çürütülenler:** Windows'un kapanması çökme sayılmıyor; motor ölünce yeniden başlatma tek kopya kilidine takılmıyor.
* **Bakılmayanlar:** uyku ve uyanma, ikinci monitör, başka ekran kartı ve sürücüler.
* **Gereken:** kapanmanın saati, son yapılan işlem, bütün programın mı tek sekmenin mi kapandığı, küçük oynatıcının açık olup olmadığı. KUZGUN
  beklenmeyen kapanmayı o bilgisayarda not eder, hiçbir yere göndermez (Sistem Durumu › Hata raporu). 3.0.3'ten başlayarak not, duran parçayı doğru söyler ve
  hata kodunu, kitaplığın adını taşır; yeni bir bildirimde önce bu not istenir. Windows'un kendi günlüğünün okunması gerçek bir çökme kaydıyla sınanmadı
  (geliştirme bilgisayarında Windows Hata Bildirimi hizmeti yok).

## 2. YouTube'un yavaş açılması

* **Durum:** açık; bir kullanıcı bildirdi, bizde yinelenemedi, düzeltildi sayılmaz.
* **Bakılanlar (tek bilgisayar, kısa örnekler):** 3.0.1 ve 3.0.2'de oynatmada düşen kare yok, çözünürlük değişimi 0,3–0,5 saniye.
* **Bakılmayanlar:** ana sayfanın ve ilk karenin açılış süresi eşlenmiş soğuk ve sıcak koşularla, yavaş bağlantı, eski ekran kartı, altyazı, ses ile
  görüntünün uyumu.
* **Gereken:** gecikmenin ana sayfada mı, videonun açılışında mı, oynatmada mı olduğu.

## 3. Sınanmamış durumlar

Gerçek ikinci Windows hesabı ve başka bilgisayar (Standart kullanım; anahtar dosyası bozularak benzetildi), Windows Hello, gerçek ekran okuyucu, ikinci
monitör, ekran ölçeği, uyku, dolu disk.

## 4. Eksik imzalar

Paketlerde Windows kod imzası (Authenticode) yok: sertifika yok. Android sürümü yok: kalıcı imza anahtarı yok.
