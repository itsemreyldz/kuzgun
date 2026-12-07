# CLAUDE.md — KUZGUN OS (Sıfır İz Masaüstü Tarayıcı)

KUZGUN (`com.kuzgun.browser`) yerel-öncelikli, uçtan uca şifreli, sunucusuz bir tarayıcıdır.
Slogan: *"İz Bırakma. Görünmez Kal."* / *"Zero Trace. Pure Speed."*

## 1. Değişmez ilkeler

1. **Sıfır sunucu.** Backend, bulut API'si veya veritabanı kurulmaz. Güncelleme ve filtre listesi,
   GitHub Releases üzerindeki imzalı statik dosyalardan gelir.
2. **Sıfır telemetri.** Uygulama kendisi hakkında hiçbir yere veri göndermez.
3. **Sıfır arka plan yükü.** Boşta zamanlayıcı/döngü yok (olay tabanlı çalış), ağır UI parçaları
   `React.lazy` ile yüklenir, kapalı özellik hiç çalışmaz.
4. **Yer tutucu yok.** `TODO`, `unimplemented!()`, sahte veri veya yarım özellik yazılmaz.
   Çalışmayan/ölçülmeyen bir şey çalışıyor/ölçülmüş gibi sunulmaz.
5. **Güvenli varsayılan.** Kalkan, parmak izi koruması ve otomatik güncelleme açık gelir.
6. **Türkçe arayüz**; kod ve kod yorumları İngilizce.

## 2. Depo yapısı

| Yol | İçerik |
|---|---|
| `core-vault/` | Platformdan bağımsız Rust çekirdeği (kripto, kasa, Kalkan, güncelleme, kütüphane) |
| `desktop-client/src-tauri/` | Tauri v2 kabuğu: komutlar, native sayfa webview'ları, WebView2 kancaları |
| `shared-ui/` | React 19 + TypeScript + Tailwind 4 + zustand arayüzü |
| `e2e/` | Gerçek WebView2 penceresini süren WebdriverIO testleri |
| `android-client/`, `ios-client/` | UniFFI iskeletleri (bu makinede derlenemez) |

### core-vault
`memory` (zeroize + VirtualLock/mlock), `crypto` (Argon2id 64 MB/3/4, XChaCha20-Poly1305, BLAKE3),
`storage` (atomik A/B kasa), `migrator` (şema sürümleme: her alan eklemede sürüm artar),
`library` (yer imi, geçmiş, oturum, site istisnaları), `shield` (filtre motoru, sıfır kopyaya yakın),
`updater` (Ed25519 imzalı `latest.json`), `summarize`, `filter_cache`, `ffi`.

### Masaüstü kabuğu
* Her sekmenin sitesi **native child webview**'dır (`panes.rs`); HTML'in **üstüne** çizilir. İçerik
  alanını kaplayan her arayüz parçası `usePaneSuspend` ile sayfaları gizlemek zorundadır.
* Sayfalara IPC verilmez. Sayfa → kabuk mesajı yalnızca pane'e özel gizli `kuzgun-cmd://` gezinmesidir.
* `webview2.rs` (yalnız Windows): istek engelleme, kısayollar, açılır pencereler, indirmeler, hata durumu.
* Tüm webview'lar **aynı tarayıcı argümanlarını** kullanmalıdır (WebView2 şartı); argüman değiştiren
  ayarlar kasa dışındaki işaret dosyalarına yansıtılır ve yeniden başlatınca geçerli olur.
* Pencere çerçevesizdir: **her ekranda** sürükleme alanı ve `— □ ×` bulunmalıdır.

## 3. Tasarım sistemi — "Executive Dark Pro"

| Rol | Değer |
|---|---|
| Zemin / yüzey | `#09090B` / `#0D0E12` |
| Sınır | `1px solid rgba(255,255,255,0.08)` |
| Vurgu (tek renk, kullanıcı değiştirebilir) | `#10B981` (alternatif `#38BDF8`) |
| Panik / yıkıcı eylem | `#E11D48`, uyarı `#F59E0B` |
| Yazı | Inter Variable, JetBrains Mono Variable (paket içinde, uzaktan font yok) |

Neon ışın, WebGL arka plan, sürekli animasyon, kesik köşe ve emoji ikon **yoktur**. Renkler
bileşenlerde ham hex yerine tema değişkenleriyle kullanılır. Erişilebilirlik: 4.5:1 kontrast,
görünür odak, ikon düğmelerinde `aria-label`, `prefers-reduced-motion`.

## 4. Doğrulama

```bash
cargo test --workspace                     # Rust birim testleri
cargo clippy --workspace --all-targets
cd shared-ui && npm run typecheck && npm test
cd e2e && npm run all                      # gerçek WebView2 penceresi (bazı testler internet ister)
```

Yayın paketi: `desktop-client` içinde `npm run build` (NSIS + MSI), ardından `npm run portable`.
İmza anahtarları depoya asla girmez ve çıktıya yazdırılmaz.
