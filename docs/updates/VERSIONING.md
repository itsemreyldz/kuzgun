# Sürüm adları ve numaraları

| Alan | Değer | Nerede |
|---|---|---|
| Ürün adı | KUZGUN | `tauri.conf.json` → `productName` (kurulum klasörü, kaldırma kaydı, veri yolu) |
| Kuşak adı | Lykia | `docs/lykia/SURUM-ADLARI.md` |
| Görünen ad | KUZGUN Lykia | `core_vault::lang::DISPLAY_NAME`; pencere, bildirim, kurulum, sürüm sayfası |
| Teknik sürüm | `3.1.0-beta.2` | `tauri.conf.json`; öteki yerler ondan türer, `version.test.mjs` karşılaştırır |
| Kanal | numaradan okunur | `-` yoksa kararlı, varsa ön sürüm |
| Derleme kimliği | kaynak commit'i | imzalı `latest.json` → `source_commit` |

Uygulama kimliği `com.kuzgun.browser`, MSI yükseltme kodu, veri klasörü ve güncelleme anahtarları hiçbir sürümde değişmez.

**Kullanıcı ne görür?** Her yerde "KUZGUN Lykia". Numara iki yerde durur: *Hakkında › Teknik ayrıntılar* (kopyalanır) ve
*Yazılım güncelleme › Ayrıntıları göster*. Ön sürüm kurulumda ve Hakkında'da ayrıca söylenir. Güncellemeler tarihleriyle anılır.

## Kanallar

| Tür | Örnek | Kime sunulur |
|---|---|---|
| Kararlı | `3.1.0` | herkese |
| RC | `3.1.0-rc.1` | Beta sürümlerini açanlara (ön sürümdür) |
| Beta | `3.1.0-beta.1` | Beta sürümlerini açanlara |
| Alfa (önizleme) | `3.1.0-alpha.1` | kimseye; sürüm sayfasından elle indirilir |

Sıra: alfa < beta < RC < kararlı. KUZGUN yalnız daha yeni sürümü kabul eder (SemVer önceliği; `+derleme` eki yükseltme sayılmaz).
Beta'dan ayrılan kopya kararlı sürüm onu geçene kadar olduğu yerde kalır, kendiliğinden eskiye dönmez. Eskiye dönüş yalnız *Önceki
sürüme dön* ile olur ve kasa, o sürümün okuyabildiği haline getirilir.

MSI yalnız sayı tanır: `alpha.N` → `.N`, `beta.N` → `.10N`, `rc.N` → `.20N` (aşama başına en çok 99).
