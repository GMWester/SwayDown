package io.github.gmwester.swaydown

import org.junit.Assert.assertEquals
import org.junit.Test

class TurningTest {
    private var follows = true
    private val turning = Turning { follows }
    private val nothing = Wish()

    @Test
    fun `turning the phone fills the display with a wide video, and turning it back leaves again`() {
        assertEquals(Wish(full = true), turning.window(sideways = true, ready = true))
        assertEquals(nothing, turning.full(true, wide = true))
        assertEquals(Wish(full = false), turning.window(false, true))
        assertEquals(Wish(held = Held.AS_THE_PHONE), turning.full(false, wide = true))
    }

    @Test
    fun `the shape of a floating window says nothing about the phone, that of any other does`() {
        val upright = 1080f to 2340f
        val sideways = 2340f to 1080f
        assertEquals(true, isSmall(596f to 335f, upright))
        assertEquals(true, isSmall(596f to 335f, sideways))
        assertEquals(false, isSmall(1080f to 2142f, upright))
        assertEquals("while the display is turned", false, isSmall(2208f to 1014f, upright))
        assertEquals("two apps on one display", false, isSmall(1080f to 1000f, upright))
    }

    @Test
    fun `without a large wide video turning the phone does nothing`() {
        assertEquals(nothing, turning.window(sideways = true, ready = false))
        assertEquals(nothing, turning.window(false, false))
    }

    @Test
    fun `filled by a button or a swipe, the window turns first and then waits for the phone`() {
        assertEquals(Wish(held = Held.SIDEWAYS), turning.full(true, wide = true))
        assertEquals("ordered here", nothing, turning.window(true, true))
        assertEquals("still upright", nothing, turning.phone(false))
        assertEquals(Wish(held = Held.AS_THE_PHONE), turning.phone(true))
        assertEquals(nothing, turning.phone(true))
        assertEquals(Wish(full = false), turning.window(false, true))
    }

    @Test
    fun `left by a button while the phone is sideways, the window stays upright until the phone is`() {
        turning.window(true, true)
        turning.full(true, wide = true)
        turning.phone(true)
        assertEquals(Wish(held = Held.UPRIGHT), turning.full(false, wide = true))
        assertEquals(nothing, turning.window(false, true))
        assertEquals(nothing, turning.phone(true))
        assertEquals(Wish(held = Held.AS_THE_PHONE), turning.phone(false))
        assertEquals("and from then on as always", Wish(full = true), turning.window(true, true))
    }

    @Test
    fun `left by a button while the phone was upright all along, there is nothing to wait for`() {
        turning.phone(false)
        turning.full(true, wide = true)
        turning.window(true, true)
        assertEquals(Wish(held = Held.AS_THE_PHONE), turning.full(false, wide = true))
    }

    @Test
    fun `on a phone whose display does not turn by itself, only the buttons decide`() {
        follows = false
        assertEquals(Wish(held = Held.SIDEWAYS), turning.full(true, wide = true))
        turning.window(true, true)
        assertEquals(nothing, turning.phone(true))
        assertEquals(nothing, turning.phone(false))
        assertEquals(Wish(held = Held.AS_THE_PHONE), turning.full(false, wide = true))
    }

    @Test
    fun `a tall video fills the display upright`() {
        assertEquals(Wish(held = Held.UPRIGHT), turning.full(true, wide = false))
        assertEquals(Wish(held = Held.AS_THE_PHONE), turning.full(false, wide = false))
    }

    @Test
    fun `pulled into upright full screen, it stays filled however the phone is turned`() {
        assertEquals(nothing, turning.full(true, wide = true, upright = true))
        assertEquals(nothing, turning.window(true, true))
        assertEquals(nothing, turning.window(false, true))
        assertEquals(Wish(held = Held.AS_THE_PHONE), turning.full(false, wide = true))
    }
}
