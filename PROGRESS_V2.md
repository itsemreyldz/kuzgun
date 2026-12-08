# KUZGUN 2.0 — ilerleme

İstek metni (26 kural, 20 faz): [`docs/superpowers/specs/2026-12-08-kuzgun-2.0.md`](docs/superpowers/specs/2026-12-08-kuzgun-2.0.md).
Dal: `feature/v2.0.0`. **"Devam et" denince:** bu dosya ve `git log` okunur, işaretsiz ilk maddeden sürülür.

**Yayın kapısı:** 20 fazın tamamı bitmeden sürüm `2.0.0` yapılmaz, etiket atılmaz, `main`'e gönderilmez
(`main`'e gönderim siteyi de yayımlar).

## Her fazın sonunda

```bash
node scripts/audit.mjs                       # boyut, gizli bilgi, yerel yol, yarım kod
cargo test --workspace --locked && cargo clippy --workspace --all-targets
cd shared-ui && npm run typecheck && npm test && npm run build
cd e2e && npm run all                        # çift numaralı fazlarda zorunlu tam koşu
node --test "website/test/*.test.mjs" "scripts/test/*.test.mjs"
```

## Durum

- [x] Faz 0 — hazırlık: 600 satır sınırı, `scripts/audit.mjs`, `scripts/doctor.mjs`, testlerin ayrılması
- [x] Faz 1 — marka amblemleri, `kuzgun://settings`, içerik ayıklama, ortak yan panel (pencere testleri 143/143;
  YouTube altyazı ayıklaması yalnız örnek sayfalarla sınandı)
- [x] Faz 2 — kurulum teması, 5 adımlı tanıtım, kinetik arayüz, durum kapsülü, sistem tepsisi (pencere testleri
  144/144; NSIS ve MSI yeni görsellerle derlendi, kurulum ekranları elle açılıp bakılmadı; Hello’nun PIN’siz
  olması Faz 17’de)
- [x] Faz 3 — okuma modu, bölünmüş ekran, çalışma alanları, kaynak yöneticisi (pencere testleri 147/147; düşük
  bellek bildirimi testte taklit edildi, CPU eşiği izlenmez; sesli okuma ve model çevirisi gerçek ses/modelle
  değil taklitleriyle sınandı; izleyici ve indekslemenin dondurulması Faz 6’da bu olaya bağlanacak)
- [x] Faz 4 — indirme yöneticisi, medya yakalayıcı, pano kapsülü, dosya ilişkileri (pencere testleri 155/155).
  Sınırlar: parçalı indirme KUZGUN'un kendi indiricisidir ve çerez göndermez (oturum isteyen dosya motorda kalır);
  aynı sekmede aynı adresten iki indirme birden koparsa motorun devam olayı hangisine ait olduğunu söylemez,
  zorlanmış denemede ikisi de başarısız oldu; ağ değişince sürdürme gerçek bir ağ değişikliğiyle sınanmadı; sayfa
  dosyaları arka plan görsellerini ve oturum isteyenleri kapsamaz; pano kapsülünün odaklanması taklit olayla
  sınandı; dosya ilişkileri yalnız kurulumlu sürümde yazılır ve kurulum çalıştırılıp çift tıklamayla denenmedi
  (testler ikinci örneğe dosya yolu verir). Sağ tuş halkası testi bir tam koşuda bir kez zaman aşımına uğradı,
  nedeni bulunmadı.
- [ ] Faz 5 — parmak izi gürültüsü, kapanışta silme, takma kimlik/passkey, istek duvarı
- [ ] Faz 6 — yerel anlamsal hafıza, sayfa değişiklik dedektifi
- [ ] Faz 7 — çalışma tuvali, DOM cerrahı, kural stüdyosu
- [ ] Faz 8 — sayfa ajanı, gece araştırmacısı, iş akışı oluşturucu
- [ ] Faz 9 — PDF ve geliştirici stüdyosu
- [ ] Faz 10 — yerel model merkezi, mesh/swarm
- [ ] Faz 11 — 10 yerleşik eklenti, sekme bazlı ağ tüneli
- [ ] Faz 12 — eklenti SDK ve mağaza, Alt+Space, Shamir kurtarma
- [ ] Faz 13 — dönen yedekler, `.kuzgun-vault`
- [ ] Faz 14 — sekme uyutma, `kuzgun://health`
- [ ] Faz 15 — güncelleme kartı, kanallar
- [ ] Faz 16 — erişilebilirlik, klavye kipi, ses komutları
- [ ] Faz 17 — biyometrik kilit (cihaz PIN'i yok), zeroize
- [ ] Faz 18 — Android arayüzü ve süper güçler
- [ ] Faz 19 — imzalı Android APK hattı
- [ ] Faz 20 — tanıtım videoları, site, README, final doğrulama

## Bilinen engeller ve bu bilgisayarın durumu

`node scripts/doctor.mjs` güncel durumu verir. 2026-12-08'de:

- JDK, Android SDK/NDK ve FFmpeg **kurulu değil**. Faz 19–20'den önce kurulum için kullanıcıya sorulur
  (Android SDK lisansı kabulü gerekir).
- `android-client/` çalışan bir uygulama değil, UniFFI iskeletidir. Tauri'nin çoklu-webview özelliği
  mobilde yoktur; Faz 18–19 için sayfa görünümü Android tarafında ayrıca yazılmalıdır.
- Kasa bugün SQLite değil, atomik A/B şifreli dosyadır. İstekteki SQLite/SQLCipher maddeleri
  (Kural 6, 8, 25, Faz 6) Faz 6'da karara bağlanır.

## Yalnız gerçek cihazda doğrulanabilecekler

Android parmak izi/yüz, iki cihaz arası eşitleme, Windows Hello, USB anahtar, açık Wi-Fi.
