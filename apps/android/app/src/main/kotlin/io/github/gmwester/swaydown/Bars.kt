package io.github.gmwester.swaydown

import android.app.Activity
import android.graphics.Color
import android.os.Build
import android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
import android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
import androidx.core.view.WindowCompat

/**
 * Draws behind the phone's clock and its buttons, which are dark on light or light on dark. The library
 * has something for that, but it goes back to the colours it was given first whenever the phone is turned.
 */
@Suppress("DEPRECATION")
fun Activity.drawBehindBars(darkClock: Boolean, darkButtons: Boolean) {
    WindowCompat.setDecorFitsSystemWindows(window, false)
    window.statusBarColor = Color.TRANSPARENT
    window.navigationBarColor = Color.TRANSPARENT
    if (Build.VERSION.SDK_INT >= 29) {
        window.isStatusBarContrastEnforced = false
        window.isNavigationBarContrastEnforced = false
    }
    if (Build.VERSION.SDK_INT >= 28) {
        val around = if (Build.VERSION.SDK_INT >= 30) LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS else LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = around }
    }
    WindowCompat.getInsetsController(window, window.decorView).apply {
        isAppearanceLightStatusBars = darkClock
        isAppearanceLightNavigationBars = darkButtons
    }
}
