package com.foxdebug.acode.sftp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RemoteListingTest {
    @Test
    fun plainFilesCanBeReplaced() {
        for (version in listOf(GNU, "Darwin")) {
            assertTrue(version, RemoteListing.parse(listing("rw-r--r--", version = version))!!.isReplaceable)
        }
    }

    @Test
    fun filesThatWouldLoseSomethingAreNotReplaced() {
        val listings = listOf(
            listing("rw-r--r--", marker = "+"),
            listing("rw-r--r--", marker = "@"),
            listing("rw-r--r--", links = 2),
            listing("rwsr-xr-x"),
            listing("rwxr-sr-x"),
            listing("rw-r-Sr--"),
            listing("rwxr-xr-t"),
            listing("rw-r--r--", temporaryMarker = "+")
        )
        for (output in listings) assertFalse(output, RemoteListing.parse(output)!!.isReplaceable)
    }

    @Test
    fun listingsThatMayHideAccessRulesAreNotTrusted() {
        for (version in listOf("Linux", "FreeBSD")) {
            assertNull(version, RemoteListing.parse(listing("rw-r--r--", version = version)))
        }
        assertNull(RemoteListing.parse("-rw-r--r-- 1 0 0 8 Jan  1 00:00 /file\n$GNU\n"))
        assertNull(RemoteListing.parse(GNU))
        assertNull(RemoteListing.parse(""))
    }

    @Test
    fun attributesAreOnlyRuledOutByACompleteCheck() {
        assertTrue(RemoteListing.parse(listing("rw-r--r--"))!!.mayHideAttributes)
        assertFalse(RemoteListing.parse(listing("rw-r--r--", version = "Darwin"))!!.mayHideAttributes)
        assertTrue(RemoteListing.parseNoAttributes("checked\n"))
        assertTrue(RemoteListing.parseNoAttributes("# file: a.b\nsecurity.selinux\n\nchecked\n"))
        assertFalse(RemoteListing.parseNoAttributes("security.selinux\nsecurity.NTACL\nchecked\n"))
        assertFalse(RemoteListing.parseNoAttributes("sh: 1: getfattr: not found\n"))
        assertFalse(RemoteListing.parseNoAttributes(""))
    }

    @Test
    fun securityLabelsAreRead() {
        assertTrue(RemoteListing.parse(listing("rw-r--r--", marker = "."))!!.hasSecurityLabel)
        assertEquals(
            "system_u:object_r:etc_t:s0:c1,c2",
            RemoteListing.parseSecurityLabel("system_u:object_r:etc_t:s0:c1,c2 /etc/hosts\n")
        )
        assertNull(RemoteListing.parseSecurityLabel("? /etc/hosts\n"))
        assertNull(RemoteListing.parseSecurityLabel(""))
    }

    private fun listing(
        mode: String,
        marker: String = "",
        links: Int = 1,
        version: String = GNU,
        temporaryMarker: String = ""
    ) = "-$mode$marker $links 0 0 8 Jan  1 00:00 /file\n" +
        "-rw-------$temporaryMarker 1 0 0 8 Jan  1 00:00 /.acode-x.tmp\n$version\n"

    private companion object {
        const val GNU = "ls (GNU coreutils) 9.4"
    }
}
