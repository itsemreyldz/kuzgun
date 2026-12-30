# Deneyler

Deneyler KUZGUN’un kendi penceresinde, yapay bir kasayla yapıldı. Hiçbiri ürüne girmedi; nedeni ölçümdür.
Deneme kodu depoda değildir. Resimler galeride, `03-design-system` ve `08-comparisons` klasörlerindedir.

## Mica ve Acrylic (23 Aralık 2026, Windows 11 26300, koyu tema)

| Yüzey | Sonuç | Ölçü |
|---|---|---|
| Ana pencere, bugünkü opak kuruluş | Arka plan birleşmiyor, çerçeve düz siyah oluyor | – |
| Ana pencere saydam kurulunca, Mica ve Mica Alt | Çerçeve `#121214` yerine düz `#202020`; tema rengi kayboluyor | soluk yazı kontrastı 6,90 → 6,01 |
| Ana pencere saydam kurulunca, Acrylic | Çerçeve düz `#545454` | soluk yazı kontrastı 2,79 (alt sınır 4,5) |
| Menü penceresi, Acrylic | Çalışıyor; sayfa üstünde fark `#2D2F34` → `#333539`, köşeler kareye dönüyor | – |

Karar: **opak yüzey kalır.** On iki temanın çerçeve rengi sistemin grisine dönüyor, Acrylic’te yazı okunmaz oluyor, menüdeki
kazanç gözle zor seçiliyor. Ana pencereyi saydam kurmak ayrıca sayfa yüklenirken masaüstünü gösterir. Pencere içindeki
panellerde CSS camı sürer; ayrı pencereler, yüksek kontrast, azaltılmış etki ve hassas yüzeyler opaktır.

Denenmedi: açık tema, pil tasarrufu, uzak masaüstü, birden çok farklı ekran.

## Three.js ile hareketli arka plan (three.js, MIT; 23 Aralık 2026)

Aynı deniz üç biçimde: durağan resim, üç CSS katmanı, gerçek ışıklı 3B dalga (saniyede 30 kare, piksel oranı en çok 1).
Her biri üç kez, 10 saniye; işlemci bir çekirdeğin yüzdesidir, bellek KUZGUN’un bütün süreçleridir.

| Biçim | İşlemci | Bellek | Ek dosya |
|---|---|---|---|
| Durağan resim (bugünkü) | %0,0 – 0,2 | 125 – 131 MiB | 9 KB |
| CSS katmanları | %18,6 – 19,2 | 116 – 119 MiB | yok |
| Three.js | %11,5 – 13,4 | 133 – 136 MiB | 541 KB (sıkışmış 134 KB) |

Yaşam döngüsü doğru çalıştı: başka sekme öndeyken kare sayısı artmadı (530 → 530), azaltılmış harekette hiç çalışmadı, bağlam
kaybında durdu, geri gelince sürdü, kapatılınca tuval kalmadı.

Karar: **ürüne girmez.** Derinlik gerçek, ama sahnenin parlayan yerleri arama alanının okunurluğunu bozuyor ve boşta sürekli iş
yapıyor; projenin "boşta döngü yok" ilkesiyle çelişir. Çizilmiş duvar kâğıtları kalır.

Denenmedi: pil tasarrufunda davranış, ekran kartının kullanım yüzdesi.

## Açılan sayfaların Windows yazı girişinde bıraktığı iz (24 Aralık 2026) – nedeni bulundu, ikinci çizim kipi seçenek oldu

60 dakikalık bir koşu bilgisayarın belleği bittiği için kesildi: Windows’un yazı girişi süreci `ctfmon.exe` 20 GiB tutuyordu. Süreç
yeniden başlatılıp izlendi: 243 turda 5 → 121 MiB. 2.0.1’de de aynıydı. Bellek KUZGUN kapanınca değil, ancak oturum kapanınca
boşalır. Yirmi GiB’nin tamamının test koşularından geldiği kanıtlanmadı; o birikim izlenmemişti.

**Neden.** İlk açıklama (“her yeni WebView2 görünümü iz bırakır”) eksikti. KUZGUN’dan bağımsız, tek görünümlü yalın bir pencerede de
üretildi: WebView2’nin olağan pencere kipinde bir **yazı kutusu** odak alır ve ardından **yeni bir sayfa** gelirse `ctfmon`’da
yaklaşık üçte bir MiB kalır. Adres alanından sayfaya geçmek de, sitenin kendi arama kutusu da bunu yapar.

| Yalın WebView2 penceresi, 45–60 sayfa | Artış |
|---|---|
| Siteler arası gezinme, yazı kutusu yok | 0,1 MiB |
| Her sayfaya yeni görünüm, yazı kutusu yok | 0,2 MiB |
| Arkada yazı kutulu ikinci görünüm, odak gidip geliyor | 17 – 21 MiB |
| Aynısı, ikinci görünümde yazı kutusu yok | 0,2 MiB |
| Tek görünüm, sayfanın kendi yazı kutusu | 13 – 14 MiB |
| Aynı sayfalar Brave’de (72 sayfa) | 0,2 MiB |
| Tek görünüm, yazı kutusu, **görsel üzerinden barındırma** | 0,7 MiB |

**Denenip elenenler.** Kapanan sekmenin görünümünü yeniden kullanmak: 37 → 22 MiB; yalnız kısmen yarar, üstelik önceki sitenin
geçmişini ve oturum deposunu yeni sekmeye taşıma tehlikesi getirir. Sayfadan önce yazı kutusunu bırakmak: fark yok. Motorun el yazısı,
yazım denetimi, yazma yardımı ve erişilebilirlik özelliklerini kapatmak: fark yok. Sayfaya odak vermemek: klavyeyi çalışmaz bırakır.

**İzi bitiren yol.** Microsoft’un belgelediği “Window to Visual” barındırması (`COREWEBVIEW2_FORCED_HOSTING_MODE` =
`COREWEBVIEW2_HOSTING_MODE_WINDOW_TO_VISUAL`, ilk webview’dan önce). KUZGUN’da, aynı programla (Ayarlar › Performans › Sayfaların çizimi):

| Ölçüm | Olağan kip | Görsel kip |
|---|---|---|
| `ctfmon` artışı, 76 sayfa (yeni) ve 44 sayfa (olağan) | 24 MiB | 0,45 MiB |
| `ctfmon` artışı, yazı kutulu 60 sayfa | 34 MiB | 0 MiB |
| İlk açılış / sonraki açılış (ortanca, 4 koşu) | 415 / 283 ms | 411 / 306 ms |
| Sayfa açma | 84 ms | 85 ms |
| 24 sekmede bellek | 280 MiB | 279 MiB |
| Pencere testleri | 325/325 | 325/325 |
| Gerçek fare, tuş, tekerlek; dosya bırakma kaydı | var | var |
| Kare süresi: panel, yeni sekme, sekme değişimi, yazma, kaydırma (3’er koşu) | ortanca 3,6 ms, p99 3,7 ms (yazarken 7,7–8,1) | ortanca 3,6 ms, p99 3,7 ms (yazarken 3,7–7,7) |
| Sekme değişiminde en uzun kare | 8,4–8,8 ms | 8,4–8,7 ms |
| Boşta işlemci ve ekran kartı | %0 / %0 | %0 / %0 |
| Kaydırırken ekran kartı (KUZGUN’un süreçleri) | %0,2 | %0 |
| Sayfanın öğeleri, ekran okuyucuların arayüzüyle (`IUIAutomation`) | 57 öğe; düğme, başlık, kutu, bağlantı bulunur | 57 öğe; aynıları bulunur |
| **“Odaktaki öğe” sorusunun yanıtı** | **sayfa** | **yalnız çevreleyen pencere** |

Sonraki açılışın tek tek değerleri 283, 273, 274, 288 ve 306, 269, 270, 315 ms’dir: fark koşuların kendi dağılımı içindedir. Bu kipte
resmi Windows’un kendi pencere yöneticisi birleştirir; oradaki ekran kartı payı ayrıca ölçülmedi.

**Düzeltme.** Buradaki ilk yazı “bu kipte ekran okuyucu siteyi bulamaz” diyordu. O sonuç yalnız .NET’in eski istemcisinden geliyordu. Ekran
okuyucuların kullandığı COM arayüzüyle KUZGUN’un kendisinde bakınca sayfanın bütün öğeleri iki kipte de bulunuyor; noktadaki öğe ve odak
olayları da doğru adı taşıyor (yalın pencerede denendi). Eksik kalan tek yanıt `GetFocusedElement`’inki: sayfadaki öğe yerine KUZGUN’un
çevreleyen penceresini veriyor. Narrator veya NVDA ile gerçek bir dinleme yapılmadı.

**Karar.** Ayarlar › Performans’ta üç seçenek var; seçim bu bilgisayarındır, kasaya yazılmaz (`pages.drawing`) ve yeniden başlatınca geçer:
* **Uyumluluk** – varsayılan. Gerçek ekran okuyucuyla doğrulanana kadar böyle kalır.
* **Optimize** – görsel kip, iz birikmez.
* **Otomatik** – ekran okuyucu, büyüteç, sesle denetim veya ekran klavyesi çalışmıyorsa görsel kip; böyle bir araç sonradan açılırsa
  KUZGUN öne gelince bir kez söyler ve yeniden başlatma önerir. Listede olmayan bir aracı tanımaz.

**25 Aralık 2026, son 3.0.3 adayıyla birer saat** (24 sekme, adres alanından sayfa açma): olağan kipte artış pencerenin durumuna bağlı.

| Olağan kip | Tur | `ctfmon`, tur başına |
|---|---|---|
| Pencere hiç etkinleşmedi | 1183 | 0 MB |
| Pencere önde | 90 | 0,97 MB |
| Bir kez etkinleşti, sonra arkada | 1096 | 0,34 MB |
| Görsel kip, sürenin dörtte üçünde önde | 2400 | 0,0004 MB (toplam 0,9) |

Yukarıdaki “üçte bir MiB” arkadaki pencerenin değeridir; önde çalışan biri için yaklaşık üç katıdır. Fare kilidi (`requestPointerLock`) iki kipte de çalıştı.

**Erişilebilirliği bozmayan başka yol arandı.** Microsoft’un belgesine göre “Window to Visual” Windows’un kalemle doğrudan el yazısını da kapatır. Odak sorusuna yanıt
verecek desteklenen yol, görünümü uygulamanın kendisinin birleştirmesi (`ICoreWebView2CompositionController2`, `AutomationProvider`) ve yanıtı kendisinin
bağlamasıdır: pencere katmanı değişir, bu sürümde yapılmadı. Bugün en uygun seçim **Otomatik**’tir; varsayılan, gerçek ekran okuyucuyla dinlenene kadar Uyumluluk kalır.

**26 Aralık 2026.** Otomatik artık kalem olan bilgisayarda da olağan kipte kalır (`GetSystemMetrics(SM_DIGITIZER)`), Optimize seçilince kısıtlamalarının üçü de
yazar. Microsoft'un belgesi görsel kipte el yazısının `msAbydosForWindowlessWV2` anahtarıyla desteklendiğini söylüyor; kalemli bilgisayarda ölçülemediği için
eklenmedi. Varsayılan değişmedi.

**709–764 MB görülen saat (25 Aralık).** Sızıntı değil: KUZGUN'un ayırdığı bellek o koşuda öbür iki saattekinden **azdı** (1100–1128 MB'a karşı 1330–1400) ve 35
dakika sabit kaldı; Windows yalnız daha çoğunu fiziksel bellekte tuttu (%67'ye karşı %37). O sırada bilgisayarın ayırabileceği bellek 567 MB'a inmiş, ardından sayfa
dosyası büyümüştü. Motorun ekran kartından yazılıma düştüğü varsayımı denendi ve tutmadı (24 sekmede 402 → 350–401 MB). Geçişi neyin başlattığı bilinmiyor.

Olağan kipteki birikimi KUZGUN boşaltamaz: `ctfmon` Windows’undur, ona dokunulmaz; oturumu kapatınca boşalır.

Ölçmek için: `KUZGUN_E2E_DRAWING=optimized node e2e/scripts/measure-text-input.mjs` (değişken yoksa Uyumluluk).

## Menü penceresi saklanıyor (29 Aralık 2026) – uygulandı

Her menü yeni bir pencere ve yeni bir WebView2 kuruyordu. 28–29 Aralık’ta bu, `ctfmon`’da menü başına yaklaşık 1,1 MB bırakıyordu. Bilgisayar yeniden
başlatıldıktan sonra **aynı program** menü başına 0,003 MB, bir erişilebilirlik istemcisi çalıştıktan sonra 0,02–0,03 MB bıraktı. Artışı büyüten koşul bulunamadı;
Windows dosyaları iki gün arasında değişmemişti. Aşağıdaki sayılar yeniden başlatmadan sonraki ölçümdür, önde duran pencereyle.

| | Her menüye yeni pencere (100 menü) | Saklanan pencere (500 menü) |
|---|---|---|
| `ctfmon` | 9,3 → 12,2 MB | 12,3 → 12,3 MB |
| Kabuğun tutamaçları | 366 → 498 | 385 → 406 |
| Menünün çizilmesi, ortanca / p95 | 101 / 108 ms | 20 / 24 ms |
| KUZGUN’un belleği, dinlendikten sonra | 248 → 271 MB | 281 → 265 MB |

Bedeli: ilk menüden sonra bir arayüz süreci açık kalır (yaklaşık 35 MB, 7 pencere tutamacı); boşta işlemci kullanmaz. Bellek azalınca, kasa kilitlenince ve ana
pencere kapanınca pencere yok edilir. Sayfa kendini boşaltıp boş kareyi göstermeden pencere saklanmaz; 200 ms içinde söylemezse yok edilir.
