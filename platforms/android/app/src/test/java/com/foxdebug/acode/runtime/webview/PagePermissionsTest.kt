package com.foxdebug.acode.runtime.webview

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.Application
import android.net.Uri
import android.os.Looper
import android.webkit.PermissionRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlertDialog

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class PagePermissionsTest {
    private lateinit var activity: Activity
    private lateinit var permissions: PagePermissions

    @Before
    fun openPage() {
        activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        permissions = PagePermissions(activity, isTrusted = { it.host == "localhost" })
        ShadowAlertDialog.reset()
    }

    @Test
    fun nothingIsRequestedUntilTheSiteIsAllowed() {
        val request = askForCapture(VIDEO)
        assertNull(shadowOf(activity).lastRequestedPermission)
        assertEquals("Allow example.com to use your camera?", message())
        answer(AlertDialog.BUTTON_POSITIVE)
        assertNull(request.isGranted)
        answerAndroid(Manifest.permission.CAMERA)
        assertEquals(true, request.isGranted)
    }

    @Test
    fun aSiteKeepsItsAnswerAndOthersStillAsk() {
        shadowOf(activity).grantPermissions(Manifest.permission.CAMERA)
        askForCapture(VIDEO)
        answer(AlertDialog.BUTTON_NEGATIVE)
        ShadowAlertDialog.reset()
        assertEquals(false, askForCapture(VIDEO).isGranted)
        assertNull(ShadowAlertDialog.getLatestAlertDialog())
        assertNull(askForCapture(VIDEO, origin = "https://example.org/").isGranted)
        answer(AlertDialog.BUTTON_POSITIVE)
        assertEquals(true, askForCapture(VIDEO, origin = "https://example.org/").isGranted)
    }

    @Test
    fun anAllowedCameraDoesNotAllowTheMicrophone() {
        shadowOf(activity).grantPermissions(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
        askForCapture(VIDEO)
        answer(AlertDialog.BUTTON_POSITIVE)
        val both = askForCapture(VIDEO, AUDIO)
        assertEquals("Allow example.com to use your microphone?", message())
        answer(AlertDialog.BUTTON_NEGATIVE)
        assertEquals(false, both.isGranted)
    }

    @Test
    fun androidsRefusalRefusesThePage() {
        val request = askForCapture(AUDIO)
        answer(AlertDialog.BUTTON_POSITIVE)
        answerAndroid()
        assertEquals(false, request.isGranted)
    }

    @Test
    fun acodeItselfIsOnlyAskedByAndroid() {
        val request = askForCapture(AUDIO, origin = "https://localhost/")
        assertNull(ShadowAlertDialog.getLatestAlertDialog())
        answerAndroid(Manifest.permission.RECORD_AUDIO)
        assertEquals(true, request.isGranted)
    }

    @Test
    fun anApproximateLocationIsEnough() {
        var isAllowed: Boolean? = null
        permissions.askForLocation("https://example.com/") { _, allow, _ -> isAllowed = allow }
        answer(AlertDialog.BUTTON_POSITIVE)
        answerAndroid(Manifest.permission.ACCESS_COARSE_LOCATION)
        assertEquals(true, isAllowed)
    }

    @Test
    fun theUsersOwnAppIsNotAskedForItsSite() {
        val site = Uri.parse("http://127.0.0.1:20001")
        var isAllowed: Boolean? = null
        permissions.askForNotifications(site, isOwnApp = true) { isAllowed = it }
        assertNull(ShadowAlertDialog.getLatestAlertDialog())
        assertEquals(true, isAllowed)
        assertEquals(true, permissions.answerForNotifications(site, isOwnApp = true))
        assertNull(permissions.answerForNotifications(Uri.parse("https://example.com"), isOwnApp = false))
    }

    @Test
    fun questionsWaitForEachOther() {
        shadowOf(activity).grantPermissions(
            Manifest.permission.CAMERA, Manifest.permission.ACCESS_COARSE_LOCATION)
        val camera = askForCapture(VIDEO)
        var isLocationAllowed: Boolean? = null
        permissions.askForLocation("https://example.com") { _, allow, _ -> isLocationAllowed = allow }
        answer(AlertDialog.BUTTON_POSITIVE)
        assertEquals(true, camera.isGranted)
        assertNull(isLocationAllowed)
        assertEquals("Allow example.com to use your location?", message())
        answer(AlertDialog.BUTTON_POSITIVE)
        assertEquals(true, isLocationAllowed)
    }

    @Test
    fun androidIsAskedForOneThingAtATime() {
        var answers = 0
        permissions.prompt.request(listOf(Manifest.permission.CAMERA)) { answers++ }
        permissions.prompt.request(listOf(Manifest.permission.RECORD_AUDIO)) { answers++ }
        permissions.prompt.request(listOf(Manifest.permission.CAMERA)) { answers++ }
        assertEquals(listOf(Manifest.permission.CAMERA), lastAskedOfAndroid())
        answerAndroid(Manifest.permission.CAMERA)
        assertEquals(1, answers)
        assertEquals(listOf(Manifest.permission.RECORD_AUDIO), lastAskedOfAndroid())
        answerAndroid()
        assertEquals(3, answers)
    }

    @Test
    fun aClosedActivityRefusesWithoutAsking() {
        activity.finish()
        assertEquals(false, askForCapture(VIDEO).isGranted)
        assertNull(ShadowAlertDialog.getLatestAlertDialog())
    }

    @Test
    fun aPageThatIsGoneIsNotAnsweredOrRemembered() {
        val request = askForCapture(VIDEO)
        val dialog = ShadowAlertDialog.getLatestAlertDialog()
        permissions.cancel(request)
        shadowOf(Looper.getMainLooper()).idle()
        assertFalse(dialog.isShowing)
        assertNull(request.isGranted)
        askForCapture(VIDEO)
        assertTrue(ShadowAlertDialog.getLatestAlertDialog().isShowing)
    }

    @Test
    fun otherResourcesAreRefused() {
        assertEquals(false, askForCapture(PermissionRequest.RESOURCE_MIDI_SYSEX).isGranted)
    }

    private fun askForCapture(vararg resources: String, origin: String = "https://example.com/") =
        FakeRequest(Uri.parse(origin), arrayOf(*resources)).also(permissions::askForCapture)

    private fun message(): String =
        shadowOf(ShadowAlertDialog.getLatestAlertDialog()).message.toString()

    private fun answer(button: Int) {
        ShadowAlertDialog.getLatestAlertDialog().getButton(button).performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun lastAskedOfAndroid(): List<String> =
        shadowOf(activity).lastRequestedPermission.requestedPermissions.toList()

    private fun answerAndroid(vararg granted: String) {
        shadowOf(activity).grantPermissions(*granted)
        assertTrue(permissions.prompt.onResult(shadowOf(activity).lastRequestedPermission.requestCode))
    }

    private class FakeRequest(private val site: Uri, private val wanted: Array<String>) : PermissionRequest() {
        var isGranted: Boolean? = null
        override fun getOrigin(): Uri = site
        override fun getResources(): Array<String> = wanted
        override fun grant(resources: Array<String>) { isGranted = true }
        override fun deny() { isGranted = false }
    }

    companion object {
        private const val VIDEO = PermissionRequest.RESOURCE_VIDEO_CAPTURE
        private const val AUDIO = PermissionRequest.RESOURCE_AUDIO_CAPTURE
    }
}
