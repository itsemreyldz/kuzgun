# Görsellerin kaynağı ve lisansı

Depodaki 3.0 görsellerinin tamamı bu proje için elle yazılmış vektör çizimleridir. Fotoğraf, dış simge kümesi, yapay
zekâ görseli veya başka bir ürünün duvar kâğıdı kullanılmadı. Projenin lisansıyla dağıtılır; ayrı bir izin gerekmez.

| Görsel | Kaynak | Üreten |
|---|---|---|
| `shared-ui/src/assets/wallpapers/*.svg` (14) | `scripts/wallpapers.mjs` içindeki çizim kuralları | `node scripts/wallpapers.mjs` |
| Lykia çifti (`lykia-day`, `lykia-dusk`) | aynı betik; kıyı, koy ve kaya mezarı siluetleri soyut biçimdir, belirli bir yerin fotoğrafından çizilmedi | aynı |
| Kuzgun işareti ve kelime işareti (Telek 09) | `brand/telek-09/` onaylı dosyalar, `shared-ui/src/features/brand/paths.ts` kopyası | değiştirilmez; test birebir karşılaştırır |
| Uygulama simgeleri, yükleyici görselleri | `brand/icon.svg`, `brand/icon-small.svg`, Lykia gündüz çizimi | `node scripts/brand.mjs` |

Kullanıcının kendi duvar kâğıdı depoya veya dışarıya gitmez: arayüzde küçültülür, üst verisi düşer, kasanın yanında
şifreli dosya olarak durur ve tema dosyasına yazılmaz.

## Logo seçimi

Üç yön çizildi (`brand/directions/`): A kuzgun profili, B K ile kanat, C tek tüy. Dört ölçüyle karşılaştırıldı:

| | Tanınırlık | 16 px okunurluk | Özgünlük | Karar |
|---|---|---|---|---|
| A | kuş olarak hemen okunur, ağır gaga kuzgunu ayırır | baş ve kanat boşluğu ayrı kalır | kanat katı negatif boşlukla çizilir | **seçildi** |
| B | K harfi güçlü | iyi | büyük boyda koşan bir insana benziyor | elendi |
| C | tüy yerine yaprak okunuyor | çizgi kapanıyor | zayıf | elendi |

32 pikselin altında ayrı bir çizim kullanılır: göz ve kanat boşluğu daha geniştir, işaret kutuyu doldurur.
