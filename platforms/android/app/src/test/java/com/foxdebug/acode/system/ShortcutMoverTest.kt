package com.foxdebug.acode.system

import android.app.Application
import android.content.ComponentName
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.net.Uri
import com.foxdebug.acode.MainActivity
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class ShortcutMoverTest {
    private val context = RuntimeEnvironment.getApplication()
    private val manager = context.getSystemService(ShortcutManager::class.java)
    private val activity = MainActivity::class.java.name
    private val oldLauncher = ComponentName(context, activity + "IconDefault")
    private val newLauncher = ComponentName(context, activity + "IconPro")

    @Test
    fun opensTheActivityInsteadOfTheAliasThatGetsDisabled() {
        add("old", oldLauncher)
        add("other", ComponentName("com.example", "com.example.Main"))

        ShortcutMover.move(context, newLauncher)

        val moved = manager.dynamicShortcuts.associateBy { it.id }
        val intent = moved.getValue("old").intent!!
        assertEquals(newLauncher, moved.getValue("old").activity)
        assertEquals(ComponentName(context, activity), intent.component)
        assertEquals(Uri.parse("acode://file/old"), intent.data)
        assertEquals("kept", intent.getStringExtra("extra"))
        assertEquals("com.example", moved.getValue("other").intent!!.component!!.packageName)
    }

    private fun add(id: String, target: ComponentName) {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("acode://file/$id"))
            .setComponent(target)
            .putExtra("extra", "kept")
        manager.addDynamicShortcuts(
            listOf(
                ShortcutInfo.Builder(context, id)
                    .setShortLabel(id)
                    .setActivity(oldLauncher)
                    .setIntent(intent)
                    .build(),
            ),
        )
    }
}
