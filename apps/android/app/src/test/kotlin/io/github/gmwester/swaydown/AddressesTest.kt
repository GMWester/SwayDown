package io.github.gmwester.swaydown

import groovy.json.JsonSlurper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The desktop app has to pass the same cases. */
class AddressesTest {
    @Suppress("UNCHECKED_CAST")
    private val cases = JsonSlurper().parse(File("../../../tests/fixtures/addresses.json")) as Map<String, List<Map<String, String>>>

    @Test
    fun `what stays in the app, what opens in the browser, and what is refused`() {
        val navigation = cases.getValue("navigation")
        assertTrue(navigation.size > 25)
        for (case in navigation) {
            val decision = decideNavigation(case.getValue("current"), case.getValue("target"))
            assertEquals("${case["current"]} -> ${case["target"]}", case["decision"], decision.name.lowercase())
        }
    }

    @Test
    fun `links that leave YouTube go straight to where they point`() {
        for (case in cases.getValue("external")) assertEquals(case["target"], externalTarget(case.getValue("link")))
    }
}
