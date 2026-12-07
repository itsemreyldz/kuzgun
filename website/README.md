# KUZGUN web sitesi

Ana projeden bağımsız, statik bir site: derleme adımı, sunucu, çerez, analitik ve uzaktan yazı
tipi yoktur. Tüm yollar görelidir; alan adının kökünde de alt klasörde de çalışır.

## Yayımlama

**Cloudflare Workers (statik varlıklar):** kökteki `wrangler.jsonc` bu klasörü yayımlar
(`npx wrangler deploy` veya Cloudflare panelinden depoyu bağlayın). Yayımlanmayacak dosyalar
`.assetsignore` içindedir.

**Cloudflare Pages:** depoyu bağlayın; "Build command" boş, "Build output directory" `website`.

**GitHub Pages:** Pages kaynağını "GitHub Actions" yapın ve `website/` klasörünü
`actions/upload-pages-artifact` ile yükleyip `actions/deploy-pages` ile yayımlayan bir iş akışı
ekleyin. (Dal üzerinden yayın yalnızca kök veya `docs/` klasörünü destekler.)

## Güncelleme

| Ne | Nereden |
|---|---|
| İndirme bölümü | Ziyaretçinin tarayıcısı GitHub Releases API'sinden okur; elle güncellenmez. |
| Yol haritası | `roadmap.json` (`status`: `planned`, `active`, `shipped`). |
| Gizlilik ve şartlar | Kökteki `PRIVACY.md` / `TERMS.md`, ardından `node website/tools/build-legal.mjs`. |
| Karşılaştırma tablosu | `index.html`; yalnızca doğrulanabilir özellikler yazılır, ölçülmemiş rakam konmaz. |

## Deneme

```bash
node --test "website/test/*.test.mjs"
python -m http.server 8080 --directory website
```
