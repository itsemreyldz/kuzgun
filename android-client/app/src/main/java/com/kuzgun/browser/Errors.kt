package com.kuzgun.browser

import com.kuzgun.browser.model.mark
import com.kuzgun.browser.model.tx

/** Turkish copy for the stable error codes shared by every client (see `Error::code` in core-vault). */
object Errors {
    private val texts = mapOf(
        "wrong_password" to mark("Parola yanlış veya kasa değiştirilmiş."),
        "empty_password" to mark("Parola boş olamaz."),
        "no_vault" to mark("Bu konumda kasa bulunamadı."),
        "already_exists" to mark("Bu konumda zaten bir kasa var."),
        "corrupted" to mark("Kasa dosyaları bozulmuş ve kurtarılamadı."),
        "unsupported_version" to mark("Kasa daha yeni bir KUZGUN sürümüyle oluşturulmuş. Lütfen uygulamayı güncelleyin."),
        "io" to mark("Depolama hatası. Alanı ve izinleri kontrol edin."),
        "network" to mark("Ağ hatası. Bağlantınızı kontrol edin."),
        "signature" to mark("Güncelleme imzası doğrulanamadı; güvenliğiniz için reddedildi."),
        "invalid_input" to mark("Girilen değer geçersiz."),
        "locked" to mark("Kasa kilitli."),
        "blocked" to mark("Bu adres Kalkan tarafından engellendi."),
        "sync_refused" to mark("Diğer cihaz kodu kabul etmedi veya bağlantıyı kesti."),
        "sync_unreachable" to mark("Diğer cihaza ulaşılamadı. İki cihaz aynı ağda mı?"),
        "expired" to mark("Eşleştirme kodunun süresi doldu."),
    )

    fun text(code: String, fallback: String): String = texts[code]?.let { tx(it) } ?: fallback
}
