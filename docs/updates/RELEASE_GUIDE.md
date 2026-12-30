# Yayın kılavuzu (sahibi için)

Tek komut hazırlar; hiçbir şey sormadan göndermez.

```bash
node scripts/release.mjs beta            # yalnız plan: hiçbir dosya değişmez
node scripts/release.mjs beta --go       # sürümü yazar, denetler, commit ve etiket atar (bu bilgisayarda)
node scripts/release.mjs beta --go --push   # aynısı + gönderir; imzalı yayın GitHub'da başlar
```

Tür: `patch`, `minor`, `major`, `alpha`, `beta`, `rc`, `stable`. Komut her sürüm numarasını kendisi yazar (12–13 dosya); biri
beklenen biçimde değilse durur ve dosyaları eski haline getirir.

## Adımlar

1. `main` dalında, değişikliksiz bir çalışma klasöründe olun.
2. `releases/<sürüm>.md` dosyasını yazın. İlk `--go` boş örneği oluşturur. `# Türkçe` ve `# English` başlıklarının ikisi de en az bir
   madde ister. Güvenlik düzeltmesi varsa ayrı bir `## Güvenlik` / `## Security` başlığına yazın: program bunu kullanıcıya söyler.
   En çok 4000 karakter; yalnız başlık ve madde kullanın, biçim ve bağlantı düz yazı olarak gösterilir.
   Notta, commit mesajında ve dosyalarda bir aracın otomatik imzası bulunmaz; `scripts/audit.mjs` bulursa sürüm durur.
3. Komutu önce bayraksız, sonra `--go` ile çalıştırın. Pencere testleri bunun parçası değildir: `cd e2e && npm run all`.
4. `--push` ekleyin ya da yazdırdığı `git push --atomic …` satırını siz çalıştırın.

## Gönderince ne olur

`release.yml` yalnız `v*` etiketiyle başlar: kaynağı denetler → sırsız derler ve test eder → Authenticode ile imzalar → paketler →
paketleri güncelleme anahtarıyla imzalar → `latest.json`'ı imzalar → **taslak** sürüm açar → her dosyanın boyunu ve SHA-256
özetini GitHub'dakiyle karşılaştırır → ancak hepsi tutarsa yayımlar. Tutmazsa sürüm taslak kalır ve kimseye ulaşmaz.
Aynı etiket ikinci kez yayımlanmaz; hatalı sürümün yerine yeni numara çıkarılır.

Sıradan bir gönderim (`verify.yml`) yalnız derler ve test eder: sırlara ve yazma iznine ulaşamaz.

## Gereken sırlar (yalnız adları)

`WINDOWS_CERTIFICATE`, `WINDOWS_CERTIFICATE_PASSWORD`, `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`,
`KUZGUN_MANIFEST_KEY` ve Android imza sırları. Hangi ortamda durdukları `release.yml`'de yazar. Hiçbiri depoya, çıktıya veya pakete girmez.

## Bozuk bir sürüm çıktıysa

Yayımlanan sürümü silmeyin; düzeltmeyi `patch` ile çıkarın. Kurulu kopyalar daha yeni olanı alır. Kullanıcı beklemek istemezse
*Yazılım güncelleme › Önceki sürüme dön* yolunu kullanabilir.
