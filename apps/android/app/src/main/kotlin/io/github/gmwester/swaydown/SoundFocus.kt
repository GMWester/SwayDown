package io.github.gmwester.swaydown

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import org.mozilla.geckoview.MediaSession

/** Shares the phone's sound with calls and other apps. */
class SoundFocus(context: Context, private val app: SwayDown) {
    private val audio = context.getSystemService(AudioManager::class.java)
    private var mine = false

    private val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
        .setOnAudioFocusChangeListener { change ->
            when (change) {
                AudioManager.AUDIOFOCUS_LOSS -> {
                    mine = false
                    app.diary.note("Another app took the sound")
                    app.player.pausePage()
                }
                // A call, for example. The engine goes on by itself afterwards. For a short
                // message Android lowers the volume itself.
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                    app.diary.note("A call or another app needs the sound for a moment")
                    app.player.interrupt(MediaSession.SYSTEM_AUDIO_FOCUS_TRANSIENT_LOSS)
                }
                AudioManager.AUDIOFOCUS_GAIN -> {
                    app.diary.note("The sound is back")
                    app.player.interrupt(MediaSession.SYSTEM_AUDIO_FOCUS_GAIN)
                }
            }
        }
        .build()

    /** Before every sound. In the middle of a call the answer is no. */
    fun take() {
        if (mine) return
        mine = audio.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        if (!mine) {
            app.diary.note("Android did not give the sound to SwayDown")
            app.player.pausePage()
        }
    }

    fun leave() {
        mine = false
        audio.abandonAudioFocusRequest(request)
    }
}
