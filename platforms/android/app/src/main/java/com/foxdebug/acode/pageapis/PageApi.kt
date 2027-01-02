package com.foxdebug.acode.pageapis

import android.net.Uri
import androidx.webkit.JavaScriptReplyProxy
import org.json.JSONObject

/** The native side of an API that Acode adds to pages. Everything runs on the main thread. */
internal interface PageApi {
    fun handle(action: String, request: PageRequest)

    /** The page is gone. */
    fun close() {}
}

/** What a page asks for. It waits for exactly one reply. */
internal class PageRequest(
    val params: JSONObject,
    val origin: Uri,
    private val page: JavaScriptReplyProxy,
) {
    private val id = params.getInt("id")

    fun reply(result: Any = true) = send("result", result)

    fun reject(error: PageApiError) =
        send("error", JSONObject().put("name", error.name).put("message", error.message))

    fun settle(result: Result<Any>) {
        result.onSuccess { reply(it) }.onFailure {
            reject(it as? PageApiError ?: PageApiError("UnknownError", it.message.orEmpty()))
        }
    }

    /** Tells the page something that it doesn't wait for. */
    fun sendEvent(event: JSONObject) = page.postMessage(event.toString())

    private fun send(key: String, value: Any) =
        page.postMessage(JSONObject().put("id", id).put(key, value).toString())
}

/** An error that pages receive as a `DOMException` of this [name] */
internal class PageApiError(val name: String, message: String) : Exception(message) {
    companion object {
        fun notFound(message: String) = PageApiError("NotFoundError", message)
        fun notAllowed(message: String) = PageApiError("NotAllowedError", message)
        fun network(message: String) = PageApiError("NetworkError", message)
    }
}
