package io.github.gmwester.swaydown

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Canvas
import android.graphics.Outline
import android.graphics.Paint
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.ViewOutlineProvider
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView

/**
 * The saved videos as a list, below something that says what it is there for. Tapped, one plays. [tell] hears
 * how many there are.
 */
@SuppressLint("ViewConstructor", "NotifyDataSetChanged")
class SavedList(private val activity: Activity, private val head: View, private val tell: (Int) -> Unit) : RecyclerView(activity) {
    private val app = activity.application as SwayDown

    /** The one that is on needs no place in the list. */
    var except: String? = null
        set(id) {
            if (field == id) return
            field = id
            news()
        }
    private var shown = emptyList<Saved>()
    private val news: () -> Unit = {
        shown = app.saved.all.filter { it.id != except }
        adapter?.notifyDataSetChanged()
        tell(shown.size)
    }

    init {
        layoutManager = LinearLayoutManager(activity)
        head.layoutParams = LayoutParams(MATCH_PARENT, WRAP_CONTENT)
        adapter = object : Adapter<Holder>() {
            override fun getItemCount() = shown.size + 1
            override fun getItemViewType(place: Int) = if (place == 0) 0 else 1
            override fun onCreateViewHolder(parent: ViewGroup, kind: Int) = Holder(if (kind == 0) head else Row())
            override fun onBindViewHolder(holder: Holder, place: Int) {
                (holder.itemView as? Row)?.show(shown[place - 1])
            }
        }
        clipToPadding = false
    }

    /** Its rows in the colours of now. */
    fun look() = news()

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        app.saved.listen(news)
        news()
    }

    override fun onDetachedFromWindow() {
        app.saved.forget(news)
        super.onDetachedFromWindow()
    }

    private class Holder(view: View) : ViewHolder(view)

    private inner class Row : LinearLayout(activity) {
        private val picture = object : ImageView(activity) {
            private val seen = Paint()
            var share = 0f
            override fun onDraw(canvas: Canvas) {
                super.onDraw(canvas)
                // How much of it has been watched.
                seen.color = app.look.accent
                canvas.drawRect(0f, height - dp(4).toFloat(), width * share, height.toFloat(), seen)
            }
        }.apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            setBackgroundColor(app.look.box)
            clipToOutline = true
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) = outline.setRoundRect(0, 0, view.width, view.height, dp(8).toFloat())
            }
        }
        private val title = line(15f, 2)
        private val facts = line(13f, 2).apply { alpha = 0.7f }
        private var now: Saved? = null

        init {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(8), dp(16), dp(8))
            layoutParams = RecyclerView.LayoutParams(MATCH_PARENT, WRAP_CONTENT)
            val touch = TypedValue().also { context.theme.resolveAttribute(android.R.attr.selectableItemBackground, it, true) }
            setBackgroundResource(touch.resourceId)
            addView(picture, LayoutParams(dp(136), dp(77)))
            addView(
                LinearLayout(activity).apply {
                    orientation = VERTICAL
                    addView(title)
                    addView(facts)
                },
                LayoutParams(0, WRAP_CONTENT, 1f).apply { marginStart = dp(14) },
            )
            setOnClickListener { now?.let(app.pages::openSaved) }
        }

        fun show(saved: Saved) {
            now = saved
            title.text = saved.title
            title.setTextColor(app.look.ink)
            facts.setTextColor(app.look.ink)
            picture.setBackgroundColor(app.look.box)
            facts.text = listOfNotNull(saved.channel, saved.seconds?.let(::clock), saved.playlist).joinToString(", ")
            contentDescription = "${saved.title}, ${facts.text}"
            picture.share = (saved.position / (saved.seconds ?: Double.MAX_VALUE)).toFloat().coerceIn(0f, 1f)
            picture.setImageDrawable(null)
            app.saved.picture(saved) { if (now === saved) picture.setImageBitmap(it) }
        }

        private fun line(size: Float, most: Int) = TextView(activity).apply {
            textSize = size
            maxLines = most
            ellipsize = TextUtils.TruncateAt.END
        }
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
}
