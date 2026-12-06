import Foundation

/// Address-bar and password rules, identical to shared-ui/src/lib/url.ts and the Android `Input` object.
public enum Input {
    public static let searchURL = "https://duckduckgo.com/?q="
    public static let minPasswordLength = 10

    private static let domain = try! NSRegularExpression(
        pattern: "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,}(?::\\d{1,5})?(?:[/?#].*)?$",
        options: [.caseInsensitive])
    private static let local = try! NSRegularExpression(
        pattern: "^(?:localhost|\\d{1,3}(?:\\.\\d{1,3}){3})(?::\\d{1,5})?(?:[/?#].*)?$",
        options: [.caseInsensitive])
    private static let anyScheme = try! NSRegularExpression(pattern: "^[a-z][a-z0-9+.-]*:", options: [.caseInsensitive])
    private static let hostPort = try! NSRegularExpression(pattern: "^[^/\\s]+:\\d{1,5}(?:[/?#]|$)")
    private static let httpScheme = try! NSRegularExpression(pattern: "^https?://", options: [.caseInsensitive])

    private static func matches(_ re: NSRegularExpression, _ s: String) -> Bool {
        re.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil
    }

    /// Typed text → an http(s) URL or a search query. `javascript:`, `file:` and every
    /// other scheme are treated as search text and never navigated.
    public static func normalize(_ raw: String) -> String? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return nil }
        if matches(httpScheme, text) { return parseHTTP(text) }
        if matches(anyScheme, text) && !matches(hostPort, text) { return search(text) }
        if matches(local, text) { return parseHTTP("http://" + text) }
        if !text.contains(where: \.isWhitespace) && matches(domain, text) { return parseHTTP("https://" + text) }
        return search(text)
    }

    private static func search(_ text: String) -> String {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        return searchURL + (text.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")
    }

    private static func parseHTTP(_ candidate: String) -> String? {
        guard let comps = URLComponents(string: candidate),
              let scheme = comps.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let host = comps.host, !host.isEmpty else { return nil }
        return comps.string
    }

    public static func host(_ url: String) -> String { URLComponents(string: url)?.host ?? "" }

    public static func title(for url: String) -> String {
        var h = host(url)
        if h.hasPrefix("www.") { h.removeFirst(4) }
        return h.isEmpty ? url : h
    }

    private static let common = [
        "password", "parola", "sifre", "şifre", "123456", "qwerty", "letmein", "admin", "kuzgun",
        "iloveyou", "welcome", "istanbul", "ankara",
    ]

    /// `nil` when the master password is acceptable, otherwise a Turkish reason.
    public static func passwordProblem(_ pw: String) -> String? {
        let scalars = pw.unicodeScalars.count
        if scalars < minPasswordLength { return "En az \(minPasswordLength) karakter olmalı." }
        let lower = pw.lowercased()
        if scalars < 16 && common.contains(where: { lower.contains($0) }) {
            return "Çok tahmin edilebilir; daha uzun, kişisel bir cümle seçin."
        }
        if Set(pw.unicodeScalars).count <= 3 { return "Çok tekrarlı; farklı karakterler kullanın." }
        return nil
    }
}
