package com.sakura.bangumi

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject

class AppConfig(context: Context) {
    private val prefs: SharedPreferences =
        context.getSharedPreferences("bangumi_sakura_prefs", Context.MODE_PRIVATE)

    companion object {
        const val DEFAULT_USER_AGENT = "bangumi-sakura-android/1.0.0 (https://bgm.tv)"
        val ALLOWED_DOMAINS = setOf("bgm.tv", "bangumi.tv", "chii.in")
        val ALLOWED_THEMES = setOf("light", "dark", "amoled", "matcha", "sky")
        val ALLOWED_LAYOUTS = setOf("board", "grid")
    }

    var accessToken: String
        get() = (prefs.getString("access_token", "") ?: "").trim()
        set(value) = prefs.edit().putString("access_token", value.trim()).apply()

    var domain: String
        get() {
            val d = prefs.getString("domain", "bgm.tv") ?: "bgm.tv"
            return if (d in ALLOWED_DOMAINS) d else "bgm.tv"
        }
        set(value) {
            if (value in ALLOWED_DOMAINS) prefs.edit().putString("domain", value).apply()
        }

    var theme: String
        get() {
            val t = prefs.getString("theme", "light") ?: "light"
            return if (t in ALLOWED_THEMES) t else "light"
        }
        set(value) {
            if (value in ALLOWED_THEMES) prefs.edit().putString("theme", value).apply()
        }

    var userAgent: String
        get() {
            val ua = (prefs.getString("user_agent", DEFAULT_USER_AGENT) ?: DEFAULT_USER_AGENT).trim()
            return ua.ifEmpty { DEFAULT_USER_AGENT }
        }
        set(value) {
            val v = value.trim()
            if (v.isNotEmpty()) prefs.edit().putString("user_agent", v).apply()
        }

    var defaultLayout: String
        get() {
            val l = prefs.getString("default_layout", "board") ?: "board"
            return if (l in ALLOWED_LAYOUTS) l else "board"
        }
        set(value) {
            if (value in ALLOWED_LAYOUTS) prefs.edit().putString("default_layout", value).apply()
        }

    var cachedUser: JSONObject
        get() {
            val raw = prefs.getString("cached_user", "{}") ?: "{}"
            return try {
                JSONObject(raw)
            } catch (_: Exception) {
                JSONObject()
            }
        }
        set(value) {
            prefs.edit().putString("cached_user", value.toString()).apply()
        }

    fun toPublicJson(): JSONObject {
        val tok = accessToken
        val masked = when {
            tok.isEmpty() -> ""
            tok.length <= 8 -> "*".repeat(tok.length)
            else -> "${tok.take(4)}...${tok.takeLast(4)}"
        }
        return JSONObject().apply {
            put("has_token", tok.isNotEmpty())
            put("token_masked", masked)
            put("domain", domain)
            put("theme", theme)
            put("user_agent", userAgent)
            put("default_collection_layout", defaultLayout)
            put("cached_user", cachedUser)
        }
    }
}
