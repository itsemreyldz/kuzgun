import SwiftUI
import KuzgunLogic

struct RootView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.scenePhase) private var scenePhase

    private var showGhost: Bool { model.ghost && model.phase == .unlocked }

    var body: some View {
        let kz = model.vault.map { KzColors($0.theme) } ?? KzColors()
        ZStack {
            Color.black.ignoresSafeArea()
            Group {
                if showGhost {
                    GhostDecoyView(kind: model.vault?.settings.ghostDecoy ?? .news) { model.setGhost(false) }
                        .transition(.opacity)
                } else {
                    switch model.phase {
                    case .booting: Color.black
                    case .onboarding: OnboardingView().transition(.opacity)
                    case .locked: UnlockView().transition(.opacity)
                    case .unlocked: BrowserView().transition(.opacity)
                    }
                }
            }
            // Ghost Mode morph: 0.2 s.
            .animation(.easeInOut(duration: 0.2), value: showGhost)

            // Ctrl+Shift+X from a hardware keyboard (iPad / Mac Catalyst / Magic Keyboard).
            Button("Hayalet Mod") { if model.phase == .unlocked { model.toggleGhost() } }
                .keyboardShortcut("x", modifiers: [.control, .shift])
                .opacity(0).frame(width: 0, height: 0).accessibilityHidden(true)

            // Blank the app-switcher snapshot and anything shown while inactive.
            if scenePhase != .active { Color.black.ignoresSafeArea().overlay { Mono("KUZGUN", color: kz.accent) } }
        }
        .environment(\.kz, kz)
        .tint(kz.accent)
        .preferredColorScheme(.dark)
        .overlay(alignment: .bottom) { toastView }
        .onChange(of: scenePhase) { phase in
            if phase == .active {
                let core = model.core, dir = model.dataDir
                Task.detached(priority: .utility) { BackgroundRefresh.run(core: core, dataDir: dir) } // network: never on the main thread
            }
            if phase == .background { BackgroundRefresh.schedule() }
        }
        .onOpenURL { url in if let target = Self.target(of: url) { model.openExternal(target) } }
    }

    /// `kuzgun://open?url=https%3A%2F%2Fexample.com` → the https target. Only https is ever accepted.
    private static func target(of url: URL) -> String? {
        guard url.scheme == "kuzgun",
              let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "url" })?.value,
              q.lowercased().hasPrefix("https://") else { return nil }
        return q
    }

    @ViewBuilder private var toastView: some View {
        if let t = model.toast {
            Text(t).font(.footnote).foregroundStyle(Kz.ink)
                .padding(.horizontal, 14).padding(.vertical, 10).glass(radius: 12).padding(.bottom, 56)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .task(id: t) {
                    try? await Task.sleep(nanoseconds: 3_500_000_000)
                    if model.toast == t { model.toast = nil }
                }
                .accessibilityAddTraits(.updatesFrequently)
        }
    }
}
