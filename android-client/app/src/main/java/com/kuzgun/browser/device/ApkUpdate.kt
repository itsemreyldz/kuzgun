package com.kuzgun.browser.device

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.FileProvider
import com.kuzgun.browser.model.Release
import com.kuzgun.browser.model.Releases
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Updates from GitHub Releases. The downloaded file is installed only if it is this
 * app, newer, and signed with the same key as the installed one; Android checks the
 * signature again when installing. Blocking calls: never on the main thread.
 */
class ApkUpdate(private val context: Context) {

    val current: String get() = installed().versionName.orEmpty()

    /** The newest release above the installed one, or `null`. Throws when GitHub cannot be reached. */
    fun check(beta: Boolean): Release? {
        var failure: Exception? = null
        val found = Releases.manifests(beta).mapNotNull { url ->
            try {
                connect(url).inputStream.use { Releases.parse(it.readNBytesCompat(MAX_MANIFEST)) }
            } catch (e: Exception) {
                failure = e
                null
            }
        }
        if (found.isEmpty()) failure?.let { throw it }
        return found.filter { Releases.isNewer(it.version, current) }
            .reduceOrNull { best, next -> if (Releases.isNewer(next.version, best.version)) next else best }
    }

    /** Fetch the APK for this phone; [progress] goes from 0 to 1. */
    fun download(release: Release, progress: (Float) -> Unit): File {
        val name = requireNotNull(Releases.apkName(release.version, Build.SUPPORTED_ABIS))
        val folder = File(context.cacheDir, "updates").apply { mkdirs() }
        folder.listFiles()?.forEach { it.delete() }
        val file = File(folder, name)
        val connection = connect(Releases.apkUrl(release.version, name))
        val total = connection.contentLengthLong
        connection.inputStream.use { input ->
            file.outputStream().use { output ->
                val buffer = ByteArray(64 * 1024)
                var done = 0L
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    done += read
                    check(done <= MAX_APK) { "the download is too large" }
                    output.write(buffer, 0, read)
                    if (total > 0) progress(done.toFloat() / total)
                }
            }
        }
        if (!trusted(file)) {
            file.delete()
            throw SecurityException("the package is not a newer KUZGUN signed with the same key")
        }
        return file
    }

    /** Hand the checked file to Android's installer, which asks the user. */
    fun install(file: File) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        context.startActivity(
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }

    private fun connect(address: String): HttpURLConnection {
        val connection = URL(address).openConnection() as HttpURLConnection
        connection.connectTimeout = 15_000
        connection.readTimeout = 30_000
        connection.setRequestProperty("User-Agent", "KUZGUN")
        check(connection.responseCode == 200) { "HTTP ${connection.responseCode}" }
        check(connection.url.protocol == "https") { "not https" }
        return connection
    }

    private fun java.io.InputStream.readNBytesCompat(limit: Int): String {
        val out = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(8 * 1024)
        while (out.size() <= limit) {
            val read = read(buffer)
            if (read < 0) return out.toString("UTF-8")
            out.write(buffer, 0, read)
        }
        error("the manifest is too large")
    }

    @Suppress("DEPRECATION")
    private val signatureFlag =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

    private fun installed(): PackageInfo = context.packageManager.getPackageInfo(context.packageName, signatureFlag)

    @Suppress("DEPRECATION")
    private fun signers(info: PackageInfo): Set<String> {
        val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.signingInfo?.apkContentsSigners else info.signatures
        return signatures?.map { it.toCharsString() }?.toSet().orEmpty()
    }

    @Suppress("DEPRECATION")
    private fun code(info: PackageInfo): Long =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()

    private fun trusted(file: File): Boolean {
        val found = context.packageManager.getPackageArchiveInfo(file.path, signatureFlag) ?: return false
        val mine = installed()
        return found.packageName == mine.packageName && code(found) >= code(mine) && signers(found).isNotEmpty() && signers(found) == signers(mine)
    }

    private companion object {
        const val MAX_MANIFEST = 256 * 1024
        const val MAX_APK = 400L * 1024 * 1024
    }
}
