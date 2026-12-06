package com.kuzgun.browser.engine

import android.app.Application
import com.kuzgun.browser.model.Tab
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.ContentBlocking
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSessionSettings
import org.mozilla.geckoview.StorageController
import uniffi.core_vault.KuzgunCore

/**
 * Thin wrapper over GeckoView.
 *
 * * Every top-level navigation is judged by the Rust shield first.
 * * Gecko's own strict tracking protection does sub-resource blocking; every
 *   block it reports is mirrored into the shield's X-Ray log.
 * * Sessions of private tabs use Gecko's private mode (no disk, no history).
 * * Pages can never obtain camera/microphone/location/notification access.
 */
class BrowserEngine(private val app: Application, private val core: KuzgunCore) {

    interface Listener {
        fun onLocation(tabId: String, url: String)
        fun onTitle(tabId: String, title: String)
        fun onLoading(tabId: String, loading: Boolean)
        fun onCanGoBack(tabId: String, canGoBack: Boolean)
        fun onNavigationBlocked(url: String, category: String?)
        /** Long-press on page content (screen coordinates) → open the radial ring. */
        fun onLongPress(x: Float, y: Float)
    }

    var listener: Listener? = null

    private var blockThirdPartyCookies = true
    private var runtimeOrNull: GeckoRuntime? = null
    private val sessions = LinkedHashMap<String, GeckoSession>()
    private val privateTabs = HashSet<String>()
    private val currentUrl = HashMap<String, String>()

    private fun runtime(): GeckoRuntime = runtimeOrNull ?: GeckoRuntime.create(app, runtimeSettings()).also {
        runtimeOrNull = it
    }

    private fun cookieBehavior() =
        if (blockThirdPartyCookies) ContentBlocking.CookieBehavior.ACCEPT_FIRST_PARTY
        else ContentBlocking.CookieBehavior.ACCEPT_ALL

    private fun runtimeSettings(): GeckoRuntimeSettings = GeckoRuntimeSettings.Builder()
        .aboutConfigEnabled(false)
        .remoteDebuggingEnabled(false)
        .consoleOutput(false)
        .javaScriptEnabled(true)
        .contentBlocking(
            ContentBlocking.Settings.Builder()
                .antiTracking(ContentBlocking.AntiTracking.STRICT)
                .enhancedTrackingProtectionLevel(ContentBlocking.EtpLevel.STRICT)
                .cookieBehavior(cookieBehavior())
                // Safe Browsing would send URL hashes to a third party: off.
                .safeBrowsing(ContentBlocking.SafeBrowsing.NONE)
                .build(),
        )
        .build()

    /** Apply the vault's cookie policy (takes effect for new loads). */
    fun applyPolicy(blockThirdPartyCookies: Boolean) {
        this.blockThirdPartyCookies = blockThirdPartyCookies
        runtimeOrNull?.settings?.contentBlocking?.setCookieBehavior(cookieBehavior())
    }

    /** The Gecko session for [tab], created on first use. */
    fun session(tab: Tab): GeckoSession = sessions.getOrPut(tab.id) { newSession(tab) }

    fun load(tab: Tab, url: String) {
        val s = session(tab)
        currentUrl[tab.id] = url
        s.loadUri(url)
    }

    fun goBack(tabId: String) {
        sessions[tabId]?.goBack()
    }

    fun reload(tabId: String) {
        sessions[tabId]?.reload()
    }

    fun close(tabId: String) {
        sessions.remove(tabId)?.close()
        privateTabs.remove(tabId)
        currentUrl.remove(tabId)
    }

    /**
     * Ghost Mode "RAM burn" for the engine: private sessions are closed and
     * all stored web data (cookies, cache, site storage) is cleared.
     */
    fun burn() {
        privateTabs.toList().forEach(::close)
        runtime().storageController.clearData(StorageController.ClearFlags.ALL)
    }

    private fun newSession(tab: Tab): GeckoSession {
        val settings = GeckoSessionSettings.Builder().usePrivateMode(tab.isPrivate).build()
        val session = GeckoSession(settings)
        if (tab.isPrivate) privateTabs.add(tab.id)
        val id = tab.id

        session.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onLoadRequest(
                session: GeckoSession,
                request: GeckoSession.NavigationDelegate.LoadRequest,
            ): GeckoResult<AllowOrDeny>? {
                val uri = request.uri
                val webScheme = uri.startsWith("https://", true) || uri.startsWith("http://", true)
                if (!webScheme && uri != "about:blank") {
                    return GeckoResult.fromValue(AllowOrDeny.DENY) // file:, content:, intent:, javascript: …
                }
                if (webScheme) {
                    val verdict = core.shieldCheck(uri, null, "document")
                    if (verdict.blocked) {
                        listener?.onNavigationBlocked(uri, verdict.category)
                        return GeckoResult.fromValue(AllowOrDeny.DENY)
                    }
                }
                return GeckoResult.fromValue(AllowOrDeny.ALLOW)
            }

            override fun onNewSession(session: GeckoSession, uri: String): GeckoResult<GeckoSession>? {
                // No pop-up windows: open the target in this tab instead.
                if (core.shieldCheck(uri, currentUrl[id], "document").blocked) {
                    listener?.onNavigationBlocked(uri, null)
                } else {
                    session.loadUri(uri)
                }
                return null
            }

            override fun onLocationChange(
                session: GeckoSession,
                url: String?,
                perms: MutableList<GeckoSession.PermissionDelegate.ContentPermission>,
                hasUserGesture: Boolean,
            ) {
                if (url != null) {
                    currentUrl[id] = url
                    listener?.onLocation(id, url)
                }
            }

            override fun onCanGoBack(session: GeckoSession, canGoBack: Boolean) {
                listener?.onCanGoBack(id, canGoBack)
            }
        }

        session.progressDelegate = object : GeckoSession.ProgressDelegate {
            override fun onPageStart(session: GeckoSession, url: String) {
                listener?.onLoading(id, true)
            }

            override fun onPageStop(session: GeckoSession, success: Boolean) {
                listener?.onLoading(id, false)
            }
        }

        session.contentDelegate = object : GeckoSession.ContentDelegate {
            override fun onTitleChange(session: GeckoSession, title: String?) {
                if (!title.isNullOrBlank()) listener?.onTitle(id, title)
            }

            override fun onContextMenu(
                session: GeckoSession,
                screenX: Int,
                screenY: Int,
                element: GeckoSession.ContentDelegate.ContextElement,
            ) {
                listener?.onLongPress(screenX.toFloat(), screenY.toFloat())
            }
        }

        session.permissionDelegate = object : GeckoSession.PermissionDelegate {
            override fun onContentPermissionRequest(
                session: GeckoSession,
                perm: GeckoSession.PermissionDelegate.ContentPermission,
            ): GeckoResult<Int>? = GeckoResult.fromValue(GeckoSession.PermissionDelegate.ContentPermission.VALUE_DENY)
        }

        session.contentBlockingDelegate = object : ContentBlocking.Delegate {
            override fun onContentBlocked(session: GeckoSession, event: ContentBlocking.BlockEvent) {
                val category = event.antiTrackingCategory
                val kind = when {
                    category and ContentBlocking.AntiTracking.FINGERPRINTING != 0 -> "fingerprint"
                    category and ContentBlocking.AntiTracking.AD != 0 -> "ad"
                    else -> "tracker"
                }
                try {
                    core.shieldReportBlock(kind, event.uri, currentUrl[id], "gecko: enhanced tracking protection")
                } catch (_: Exception) {
                    // X-Ray is best effort; never break page loading over telemetry.
                }
            }
        }

        session.open(runtime())
        if (tab.url.isNotEmpty()) {
            currentUrl[id] = tab.url
            session.loadUri(tab.url)
        }
        return session
    }
}
