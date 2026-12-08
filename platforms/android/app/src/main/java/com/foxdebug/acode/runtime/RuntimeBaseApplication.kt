package com.foxdebug.acode.runtime

import android.app.Application
import com.foxdebug.acode.settings.AppPreferences
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

open class RuntimeBaseApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        AppPreferences.initialize(this)
    }

    companion object {
        @Deprecated(message = "Directly using System threads or threadPools is not reccomended", replaceWith = ReplaceWith("Coroutines"))
        @JvmStatic
        val threadPool: ExecutorService by lazy { Executors.newCachedThreadPool() }

        @Deprecated(message = "Directly using System threads or threadPools is not reccomended", replaceWith = ReplaceWith("Coroutines"))
        @JvmStatic
        val threadPoolSingle: ExecutorService by lazy { Executors.newSingleThreadExecutor() }
    }
}
