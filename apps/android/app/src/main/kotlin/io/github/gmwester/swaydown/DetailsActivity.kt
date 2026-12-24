package io.github.gmwester.swaydown

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.text.util.Linkify
import android.util.TypedValue
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.core.content.pm.PackageInfoCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import org.mozilla.geckoview.BuildConfig as EngineBuild
import java.text.SimpleDateFormat
import java.util.Locale

/**
 * The switches, and what helps to find out why something did not work. It is reached from the
 * app's icon, so that it opens even when YouTube does not.
 */
class DetailsActivity : ComponentActivity() {
    private val app get() = application as SwayDown

    /** What the programs for downloads say of themselves. */
    private var programs = "Not known yet"

    override fun onCreate(before: Bundle?) {
        super.onCreate(before)
        resources.getBoolean(R.bool.light).let { drawBehindBars(darkClock = it, darkButtons = it) }
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(20))
            // Before Android 9 the first thing that takes the focus gets it, which would be the details, and
            // the page would open scrolled down to them.
            isFocusableInTouchMode = true
            addView(text(getString(R.string.app_name), 24f), MATCH_PARENT, WRAP_CONTENT)
            val (inBar, others) = Switch.here(context).partition { it.inBar }
            for (one in others) addView(switch(one))
            addView(heading(R.string.bar))
            for (one in inBar) addView(switch(one))
            addView(heading(R.string.links))
            addView(text(getString(R.string.links_why), 14f).apply { alpha = 0.7f })
            addView(button(R.string.links_here) { openBy(packageName) }, WRAP_CONTENT, WRAP_CONTENT)
            if (isInstalled(YOUTUBE)) {
                addView(text(getString(R.string.links_there_why), 14f).apply { alpha = 0.7f; setPadding(0, dp(12), 0, 0) })
                addView(button(R.string.links_there) { openBy(YOUTUBE) }, WRAP_CONTENT, WRAP_CONTENT)
            }
            addView(heading(R.string.details))
            addView(text(getString(R.string.details_why), 14f).apply { alpha = 0.7f })
            addView(LinearLayout(context).apply {
                setPadding(0, dp(8), 0, dp(8))
                addView(button(R.string.copy_details) { copy() })
                addView(button(R.string.send_details) { send() })
            })
            addView(text(details(), 12f).apply {
                setTextIsSelectable(true)
                // Starting them all takes a moment.
                app.tools.about { about ->
                    programs = about
                    post { text = details() }
                }
            })
            addView(text(getString(R.string.licence), 14f).apply {
                autoLinkMask = Linkify.WEB_URLS
                text = getString(R.string.licence)
                setPadding(0, dp(32), 0, 0)
            })
        }
        val page = ScrollView(this).apply { addView(column) }
        setContentView(page)
        ViewCompat.setOnApplyWindowInsetsListener(page) { _, insets ->
            val taken = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            page.updatePadding(taken.left, taken.top, taken.right, taken.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    /** What the app is and runs on, and what has happened. Nothing in here says what was watched. */
    private fun details(): String {
        val heldBack = Build.VERSION.SDK_INT >= 28 && getSystemService(ActivityManager::class.java).isBackgroundRestricted
        val saving = getSystemService(PowerManager::class.java).isPowerSaveMode
        val own = packageManager.getPackageInfo(packageName, 0)
        return listOf(
            "${getString(R.string.app_name)} ${own.versionName}, update ${PackageInfoCompat.getLongVersionCode(own)}",
            "Engine ${EngineBuild.MOZILLA_VERSION}, uBlock Origin ${app.engineIfStarted?.blockerVersion ?: "not running"}",
            "Downloads: $programs",
            "Android ${Build.VERSION.RELEASE}, ${Build.MANUFACTURER} ${Build.MODEL}, ${Build.VERSION.SECURITY_PATCH}",
            *Switch.entries.map { "${getString(it.title)}: ${if (app.settings[it]) "on" else "off"}" }.toTypedArray(),
            "Android holds the app back in the background: ${if (heldBack) "yes" else "no"}",
            "Battery saver: ${if (saving) "on" else "off"}",
            *ends().toTypedArray(),
            "",
            app.diary.text(),
        ).joinToString("\n")
    }

    /** Why Android says it ended the app or one of its processes lately. */
    private fun ends(): List<String> {
        if (Build.VERSION.SDK_INT < 30) return emptyList()
        val time = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.ROOT)
        return getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 30).filter { end ->
            // The engine's own processes come and go all the time. Only when that was not planned is it worth a line.
            end.processName == packageName || end.reason !in PLANNED
        }.take(8).map { end ->
            val why = when (end.reason) {
                ApplicationExitInfo.REASON_LOW_MEMORY -> "for lack of memory"
                ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE -> "after a crash"
                ApplicationExitInfo.REASON_ANR -> "because it did not answer"
                ApplicationExitInfo.REASON_USER_REQUESTED, ApplicationExitInfo.REASON_USER_STOPPED -> "as the person wished"
                ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "because it used too much"
                ApplicationExitInfo.REASON_EXIT_SELF -> "by itself"
                else -> "for reason ${end.reason}"
            }
            "Ended ${time.format(end.timestamp)}, ${end.processName.substringAfter(":", "app")}, $why, importance ${end.importance}, ${end.description ?: ""}".trimEnd(',', ' ')
        }
    }

    /** Android's page about which links an app opens. Older versions have it further down on the app's own page. */
    private fun openBy(app: String) {
        val pages = listOfNotNull(
            Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS.takeIf { Build.VERSION.SDK_INT >= 31 },
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Settings.ACTION_SETTINGS,
        )
        for (page in pages) {
            val address = if (page == Settings.ACTION_SETTINGS) null else Uri.fromParts("package", app, null)
            // Some makers have pages of their own instead.
            if (runCatching { startActivity(Intent(page, address)) }.isSuccess) return
        }
    }

    private fun isInstalled(app: String) = runCatching { packageManager.getApplicationInfo(app, 0).enabled }.getOrDefault(false)

    private companion object {
        const val YOUTUBE = "com.google.android.youtube"
        val PLANNED = setOf(ApplicationExitInfo.REASON_EXIT_SELF, ApplicationExitInfo.REASON_USER_REQUESTED, ApplicationExitInfo.REASON_USER_STOPPED)
    }

    private fun copy() {
        getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(getString(R.string.details), details()))
        // Newer versions of Android say so themselves.
        if (Build.VERSION.SDK_INT < 33) Toast.makeText(this, R.string.copied, Toast.LENGTH_SHORT).show()
    }

    private fun send() {
        val message = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, details()).putExtra(Intent.EXTRA_SUBJECT, getString(R.string.app_name))
        startActivity(Intent.createChooser(message, null))
    }

    private fun button(words: Int, press: () -> Unit) = Button(this).apply {
        setText(words)
        isAllCaps = false
        setOnClickListener { press() }
    }

    private fun heading(words: Int) = text(getString(words), 20f).apply { setPadding(0, dp(32), 0, dp(4)) }

    private fun switch(which: Switch) = LinearLayout(this).apply {
        val why = which.why
        orientation = LinearLayout.VERTICAL
        setPadding(0, if (why == null) 0 else dp(20), 0, 0)
        addView(
            android.widget.Switch(context).apply {
                setText(which.title)
                textSize = 17f
                minHeight = dp(48)
                isChecked = app.settings[which]
                setOnCheckedChangeListener { _, on -> app.settings[which] = on }
            },
            MATCH_PARENT,
            WRAP_CONTENT,
        )
        // Clear of the switch itself, so that both read as one.
        if (why != null) addView(text(getString(why), 14f).apply { alpha = 0.7f; setPadding(0, 0, dp(64), 0) })
    }

    private fun text(words: String, size: Float) = TextView(this).apply {
        text = words
        textSize = size
        setTextColor(getColor(R.color.text))
    }

    private fun dp(value: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()
}
