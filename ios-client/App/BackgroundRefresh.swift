import BackgroundTasks
import Foundation

/// Hot-reloads the signed filter list in the background (BGAppRefreshTask) and whenever the app returns to the foreground.
/// The core verifies Ed25519 + BLAKE3 before anything is applied; the user's "auto update" switch is mirrored by a marker file.
enum BackgroundRefresh {
    static let taskID = "com.kuzgun.browser.filter-refresh"

    static func register(core: KuzgunCore, dataDir: URL) {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: taskID, using: nil) { task in
            schedule()
            let work = Task.detached {
                run(core: core, dataDir: dataDir)
                task.setTaskCompleted(success: true)
            }
            task.expirationHandler = { work.cancel() }
        }
    }

    static func schedule() {
        let req = BGAppRefreshTaskRequest(identifier: taskID)
        req.earliestBeginDate = Date(timeIntervalSinceNow: 6 * 3600)
        try? BGTaskScheduler.shared.submit(req)
    }

    /// Returns quietly on any failure; the next period retries.
    static func run(core: KuzgunCore, dataDir: URL) {
        if FileManager.default.fileExists(atPath: dataDir.appendingPathComponent(AppModel.autoUpdateOffMarker).path) { return }
        _ = try? core.refreshFilters()
    }
}
