package com.foxdebug.iap

import java.util.concurrent.Callable
import java.util.concurrent.Executors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PurchaseFlowTest {
    @Test
    fun concurrentRequestsHaveOnlyOneOwner() {
        val flow = PurchaseFlow()
        val pool = Executors.newFixedThreadPool(2)
        try {
            val attempts = pool.invokeAll(listOf(
                Callable { flow.begin("gold") },
                Callable { flow.begin("crystal") }
            )).mapNotNull { it.get() }
            assertEquals(1, attempts.size)
            assertTrue(flow.isActive(attempts.single()))
            assertNull(flow.begin("acode_pro_new"))
        } finally {
            pool.shutdownNow()
        }
    }

    @Test
    fun failedLookupOrLaunchReleasesOnlyItsOwnAttempt() {
        val flow = PurchaseFlow()
        val first = requireNotNull(flow.begin("gold"))
        flow.finish(first)
        val second = requireNotNull(flow.begin("gold"))
        flow.finish(first)
        assertFalse(flow.isActive(first))
        assertTrue(flow.isActive(second))
        assertNull(flow.begin("crystal"))
        flow.finish(second)
        assertNotNull(flow.begin("crystal"))
    }

    @Test
    fun onlyMatchingPurchaseUpdatesReleaseTheActiveFlow() {
        val flow = PurchaseFlow()
        val attempt = requireNotNull(flow.begin("gold"))
        assertTrue(flow.launch(attempt))
        flow.finishUpdate(listOf("unrelated"))
        assertTrue(flow.isActive(attempt))
        assertNull(flow.begin("crystal"))
        // Purchased and pending approvals both deliver product IDs.
        flow.finishUpdate(listOf("gold"))
        assertFalse(flow.isActive(attempt))
        assertNotNull(flow.begin("crystal"))
    }

    @Test
    fun cancellationOrStoreErrorAllowsAnotherPurchase() {
        val flow = PurchaseFlow()
        val attempt = requireNotNull(flow.begin("gold"))
        flow.finishUpdate(null)
        assertFalse(flow.isActive(attempt))
        assertNotNull(flow.begin("crystal"))
    }

    @Test
    fun emptyPurchaseUpdateReleasesTheFlow() {
        val flow = PurchaseFlow()
        val attempt = requireNotNull(flow.begin("gold"))
        assertTrue(flow.launch(attempt))
        flow.finishUpdate(emptyList())
        assertFalse(flow.isActive(attempt))
        assertNotNull(flow.begin("crystal"))
    }

    @Test
    fun stalledLookupCanBeRetriedWithoutLaunchingItsLateResponse() {
        var time = 0L
        val flow = PurchaseFlow { time }
        val first = requireNotNull(flow.begin("gold"))
        time = 29_999
        assertNull(flow.begin("crystal"))
        time = 30_000
        val second = requireNotNull(flow.begin("crystal"))
        assertFalse(flow.launch(first))
        flow.finish(first)
        assertTrue(flow.isActive(second))
        assertTrue(flow.launch(second))
    }

    @Test
    fun expiredLookupCannotLaunchEvenBeforeAnotherAttemptStarts() {
        var time = 0L
        val flow = PurchaseFlow { time }
        val attempt = requireNotNull(flow.begin("gold"))
        time = 30_000
        assertFalse(flow.launch(attempt))
        assertNotNull(flow.begin("gold"))
    }

    @Test
    fun launchedSheetWaitsForReturnAndReconciliationInsteadOfExpiring() {
        var time = 0L
        val flow = PurchaseFlow { time }
        val attempt = requireNotNull(flow.begin("gold"))
        assertTrue(flow.launch(attempt))
        time = 60_000
        assertNull(flow.begin("crystal"))
        flow.onResume()
        assertNull(flow.recoveryAttempt())
        flow.onPause()
        assertNull(flow.recoveryAttempt())
        flow.finishRecovery(attempt, true)
        assertTrue(flow.isActive(attempt))
        flow.onResume()
        assertEquals(attempt, flow.recoveryAttempt())
        assertNull(flow.begin("crystal"))
        flow.finishRecovery(attempt, true)
        assertNotNull(flow.begin("crystal"))
    }

    @Test
    fun oldReconciliationCannotReleaseANewerFlow() {
        val flow = PurchaseFlow()
        val first = requireNotNull(flow.begin("gold"))
        flow.launch(first)
        flow.onPause()
        flow.onResume()
        val snapshot = requireNotNull(flow.recoveryAttempt())
        flow.finishUpdate(null)
        val second = requireNotNull(flow.begin("gold"))
        flow.launch(second)
        flow.onPause()
        flow.onResume()
        flow.finishRecovery(snapshot, true)
        assertTrue(flow.isActive(second))
        assertNull(flow.begin("crystal"))
    }

    @Test
    fun recoveryBeforeWindowFocusAllowsTheNextFocusedPurchase() {
        val flow = PurchaseFlow()
        val attempt = requireNotNull(flow.begin("gold"))
        flow.launch(attempt)
        flow.onPause()
        flow.onResume()
        flow.finishRecovery(requireNotNull(flow.recoveryAttempt()), false)
        assertTrue(flow.isActive(attempt))
        assertNull(flow.begin("crystal", false))
        assertNotNull(flow.begin("crystal", true))
    }

    @Test
    fun leavingAgainRequiresFreshReconciliation() {
        val flow = PurchaseFlow()
        val attempt = requireNotNull(flow.begin("gold"))
        flow.launch(attempt)
        flow.onPause()
        flow.onResume()
        flow.finishRecovery(attempt, false)
        flow.onPause()
        flow.onResume()
        assertNull(flow.begin("crystal", true))
        flow.finishRecovery(attempt, true)
        assertNotNull(flow.begin("crystal", true))
    }

    @Test
    fun deferredReconciliationCannotReleaseANewerSheet() {
        val flow = PurchaseFlow()
        val first = requireNotNull(flow.begin("gold"))
        flow.launch(first)
        flow.onPause()
        flow.onResume()
        flow.finishRecovery(first, false)
        flow.finishUpdate(null)
        val second = requireNotNull(flow.begin("gold", true))
        flow.launch(second)
        flow.onPause()
        flow.onResume()
        flow.finishRecovery(first, false)
        assertNull(flow.begin("crystal", true))
        assertTrue(flow.isActive(second))
    }

}
