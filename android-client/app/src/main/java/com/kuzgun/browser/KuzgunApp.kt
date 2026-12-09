package com.kuzgun.browser

import android.app.Application
import com.kuzgun.browser.engine.BrowserEngine
import com.kuzgun.browser.engine.FilterRefreshWorker
import com.kuzgun.browser.model.Lang
import java.io.File
import uniffi.core_vault.KuzgunCore

/**
 * Process-wide singletons: the Rust core (vault session + shield) and the
 * Gecko engine. Both outlive activity recreation.
 */
class KuzgunApp : Application() {
    lateinit var vaultDir: File
        private set
    lateinit var core: KuzgunCore
        private set
    lateinit var engine: BrowserEngine
        private set

    override fun onCreate() {
        super.onCreate()
        // GeckoView runs page content, the GPU and its crash helper in their own processes, and each one
        // starts this class too. They need none of the vault, the engine or the jobs: WorkManager is not even
        // set up there, so touching it killed every content process and no page could ever draw.
        if (!isMainProcess()) return
        val chosen = com.kuzgun.browser.device.DevicePrefs(this).language
        Lang.load(assets.open("lang.json").bufferedReader().use { it.readText() }, chosen.ifEmpty { resources.configuration.locales[0].language })
        // Private app storage; excluded from backups (see data_extraction_rules.xml).
        vaultDir = File(filesDir, "kuzgun").apply { mkdirs() }
        core = KuzgunCore(vaultDir.absolutePath)
        engine = BrowserEngine(this, core)
        // Filter lists hot-reload in the background (Ed25519-verified manifest).
        FilterRefreshWorker.schedule(this)
    }

    private fun isMainProcess(): Boolean =
        if (android.os.Build.VERSION.SDK_INT >= 28) getProcessName() == packageName
        else java.io.File("/proc/self/cmdline").readText().substringBefore(Char(0)) == packageName

    companion object {
        /** Mirrors the desktop marker: lets background jobs honour the setting while the vault is locked. */
        const val AUTO_UPDATE_OFF_MARKER = "auto_update.off"
    }
}
