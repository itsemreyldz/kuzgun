# KUZGUN araç ve tema paketleri (SDK)

Bir paket **tek bir JSON dosyasıdır**. KUZGUN’da Eklentiler → Mağaza → "Paket dosyasından yükle" ile denenir;
bu klasöre eklenip `node scripts/store-index.mjs` çalıştırılınca mağazada listelenir.

## Ortak alanlar

| Alan | Kural |
|---|---|
| `id` | küçük harf, rakam, `-`; 2–40 karakter; dosya adı da bu olsun |
| `name`, `author` | en çok 60 karakter |
| `description` | en çok 300 karakter |
| `version` | `1.2.3` biçimi |
| `kind` | `tool` veya `theme` |

Bilinmeyen bir alan paketi geçersiz kılar. Paket en çok 512 KB’dir.

## Araç

Araç, girdisinden metin üreten bir işlevdir. Tarayıcı motorunda **değil**, KUZGUN’un içindeki bir yorumlayıcıda
çalışır: ağ, dosya, ekran, `fetch`, `window`, `document` yoktur. 2 saniye, 32 MB bellek ve 200 KB yanıt sınırı
vardır.

```json
{
  "id": "ornek", "name": "Örnek", "version": "1.0.0", "author": "siz", "description": "Adı büyütür.",
  "kind": "tool",
  "fields": [{ "id": "ad", "label": "Adınız", "kind": "text" }],
  "code": "function run(input) { return input.ad.toUpperCase() }"
}
```

* `fields` (en çok 12): `kind` = `text`, `long`, `number` (sayı olarak gelir; boşsa `null`) veya `choice`
  (`options` zorunlu). `value` başlangıç değeridir. `page` adlı alan olamaz.
* `"reads": ["page"]` yazan araç `input.page = { url, title, text, selected }` alır; sayfa yalnız kullanıcı
  "Çalıştır" dediğinde okunur. Metin en çok 20 000 karakterdir.
* `run` metin döndürürse olduğu gibi, başka bir şey döndürürse JSON olarak gösterilir. `async` olamaz.

### WebAssembly

`code` yerine `wasm` (modülün base64’ü) verilebilir. Modül hiçbir şey **içe aktaramaz** ve şunları dışa verir:
`memory`, `alloc(uzunluk: i32) -> adres: i32`, `run(adres: i32, uzunluk: i32) -> i64`. Girdi, yukarıdaki
nesnenin UTF-8 JSON’udur; yanıt `(adres << 32) | uzunluk` olarak döndürülen UTF-8 metindir.

## Tema

```json
{
  "id": "ornek-tema", "name": "Örnek tema", "version": "1.0.0", "author": "siz", "description": "Lacivert.",
  "kind": "theme",
  "colors": { "accent": "#38BDF8", "background": "#08101F", "surface": "#0E1830", "raised": "#162240" }
}
```

Okunabilirlik denetlenir: `#A1A1AA` rengindeki yazı üç zeminde, vurgu rengi de `background` ve `surface`
üzerinde en az 4,5:1 karşıtlık vermelidir.
