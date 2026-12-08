import SwiftUI
import KuzgunLogic

struct OnboardingView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.kz) private var kz

    @State private var step = 0
    @State private var shield = true
    @State private var cookies = true
    @State private var fingerprint = true
    @State private var autoUpdate = true          // on by default
    @State private var decoy: DecoyKind = .news
    @State private var pw = ""
    @State private var pw2 = ""
    @State private var ack = false

    private let titles = ["Hoş geldiniz", "Gizlilik", "Ana parola"]

    private var problem: String? { pw.isEmpty ? nil : Input.passwordProblem(pw) }
    private var mismatch: Bool { !pw2.isEmpty && pw != pw2 }
    private var canCreate: Bool { !pw.isEmpty && problem == nil && pw == pw2 && ack && !model.busy }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Mono("KUZGUN OS • KURULUM \(step + 1)/\(titles.count) • \(titles[step])", color: kz.accent)
                switch step {
                case 0: welcome
                case 1: privacy
                default: password
                }
                HStack {
                    Button("Geri") { step -= 1 }.disabled(step == 0 || model.busy).frame(minHeight: 44)
                    Spacer()
                    if step < titles.count - 1 {
                        Button(step == 0 ? "Başla" : "Devam") { withAnimation(.easeOut(duration: 0.2)) { step += 1 } }
                            .buttonStyle(PrimaryButtonStyle()).frame(width: 140)
                    }
                }
            }
            .padding(24)
            .glass()
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(tagline).font(.system(size: 28, weight: .semibold)).foregroundStyle(Kz.ink)
            Mono(taglineEN)
            Text("Her şey cihazınızda: kasanız Argon2id ve XChaCha20-Poly1305 ile şifrelenir; sunucu, hesap veya telemetri yoktur.")
                .foregroundStyle(Kz.inkDim)
            Text("Kalkan varsayılan açıktır: izleyiciler, reklamlar, üçüncü taraf çerezler ve parmak izi denemeleri engellenir.")
                .foregroundStyle(Kz.inkDim)
        }
    }

    private var privacy: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Gizlilik varsayılanları").font(.title3).foregroundStyle(Kz.ink)
            Toggle("Kalkan", isOn: $shield).frame(minHeight: 48)
            Toggle("Üçüncü taraf çerezleri engelle", isOn: $cookies).frame(minHeight: 48)
            Toggle("Parmak izi koruması", isOn: $fingerprint).frame(minHeight: 48)
            Toggle("Otomatik güncelleme (imzalı filtre listesi)", isOn: $autoUpdate).frame(minHeight: 48)
            Text("Hayalet Mod kılığı").foregroundStyle(Kz.ink).padding(.top, 8)
            Picker("Hayalet Mod kılığı", selection: $decoy) {
                Text("Haber tarayıcısı").tag(DecoyKind.news)
                Text("Hava durumu").tag(DecoyKind.weather)
            }.pickerStyle(.segmented)
        }
        .tint(kz.accent)
        .foregroundStyle(Kz.ink)
    }

    private var password: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Ana parolanızı belirleyin").font(.title3).foregroundStyle(Kz.ink)
            Text("Parola yalnızca bu cihazda kullanılır. Kurtarma yolu yoktur — kaybederseniz kasa açılamaz.")
                .foregroundStyle(kz.ghost)
            PasswordField(label: "Ana parola", text: $pw, error: problem, textContentType: .newPassword)
            PasswordField(label: "Parolayı doğrulayın", text: $pw2, error: mismatch ? "Parolalar eşleşmiyor." : nil, textContentType: .newPassword)
            Toggle("Parolamı kaybedersem verilerimin kurtarılamayacağını anlıyorum.", isOn: $ack)
                .tint(kz.accent).foregroundStyle(Kz.ink).frame(minHeight: 48)
            if let e = model.error { Text(e).foregroundStyle(kz.ghost) }
            Button {
                let s = Settings(autoUpdate: autoUpdate, shieldEnabled: shield, blockThirdPartyCookies: cookies,
                                 fingerprintGuard: fingerprint, ghostDecoy: decoy)
                model.createVault(password: pw, settings: s)
                pw2 = ""
            } label: {
                Text(model.busy ? "Kasa oluşturuluyor… (Argon2id · 64 MB)" : "Kasayı oluştur")
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(!canCreate)
        }
    }
}

struct UnlockView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.kz) private var kz
    @State private var pw = ""
    @State private var stored = false
    @State private var remember = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("KUZGUN").font(.system(size: 26, weight: .semibold)).foregroundStyle(Kz.ink)
            Text(tagline).foregroundStyle(Kz.inkDim)
            PasswordField(label: "Ana parola", text: $pw, error: model.error, textContentType: .password, onSubmit: submit)
            Button(action: submit) { Text(model.busy ? "Açılıyor… (Argon2id)" : "Kasayı aç") }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(pw.isEmpty || model.busy)
            if stored {
                Button("Face ID veya Touch ID ile aç") { model.unlockWithBiometrics() }
                    .disabled(model.busy).frame(minHeight: 44)
                Button("Biyometriyle açmayı kapat") {
                    Biometrics.forget()
                    stored = false
                }
                .font(.footnote).foregroundStyle(Kz.inkDim).frame(minHeight: 44)
            } else if Biometrics.available {
                Toggle("Bundan sonra Face ID veya Touch ID ile aç", isOn: $remember)
                    .tint(kz.accent).foregroundStyle(Kz.ink).frame(minHeight: 48)
            }
        }
        .onAppear { stored = Biometrics.enabled }
        .padding(24)
        .glass()
        .padding(16)
        .frame(maxHeight: .infinity, alignment: .center)
    }

    private func submit() {
        guard !pw.isEmpty, !model.busy else { return }
        let p = pw
        pw = ""
        model.unlock(password: p, remember: remember)
    }
}

/// Secure field with a visible label, an inline error and a show/hide toggle (≥44pt targets).
struct PasswordField: View {
    let label: String
    @Binding var text: String
    var error: String?
    var textContentType: UITextContentType = .password
    var onSubmit: (() -> Void)?
    @State private var visible = false
    @Environment(\.kz) private var kz

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.footnote).foregroundStyle(Kz.inkDim)
            HStack {
                Group {
                    if visible { TextField(label, text: $text) } else { SecureField(label, text: $text) }
                }
                .textContentType(textContentType)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(onSubmit == nil ? .next : .go)
                .onSubmit { onSubmit?() }
                .foregroundStyle(Kz.ink)
                Button(visible ? "Gizle" : "Göster") { visible.toggle() }
                    .font(.footnote).frame(minWidth: 44, minHeight: 44)
            }
            .padding(.horizontal, 12)
            .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(error == nil ? Kz.line : kz.ghost, lineWidth: 1))
            if let error { Text(error).font(.footnote).foregroundStyle(kz.ghost) }
        }
    }
}
