package io.github.gmwester.swaydown

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FingersTest {
    private val fingers = Fingers(slop = 8f)

    @Test
    fun `down on the video makes it small, and nothing before that is clear`() {
        fingers.down(100f, 100f, Spot.VIDEO)
        assertNull(fingers.move(101f, 105f))
        assertEquals(Meaning.SHRINK, fingers.move(103f, 115f))
        assertEquals("and it stays that", Meaning.SHRINK, fingers.move(300f, 90f))
    }

    @Test
    fun `what a finger moves follows it from where it began, however late the phone notices`() {
        fingers.down(100f, 100f, Spot.VIDEO)
        fingers.move(105f, 900f)
        assertEquals("less the little that made it a movement", 792f, fingers.gone(900f, fingers.from.second), 0.01f)
        fingers.down(500f, 100f, Spot.VIDEO)
        fingers.move(100f, 110f)
        assertEquals(-392f, fingers.gone(100f, fingers.from.first), 0.01f)
        assertEquals("back where it began", 0f, fingers.gone(503f, fingers.from.first), 0.01f)
    }

    @Test
    fun `up on the video belongs to YouTube, also when the finger turns down later`() {
        fingers.down(100f, 100f, Spot.VIDEO)
        assertNull(fingers.move(100f, 80f))
        assertNull(fingers.move(100f, 400f))
    }

    @Test
    fun `sideways seeks, large and in full screen, but not on YouTube's time line and not without an end`() {
        for (spot in listOf(Spot.VIDEO, Spot.FULL)) {
            fingers.down(100f, 100f, spot)
            assertEquals(Meaning.SEEK, fingers.move(130f, 110f))
            fingers.down(100f, 100f, spot, seeks = false)
            assertNull(fingers.move(130f, 110f))
            assertNull(fingers.move(300f, 110f))
        }
        // Down from the time line still makes the video small, and in full screen it is YouTube's.
        fingers.down(100f, 100f, Spot.VIDEO, seeks = false)
        assertEquals(Meaning.SHRINK, fingers.move(100f, 130f))
        fingers.down(100f, 100f, Spot.FULL)
        assertNull(fingers.move(100f, 130f))
        assertNull(fingers.move(400f, 130f))
    }

    @Test
    fun `a double tap with two fingers goes to another chapter`() {
        fun tap(at: Float, time: Long): Meaning? {
            fingers.down(at - 50, 100f, Spot.VIDEO)
            fingers.more(100f)
            return fingers.up(at, middle = 500f, time)
        }
        assertNull(tap(800f, 1000))
        assertEquals(Meaning.NEXT_CHAPTER, tap(800f, 1300))
        assertNull("begins anew", tap(200f, 1500))
        assertEquals(Meaning.CHAPTER_BEFORE, tap(200f, 1700))
        assertNull(tap(200f, 3000))
        assertNull("too slow", tap(200f, 3600))
    }

    @Test
    fun `two fingers on the video are nothing for the page, and one is until it is clear`() {
        for (spot in listOf(Spot.VIDEO, Spot.FULL)) {
            fingers.down(100f, 100f, spot)
            assertFalse(fingers.taken)
            fingers.more(200f)
            assertTrue(fingers.taken)
            fingers.apart(500f)
            assertTrue("also when they move", fingers.taken)
        }
        fingers.down(100f, 900f, Spot.BELOW)
        fingers.more(200f)
        assertFalse(fingers.taken)
        fingers.down(100f, 100f, Spot.VIDEO)
        fingers.move(100f, 80f)
        assertFalse("up is YouTube's", fingers.taken)
        fingers.down(100f, 100f, Spot.VIDEO)
        fingers.move(100f, 120f)
        assertTrue(fingers.taken)
    }

    @Test
    fun `one finger, or two that move, are no such tap`() {
        for (time in listOf(1000L, 1200L)) {
            fingers.down(800f, 100f, Spot.VIDEO)
            assertNull(fingers.up(800f, 500f, time))
        }
        for (time in listOf(2000L, 2200L)) {
            fingers.down(800f, 100f, Spot.VIDEO)
            fingers.more(100f)
            fingers.apart(150f)
            assertNull(fingers.up(800f, 500f, time))
        }
    }

    @Test
    fun `seeking stays within the video, a minute and a half from edge to edge`() {
        assertEquals(145.0, seekTarget(at = 100.0, length = 1000.0, share = 0.5f), 0.01)
        assertEquals(0.0, seekTarget(10.0, 1000.0, -0.5f), 0.01)
        assertEquals(1000.0, seekTarget(990.0, 1000.0, 1f), 0.01)
        assertEquals("a short one from start to end", 20.0, seekTarget(0.0, 20.0, 1f), 0.01)
    }

    @Test
    fun `times are written as YouTube does`() {
        assertEquals("0:07", clock(7.4))
        assertEquals("12:34", clock(754.0))
        assertEquals("1:02:03", clock(3723.0))
        assertEquals("+0:42", difference(42.2))
        assertEquals("-1:05", difference(-65.0))
        assertEquals("+0:00", difference(0.0))
    }

    @Test
    fun `down on the description pulls the video down, once it is known that nothing is left to scroll back`() {
        fingers.down(100f, 900f, Spot.BELOW)
        assertNull("not known yet", fingers.move(100f, 920f))
        fingers.free = true
        assertEquals(Meaning.PULL, fingers.move(100f, 925f))
    }

    @Test
    fun `with something left to scroll back the page scrolls`() {
        fingers.down(100f, 900f, Spot.BELOW)
        fingers.free = false
        assertNull(fingers.move(100f, 920f))
        fingers.free = true
        assertNull(fingers.move(100f, 990f))
    }

    @Test
    fun `a pull may be faster than the page's answer`() {
        fingers.down(100f, 900f, Spot.BELOW)
        assertNull(fingers.move(100f, 1200f))
        assertTrue("the finger is gone, and only the answer is missing", fingers.waits(100f, 1300f))
        fingers.free = true
        assertEquals(Meaning.PULL, fingers.move(100f, 1300f))

        fingers.down(100f, 900f, Spot.BELOW)
        assertFalse("a tap", fingers.waits(101f, 903f))
        fingers.move(400f, 950f)
        assertFalse("sideways", fingers.waits(400f, 950f))
        fingers.down(100f, 900f, Spot.VIDEO)
        assertFalse(fingers.waits(100f, 1300f))
    }

    @Test
    fun `the answer for one finger does not count for the next`() {
        fingers.down(100f, 900f, Spot.BELOW)
        fingers.free = true
        fingers.down(100f, 900f, Spot.BELOW)
        assertNull(fingers.move(100f, 920f))
    }

    @Test
    fun `in full screen two fingers apart fill the display, and together they bring the bars back`() {
        fingers.down(100f, 100f, Spot.FULL)
        assertNull(fingers.move(100f, 300f))
        fingers.more(distance = 200f)
        assertNull(fingers.apart(210f))
        assertEquals(Meaning.WIDEN, fingers.apart(260f))
        fingers.down(100f, 100f, Spot.FULL)
        fingers.more(200f)
        assertEquals(Meaning.NARROW, fingers.apart(150f))
    }

    @Test
    fun `a second finger ends what one alone had begun, unless it is clear already`() {
        fingers.down(100f, 100f, Spot.VIDEO)
        fingers.more(200f)
        assertNull(fingers.move(100f, 300f))
        assertNull(fingers.apart(400f))
        fingers.down(100f, 100f, Spot.VIDEO)
        fingers.move(100f, 120f)
        fingers.more(200f)
        assertEquals(Meaning.SHRINK, fingers.move(100f, 300f))
    }
}
