package com.foxdebug.acode.sdcard

import android.database.sqlite.SQLiteDatabase
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [28])
class FuzzyFileFilterTest {
    private lateinit var database: SQLiteDatabase

    @Before
    fun createFiles() {
        database = SQLiteDatabase.create(null)
        database.execSQL("CREATE TABLE files (name TEXT, path TEXT)")
        for (path in listOf("main/index.js", "domain.js", "main.js", "mxaxixn.js", "100%_.txt", "a/b/app.json", "z/app.json")) {
            database.execSQL("INSERT INTO files VALUES (?, ?)", arrayOf(path.substringAfterLast('/'), "Project/$path"))
        }
    }

    @After
    fun closeDatabase() = database.close()

    @Test
    fun listsLikelyFilesFirst() {
        assertEquals(listOf("main.js", "domain.js", "index.js", "mxaxixn.js"), query("main"))
    }

    @Test
    fun matchesEveryWordInTheNameOrPath() {
        assertEquals(listOf("index.js"), query("index main"))
    }

    @Test
    fun listsFilesInFewerFoldersFirst() {
        assertEquals(listOf("Project/z/app.json", "Project/a/b/app.json"), query("app json", column = "path"))
    }

    @Test
    fun treatsWildcardsAsText() {
        assertEquals(listOf("100%_.txt"), query("%_"))
    }

    private fun query(text: String, column: String = "name"): List<String> {
        val filter = FuzzyFileFilter(text)
        val arguments = filter.conditionArguments + filter.orderArguments
        val sql = "SELECT $column FROM files WHERE ${filter.condition} ORDER BY ${filter.order}"
        return database.rawQuery(sql, arguments.toTypedArray()).use { cursor ->
            generateSequence { if (cursor.moveToNext()) cursor.getString(0) else null }.toList()
        }
    }
}
