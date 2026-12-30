# CLAUDE.md — KUZGUN (yerel öncelikli masaüstü tarayıcı)

KUZGUN (`com.kuzgun.browser`) yerel-öncelikli, uçtan uca şifreli, sunucusuz bir tarayıcıdır.
Tanım cümlesi: *"Kasası sizde kalan tarayıcı"* / *"The browser whose vault stays with you"*. Görünmezlik veya anonimlik vaadi yazılmaz.

## 1. Değişmez ilkeler

1. **Sıfır sunucu.** Backend, bulut API'si veya veritabanı kurulmaz. Güncelleme ve filtre listesi,
   GitHub Releases üzerindeki imzalı statik dosyalardan gelir.
2. **Sıfır telemetri.** Uygulama kendisi hakkında hiçbir yere veri göndermez.
3. **Sıfır arka plan yükü.** Boşta zamanlayıcı/döngü yok (olay tabanlı çalış), ağır UI parçaları
   `lib/part.tsx` ile yüklenir, kapalı özellik hiç çalışmaz.
4. **Yer tutucu yok.** `TODO`, `unimplemented!()`, sahte veri veya yarım özellik yazılmaz.
   Çalışmayan/ölçülmeyen bir şey çalışıyor/ölçülmüş gibi sunulmaz.
5. **Güvenli varsayılan.** Kalkan, parmak izi koruması ve otomatik güncelleme açık gelir.
6. **Altı dilli arayüz** (tr, en, de, ru, es, fr); kod ve kod yorumları İngilizce. Kaynak dil Türkçedir:
   görünen her metin `tx('Türkçe metin', ...)` ile yazılır (modül düzeyindeki listelerde `mark()`, gösterirken
   `tx()`) ve beş sözlüğe (`shared-ui/src/locales/`) eklenir; eksik anahtar testi bunu zorlar. Kabuğun ve
   sayfa betiklerinin kendi çizdiği metinler `core-vault/src/lang.rs` tablosundadır.

## 2. Depo yapısı

| Yol | İçerik |
|---|---|
| `core-vault/` | Platformdan bağımsız Rust çekirdeği (kripto, kasa, Kalkan, güncelleme, kütüphane, parolalar, eşitleme) |
| `desktop-client/src-tauri/` | Tauri v2 kabuğu: komutlar, native sayfa webview'ları, WebView2 kancaları |
| `shared-ui/` | React 19 + TypeScript + Tailwind 4 + zustand arayüzü |
| `e2e/` | Gerçek WebView2 penceresini süren WebdriverIO testleri |
| `website/` | Bağımsız statik tanıtım sitesi (derleme yok, uzaktan kaynak yok) |
| `scripts/` | `audit.mjs` (commit öncesi tarama), `doctor.mjs` (ortam denetimi), `render-promo-videos.mjs` (tanıtım videoları; `scripts/promo/`) |
| `.github/workflows/release.yml` | `v*` etiketiyle derle, imzala, GitHub Releases'a yükle |
| `android-client/` | Kotlin + Compose + GeckoView uygulaması (`node scripts/build-apk.mjs`); metinler `tx()` ile, sözlük `assets/lang.json` |
| `ios-client/` | UniFFI iskeleti (bu makinede derlenemez) |

**Dosya sınırı:** hiçbir `.rs`/`.ts`/`.tsx` dosyası 600 satırı aşmaz (`scripts/audit.mjs` zorlar). Rust testleri
modülün yanındaki `<modül>/tests.rs` dosyasındadır; arayüz deposu `shared-ui/src/store/` altında dilimlidir,
sözlükler `locales/<dil>/part*.ts` parçalarıdır. 2.0 çalışmasının durumu `PROGRESS_V2.md`'dedir.

### core-vault
`memory` (zeroize + VirtualLock/mlock), `crypto` (Argon2id 64 MB/3/4, XChaCha20-Poly1305, BLAKE3),
`storage` (atomik A/B kasa), `backups` (dönen 5 anlık görüntü), `recovery` (`.kuzgun-vault` ve resim paketi), `migrator` (şema sürümleme: her alan eklemede sürüm artar),
`library` (yer imi, geçmiş, oturum, site istisnaları), `shield` (filtre motoru, sıfır kopyaya yakın),
`updater` (Ed25519 imzalı `latest.json`), `summarize`, `filter_cache`, `ffi`,
`import` (Chrome/Edge/Brave yer imleri), `identity` (donanım profili tohumu), `netguard` (TLS
parçalama ve DoH iletileri), `page_scripts` (sayfalara enjekte edilen betikler: arama kokpiti, çerez
kutusu, YouTube, gece modu, giriş formu doldurma/okuma), `passwords` (kayıtlar, üretici, TOTP),
`sync` (birleştirme, şifreli paket, yerel ağ protokolü), `protect` (takip eki temizleme, taklit adres,
aldatıcı dosya adı), `records` (şifreli notlar, kartlar, ertelenen sekmeler), `rates` (TCMB kur dosyası), `browser_move`
(diğer tarayıcıdan taşıma), `feeds` (haber akışı), `compare` (ürün sayfası okuma), `lang` (kabuk metinleri),
`privacy` (kapanışta silinecek siteler, siteye özel engellenen adresler, takma e-posta, passkey kayıtları),
`recall` (yerel hafıza: sayfa başına şifreli dosya, doğal dil sorgusu), `diff` (iki metnin satır farkı), `boards` (çalışma tuvali panoları), `workflows` (kayıtlı iş akışları), `research`
(gece araştırmacısının konuları, kaynak okuma, rapor istemi), `redact` (OCR sözcüklerinde TC kimlik, IBAN, kart,
e-posta, telefon ve adres bulma), `proof` (sayfa kanıtının bildirimi, imzası ve denetimi), `models` (sabitlenmiş açık
modeller ve donanıma göre öneri), `mesh` (iki cihaz arası açık kalan şifreli köprünün protokolü; `mesh/handoff` KUZGUN Drop: sekme, metin ve dosya gönderme kuralları), `addons`
(kapalı gelen yerleşik eklentiler: fiyat, odak, kaynakça, sızıntı, piyasa, tünel; sayfa betikleri `addons/*.js`),
`sdk` (üçüncü taraf araç/tema paketleri ve mağaza listesi; örnekler `store/`, dizin `node scripts/store-index.mjs`),
`device_key` (kendiliğinden açılan kasanın anahtar dosyası ve kurtarma kodu), `report` (kişisel veri çıkarılan hata raporu), `shares` (Shamir parçalarıyla parola kurtarma), `launcher` (hızlı çubuğun kasa araması), `rollback` (önceki sürüme
dönerken kasayı o sürümün okuyabileceği hale getirme), `keymap` (kısayol ve tek tuş atama kuralları;
arayüz eşi `shared-ui/src/lib/shortcuts.ts`).

Kasa şeması değişince Android ve iOS modelleri de güncellenir; yoksa mobilde kaydetmek yeni ayarları siler.

### Masaüstü kabuğu
* Her sekmenin sitesi **native child webview**'dır (`panes.rs`); HTML'in **üstüne** çizilir. İçerik
  alanını kaplayan her arayüz parçası `usePaneSuspend` ile sayfaları gizlemek zorundadır (`Modal` bunu
  kendisi yapar). Yan panel (`Drawer`) istisnadır: sayfayı gizlemez, sayfa alanı daralır.
* Sayfalara IPC verilmez. Sayfa → kabuk mesajı yalnızca pane’e özel gizli `kuzgun-cmd://` adresine istenen ve hiç açılmayan yeni penceredir (`target=_blank`); yalnız site yeni pencereyi yasaklıyorsa (CSP `sandbox`) sayfanın kendi yerinde gezinme olarak gider.
* `webview2.rs` (yalnız Windows): istek engelleme, kısayollar, açılır pencereler, indirmeler, hata durumu.
* Tüm webview'lar **aynı tarayıcı argümanlarını** kullanmalıdır (WebView2 şartı); argüman değiştiren
  ayarlar kasa dışındaki işaret dosyalarına yansıtılır ve yeniden başlatınca geçerli olur.
* Pencere çerçevesizdir: **her ekranda** sürükleme alanı ve `— □ ×` bulunmalıdır.
* `gamer.rs` (olay tabanlı tam ekran algılama, indirme kısma), `proxy.rs` (yerel DoH + TLS parçalama
  vekili, yalnız ayar açıkken), `ocr.rs` (Windows.Media.Ocr), `tools.rs` (güç aracı komutları),
  `passwords.rs` (parola komutları, pano temizleme), `pairing.rs` (eşitleme; kapı yalnız panel açıkken),
  `extensions.rs` (MV3 eklenti deposu ve açılır penceresi), `guards.rs` (gezinme öncesi adres
  korumaları), `daily.rs` (sekme sesi, ekran görüntüsü koruması, kur, yanıltma kasası),
  `vault_records.rs` (not, kart, erteleme komutları), `moving.rs`, `home.rs`, `network.rs` (açık Wi-Fi),
  `usbkey.rs`, `nearby.rs` (yerel ağda cihaz bulma), `mini.rs`, `containers.rs`, `phone.rs` (QR ile tek
  seferlik dosya sunucusu), `tray.rs` (sistem tepsisi), `governor.rs` (düşük bellek bildirimi), `shred.rs`
  (sekme kapanınca site verisi silme), `wall.rs` (sayfanın istek listesi), `alias.rs` (kayıt formu),
  `passkeys.rs` (kasadaki anahtarlarla sanal doğrulayıcı), `recall.rs` (sayfa metnini saklama; bellekte SQLite
  FTS5 dizini), `agent.rs` (sayfa ajanının tek komutu), `research.rs` (gece araştırmacısı; yalnız açık konu varken
  iş parçacığı), `studio.rs` (PDF işaretleme ve karartma), `devtools_desk.rs` (SQLite okuma, tek HTTP isteği, ekran
  okuma, kayıt yazma), `proof.rs` (kanıt dosyası), `model_hub.rs` (model indirme ve yerel motor), `mesh.rs` (cihaz
  köprüsü; pano yalnız anahtarı açıkken dinlenir), `addons.rs` (eklenti komutları; `addons/online.rs` internete
soran ikisi), `panes/route.rs` (tünelli sayfanın motor ayarları), `sandbox.rs` (dış araçların yorumlayıcısı:
QuickJS ve wasmi), `sdk.rs` (paket ve mağaza komutları), `launcher.rs` (Alt+Space ve `spotlight` penceresi),
`shares.rs` (kurtarma parçası komutları), `health.rs` (süreç ölçümü, arka plan işini durdurma, hata raporu), `popup.rs` (menü ve komut paleti pencereleri), `autolock.rs` (otomatik kasa kilidi, `session.bin`), `appearance.rs` (tema kipi işareti), `tint.rs` (site rengi), `drawing.rs` (sayfaların çizim kipi), `usage.rs` (Standart ve Korumalı kullanım, kurtarma kodu), `guest.rs` (misafir oturumu), `holding.rs` (sayfası kapanan veya kilitte süren indirmeler), `mesh/dropbox.rs` (KUZGUN Drop gelen kutusu).
* Sayfa betikleri webview oluşturulurken sabitlenir: ayar değişikliği yeni açılan sayfalarda geçerlidir.

### Bozulmaması gerekenler (her biri gerçek bir hatadan)

* Bir webview'a eklenen `WebResourceRequested` işleyicisi, kabuğun diğer süzgeçlerine uyan istekleri de görür: `ipc.localhost`
  durdurulursa komutlar ham bayt taşıyamayan yedek ileti yoluna düşer (`webview2/permissions.rs`).
* `window.__kz` sayfa betiklerince de çağrılabilir: üzerindeki hiçbir şey kabuğa mesaj göndermez.
* KUZGUN’un kendi çalıştırdığı betik `tools::run_quietly` / `evaluate_quietly` ile koşar; `eval` sayfada
  kullanıcı hareketi sayılır.
* Arayüzün CSP’si `data:` adresine bile `fetch` yaptırmaz.
* Sayfanın geç gelen "yüklendi" olayı, sonraki adresi durduran uyarıyı silmez.
* Ayar değişikliği kaydı beklemeden ekranda görünür (`saveSettings`); yoksa sıradaki değişiklik öncekini geri alır.
* Açılır menü en küçük pencereden uzun olabilir: sığmayan kısmı kaydırılır.
* Mobil istemciler `Settings` ve `Theme`’i bütün olarak yazar: yeni ayar iki modele de eklenir (testi var).
* Tauri'nin `freezePrototype` ayarı **açılmaz**: tüm web sitelerini de dondurur (Google araması 404
  verir). Dondurma yalnız ana pencerenin başlangıç betiğindedir.
* Gece modu CSS `filter` ile renk çevirmez; motorun otomatik koyu kipini kullanır.
* Ön plan olayı, pencere yerleşmeden gelebilir; oyun algılama kısa süre sonra bir kez daha bakar.
* Google, WebDriver altında bot denetimini bitirmez; gerçek sonuç sayfası `e2e/test/standalone.mjs`
  ile denetlenir. Bir E2E testi beklenmeyen durumda **atlanmaz, başarısız olur**.
* Taşınabilir sürüm güncelleme paketini indirmez ve kurmaz; yalnız yeni sürümü bildirir.
* Windows’ta kurulum süreci çıkış olayı olmadan bitirir: güncelleyici hep `updates::builder` ile kurulur ki çıkış
  temizliği (`leaving`: pano, geçici indirmeler) kurulumdan önce çalışsın.
* Geri alma önce imzalı kurulumu indirir, sonra kasayı kilitler ve eski biçimli kopyayı yerine koyar; kurulum
  başlamazsa geri alır. Eski biçimli kopya yoksa geri alma sunulmaz.
* Parolalar kasa görünümüne ve FFI'ye çıkmaz (`public_view`). IPC yalnız `main` webview'ından kabul
  edilir. Parola için sayfa → kabuk mesajı eklenmez: doldurma ve okuma kullanıcının isteğiyle yapılır.
* Arayüz, sayfalarla **aynı WebView2 motorunu** ama **ayrı bir motor profilini** kullanır (`window.rs`, `INTERFACE_PROFILE`):
  çerez, depolama, önbellek, izin ve eklentiler ayrıdır, ikinci bir motor süreci açılmaz. Arayüz süreci veya motor ölürse kasa
  kilitlenir ve arayüz geri gelir (`interface_lost`). msedgedriver eklentileri tek klasöre zorladığı için eklenti testleri
  WebDriver'sız kopyada (`e2e/test/standalone.mjs`) koşar.
* Yanıltma kasası kendini ele vermez: içindeyken `decoy_*` komutları ikinci parolası olmayan bir kasa
  gibi davranır ve asıl kasaya dokunmaz.
* Ana pencerede `dragDropEnabled: false` kalır; açılırsa Windows'ta sekme sürükleme çalışmaz.
* Webview'lara kendi tarayıcı argümanlarımız verildiği için ses kendiliğinden başlamaz; ses testleri
  sayfaya gerçek bir tuş vuruşu göndermelidir.
* Yeniden başlatma `request_restart` ile yapılır: ana iş parçacığında `restart` çıkış olayını atlar ve
  kopyalanan parola panoda kalır.
* İndirmeye dönüşen adres için geç gelen `panes_sync` indirmeyi ikinci kez başlatır: sekmenin `kept` işareti
  adresiyle **aynı güncellemede** değişir ve kabuk daha eski işaretli istekle gezinmez.
* Diskteki dosyayı yalnız işletim sisteminin KUZGUN'a verdiği yol açar (`local_files.rs`); `file:` adresi
  adres çubuğundan veya sayfadan açılmaz.

* Passkey doğrulayıcısı yalnız kullanıcı istediğinde tek sekmeye takılır ve kullanım, siteden ayrılma, kilit
  veya süre dolunca sökülür. Testte doğrulayıcı takılı değilken `credentials.get` çağrılmaz: gerçek Windows
  penceresi açılır.
* Site verisi silinirken bir adresin hatası diğerlerini durdurmaz (motor `www.127.0.0.1` gibi adresi
  reddeder). Açılıştaki silme, yanıltma kasası işareti konduktan sonra çalışır.
* Yerel hafıza varsayılan olarak kapalıdır; gizli sekme, parola alanı olan sayfa ve arama sonucu saklanmaz.
  Arama dizini diske yazılmaz.
* Kullanıcının site JavaScript’i sayfaya verilen yapılandırmaya konmaz; yalnız o sitede, yükleme bitince
  `run_quietly` ile koşar.
* Yerel sayfa taşıyan arayüz öğesine CSS geçişi verilmez (`transition-property: none`): "hareketi azalt" kuralı her
  öğeye 0,01 ms geçiş verdiği için taşımadan hemen sonra ölçülen kutu eski yerinde okunur.
* Sayfa ajanı ve iş akışları basmadan, yazmadan (ajan, adres açmadan da) önce her seferinde onay ister; onaylanan
  öğe sayfada adı, türü, adresi ve sitesiyle yeniden doğrulanır. Parola ve kart kutuları listelenmez ve doldurulmaz.
* Gece araştırmacısının raporu yalnız çalışmaya başladığı açık kasaya yazılır: kilitleme veya kasa değişimi eldeki
  işi geçersiz kılar (yanıltma kasasına asıl kasanın raporu düşmez).
* Karartma içeren PDF kopyasının bütün sayfaları resimden yeniden kurulur; metnin üstüne kutu çizmek karartma
  sayılmaz.
* Ekran kaydı, cihaz köprüsü, açık Wi-Fi ve odak oturumu durum çubuğu kapalıyken üst çubukta görünür; kilitleme ve gizli oturum kaydı atar.
* Test derlemesi ekran yakalamaya gerçek ekranı değil KUZGUN’un kendi penceresini verir; bu anahtarlar yayın
  derlemesine girmez.
* Model merkezi yalnız `core-vault/src/models.rs` içindeki sabit adres, boyut ve SHA-256 ile indirir; dinamik liste yok.
* Köprü gelen hiçbir şeyi kasa kilitliyken işlemez; pano eşleme her bağlantıda kapalı başlar ve gizli işaretli kopyayı
  atlar. Testler kullanıcının gerçek panosuna yazmaz.
* Tünelli sayfa ya vekilden geçer ya hiç yüklenmez: tüneli silinmiş veya eklentisi kapalı sekme doğrudan açılmaz.
  Sekmenin tüneli açılır pencereye, yeniden açmaya ve oturuma taşınır; bir sekme adına internete çıkan yeni her
  kabuk komutu `refuse_tunnelled` ile başlar. Tünel testi WebDriver'sız koşar.
* WebRTC anahtarı `--webrtc-ip-handling-policy`’dir; Chrome’daki `--force-` yazımını WebView2 yok sayar. Motor
  anahtarı eklerken etkisi gerçek pencerede ölçülür.
* Üçüncü taraf kod yalnız `sandbox.rs` içinde çalışır; hiçbir webview’a verilmez ve ona G/Ç sağlayan işlev eklenmez.
* `spotlight` penceresi yalnız `spotlight_*` komutlarını çağırabilir; yeni bir komut bu önekle ancak o pencereye
  verilmek isteniyorsa adlandırılır. Parola o pencereye gitmez.
* Ana pencere `get_window` ile aranır: içinde sayfa webview’ları varken `get_webview_window("main")` boş döner.
* Hızlı açılış yalnız biyometriyledir: Windows Hello PIN kabul ettiği ve kapatılamadığı için önce parmak izi
  okuyucu sorulur (`biometric.rs`), eşleşen hesap oturumdaki hesap olmalıdır; parola girilince bekleyen istek düşer.
* Parolanın başka biçimde kopyasını tutan her dosya `shares::forget_password_copies` içinde silinir.
* İz silen her değişiklik (geçmiş, oturum) `AppState::erase` ile yazılır: `edit` kullanılırsa eski anlık görüntüler
  silineni saklar.
* Kasanın yanında veri tutan yeni bir klasör `recovery::full` içine de eklenir; yoksa taşınan kasada kaybolur.
* `kuzgun://` sayfaları yalnız adres çubuğuna yazılınca veya arayüz düğmesiyle açılır; `navigate` bunları tanımaz
  (sayfadan gelen adres de oradan geçer).
* Sistem Durumu yalnız ekrandayken ölçer; motorun söylemediği bir kullanım (eklenti başına) tahmin edilip gösterilmez.
* İki pencere testi koşusu yalnız ayrı klasörle (`KUZGUN_E2E_RUN`) yan yana çalışır; `e2e/scripts/suite.mjs` paketi böyle ikiye böler. WebDriver kullanan
  yarı tektir: ikinci bir WebDriver koşusu birincinin sürücüsünü kapatır.
* Testin sentetik (CDP) tuşları motorun kısayol kancasından geçmez, yalnız sayfa betiğine ulaşır: atanmış
  kısayol gerçek tuşla (`e2e_ctrl_press`) denenir.
* Android'de biyometri yalnız `BIOMETRIC_STRONG`'dur; `DEVICE_CREDENTIAL` eklenmez.
* Android sürüm derlemesinde R8, Room/WorkManager'ın `*_Impl.<init>` kurucusunu siler ve uygulama açılışta çöker:
  `proguard-rules.pro`'daki koruma kuralları kalır. Birim testi ve lint bunu yakalamaz; sürüm APK'sı gerçek cihazda
  açılıp `adb logcat` ile bakılır. Tek seferlik anahtarlı APK sonradan güncellenemez (`adb install -r` imza hatası verir).
* Tanıtım videosu kaydında değişmeyen pencere kare göndermez ve FFmpeg `q`'yu kareyi beklerken uygulamaz:
  `scripts/promo/capture.mjs` bitirirken görünmez bir pikseli oynatır. `startStandalone` kendi klasörünü siler;
  ham klipler başka klasörde (`e2e/run/promo-clips`) durur.
* Hayalet Mod ve kilit çalan sesi de susturur; kilit ekranı bildirimi sayfanın adını göstermez.
* GeckoView sayfa, GPU ve çökme yardımcısı süreçlerini ayrı süreçte başlatır ve her biri `KuzgunApp.onCreate`'i çalıştırır:
  çekirdek, motor ve WorkManager yalnız ana süreçte kurulur (`isMainProcess`). Yoksa her içerik süreci ölür, uygulama açılır
  ama hiçbir sayfa yüklenmez; birim testi ve lint bunu yakalamaz, gerçek cihazda arama yapılıp `adb logcat -b crash` okunur.
* Android'de Ayarlar açıkken sayfa görünümü hiç çizilmez: GeckoView yüzeyi Compose öğelerinin üstünde kalabilir.
  Alt çubukta en fazla üç düğme vardır (geri, sekmeler, menü); yeni özellik menüye veya Ayarlar'a girer.
* Üretilen Kotlin bağları Android 8'de çalışmalıdır (`core-vault/uniffi.toml`); FFI değişince
  `cd android-client && ./gradlew testDebugUnitTest lintDebug` koşar.
* Eller serbest dinlemede yalnız "Kuzgun" ile başlayan cümle işlenir; duyulan başka söz aramaya dönüşemez.
* Android'de ekran görüntüsü, ekran kaydı ve son uygulamalar önizlemesi varsayılan olarak engelli (`FLAG_SECURE`); Ayarlar > Gizlilik
  ve kasa > "Ekran görüntüsüne izin ver" bunu açıp kapatır. Cihazda ekranı okuyarak test ederken (`adb exec-out screencap`, uiautomator)
  bu anahtar açılır; kaynağa geçici değişiklik yapılmaz. Test bitince anahtar kapatılır.

### 2.0.1'de eklenenler (her biri gerçek bir hatadan veya bir kararından)

* Menüler ve komut paleti **ayrı popup pencereleridir** (`popup.rs`) ve canlı sayfanın üstünde açılır; sayfa gizlenmez.
  Her popup'ın seri numarası vardır: yerini başkası almış popup'ın geç gelen `closed` olayı yenisini kapatmaz. Popup
  yalnız `popup_*` komutlarını çağırabilir. Modal'lar (`Modal`, Kalkan, QR, öneriler) `usePaneSuspend` ile sayfa yerine
  sayfanın **resmini** koyar (`freeze.ts`); resim bir kez alınır.
* Geçmiş ve İndirilenler panel değil, `kuzgun://history` / `kuzgun://downloads` sekmeleridir; İndirilenler sayfaya yüklemeyi
  açıldığı sayfa (`tab.from`) üzerinden yapar, çünkü etkin sekme görünümün kendisidir.
* Sayfa tam ekrana girince (`ContainsFullScreenElementChanged`) üst çubuk, dock, dikey sekmeler ve durum çubuğu gizlenir;
  `fullscreen` durumu `initial` içindedir, `closedOverlays` içinde **değil** (yoksa sekme açmak sayfayı tam ekrandan çıkarmadan
  durumu sıfırlar). Sekme değişimi, kilit veya çıkış tam ekranı bitirir.
* Sayfa süreci çökerse sekme 'crashed' / donarsa 'frozen' hata kodunu alır; yeniden yükleme yerel `ICoreWebView2::Reload`
  iledir (ölü süreç `location.reload()` çalıştıramaz). `pane_end_renderer` **async** kalır: senkron komut ana iş parçacığında
  `with_webview` + `recv_timeout` ile 3 sn kilitlenir. Tarayıcı süreci kaybı sekme başına bildirilmez.
* Ana iş parçacığını tutan iş yapılmaz: sıcak yoldaki kasa kaydı (`history_record`, `session_save`) `spawn_blocking`'dedir;
  `vault_snapshot` büyük kasada ana iş parçacığını 9 ms tutuyordu (1,1 ms'ye indirildi).
* Kamera yalnız KUZGUN'un kendi penceresine açıktır (`webview2::allow_own_media`, QR okuma); sayfa webview'larının medya
  istekleri reddedilir. Android'de kamera izni yalnız tarayıcı açılınca istenir; GeckoView sayfa isteklerini açıkça reddeder.
* Tema kipleri (Pure White / Obsidian / sisteme uy) renkleri `ink`, `line`, `wash`, `warn`, `accent-ink`, `on-accent` ve yüzey
  belirteçleriyle verir; bileşenlerde `white/NN` yazılmaz (açık kipte `wash` siyaha döner). Kip, ilk boyamadan önce
  `appearance.rs` işaret dosyasından okunur. Sayfa webview'larına arka plan rengi verilmez. Tema paketleri yalnız koyu görünümü boyar.
* Site rengi yalnız `<meta name="theme-color">` etiketinden okunur (`tint.rs`); sayfanın pikseli örneklenmez, popup'lar boyanmaz.
* Açık görünümde siteler de açık tercih alır (`appearance::sites_prefer_light`); diğer durumlarda sistemi izler, "Siteleri koyu aç" önceliklidir.
  Windows teması değişince pencere kitaplığı sistem tercihini bütün sayfalara yazar; ardından yeniden uygulanır (`tell_pages`).
* Hızlı çubuğun tuşu `settings.shortcuts["launcher"]` içindedir (varsayılan Alt+Space). Tuş başka programdaysa alınmaya çalışılmaz: Ayarlar
  dolu olduğunu söyler ve Windows'un boş dediği bir tuşu sunar. Menü ve hızlı çubuk klavyeyi `popup::when_left` ile alır; yoksa odaktan
  çıkışı kaçırıp her şeyin üstünde kalabilir.
* Üst alan yüksekliği ölçülür (`--kz-top`, `useTopHeight`); çekmeceler sabit piksel kullanmaz. Tek satırlı çubukta sığmayan
  araçlar Diğer menüsüne taşınır. Sekme genişliği en az 120 px'tir ve yatay kayar.
* Otomatik kilit: "oturum" seçeneğinde ana parola Windows DPAPI ile `session.bin` içine mühürlenir (aynı Windows kullanıcısı
  kasayı parolasız açar, ayar bunu açıkça söyler). Elle kilit, Hayalet Mod kilidi ve geri alma mührü siler; sonraki parola
  girişinde yeniden mühürlenir; yanıltma kasası asla mühürlenmez; `session.bin` `recovery::full` içine girmez. Boşta kilit tek
  uyuyan iş parçacığıdır (`GetLastInputInfo`, döngü yok). Pano temizleme "hiç" ise kilitte ve çıkışta da temizlenmez.
* Çalışma alanı "ayrı oturumlar" `ws-<alan>` kapsayıcısıdır (kendi WebView2 veri klasörü); gizli sekmeler ve hesap kapsayıcılı
  sekmeler taşınmaz. Ayarı açıp kapamak o alanın sekmelerini yeniden yükler.
* Ses güçlendirici (en çok %300) yalnız sayfanın **okuyabildiği** medyayı (aynı kaynak, blob, MediaStream, CORS) Web Audio
  `GainNode`'una bağlar: başka sitenin izinsiz medyası bağlanınca susar, bu yüzden %100'ün üstüne çıkmaz. Bir kez bağlanan öğe
  bağlı kalır (öğenin tek kaynak düğümü olur). Test, sayfaya gerçek tuş vuruşu göndermelidir.
* KUZGUN Drop (`mesh/handoff`, `mesh/dropbox.rs`, `ffi/droplink.rs`) mevcut köprüyü kullanır: yeni dinleyici/port yoktur.
  Gelen sekme açılmaz, metin kopyalanmaz, dosya kaydedilmez — kullanıcı karar verir; dosya yalnız kabulden sonra, geçici adla
  yazılır ve tamamlanınca adını alır (200 MiB, 512 KiB parça, en çok 20 bekleyen öğe); yalnız http(s) adresi sekme olarak gider
  ve alıcı bir kez daha denetler. uniffi'nin `AutoCloseable.close()`'u ile çakışmasın diye FFI yöntemi `hang_up`'tır.
* `cargo test -p core-vault --features uniffi` FFI testlerini de koşar (özelliksiz koşuda atlanırlar).
* Android: adres çubuğunda yatay kaydırma (genişliğin ≥ %25'i) sekme değiştirir ama yalnız alan odakta değilken (yoksa imleç
  ve seçim bozulur); AMOLED gece modu CSS `filter` ile **çevirmez**: motora koyu kip istenir, yalnız zaten koyu arka planlar saf
  siyah olur (`assets/amoled/night.js`); "İmha Et ve Çık" boş sekme listesini kaydedip kasayı kilitler; simgeyi gizleme
  `LauncherEntry` takma adını kapatır (uygulama Ayarlar > Uygulamalar, bağlantı veya paylaşım menüsünden açılır).

### 3.0'da (Lykia) eklenenler (her biri gerçek bir hatadan veya bir kararından)

* Sürüm yedi yerde yazar (`tauri.conf.json`, `Cargo.toml`, üç `package.json`, iOS, MSI metni); `scripts/test/version.test.mjs` hepsini
  karşılaştırır. MSI sayısal sürüm ister: `alpha.N` → `.N`, `beta.N` → `.10N`, `rc.N` → `.20N`.
* Kurulum (`src-tauri/installer/`): NSIS altı dildedir, MSI yalnız Türkçedir. KUZGUN Windows'a **aday** olarak yazılır, hiçbir dosya
  türünün varsayılanı alınmaz (2.0.1 `.pdf` ve `.html`'i alıyordu; `KzGiveBack` geri verir). Kaldırma kasayı ancak ikinci, "Hayır"ı seçili
  gelen onaydan sonra siler. Dil dosyaları BOM'suz yazılır (tauri kendisi ekler). Kurulum testi yalnız "KUZGUN Kurulum Testi" ikiziyle yapılır
  (`desktop-client/scripts/setup-walk.ps1` başka paketi reddeder). Verileri silen kaldırma betiği kullanıcı bağlamında bırakır: makineye yazılan
  kayıtlar `SetContext`'ten sonra silinir, yoksa kaldırılmış KUZGUN Windows'un listelerinde kalır.
* Varsayılan tarayıcıyı yalnız kullanıcı, Windows'un kendi ayarında değiştirir (Ayarlar > Uygulama düğmesi o sayfayı açar).
* 2.x kasası görünümünü aynen korur (`accent_auto: false`); yenilikler bir kez söylenir (`whats_new`). Geçiş ve geri dönüş iki gerçek
  programla `e2e/scripts/from-two.mjs` ile denenir.
* Arayüz penceresinde parmak izi koruması çalışmaz: gürültüsü kullanıcının çizdiği ve dışa aktardığı resme karışıyordu. Sayfalarda sürer.
* Site izinleri önce reddeder, sonra sorar; "bu kez" izni yalnız bellektedir. Küçük pencere yalnız kendi
  komutlarını çağırabilir (`small_context`, `small_act`).
* İptal edilen gezinmenin isteği yine de yola çıkabilir: adresi durduran koruma gezinmeden **önce** karar verir. Önceki adresin geç gelen
  olayı yenisini değiştirmez.
* Dondurulmuş (uyuyan) sayfaya soru sorulamaz: yarım kalan yazı sayfa donmadan önce not edilir (`draft`).
* Açılır menünün düğmesi 300 ms yalnız **odak kaybıyla** kapanan menü için sağırdır; Esc'den veya seçimden sonraki tıklama hemen açar.
* Çizim ve PDF: karartma piksel düzeyinde kalıcıdır, dışa aktarılan dosyada altındaki yazı bulunmaz; kaydedilmemiş çizim sormadan kapanmaz.
* `React.lazy` + `Suspense` kullanılmaz: yedeği bir kez çizilince React asıl içeriği 300 ms bekletir (menü 410 ms, ilk açılış 666 ms idi).
  Sonradan yüklenen parça `part(() => import(...))` ile yazılır.
* Yeni profil tek satırlı çubukla açılır (48 px; altta 0 px, yan panel kapalı). 2.x'ten gelen kasa iki satırını ve durum çubuğunu korur
  (`v15_to_v16` bunları açıkça yazar); geçiş yalnız “Sade Lykia düzenini uygula” ile olur (Yenilikler kartı, Ayarlar > Sekmeler ve düzen, komut
  paleti). Adres alanı her genişlikte ortada kalır; çok sekmede sekmeler simgeye daralır. Pencere testleri iki satırda koşar (`TWO_ROWS`).
* Buzlu cam yalnız aynı webview'daki resmin üstünde kurulur (`kz-pane`, yeni sekme rafı ve araması). Ayrı pencere olan menüler, parola yazılan
  kart, yüksek karşıtlık, efektsiz kip ve “saydamlığı azalt” isteğinde yüzey opaktır.
* Kullanıcının gördüğü ad her yerde “KUZGUN Lykia”dır (`core_vault::lang::DISPLAY_NAME`); teknik sürüm yalnız Hakkında'dadır, ön sürüm ayrıca
  belirtilir. `productName` KUZGUN kalır: kurulum klasörü ve kaldırma kaydı ondan türer.
* Yeni sekmenin ortamı (kar, yağmur… on sahne, `features/atmosphere`) kapalı gelir ve kapalıyken kodu bile yüklenmez. Yalnız açık yeni sekmede,
  pencere öndeyken çizer; odak gidince, pilde, “hareketi azalt”ta tek durağan resimdir. Sekme şeridine ve adres alanına hiçbir şey düşmez:
  orası güvenilir alandır. Zamanlayıcı kurmaz; yavaş bilgisayarda kendisi küçülür.
* Güncellemenin tek durum kaynağı kabuktur (`updates/center.rs`); arayüz yüzde veya “güncel” uydurmaz. Kullanıcıya sürüm numarası değil tarih
  söylenir; numara Hakkında › Teknik ayrıntılar'dadır. Bildirim sürüm başına bir kezdir. “Kapatırken güncelle” yoktur: Windows kurulumu
  programı yeniden açar. Ayrıntı: `docs/updates/`.
* Alfa sürümleri hiçbir kanala düşmez; beta ve RC Beta kanalına, kararlı herkese gider (`scripts/release/`). Sıradan gönderim yalnız
  `verify.yml`'yi çalıştırır; o dosyaya sır veya yazma izni eklenmez (testi var).
* Sözlüğe yazan araç testte gerçek sözlüğe dokunmaz: `add-text.mjs` geçici kopyayla denenir (gerçek dosyaları çoğaltmıştı).
* Mica/Acrylic ve Three.js denendi ve ölçümle reddedildi (`docs/lykia/DENEYLER.md`).
* Kilitten, vazgeçmeden veya kasa değişiminden sonra biten iş ekrana ve kasaya yazmaz: başlamadan önce `holding()` / `vaultTurn()` alınır,
  bitince sorulur. Sonradan gelen cevap yalnız sorulduğu sayfaya aittir.
* Sayfanın kabuğa gönderdiği `kuzgun-cmd://` iletisi sayfanın kullanıcı hareketini harcar: orta tuşla açılan bağlantının arkada kalacağına
  kabuk karar verir (`take_middle`, bir kez, 2 sn); Ctrl’yi de kabuk okur.
* Açılmayan sayfanın adresinin yanında kilit işareti durmaz (`connectionHere`); taklit adreste farklı harf işaretlenir.
* Şifreli ad sunucularına ulaşılamazsa düz DNS’e geçilmez; Ayarlar › Ağ son sorgunun gerçek sonucunu söyler (`dpi_names`).
* Adres çubuğuna yazılan her adres motorun geri alma geçmişinde bir belge düğümü tutar (en çok 1000 adım). Sızıntı değildir.
* Sayfaların iki çizim kipi vardır (`drawing.rs`, Ayarlar › Performans). Varsayılan **Uyumluluk**’tur: görsel kip (“Window to Visual”) `ctfmon`’daki izi
  bitirir ama “odaktaki öğe” sorusuna sayfayı değil pencereyi verir; gerçek ekran okuyucuyla doğrulanmadan varsayılan yapılmaz. Seçim kasada değil
  `pages.drawing` dosyasındadır; motorun ortam değişkeni her açılışta yazılır **veya silinir**, çünkü yeniden başlatma eskisini devralır.
  `ctfmon` gibi sistem süreçlerine dokunulmaz (`docs/lykia/DENEYLER.md`).

### 3.0.1'de eklenenler (her biri gerçek bir hatadan veya bir kararından)

* Küçük oynatıcı (`page_scripts/tools.js` `player`, `store/slices/player.ts`) her cevabında ve `film` olayında sayfanın kendi adresini taşır:
  gezinmeden sonra eski belgenin geç cevabı yeni sayfada düğme bırakıyordu. `film` iletisi sayfanın kullanıcı hareketini harcar; hareket
  sıcakken bekletilir ve saniyede bir yeniden bakılır. Oynayan videosu küçük pencerede olan sekme uyutulmaz.
* Tehlikeli komut (`danger`) arama sonucunda kendiliğinden seçili gelmez (`firstChoice`); yakın yazım yalnız beş harften uzun sözcükte aranır.
* Beklenmeyen kapanma notu en çok 12 kayıttır, yalnız tür, saat ve sürüm tutar; adres, başlık ve yol yazılmaz. Kapatma işareti `crash_notes.off`'tur.
* Sessiz veya `/P` kurulum dil sormaz: hatırlanan dil, yoksa Windows'un dili kullanılır (`hooks.nsh`, `MUI_LANGDLL_DISPLAY`).
* Yayımlanan güncelleme `e2e/scripts/live-update.ps1` ile temiz Windows'ta NSIS, sessiz NSIS ve MSI için ayrı yürünür (`live-update.yml`).

### 3.0.2'de eklenenler (her biri gerçek bir hatadan veya bir kararından)

* Kullanım modu ayar değildir, dosyalardan okunur: kasanın şimdiki anahtarına ait bir `device.bin` varsa Standart, yoksa Korumalı. Şema değişmez.
  Korumalıya geçiş kasaya her zaman yeni anahtar verir (eski `device.bin` kopyaları işe yaramaz); her geçiş tek atomik adımdır. Var olan kasanın
  modu kendiliğinden değişmez; 3.0.1'deki "oturum" kilidi (`session.bin`) olduğu gibi sürer.
* Anahtar Windows DPAPI ile hesaba kilitlenir; parola sorulmaması bu Windows hesabını kullanan herkese kasayı açar ve arayüz bunu seçimden önce söyler.
  Taşınabilir kopyada Standart yoktur (testte `KUZGUN_E2E_STANDARD` açar). Başka hesapta parola, yoksa kurtarma kodu istenir; ikisi de yoksa kasa
  silinmez, `vault-kenarda-N` adıyla ayrılır.
* Parolasız kasayı 3.0.1 ve öncesi açamaz; geri dönüş önce Korumalıya geçmeyi ister.
* Misafir ayrı süreçtir (`--guest`, `guest/<32 hane>`): anahtarı diske yazılmaz, bütün sayfaları gizlidir, komutları `may_call` listesiyle sınırlıdır. Yeni
  bir komut sahibin verisine veya bilgisayara dokunuyorsa oraya eklenir. Windows hesabını ayırmaz ve arayüz bunu söyler.
* Süren indirmesi olan webview kapatılmaz, boşaltılıp gizlenir (`holding.rs`): kapatılırsa motor dosyayı yazar ama sonucu kimseye bildirmez. Gizli, geçici ve
  tünelli sayfanın indirmesi kilidi geçmez. Kilit seçimi kasa dışındadır (`downloads.lock`), çünkü kasa kilitliyken okunur.
* Windows bildirimi izlenen sayfanın, değerin veya araştırma konusunun adını taşımaz: Windows bildirimleri saklar.
* Pencere testleri tam ekran bir oyun açıkken koşulmaz: KUZGUN oyun moduna geçer, testler yanlış yere düşer, gerçek tuşlar oyuna gidebilir.

### 3.0.3'te eklenenler (her biri gerçek bir hatadan veya bir kararından)

* Yeni sekmede bir camın gölgesi komşu cama değmez (`--kz-cast`; aşağı + 1,5 × bulanıklık + yayılma < aradaki boşluk, testi var): değerse motor, üstteki değiştikçe
  o şeridi iki kez boyar.
* Sayfanın iletisi sayfanın **kendi yerinde** gezinme olarak gönderilmez: süren gezinmeyi iptal eder (YouTube'da adres kayboluyordu) ve kaydedilmemiş
  yazısı olan site "Siteden ayrılınsın mı?" diye sorar. İleti `target=_blank` ile yeni pencere ister; kabuk açmadan dinler (`Hooks.message`).
* Motor, gezinme başladıktan sonra sayfaya verilen betiği o gezinme bitene dek bekletir: sayfaya bir şey söylenecekse gezinmeden önce söylenir.
* Sayfa getirmeyen gezinmeden sonra adres çubuğu gerçek belgeye döner (`panes/leaving.rs`); yoksa aynı adresi yeniden vermek yalnız eski sayfayı yeniler.
* `last_words.rs` program ölürken çalışır: bellek ayırmaz, kilit almaz, yalnız hata kodu ile kitaplık adını yazar. Donma olayı 15 saniyede bir yinelenir:
  donma başına bir not yazılır. DevTools'a bağlı sayfanın donmasını motor bildirmez; donma sınaması bağlantıyı bırakarak koşar.
* Sayfa, resmi çekilirken gizlenmez: araç penceresi sayfayı iki kez örter (uygulama, sonra `Modal`); ikinci örtü ilk resmin bitmesini bekler (`freeze.ts`).
* YouTube `e2e/scripts/measure-youtube.mjs` ile, yanında başka iş yokken ölçülür.
* Yeni pencereyi yasaklayan sitede (CSP `sandbox`) ileti sayfanın kendi yerinde gider; sayfa terk edilirken bekletilir (`panes/create.rs`, `LATER`). Yalnız
  orada `beforeunload` dinlenir.
* Arayüz ölürse yeniden açılma sınırlıdır (`comeback.rs`: 2 dakikada 3); sonra Windows penceresiyle sorulur. Kendi motoru olan sekmenin (kapsayıcı, tünel)
  motoru ölürse sekme `gone` olur: canlı sayılmaz, yeniden yükleme webview'ı baştan kurar.
* Sessiz oynayan video da kullanımdır: sekmesi uyutulmaz (`float('look')`).
* Sekme kayma hareketi (FLIP) yerleşim yerleriyle ölçülür ve yalnız görünen, gerçekten yer değiştiren sekmede çalışır; yoksa her geçişte yüzlerce stil birikir.
* Kaydedilmemiş indirme, çizim veya PDF varken pencere bir kez sorarak kapanır (`closing.rs`, `holdWindow`); ikinci kapatma isteği her zaman kapatır.
* Sayfa boyutu site başına yalnız bellekte durur, kilitte ve Oturumu Temizle'de unutulur (`webview2/everyday.rs`). `SetZoomFactor` olay göndermez: kabuk yeni
  yüzdeyi kendisi söyler. Motorun arama çubuğu ayrı bir motor penceresidir; PrintWindow resminde görünmez.
* İndirilen dosya yalnız bakılan türdense açılır (`everyday::opens`); program, betik ve web sayfası klasöründe gösterilir. Yeni tür oraya eklenmeden açılmaz.
* Kaybolduğunu kullanıcının hiç bilemeyeceği ileti (`copied`) her seferinde cevap ister ve cevap gelene dek yinelenir (`SURE`, `leaving::hear`). Ödeme adresi
  bekçisi pano kilitliyken vazgeçmez, izlediği süre boyunca her değişimi geri alır; son sözü öbür program söylediyse “geri kondu” demez (`watch_copy`).
* Otomatik çizim kipi kalem olan bilgisayarda da Uyumluluk'ta kalır (`drawing::pen`); Optimize'ın kısıtlamaları seçildiği yerde tek tek yazar.
* Durumu yalnız renkle anlatan her yeni öğe `contrast.css` içinde de işaret alır: Windows yüksek karşıtlıkta sistem rengi olmayan her rengi siler.

### 3.1.0'da (Foundation Update) eklenenler (her biri gerçek bir hatadan veya bir kararından)

* Küçük oynatıcı motorun kendi penceresidir ve öyle kalır: ikinci pencerede açmak videoyu yeniden yükler ve iki kez çözer. Motor ona kendi AppUserModelID'sini
  verdiği için Windows onu ayrı program sayıyordu; `identity.rs` adını, simgesini, kimliğini, yerini ve “üstte kalsın”ı verir. Kanca yalnız kendi motorumuzun
  sürecine bağlanır (`SetWinEventHook`, zamanlayıcı yok).
* Süreç kimliği `com.kuzgun.browser`'dır: kısayollar ve bildirimler de bunu kullanır; değişirse sabitlenmiş simge ikiye bölünür. Taşınabilir kopya kimlik bildirmez.
* Sayfanın “sekmeye dön” iletisi (`/home`) tek başına sekme getirmez: kullanıcı az önce oynatıcının penceresine basmış olmalıdır (`pressed_just_now`).
* Amblem küçültülmez: 16, 20, 24 ve 32 px'in kendi çizimi vardır (`markFor`). Kuşa büyüteç veya rozet eklenmez, ad yazı tipiyle yazılmaz.
* Panelin kenarı sürüklenirken genişlik yalnız `--kz-drawer`'a yazılır, kasaya bırakınca kaydedilir. Kenar panelin içinde **en sondadır**: açılan panelde odak içeriğe gider.
* Ulaşılamayan sayfa ağ geri gelince (`online` olayı) bir kez kendiliğinden yenilenir; engellenen, taklit veya sertifikası bozuk sayfa yenilenmez.
* Varsayılan tema yalnız yeni kasada değişir; var olan kasa kendi temasını yazılı taşır.
* Geri dönüş “odakta mı” diye değil “görünüyor mu” diye sorar (`visibilityState`): arkada kalan sekme kendini odakta sanabilir ve düğme boşa basılmış olur.
  Oynatıcının çarpısı kayıtlı videoyu durdurur, canlı akışı durdurmaz: canlı akışta çarpı ile geri dönüş ayırt edilemez.
* Sertifika cevabı, motorun o anda gösterdiği adresi de taşır; başka kaynağınsa gösterilmez (sayfa henüz değişiyor olabilir).
* Pencerenin en küçük boyu `tauri.conf.json`'dadır ve başka yerde yazılmaz (`mini.rs` oradan okur). Yan panel sayfaya en az 240 px bırakır (`drawerWidth`).
* Pencere testleri sürerken `shared-ui` yeniden derlenmez: program arayüzden eski sayılır ve kalan dosyalar başarısız olur.
* Bir resmin yüklenmesi çizilmesi değildir: paylaşım resmi `decode()` ve iki kareden sonra alınır (`share-pictures.mjs`).
* `node e2e/scripts/review-sizes.mjs` altı dilde ve bütün boylarda taşma ile kesik yazı arar; `keeps-vault.mjs` kasayı eski sürüme götürüp getirir ve bütün alanları karşılaştırır.

### 3.2.0'da eklenenler (her biri gerçek bir hatadan veya bir kararından)

* Panoya yalnız `clipboard.rs` dokunur: tek iş parçacığı, sıra ve kendi penceresi. Pencere vermeden açılan panoya Windows aynı programın iki iş parçacığını birden
  alır; biri kapatınca öbürünün okuduğu bellek serbest kalır ve program çöker (0xc0000005). Gerçek pano testi yalnız ayrı pencere istasyonunda koşar.
* Menü penceresi kapanınca yok edilmez, boşaltılıp saklanır (`popup/kept.rs`). Sayfa boş kareyi gösterdiğini söylemeden saklanmaz; kilit, bellek darlığı ve
  cevap vermeyen sayfa pencereyi bitirir. Menüden gelen her cevap kendi seri numarasını taşır. Testte dinlenen pencere menü sayılmaz (`popup::resting`).
* Tauri eklentisi kendi betiğini bütün webview'lara, yani ziyaret edilen sitelere de koyar: bildirim eklentisi sitelerin `Notification`'ını değiştirmişti. Yalnız
  Windows tarafı `notices.rs` ile alınır; betik getiren yeni eklenti böyle sarılmadan eklenmez (`e2e/test/tools.e2e.mjs` bakar).
* Siteye söylenen marka ve sürüm listesi motorun kendi listesidir (`webview2/brands.rs`); başka tarayıcının adı veya uydurma sürüm yazılmaz.
* Kilit ve panik düğmesi panoyu ana iş parçacığında beklemez (`wipe_apart`); yalnız çıkış bekler.
* Atlanan YouTube reklamı bir kez, sonundan 0,1 sn öncesine alınır: her atlama yeni bir olay doğurur (eski betik saniyede on binlerce kez atlıyordu), tam sona alınan
  reklamın bittiğini ise YouTube on saniye geç görüyordu. Atlamadan sonraki bekleyiş ve “Atla” kartı YouTube'undur; betiğin basışını kabul etmez, aşılmaya çalışılmaz.
* Kurulum kendi üstüne kurulunca “önceki sahip” olarak kendi sınıfını yedekler; kaldırma bunu geri verirken ölü bağ bırakıyordu (`hooks.nsh`, `KzGiveBack`).
  Kurulum ikizi kendi uzantısını ve sınıfını kullanır (`.kuzgun-vault-testi`); gerçek adlarla kaldırılan ikiz, gerçek KUZGUN'un kaydını siler (`installed.mjs` bakar).
* Birlikte gelen her şey birlikte biter (`kz-fade`, `kz-tab`, `kz-pop`: `--kz-enter`): pencere 160, sekmesi 180 ms sürünce motor kırk açılışın birinde pencerenin
  üst çeyreğini hiç çizmiyordu (üst çubuk boş, amblem yarım). Kontrast ve ad denetimi bunu görmez; ekranların resmine gözle bakılır.
* Arayüz sürecinin belleği sızıntıyla değil çöple büyüyordu: motorun DOM yığını bir bellek sayfasını ancak bütünüyle boşalınca geri verir, tepe ne kadar yüksekse o
  kadarı elde kalır. Artış aranırken önce **işlem başına çöp** ölçülür. Renk ve gölge geçişini (`transition`) sayfa kendi çizer; o sürerken kayan her sekme her karede
  yeniden biçimlenir. Sekme şeridine ve adres alanına böyle geçiş konmaz (`zz-feel.e2e.mjs` bakar).
* Bir öğede aynı anda tek kayma olur: ikincisi başlamadan eskisi iptal edilir, yoksa motor ikisini de ekran kartına vermez (`flip.ts`). Şeridin yeri ve sığıp
  sığmadığı yerleşimden okunur (`showIn`, `rowLength`); `scrollIntoView` ve `scrollWidth` kaymakta olan resmi sayar ve şeridi her karede geri kırptırır.

### 3.2.1'de eklenenler (her biri gerçek bir hatadan veya bir kararından)

* Kaydırılan her kutu konumludur (`index.css`, `:where(.overflow-*-auto)`) ve `#root` kırpar (`overflow: clip`): konumsuz kutudaki gizli (`sr-only`) radyo düğmesi pencereye
  ait sayılıyor, ona odak verilince motor bütün kabuğu 832 px kaydırıyordu; üst çubuk ve sekmeler yok oluyordu (`zz-stands.e2e.mjs`).
* YouTube reklamı sona sarılmaz, "Atla"ya basılmaz, üstü örtülmez: sarılan reklamdan sonra YouTube filmi 3 – 7,4 saniye tutuyordu. Betik yalnız kutuları gizler ve video
  reklamının sesini reklam başına bir kez kısar; sayfaya hiç dokunulmamışsa (`userActivation`) sesi de kısmaz, yoksa oynatma durabilir.
* Sesin tek kaynağı `tab.playing`'dir (`store/sound.ts`). Motorun "sessiz" sözü son değildir: 0,3 saniye beklenir, sonra sayfaya sorulur (duran video hemen biter,
  oynayan 6, bilinmeyen 1,5 saniye daha sürer; sessiz sahnede saniyede bir yeniden sorulur, çünkü orada durdurulanı motor söylemez). Ses kapsülde yazmaz; açık sekmenin araç düğmesi nota, başka sekmenin sesi hoparlör gösterir ve gizli sekmenin adını söylemez.
* Sekmenin sesi kapatma ve kapatma düğmeleri `kz-tab-key`'dir (24 × 24, yan yana); yuvadan büyük düğme öbürünün üstüne biniyordu. Şeridin genişlikleri `serit` resimleriyle
  1 – 100 sekmede denendi; açık sekme adı okunacak kadar geniş kalır (148 / 140 px).
* Menü penceresi farenin mi klavyenin mi açtığını bilemez: ana pencere söyler (`lib/hand.ts`, `quiet`); yoksa her fare açılışında ilk satır halkayla gelir.
* Yeni sekmenin sahnesi yavaş bilgisayarda durduysa geri bakılınca yeniden denenir (`show.ts`, `look`).
* Arama sayfası (`search_cockpit.js`) sınıf adına değil yapıya bakar: Google'ın kendi kategori satırı, başka türlere bağlantı verdiği için tanınır ve gizlenir. Sorgunun
  Google'a gittiği açıkça yazar.
* Küçük oynatıcının çarpısında motor “durdu” ve “ayrıldı” olaylarını iki sırayla da gönderir (temiz Windows'ta 64 koşuda 12 kez ters): `tools.js` ayrılmadan hemen önceki duruşu
  da sayar, yoksa videoyu hemen yeniden başlatan sayfada çarpı “sekmeye dön” sanılır (`wayBack.test.ts`).
* `review-windows.mjs` iki temada aynı anda koşunca odağı yalnız biri alır: odak halkası gibi şeyler tek koşuda bakılır.

## 3. Tasarım sistemi — "Lykia"

| Rol | Değer |
|---|---|
| Paletler | on iki tema, yalnız `shared-ui/src/lib/themes.ts`; yeni kasada açık Porselen, koyu Gece yarısı (Telek'in Porselen/Çivit ve Gece/İris çiftleri), kip sistemi izler |
| İlk kare | `index.css` varsayılan çiftin kopyasıdır (testi var); seçim kasa dışında `theme.mode` ve `theme.look` dosyalarındadır |
| Vurgu | tek renk; temanınki veya kullanıcınınki, okunur hale getirilerek |
| Yarıçap, hareket, yoğunluk | `--kz-r-*`, `--kz-pace`/`--kz-*`, `--kz-control/row/setting` belirteçleri |
| Yazı | Windows'un kendi yazı tipi (Segoe UI Variable, Cascadia Mono); paketten veya uzaktan yazı tipi yüklenmez |
| Marka | Telek 09: `brand/telek-09` onaylı dosyalardır ve değiştirilmez; `features/brand/paths.ts` kopyasıdır (testi var), simge ve kurulum resimleri `scripts/brand.mjs` ile üretilir; görünen ad “KUZGUN Lykia”, söz “Alan senin.” |
| Duvar kâğıtları | `shared-ui/src/assets/wallpapers` içindeki kendi çizimlerimiz; kullanıcının resmi kasada şifreli durur |

Neon ışın, WebGL arka plan, boşta süren animasyon, kesik köşe ve emoji ikon **yoktur** (yükleme iskeletinin
parıltısı yalnız bir şey yüklenirken çalışır). Renkler
bileşenlerde ham hex yerine tema değişkenleriyle kullanılır. Erişilebilirlik: 4.5:1 kontrast,
görünür odak, ikon düğmelerinde `aria-label`, `prefers-reduced-motion`.

Biçim dili (`surfaces.css`):
* **Çerçeve, plaka, kuyu:** pencere çerçevesi en koyu katmandır; açık sekme ile araç çubuğu tek plakadır (`--plate`), adres
  alanı plakanın içindeki kuyudur. Açık sekme çizgiyle değil plakayla belli olur; gizli sekme plakayı boyar (`data-private`).
* **Tüy rengi:** siteler uzaktan simge indirmeden `Monogram` ile tanınır; renk site adından hesaplanır, kendi sayfalarımız
  simge alır. Bu renkler anlam taşımaz; durum yalnız vurgu, uyarı ve tehlike renkleriyle anlatılır.
* **Tepsi:** gruplar kenarlıklı kart değil sessiz zemindir (`kz-tray`); satır ayracı bir pikseldir.
* Etiketler cümle düzenindedir; CSS `uppercase` ve tam büyük harfli metin kullanılmaz. Eş aralıklı yazı yalnız kod, özet
  değeri ve kısayoldadır.
* Hareketin süreleri `index.css`te bir kez yazılır: basma 110, sekme 180, panel 220, kapanış 160 ms; bir sahne geçişi 350 ms'yi aşmaz. Betikten yürüyen hareket hızını, mesafesini ve esnemesini `motionNow`dan (`lib/moves.ts`) alır.
* Gizli sekme Leylak'tır (`--kz-private`); tehlike kırmızısı (`--kz-ghost`) yalnız silme, panik ve uyarıdadır.
* Araç çubuğunda her gün kullanılanlar durur; Bölünmüş görünüm, Oyun Modu ve Tema Stüdyosu Diğer menüsündedir.
* Hareket kısadır ve yalnız bir eyleme yanıttır; yedi profili vardır (Sistem, Sakin, Dengeli, Canlı, Hızlı, Özel, Kapalı), yalnız elle bırakılan öğe esneyebilir, sistemin "hareketi azalt" isteği her zaman önceliklidir. Koyu/açık geçişi `startViewTransition` ile bir kez erir.
* Soluk yazı, çerçeve ve tuş etiketi zemininde de 4,5:1 okunur (`washesOf`, `frameOf`; testi var). Dokunulan öğe en az 24 × 24 pikseldir.
* Görünüm değişince `node e2e/scripts/review-windows.mjs <dark|light>` koşar: 71 ekranın resmini alır, kontrastı (imleç altındakini de), adları ve hedef boylarını denetler.

## 4. Doğrulama

```bash
cargo test --workspace                     # Rust birim testleri
cargo clippy --workspace --all-targets
cd shared-ui && npm run typecheck && npm test
cd e2e && npm run all                      # gerçek WebView2 penceresi (bazı testler internet ister)
node --test "website/test/*.test.mjs" "scripts/test/*.test.mjs"
node scripts/audit.mjs                     # her commit öncesi
```

Yayın paketi: `desktop-client` içinde `npm run build` (NSIS + MSI), ardından `npm run portable`.
Yayımlama: `node scripts/release.mjs <patch|minor|major|alpha|beta|rc|stable>` planı gösterir, `--go` yazar ve etiketler, `--push` gönderir
(`docs/updates/RELEASE_GUIDE.md`); `-` içeren sürüm
(`2.1.0-beta.1`) ön sürümdür (MSI'sız) ve Beta kanalı `beta` adlı sürümdeki `latest.json`'ı okur
(gerekli GitHub gizli değişkenleri iş akışının başında yazılıdır). `README.md`'deki doğrudan indirme
bağlantıları sürüm numarası içerir; her sürümde güncellenir.
Site `wrangler.jsonc` ile Cloudflare Workers'ta statik varlık olarak yayımlanır
(<https://kuzgun.itsemreyldz.workers.dev>); yayımlanmayacak dosyalar `website/.assetsignore`'dadır.
İmza anahtarları depoya asla girmez ve çıktıya yazdırılmaz.

**Otomatik yapay zekâ atfı yoktur** (sahibinin kalıcı kuralı; KUZGUN, Foundation, Telek Motion ve sonraki projeler): commit mesajı, PR açıklaması, README, sürüm
notu, kod yorumu, belge, arayüz, kurulum paketi ve dağıtım dosyası, bir aracın kendiliğinden eklediği imza veya katkı satırı taşımaz. `scripts/audit.mjs` dosyaları ve
commit mesajlarını tarar; sürüm komutu ve `verify.yml` onu koşar. Lisans bildirimleri, gerçek insan katkıları ve üçüncü taraf telif hakları korunur; yayımlanmış geçmiş
bunun için yeniden yazılmaz.

`PRIVACY.md` / `TERMS.md` değişince `docs/legal/` içindeki İngilizce çevirisi de değişir ve `node website/tools/build.mjs` çalışır. Sitenin kaynağı
`website/tools/`’dur; indirme bölümü yalnız yayımlanmış sürümden yazılır (`pin-release.mjs`). Yeni bir ağ
bağlantısı eklenirse `PRIVACY.md`'deki tabloya yazılır.
