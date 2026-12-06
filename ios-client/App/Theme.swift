import SwiftUI
import KuzgunLogic

/// Liquid Obsidian palette. Accent / ghost / glass opacity come from the vault's Theme Studio settings.
struct KzColors: Equatable {
    var accent = Color(hex: "#00FFB4", fallback: .green)      // Quantum Mint
    var ghost = Color(hex: "#FF2A5F", fallback: .red)         // Laser Crimson
    var glassOpacity = 0.72

    init() {}
    init(_ t: Theme) {
        accent = Color(hex: t.accent, fallback: KzColors().accent)
        ghost = Color(hex: t.ghostAccent, fallback: KzColors().ghost)
        glassOpacity = min(max(t.glassOpacity, 0.3), 0.95)
    }
}

enum Kz {
    static let ink = Color(red: 0.957, green: 0.957, blue: 0.965)
    static let inkDim = Color(red: 0.631, green: 0.631, blue: 0.678)   // 7.9:1 on black
    static let line = Color.white.opacity(0.08)
    static let surface = Color(red: 0.043, green: 0.043, blue: 0.055)
}

extension Color {
    init(hex: String, fallback: Color) {
        if let c = parseHexColor(hex) { self = Color(red: c.r, green: c.g, blue: c.b) } else { self = fallback }
    }
}

private struct KzKey: EnvironmentKey { static let defaultValue = KzColors() }
extension EnvironmentValues {
    var kz: KzColors {
        get { self[KzKey.self] }
        set { self[KzKey.self] = newValue }
    }
}

/// Glass: rgba(18,18,22,α) over a blurred backdrop + 1px hairline.
struct Glass: ViewModifier {
    @Environment(\.kz) private var kz
    var radius: CGFloat = 16

    func body(content: Content) -> some View {
        content
            .background {
                RoundedRectangle(cornerRadius: radius, style: .continuous)
                    .fill(.ultraThinMaterial)
                    .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous)
                        .fill(Color(red: 18 / 255, green: 18 / 255, blue: 22 / 255).opacity(kz.glassOpacity)))
                    .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).stroke(Kz.line, lineWidth: 1))
            }
    }
}

extension View {
    func glass(radius: CGFloat = 16) -> some View { modifier(Glass(radius: radius)) }
}

/// `NODE #00418 • XCHACHA20 ACTIVE • 0 LEAKS` style telemetry line.
struct Mono: View {
    let text: String
    var color: Color = Kz.inkDim
    init(_ text: String, color: Color = Kz.inkDim) { self.text = text; self.color = color }

    var body: some View {
        Text(text.uppercased())
            .font(.system(size: 11, design: .monospaced))
            .tracking(0.9)
            .foregroundStyle(color)
            .lineLimit(1)
    }
}

struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.kz) private var kz
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(Color.black)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(kz.accent.opacity(enabled ? (configuration.isPressed ? 0.8 : 1) : 0.35), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

let tagline = "İz Bırakma. Görünmez Kal."
let taglineEN = "Zero Trace. Pure Speed."
