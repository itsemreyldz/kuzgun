import SwiftUI
import KuzgunLogic

private struct Article: Identifiable {
    let tag: String, title: String, body: String
    var id: String { title }
}

// Evergreen explainers on purpose: no claims about current events, no invented readings.
private let articles = [
    Article(tag: "Yaşam", title: "Evde su tasarrufu için 10 pratik öneri", body: "Dişlerinizi fırçalarken musluğu kapatmak, bulaşık makinesini tam dolu çalıştırmak ve damlayan muslukları onarmak, yıl boyunca yüzlerce litre suyu korur."),
    Article(tag: "Sağlık", title: "Uykunuzu düzene sokmanın sade yolları", body: "Her gün aynı saatte uyanmak, akşam geç saatlerde ekran ışığını azaltmak ve yatak odasını serin tutmak uyku kalitesini belirgin biçimde artırabilir."),
    Article(tag: "Bahçe", title: "Küçük bahçelerde yetişen kolay sebzeler", body: "Marul, roka, fesleğen ve cherry domates; saksıda da rahatça yetişir. Güneş alan bir balkon ve düzenli sulama çoğu zaman yeterlidir."),
    Article(tag: "Teknoloji", title: "Pil ömrünü uzatmak için telefon alışkanlıkları", body: "Şarjı sürekli yüzde yüze çıkarmamak, aşırı sıcaktan kaçınmak ve kullanılmayan uygulamaları kapatmak pilin yıllar içindeki yıpranmasını yavaşlatır."),
    Article(tag: "Seyahat", title: "Yürüyüş rotası seçerken dikkat edilecekler", body: "Hava koşullarını önceden kontrol edin, yeterli su alın ve rahat bir ayakkabı giyin. Rotanızı bir yakınınızla paylaşmak her zaman iyi bir fikirdir."),
]
private let cities = ["İstanbul", "Ankara", "İzmir", "Bursa", "Antalya", "Trabzon"]

/// Ghost Mode cover story: an ordinary light news / weather reader.
/// Leave it with Ctrl+Shift+X (hardware keyboard) or by long-pressing the masthead.
struct GhostDecoyView: View {
    let kind: DecoyKind
    let onExit: () -> Void

    private let paper = Color(red: 0.965, green: 0.961, blue: 0.949)
    private let ink = Color(red: 0.11, green: 0.098, blue: 0.09)
    private let soft = Color(red: 0.341, green: 0.325, blue: 0.306)   // 7.5:1 on paper
    private let rule = Color(red: 0.839, green: 0.827, blue: 0.82)
    private let brick = Color(red: 0.6, green: 0.106, blue: 0.106)

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { ctx in
            VStack(spacing: 0) {
                HStack {
                    Text(kind == .news ? "Günün Haberleri" : "Hava Durumu")
                        .font(.system(size: 22, weight: .bold, design: .serif)).foregroundStyle(ink)
                        .onLongPressGesture(minimumDuration: 0.8, perform: onExit)
                        .accessibilityAddTraits(.isHeader)
                    Spacer()
                    Text(ctx.date.formatted(.dateTime.weekday(.wide).day().month(.wide).year().locale(Locale(identifier: "tr_TR"))))
                        .font(.caption).foregroundStyle(soft)
                }
                .padding(.horizontal, 16).padding(.vertical, 14)
                .background(Color.white)
                .overlay(alignment: .bottom) { Rectangle().fill(rule).frame(height: 1) }

                ScrollView {
                    if kind == .news {
                        VStack(alignment: .leading, spacing: 0) {
                            ForEach(articles) { a in
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(a.tag.uppercased()).font(.caption2.weight(.semibold)).tracking(1).foregroundStyle(brick)
                                    Text(a.title).font(.system(size: 19, weight: .bold, design: .serif)).foregroundStyle(ink)
                                    Text(a.body).font(.subheadline).foregroundStyle(soft)
                                }
                                .padding(.vertical, 14)
                                Divider().overlay(rule)
                            }
                            Text("© \(Calendar.current.component(.year, from: ctx.date)) Tüm hakları saklıdır.")
                                .font(.caption).foregroundStyle(soft).padding(.vertical, 16)
                        }
                        .padding(.horizontal, 16)
                    } else {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Şehir seçin").font(.system(size: 20, weight: .bold, design: .serif)).foregroundStyle(ink)
                            ForEach(cities, id: \.self) { c in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(c).fontWeight(.medium).foregroundStyle(ink)
                                    Text("Tahmin yükleniyor…").font(.footnote).foregroundStyle(soft)
                                }
                                .frame(maxWidth: .infinity, alignment: .leading).padding(14)
                                .background(Color.white, in: RoundedRectangle(cornerRadius: 10))
                                .overlay(RoundedRectangle(cornerRadius: 10).stroke(rule, lineWidth: 1))
                            }
                            Text("Veriler alınamıyorsa bağlantınızı kontrol edip sayfayı yenileyin.").font(.footnote).foregroundStyle(soft)
                        }
                        .padding(16)
                    }
                }
            }
        }
        .background(paper.ignoresSafeArea())
        .preferredColorScheme(.light)
        .accessibilityLabel("Haber okuyucu")
    }
}
