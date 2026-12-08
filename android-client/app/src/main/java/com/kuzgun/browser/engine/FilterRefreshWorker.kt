package com.kuzgun.browser.engine

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.kuzgun.browser.KuzgunApp
import com.kuzgun.browser.device.UpdateNotice
import java.io.File
import java.util.concurrent.TimeUnit
import uniffi.core_vault.KuzgunException

/**
 * Every 6 hours: fetch the signed `latest.json`, verify it (Ed25519 + BLAKE3)
 * and hot-reload a newer filter list; also say when a newer app is out. Works while
 * the vault is locked; the user's "auto update" switch is mirrored by a marker file.
 */
class FilterRefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val app = applicationContext as KuzgunApp
        if (File(app.vaultDir, KuzgunApp.AUTO_UPDATE_OFF_MARKER).exists()) return Result.success()
        // Telling about a new version is best effort; the filter list decides the result.
        runCatching { UpdateNotice.check(app) }
        return try {
            app.core.refreshFilters()
            Result.success()
        } catch (e: KuzgunException.Failed) {
            // Offline / transient network trouble → try again later; anything else
            // (bad signature, corrupt list) is final until the next period.
            if (e.code == "network") Result.retry() else Result.success()
        }
    }

    companion object {
        private const val NAME = "kuzgun-filter-refresh"

        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<FilterRefreshWorker>(6, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, request)
        }
    }
}
