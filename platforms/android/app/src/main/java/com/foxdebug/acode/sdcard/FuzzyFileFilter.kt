package com.foxdebug.acode.sdcard

/**
 * SQL for the indexed files whose name or path has the characters of every word
 * in order. The page ranks them, so the order only keeps likely matches on the
 * first page.
 */
internal class FuzzyFileFilter(text: String) {
    private val words = text.split(Regex("\\s+")).filter { it.isNotEmpty() }

    val condition = words.joinToString(" AND ") { "($NAME_LIKE OR $PATH_LIKE)" }

    val conditionArguments = words.flatMap { word -> List(2) { spread(word) } }

    val order = words.joinToString(" + ") {
        "CASE WHEN $NAME_LIKE THEN 0 WHEN $NAME_LIKE THEN 1 WHEN $PATH_LIKE THEN 2 WHEN $NAME_LIKE THEN 3 ELSE 4 END"
    } + ", LENGTH(name), LENGTH(path), name COLLATE NOCASE, path COLLATE NOCASE"

    val orderArguments = words.flatMap { word ->
        val escaped = WorkspaceIndex.escapeLike(word)
        listOf("$escaped%", "%$escaped%", "%$escaped%", spread(word))
    }

    private fun spread(word: String): String {
        val characters = word.codePoints().toArray().map { String(Character.toChars(it)) }
        return characters.joinToString("%", "%", "%") { WorkspaceIndex.escapeLike(it) }
    }

    private companion object {
        const val NAME_LIKE = "name LIKE ? ESCAPE '\\'"
        const val PATH_LIKE = "path LIKE ? ESCAPE '\\'"
    }
}
