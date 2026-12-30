// Turkish UI copy (the product's primary language), kept in one place.

import { tx, mark } from './lib/lang';
import type { Category, DecoyKind } from './lib/types';


export const ERRORS: Record<string, string> = {
  get wrong_password() {
    return tx('Parola yanlış veya kasa değiştirilmiş.');
  },
  get no_password() {
    return tx('Bu kasanın ana parolası yok; bu bilgisayarın anahtarıyla veya kurtarma koduyla açılır.');
  },
  get device_key() {
    return tx('Windows bu kasanın anahtarını açamadı. Kasa başka bir Windows hesabından veya bilgisayardan gelmiş olabilir.');
  },
  get code_typo() {
    return tx('Kodda bir yazım hatası var. Harfleri ve rakamları yeniden denetleyin.');
  },
  get empty_password() {
    return tx('Parola boş olamaz.');
  },
  get no_vault() {
    return tx('Bu konumda kasa bulunamadı.');
  },
  get already_exists() {
    return tx('Bu konumda zaten bir kasa var.');
  },
  get corrupted() {
    return tx('Kasa dosyaları bozulmuş ve kurtarılamadı.');
  },
  get unsupported_version() {
    return tx('Kasa daha yeni bir KUZGUN sürümüyle oluşturulmuş. Lütfen uygulamayı güncelleyin.');
  },
  get io() {
    return tx('Disk hatası. Depolama alanını ve izinleri kontrol edin.');
  },
  get network() {
    return tx('Ağ hatası. Bağlantınızı kontrol edin.');
  },
  get signature() {
    return tx('Güncelleme imzası doğrulanamadı; güvenliğiniz için reddedildi.');
  },
  get invalid_input() {
    return tx('Girilen değer geçersiz.');
  },
  get locked() {
    return tx('Kasa kilitli.');
  },
  get tunnelled() {
    return tx('Tünelli sekmede KUZGUN kendisi indirme veya sorgulama yapmaz.');
  },
  get no_ranges() {
    return tx('Sunucu bu dosyayı parçalı vermiyor; indirme eskisi gibi sürüyor.');
  },
  get deceptive_name() {
    return tx('Dosya adı gerçek türünü gizliyor; indirilmedi.');
  },
  get blocked() {
    return tx('Bu adres Kalkan tarafından engellendi.');
  },
  get origin_mismatch() {
    return tx('Bu kayıt başka bir adrese ait; parola yalnız kendi sitesine doldurulur.');
  },
  get other_page() {
    return tx('Karşılaştırmak için önce bu sayfayı açın.');
  },
  get insecure_page() {
    return tx('Passkey yalnız güvenli (https) ve adı olan bir sitede kullanılabilir.');
  },
  get no_form() {
    return tx('Bu sayfada uygun bir giriş formu bulunamadı.');
  },
  get unsupported() {
    return tx('Bu özellik bu sistemde yok.');
  },
  get ext_manifest() {
    return tx('manifest.json bulunamadı veya okunamadı.');
  },
  get ext_version() {
    return tx('Yalnız Manifest V3 eklentileri desteklenir.');
  },
  get ext_forbidden() {
    return tx('Bu eklenti izin verilmeyen bir yetki istiyor (nativeMessaging veya debugger).');
  },
  get ext_archive() {
    return tx('Arşiv açılamadı veya güvenli değil.');
  },
  get ext_too_large() {
    return tx('Eklenti çok büyük.');
  },
  get ext_restart() {
    return tx('Eklentiler için KUZGUN’u yeniden başlatın.');
  },
  get ai_offline() {
    return tx('Model sunucusuna ulaşılamadı. Sunucunun (ör. Ollama veya LM Studio) açık olduğundan emin olun.');
  },
  get ai_no_model() {
    return tx('Sunucuda yüklü bir model yok.');
  },
  get no_ffmpeg() {
    return tx('ffmpeg bulunamadı. Dosya istasyonunda ffmpeg dosyasını gösterebilirsiniz.');
  },
  get convert() {
    return tx('Dönüştürme başarısız oldu. Dosya bozuk veya biçim desteklenmiyor olabilir.');
  },
  get bad_pdf() {
    return tx('Bu dosya okunabilir bir PDF değil.');
  },
  get pdf_locked() {
    return tx('Parola korumalı PDF dosyaları desteklenmiyor.');
  },
  get no_upload_box() {
    return tx('Bu sayfada dosya yükleme kutusu bulunamadı. Dosyayı sayfaya sürükleyebilirsiniz.');
  },
  get tool_timeout() {
    return tx('Araç çok uzun sürdü ve durduruldu.');
  },
  get tool_memory() {
    return tx('Araç çok fazla bellek istedi ve durduruldu.');
  },
  get tool_output() {
    return tx('Aracın yanıtı gösterilemeyecek kadar uzun.');
  },
  get tool_page() {
    return tx('Önce bir web sayfası açın.');
  },
  get share_typo() {
    return tx('Parçalardan biri yanlış yazılmış.');
  },
  get share_set() {
    return tx('Parçalardan biri başka veya eski bir sete ait.');
  },
  get share_few() {
    return tx('Yeterli sayıda farklı parça girilmedi.');
  },
  get small_picture() {
    return tx('Bu resim paket için küçük. Daha büyük bir resim seçin.');
  },
  get nothing_to_save() {
    return tx('Bu sayfada saklanacak bir yazı bulunamadı.');
  },
  get nothing_selected() {
    return tx('Önce sayfada takip etmek istediğiniz değeri fareyle seçin.');
  },
  get private_page() {
    return tx('Gizli sekmedeki bir sayfa izlenmez; ondan geriye kayıt kalmaz.');
  },
  get private_kept() {
    return tx('Gizli sekmeden kalıcı kayıt yapılmaz.');
  },
  get bag_full() {
    return tx('Çanta dolu: en çok 500 kopya veya 200 MB saklanır. Eski kopyaları silip yeniden deneyin.');
  },
  get not_watchable() {
    return tx('Bu değer sayfa ilk yüklendiğinde gelmiyor; bu sitede takip kurulamıyor.');
  },
  get no_code_box() {
    return tx('Bu sayfada doğrulama kodu kutusu bulunamadı.');
  },
  get hello_refused() {
    return tx('Parmak izi doğrulanmadı. Ana parolanızı kullanın.');
  },
  get mesh_refused() {
    return tx('Diğer cihaz özet işlerini kabul etmiyor.');
  },
  get mesh_busy() {
    return tx('Diğer cihaz başka bir özetle uğraşıyor.');
  },
  get mesh_failed() {
    return tx('Diğer cihaz özeti hazırlayamadı.');
  },
  get checksum() {
    return tx('İndirilen dosya beklenen dosya değil; silindi. Yeniden deneyin.');
  },
  get disk_full() {
    return tx('Disk dolu: dosya kaydedilemedi. İndirilen dosya duruyor; yer açıp yeniden kaydedin.');
  },
  get folder_gone() {
    return tx('İndirme klasörü bulunamadı veya yazmaya kapalı. İndirilen dosya duruyor; sürücüyü takıp yeniden kaydedin.');
  },
  get speech_unset() {
    return tx('Önce Yerel yardımcı → Sunucu ayarları’na bir ses tanıma sunucusu ekleyin.');
  },
};

export function errorText(code: string, fallback: string): string {
  if (code === 'no_ocr_language') {
    return tx('Windows’ta metin tanıma dili yüklü değil (Ayarlar > Zaman ve dil > Dil ve bölge).');
  }
  return ERRORS[code] ?? fallback;
}

export const CATEGORY_LABEL: Record<Category, string> = {
  get ad() {
    return tx('Reklam');
  },
  get tracker() {
    return tx('İzleyici');
  },
  get fingerprint() {
    return tx('Parmak izi');
  },
  get cookie() {
    return tx('Çerez');
  },
  get malware() {
    return tx('Zararlı');
  },
};

export const DECOY_TITLES: Record<DecoyKind, string> = {
  get news() {
    return tx('Günün Haberleri');
  },
  get weather() {
    return tx('Hava Durumu');
  },
};

export const STRENGTH_LABEL = [mark('Çok zayıf'), mark('Zayıf'), mark('Orta'), mark('İyi'), mark('Mükemmel')] as const;

export const STRENGTH_HINT: Record<string, string> = {
  get too_short() {
    return tx('En az 10 karakter kullanın.');
  },
  get repetitive() {
    return tx('Tekrarlayan karakterler kolay tahmin edilir.');
  },
  get common() {
    return tx('Çok yaygın bir parola veya kelime içeriyor.');
  },
  get weak() {
    return tx('Daha uzun veya daha çeşitli bir parola seçin.');
  },
  get fair() {
    return tx('Kabul edilebilir; uzun bir cümle daha güvenlidir.');
  },
  get good() {
    return tx('İyi bir parola.');
  },
  get excellent() {
    return tx('Tahmin edilmesi çok zor.');
  },
};
