import Foundation

/// Turkish copy for the stable error codes shared by every client (see `Error::code` in core-vault).
public enum ErrorText {
    private static let texts: [String: String] = [
        "wrong_password": "Parola yanlış veya kasa değiştirilmiş.",
        "empty_password": "Parola boş olamaz.",
        "no_vault": "Bu konumda kasa bulunamadı.",
        "already_exists": "Bu konumda zaten bir kasa var.",
        "corrupted": "Kasa dosyaları bozulmuş ve kurtarılamadı.",
        "unsupported_version": "Kasa daha yeni bir KUZGUN sürümüyle oluşturulmuş. Lütfen uygulamayı güncelleyin.",
        "io": "Depolama hatası. Alanı ve izinleri kontrol edin.",
        "network": "Ağ hatası. Bağlantınızı kontrol edin.",
        "signature": "Güncelleme imzası doğrulanamadı; güvenliğiniz için reddedildi.",
        "invalid_input": "Girilen değer geçersiz.",
        "locked": "Kasa kilitli.",
        "blocked": "Bu adres Kalkan tarafından engellendi.",
    ]

    public static func text(code: String, fallback: String) -> String { texts[code] ?? fallback }
}
