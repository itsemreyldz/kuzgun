# CLAUDE.md — KUZGUN OS (Sıfır İz Masaüstü Tarayıcı)

KUZGUN (`com.kuzgun.browser`) yerel-öncelikli, uçtan uca şifreli, sunucusuz bir tarayıcıdır.
Slogan: *"İz Bırakma. Görünmez Kal."* / *"Zero Trace. Pure Speed."*

## 1. Değişmez ilkeler

1. **Sıfır sunucu.** Backend, bulut API'si veya veritabanı kurulmaz. Güncelleme ve filtre listesi,
   GitHub Releases üzerindeki imzalı statik dosyalardan gelir.
2. **Sıfır telemetri.** Uygulama kendisi hakkında hiçbir yere veri göndermez.
3. **Sıfır arka plan yükü.** Boşta zamanlayıcı/döngü yok (olay tabanlı çalış), ağır UI parçaları
   `React.lazy` ile yüklenir, kapalı özellik hiç çalışmaz.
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
`report` (kişisel veri çıkarılan hata raporu), `shares` (Shamir parçalarıyla parola kurtarma), `launcher` (hızlı çubuğun kasa araması), `rollback` (önceki sürüme
dönerken kasayı o sürümün okuyabileceği hale getirme), `keymap` (kısayol ve tek tuş atama kuralları;
arayüz eşi `shared-ui/src/lib/shortcuts.ts`).

Kasa şeması değişince Android ve iOS modelleri de güncellenir; yoksa mobilde kaydetmek yeni ayarları siler.

### Masaüstü kabuğu
* Her sekmenin sitesi **native child webview**'dır (`panes.rs`); HTML'in **üstüne** çizilir. İçerik
  alanını kaplayan her arayüz parçası `usePaneSuspend` ile sayfaları gizlemek zorundadır (`Modal` bunu
  kendisi yapar). Yan panel (`Drawer`) istisnadır: sayfayı gizlemez, sayfa alanı daralır.
* Sayfalara IPC verilmez. Sayfa → kabuk mesajı yalnızca pane'e özel gizli `kuzgun-cmd://` gezinmesidir.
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
`shares.rs` (kurtarma parçası komutları), `health.rs` (süreç ölçümü, arka plan işini durdurma, hata raporu), `popup.rs` (menü ve komut paleti pencereleri), `autolock.rs` (otomatik kasa kilidi, `session.bin`), `appearance.rs` (tema kipi işareti), `tint.rs` (site rengi), `mesh/dropbox.rs` (KUZGUN Drop gelen kutusu).
* Sayfa betikleri webview oluşturulurken sabitlenir: ayar değişikliği yeni açılan sayfalarda geçerlidir.

### Bozulmaması gerekenler (her biri gerçek bir hatadan)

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
* Eklentiler açıkken arayüz **ayrı bir profil klasöründe** çalışır. msedgedriver tüm webview'ları tek
  klasöre zorladığı için eklenti testleri WebDriver'sız kopyada (`e2e/test/standalone.mjs`) koşar.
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
* Ekran kaydı sürerken durum çubuğu ayarla gizlenmiş olsa da görünür; kilitleme ve gizli oturum kaydı atar.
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
* Aynı anda iki pencere testi koşusu çalışmaz: ikisi de `e2e/run` klasörünü kullanır ve birbirini bozar.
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

## 3. Tasarım sistemi — "Executive Dark Pro"

| Rol | Değer |
|---|---|
| Zemin / yüzey | `#09090B` / `#0D0E12` |
| Sınır | `1px solid rgba(255,255,255,0.08)` |
| Vurgu (tek renk, kullanıcı değiştirebilir) | `#10B981` (alternatif `#38BDF8`) |
| Panik / yıkıcı eylem | `#E11D48`, uyarı `#F59E0B` |
| Yazı | Inter Variable, JetBrains Mono Variable (paket içinde, uzaktan font yok) |

Neon ışın, WebGL arka plan, boşta süren animasyon, kesik köşe ve emoji ikon **yoktur** (yükleme iskeletinin
parıltısı yalnız bir şey yüklenirken çalışır). Renkler
bileşenlerde ham hex yerine tema değişkenleriyle kullanılır. Erişilebilirlik: 4.5:1 kontrast,
görünür odak, ikon düğmelerinde `aria-label`, `prefers-reduced-motion`.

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
Yayımlama: sürümü `tauri.conf.json` ve `Cargo.toml`'da artır, main'e `v<sürüm>` etiketi at; `-` içeren sürüm
(`2.1.0-beta.1`) ön sürümdür (MSI'sız) ve Beta kanalı `beta` adlı sürümdeki `latest.json`'ı okur
(gerekli GitHub gizli değişkenleri iş akışının başında yazılıdır). `README.md`'deki doğrudan indirme
bağlantıları sürüm numarası içerir; her sürümde güncellenir.
Site `wrangler.jsonc` ile Cloudflare Workers'ta statik varlık olarak yayımlanır
(<https://kuzgun.itsemreyldz.workers.dev>); yayımlanmayacak dosyalar `website/.assetsignore`'dadır.
İmza anahtarları depoya asla girmez ve çıktıya yazdırılmaz.

`PRIVACY.md` / `TERMS.md` değişince `node website/tools/build-legal.mjs` çalıştır. Yeni bir ağ
bağlantısı eklenirse `PRIVACY.md`'deki tabloya yazılır.
