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
        Lang.load(assets.open("lang.json").bufferedReader().use { it.readText() }, resources.configuration.locales[0].language)
        // Private app storage; excluded from backups (see data_extraction_rules.xml).
        vaultDir = File(filesDir, "kuzgun").apply { mkdirs() }
        core = KuzgunCore(vaultDir.absolutePath)
        engine = BrowserEngine(this, core)
        // Filter lists hot-reload in the background (Ed25519-verified manifest).
        FilterRefreshWorker.schedule(this)
    }

    companion object {
        /** Mirrors the desktop marker: lets background jobs honour the setting while the vault is locked. */
        const val AUTO_UPDATE_OFF_MARKER = "auto_update.off"
    }
}
