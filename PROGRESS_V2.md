# KUZGUN 2.0 — ilerleme

İstek metni (26 kural, 20 faz): [`docs/superpowers/specs/2026-12-08-kuzgun-2.0.md`](docs/superpowers/specs/2026-12-08-kuzgun-2.0.md).
Dal: `feature/v2.0.0`. **"Devam et" denince:** bu dosya ve `git log` okunur, işaretsiz ilk maddeden sürülür.

**Yayın kapısı:** 20 fazın tamamı bitmeden sürüm `2.0.0` yapılmaz, etiket atılmaz, `main`'e gönderilmez
(`main`'e gönderim siteyi de yayımlar).

## Her fazın sonunda

```bash
node scripts/audit.mjs                       # boyut, gizli bilgi, yerel yol, yarım kod
cargo test --workspace --locked && cargo clippy --workspace --all-targets
cd shared-ui && npm run typecheck && npm test && npm run build
cd e2e && npm run all                        # çift numaralı fazlarda zorunlu tam koşu
node --test "website/test/*.test.mjs" "scripts/test/*.test.mjs"
```

## Durum

- [x] Faz 0 — hazırlık: 600 satır sınırı, `scripts/audit.mjs`, `scripts/doctor.mjs`, testlerin ayrılması
- [x] Faz 1 — marka amblemleri, `kuzgun://settings`, içerik ayıklama, ortak yan panel (pencere testleri 143/143;
  YouTube altyazı ayıklaması yalnız örnek sayfalarla sınandı)
- [x] Faz 2 — kurulum teması, 5 adımlı tanıtım, kinetik arayüz, durum kapsülü, sistem tepsisi (pencere testleri
  144/144; NSIS ve MSI yeni görsellerle derlendi, kurulum ekranları elle açılıp bakılmadı; Hello’nun PIN’siz
  olması Faz 17’de)
- [x] Faz 3 — okuma modu, bölünmüş ekran, çalışma alanları, kaynak yöneticisi (pencere testleri 147/147; düşük
  bellek bildirimi testte taklit edildi, CPU eşiği izlenmez; sesli okuma ve model çevirisi gerçek ses/modelle
  değil taklitleriyle sınandı; izleyici ve indekslemenin dondurulması Faz 6’da bu olaya bağlanacak)
- [x] Faz 4 — indirme yöneticisi, medya yakalayıcı, pano kapsülü, dosya ilişkileri (pencere testleri 155/155).
  Sınırlar: parçalı indirme KUZGUN'un kendi indiricisidir ve çerez göndermez (oturum isteyen dosya motorda kalır);
  aynı sekmede aynı adresten iki indirme birden koparsa motorun devam olayı hangisine ait olduğunu söylemez,
  zorlanmış denemede ikisi de başarısız oldu; ağ değişince sürdürme gerçek bir ağ değişikliğiyle sınanmadı; sayfa
  dosyaları arka plan görsellerini ve oturum isteyenleri kapsamaz; pano kapsülünün odaklanması taklit olayla
  sınandı; dosya ilişkileri yalnız kurulumlu sürümde yazılır ve kurulum çalıştırılıp çift tıklamayla denenmedi
  (testler ikinci örneğe dosya yolu verir). Sağ tuş halkası testi bir tam koşuda bir kez zaman aşımına uğradı,
  nedeni bulunmadı.
- [x] Faz 5 — parmak izi gürültüsü, kapanışta silme, takma kimlik/passkey, istek duvarı, taklit adres (pencere
  testleri 160/160). Sınırlar: gürültü ayrı "Sıkı/Hayalet" kipi olmadığı için tüm sekmelerde uygulanır ve sayfa
  işçilerine (worker) ulaşmaz; kapanışta silme HTTP önbelleğini ve bölümlenmiş üçüncü taraf depolamayı kapsamaz,
  üst alan adının çerezlerini de siler, açılıştaki silme gerçek bir kapat-aç ile sınanmadı; istek sayıları yalnız
  bellekte durur ve kullanıcı engelleri X-Ray listesine yazılmaz; takma e-posta artı işaretli adresi kabul eden
  sağlayıcı ister (kendi adresi yoksa üretilen .invalid adresi posta almaz), gerçek sitelerde denenmedi; passkey
  yalnız Windows’ta, yerel bir sayfayla sınandı, cihazlar arası eşitlenmez ve siteye "kullanıcı doğrulandı" bilgisi
  kasa açık olduğu için verilir. Burner Persona 1.0’da vardı ("Sahte kimlikle doldur"). Bir tam koşuda sayfadayken
  Ctrl+Shift+X testi zaman aşımına uğrayıp sonrakileri de düşürdü; tek başına tekrarlanan koşularda geçti, nedeni
  bulunmadı.
- [x] Faz 6 — yerel hafıza (varsayılan kapalı), çanta kopyasını şimdiki sayfayla karşılaştırma, gözcüde renkli
  fark (pencere testleri 164/164, ardından eklenen PDF ve anlam araması testi hafıza grubuyla birlikte geçti).
  Sınırlar: anlam araması yalnız kullanıcının gömme modeliyle yapılır ve taklit sunucuyla sınandı, benzerlik eşiği
  gerçek bir modele göre ayarlanmadı; metin sayfa açıldıktan kısa süre sonra bir kez okunur; web PDF’i çerezsiz
  yeniden istenir, taranmış (resim) PDF okunamaz; parola alanı olmayan hesap sayfaları da saklanabilir; bellekteki
  dizin kilitte bırakılır ama SQLite’ın belleği sıfırlanmaz; hafıza eşitlenmez ve yedeğe girmez; zaman ifadesi
  olarak yalnız bugün, dün, bu hafta ve geçen hafta anlaşılır; oyun veya düşük bellekte gözcünün ve saklamanın
  beklemesi sınanmadı, işlemci yükü izlenmez.
- [x] Faz 7 — çalışma tuvali (`kuzgun://canvas`: canlı web, not, alıntı ve tablo kartları, bağlantı çizgileri,
  kasada panolar), site başına sade odak, koyu çizim, kendi CSS ve JavaScript’iniz (pencere testleri 170/170).
  Sınırlar: odak kuralları (YouTube, X, Reddit, Facebook, LinkedIn) canlı sitelerde doğrulanmadı, pencerede yerine
  geçen bir sayfayla sınandı ve site yapısı değişince bozulur; koyu tema motorun otomatik koyu kipidir; kendi
  JavaScript’iniz tek sayfalık uygulamalarda yalnız ilk yüklemede çalışır; sıkı CSP’li sitede kendi CSS’iniz
  sınanmadı; canlı kart yalnız %100’de, tamamen ekranda ve üstü açıkken görünür, en çok dördü yüklüdür, tuvalden
  çıkınca kapanır ve kart içinde gidilen adres saklanmaz; PDF alıntısı yapıştırılarak girilir (“Seçimi tuvale ekle”
  PDF görüntüleyicisinde sınanmadı); panolar eşitlenmez ve mobilde görünmez.
- [x] Faz 8 — sayfa ajanı (okur; basma, yazma ve adres açma onay kartıyla), adım adım iş akışları (sürükle veya
  oklarla sırala), gece araştırmacısı (kaynakçalı rapor, tepside durum satırı).
  Sınırlar: ajan yalnız yerine geçen bir model sunucusuyla sınandı, gerçek bir modelin görevi başarma oranı
  ölçülmedi; en çok 12 adım; çerçeve (iframe) ve gölge DOM içini görmez; kart kutuları tür, `autocomplete` ve ada
  bakılarak elenir, alışılmadık adlı bir kutu kaçabilir; topladığı tablo çalışma tuvaline eklenir (ürün
  karşılaştırma tablosuna değil). İş akışında döngü ve koşul yoktur, öğeler adıyla bulunur, her basma ve yazma
  onay istediği için gözetimsiz çalışmaz; sürükle-bırak yalnız arayüz testinde sınandı. Araştırmacı arama motoru
  taramaz, yalnız verilen adresleri okur; KUZGUN açık, kasa kilitsiz ve model sunucusu çalışıyor olmalı; metnini
  JavaScript ile kuran sayfalar ve PDF kaynaklar okunamaz; boşta algılama, Windows bildirimi ve tepsi satırı
  pencere testinde sınanmadı (test derlemesi bilgisayarı hep boşta sayar); akışlar ve raporlar eşitlenmez.
- [x] Faz 9 — `kuzgun://studio`: PDF vurgulama, imza çizme ve karartma (OCR önerileriyle); CSV, JSON, Markdown,
  SQLite ve sayfa tablosu okuyucu (sıralama, süzme, çubuk grafik, CSV/JSON); tek istekli API istasyonu; ekran
  kaydı; ekrandan OCR veya yerel görüntü modeliyle okuma; imzalı sayfa kanıtı (kasa şeması 13).
  Sınırlar: karartma varsa kopyanın sayfaları resim olur (yazı seçilemez, dosya büyür); hassas bilgi önerisi OCR’a
  bağlıdır, kaçırabilir; çizilen imza elektronik imza değildir. SQLite tablosunun ilk 500 satırı okunur ve dışa
  yalnız onlar yazılır; görünümler ve sanal tablolar açılmaz. API istekleri saklanmaz, yanıt 2 MB’de kesilir. Kayıt
  yalnız WebM, en çok 300 MB; Windows’un paylaşım penceresi, gerçek ekran ve sesli kayıt elle denenmedi (test
  sahte yüzey kullanır); görüntü modeline gerçek bir modelle soru sorulmadı. Kanıtın saati bu bilgisayarındır,
  üçüncü kişiye karşı zaman kanıtı değildir ve yalnız KUZGUN’da denetlenir.
- [x] Faz 10 — model merkezi (donanıma göre öneri, kaldığı yerden süren SHA-256 doğrulamalı indirme, yerel
  llama.cpp motoru) ve iki cihaz arası şifreli canlı köprü (pano, tuval panoları, özet işi; telefon için FFI)
  (pencere testleri 180/180).
  Sınırlar: motor ve modeller gerçekten **hiç indirilip çalıştırılmadı** (indirme yerel sunucuyla, köprü özeti
  vekil modelle sınandı); köprü iki ayrı makinede denenmedi (karşı taraf aynı bilgisayarda bir test programı);
  gerçek Windows panosundan gönderme elle denenmedi. Köprü tek cihazla ve yalnız yerel ağda çalışır; aynı panoyu
  iki taraf birden değiştirirse son kaydeden kalır, silinen pano karşıda silinmez. Telefondaki ekranı Faz 18’dedir.
- [x] Faz 11 — kapalı gelen 10 yerleşik eklenti (fiyat radarı, piyasa/portföy, derin odak, akış okuyucu,
  tasarımcı aracı, sızıntı denetimi, kaynakça, tuzak avcısı, sekme tüneli, bilgi kartları) (pencere testleri:
  zn-tunnel 5/5, zo-addons 6/6).
  **Bulunan eski hata:** 1.0'dan beri geçirilen `--force-webrtc-ip-handling-policy` anahtarını motor yok
  sayıyor; "Görüşmelerde ağ adresini gizle" ayarı **yayımlanmış 1.0.x'te işlemiyor** (izinsiz sitelere motor
  yine `.local` takma adı verir; kamera/mikrofon izni verilen site yerel ağ adresini görebilir). Burada
  `--webrtc-ip-handling-policy` ile düzeltildi ve gerçek motorda sınandı. 1.0.2 yaması kullanıcı kararıdır.
  Sınırlar: tünel Tor'u içermez (kullanıcı çalıştırır), parola isteyen vekil desteklenmez, uygulamanın kendi
  istekleri tünellenmez, gerçek bir Tor veya uzak vekille denenmedi (yerel sahte SOCKS5 ile sınandı), yerel
  DNS sızıntısı ayrıca paket izlemeyle ölçülmedi. Yahoo hisse ucu resmi değildir, bir gün kapanabilir. Piyasa
  ve sızıntı kaynakları pencere testinde çağrılmaz (2026-12-09'da bir kez elle doğrulandı). Fiyat radarı
  karar vermek için 7 ayrı gün kayıt ister.
- [x] Faz 12 — eklenti SDK’sı (`store/README.md`) ve GitHub dosyalarından sunucusuz mağaza; ağ ve dosya erişimi
  olmayan JS/Wasm kum havuzu; Alt+Space hızlı çubuk (arama, hesap, çeviri, yerel model); Shamir parçalarıyla
  parola kurtarma (pencere testleri zp-sdk 5/5; gerçek Alt+Space tuşuyla).
  **Bulunan eski hata:** sayfa açıkken KUZGUN’u yeniden başlatmak (veya tepsiden "göster") pencereyi öne
  getirmiyordu; **yayımlanmış 1.0.x’te de** ikinci başlatma böyle. Burada düzeltildi, pencerede sınandı.
  Sınırlar: mağaza adresi `main` dalıdır, 2.0 oraya gitmeden mağaza boş yanıt verir; paketler imzalı değil
  (HTTPS + listedeki SHA-256); araç yalnız metin döndürür; Wasm örneği mağazada yok (birim testinde sınandı).
  Hızlı çubuk kapalı gelir, bu oturumda kasa bir kez açıldıktan sonra çalışır, yalnız Windows’ta; çeviri ve soru
  gerçek bir modelle denenmedi. Kurtarma parçaları yalnız bu bilgisayardaki kasayı açar (disk giderse kurtarma
  paketi gerekir).
- [x] Faz 13 — kasanın son 5 sağlam anlık görüntüsü (iki kopya da bozulursa kendiliğinden geri döner, tarihiyle
  haber verir) ve her şeyi taşıyan tek `.kuzgun-vault` dosyası (parola, sekme, çalışma alanı, kural, belge, yerel
  hafıza). Pencere testleri zq-backups 2/2: gerçek dosyalar bozuldu, kasa başka dizine sıfırdan taşındı.
  Not: 1.0.x’teki "sağlam yedekten açıldı" yazısı hiç görünmüyordu (bayrak kayıtla siliniyordu); düzeltildi.
  Sınırlar: içe aktarma yalnız kasası olmayan bilgisayara; tarayıcı eklentileri, indirilen modeller, Windows Hello
  ve kurtarma parçaları taşınmaz. **Telefonda ekran henüz yok:** yalnız `restore_package` FFI yöntemi var (Faz 18).
- [x] Faz 14 — boşta uyutma (zaten vardı: bellek tasarrufu ayarı) ve `kuzgun://health`: sekme ve motor süreci başına
  bellek/işlemci, tek tıkla uyutma ve arka plan işini durdurma, kişisel veri çıkarılan hata raporu. Pencere testi
  zr-health 2/2; çekirdek bellek rakamı Windows’unkiyle aynı çıktı.
  Sınırlar: motor eklenti veya süreç içi iş başına ölçüm vermiyor (sayfada yazıyor); araştırmacı ve sayfa takibi
  durdurulunca kasa yeniden açılana kadar durur; DNS vekili yeniden başlatmadan kapanmaz; `crash.txt` yalnız
  Rust paniklerini yakalar; temizleme kural tabanlıdır, o yüzden rapor önce gösterilir; model motoru süreci gerçek
  bir modelle ölçülmedi.
- [x] Faz 15 — güncelleme kartı (not özeti, "Sonra Hatırlat" 24 saat), durum
  kapsülü, sistem bildirimi, Ayarlar’da denetle/Stable–Beta/indirme çubuğu, imzalı kurulumla önceki sürüme dönüş.
  Pencere testi zs-updates 2/2. Android’de APK indirilip aynı imza ve paket adı denetlendikten sonra kurulum
  ekranı açılır; yeni sürüm bildirimi vardır (telefonda denenmedi).
  Bulunan eski hata (1.0.x yayında): güncelleme kurulurken çıkış temizliği çalışmıyor, kopyalanan parola panoda
  kalıyor; 2.0’da düzeltildi.
  Sınırlar: gerçek imzalı indirme, kurulum ve geri dönüş denenemedi (yayımlanmış bir 2.0 sürümü gerekir); sistem
  bildirimi testte görülmedi; Beta dosyası ve iş akışındaki değişiklik ilk etiketle çalışacak.
- [x] Faz 16 — harfle bağlantı seçme ve sesli komutlar zaten vardı; eklenen: klavye kipi (tek tuşla sekme, kaydırma,
  geri/ileri; kapalı gelir), değiştirilebilir kısayol haritası, yüksek kontrast, "Kuzgun" uyandırma sözcüklü eller
  serbest dinleme, ekran okuyucu için adsız denetim testi. Pencere testi zt-keys 3/3.
  Sınırlar: eller serbest gerçek mikrofon ve ses sunucusuyla denenmedi; Narrator ile elle gezilmedi; sentetik
  testler Ctrl+Tab geçişini ve AltGr’yi gerçek klavyeyle denemez; kip değişikliği yeni açılan sayfalarda geçerli.
- [x] Faz 17 — Windows, iOS ve Android: hızlı açılış yalnız biyometriyle (Windows’ta önce parmak izi okuyucu, sonra
  Hello anahtarı; sensörsüz bilgisayarda 1.0’dan kalan PIN’li kayıt ilk parola girişinde silinir). Kasa anahtarları ve
  yazılan parolalar zaten `zeroize` ile siliniyordu; gösterilen kaydın kopyası da eklendi.
  Sınırlar: bu bilgisayarda parmak izi okuyucu yok, gerçek parmakla **hiç denenmedi** (iki dokunuş istenmesi beklenir);
  yalnız yüz tanıması olan bilgisayarda hızlı açılış yoktur; PIN yasağı KUZGUN’un içinde uygulanır, anahtarın kendisi
  Windows PIN’iyle de imza atabilir; arayüzdeki JavaScript dizgeleri bellekten silinemez; iOS kodu derlenmedi.
  Android: yalnız `BIOMETRIC_STRONG`, Keystore (StrongBox/TEE), yeni parmak izi eklenince geçersiz; gerçek
  telefonda **denenmedi**.
- [x] Faz 18 — Android: tek satırlık alt çubuk (geri, adres/arama, sekmeler, menü; sekme düğmesinde kaydırma ve uzun basınçla ses), menü sayfası, tam ekran Ayarlar (arama motoru, biyometrik kilit, çerez ve site verisi temizleme, tema, dil), 3D kart destesi, arka planda oynatma ve yüzen
  pencere, sallayarak imha, QR/belge tarama, şifreli çevrimdışı sayfa, veri tasarrufu, altı dil. Derlenir, 26 birim
  testi ve lint temiz.
  İkinci çöküş (telefonda arama sayfa açmıyordu): GeckoView sayfa, GPU ve çökme yardımcısı süreçlerini ayrı başlatır ve
  her biri `KuzgunApp.onCreate`'i çalıştırır; orada WorkManager kurulu olmadığından her içerik süreci ölüyordu.
  `onCreate` artık ana süreç dışında hemen döner. Gerçek cihazda arama (DuckDuckGo ve Brave sonuç sayfaları), menü,
  Ayarlar, arama motoru ve dil değişimi, çerez temizleme denendi.
  Sınırlar: **gerçek cihazda yalnız şunlar denendi** (Samsung S26 Ultra, arm64): açılış, kurulum, arama, menü, Ayarlar; ilk derleme açılışta çöküyordu
  (R8, WorkManager'ın Room veritabanı kurucusunu silmişti; `proguard-rules.pro`'ya koruma kuralı eklendi), düzeltilen
  APK kurulum ekranını gösteriyor. Dokunma hareketleri, medya servisi, kamera, ses tanıma, biyometri ve veri tasarrufu
  eklentisi gerçek cihazda hâlâ denenmedi; öykünücü kurulmadı. Sesli komut yalnız
  cihaz içi tanımayla çalışır (Android 12+). FLAG_SECURE her zaman açıktır. PDF üzerinde işaretleme telefonda yok.
- [x] Faz 19 — Android’de varsayılan tarayıcı seçilebilir (`http`/`https`, `ROLE_BROWSER`), ekrandan ayrılırken
  sekmeler kasaya yazılır; `node scripts/build-apk.mjs` üç işlemci için imzalı APK üretir; yayın iş akışına APK
  işi eklendi (anahtar tanımlı değilse tek seferlik anahtar).
  Sınırlar: iş akışı **hiç koşmadı** (push yapılmadı); kalıcı imza anahtarı oluşturulmadı (uygulamanın kimliği
  olacağı için sizin üretmeniz gerekir); APK telefonda yalnız açılıp kurulum ekranına kadar denendi (`adb install`).
- [x] Faz 20 — tanıtım videoları (`node scripts/render-promo-videos.mjs`: gerçek pencereyi FFmpeg `gfxcapture` ile
  kaydeder, `assets/videos/` ve `website/assets/videos/` altına dört video yazar), yeni ekran görüntüleri
  (`website/assets/shots/`), site ve README'de 2.0 özellikleri, videolar, Windows ve Android indirme bağlantıları,
  siteye APK indirme türleri. v1.0.0 etiketinden gerçek bir kasa üretilip `core-vault/tests/v1_0_0_vault.rs` ile
  yeni sürümde açıldı.
  Sınırlar: videolar sessizdir; ajan sahneleri gerçek bir model değil yerel örnek sunucuyla çekildi (altyazıda
  yazar); "biyometrik kasa" sahnesi ayar satırını gösterir, parmak okutma görüntüsü yoktur (bu bilgisayarda okuyucu
  yok); videolar yalnız Windows penceresindedir, Android ekranı `FLAG_SECURE` yüzünden kaydedilemez; README'deki
  2.0.0 indirme bağlantıları sürüm yayımlanana kadar çalışmaz (etiket atılmadı, gönderim yapılmadı).

## 2.0.1 (dal `feature/v2.0.1`, gönderilmedi, etiket atılmadı)

Plan: `docs/superpowers/plans/2026-12-09-kuzgun-2.0.1.md`. Menü/komut paleti ayrı popup penceresi, tam ekran, sayfa çökmesi
kurtarma, ana iş parçacığından kasa yazımı, QR ile eşitleme, Pure White / Obsidian / sisteme uy, sıvı cam, hap adres çubuğu,
kompakt çubuk, sekme genel bakışı, yer imi çubuğu, otomatik kasa kilidi (oturum dahil), pano temizleme seçenekleri,
çalışma alanı başına ayarlar, ses güçlendirici (%300), KUZGUN Drop (PC ↔ Android), Android: adres çubuğunda kaydırma,
AMOLED gece modu, "İmha Et ve Çık", simge gizleme.

Doğrulananlar (bu bilgisayarda): `cargo test --workspace`, clippy, vitest 764/764, typecheck, `scripts/audit.mjs`,
`node --test` 22/22, Android `testDebugUnitTest` + `lintDebug`, gerçek WebView2 penceresinde tam e2e (227 geçti; kalan
1 eski bir testti ve düzeltildi, sonra 64/64). Android sürüm APK'sı (R8 açık) S26 Ultra'ya kuruldu, açıldı, `adb logcat -b crash`
boş.

Doğrulanamayanlar: Drop ile gerçek PC ↔ telefon aktarımı (çekirdek, FFI ve masaüstü kutusu soket testleriyle; arayüz vitest ile
sınandı); Android'de adres çubuğu kaydırma, AMOLED, İmha Et ve Çık, simge gizleme ve ekran kapalıyken arka plan sesi gerçek
cihazda elle denenmedi (uygulama `FLAG_SECURE` olduğu için ekran görüntüsü ve uiautomator içeriği göremez); açılış 200 ms
hedefine ulaşmadı (kilit ekranı 287 ms, motorun pencere kurulumu ~215 ms); popup e2e testleri başka bir uygulama öne geçerse
kendiliğinden kapanan popup yüzünden bilgisayar kullanılırken sahte hata verebilir.

## 3.0.2

- [x] Çekirdek: cihaz anahtarı, kurtarma kodu, atomik mod geçişi
- [x] Kabuk: Standart, Korumalı, misafir; kilitte süren, duraklayan veya iptal edilen indirme
- [x] Arayüz: üç adımlı ilk açılış, Kullanım modu, İndirmeler ayarı, altı dil
- [x] Pencere testleri: `zz-usage` 8/8, `zz-guest` 4/4, `zz-transfer` 7/7, `zz-first` 4/4, `zz-day` 3/3
- [x] Tam pencere paketi: 364 geçti, 4 kaldı; Rusça etiket taşması düzeltildi, üç zaman aşımı tek başına koşuda geçti (oyun açıkken yapılan ilk koşu sayılmadı)
- [x] 3.0.1'den geçiş ve geri dönüş 5/5 (`e2e/scripts/from-three.mjs`); NSIS ve MSI ikiz kurulumu, test ve ürün derlemesi (`installed.mjs`)
- [x] Açılış 312 → 313 ms, Standart açılış 326 ms, boşta bellek 174 → 173 MiB (ortanca, tek bilgisayar)
- [x] Görünüm denetimi 71 + 71 resim; tek bulgu (gizli sekmede oyun rozetinin kontrastı) düzeltildi, resmi yeniden çekilmedi
- [x] Yayın öncesi son kaynakta: tam paket 362 geçti, 6 zaman aşımı (yan yana koşan pencereler birbirinin odağını aldı); altısı tek başına geçti. Dört ikiz paket ve 3.0.1 ↔ 3.0.2 yürüyüşü yeniden geçti
- [x] Yayımlandı (25 Aralık 2026, `v3.0.2`); yayımlanmış 3.0.1 güncellemeyi temiz Windows'ta kendisi bulup kurdu (beş yol)
- [x] Yayımlandı (26 Aralık 2026, `v3.0.3`); yayımlanmış 3.0.2 güncellemeyi temiz Windows'ta kendisi bulup kurdu (beş yol)
- [x] 3.1.0 yayımlandı (27 Aralık 2026, `v3.1.0`); yayımlanmış 3.0.3 güncellemeyi temiz Windows'ta kendisi bulup kurdu (beş yol)
- [x] 3.2.0 yayımlandı (30 Aralık 2026, `v3.2.0`); yayımlanmış 3.1.0 güncellemeyi temiz Windows'ta kendisi bulup kurdu (beş yol)

Sınanmayanlar: gerçek ikinci Windows hesabı ve başka bilgisayar (anahtar dosyası bozularak benzetildi), Windows Hello, gerçek ekran okuyucu,
ikinci monitör ve ekran ölçeği, uyku, dolu disk. Bildirilen kapanma ve YouTube'un yavaş açılması açık: `docs/ACIK-GOREVLER.md`. `review-surfaces.mjs` ilk açılıştan sonra, 3.0'da
kaldırılmış sekme parıltısını aradığı için durur; ürün hatası değildir.

## Bilinen engeller ve bu bilgisayarın durumu

`node scripts/doctor.mjs` güncel durumu verir. 2026-12-09'da:

- JDK 17, Android SDK/NDK, Gradle, cargo-ndk ve FFmpeg kurulu (`JAVA_HOME` ayarlı değil; betikler bulur).
  Öykünücü kurulmadı.
- `android-client/` yerel Kotlin + GeckoView uygulamasıdır (`tauri android` değil: Tauri’nin çoklu-webview
  özelliği mobilde yoktur). `node scripts/build-apk.mjs` imzalı APK üretir.
- Kasa SQLite değil, atomik A/B şifreli dosyadır ve öyle kalır. SQLCipher bu bilgisayarda derlenemiyor (OpenSSL
  için gereken Perl modülleri yok). Faz 6’nın arama dizini bellekte çalışan SQLite (FTS5) olacak ve diske kasanın
  kendi şifrelemesiyle yazılacak; diskte düz metin veritabanı oluşmayacağı için Kural 8’in WAL maddesi uygulanmaz.

## Yalnız gerçek cihazda doğrulanabilecekler

Android parmak izi/yüz, iki cihaz arası eşitleme, Windows Hello, USB anahtar, açık Wi-Fi.
