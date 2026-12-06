import Foundation
import UIKit
import WebKit
import KuzgunLogic

struct TabState: Identifiable, Equatable {
    let id: UUID
    var url: String = ""
    var title: String = "Yeni Sekme"
    var isPrivate: Bool = false
    var canGoBack: Bool = false
    var loading: Bool = false

    init(id: UUID = UUID(), isPrivate: Bool = false) {
        self.id = id
        self.isPrivate = isPrivate
    }
}

/// Callbacks into the app model. Always invoked on the main actor.
@MainActor
protocol WebEngineListener: AnyObject {
    func webLocation(_ tab: UUID, url: String)
    func webTitle(_ tab: UUID, title: String)
    func webLoading(_ tab: UUID, loading: Bool)
    func webCanGoBack(_ tab: UUID, canGoBack: Bool)
    func webNavigationBlocked(url: String, category: String?)
    func webLongPress(at point: CGPoint)
}

/// Owns one `WKWebView` per tab.
///
/// * Every navigation is judged by the Rust shield first (`KuzgunCore.shieldCheck`).
/// * A `WKContentRuleList` blocks third-party cookies natively.
/// * The fingerprint guard from the core is injected into every frame at document start;
///   its probes are reported back to X-Ray through a script message handler.
/// * Private tabs use `WKWebsiteDataStore.nonPersistent()` – nothing touches the disk.
/// * Camera, microphone and motion sensors are always denied.
@MainActor
final class WebEngine: NSObject {
    weak var listener: WebEngineListener?

    private let core: KuzgunCore
    private var views: [UUID: WKWebView] = [:]
    private var observers: [UUID: [NSKeyValueObservation]] = [:]
    private var privateTabs: Set<UUID> = []
    private let privateStore = WKWebsiteDataStore.nonPersistent()

    private var guardEnabled = true
    private var cookieRules: WKContentRuleList?
    private let guardScript: String

    /// Defines `window.__KUZGUN_FP__`, which the core's guard script calls for every probe.
    private static let prelude = """
    (() => { if (window.__KUZGUN_FP__) return;
      const post = (api, href) => { try { window.webkit.messageHandlers.kuzgunFp.postMessage({ api: String(api), href: String(href) }); } catch (_) {} };
      Object.defineProperty(window, '__KUZGUN_FP__', { value: post });
    })();
    """

    private static let cookieRuleJSON = """
    [{"trigger":{"url-filter":".*","load-type":["third-party"]},"action":{"type":"block-cookies"}}]
    """

    init(core: KuzgunCore) {
        self.core = core
        self.guardScript = core.fingerprintGuardScript()
        super.init()
    }

    // MARK: settings

    /// Applies the vault settings. Existing tabs get the new rules immediately; the
    /// guard script takes effect from the next navigation.
    func apply(_ settings: Settings) async {
        guardEnabled = settings.fingerprintGuard
        if settings.blockThirdPartyCookies {
            if cookieRules == nil {
                cookieRules = try? await WKContentRuleListStore.default()
                    .compileContentRuleList(forIdentifier: "kuzgun-cookies", encodedContentRuleList: Self.cookieRuleJSON)
            }
        } else {
            cookieRules = nil
        }
        for wv in views.values {
            let ucc = wv.configuration.userContentController
            ucc.removeAllContentRuleLists()
            if let r = cookieRules { ucc.add(r) }
            installScripts(on: ucc)
        }
    }

    private func installScripts(on ucc: WKUserContentController) {
        ucc.removeAllUserScripts()
        guard guardEnabled else { return }
        ucc.addUserScript(WKUserScript(source: Self.prelude, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        ucc.addUserScript(WKUserScript(source: guardScript, injectionTime: .atDocumentStart, forMainFrameOnly: false))
    }

    // MARK: tabs

    func webView(for tab: TabState) -> WKWebView {
        if let existing = views[tab.id] { return existing }

        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = tab.isPrivate ? privateStore : .default()
        cfg.mediaTypesRequiringUserActionForPlayback = .all
        cfg.allowsInlineMediaPlayback = true
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = false
        cfg.preferences.isFraudulentWebsiteWarningEnabled = true
        let ucc = cfg.userContentController
        ucc.add(WeakScriptHandler(self), name: "kuzgunFp")
        if let r = cookieRules { ucc.add(r) }
        installScripts(on: ucc)

        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.allowsLinkPreview = false
        wv.allowsBackForwardNavigationGestures = true
        wv.isOpaque = false
        wv.backgroundColor = .black
        wv.scrollView.backgroundColor = .black
        if #available(iOS 16.4, *) { wv.isInspectable = false }

        let press = UILongPressGestureRecognizer(target: self, action: #selector(longPressed(_:)))
        press.minimumPressDuration = 0.6
        press.cancelsTouchesInView = false
        press.delegate = self
        wv.addGestureRecognizer(press)

        let id = tab.id
        observers[id] = [
            wv.observe(\.url, options: [.new]) { [weak self] v, _ in
                guard let s = v.url?.absoluteString else { return }
                Task { @MainActor in self?.listener?.webLocation(id, url: s) }
            },
            wv.observe(\.title, options: [.new]) { [weak self] v, _ in
                guard let t = v.title, !t.isEmpty else { return }
                Task { @MainActor in self?.listener?.webTitle(id, title: t) }
            },
            wv.observe(\.isLoading, options: [.new]) { [weak self] v, _ in
                let l = v.isLoading
                Task { @MainActor in self?.listener?.webLoading(id, loading: l) }
            },
            wv.observe(\.canGoBack, options: [.new]) { [weak self] v, _ in
                let b = v.canGoBack
                Task { @MainActor in self?.listener?.webCanGoBack(id, canGoBack: b) }
            },
        ]
        views[id] = wv
        if tab.isPrivate { privateTabs.insert(id) }
        if !tab.url.isEmpty, let u = URL(string: tab.url) { wv.load(URLRequest(url: u)) }
        return wv
    }

    func load(_ tab: TabState, url: String) {
        guard let u = URL(string: url) else { return }
        webView(for: tab).load(URLRequest(url: u))
    }

    func goBack(_ id: UUID) { views[id]?.goBack() }
    func reload(_ id: UUID) { views[id]?.reload() }

    func close(_ id: UUID) {
        guard let wv = views.removeValue(forKey: id) else { return }
        observers.removeValue(forKey: id)
        wv.stopLoading()
        wv.configuration.userContentController.removeScriptMessageHandler(forName: "kuzgunFp")
        wv.removeFromSuperview()
        privateTabs.remove(id)
    }

    /// Ghost Mode "RAM burn": private tabs are destroyed and every stored web datum is wiped.
    func burn() async {
        for id in privateTabs { close(id) }
        let all = WKWebsiteDataStore.allWebsiteDataTypes()
        await WKWebsiteDataStore.default().removeData(ofTypes: all, modifiedSince: .distantPast)
        await privateStore.removeData(ofTypes: all, modifiedSince: .distantPast)
        HTTPCookieStorage.shared.removeCookies(since: .distantPast)
        URLCache.shared.removeAllCachedResponses()
    }

    @objc private func longPressed(_ g: UILongPressGestureRecognizer) {
        guard g.state == .began, let v = g.view else { return }
        listener?.webLongPress(at: g.location(in: v))
    }

    fileprivate func receiveFingerprint(api: String, href: String) {
        // Bounded: a hostile page must not be able to flood the log with huge strings.
        core.shieldReportFingerprint(source: String(href.prefix(512)), api: String(api.prefix(64)))
    }
}

// MARK: - navigation gating

extension WebEngine: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
        let scheme = url.scheme?.lowercased() ?? ""
        if url.absoluteString == "about:blank" { return decisionHandler(.allow) }
        guard scheme == "https" || scheme == "http" else { return decisionHandler(.cancel) } // tel:, file:, javascript: …

        let isMain = navigationAction.targetFrame?.isMainFrame ?? true
        let verdict = core.shieldCheck(
            url: url.absoluteString,
            sourceUrl: isMain ? nil : webView.url?.absoluteString,
            resourceType: isMain ? "document" : "subdocument")
        if verdict.blocked {
            listener?.webNavigationBlocked(url: url.absoluteString, category: verdict.category)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }
}

// MARK: - UI delegate (pop-ups, permissions)

extension WebEngine: WKUIDelegate {
    /// No pop-up windows: the target is opened in the same tab instead (after the shield check).
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
            webView.load(URLRequest(url: url))
        }
        return nil
    }

    @available(iOS 15.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }

    @available(iOS 15.0, *)
    func webView(_ webView: WKWebView, requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }
}

extension WebEngine: UIGestureRecognizerDelegate {
    nonisolated func gestureRecognizer(_ g: UIGestureRecognizer,
                                       shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}

// MARK: - script messages (fingerprint probes)

/// `WKUserContentController` retains its handlers; this proxy keeps the engine from being retained by every web view.
private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    private weak var target: WebEngine?
    init(_ target: WebEngine) { self.target = target }

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let api = body["api"] as? String, let href = body["href"] as? String else { return }
        Task { @MainActor [weak target] in target?.receiveFingerprint(api: api, href: href) }
    }
}
