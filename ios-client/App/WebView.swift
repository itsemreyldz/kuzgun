import SwiftUI
import WebKit

/// Hosts the engine-owned `WKWebView` of a tab. The web view is created (and kept) by `WebEngine`,
/// so switching tabs never reloads a page.
struct WebPane: UIViewRepresentable {
    let engine: WebEngine
    let tab: TabState

    func makeUIView(context: Context) -> UIView {
        let host = UIView()
        host.backgroundColor = .black
        return host
    }

    func updateUIView(_ host: UIView, context: Context) {
        let wv = engine.webView(for: tab)
        guard wv.superview !== host else { return }
        host.subviews.forEach { $0.removeFromSuperview() }
        wv.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(wv)
        NSLayoutConstraint.activate([
            wv.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            wv.trailingAnchor.constraint(equalTo: host.trailingAnchor),
            wv.topAnchor.constraint(equalTo: host.topAnchor),
            wv.bottomAnchor.constraint(equalTo: host.bottomAnchor),
        ])
    }

    static func dismantleUIView(_ host: UIView, coordinator: ()) {
        host.subviews.forEach { $0.removeFromSuperview() }
    }
}
