import SwiftUI
import KuzgunLogic

struct BrowserView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.kz) private var kz
    @State private var paneSize: CGSize = .zero
    @State private var address = ""
    @FocusState private var addressFocused: Bool

    private var node: String { Telemetry.nodeId(model.dataDir.path) }

    var body: some View {
        VStack(spacing: 0) {
            topBar
            if model.activeTab?.loading == true { ProgressView().progressViewStyle(.linear).tint(kz.accent) }
            GeometryReader { geo in
                ZStack(alignment: .bottom) {
                    if let tab = model.activeTab {
                        if tab.url.isEmpty {
                            StartPageView()
                        } else {
                            WebPane(engine: model.engine, tab: tab).id(tab.id)
                        }
                    }
                    SummaryCard()
                    if let p = model.ring {
                        RadialCommandRing(center: p, bounds: geo.size)
                    }
                }
                .onAppear { paneSize = geo.size }
                .onChange(of: geo.size) { paneSize = $0 }
            }
            statusBar
        }
        .sheet(isPresented: $model.xray) { XRaySheet() }
        .sheet(isPresented: $model.themeOpen) {
            if let t = model.vault?.theme { ThemeStudio(saved: t) }
        }
        .onChange(of: model.activeTab?.url) { url in if !addressFocused { address = url ?? "" } }
        .onChange(of: model.activeTabID) { _ in address = model.activeTab?.url ?? "" }
    }

    // MARK: top bar

    private var topBar: some View {
        VStack(spacing: 2) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(model.tabs) { t in tabChip(t) }
                    toolButton("plus", "Yeni sekme") { model.addTab(isPrivate: false) }
                    toolButton("plus.circle", "Yeni gizli sekme", tint: kz.ghost) { model.addTab(isPrivate: true) }
                }
                .padding(.horizontal, 4)
            }
            HStack(spacing: 2) {
                if let t = model.activeTab, t.canGoBack || !t.url.isEmpty {
                    toolButton("chevron.backward", "Geri") { model.goBack() }
                }
                TextField("Ara veya adres gir", text: $address)
                    .font(.system(.subheadline, design: .monospaced))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.webSearch)
                    .submitLabel(.go)
                    .focused($addressFocused)
                    .onSubmit { model.navigate(address); addressFocused = false }
                    .padding(.horizontal, 12).frame(minHeight: 44)
                    .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .foregroundStyle(Kz.ink)
                if model.activeTab?.url.isEmpty == false {
                    toolButton("arrow.clockwise", "Yenile") { model.reload() }
                }
            }
            .padding(.horizontal, 4)
            HStack {
                toolButton("sparkles", "Sayfayı özetle") { model.summarize() }
                toolButton("eye", "X-Ray aç/kapat", tint: model.xray ? kz.accent : Kz.inkDim) { model.xray.toggle() }
                toolButton("circle.dashed", "Komut halkası") { model.ring = CGPoint(x: paneSize.width / 2, y: paneSize.height / 2) }
                toolButton("paintpalette", "Tema Stüdyosu") { model.themeOpen = true }
                toolButton("eye.slash", "Hayalet Mod", tint: kz.ghost) { model.setGhost(true) }
                toolButton("lock", "Kasayı kilitle") { model.lock() }
            }
            .frame(maxWidth: .infinity)
        }
        .padding(.vertical, 2)
        .glass(radius: 0)
    }

    private func tabChip(_ t: TabState) -> some View {
        let selected = t.id == model.activeTabID
        return HStack(spacing: 6) {
            Circle().fill(t.isPrivate ? kz.ghost : kz.accent).frame(width: 8, height: 8)
            Text((t.isPrivate ? "Gizli · " : "") + t.title)
                .font(.footnote).lineLimit(1)
                .foregroundStyle(selected ? Kz.ink : Kz.inkDim)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button { model.closeTab(t.id) } label: {
                Image(systemName: "xmark").font(.caption2).frame(width: 32, height: 44)
            }
            .accessibilityLabel("\(t.title) sekmesini kapat")
            .foregroundStyle(Kz.inkDim)
        }
        .padding(.leading, 10)
        .frame(width: 150, height: 44)
        .background(selected ? Color.white.opacity(0.1) : .clear, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .contentShape(Rectangle())
        .onTapGesture { model.selectTab(t.id) }
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func toolButton(_ symbol: String, _ label: String, tint: Color = Kz.inkDim, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).frame(width: 44, height: 44)
        }
        .foregroundStyle(tint)
        .accessibilityLabel(label)
    }

    private var statusBar: some View {
        HStack {
            Mono("NODE #\(node) • XCHACHA20 ACTIVE • \(model.stats?.blockedTotal ?? 0) BLOCKED")
            Spacer()
            Mono(model.stats?.enabled == false ? "KALKAN KAPALI" : "0 LEAKS", color: kz.accent)
        }
        .padding(.horizontal, 12).padding(.vertical, 8)
        .glass(radius: 0)
    }
}
