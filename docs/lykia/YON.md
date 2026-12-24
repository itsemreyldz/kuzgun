# Tasarım yönü: üç deneme ve seçim

Üç yön de çalışan uygulamada, aynı pencerede (1280 × 800, %100 ölçek), aynı yer imleri ve aynı sayfayla çekildi:
`node e2e/scripts/review-variants.mjs <klasör>`.

| | 1 · Sade | 2 · Kıyı ve cam | 3 · Erişilebilir |
|---|---|---|---|
| Zemin | düz porselen / grafit | Lykia kıyısı | düz porselen / grafit |
| Çerçevenin rengi | temanın kendi grisi | duvar kâğıdından düşük doygunlukta ton | temanın kendi grisi |
| Cam | yok | yalnız resmin üstündeki arama ve raf | yok, bütün yüzeyler opak |
| Hareket | kısa | kısa | kapalı |
| Yazı | %100 | %100 | %110 |

## Varsayılan: sade çerçeve, yalnız yeni sekmede kıyı

* **Çerçeve birinciden.** Çubuk her an ekrandadır ve sitenin adını, Kalkan'ı ve izinleri taşır. Canlı sayfada üç denemenin çubuğu 48 pikseldir;
  ikincinin çerçeveyi duvar kâğıdına boyaması sayfada bir işe yaramaz. Örnek: beyaz bir makalede turkuaz çerçeve, sayfanın değil dekorun rengini
  öne çıkarır. Bu ton isteyene açıktır (Tema Stüdyosu › Araç çubuğu tonu). Kendi rengini `theme-color` ile bildiren sitede çubuk o rengin en çok
  %22'sini alır; adres alanı, izinler ve uyarılar hiç boyanmaz ve ton tamamen kapatılabilir.
* **Yeni sekme ikinciden.** Boş sekmede okunacak içerik yoktur; tek iş aramaktır. Kıyı resmi buraya kimlik verir ve arama alanı tek açık yüzey
  olarak öne çıkar. Cam yalnız resimle aynı katmanda kurulur ve bitmiş resim üstünde ölçülür: on üç görünümün en zayıf yazısı açıkta 6,74:1,
  koyuda 4,69:1 (`e2e/scripts/check-themes.mjs`).
* **Üçüncüsü bir istek değil, bir haktır.** Windows “hareketi azalt” veya “saydamlığı azalt” dediğinde kendiliğinden gelir; elle de seçilir.
  Hiçbir işlev kaybolmaz: aynı arama, aynı raf, aynı “Neredeydim?” satırı.

Hız bakımından üçü arasında karar verdirecek fark ölçülmedi (sayfa hazır olana kadar 3,84–3,91 sn, tek koşu, deneme derlemesi); seçim hıza değil
okunurluğa dayanır.

## Vazgeçilenler

* Çerçevenin tamamında cam: Mica yazı kontrastını 6,90'dan 6,01'e, Acrylic 2,79'a düşürdü (`DENEYLER.md`).
* Raf ve arama dışındaki kartlarda cam: üst üste binen saydam kartlar okunurluğu bozuyordu.
* Alt durum çubuğu ve açık yan panel: 1266 × 792'de sayfadan 26 piksel ve bir sütun alıyordu; artık yalnız isteyene görünür.
