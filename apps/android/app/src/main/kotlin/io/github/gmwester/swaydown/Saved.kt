package io.github.gmwester.swaydown

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import kotlin.math.max

/** A video on this phone, as the list of downloads describes it. */
class Saved(
    val id: String,
    val title: String,
    val channel: String?,
    val seconds: Double?,
    /** What was saved, in a few words. */
    val label: String,
    /** Android's address of the file. */
    val file: String,
    val picture: String?,
    /** Where the person stopped watching, in seconds. */
    val position: Double,
    /** Where its chapters begin, in seconds. */
    val chapters: List<Double>,
    val playlist: String?,
    /** What comes after and before it in its playlist. */
    val next: String?,
    val previous: String?,
)

/** The saved videos that are still there, newest first. The extension keeps the list and tells what is new. */
class SavedVideos(private val app: SwayDown) {
    private val listeners = mutableSetOf<() -> Unit>()
    var all: List<Saved> = emptyList()
        private set

    fun tell(news: JSONArray) {
        all = List(news.length()) { read(news.getJSONObject(it)) }
        listeners.toList().forEach { it() }
    }

    fun find(id: String?) = all.find { it.id == id }

    fun listen(listener: () -> Unit) {
        listeners += listener
    }

    fun forget(listener: () -> Unit) {
        listeners -= listener
    }

    private fun read(one: JSONObject): Saved {
        fun word(name: String) = if (one.isNull(name)) null else one.getString(name)
        return Saved(
            id = one.getString("id"),
            title = one.getString("title"),
            channel = word("channel"),
            seconds = if (one.isNull("seconds")) null else one.getDouble("seconds"),
            label = one.getString("label"),
            file = one.getString("file"),
            picture = word("picture"),
            position = one.optDouble("position", 0.0),
            chapters = one.getJSONArray("chapters").let { all -> List(all.length(), all::getDouble) },
            playlist = word("playlist"),
            next = word("next"),
            previous = word("previous"),
        )
    }

    // Their pictures

    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val pictures = LruCache<String, Bitmap>(80)

    /** Small ones for lists, from the files kept beside the videos. */
    fun picture(saved: Saved, then: (Bitmap?) -> Unit) {
        val path = saved.picture ?: return then(null)
        pictures[path]?.let { return then(it) }
        worker.execute {
            val picture = smallPicture(path, WIDE)
            if (picture != null) pictures.put(path, picture)
            main.post { then(picture) }
        }
    }

    private companion object {
        const val WIDE = 480
    }
}

/** A picture from a file, at least so many dots wide if it is that large at all. */
fun smallPicture(path: String, wide: Int): Bitmap? {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, size)
    return BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = max(1, size.outWidth / wide).takeHighestOneBit() })
}
