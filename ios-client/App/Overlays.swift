import SwiftUI
import KuzgunLogic

// MARK: - radial command ring

private enum RingItem: CaseIterable {
    case privateTab, summarize, xray, ghost
}

/// Opens at the long-pressed point (or the page centre from the toolbar). Tap a segment to run it; tap outside to dismiss.
struct RadialCommandRing: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.kz) private var kz
    let center: CGPoint
    let bounds: CGSize
    @State private var open = false

    private let radius = 104.0
    private let itemSize = 64.0

    private func entry(_ i: RingItem) -> (label: String, symbol: String, tone: Color) {
        switch i {
        case .privateTab: return ("Yeni Gizli Sekme", "plus.circle", kz.accent)
        case .summarize: return ("Sayfayı Özetle", "sparkles", kz.accent)
        case .xray: return (model.xray ? "X-Ray Kapat" : "X-Ray Aç", "eye", kz.accent)
        case .ghost: return ("Hayalet Mod (RAM Yak)", "eye.slash", kz.ghost)
        }
    }

    var body: some View {
        let items = RingItem.allCases
        let c = Radial.clamp(.init(x: center.x, y: center.y), radius: radius + itemSize / 2, margin: 8, width: bounds.width, height: bounds.height)
        let pos = Radial.positions(count: items.count, radius: open ? radius : 0)

        ZStack {
            Color.black.opacity(0.4).ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture { model.ring = nil }
                .accessibilityLabel("Halkayı kapat")
                .accessibilityAddTraits(.isButton)
            ForEach(Array(items.enumerated()), id: \.offset) { i, item in
                let e = entry(item)
                Button { run(item) } label: {
                    Image(systemName: e.symbol).font(.title2).foregroundStyle(e.tone)
                        .frame(width: itemSize, height: itemSize)
                        .glass(radius: itemSize / 2)
                }
                .accessibilityLabel(e.label)
                .position(x: c.x + pos[i].x, y: c.y + pos[i].y)
            }
            // legend, so the icon-only buttons are never ambiguous
            VStack(alignment: .leading, spacing: 2) {
                ForEach(items, id: \.self) { Mono(entry($0).label, color: Kz.ink) }
            }
            .padding(10).glass(radius: 12)
            .position(x: min(max(c.x, 110), max(110, bounds.width - 110)), y: min(c.y + radius + itemSize + 24, bounds.height - 40))
        }
        .onAppear { withAnimation(.spring(response: 0.25, dampingFraction: 0.7)) { open = true } }
    }

    private func run(_ item: RingItem) {
        model.ring = nil
        switch item {
        case .privateTab: model.addTab(isPrivate: true)
        case .summarize: model.summarize()
        case .xray: model.xray.toggle()
        case .ghost: model.setGhost(true)
        }
    }
}

// MARK: - X-Ray

private let categoryLabel = ["ad": "REKLAM", "tracker": "İZLEYİCİ", "fingerprint": "PARMAK İZİ", "cookie": "ÇEREZ", "malware": "ZARARLI"]

struct XRaySheet: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.kz) private var kz
    @State private var only: String?

    private var shown: [ShieldEventRecord] {
        let list = only.map { k in model.events.filter { $0.kind == k } } ?? model.events
        return Array(list.reversed().prefix(100))
    }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 8) {
                Mono("X-RAY CANLI", color: kz.ghost)
                Mono("\(model.stats?.blockedTotal ?? 0) engellendi • \(model.stats?.rules ?? 0) kural")
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        chip("Tümü \(model.events.count)", selected: only == nil) { only = nil }
                        ForEach(["tracker", "ad", "fingerprint"], id: \.self) { k in
                            chip("\(categoryLabel[k] ?? k) \(model.events.filter { $0.kind == k }.count)", selected: only == k) { only = only == k ? nil : k }
                        }
                    }
                }
                if shown.isEmpty {
                    Text("Bu oturumda engellenen öğe yok. Kalkan \(model.stats?.enabled == false ? "kapalı." : "aktif ve izliyor.")")
                        .foregroundStyle(Kz.inkDim).padding(.vertical, 24)
                    Text("iOS'ta alt kaynak engelleme WebKit'e bırakılır; burada gezinti engelleri ve parmak izi denemeleri listelenir.")
                        .font(.footnote).foregroundStyle(Kz.inkDim)
                    Spacer()
                } else {
                    List(shown, id: \.seq) { e in row(e).listRowBackground(Color.clear).listRowSeparator(.hidden) }
                        .listStyle(.plain)
                }
            }
            .padding(.horizontal, 16)
            .background(Color.black)
            .navigationTitle("X-Ray").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Kapat") { model.xray = false } } }
        }
        .presentationDetents([.medium, .large])
        .environment(\.kz, kz)
        .preferredColorScheme(.dark)
    }

    private func chip(_ text: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(text).font(.footnote).padding(.horizontal, 12).frame(minHeight: 36)
                .background(selected ? kz.accent.opacity(0.25) : Color.white.opacity(0.06), in: Capsule())
                .overlay(Capsule().stroke(selected ? kz.accent : Kz.line, lineWidth: 1))
        }
        .foregroundStyle(Kz.ink)
    }

    private func row(_ e: ShieldEventRecord) -> some View {
        let time = Date(timeIntervalSince1970: Double(e.tsMs) / 1000).formatted(date: .omitted, time: .standard)
        let host = Input.host(e.target)
        return VStack(alignment: .leading, spacing: 2) {
            HStack { Mono(categoryLabel[e.kind] ?? e.kind, color: kz.ghost); Spacer(); Mono(time) }
            Text(e.kind == "fingerprint" || host.isEmpty ? e.target : host).font(.footnote).foregroundStyle(Kz.ink).lineLimit(2)
            Mono(e.rule)
        }
        .padding(10).glass(radius: 12)
    }
}

// MARK: - summary

struct SummaryCard: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.kz) private var kz

    var body: some View {
        if model.summary != .idle {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    VStack(alignment: .leading) {
                        Mono("YEREL ÖZET", color: kz.accent)
                        Text(heading).font(.footnote).foregroundStyle(Kz.inkDim).lineLimit(1)
                    }
                    Spacer()
                    Button { model.summary = .idle } label: { Image(systemName: "xmark").frame(width: 44, height: 44) }
                        .foregroundStyle(Kz.inkDim).accessibilityLabel("Özeti kapat")
                }
                switch model.summary {
                case .loading:
                    Text("Sayfa cihazınızda okunuyor ve özetleniyor…").foregroundStyle(Kz.inkDim)
                case .failed(let m):
                    Text(m).foregroundStyle(kz.ghost)
                case .done(_, let sentences, let words):
                    if sentences.isEmpty {
                        Text("Bu sayfada özetlenecek kadar düz metin bulunamadı.").foregroundStyle(Kz.inkDim)
                    } else {
                        ScrollView { VStack(alignment: .leading, spacing: 6) { ForEach(sentences, id: \.self) { Text("• \($0)").foregroundStyle(Kz.ink) } } }
                            .frame(maxHeight: 260)
                    }
                    Mono("\(words) kelime • sunucu yok")
                case .idle:
                    EmptyView()
                }
            }
            .padding(16).glass().padding(12)
        }
    }

    private var heading: String {
        if case .done(let title?, _, _) = model.summary { return title }
        return Input.title(for: model.activeTab?.url ?? "")
    }
}

// MARK: - theme studio

private struct Preset: Identifiable { let name: String; let accent: String; let ghost: String; var id: String { name } }
private let presets = [
    Preset(name: "Soğuk Zümrüt", accent: "#10B981", ghost: "#E11D48"),
    Preset(name: "Çelik Mavisi", accent: "#38BDF8", ghost: "#E11D48"),
    Preset(name: "Kehribar", accent: "#F59E0B", ghost: "#E11D48"),
    Preset(name: "Grafit Mor", accent: "#A78BFA", ghost: "#E11D48"),
]

struct ThemeStudio: View {
    @EnvironmentObject private var model: AppModel
    let saved: Theme
    @State private var draft: Theme

    init(saved: Theme) { self.saved = saved; _draft = State(initialValue: saved) }

    var body: some View {
        let kz = KzColors(draft)
        NavigationStack {
            Form {
                Section("Renk") {
                    ForEach(presets) { p in
                        Button {
                            draft.accent = p.accent; draft.accentAuto = false; draft.ghostAccent = p.ghost
                        } label: {
                            HStack {
                                Circle().fill(Color(hex: p.accent, fallback: .white)).frame(width: 16, height: 16)
                                Text(p.name)
                                Spacer()
                                if draft.accent.caseInsensitiveCompare(p.accent) == .orderedSame { Image(systemName: "checkmark") }
                            }
                            .frame(minHeight: 44)
                        }
                        .foregroundStyle(Kz.ink)
                    }
                }
                Section("Cam opaklığı \(Int((draft.glassOpacity * 100).rounded()))%") {
                    Slider(value: $draft.glassOpacity, in: 0.3...0.95).tint(kz.accent)
                }
                Section("Önizleme") {
                    HStack {
                        Mono("NODE #00418 • XCHACHA20 ACTIVE")
                        Spacer()
                        Text("Kalkan").font(.caption.weight(.semibold)).foregroundStyle(.black)
                            .padding(.horizontal, 10).padding(.vertical, 4).background(kz.accent, in: Capsule())
                    }
                    .padding(8).glass(radius: 12).environment(\.kz, kz)
                }
            }
            .scrollContentBackground(.hidden).background(Color.black)
            .navigationTitle("Tema Stüdyosu").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Vazgeç") { model.themeOpen = false } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Kaydet") { model.saveTheme(draft) { model.themeOpen = false } }.disabled(draft == saved)
                }
            }
        }
        .preferredColorScheme(.dark)
        .tint(kz.accent)
    }
}
