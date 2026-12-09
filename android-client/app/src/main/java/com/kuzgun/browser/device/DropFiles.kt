package com.kuzgun.browser.device

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import com.kuzgun.browser.model.DropLogic
import java.io.File

/**
 * Files for KUZGUN Drop. What is about to be sent is copied into the app's cache first (the core reads a path, and
 * another app's content address may not outlive the screen); what arrives is written to the cache and only then
 * handed to the phone's Downloads. Both folders are emptied when the Drop screen closes.
 */
object DropFiles {
    /** The same limit as the computer's. */
    const val MAX_BYTES = 200L * 1024 * 1024

    private fun folder(context: Context, name: String) = File(context.cacheDir, name).apply { mkdirs() }

    fun incoming(context: Context): File = folder(context, "drop-in")

    /** A file another app shared, copied for sending: its path and the name to show; `null` if it cannot be read or is too big. */
    fun copyIn(context: Context, uri: Uri): Pair<File, String>? {
        val resolver = context.contentResolver
        val shown = runCatching {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
        }.getOrNull()
        val name = DropLogic.fileName(shown ?: uri.lastPathSegment.orEmpty())
        val target = File(folder(context, "drop-out"), name)
        return runCatching {
            resolver.openInputStream(uri)?.use { input ->
                target.outputStream().use { out ->
                    val buffer = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        total += read
                        if (total > MAX_BYTES) error("too big")
                        out.write(buffer, 0, read)
                    }
                }
                target to name
            }
        }.getOrNull().also { if (it == null) target.delete() }
    }

    /** Move a received file into Downloads. Returns where it is, for the user. */
    fun saveToDownloads(context: Context, file: File, name: String): String {
        val safe = DropLogic.fileName(name)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, safe)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: error("Downloads is not writable")
            resolver.openOutputStream(uri)?.use { out -> file.inputStream().use { it.copyTo(out) } } ?: error("Downloads is not writable")
            file.delete()
            return "${Environment.DIRECTORY_DOWNLOADS}/$safe"
        }
        // Before Android 10 a public folder needs a storage permission this app does not ask for.
        val target = File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), safe)
        file.copyTo(target, overwrite = true)
        file.delete()
        return target.path
    }

    fun clear(context: Context) {
        File(context.cacheDir, "drop-in").deleteRecursively()
        File(context.cacheDir, "drop-out").deleteRecursively()
    }
}
