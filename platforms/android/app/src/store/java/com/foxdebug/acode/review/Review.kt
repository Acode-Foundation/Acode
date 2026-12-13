package com.foxdebug.acode.review

import com.foxdebug.acode.runtime.Callback
import com.foxdebug.acode.runtime.Service
import com.google.android.play.core.review.ReviewManagerFactory
import org.json.JSONArray

/** Shows Google Play's in-app review sheet. Play decides whether it actually appears. */
class Review : Service() {
    override fun execute(action: String, args: JSONArray, callback: Callback): Boolean {
        if (action != "request") return false
        val activity = host?.activity
        if (activity == null) {
            callback.error("Review is unavailable")
            return true
        }
        activity.runOnUiThread {
            val manager = ReviewManagerFactory.create(activity)
            manager.requestReviewFlow().addOnCompleteListener { request ->
                if (!request.isSuccessful) {
                    callback.error(request.exception?.message ?: "Review is unavailable")
                    return@addOnCompleteListener
                }
                manager.launchReviewFlow(activity, request.result)
                    .addOnCompleteListener { launch ->
                        if (!launch.isSuccessful) {
                            callback.error(launch.exception?.message ?: "Review is unavailable")
                            return@addOnCompleteListener
                        }
                        callback.success()
                    }
            }
        }
        return true
    }
}
