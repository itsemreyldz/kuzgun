package com.kuzgun.browser

import android.content.Intent
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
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
import com.kuzgun.browser.model.DecoyKind
import com.kuzgun.browser.ui.BrowserScreen
import com.kuzgun.browser.ui.GhostDecoy
import com.kuzgun.browser.ui.Kz
import com.kuzgun.browser.ui.KuzgunTheme
import com.kuzgun.browser.ui.OnboardingScreen
import com.kuzgun.browser.ui.UnlockScreen
import com.kuzgun.browser.ui.toColors

class MainActivity : ComponentActivity() {
    private val vm: KuzgunViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // No screenshots, no screen recording, blank thumbnail in the app switcher.
        window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        handleIntent(intent)
        setContent { Root(vm) { finish() } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (intent.action == Intent.ACTION_VIEW && data.scheme == "https") vm.openExternal(data.toString())
    }
}

@Composable
private fun Root(vm: KuzgunViewModel, exitApp: () -> Unit) {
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
                        Phase.Locked -> UnlockScreen(state.busy, state.error, vm::unlock)
                        Phase.Unlocked -> BrowserScreen(vm, state, exitApp)
                    }
                }
            }
            SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
        }
    }
}
