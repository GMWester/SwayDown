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
    fun `the page that plays a video is found in every form of its address`() {
        val videos = cases.getValue("videos")
        assertTrue(videos.size > 15)
        for (case in videos) assertEquals(case["address"], case["page"], videoIn(case.getValue("address")))
        assertEquals("/watch?v=a", videoIn("/watch?v=a"))
        assertEquals(null, videoIn("/feed/library"))
    }

    @Test
    fun `addresses only YouTube's app has are understood`() {
        val cases = mapOf(
            "vnd.youtube:aqz-KE-bpKQ" to "https://m.youtube.com/watch?v=aqz-KE-bpKQ",
            "vnd.youtube://aqz-KE-bpKQ" to "https://m.youtube.com/watch?v=aqz-KE-bpKQ",
            "vnd.youtube:aqz-KE-bpKQ?t=9&list=PLabc" to "https://m.youtube.com/watch?v=aqz-KE-bpKQ&t=9&list=PLabc",
            "vnd.youtube:///watch?v=aqz-KE-bpKQ&t=9" to "https://m.youtube.com/watch?v=aqz-KE-bpKQ&t=9",
            "vnd.youtube://www.youtube.com/watch?v=aqz-KE-bpKQ" to "https://m.youtube.com/watch?v=aqz-KE-bpKQ",
            "vnd.youtube.launch://www.youtube.com/@name" to "https://m.youtube.com/@name",
            "youtube://m.youtube.com/playlist?list=PLabc" to "https://m.youtube.com/playlist?list=PLabc",
            "youtube://watch?v=aqz-KE-bpKQ" to "https://m.youtube.com/watch?v=aqz-KE-bpKQ",
            "vnd.youtube:" to "https://m.youtube.com/",
            "https://youtu.be/aqz-KE-bpKQ?t=9" to "https://youtu.be/aqz-KE-bpKQ?t=9",
            "http://www.youtube.com/@name" to "https://www.youtube.com/@name",
        )
        for ((link, address) in cases) assertEquals(link, address, webAddress(link))
        for (link in listOf("https://example.com/", "javascript:alert(1)", "file:///sdcard/a", "", "https://accounts.google.com/", "vnd.youtube://example.com/x")) {
            assertEquals(link, null, webAddress(link))
        }
    }

    @Test
    fun `a Short is told from other pages`() {
        for (link in listOf("https://m.youtube.com/shorts/abc", "https://www.youtube.com/shorts/abc?feature=share")) assertEquals(link, true, isShort(link))
        for (link in listOf("https://m.youtube.com/", "https://m.youtube.com/@name/shorts", "https://m.youtube.com/watch?v=shorts", "https://example.com/shorts/abc", "about:blank")) {
            assertEquals(link, false, isShort(link))
        }
    }

    @Test
    fun `steps of signing in are no pages for the other layer`() {
        assertTrue(isPlainPage("https://m.youtube.com/@name") && isPlainPage("https://www.youtube.com/"))
        for (address in listOf("https://m.youtube.com/signin?next=%2F", "https://accounts.google.com/", "https://consent.youtube.com/m", "https://www.youtube.com/redirect?q=https%3A%2F%2Fexample.com", "about:blank")) {
            assertTrue(address, !isPlainPage(address))
        }
        assertTrue(isSigningIn("https://m.youtube.com/signin?action_handle_signin=true&app=m") && isSigningIn("https://m.youtube.com/logout"))
        assertTrue(!isSigningIn("https://m.youtube.com/signin?next=%2F") && !isSigningIn("https://example.com/signin?action_handle_signin=true"))
    }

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

    @Test
    fun `a link to share has the video or the playlist in it and nothing else`() {
        val video = "https://www.youtube.com/watch?v=aqz-KE-bpKQ"
        assertEquals(video, plainLink("https://m.youtube.com/watch?v=aqz-KE-bpKQ&pp=ygUE&list=PLx&index=2"))
        assertEquals(video, plainLink("https://youtu.be/aqz-KE-bpKQ?si=tracker"))
        assertEquals(video, plainLink("https://m.youtube.com/shorts/aqz-KE-bpKQ?feature=share"))
        assertEquals("https://www.youtube.com/playlist?list=PLav47_x-", plainLink("https://m.youtube.com/playlist?list=PLav47_x-&si=tracker"))
        for (other in listOf("https://m.youtube.com/@channel", "https://example.com/watch?v=aqz-KE-bpKQ", "https://m.youtube.com/watch?v=a%20b", "about:blank")) assertEquals(null, plainLink(other))
    }
}
