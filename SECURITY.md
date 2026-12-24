# Güvenlik Politikası / Security Policy

## Güvenlik açığı bildirme

Açığı **herkese açık bir issue olarak yazmayın**. GitHub'ın özel bildirim kanalını kullanın:

<https://github.com/itsemreyldz/kuzgun/security/advisories/new>

Raporda şunlar yardımcı olur: KUZGUN sürümü, Windows sürümü, yeniden üretme adımları, etkisi ve
varsa kavram kanıtı. Gerçek kişilere ait veri veya kendi kasanızı göndermeyin.

*Report vulnerabilities privately through the link above, not in a public issue. English reports
are welcome.*

## Desteklenen sürümler

Yalnızca en son yayımlanan sürüm güvenlik düzeltmesi alır.

## Kapsam

Özellikle ilgilendiğimiz alanlar:

* Bir web sayfasının kabuk komutlarını çağırabilmesi veya kasa verisine erişebilmesi
* Kasa şifrelemesi, anahtar bellek yönetimi (`core-vault`)
* İmzasız veya değiştirilmiş bir güncellemenin ya da filtre listesinin kabul edilmesi
* Yerel DoH / TLS vekil sunucusunun başka süreçlerce veya ağdan kötüye kullanılması
* Gizli sekme veya "Oturumu Temizle" sonrasında iz kalması
* Bir parolanın kayıtlı olmadığı adrese yazılması, kasa kilitliyken okunabilmesi veya panoda kalması
* Eşitleme kodunu bilmeyen birinin veri alabilmesi veya gönderebilmesi (yerel ağ veya paket)
* Bir eklentinin şifreli kasaya veya KUZGUN arayüzüne erişebilmesi; hazırlanmış bir arşivin kendi
  klasörü dışına yazabilmesi

## Bilinen sınırlar (açık sayılmaz)

* Parmak izi koruması anonimlik sağlamaz; IP adresi gizlenmez.
* WebView2 SmartScreen denetimi gizlilik gerekçesiyle kapalıdır.
* Sayfalar Tauri'nin genel nesnelerini görebilir, dolayısıyla tarayıcının KUZGUN olduğu
  anlaşılabilir. Kabuk komutları sayfalardan reddedilir (uçtan uca testle denetlenir).
* Cihaza yönetici erişimi olan bir saldırgan kapsam dışıdır.
* Yüklediğiniz bir eklenti, erişim verdiğiniz sayfalarda yazılan veya doldurulan parolaları okuyabilir.
* CRX3 eklenti arşivinin imzası ve kimliği doğrulanır; bu, eklentinin zararsız olduğunu göstermez. ZIP arşivinden yüklenen
  eklentide denetlenecek bir imza yoktur.

## İmza anahtarları

Sürümler Ed25519 ile imzalanır. Özel anahtarlar depoda tutulmaz; yayın hattı bunları yalnızca
GitHub Actions gizli değişkenlerinden okur.
