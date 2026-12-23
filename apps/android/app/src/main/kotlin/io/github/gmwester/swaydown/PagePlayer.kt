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
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.MediaSession
import java.io.ByteArrayOutputStream

/**
 * What the pages play, the way Android's lock screen, headphones and cars know a player. The engine
 * tells what happens in a page and passes orders on to it. Only one page makes a sound: the one that
 * started last.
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

    /** What the person sees of it in the app itself. */
    var changed: () -> Unit = {}

    /** What is played, and whether it goes on. */
    val title get() = current.title
    val channel get() = current.channel
    val plays get() = current.playing

    fun pausePage() {
        current.media?.pause()
    }

    fun playPage() {
        current.media?.play()
    }

    /** Ends what a page plays. The controls go with it, if they were its own. */
    fun quiet(role: Role) {
        val sound = sounds.getValue(role)
        sound.media?.pause()
        if (current === sound) app.stopPlaying()
    }

    /** The phone's sound goes to somebody else for a moment, or comes back. */
    fun interrupt(change: Int) {
        current.media?.notifySystemAudioFocusChange(change)
    }

    /** What one page plays, as the engine tells it. */
    inner class Sound(private val role: Role) : MediaSession.Delegate {
        /** The engine's end, while there is something to control. */
        var media: MediaSession? = null
            private set
        var playing = false
            private set
        var title: String? = null
            private set
        var channel: String? = null
            private set
        var picture: ByteArray? = null
            private set
        var features = 0L
            private set
        var length = C.TIME_UNSET
            private set
        var speed = 1f
            private set
        var position: PositionSupplier = PositionSupplier.ZERO
        private var latest: MediaSession.Metadata? = null

        override fun onActivated(session: GeckoSession, mediaSession: MediaSession) {
            there(mediaSession)
            tell()
        }

        private fun there(mediaSession: MediaSession) {
            media = mediaSession
            if (current !== this) return
            shown = true
            main.removeCallbacks(quiet)
        }

        override fun onDeactivated(session: GeckoSession, mediaSession: MediaSession) {
            media = null
            now(playing = false)
            if (current !== this) return
            main.removeCallbacks(quiet)
            main.postDelayed(quiet, NEXT_VIDEO)
        }

        override fun onPlay(session: GeckoSession, mediaSession: MediaSession) {
            val before = current
            current = this
            if (before !== this && before.playing) before.media?.pause()
            there(mediaSession)
            now(playing = true)
            app.startedPlaying(role)
        }

        override fun onPause(session: GeckoSession, mediaSession: MediaSession) = now(playing = false)

        override fun onStop(session: GeckoSession, mediaSession: MediaSession) = now(playing = false)

        private fun now(playing: Boolean) {
            if (this.playing != playing) {
                app.diary.note(
                    when {
                        playing -> "Playing"
                        current !== this -> "Not playing, for the other page"
                        order != null -> "Not playing, as ordered from outside"
                        app.pages.window == null -> "Not playing, stopped by the page while off the display"
                        else -> "Not playing"
                    },
                )
                position = supplier(position.get(), playing)
                this.playing = playing
            }
            if (current === this) {
                order?.set(null)
                order = null
            }
            tell()
        }

        override fun onMetadata(session: GeckoSession, mediaSession: MediaSession, meta: MediaSession.Metadata) {
            latest = meta
            title = meta.title
            channel = meta.artist
            val artwork = meta.artwork
            if (artwork == null) {
                picture = null
            } else {
                artwork.getBitmap(PICTURE).accept({ bitmap ->
                    // The picture of the video before may arrive later than the one of this video.
                    if (latest === meta) {
                        picture = bitmap?.let {
                            ByteArrayOutputStream().apply { it.compress(Bitmap.CompressFormat.JPEG, 85, this) }.toByteArray()
                        }
                        tell()
                    }
                }, { if (latest === meta) picture = null })
            }
            tell()
        }

        override fun onFeatures(session: GeckoSession, mediaSession: MediaSession, features: Long) {
            this.features = features
            tell()
        }

        override fun onPositionState(session: GeckoSession, mediaSession: MediaSession, state: MediaSession.PositionState) {
            // Live broadcasts have no end.
            length = if (state.duration.isFinite() && state.duration > 0) (state.duration * 1000).toLong() else C.TIME_UNSET
            speed = if (state.playbackRate > 0) state.playbackRate.toFloat() else 1f
            position = supplier((state.position * 1000).toLong(), playing)
            tell()
        }

        fun supplier(milliseconds: Long, moving: Boolean): PositionSupplier =
            if (moving) PositionSupplier.getExtrapolating(milliseconds, speed) else PositionSupplier.getConstant(milliseconds)

        private fun tell() {
            if (current !== this) return
            invalidateState()
            changed()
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
            .setAvailableCommands(ALWAYS.buildUpon().addIf(COMMAND_SEEK_TO_NEXT, now.features and MediaSession.Feature.NEXT_TRACK != 0L).build())
            .setPlaybackState(STATE_READY)
            .setPlayWhenReady(now.playing, PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .setPlaybackParameters(PlaybackParameters(now.speed))
            .setPlaylist(listOf(video))
            .setContentPositionMs(now.position)
            .build()
    }

    override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
        val media = current.media ?: return Futures.immediateVoidFuture()
        if (playWhenReady) media.play() else media.pause()
        app.diary.note(if (playWhenReady) "Play was pressed outside the page" else "Pause was pressed outside the page")
        return awaitPage()
    }

    override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
        val now = current
        val media = now.media ?: return Futures.immediateVoidFuture()
        when (seekCommand) {
            COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> media.nextTrack()
            COMMAND_SEEK_TO_PREVIOUS, COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM ->
                // As everywhere: first to the start, and from there to the one before.
                if (now.position.get() > maxSeekToPreviousPosition || now.features and MediaSession.Feature.PREVIOUS_TRACK == 0L) media.seekTo(0.0, false) else media.previousTrack()
            else -> {
                media.seekTo(positionMs / 1000.0, false)
                now.position = now.supplier(positionMs, now.playing)
            }
        }
        return Futures.immediateVoidFuture()
    }

    override fun handleStop(): ListenableFuture<*> {
        pausePage()
        return awaitPage()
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

        /** Large enough for every lock screen. */
        const val PICTURE = 640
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
