import Foundation
import SwiftUI
import KuzgunLogic

enum Phase { case booting, onboarding, locked, unlocked }

enum SummaryState: Equatable {
    case idle
    case loading
    case done(title: String?, sentences: [String], wordCount: UInt32)
    case failed(String)
}

@MainActor
final class AppModel: ObservableObject {
    /// Mirrors the desktop/Android marker so the background refresh can honour the setting while the vault is locked.
    static let autoUpdateOffMarker = "auto_update.off"

    let core: KuzgunCore
    let engine: WebEngine
    let dataDir: URL

    @Published var phase: Phase = .booting
    @Published var vault: VaultData?
    @Published var busy = false
    @Published var error: String?
    @Published var toast: String?
    @Published var tabs: [TabState] = []
    @Published var activeTabID: UUID?
    @Published var ghost = false
    @Published var xray = false
    @Published var themeOpen = false
    @Published var ring: CGPoint?
    @Published var stats: ShieldStats?
    @Published var events: [ShieldEventRecord] = []
    @Published var summary: SummaryState = .idle

    private var pollTask: Task<Void, Never>?
    private var lastSeq: UInt64 = 0
    private var pendingURL: String?
    private let maxEvents = 200

    var activeTab: TabState? { tabs.first { $0.id == activeTabID } }

    init() {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        var dir = base.appendingPathComponent("kuzgun", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true // the vault never goes to iCloud/iTunes backups
        try? dir.setResourceValues(values)
        dataDir = dir
        core = KuzgunCore(dataDir: dir.path)
        engine = WebEngine(core: core)
        engine.listener = self
        boot()
    }

    // MARK: lifecycle

    private func boot() {
        if let snap = core.snapshot(), let data = try? VaultJSON.parse(snap.dataJson) {
            Task { await enter(data) }
        } else {
            phase = core.vaultExists() ? .locked : .onboarding
        }
    }

    private func enter(_ data: VaultData) async {
        await apply(data.settings)
        vault = data
        busy = false
        error = nil
        if tabs.isEmpty {
            let t = TabState()
            tabs = [t]
            activeTabID = t.id
        }
        phase = .unlocked
        startPolling()
        if let u = pendingURL {
            pendingURL = nil
            openExternal(u)
        }
    }

    func createVault(password: String, settings: Settings) {
        runVault { [core] in
            let json = try VaultJSON.encode(settings)
            _ = try core.createVault(password: password)
            return try core.updateSettings(settingsJson: json)
        }
    }

    func unlock(password: String, remember: Bool = false) {
        runVault { [core] in
            let snapshot = try core.unlock(password: password)
            if remember { Biometrics.keep(password) }
            return snapshot
        }
    }

    func unlockWithBiometrics() {
        Task {
            guard let password = await Biometrics.password() else { return }
            runVault { [core] in
                do {
                    return try core.unlock(password: password)
                } catch {
                    // A stored password that no longer opens the vault is useless.
                    Biometrics.forget()
                    throw error
                }
            }
        }
    }

    /// Argon2id takes a moment: run it off the main actor.
    private func runVault(_ work: @escaping @Sendable () throws -> VaultSnapshot) {
        busy = true
        error = nil
        Task {
            do {
                let snap = try await Task.detached(priority: .userInitiated, operation: work).value
                await enter(try VaultJSON.parse(snap.dataJson))
            } catch {
                busy = false
                self.error = describe(error)
            }
        }
    }

    func lock() {
        pollTask?.cancel()
        for t in tabs { engine.close(t.id) }
        core.lock()
        lastSeq = 0
        tabs = []
        activeTabID = nil
        vault = nil
        events = []
        stats = nil
        summary = .idle
        xray = false
        themeOpen = false
        ring = nil
        ghost = false
        phase = .locked
    }

    /// An https link handed to us by iOS: opened in a new tab once the vault is unlocked.
    func openExternal(_ url: String) {
        guard phase == .unlocked else { pendingURL = url; return }
        addTab(isPrivate: false)
        navigate(url)
    }

    // MARK: tabs & navigation

    func addTab(isPrivate: Bool) {
        let t = TabState(isPrivate: isPrivate)
        tabs.append(t)
        activeTabID = t.id
    }

    func selectTab(_ id: UUID) { if tabs.contains(where: { $0.id == id }) { activeTabID = id } }

    func closeTab(_ id: UUID) {
        engine.close(id)
        tabs.removeAll { $0.id == id }
        if tabs.isEmpty { tabs = [TabState()] }
        if activeTabID == id || !tabs.contains(where: { $0.id == activeTabID }) { activeTabID = tabs.last?.id }
    }

    func navigate(_ input: String) {
        guard let tab = activeTab else { return }
        guard let url = Input.normalize(input) else { toast = "Geçerli bir adres veya arama terimi girin."; return }
        let verdict = core.shieldCheck(url: url, sourceUrl: nil, resourceType: "document")
        if verdict.blocked { webNavigationBlocked(url: url, category: verdict.category); return }
        patch(tab.id) { $0.url = url; $0.title = Input.title(for: url) }
        if let updated = tabs.first(where: { $0.id == tab.id }) { engine.load(updated, url: url) }
    }

    /// Back button / gesture: returns false when there is nothing left to go back to.
    @discardableResult
    func goBack() -> Bool {
        guard let tab = activeTab else { return false }
        if tab.canGoBack { engine.goBack(tab.id); return true }
        if !tab.url.isEmpty {
            engine.close(tab.id)
            patch(tab.id) { $0.url = ""; $0.title = "Yeni Sekme"; $0.canGoBack = false; $0.loading = false }
            return true
        }
        return false
    }

    func reload() { if let t = activeTab { engine.reload(t.id) } }

    private func patch(_ id: UUID, _ f: (inout TabState) -> Void) {
        guard let i = tabs.firstIndex(where: { $0.id == id }) else { return }
        f(&tabs[i])
    }

    // MARK: X-Ray

    private func startPolling() {
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                if !self.ghost {
                    let core = self.core, after = self.lastSeq
                    let (stats, fresh) = await Task.detached { (core.shieldStats(), core.shieldEventsSince(after: after)) }.value
                    if let m = fresh.map(\.seq).max() { self.lastSeq = max(self.lastSeq, m) }
                    self.stats = stats
                    self.events = Array((self.events + fresh).suffix(self.maxEvents))
                }
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
        }
    }

    // MARK: ghost mode

    func toggleGhost() { setGhost(!ghost) }

    /// The UI flips first (so the morph starts at once); the burn follows.
    func setGhost(_ on: Bool) {
        guard ghost != on else { return }
        if !on { ghost = false; return }
        ghost = true
        xray = false
        themeOpen = false
        ring = nil
        events = []
        stats = nil
        summary = .idle
        lastSeq = 0
        for t in tabs where t.isPrivate { engine.close(t.id) }
        tabs.removeAll { $0.isPrivate }
        if tabs.isEmpty { tabs = [TabState()] }
        if !tabs.contains(where: { $0.id == activeTabID }) { activeTabID = tabs.first?.id }
        let core = self.core
        Task {
            await engine.burn()
            await Task.detached { core.ghostBurn(lockVault: false) }.value
        }
    }

    // MARK: summary

    func summarize() {
        guard let tab = activeTab, !tab.url.isEmpty else { summary = .failed("Özetlenecek bir sayfa açık değil."); return }
        summary = .loading
        let core = self.core, url = tab.url
        Task {
            do {
                let r = try await Task.detached { try core.summarizeUrl(url: url) }.value
                summary = .done(title: r.title, sentences: r.sentences, wordCount: r.wordCount)
            } catch {
                summary = .failed(describe(error))
            }
        }
    }

    // MARK: vault edits

    func saveSettings(_ s: Settings) { edit { try $0.updateSettings(settingsJson: VaultJSON.encode(s)) } }
    func saveTheme(_ t: Theme, done: @escaping () -> Void = {}) { edit({ try $0.updateTheme(themeJson: VaultJSON.encode(t)) }, then: done) }
    func addBookmark(title: String, url: String) { edit { try $0.addBookmark(title: title, url: url) } }
    func removeBookmark(_ b: Bookmark) { edit { try $0.removeBookmark(id: b.id) } }

    private func edit(_ op: @escaping @Sendable (KuzgunCore) throws -> VaultSnapshot, then done: @escaping () -> Void = {}) {
        let core = self.core
        Task {
            do {
                let snap = try await Task.detached { try op(core) }.value
                let data = try VaultJSON.parse(snap.dataJson)
                await apply(data.settings)
                vault = data
                done()
            } catch {
                toast = describe(error)
            }
        }
    }

    func checkFilters() {
        let core = self.core
        Task {
            do {
                let r = try await Task.detached { try core.refreshFilters() }.value
                toast = r.map { "Filtre listesi güncellendi (\($0.rules) kural)." } ?? "Filtre listesi güncel."
            } catch {
                toast = describe(error)
            }
        }
    }

    /// Engine policies + the marker the background refresh reads while the vault is locked.
    private func apply(_ s: Settings) async {
        await engine.apply(s)
        let marker = dataDir.appendingPathComponent(Self.autoUpdateOffMarker)
        if s.autoUpdate { try? FileManager.default.removeItem(at: marker) }
        else { try? Data("off".utf8).write(to: marker) }
    }

    func describe(_ error: Error) -> String {
        if case KuzgunError.Failed(let code, let message) = error { return ErrorText.text(code: code, fallback: message) }
        return error.localizedDescription
    }
}

extension AppModel: WebEngineListener {
    func webLocation(_ tab: UUID, url: String) { patch(tab) { $0.url = url } }
    func webTitle(_ tab: UUID, title: String) { patch(tab) { $0.title = title } }
    func webLoading(_ tab: UUID, loading: Bool) { patch(tab) { $0.loading = loading } }
    func webCanGoBack(_ tab: UUID, canGoBack: Bool) { patch(tab) { $0.canGoBack = canGoBack } }
    func webNavigationBlocked(url: String, category: String?) {
        toast = "Kalkan engelledi\(category.map { " (\($0))" } ?? ""): \(Input.title(for: url))"
    }
    func webLongPress(at point: CGPoint) { if !ghost { ring = point } }
}
