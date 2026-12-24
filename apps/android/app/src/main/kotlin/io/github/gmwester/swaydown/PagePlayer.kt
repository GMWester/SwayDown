package io.github.gmwester.swaydown

import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.SettableFuture
import java.io.ByteArrayOutputStream
import kotlin.concurrent.thread

/**
 * What the pages play, the way Android's lock screen, headphones and cars know a player. SwayDown's part
 * beside a page tells what happens there and passes orders on. The engine offers to do that itself, but
 * version 162 sometimes takes a video for something nobody can control. Only one page makes a sound: the
 * one that started last.
 */
@OptIn(UnstableApi::class)
class PagePlayer(private val app: SwayDown) : SimpleBasePlayer(Looper.getMainLooper()) {
    private val main = Handler(Looper.getMainLooper())

    val sounds = Role.entries.associateWith { Sound(it) }

    /** The page that started last. */
    private var current = sounds.getValue(Role.BROWSE)

    /**
     * Whether Android should know of a player. Between two videos the page has none for a moment.
     * Whoever goes quiet then loses the place in the foreground, and gets it back only on the display.
     */
    private var shown = false
    private val quiet = Runnable {
        shown = false
        invalidateState()
    }

    /** An order the page has not followed yet. Until then nobody is told that it has. */
    private var order: SettableFuture<Any?>? = null

    /** For what the app itself shows of it. */
    var changed: () -> Unit = {}

    fun pausePage() = current.order("pause")

    /** Ends what a page plays. The controls go with it, if they were its own. */
    fun quiet(role: Role) {
        val sound = sounds.getValue(role)
        sound.order("pause")
        if (current === sound) app.stopPlaying()
    }

    /** The phone's sound goes to somebody else for a moment, or comes back. */
    fun interrupt(lost: Boolean) = current.interrupt(lost)

    /** What one page plays, as SwayDown's part beside it tells. */
    inner class Sound(private val role: Role) {
        /** Whether its picture moves. It may be silent. */
        var moving = false
            private set

        /** Whether it is to be heard right now. */
        var playing = false
            private set
        var title: String? = null
            private set
        var channel: String? = null
            private set
        var picture: ByteArray? = null
            private set
        var next = false
            private set
        var previous = false
            private set

        /** In milliseconds, or unknown for a live broadcast. */
        var length = C.TIME_UNSET
            private set
        var speed = 1f
            private set
        var position: PositionSupplier = PositionSupplier.ZERO
            private set

        /** The picture that is on its way or there already. */
        private var wanted: String? = null

        /** Somebody else needs the sound for a moment. After that it goes on by itself. */
        var interrupted = false
            private set

        /** How the video is doing, with times in seconds. */
        fun video(moving: Boolean, sound: Boolean, at: Double, length: Double?, speed: Float) {
            // It was closed before it had begun.
            if (moving && role == Role.WATCH && app.pages.shown == Shown.NONE) return order("pause")
            this.length = if (length != null && length > 0) (length * 1000).toLong() else C.TIME_UNSET
            this.speed = if (speed > 0) speed else 1f
            position = supplier((at * 1000).toLong(), moving)
            val playing = moving && sound
            val starts = playing && !this.playing
            val before = current
            if (starts) {
                current = this
                if (before !== this && before.playing) before.order("pause")
            }
            if (current === this) {
                if (playing) shown = true
                main.removeCallbacks(quiet)
            }
            now(moving, playing)
            if (starts) app.startedPlaying(role)
        }

        /** There is no video on the page, for a moment or for good. */
        fun empty() {
            now(moving = false, playing = false)
            if (current !== this) return
            main.removeCallbacks(quiet)
            main.postDelayed(quiet, NEXT_VIDEO)
        }

        /** What the page says about its video. */
        fun about(title: String, channel: String, address: String?, next: Boolean, previous: Boolean) {
            this.title = title.ifEmpty { null }
            this.channel = channel.ifEmpty { null }
            this.next = next
            this.previous = previous
            if (address != wanted) {
                wanted = address
                picture = null
                if (address != null) app.engine.picture(address) { bitmap ->
                    // The picture of the video before may arrive later than the one of this video.
                    if (wanted != address) return@picture
                    picture = ByteArrayOutputStream().apply { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, this) }.toByteArray()
                    tell()
                }
            }
            tell()
        }

        /** The same of a saved video, whose picture is a file. */
        fun saved(title: String, channel: String?, picture: String?, next: Boolean, previous: Boolean) {
            about(title, channel.orEmpty(), null, next, previous)
            wanted = picture ?: return
            thread {
                val bytes = smallPicture(picture, 640)?.let { ByteArrayOutputStream().apply { it.compress(Bitmap.CompressFormat.JPEG, 85, this) }.toByteArray() } ?: return@thread
                main.post {
                    if (wanted != picture) return@post
                    this.picture = bytes
                    tell()
                }
            }
        }

        /** Asks the page for something. Whether it follows, it tells itself. */
        fun order(what: String, to: Double? = null) {
            interrupted = false
            page().order(what, to)
        }

        /** To another time, in seconds. */
        fun seek(to: Double) {
            order("seek", to)
            position = supplier((to * 1000).toLong(), moving)
            tell()
        }

        /** The phone's sound goes to somebody else for a moment, or comes back. */
        fun interrupt(lost: Boolean) {
            if (lost && playing) {
                order("pause")
                interrupted = true
            } else if (!lost && interrupted) {
                order("play")
            }
        }

        private fun page(): Stage = if (role == Role.WATCH) app.pages.stage else app.pages.browse

        private fun now(moving: Boolean, playing: Boolean) {
            this.moving = moving
            if (this.playing != playing) {
                app.diary.note(
                    when {
                        playing -> "Playing"
                        current !== this -> "Not playing, for the other page"
                        order != null || interrupted -> "Not playing, as ordered from outside"
                        app.pages.window == null -> "Not playing, stopped by the page while off the display"
                        else -> "Not playing"
                    },
                )
                this.playing = playing
            }
            if (current === this) {
                order?.set(null)
                order = null
            }
            tell()
        }

        private fun supplier(milliseconds: Long, moving: Boolean): PositionSupplier =
            if (moving) PositionSupplier.getExtrapolating(milliseconds, speed) else PositionSupplier.getConstant(milliseconds)

        private fun tell() {
            changed()
            if (current === this) invalidateState()
        }
    }

    // What Android asks and orders

    override fun getState(): State {
        if (!shown) return State.Builder().setAvailableCommands(ALWAYS).setPlaybackState(STATE_IDLE).build()
        val now = current
        val video = MediaItemData.Builder("video")
            .setMediaItem(MediaItem.EMPTY)
            .setMediaMetadata(
                MediaMetadata.Builder().setTitle(now.title).setArtist(now.channel)
                    .setArtworkData(now.picture, MediaMetadata.PICTURE_TYPE_FRONT_COVER).build(),
            )
            .setDurationUs(if (now.length == C.TIME_UNSET) C.TIME_UNSET else now.length * 1000)
            .setIsSeekable(now.length != C.TIME_UNSET)
            .build()
        return State.Builder()
            .setAvailableCommands(ALWAYS.buildUpon().addIf(COMMAND_SEEK_TO_NEXT, now.next).build())
            .setPlaybackState(STATE_READY)
            .setPlayWhenReady(now.playing, PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .setPlaybackParameters(PlaybackParameters(now.speed))
            .setPlaylist(listOf(video))
            .setContentPositionMs(now.position)
            .build()
    }

    override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
        app.diary.note(if (playWhenReady) "Play was pressed outside the page" else "Pause was pressed outside the page")
        val done = awaitPage()
        current.order(if (playWhenReady) "play" else "pause")
        return done
    }

    override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
        val now = current
        when (seekCommand) {
            COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> now.order("next")
            COMMAND_SEEK_TO_PREVIOUS, COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM ->
                // As everywhere: first to the start, and from there to the one before.
                if (now.position.get() > maxSeekToPreviousPosition || !now.previous) now.seek(0.0) else now.order("previous")
            else -> now.seek(positionMs / 1000.0)
        }
        return Futures.immediateVoidFuture()
    }

    override fun handleStop(): ListenableFuture<*> {
        val done = awaitPage()
        pausePage()
        return done
    }

    private fun awaitPage(): ListenableFuture<*> {
        val done = order ?: SettableFuture.create<Any?>().also { order = it }
        // A page that does not follow should not leave the button hanging.
        main.postDelayed({
            if (order === done) order = null
            done.set(null)
        }, 2_000)
        return done
    }

    private companion object {
        /** Longer than the next video takes to load, also with a poor connection. */
        const val NEXT_VIDEO = 60_000L
        val ALWAYS: Player.Commands = Player.Commands.Builder().addAll(
            COMMAND_PLAY_PAUSE,
            COMMAND_STOP,
            COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
            COMMAND_SEEK_TO_PREVIOUS,
            COMMAND_GET_CURRENT_MEDIA_ITEM,
            COMMAND_GET_TIMELINE,
            COMMAND_GET_METADATA,
        ).build()
    }
}
