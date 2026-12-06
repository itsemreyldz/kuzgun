import SwiftUI

@main
struct KuzgunApp: App {
    @StateObject private var model: AppModel

    init() {
        let m = AppModel()
        _model = StateObject(wrappedValue: m)
        // Must be registered before launch finishes.
        BackgroundRefresh.register(core: m.core, dataDir: m.dataDir)
    }

    var body: some Scene {
        WindowGroup {
            RootView().environmentObject(model)
        }
    }
}
