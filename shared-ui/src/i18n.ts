// Turkish UI copy (the product's primary language), kept in one place.

import type { Category, DecoyKind } from './lib/types';

export const TAGLINE = 'İz Bırakma. Görünmez Kal.';
export const TAGLINE_EN = 'Zero Trace. Pure Speed.';

export const ERRORS: Record<string, string> = {
  wrong_password: 'Parola yanlış veya kasa değiştirilmiş.',
  empty_password: 'Parola boş olamaz.',
  no_vault: 'Bu konumda kasa bulunamadı.',
  already_exists: 'Bu konumda zaten bir kasa var.',
  corrupted: 'Kasa dosyaları bozulmuş ve kurtarılamadı.',
  unsupported_version: 'Kasa daha yeni bir KUZGUN sürümüyle oluşturulmuş. Lütfen uygulamayı güncelleyin.',
  io: 'Disk hatası. Depolama alanını ve izinleri kontrol edin.',
  network: 'Ağ hatası. Bağlantınızı kontrol edin.',
  signature: 'Güncelleme imzası doğrulanamadı; güvenliğiniz için reddedildi.',
  invalid_input: 'Girilen değer geçersiz.',
  locked: 'Kasa kilitli.',
  blocked: 'Bu adres Kalkan tarafından engellendi.',
  origin_mismatch: 'Bu kayıt başka bir adrese ait; parola yalnız kendi sitesine doldurulur.',
  no_form: 'Bu sayfada uygun bir giriş formu bulunamadı.',
  unsupported: 'Bu özellik bu sistemde yok.',
  ext_manifest: 'manifest.json bulunamadı veya okunamadı.',
  ext_version: 'Yalnız Manifest V3 eklentileri desteklenir.',
  ext_forbidden: 'Bu eklenti izin verilmeyen bir yetki istiyor (nativeMessaging veya debugger).',
  ext_archive: 'Arşiv açılamadı veya güvenli değil.',
  ext_too_large: 'Eklenti çok büyük.',
  ext_restart: 'Eklentiler için KUZGUN’u yeniden başlatın.',
  ai_offline: 'Model sunucusuna ulaşılamadı. Sunucunun (ör. Ollama veya LM Studio) açık olduğundan emin olun.',
  ai_no_model: 'Sunucuda yüklü bir model yok.',
  no_ffmpeg: 'ffmpeg bulunamadı. Dosya istasyonunda ffmpeg dosyasını gösterebilirsiniz.',
  convert: 'Dönüştürme başarısız oldu. Dosya bozuk veya biçim desteklenmiyor olabilir.',
  bad_pdf: 'Bu dosya okunabilir bir PDF değil.',
  pdf_locked: 'Parola korumalı PDF dosyaları desteklenmiyor.',
  no_upload_box: 'Bu sayfada dosya yükleme kutusu bulunamadı. Dosyayı sayfaya sürükleyebilirsiniz.',
  small_picture: 'Bu resim paket için küçük. Daha büyük bir resim seçin.',
  nothing_to_save: 'Bu sayfada saklanacak bir yazı bulunamadı.',
  nothing_selected: 'Önce sayfada takip etmek istediğiniz değeri fareyle seçin.',
  not_watchable: 'Bu değer sayfa ilk yüklendiğinde gelmiyor; bu sitede takip kurulamıyor.',
  no_code_box: 'Bu sayfada doğrulama kodu kutusu bulunamadı.',
  hello_refused: 'Windows Hello doğrulaması tamamlanmadı.',
  speech_unset: 'Önce Yerel yardımcı → Sunucu ayarları’na bir ses tanıma sunucusu ekleyin.',
};

export function errorText(code: string, fallback: string): string {
  if (code === 'no_ocr_language') {
    return 'Windows’ta metin tanıma dili yüklü değil (Ayarlar > Zaman ve dil > Dil ve bölge).';
  }
  return ERRORS[code] ?? fallback;
}

export const CATEGORY_LABEL: Record<Category, string> = {
  ad: 'REKLAM',
  tracker: 'İZLEYİCİ',
  fingerprint: 'PARMAK İZİ',
  cookie: 'ÇEREZ',
  malware: 'ZARARLI',
};

export const DECOY_TITLES: Record<DecoyKind, string> = {
  news: 'Günün Haberleri',
  weather: 'Hava Durumu',
};

export const STRENGTH_LABEL = ['Çok zayıf', 'Zayıf', 'Orta', 'İyi', 'Mükemmel'] as const;

export const STRENGTH_HINT: Record<string, string> = {
  too_short: 'En az 10 karakter kullanın.',
  repetitive: 'Tekrarlayan karakterler kolay tahmin edilir.',
  common: 'Çok yaygın bir parola veya kelime içeriyor.',
  weak: 'Daha uzun veya daha çeşitli bir parola seçin.',
  fair: 'Kabul edilebilir; uzun bir cümle daha güvenlidir.',
  good: 'İyi bir parola.',
  excellent: 'Tahmin edilmesi çok zor.',
};
