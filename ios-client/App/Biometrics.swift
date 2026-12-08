import Foundation
import LocalAuthentication
import Security

/// Face ID / Touch ID unlock: the master password sits in the keychain behind the
/// biometrics enrolled today. The iPhone passcode never opens it, and adding a face
/// or finger voids it, so the master password is asked again.
enum Biometrics {
    private static var query: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "com.kuzgun.browser.quick-unlock",
            kSecAttrAccount as String: "master",
        ]
    }

    static var available: Bool {
        LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
    }

    /// Whether something is stored; asking never prompts.
    static var enabled: Bool {
        let context = LAContext()
        context.interactionNotAllowed = true
        var ask = query
        ask[kSecUseAuthenticationContext as String] = context
        let status = SecItemCopyMatching(ask as CFDictionary, nil)
        return status == errSecSuccess || status == errSecInteractionNotAllowed
    }

    static func keep(_ password: String) {
        forget()
        guard available,
              let access = SecAccessControlCreateWithFlags(
                  nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet, nil)
        else { return }
        var item = query
        item[kSecAttrAccessControl as String] = access
        item[kSecValueData as String] = Data(password.utf8)
        SecItemAdd(item as CFDictionary, nil)
    }

    static func forget() {
        SecItemDelete(query as CFDictionary)
    }

    /// `nil` when the person was not confirmed; the password field stays.
    static func password() async -> String? {
        let context = LAContext()
        // No "Enter Passcode" button: the fallback is KUZGUN's own password field.
        context.localizedFallbackTitle = ""
        let confirmed = try? await context.evaluatePolicy(
            .deviceOwnerAuthenticationWithBiometrics, localizedReason: "KUZGUN kasasını açmak için")
        guard confirmed == true else { return nil }
        var ask = query
        ask[kSecUseAuthenticationContext as String] = context
        ask[kSecReturnData as String] = true
        var found: CFTypeRef?
        guard SecItemCopyMatching(ask as CFDictionary, &found) == errSecSuccess, var data = found as? Data else { return nil }
        defer { data.resetBytes(in: 0..<data.count) }
        return String(data: data, encoding: .utf8)
    }
}
