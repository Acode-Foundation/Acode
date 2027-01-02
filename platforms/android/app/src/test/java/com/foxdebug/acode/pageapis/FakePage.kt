package com.foxdebug.acode.pageapis

import androidx.webkit.JavaScriptExecutionException
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewOutcomeReceiver
import org.json.JSONObject

/** Collects what a page receives. */
internal class FakePage : JavaScriptReplyProxy() {
    val answers = mutableListOf<JSONObject>()
    override fun postMessage(message: String) { answers.add(JSONObject(message)) }
    override fun postMessage(message: ByteArray) = Unit
    override fun executeJavaScript(
        script: String,
        receiver: WebViewOutcomeReceiver<String, JavaScriptExecutionException>?,
    ) = Unit
}
