# Gizlilik Politikası — KUZGUN

Son güncelleme: 25 Aralık 2026

## Kısaca

KUZGUN'un sunucusu yoktur. Uygulama telemetri, kullanım istatistiği, çökme raporu, reklam
kimliği veya benzeri hiçbir veriyi geliştiricilerine ya da üçüncü bir kişiye göndermez. Hesap
açılmaz.

Bir tarayıcı yine de ağa bağlanır. Aşağıda KUZGUN'un **kendi kurduğu veya sizin adınıza
yönlendirdiği** bağlantıların tamamı yazılıdır.

## Cihazınızda saklananlar

| Veri | Nerede | Koruma |
|---|---|---|
| Yer imleri (notları ve kart kapaklarıyla), geçmiş, oturum, ertelenen sekmeler, Hızlı Dok listesi, ana sayfaya sabitlediğiniz siteler ve haber akışı adresleri, günlük engelleme sayıları, ayarlar, site istisnaları, kapanışta silinecek ve engellediğiniz adres listeleri, takma e-posta için verdiğiniz adres, siteler için yazdığınız CSS ve JavaScript, çalışma tuvali panoları (notlar, alıntılar, tablolar, adresler), kaydettiğiniz iş akışları, araştırma konuları ve son 30 raporu, yerleşik eklentilerin kayıtları (ürün fiyatları, kaynakça, bilgi kartları, odakta kapatılan siteler, okunan akış adresleri, portföyünüz, tünel adresleri), mağazadan veya dosyadan yüklediğiniz araç ve temalar, donanım profili tohumu | Kasa dosyası | XChaCha20-Poly1305. Korumalı kullanımda anahtar, ana parolanızdan Argon2id ile üretilir; ana parola kurtarılamaz. Standart kullanımda aşağıdaki satır geçerlidir. |
| Standart kullanımı seçerseniz kasanın anahtarı (`device.bin`) | Kasa klasörü | Windows’un veri korumasıyla (DPAPI) Windows hesabınıza kilitlidir. Bu hesabı kullanabilen herkes ve hesabınızda çalışan her program kasayı açabilir. Korumalı kullanıma geçince silinir ve kasa yeni bir anahtar alır. |
| Kurtarma kodu oluşturursanız kasa anahtarının ikinci kopyası (`device-code.bin`) | Kasa klasörü | Kodla şifreli. Kod saklanmaz, yalnız oluştururken gösterilir. Yeni kod oluşturunca veya Korumalı kullanıma geçince eskisi geçersiz olur. |
| Misafir oturumunun geçici verileri | Uygulama veri klasöründe oturum başına ayrı klasör (`guest`) | Sahibinin kasasını açmaz. Sayfalar gizli açılır; klasör oturum bitince, yarıda kaldıysa KUZGUN’un sonraki açılışında silinir. Misafirin kaydettiği dosyalar kalır. |
| Kaydettiğiniz parolalar, kullanıcı adları, doğrulama anahtarları, şifreli notlar, ödeme kartları (güvenlik kodu saklanmaz), KUZGUN’da oluşturduğunuz passkey’ler ve kanıt dosyalarını imzalayan anahtar | Kasa dosyası | Aynı şifreleme. Kasa kilitliyken okunamaz. |
| Kurarsanız ikinci (yanıltma) parolanın kasası | Ayrı bir kasa klasörü | Aynı şifreleme. Diski inceleyen biri ikinci bir kasa olduğunu görebilir. |
| Dışa aktardığınız `.kuzgun-sync` dosyası | Seçtiğiniz yer | Tek seferlik kodla XChaCha20-Poly1305. Dosyayı KUZGUN silmez. |
| Site tercihleriniz (gizlediğiniz öğeler, yazı boyutu, video hızı) ve son baktığınız en çok 60 sayfanın paragraf parmak izleri | Kasa dosyası | Aynı şifreleme. Parmak izleri metnin kendisi değildir; geçmişi silince onlar da silinir. |
| Yüklediğiniz eklentiler ve onların depoladıkları | Uygulama veri klasörü ve WebView2 profili | Windows kullanıcı hesabınız. Kasa ile **şifrelenmez**. |
| Çerezler, site verileri, önbellek | WebView2 profil klasörü | Windows kullanıcı hesabınız. Kasa ile **şifrelenmez**. "Oturumu Temizle" siler. |
| Açarsanız yerel hafıza: gizli sekme, parola alanı ve arama sonucu sayfaları dışında okuduğunuz sayfaların ve PDF’lerin yazısı (en çok 3000 sayfa). Varsayılan olarak kapalıdır | Kasa klasöründe sayfa başına bir şifreli dosya | Anahtar kasada durur; arama dizini yalnız bellekte kurulur. Geçmişten silinen sayfa hafızadan da silinir. |
| Belge kasasına eklediğiniz dosyalar ve çantaya kaydettiğiniz sayfalar | Kasa klasöründe ayrı şifreli dosyalar | Her dosyanın kendi anahtarı vardır ve anahtar kasada durur. |
| Açarsanız parmak iziyle açma kaydı | Kasa klasörü (iPhone’da Anahtar Zinciri) | Ana parolanız, Windows Hello anahtarıyla şifreli; KUZGUN açmadan önce parmak izinizi ister, PIN yetmez. Parmak izi okuyucusu olmayan bilgisayarda ilk parola girişinde silinir. Bu şart KUZGUN’un içindedir: Windows PIN’inizi bilip hesabınızda kendi programını çalıştıran biri anahtarı kullanabilir. Ayarlardan kapatınca silinir. |
| Parola kurtarma parçaları kurarsanız: ana parolanız, parçaların oluşturduğu anahtarla şifreli (`recovery-shares.bin`) | Kasa klasörü | Yeterli sayıda parça olmadan açılamaz. Parçalar saklanmaz; yalnız oluştururken gösterilir. Parola değişince veya "geçersiz kıl" deyince silinir. |
| Kasanın son 5 sağlam anlık görüntüsü (`backups/`; en sık 12 saatte bir) | Kasa klasörü | Kasa gibi şifreli. İki kasa kopyası da okunamazsa en yenisinden açılır. Geçmişi veya oturumu temizleyince ve parola değişince eskileri silinir. Sildiğiniz yer imi, parola veya not eski görüntülerde bir süre durabilir. |
| Program, motor veya bir sayfa beklenmedik biçimde durursa kısa bir not (`crash.txt`: saat, sürüm, duran parça, nedeni, hata kodu ve kitaplığın adı ya da koddaki yeri; en çok 12 not). Program aniden dururken yazdığı tek satır (`last-words.txt`) sonraki açılışta bu nota çevrilip silinir | Veri klasörü | Sayfa adı ve adresi yazılmaz. Yarıda kesilen bir çalışmadan sonra Windows’un kendi günlüğüne bir kez bakılır ve yalnız KUZGUN’un bu kopyasını anan kayıt okunur. Notlar yalnız sizin aldığınız hata raporuna eklenir. Sistem Durumu’nda silinir ve kapatılır. |
| Sistem Durumu’ndan kaydettiğiniz hata raporu (sürüm, sistem, ayar anahtarları, temizlenmiş hata satırları) | Seçtiğiniz yer | Düz metin; kaydetmeden önce tamamını görürsünüz. Adres, yol, e-posta ve tırnak içi metin çıkarılır. KUZGUN göndermez. |
| "Önceki sürüme dön" dediğinizde kasanın o andaki hali (`vault_before_rollback.bin`) | Kasa klasörü | Kasa gibi şifreli. Geçmişi temizleyince ve parola değişince silinir. |
| Aldığınız `.kuzgun-vault` dosyası veya resim paketi | Seçtiğiniz yer | Paket parolasıyla şifreli. Dosya geçmişi, açık sekmeleri, belgeleri ve yerel hafızayı da taşır. KUZGUN silmez. |
| Takip ettiğiniz değerler değiştiğinde yazılan satırlar | Uygulama veri klasörü (`watch-events.jsonl`) | **Şifrelenmez**: kendi araçlarınız okuyabilsin diye. Takip adı, adres ve değer içerir. |
| İş, Kişisel ve Alışveriş konteynerlerinin ve geçici sekmelerin çerez ve site verileri | Uygulama veri klasöründe konteyner başına ayrı profil | Windows kullanıcı hesabınız. Kasa ile **şifrelenmez**. "Oturumu Temizle" siler; geçici sekmeninki sekme kapanınca silinir. |
| Tanımlarsanız USB anahtarının birim seri numarası ve adı | Uygulama veri klasörü (`usbkey.json`) | **Şifrelenmez**: kasa kilitliyken de tanınması gerekir. Anahtarı kaldırınca silinir. Belleğe hiçbir şey yazılmaz. |
| Seçtiğiniz arayüz dili | Uygulama veri klasörü (`language.txt`) | **Şifrelenmez**: kilit ekranı da o dilde açılsın diye. Yalnız dil kodunu içerir. |
| Tünelli sekmelerin çerez ve site verileri | Uygulama veri klasöründe vekil başına ayrı, geçici profil | Windows kullanıcı hesabınız. Kasa ile **şifrelenmez**. KUZGUN’un sonraki açılışında ve "Oturumu Temizle" ile silinir. |
| Kaydetmediğiniz indirmeler | Oturum önbelleği | **Şifrelenmez**. Oturum temizlenince silinir. Kasa kilitlenince normal sekmelerin indirmeleri, siz değiştirmedikçe sürer; kilit ekranında adları görünmez. Gizli sekmelerinki iptal edilir. |
| Kasa kilitlendiğinde indirmelere ne olacağı | Uygulama veri klasörü (`downloads.lock`) | **Şifrelenmez**: yalnız "duraklat" veya "iptal et" seçimini içerir. |
| Küçük oynatıcının yeri ve boyutu, üstte kalıp kalmayacağı | Uygulama veri klasörü (`player.place`) | **Şifrelenmez**: yalnız pencerenin dört kenarını ve bir seçimi içerir, izlenen videoya dair bir şey yazılmaz. |
| İndirip "Kaydet" dediğiniz dosyalar | Seçtiğiniz yer | KUZGUN artık yönetmez. |
| Stüdyoda kaydettikleriniz: PDF kopyaları, CSV ve JSON tabloları, ekran kayıtları, kanıt dosyaları | Seçtiğiniz yer | **Şifrelenmez**. Kanıt dosyasında sayfanın kendisi ve görüntüsü bulunur. Kaydedilmeyen ekran kaydı yalnız bellektedir; kasa kilitlenince atılır. |
| Model merkezinden indirdiğiniz modeller ve onları çalıştıran program | Uygulama veri klasörü (`models`, `engine`) | **Şifrelenmez**: herkese açık dosyalardır, kişisel veri içermez. Model merkezinden silinir. |
| Güncel engelleme listesi | Uygulama veri klasörü | İmzası doğrulanmış genel liste; kişisel veri içermez. |

## Ağ bağlantıları

| Ne zaman | Kime | Karşı taraf ne görür | Nasıl kapatılır |
|---|---|---|---|
| Bir siteyi açtığınızda | O site ve yüklediği kaynaklar | IP adresiniz, tarayıcı bilgisi, istediğiniz sayfa | Kalkan bilinen izleyicileri engeller |
| Bir siteye Kalkan kartından konum izni verdiğinizde (en çok seçtiğiniz süre boyunca) | O site; konumu Windows'un konum hizmeti bulur | Bulunduğunuz yer. Windows, konumu bulmak için kendi hizmetine bağlanabilir | İzin vermeyin veya geri alın; izinler hep kapalı gelir ve kasa kilitlenince biter |
| Adres çubuğundan arama yaptığınızda | Google (KUZGUN Arama açıkken) veya DuckDuckGo (kapalıyken) | Arama sorgunuz ve IP adresiniz | Ayarlar → KUZGUN Arama |
| Adres yazarken (gizli sekmede asla) | DNS çözücünüz | Yazdığınız alan adı | Ayarlar → Hızlı ön-bağlantı |
| Adres çubuğunda döviz çevirmeye izin verdiyseniz ve bir döviz sorusu yazdığınızda (örn. "450 USD kaç TL") | T.C. Merkez Bankası (`tcmb.gov.tr`, herkese açık günlük kur dosyası; Windows eksik ara sertifikayı yayımcısı DigiCert'ten alabilir) | IP adresiniz ve istek bilgisi; yazdığınız tutar gönderilmez | Döviz sorusu yazmayın |
| Bir bağlantının ön izlemesini istediğinizde (Alt ile; "Beklerken de ön izle" açıksa imleci tutunca) | Bağlantının gittiği site (yalnız güvenli bağlantılar veya bulunduğunuz site) | IP adresiniz ve istenen sayfa; çerez gönderilmez | Ayarlar → Bağlantı ön izlemesi |
| Yerel yardımcıyı kullandığınızda (özet, soru, çeviri, sözlük, altyazı, sesli komut) | Sizin çalıştırdığınız model veya ses tanıma sunucusu; yalnız bu bilgisayarda ya da kendi ağınızda olabilir | İlgili sayfa metni, sorunuz, seçtiğiniz dosya veya ses kaydı; yerel hafızada gömme modeli seçtiyseniz saklanan sayfaların metni ve arama sorunuz; sayfa ajanı ve iş akışlarında göreviniz, açık sekmelerin başlık ve adresleri, okunan sayfa metni, tablolar, düğme ve kutu adları; gece araştırmacısında sorunuz ve kaynaklardan okunan metin; ekrandan okurken "Yerel modele sor" dediğinizde seçtiğiniz görüntü parçası | Özellikleri kullanmayın; ses sunucusu adresi veya gömme modeli boşsa o özellik kapalıdır |
| Stüdyonun API bölümünde "Gönder" dediğinizde | Yazdığınız adres | IP adresiniz ve yazdığınız yöntem, başlıklar, gövde; çerez gönderilmez, yönlendirme izlenmez | Kullanmayın |
| Yerel hafıza açıkken web’deki bir PDF’i açtığınızda | PDF’in bulunduğu site | IP adresiniz ve aynı dosyanın bir kez daha istenmesi (metnini okumak için); çerez gönderilmez | Yerel hafızayı kapatın |
| İndirme panelinde "Bağlantıdan indir" veya "Parçalı indir" dediğinizde | Dosyanın bulunduğu site; aynı dosya için en çok 4 bağlantı (çerez ve sayfa adresi gönderilmez) | IP adresiniz ve istenen dosya | Kullanmayın |
| Medya panelinden dosya kaydettiğinizde (oynatılan medya veya sayfadaki görsel ve sesler) | Dosyaların bulunduğu site (kayıtlı oturum çerezleriniz gönderilmez) | IP adresiniz, istenen dosya ve bulunduğunuz sitenin adresi (dosya aynı sitedeyse sayfanın adresi) | Kaydetmeyin |
| Bir değeri takibe aldığınızda (seçtiğiniz sıklıkta, yalnız KUZGUN açık ve kasa kilitsizken) | Takip ettiğiniz sayfanın sitesi | IP adresiniz ve istenen sayfa; çerez gönderilmez | Takibi silin |
| Takibe kendi otomasyon adresinizi yazdıysanız | Yalnız bu bilgisayar veya yerel ağınızdaki o adres | Takip adı, sayfa adresi, eski ve yeni değer | Adresi boş bırakın |
| Gece araştırmacısında açık bir konu varken (günde bir, bilgisayar 10 dakika boştayken; yalnız KUZGUN açık, kasa kilitsiz ve model sunucunuz çalışırken) veya "Şimdi araştır" dediğinizde | Konuya yazdığınız kaynak adreslerinin siteleri | IP adresiniz ve istenen sayfa; çerez gönderilmez | Konuyu kapatın veya silin |
| Ana sayfada "Haberleri getir" dediğinizde veya akış eklerken | Eklediğiniz haber akışının sitesi | IP adresiniz ve istenen akış dosyası; çerez gönderilmez | Akışı kaldırın veya düğmeye basmayın |
| "Telefon köprüsü"nde bir dosya veya metin hazırladığınızda | Yerel ağınızda QR adresini açan cihaz | Seçtiğiniz dosya veya metin, **şifresiz** (HTTP). Rastgele adresli tek indirmedir ve en çok 5 dakika açıktır | Paneli kapatın |
| "Sayfayı Özetle" dediğinizde | Açık sayfanın sitesi | Açık sayfa ekranda olduğu gibi okunur; video sayfasında altyazı dosyası siteden istenir. Uyuyan sekmede sayfa yeniden istenir. Özet cihazda çıkarılır | Kullanmayın |
| Açılıştan kısa süre sonra ve yaklaşık 6 saatte bir (bağlantı kurulamazsa daha erken yeniden) | GitHub (sürüm ve filtre listesi; Beta kanalını seçtiyseniz önce beta sürüm dosyası; "Arka planda indir" açıksa yeni sürümün kurulum paketi) | IP adresiniz ve istenen dosya | Ayarlar → Yazılım güncelleme → Kendiliğinden denetle |
| "Önceki sürüme dön"ü onayladığınızda | GitHub (o sürümün imzalı kurulum dosyası) | IP adresiniz ve istenen dosya | Kullanmayın |
| Ağ optimizasyonunu açtığınızda | Cloudflare (1.1.1.1), yanıt vermezse Google (8.8.8.8) | Gezdiğiniz alan adları (şifreli DNS sorgusu) | Varsayılan olarak kapalıdır |
| "Eşleştirme kodu oluştur" dediğinizde (en çok 5 dakika) | Aynı yerel ağdaki cihazlar | Bu bilgisayarın bir bağlantı noktasını dinlediği; veri yalnız kodu bilen cihaza, şifreli gider | İptal edin veya paneli kapatın |
| Eşleştirme kodu açıkken | Yerel ağınızdaki herkes (mDNS duyurusu) | Rastgele bir KUZGUN adı, yerel IP adresiniz ve kapı numarası; bilgisayar adınız gönderilmez | Paneli kapatın |
| "Yakındaki cihazları bul" dediğinizde | Yerel ağınız (mDNS araması) | KUZGUN eşitlemesi arandığı | Kullanmayın |
| "Bağlan ve eşitle" dediğinizde | Girdiğiniz yerel ağ adresi | IP adresiniz ve uçtan uca şifreli eşitleme verisi | Kullanmayın |
| Model merkezinde "İndir" dediğinizde | `huggingface.co` (model) ve `github.com` (çalıştıran program) ile bunların indirme sunucuları | IP adresiniz ve istenen dosya | Kullanmayın |
| "Köprü kodu oluştur" dediğinizde (kod en çok 5 dakika bekler; bağlantı siz kapatana veya kasayı kilitleyene kadar sürer) | Yerel ağınızdaki, kodu bilen tek cihaz | Uçtan uca şifreli: açarsanız kopyaladığınız yazılar, paylaştığınız tuval panoları, özet metinleri | Köprüyü kapatın veya kasayı kilitleyin |
| "Köprüye bağlan" dediğinizde | Girdiğiniz yerel ağ adresi | IP adresiniz ve aynı uçtan uca şifreli veri | Kullanmayın |
| "Piyasa ve portföy" eklentisini açtığınızda ve "Yenile" dediğinizde; şerit açıksa pencere görünürken 5 dakikada bir | T.C. Merkez Bankası (`tcmb.gov.tr`), `api.gold-api.com`, `api.coingecko.com`, hisse eklediyseniz `query1.finance.yahoo.com` (resmi olmayan uç) | IP adresiniz; CoinGecko ve Yahoo listenizdeki simgeleri görür. Miktar ve maliyet gönderilmez | Eklenti varsayılan olarak kapalıdır |
| "Sızıntı denetimi"nde "Kayıtlı parolaları denetle" dediğinizde | `api.pwnedpasswords.com` (Have I Been Pwned) | IP adresiniz ve her parolanın SHA-1 özetinin yalnız ilk 5 karakteri; parola, kullanıcı adı ve site gönderilmez | Kullanmayın |
| Akış okuyucuda akış eklerken veya "Yenile" dediğinizde | Eklediğiniz akışın sitesi | IP adresiniz ve istenen akış dosyası; çerez gönderilmez | Akışı kaldırın |
| Bir sekmeyi veya çalışma alanını tünele bağladığınızda | Yazdığınız vekil sunucu (veya sizin çalıştırdığınız Tor) | O sekmelerin bütün sayfa trafiği; siteler sizin yerinize vekilin adresini görür | Tüneli kaldırın; eklenti varsayılan olarak kapalıdır |
| Eklentiler → Mağaza’da "Mağazayı getir" dediğinizde ve bir paketi incelediğinizde | GitHub (`raw.githubusercontent.com`, projenin kendi deposu) | IP adresiniz ve istenen dosya. İnen paket, listedeki SHA-256 özetiyle denetlenir | Düğmeye basmayın |
| Eklenti desteğini açıp eklenti yüklediğinizde | Eklentinin bağlandığı sunucular | Eklentinin gönderdikleri | Varsayılan olarak kapalıdır |
| Android: kilit açılınca, 6 saatte bir ve "Güncellemeleri Denetle" dediğinizde; "Şimdi Güncelle" derseniz kurulum paketi | GitHub (sürüm dosyası ve `.apk`) | IP adresiniz ve istenen dosya | Otomatik güncellemeyi kapatın (düğmeyle denetim yine çalışır) |

Güncelleme dosyaları Ed25519 imzasıyla doğrulanır; imzasız veya değiştirilmiş dosya uygulanmaz.

## Android uygulaması

Kasa uygulamanın özel alanındadır ve Android yedeklerine alınmaz. Kapatılırken açık sekmelerin adresleri
kasaya yazılır (gizli sekmeler hariç). Taradığınız belgeler ve "Çevrimdışı Kaydet" ile aldığınız sayfalar
belge kasasında şifreli durur ve bellekte açılır. Ekran görüntüsü ve son uygulamalar önizlemesi kapalıdır.

Açarsanız parmak izi veya yüzle açma, ana parolanızı telefonun güvenli donanımındaki (StrongBox veya TEE) bir
anahtarla şifreler. Anahtar yalnız güçlü biyometriyle çalışır; ekran kilidi PIN’i veya deseni açmaz ve telefona
yeni parmak izi ya da yüz eklenince geçersiz olur.

Fotoğraf, telefonun kamera uygulamasıyla çekilir (KUZGUN kamera izni istemez); geçici dosya okunur okunmaz
silinir. Sesli komut yalnız cihaz içi ses tanımayla çalışır; telefonda yoksa özellik çalışmaz. İvmeölçer yalnız
"Sallayarak imha" açıkken ve KUZGUN ekrandayken dinlenir. Ses çalarken kilit ekranında sayfanın adı gösterilmez.
Veri tasarrufu, sallama, arka planda oynatma ve Beta tercihleri telefonda **şifresiz** saklanır.

## Sayfalar üzerinde cihazda yapılan işlemler

KUZGUN Arama, çerez kutusu reddedici, YouTube reklam kutusu gizleyici ve gece modu, size gelen sayfayı
**yalnızca cihazınızda** değiştirir. Yerel OCR, açık sayfanın görüntüsünü Windows'un yerleşik
OCR bileşeniyle okur; görüntü bellekte tutulur ve diske yazılmaz. QR kodu cihazda üretilir.

Bağlantılardaki takip ekleri sayfa istenmeden önce cihazda silinir. Taklit adres ve aldatıcı dosya
adı denetimi hiçbir yere sorulmadan, cihazdaki kurallarla yapılır. "Hassas bilgileri gizle" aracı
panoyu yalnız siz "Panodan al" dediğinizde okur.

"Yarım yazıları koru" açıkken (gizli sekmede asla) yazdığınız düz metin alanları **yalnız bellekte**
tutulur; parola, kart, kod ve IBAN alanları alınmaz, KUZGUN kapanınca veya kasa kilitlenince silinir.
"Ödeme adresi koruması" açıkken bir sayfadan IBAN veya cüzdan adresi kopyaladığınızda pano birkaç
saniye izlenir. "Temiz PDF kaydet" dosyayı yalnız seçtiğiniz yere yazar.

Mikrofon yalnız siz bir kayıt düğmesine bastığınızda veya "Eller serbest"i açtığınızda açılır. Kayıt
bitince, eller serbest kapatılınca, kasa kilitlenince ya da panik ekranında kapanır; web sayfaları
bu izinden yararlanmaz. Eller serbest açıkken sessizlikle ayrılan her cümle sizin ses tanıma
sunucunuza gönderilir; "Kuzgun" diye başlamayanlar kullanılmadan atılır. Sayfa notları şifreli kasada saklanır. Özet, yanıt ve sohbetler yalnız
bellekte tutulur ve kasa kilitlenince silinir. Alıntı görseli cihazda çizilir.

PDF birleştirme/ayırma, görsel dönüştürme, ekran görüntüsü ve sesli okuma tamamen cihazda yapılır
(sesli okuma yalnız Windows'a yüklü sesleri kullanır). Ses ve video dönüştürme, bilgisayarınızdaki
ffmpeg programını çalıştırır. Sepet yalnız bellektedir.

Belge görüntüleme bellekte yapılır; diske okunur bir kopya yalnız "Kopya" dediğinizde yazılır. Sahte
kimlik cihazda üretilir ve yalnız siz istediğinizde forma yazılır. Hesap kapatma adresleri cihazdaki
sabit bir listeden gelir. Değişiklik bildirimi Windows bildirim merkezinde görünür;
hangi sayfanın değiştiğini ve değerini yazmaz.

Yerleşik eklentiler kapalı gelir ve açılmadıkça çalışmaz. Fiyat radarı, kaynakça, tuzak avcısı, bilgi
kartları ve tasarımcı aracı açık sayfayı cihazda okur; fiyat radarı gizli sekmede ve geçmiş kapalıyken
kayıt tutmaz. Derin odak, ortam sesini cihazda üretir.

Tünelli bir sekmenin sayfa trafiği ya vekilden geçer ya hiç çıkmaz; ad çözümü vekilde yapılır ve WebRTC
UDP bağlantısı kurmaz. KUZGUN o sekme için kendisi bir şey istemez (bağlantı ön izlemesi, medya kaydetme,
parçalı indirme, değer takibi ve yerel hafıza kapalıdır). Uygulamanın kendi istekleri (güncelleme, akışlar,
piyasa, sızıntı denetimi) tünelden geçmez.

Mağazadan veya dosyadan yüklenen araçlar tarayıcı motorunda değil, KUZGUN içindeki bir yorumlayıcıda çalışır:
internete, dosyalara ve kasaya erişemez. "Sayfayı okur" yazan bir araç, açık sayfanın yazısını yalnız siz
"Çalıştır" dediğinizde alır.

Hızlı çubuk (Alt+Space, tuşu değiştirilebilir) varsayılan olarak kapalıdır. Kasayı cihazda arar; parolayı yalnız siz seçince panoya
kopyalar. "Çevir" ve "Yerel modele sor" yazdığınız metni yalnız sizin model sunucunuza gönderir.

Sayfa ajanı ve iş akışları açık sayfaları cihazda okur; parola ve kart kutularını görmez. Bir öğeye basmadan
veya bir kutuya yazmadan (ajan, bir adres açmadan da) önce sizden onay ister. Araştırma raporu hazır olunca
Windows bildiriminde yalnız konunun adı görünür.

## Parola yöneticisi, pano ve eşitleme

"Doldur" dediğinizde parola yalnız kayıtlı olduğu adresteki sayfaya yazılır. Ödeme kartı yalnız siz
istediğinizde ve yalnız güvenli sayfalara doldurulur. "Bu sayfadaki girişi
kaydet" dediğinizde sayfadaki giriş formu bir kez okunur; siz onaylamadan kaydedilmez. Parola
yöneticisi formları arka planda okumaz. Kopyaladığınız kullanıcı adı, parola ve kodlar Windows pano geçmişine
ve bulut panosuna alınmaz ve 30 saniye sonra silinir; bu süre içinde bilgisayarınızdaki başka
uygulamalar panoyu okuyabilir.

Eşitleme yalnız siz başlattığınızda ve karşı ekrandaki kodu yazdığınızda çalışır. Yer imleri,
klasörler, parolalar, ayarlar, tema, Kalkan istisnaları ve açık sekmelerin adresleri gider (gizli ve
konteyner sekmeleri hariç); geçmiş gitmez. Ağdaki bağlantı X25519 ve ML-KEM-768 ile birlikte
şifrelenir.

Canlı köprü de yalnız siz kurduğunuzda çalışır ve aynı şifrelemeyi kullanır. Pano eşleme her bağlantıda kapalı
başlar; Windows’a "pano geçmişine alma" diye işaretlenen kopyalar (KUZGUN’un parola, kart ve kodları dahil)
gönderilmez. Gelen özet işi bu bilgisayardaki modelle yapılır; bunu köprü panelinden kapatabilirsiniz. Köprü
anahtarları saklanmaz.

Model merkezinin indirdiği program yalnız bu bilgisayarda (127.0.0.1) dinler, ağa çıkmayacak kipte başlatılır ve
KUZGUN kapanınca, kasa kilitlenince veya oyun kipinde durur.

## Başka tarayıcıdan geçiş

Yalnızca siz isterseniz, Chrome, Edge, Brave ve Firefox'un yer imi ve açık sekme dosyaları okunur.
Çerez ve geçmiş aktarılmaz. Diğer tarayıcının parola deposu açılmaz; parolalar yalnız o tarayıcıdan
sizin dışa aktarıp seçtiğiniz CSV dosyasından alınır.

Kopyalanan kargo numarası kartı açıksa pano yalnız yeni sekme sayfası göründüğünde okunur ve
içeriği bir yere gönderilmez.

## KUZGUN'un denetleyemedikleri

* Sayfalar Microsoft Edge **WebView2** çalışma zamanıyla çizilir. Bu bileşenin davranışı ve
  güncellemeleri Microsoft'un koşullarına ve Windows ayarlarınıza tabidir.
* WebView2'nin SmartScreen denetimi, adreslerin Microsoft'a sorulmaması için **kapatılmıştır**.
  Bunun karşılığında zararlı site uyarısı da almazsınız.
* Yüklediğiniz eklentiler üçüncü tarafların kodudur. Erişim verdiğiniz sayfaların içeriğini, orada
  yazdığınız parolalar dahil, okuyup gönderebilirler; kendi bağlantıları KUZGUN'un denetimi
  dışındadır. Eklentiler şifreli kasaya erişemez.
* Ziyaret ettiğiniz siteler kendi gizlilik politikalarına tabidir. Parmak izi koruması ve
  donanım profili izlenmeyi zorlaştırır, **anonimlik sağlamaz**; IP adresiniz gizlenmez.

## Bu web sitesi

KUZGUN'un tanıtım sitesi statiktir: çerez, analitik veya form kullanmaz ve tarayıcınızdan başka bir
hizmete istek yapmaz. Açık ya da koyu görünüm seçerseniz bu seçim yalnız tarayıcınızda saklanır. İndirme
bağlantıları sizi GitHub'a götürür; GitHub bu sırada IP adresinizi görür. Siteyi barındıran hizmet
(Cloudflare) kendi erişim kayıtlarını tutabilir.

## Haklarınız ve iletişim

Geliştiriciler sizin hakkınızda veri tutmadığı için silinecek veya talep edilecek bir kayıt
yoktur. Verilerinizi silmek için uygulamayı kaldırıp veri klasörünü silmeniz yeterlidir.

Sorular için: <https://github.com/itsemreyldz/kuzgun/issues>
