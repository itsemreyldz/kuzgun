package com.kuzgun.browser

import android.Manifest
import android.app.PictureInPictureParams
import android.app.role.RoleManager
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import android.os.Bundle
import android.provider.MediaStore
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.fragment.app.FragmentActivity
import com.kuzgun.browser.device.Capture
import com.kuzgun.browser.device.DropFiles
import com.kuzgun.browser.device.MediaPlayback
import com.kuzgun.browser.device.ShakeSensor
import com.kuzgun.browser.device.VoiceInput
import com.kuzgun.browser.model.DecoyKind
import com.kuzgun.browser.model.Screenshots
import com.kuzgun.browser.model.tx
import com.kuzgun.browser.ui.BrowserScreen
import com.kuzgun.browser.ui.GhostDecoy
import com.kuzgun.browser.ui.Kz
import com.kuzgun.browser.ui.KuzgunTheme
import com.kuzgun.browser.ui.OnboardingScreen
import com.kuzgun.browser.openScanner
import com.kuzgun.browser.ui.Phone
import com.kuzgun.browser.ui.UnlockScreen
import com.kuzgun.browser.ui.toColors

/** A [FragmentActivity] because the system's biometric prompt needs one. */
class MainActivity : FragmentActivity(), Phone {
    private val vm: KuzgunViewModel by viewModels()
    private val voiceInput by lazy { VoiceInput(this) }
    private val shake by lazy { ShakeSensor(this) { vm.shred() } }
    private var wantsQr = false

    private val camera = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val picture: Bitmap? = Capture.take(this)
        if (result.resultCode == RESULT_OK && picture != null) {
            if (wantsQr) vm.readQr(picture) else vm.keepScan(picture)
        }
    }
    private val microphone = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) vm.listen(voiceInput) else vm.toast(tx("Mikrofon izni verilmedi."))
    }
    private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            vm.openScanner()
        } else {
            // The camera app needs no permission: the code is photographed instead.
            vm.toast(tx("Kamera izni verilmedi; QR kodunu fotoğraflayarak okutun."))
            photograph(qr = true)
        }
    }
    private val browserRole = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { }
    private val notifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    /** A photo or file chosen to send to the computer (KUZGUN Drop). */
    private val dropFile = registerForActivityResult(ActivityResultContracts.GetContent()) { uri -> uri?.let(::shareFile) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // No screenshots, no screen recording, blank thumbnail in the app switcher, unless the user allowed them.
        applyScreenshots(vm.prefs.allowScreenshots)
        enableEdgeToEdge()
        handleIntent(intent)
        setContent { Root(vm, this) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent?) {
        if (intent?.action == Intent.ACTION_SEND) return handleShare(intent)
        val data: Uri = intent?.data ?: return
        if (intent.action == Intent.ACTION_VIEW && (data.scheme == "https" || data.scheme == "http")) vm.openExternal(data.toString())
    }

    /** Something another app shared with KUZGUN: it goes to the computer, if the user connects one. */
    private fun handleShare(intent: Intent) {
        val stream: Uri? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_STREAM)
        if (stream != null) return shareFile(stream)
        intent.getStringExtra(Intent.EXTRA_TEXT)?.let(vm::shared)
    }

    private fun shareFile(uri: Uri) {
        lifecycleScope.launch {
            val copy = withContext(Dispatchers.IO) { DropFiles.copyIn(this@MainActivity, uri) }
            if (copy != null) vm.sharedFile(copy.first, copy.second) else vm.toast(tx("Bu dosya gönderilemedi."))
        }
    }

    override fun pickDropFile() = dropFile.launch("*/*")

    override fun copyText(text: String) {
        val clipboard = getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager
        clipboard.setPrimaryClip(android.content.ClipData.newPlainText("KUZGUN", text))
    }

    override fun onResume() {
        super.onResume()
        if (vm.prefs.shakeToShred) shake.start()
    }

    override fun onPause() {
        // Before anything else can happen to the process.
        vm.saveSession()
        shake.stop()
        voiceInput.stop()
        super.onPause()
    }

    override fun onStop() {
        if (!vm.prefs.backgroundPlayback) vm.engine.silence()
        super.onStop()
    }

    /** Leaving with a video on screen keeps it playing in a small floating window. */
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        val s = vm.state.value
        if (s.playing && s.fullScreen && vm.prefs.backgroundPlayback && packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
            runCatching { enterPictureInPictureMode(PictureInPictureParams.Builder().build()) }
        }
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        vm.setPictureInPicture(isInPictureInPictureMode)
    }

    override fun onDestroy() {
        if (isFinishing) MediaPlayback.end(this)
        super.onDestroy()
    }

    // ── Phone ──

    override fun exit() = finish()

    override fun exitAndRemove() = finishAndRemoveTask()

    private val launcherEntry get() = android.content.ComponentName(this, "com.kuzgun.browser.LauncherEntry")

    override fun launcherVisible(): Boolean =
        packageManager.getComponentEnabledSetting(launcherEntry) != PackageManager.COMPONENT_ENABLED_STATE_DISABLED

    override fun setLauncherVisible(visible: Boolean) {
        val state = if (visible) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
        packageManager.setComponentEnabledSetting(launcherEntry, state, PackageManager.DONT_KILL_APP)
    }

    private fun photograph(qr: Boolean) {
        wantsQr = qr
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(MediaStore.EXTRA_OUTPUT, Capture.destination(this))
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        runCatching { camera.launch(intent) }.onFailure { vm.toast(tx("Kamera uygulaması bulunamadı.")) }
    }

    override fun scanQr() {
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) vm.openScanner()
        else cameraPermission.launch(Manifest.permission.CAMERA)
    }

    override fun scanDocument() = photograph(qr = false)

    override fun voice() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) vm.listen(voiceInput)
        else microphone.launch(Manifest.permission.RECORD_AUDIO)
    }

    override fun defaultBrowser() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val roles = getSystemService(RoleManager::class.java)
            when {
                roles.isRoleHeld(RoleManager.ROLE_BROWSER) -> vm.toast(tx("KUZGUN zaten varsayılan tarayıcınız."))
                roles.isRoleAvailable(RoleManager.ROLE_BROWSER) -> browserRole.launch(roles.createRequestRoleIntent(RoleManager.ROLE_BROWSER))
            }
        } else {
            runCatching { startActivity(Intent(android.provider.Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) }
        }
    }

    override fun allowNotices() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) notifications.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    override fun restart() = recreate()

    override fun allowScreenshots(on: Boolean) {
        vm.prefs.allowScreenshots = on
        applyScreenshots(on)
    }

    /** Clear the window's secure flag when screenshots are allowed, apply it again when they are not. */
    private fun applyScreenshots(allowed: Boolean) = window.setFlags(Screenshots.flags(allowed), Screenshots.MASK)

    override fun shakeToShred(on: Boolean) {
        vm.prefs.shakeToShred = on
        if (on) shake.start() else shake.stop()
    }
}

@Composable
private fun Root(vm: KuzgunViewModel, activity: MainActivity) {
    val state by vm.state.collectAsState()
    val colors = remember(state.vault?.theme) { state.vault?.theme?.toColors() ?: com.kuzgun.browser.ui.KzColors() }
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(state.toast) {
        state.toast?.let {
            snackbar.showSnackbar(it)
            vm.toast(null)
        }
    }

    KuzgunTheme(colors) {
        Box(
            Modifier
                .fillMaxSize()
                .background(Kz.Black)
                // Ctrl+Shift+X: Ghost Mode, from anywhere (hardware keyboards).
                .onPreviewKeyEvent { e ->
                    val hit = e.type == KeyEventType.KeyDown && e.key == Key.X && e.isCtrlPressed && e.isShiftPressed
                    if (hit && state.phase == Phase.Unlocked) vm.toggleGhost()
                    hit && state.phase == Phase.Unlocked
                },
        ) {
            // 0.2 s morph between the real UI and the decoy.
            AnimatedContent(
                targetState = state.ghost && state.phase == Phase.Unlocked,
                transitionSpec = { fadeIn(tween(200)) togetherWith fadeOut(tween(200)) },
                label = "ghost",
            ) { ghost ->
                if (ghost) {
                    GhostDecoy(state.vault?.settings?.ghostDecoy ?: DecoyKind.News, onExit = { vm.setGhost(false) })
                } else {
                    when (state.phase) {
                        Phase.Booting -> Box(Modifier.fillMaxSize().background(Kz.Black))
                        Phase.Onboarding -> OnboardingScreen(state.busy, state.error, vm::createVault)
                        Phase.Locked -> UnlockScreen(state.busy, state.error, biometric(vm, activity))
                        Phase.Unlocked -> BrowserScreen(vm, state, activity)
                    }
                }
            }
            SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
        }
    }
}

/** The lock screen's two ways in: the password, or a finger or face that releases it. */
private fun biometric(vm: KuzgunViewModel, activity: FragmentActivity) = com.kuzgun.browser.ui.UnlockActions(
    password = { password, remember ->
        vm.unlock(password) {
            if (remember) activity.runOnUiThread { vm.quickUnlock.seal(activity, password) { ok -> if (!ok) vm.toast(tx("Biyometriyle açma kurulamadı.")) } }
        }
    },
    stored = vm.quickUnlock.enabled && vm.quickUnlock.available(activity),
    offer = vm.quickUnlock.available(activity),
    withBiometric = {
        vm.quickUnlock.open(activity) { password ->
            // A password that no longer opens the vault is worth nothing.
            if (password != null) vm.unlock(password, refused = vm.quickUnlock::forget) {}
        }
    },
)
