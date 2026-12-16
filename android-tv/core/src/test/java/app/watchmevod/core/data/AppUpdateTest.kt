// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AppUpdateTest {
    @Test
    fun comparesVersionsAsNumbers() {
        assertTrue(AppVersions.compare("26.9.0", "26.10.0") < 0)
        assertTrue(AppVersions.compare("26.25.0", "26.24.9") > 0)
        assertTrue(AppVersions.compare("27.1.0", "26.40.0") > 0)
        assertEquals(0, AppVersions.compare("26.25.0-debug", "26.25.0"))
    }

    @Test
    fun sha256OfFile() {
        val f = java.io.File.createTempFile("wmv", ".apk").apply { writeText("nowa wersja TV"); deleteOnExit() }
        assertEquals(java.security.MessageDigest.getInstance("SHA-256").digest("nowa wersja TV".toByteArray()).joinToString("") { "%02x".format(it) }, AppVersions.sha256(f))
    }
}
