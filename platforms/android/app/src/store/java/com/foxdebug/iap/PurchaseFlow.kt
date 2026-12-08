package com.foxdebug.iap

class PurchaseFlow(private val now: () -> Long = { System.nanoTime() / 1_000_000 }) {
    class Attempt(val productId: String, val startedAt: Long)

    private enum class Stage { QUERYING, LAUNCHED, LEFT_APP, RETURNED }

    private var active: Attempt? = null
    private var reconciled: Attempt? = null
    private var stage = Stage.QUERYING

    @Synchronized
    fun begin(productId: String, hasWindowFocus: Boolean = false): Attempt? {
        if (hasWindowFocus && stage == Stage.RETURNED && reconciled === active) active = null
        if (lookupExpired()) active = null
        if (active != null) return null
        reconciled = null
        stage = Stage.QUERYING
        return Attempt(productId, now()).also { active = it }
    }

    @Synchronized
    fun isActive(attempt: Attempt): Boolean = active === attempt

    @Synchronized
    fun launch(attempt: Attempt): Boolean {
        if (active !== attempt) return false
        if (lookupExpired()) {
            active = null
            return false
        }
        stage = Stage.LAUNCHED
        return true
    }

    @Synchronized
    fun onPause() {
        reconciled = null
        if (stage == Stage.LAUNCHED || stage == Stage.RETURNED) stage = Stage.LEFT_APP
    }

    @Synchronized
    fun onResume() {
        if (stage == Stage.LEFT_APP) stage = Stage.RETURNED
    }

    @Synchronized
    fun recoveryAttempt(): Attempt? = active?.takeIf { stage == Stage.RETURNED }

    @Synchronized
    fun finishRecovery(attempt: Attempt, hasWindowFocus: Boolean) {
        if (active !== attempt || stage != Stage.RETURNED) return
        if (hasWindowFocus) active = null
        else reconciled = attempt
    }

    @Synchronized
    fun finish(attempt: Attempt) {
        if (active === attempt) active = null
    }

    @Synchronized
    fun finishUpdate(productIds: List<String>?) {
        if (productIds.isNullOrEmpty() || active?.productId in productIds) active = null
    }

    // A lookup can expire; an open store sheet must never be unlocked by a timer.
    private fun lookupExpired(): Boolean =
        stage == Stage.QUERYING && active?.let { now() - it.startedAt >= 30_000 } == true
}
