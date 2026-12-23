package io.github.gmwester.swaydown

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ShrinkTest {
    /** A display of 1080 by 2340 dots with a wide video at the top, below the clock. */
    private val wide = Box(0f, 80f, 1080f, 80f + 607.5f)
    private val tall = Box(200f, 80f, 880f, 80f + 1208.9f)
    private val floor = 2000f

    @Test
    fun `the small video keeps its shape, stands on the same floor and is as high as any other`() {
        for (video in listOf(wide, tall)) {
            val small = smallBox(video, left = 0f, floor, height = 168f)
            assertEquals(168f, small.height, 0.01f)
            assertEquals(floor, small.bottom, 0.01f)
            assertEquals(0f, small.left, 0.01f)
            assertEquals(video.width / video.height, small.width / small.height, 0.001f)
        }
        assertTrue(smallBox(tall, 0f, floor, 168f).width < smallBox(wide, 0f, floor, 168f).width / 2)
    }

    @Test
    fun `on its way the video is where the finger is`() {
        val small = smallBox(wide, 0f, floor, 168f)
        assertEquals(wide, between(wide, small, 0f))
        assertEquals(small, between(wide, small, 1f))
        val half = between(wide, small, 0.5f)
        assertEquals((wide.top + small.top) / 2, half.top, 0.01f)
        assertEquals((wide.width + small.width) / 2, half.width, 0.01f)
        // A finger that goes past either end does not take the video along.
        assertEquals(small, between(wide, small, 1.3f))
        assertEquals(wide, between(wide, small, -0.2f))
    }

    @Test
    fun `it comes to rest where it is nearer, or where it was thrown`() {
        assertEquals(Shown.LARGE, restAfter(progress = 0.2f, speed = 0f))
        assertEquals(Shown.SMALL, restAfter(0.6f, 0f))
        assertEquals(Shown.SMALL, restAfter(0.1f, 3f))
        assertEquals(Shown.LARGE, restAfter(0.9f, -3f))
        assertEquals("slowly let go", Shown.LARGE, restAfter(0.3f, 0.4f))
    }

    @Test
    fun `the small player ends when it is pushed far enough or thrown to either side`() {
        assertTrue(isAway(share = 0.5f, speed = 0f) && isAway(-0.5f, 0f))
        assertTrue(isAway(0.1f, 2.5f) && isAway(-0.1f, -2.5f))
        assertTrue(!isAway(0.2f, 0f) && !isAway(0f, 0f))
        assertTrue("thrown back", !isAway(0.45f, -2.5f))
    }

    @Test
    fun `pulled down, the video ends in the middle of the display in its own shape`() {
        for (video in listOf(wide, tall)) {
            val middle = middleBox(video, 1080f, 2340f)
            assertEquals(540f, (middle.left + middle.right) / 2, 0.01f)
            assertEquals(1170f, (middle.top + middle.bottom) / 2, 0.01f)
            assertEquals(video.width / video.height, middle.width / middle.height, 0.001f)
            assertTrue(middle.width <= 1080.01f && middle.height <= 2340.01f)
        }
        assertTrue(isPulled(share = 0.5f, speed = 0f) && isPulled(0.1f, 2f))
        assertTrue(!isPulled(0.2f, 0f) && !isPulled(0.8f, -2f))
    }

    @Test
    fun `the floating window has the video's shape, as far as Android allows`() {
        assertEquals(1778 to 1000, floatingShape(Box(0f, 0f, 1920f, 1080f)))
        assertEquals(563 to 1000, floatingShape(Box(0f, 0f, 1080f, 1920f)))
        val (wide, high) = floatingShape(Box(0f, 0f, 4000f, 1000f))
        assertTrue("$wide:$high", wide / high.toFloat() < 2.39f && wide / high.toFloat() > 2.3f)
        val (narrow, tall) = floatingShape(Box(0f, 0f, 100f, 1000f))
        assertTrue("$narrow:$tall", narrow / tall.toFloat() > 1 / 2.39f && narrow / tall.toFloat() < 0.45f)
    }
}
