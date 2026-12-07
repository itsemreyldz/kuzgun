# Gizlilik Politikası — KUZGUN

Son güncelleme: 7 Aralık 2026

## Kısaca

KUZGUN'un sunucusu yoktur. Uygulama telemetri, kullanım istatistiği, çökme raporu, reklam
kimliği veya benzeri hiçbir veriyi geliştiricilerine ya da üçüncü bir kişiye göndermez. Hesap
açılmaz.

Bir tarayıcı yine de ağa bağlanır. Aşağıda KUZGUN'un **kendi kurduğu veya sizin adınıza
yönlendirdiği** bağlantıların tamamı yazılıdır.

## Cihazınızda saklananlar

| Veri | Nerede | Koruma |
|---|---|---|
| Yer imleri, geçmiş, oturum, ayarlar, site istisnaları, donanım profili tohumu | Kasa dosyası | Argon2id + XChaCha20-Poly1305. Ana parola kurtarılamaz. |
| Çerezler, site verileri, önbellek | WebView2 profil klasörü | Windows kullanıcı hesabınız. Kasa ile **şifrelenmez**. "Oturumu Temizle" siler. |
| Kaydetmediğiniz indirmeler | Oturum önbelleği | Oturum temizlenince silinir. |
| İndirip "Kaydet" dediğiniz dosyalar | Seçtiğiniz yer | KUZGUN artık yönetmez. |
| Güncel engelleme listesi | Uygulama veri klasörü | İmzası doğrulanmış genel liste; kişisel veri içermez. |

## Ağ bağlantıları

| Ne zaman | Kime | Karşı taraf ne görür | Nasıl kapatılır |
|---|---|---|---|
| Bir siteyi açtığınızda | O site ve yüklediği kaynaklar | IP adresiniz, tarayıcı bilgisi, istediğiniz sayfa | Kalkan bilinen izleyicileri engeller |
| Adres çubuğundan arama yaptığınızda | Google (KUZGUN Arama açıkken) veya DuckDuckGo (kapalıyken) | Arama sorgunuz ve IP adresiniz | Ayarlar → KUZGUN Arama |
| Adres yazarken (gizli sekmede asla) | DNS çözücünüz | Yazdığınız alan adı | Ayarlar → Hızlı ön-bağlantı |
| "Sayfayı Özetle" dediğinizde | Açık sayfanın sitesi | Sayfa yeniden istenir; özet cihazda çıkarılır | Kullanmayın |
| Açılıştan kısa süre sonra ve 6 saatte bir | GitHub (sürüm ve filtre listesi) | IP adresiniz ve istek bilgisi | Ayarlar → Otomatik güncelleme |
| Ağ optimizasyonunu açtığınızda | Cloudflare (1.1.1.1), yanıt vermezse Google (8.8.8.8) | Gezdiğiniz alan adları (şifreli DNS sorgusu) | Varsayılan olarak kapalıdır |

Güncelleme dosyaları Ed25519 imzasıyla doğrulanır; imzasız veya değiştirilmiş dosya uygulanmaz.

## Sayfalar üzerinde cihazda yapılan işlemler

KUZGUN Arama, çerez kutusu reddedici, YouTube reklam atlayıcı ve gece modu, size gelen sayfayı
**yalnızca cihazınızda** değiştirir. Yerel OCR, açık sayfanın görüntüsünü Windows'un yerleşik
OCR bileşeniyle okur; görüntü bellekte tutulur ve diske yazılmaz. QR kodu cihazda üretilir.

## Yer imi içe aktarma

Yalnızca siz isterseniz, Chrome, Edge ve Brave'in yer imi dosyaları okunur. Parola, çerez ve
geçmiş okunmaz.

## KUZGUN'un denetleyemedikleri

* Sayfalar Microsoft Edge **WebView2** çalışma zamanıyla çizilir. Bu bileşenin davranışı ve
  güncellemeleri Microsoft'un koşullarına ve Windows ayarlarınıza tabidir.
* WebView2'nin SmartScreen denetimi, adreslerin Microsoft'a sorulmaması için **kapatılmıştır**.
  Bunun karşılığında zararlı site uyarısı da almazsınız.
* Ziyaret ettiğiniz siteler kendi gizlilik politikalarına tabidir. Parmak izi koruması ve
  donanım profili izlenmeyi zorlaştırır, **anonimlik sağlamaz**; IP adresiniz gizlenmez.

## Bu web sitesi

KUZGUN'un tanıtım sitesi statiktir: çerez, analitik veya form kullanmaz. İndirme bölümü, en son
sürümü göstermek için tarayıcınızdan GitHub'ın genel API'sine tek bir istek yapar; GitHub bu
sırada IP adresinizi görür. Siteyi barındıran hizmet kendi erişim kayıtlarını tutabilir.

## Haklarınız ve iletişim

Geliştiriciler sizin hakkınızda veri tutmadığı için silinecek veya talep edilecek bir kayıt
yoktur. Verilerinizi silmek için uygulamayı kaldırıp veri klasörünü silmeniz yeterlidir.

Sorular için: <https://github.com/itsemreyldz/kuzgun/issues>
