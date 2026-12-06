package com.kuzgun.browser

/** Turkish copy for the stable error codes shared by every client (see `Error::code` in core-vault). */
object Errors {
    private val texts = mapOf(
        "wrong_password" to "Parola yanlış veya kasa değiştirilmiş.",
        "empty_password" to "Parola boş olamaz.",
        "no_vault" to "Bu konumda kasa bulunamadı.",
        "already_exists" to "Bu konumda zaten bir kasa var.",
        "corrupted" to "Kasa dosyaları bozulmuş ve kurtarılamadı.",
        "unsupported_version" to "Kasa daha yeni bir KUZGUN sürümüyle oluşturulmuş. Lütfen uygulamayı güncelleyin.",
        "io" to "Depolama hatası. Alanı ve izinleri kontrol edin.",
        "network" to "Ağ hatası. Bağlantınızı kontrol edin.",
        "signature" to "Güncelleme imzası doğrulanamadı; güvenliğiniz için reddedildi.",
        "invalid_input" to "Girilen değer geçersiz.",
        "locked" to "Kasa kilitli.",
        "blocked" to "Bu adres Kalkan tarafından engellendi.",
    )

    fun text(code: String, fallback: String): String = texts[code] ?: fallback
}
