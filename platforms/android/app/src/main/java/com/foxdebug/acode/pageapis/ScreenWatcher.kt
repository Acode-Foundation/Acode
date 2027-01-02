package com.foxdebug.acode.pageapis

import android.app.Activity
import android.app.Application
import android.os.Bundle
import androidx.annotation.RequiresApi

/** Tells when the user leaves an activity or returns to it, until it is stopped. */
@RequiresApi(29)
internal class ScreenWatcher(private val activity: Activity, private val onChange: () -> Unit) :
    Application.ActivityLifecycleCallbacks {
    var isVisible = activity.window.decorView.isShown
        private set

    init {
        activity.registerActivityLifecycleCallbacks(this)
    }

    fun stop() = activity.unregisterActivityLifecycleCallbacks(this)

    override fun onActivityStarted(activity: Activity) = change(true)
    override fun onActivityStopped(activity: Activity) = change(false)
    override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit
    override fun onActivityResumed(activity: Activity) = Unit
    override fun onActivityPaused(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
    override fun onActivityDestroyed(activity: Activity) = Unit

    private fun change(visible: Boolean) {
        isVisible = visible
        onChange()
    }
}
