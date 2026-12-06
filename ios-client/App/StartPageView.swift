import SwiftUI
import KuzgunLogic

/// New-tab surface: live shield numbers, search, settings, bookmarks.
struct StartPageView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.kz) private var kz
    @State private var query = ""
    @State private var bmTitle = ""
    @State private var bmURL = ""

    var body: some View {
        let s = model.stats
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                TextField("Ara veya adres gir", text: $query)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .keyboardType(.webSearch).submitLabel(.go)
                    .onSubmit { model.navigate(query); query = "" }
                    .padding(.horizontal, 12).frame(minHeight: 48)
                    .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .foregroundStyle(Kz.ink)

                Mono("KALKAN • \(s?.enabled == false ? "KAPALI" : "AKTİF") • \(s?.rules ?? 0) KURAL" + (s?.listVersion.map { " • v\($0)" } ?? ""))
                Grid(horizontalSpacing: 8, verticalSpacing: 8) {
                    GridRow {
                        tile("ENGELLENEN", s?.blockedTotal, kz.accent)
                        tile("İZLEYİCİ", s?.trackers, kz.ghost)
                        tile("REKLAM", s?.ads, kz.ghost)
                    }
                    GridRow {
                        tile("PARMAK İZİ", s?.fingerprints, kz.ghost)
                        tile("ÇEREZ", s?.cookies, kz.ghost)
                        tile("ZARARLI", s?.malware, kz.ghost)
                    }
                }

                if let v = model.vault {
                    VStack(alignment: .leading, spacing: 0) {
                        Toggle("Kalkan", isOn: Binding(get: { v.settings.shieldEnabled }, set: { var n = v.settings; n.shieldEnabled = $0; model.saveSettings(n) }))
                            .frame(minHeight: 52)
                        Divider().overlay(Kz.line)
                        Toggle("Otomatik güncelleme (imzalı filtre listesi)", isOn: Binding(get: { v.settings.autoUpdate }, set: { var n = v.settings; n.autoUpdate = $0; model.saveSettings(n) }))
                            .frame(minHeight: 52)
                        Divider().overlay(Kz.line)
                        Button("Filtre listesini şimdi güncelle") { model.checkFilters() }.frame(minHeight: 48)
                    }
                    .tint(kz.accent).foregroundStyle(Kz.ink)
                    .padding(.horizontal, 16).glass()

                    Mono("YER İMLERİ")
                    if v.bookmarks.isEmpty {
                        Text("Henüz yer imi yok. Aşağıdan ekleyin; kasanızda şifreli saklanır.").font(.subheadline).foregroundStyle(Kz.inkDim)
                    }
                    ForEach(v.bookmarks) { b in
                        HStack {
                            Button { model.navigate(b.url) } label: {
                                VStack(alignment: .leading) {
                                    Text(b.title).foregroundStyle(Kz.ink).lineLimit(1)
                                    Mono(Input.title(for: b.url))
                                }
                                .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                            }
                            Button { model.removeBookmark(b) } label: { Image(systemName: "xmark").frame(width: 44, height: 44) }
                                .foregroundStyle(Kz.inkDim)
                                .accessibilityLabel("\(b.title) yer imini sil")
                        }
                        .padding(.leading, 16).glass()
                    }
                    VStack(spacing: 8) {
                        field("Başlık", $bmTitle)
                        field("Adres (https://…)", $bmURL).keyboardType(.URL)
                        Button("Yer imi ekle") { model.addBookmark(title: bmTitle, url: bmURL); bmTitle = ""; bmURL = "" }
                            .buttonStyle(PrimaryButtonStyle()).disabled(bmURL.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
            }
            .padding(16)
        }
        .background(Color.black)
    }

    private func field(_ label: String, _ text: Binding<String>) -> some View {
        TextField(label, text: text)
            .textInputAutocapitalization(.never).autocorrectionDisabled()
            .padding(.horizontal, 12).frame(minHeight: 48)
            .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .foregroundStyle(Kz.ink)
    }

    private func tile(_ label: String, _ value: UInt64?, _ tone: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Mono(label)
            Text("\(value ?? 0)").font(.system(size: 24, design: .monospaced)).foregroundStyle(tone)
        }
        .padding(12).frame(maxWidth: .infinity, alignment: .leading).glass()
    }
}
