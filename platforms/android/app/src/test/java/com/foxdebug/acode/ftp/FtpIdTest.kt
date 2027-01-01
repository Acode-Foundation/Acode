package com.foxdebug.acode.ftp

import org.junit.Assert.assertNotEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29])
class FtpIdTest {
    @Test
    fun usernameCannotMasqueradeAsFtps() {
        val ftp = Ftp()
        val getFtpId = Ftp::class.java.getDeclaredMethod(
            "getFtpId",
            String::class.java,
            Int::class.javaPrimitiveType,
            String::class.java,
            Boolean::class.javaPrimitiveType,
            Boolean::class.javaPrimitiveType
        ).apply { isAccessible = true }

        val plainId = getFtpId.invoke(ftp, "localhost", 21, "ftps://alice", false, false)
        val secureId = getFtpId.invoke(ftp, "localhost", 21, "alice", false, true)
        assertNotEquals(plainId, secureId)
    }
}
