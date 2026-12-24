package io.github.gmwester.swaydown

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PaceTest {
    private fun paceOf(vararg spots: Pair<Long, Float>) = Pace().apply { for ((time, y) in spots) at(time, 0f, y) }.down

    @Test
    fun `a finger that goes on evenly is as fast at the end as all the way`() {
        val even = Array(40) { it * 8L to it * 16f }
        assertEquals(2000f, paceOf(*even), 1f)
        assertEquals(-2000f, paceOf(*even.map { (time, y) -> time to -y }.toTypedArray()), 1f)
    }

    @Test
    fun `only the last moment counts`() {
        val slowThenFast = Array(100) { it * 8L to it * 1f } + Array(10) { 800L + it * 8 to 100f + it * 24f }
        assertTrue(paceOf(*slowThenFast) > 2500)
        // Held still before it is lifted.
        assertEquals(0f, paceOf(0L to 0f, 20L to 300f, 40L to 600f, 400L to 600f), 0.01f)
    }

    @Test
    fun `one that stops suddenly is slow and not on its way back`() {
        // Android's own measure makes 3400 dots a second upwards of this.
        val pace = paceOf(0L to 351f, 221L to 1592f, 245L to 1727f, 312L to 1755f)
        assertTrue("$pace", pace >= 0 && pace < 1000)
    }

    @Test
    fun `nothing is known of a finger that has only just come`() {
        assertEquals(0f, paceOf(), 0f)
        assertEquals(0f, paceOf(5L to 80f), 0f)
        assertEquals(0f, paceOf(5L to 80f, 5L to 90f), 0f)
    }

    @Test
    fun `sideways is measured as well`() {
        val pace = Pace()
        for (step in 0..20) pace.at(step * 10L, step * -5f, 0f)
        assertEquals(-500f, pace.across, 1f)
        assertEquals(0f, pace.down, 0f)
    }
}
