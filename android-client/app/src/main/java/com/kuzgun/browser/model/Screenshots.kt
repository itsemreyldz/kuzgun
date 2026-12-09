package com.kuzgun.browser.model

/**
 * Whether the screen may be captured. KUZGUN blocks screenshots, screen recording and the app-switcher thumbnail
 * (the window's `FLAG_SECURE`) unless the user allows them in Settings.
 */
object Screenshots {
    /** Android's `WindowManager.LayoutParams.FLAG_SECURE`. */
    const val MASK = 0x2000

    /** The value for `window.setFlags(value, MASK)`: the flag cleared when [allowed], set when not. */
    fun flags(allowed: Boolean): Int = if (allowed) 0 else MASK
}
