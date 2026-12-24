# KUZGUN web sitesi

Statik, iki dilli (Türkçe kökte, İngilizce `en/`) bir site: sunucu, çerez, analitik, uzaktan yazı tipi ve üçüncü taraf isteği yoktur.
Sayfalar `tools/` içindeki kaynaklardan üretilir ve üretilmiş halleri depoya konur; barındırma derleme adımı istemez.

```bash
node website/tools/build.mjs                   # sayfaları yeniden yazar
node --test "website/test/*.test.mjs"
```

| Ne | Nereden |
|---|---|
| Ana sayfanın metni (iki dil yan yana) | `tools/home.mjs` |
| Ortak çerçeve: üst ve alt bölüm, başlık etiketleri | `tools/frame.mjs` |
| İndirme bölümü | `release.json`; `node website/tools/pin-release.mjs v2.0.1` GitHub'da **yayımlanmış** kararlı sürümden yazar |
| Gizlilik ve şartlar | kökteki `PRIVACY.md` / `TERMS.md` ve `docs/legal/*.en.md` |
| Ekran görüntüleri | `node e2e/scripts/site-shots.mjs <tr\|en> <light\|dark> <klasör>` (yapay profil), ardından `node website/tools/pictures.mjs <klasör>` |

Yeni bir kararlı sürüm yayımlanınca: `pin-release.mjs`, `build.mjs`, testler, gönderim. Sürüm yayımlanmadan `release.json` değiştirilmez.

## Yayımlama

Kökteki `wrangler.jsonc` bu klasörü Cloudflare Workers'ta statik varlık olarak yayımlar; depo bağlı olduğu için `main` dalına giden her gönderim
siteyi günceller. Yayımlanmayacak dosyalar `.assetsignore` içindedir. Tüm yollar görelidir (yalnız `404.html` kökten başlar).
