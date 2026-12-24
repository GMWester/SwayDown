package io.github.gmwester.swaydown

import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.core.net.toUri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer

/**
 * Plays a saved video on the layer where YouTube's videos are, with every language and subtitle in its file.
 * Like the pages it outlives the window that shows it.
 */
@OptIn(UnstableApi::class)
class SavedPlayer(private val app: SwayDown) : Stage, Player.Listener {
    /** What it asks of whoever shows it. */
    interface Window {
        fun fullScreen(yes: Boolean)
        fun keepDisplayOn(yes: Boolean)

        /** Another video, or another shape or place of its picture. */
        fun changed()
    }

    val player: ExoPlayer by lazy {
        ExoPlayer.Builder(app).setSeekBackIncrementMs(STEP).setSeekForwardIncrementMs(STEP).build().also { it.addListener(this) }
    }
    private val main = Handler(Looper.getMainLooper())
    private val sound get() = app.pages.sound

    /** What is on. Null while the layer shows YouTube's page. */
    var video: Saved? = null
        private set
    var window: Window? = null
        set(new) {
            field = new
            new ?: return
            new.changed()
            new.fullScreen(fullScreen)
            new.keepDisplayOn(player.isPlaying)
        }

    /** Whether the file could not be played, and why, in the player's own words. */
    var trouble: String? = null
        private set

    /** Somebody has moved or deleted it. */
    val gone get() = player.playerError?.errorCode == PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND

    /** The shape of its picture, once that is known. */
    var shape = WIDE
        private set
    override var place: Place? = null
    override val wide get() = shape >= 1
    override var fullScreen = false
        private set
    var widens = false
        private set
    override val title get() = video?.title.orEmpty()
    private val remember = Runnable { note() }

    fun play(saved: Saved) {
        note()
        video = saved
        trouble = null
        shape = WIDE
        widens = app.settings.widens
        // From the beginning when it was nearly over.
        val from = saved.position.takeIf { saved.seconds == null || it < saved.seconds - NEARLY_OVER } ?: 0.0
        player.setMediaItem(MediaItem.fromUri(saved.file.toUri()), (from * 1000).toLong())
        player.prepare()
        player.play()
        sound.saved(saved.title, saved.channel, saved.picture, next = saved.next != null, previous = saved.previous != null)
        window?.changed()
    }

    /** The layer is for something else now, or for nothing. */
    fun stop() {
        if (video == null) return
        note()
        main.removeCallbacks(remember)
        if (fullScreen) fillDisplay(false)
        player.stop()
        player.clearMediaItems()
        video = null
        place = null
        sound.empty()
        window?.keepDisplayOn(false)
        window?.changed()
    }

    /** Where it was left is kept with the list of downloads. */
    private fun note() {
        val id = video?.id ?: return
        if (player.playbackState != Player.STATE_IDLE) app.engine.watched(id, if (player.playbackState == Player.STATE_ENDED) 0.0 else player.currentPosition / 1000.0)
        main.removeCallbacks(remember)
        if (player.isPlaying) main.postDelayed(remember, REMEMBER_EVERY)
    }

    // What the player tells

    override fun onEvents(player: Player, events: Player.Events) {
        if (video == null) return
        val length = player.duration.takeIf { it != C.TIME_UNSET }?.let { it / 1000.0 }
        sound.video(moving = player.isPlaying, sound = player.volume > 0, at = player.currentPosition / 1000.0, length = length, speed = player.playbackParameters.speed)
        if (events.contains(Player.EVENT_IS_PLAYING_CHANGED)) {
            window?.keepDisplayOn(player.isPlaying)
            note()
        }
    }

    override fun onVideoSizeChanged(size: VideoSize) {
        if (size.width == 0 || size.height == 0) return
        shape = size.width * size.pixelWidthHeightRatio / size.height
        window?.changed()
    }

    override fun onPlaybackStateChanged(state: Int) {
        if (state != Player.STATE_ENDED) return
        note()
        goTo(video?.next)
    }

    override fun onPlayerError(error: PlaybackException) {
        trouble = listOfNotNull(error.errorCodeName, error.cause?.message).joinToString(": ")
        app.diary.note("A saved video could not be played: $trouble")
        if (gone) app.engine.tell("checkSaved")
        window?.changed()
    }

    // What is asked of it

    override fun lineHeight() = 76f

    override fun fillDisplay(on: Boolean) {
        if (on == fullScreen) return
        fullScreen = on
        window?.changed()
        window?.fullScreen(on)
    }

    override fun widen(on: Boolean) {
        app.settings.widens = on
        widens = on
        window?.changed()
    }

    override fun chapter(next: Boolean) {
        val starts = video?.chapters.orEmpty()
        val now = player.currentPosition / 1000.0
        // This long into a chapter, going back means its start. Before that, it means the chapter before.
        val to = if (next) starts.find { it > now + 0.5 } else starts.findLast { it < now - 3 } ?: starts.firstOrNull()
        if (to != null) player.seekTo((to * 1000).toLong())
    }

    override fun order(what: String, to: Double?) {
        when (what) {
            "play" -> {
                if (player.playbackState == Player.STATE_ENDED) player.seekTo(0)
                player.play()
            }
            "pause" -> player.pause()
            "seek" -> player.seekTo(((to ?: 0.0) * 1000).toLong())
            "next" -> goTo(video?.next)
            "previous" -> goTo(video?.previous)
        }
    }

    /** Another one of the same playlist, as large or small as this one is. */
    private fun goTo(id: String?) = app.saved.find(id)?.let(::play)

    /** How it is doing, in words, for finding out why something did not work. */
    fun told(): String {
        val saved = video ?: return "no saved video"
        val on = player.currentTracks.groups.filter { it.isSelected }.map { group ->
            val format = group.getTrackFormat(0)
            "${format.sampleMimeType?.substringBefore('/')} ${format.language ?: "?"}"
        }
        return "saved video ${saved.id} at ${player.currentPosition / 1000.0} of ${player.duration / 1000.0} s, ${if (player.isPlaying) "playing" else "not playing"}, $on, speed ${player.playbackParameters.speed}, ${trouble ?: "no trouble"}"
    }

    private companion object {
        const val WIDE = 16f / 9
        const val STEP = 10_000L
        const val REMEMBER_EVERY = 5_000L

        /** In seconds. */
        const val NEARLY_OVER = 15
    }
}
