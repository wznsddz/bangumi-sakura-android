package com.sakura.bangumi

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.HapticFeedbackConstants
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class AndroidBridge(
    private val activity: MainActivity,
    private val webView: WebView,
    private val config: AppConfig,
    private val api: BangumiApiClient
) {
    private val executor = Executors.newFixedThreadPool(8)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val airingCache = ConcurrentHashMap<Int, Pair<Long, JSONObject>>()
    private val bundleCache = ConcurrentHashMap<Int, Pair<Long, JSONObject>>()
    private val extrasCache = ConcurrentHashMap<Int, Pair<Long, JSONObject>>()
    private val userCache = ConcurrentHashMap<String, Pair<Long, JSONObject>>()
    private val monoCache = ConcurrentHashMap<String, Pair<Long, JSONObject>>()

    @JavascriptInterface
    fun haptic(kind: String) {
        mainHandler.post {
            val code = when (kind) {
                "confirm" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    HapticFeedbackConstants.CONFIRM
                } else {
                    HapticFeedbackConstants.VIRTUAL_KEY
                }
                "tap" -> HapticFeedbackConstants.KEYBOARD_TAP
                else -> HapticFeedbackConstants.CLOCK_TICK
            }
            webView.performHapticFeedback(code)
        }
    }

    @JavascriptInterface
    fun invoke(callId: Int, method: String, argsJson: String) {
        executor.execute {
            val response = try {
                val args = if (argsJson.isBlank()) JSONArray() else JSONArray(argsJson)
                val data = dispatch(method, args)
                JSONObject().put("ok", true).put("data", data)
            } catch (e: BangumiApiException) {
                JSONObject().put("ok", false).put("error", e.message).put("status_code", e.statusCode)
            } catch (e: java.util.concurrent.ExecutionException) {
                val cause = e.cause
                if (cause is BangumiApiException) {
                    JSONObject().put("ok", false).put("error", cause.message).put("status_code", cause.statusCode)
                } else {
                    JSONObject().put("ok", false).put("error", cause?.message ?: "网络请求超时，请重试").put("status_code", 500)
                }
            } catch (e: Exception) {
                JSONObject().put("ok", false).put("error", e.message ?: "请求失败，请稍后重试").put("status_code", 500)
            }
            val quoted = JSONObject.quote(response.toString())
            mainHandler.post {
                webView.evaluateJavascript("window.__onNativeResult($callId, $quoted)", null)
            }
        }
    }

    private fun optNullableInt(args: JSONArray, index: Int): Int? {
        if (index >= args.length() || args.isNull(index)) return null
        val v = args.opt(index) ?: return null
        return when (v) {
            is Number -> v.toInt()
            is String -> v.toIntOrNull()
            else -> null
        }
    }

    private fun optNullableLong(args: JSONArray, index: Int): Long? {
        if (index >= args.length() || args.isNull(index)) return null
        val v = args.opt(index) ?: return null
        return when (v) {
            is Number -> v.toLong()
            is String -> v.toLongOrNull()
            else -> null
        }
    }

    private fun optNullableString(args: JSONArray, index: Int): String? {
        if (index >= args.length() || args.isNull(index)) return null
        return args.optString(index)
    }

    private fun ensureUsername(): String {
        val cached = config.cachedUser.optString("username", "")
        if (cached.isNotEmpty()) return cached
        val me = api.getMe()
        config.cachedUser = me
        return me.optString("username", "")
    }

    private fun buildWebUrl(pathOrUrl: String): String {
        if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) return pathOrUrl
        val clean = if (pathOrUrl.startsWith("/")) pathOrUrl else "/$pathOrUrl"
        return "https://${config.domain}$clean"
    }

    private fun buildWebLoginStatus(): JSONObject {
        val cm = CookieManager.getInstance()
        val nextCookie = cm.getCookie("https://next.bgm.tv/") ?: ""
        val classicCookie = (cm.getCookie("https://bgm.tv/") ?: "") + ";" +
            (cm.getCookie("https://${config.domain}/") ?: "")
        val nextLoggedIn = nextCookie.contains("chiiNextSessionID")
        val classicLoggedIn = classicCookie.contains("chii_auth")
        return JSONObject()
            .put("web_logged_in", nextLoggedIn || classicLoggedIn)
            .put("next_logged_in", nextLoggedIn)
            .put("classic_logged_in", classicLoggedIn)
    }

    private fun publicSettingsWithLogin(): JSONObject {
        val st = buildWebLoginStatus()
        return config.toPublicJson().apply {
            put("web_logged_in", st.optBoolean("web_logged_in"))
            put("next_logged_in", st.optBoolean("next_logged_in"))
            put("classic_logged_in", st.optBoolean("classic_logged_in"))
        }
    }

    private fun dispatch(method: String, args: JSONArray): Any {
        return when (method) {
            "get_settings" -> publicSettingsWithLogin()

            "get_web_login_status" -> buildWebLoginStatus()

            "clear_web_cookies" -> {
                val cm = CookieManager.getInstance()
                cm.removeAllCookies(null)
                cm.flush()
                buildWebLoginStatus()
            }

            "set_theme" -> {
                val theme = optNullableString(args, 0) ?: "light"
                config.theme = theme
                mainHandler.post { activity.applySystemBars(config.theme) }
                publicSettingsWithLogin()
            }

            "save_settings" -> {
                optNullableString(args, 0)?.let {
                    config.accessToken = it
                    if (it.isBlank()) config.cachedUser = JSONObject()
                }
                optNullableString(args, 1)?.let { config.domain = it }
                optNullableString(args, 2)?.let {
                    config.theme = it
                    mainHandler.post { activity.applySystemBars(config.theme) }
                }
                optNullableString(args, 3)?.let { config.userAgent = it }
                optNullableString(args, 4)?.let { config.defaultLayout = it }
                publicSettingsWithLogin()
            }

            "verify_token" -> {
                val overrideToken = optNullableString(args, 0)
                if (!overrideToken.isNullOrBlank()) config.accessToken = overrideToken
                val me = api.getMe()
                config.cachedUser = me
                JSONObject().put("user", me).put("settings", publicSettingsWithLogin())
            }

            "clear_token" -> {
                config.accessToken = ""
                config.cachedUser = JSONObject()
                airingCache.clear()
                bundleCache.clear()
                publicSettingsWithLogin()
            }

            "get_collections" -> {
                val subjectType = optNullableInt(args, 0)
                val colType = optNullableInt(args, 1) ?: 3
                val limit = optNullableInt(args, 2) ?: 30
                val offset = optNullableInt(args, 3) ?: 0
                val username = ensureUsername()
                api.getCollections(username, subjectType, colType, limit, offset)
            }

            "get_airing_progress_batch" -> {
                val arr = args.optJSONArray(0) ?: JSONArray()
                val force = args.optBoolean(1, false)
                val now = System.currentTimeMillis()
                val ttl = 600_000L
                val out = JSONObject()
                val missing = mutableListOf<Int>()
                for (i in 0 until arr.length()) {
                    val sid = arr.optInt(i, 0)
                    if (sid <= 0) continue
                    val cached = airingCache[sid]
                    if (!force && cached != null && (now - cached.first < ttl)) {
                        out.put(sid.toString(), cached.second)
                    } else {
                        missing.add(sid)
                    }
                }
                if (missing.isNotEmpty()) {
                    val fetched = api.getAiringProgressBatch(missing)
                    val keys = fetched.keys()
                    while (keys.hasNext()) {
                        val k = keys.next()
                        val v = fetched.getJSONObject(k)
                        k.toIntOrNull()?.let { airingCache[it] = now to v }
                        out.put(k, v)
                    }
                }
                out
            }

            "clear_airing_cache" -> {
                airingCache.clear()
                bundleCache.clear()
                extrasCache.clear()
                userCache.clear()
                monoCache.clear()
                JSONObject().put("cleared", true)
            }

            "get_subject_bundle" -> {
                val sid = optNullableInt(args, 0) ?: throw BangumiApiException("缺少条目 ID", 400)
                val force = args.optBoolean(1, false)
                val now = System.currentTimeMillis()
                val cached = bundleCache[sid]
                if (!force && cached != null && (now - cached.first < 300_000L)) {
                    cached.second
                } else {
                    val uname = if (config.accessToken.isNotEmpty()) {
                        try { ensureUsername() } catch (_: Exception) { null }
                    } else null
                    val bundle = api.getSubjectBundleParallel(sid, uname)
                    if (!bundle.optBoolean("partial", false)) {
                        bundleCache[sid] = now to bundle
                    }
                    bundle
                }
            }

            "get_subject_community" -> {
                val sid = optNullableInt(args, 0) ?: 0
                val tab = optNullableString(args, 1) ?: "comments"
                val offset = optNullableInt(args, 2) ?: 0
                api.getSubjectCommunity(sid, tab, offset)
            }

            "get_episode_bundle" -> {
                val epId = optNullableLong(args, 0) ?: throw BangumiApiException("缺少章节 ID", 400)
                api.getEpisodeBundle(epId)
            }

            "get_blog_bundle" -> {
                val blogId = optNullableLong(args, 0) ?: throw BangumiApiException("缺少日志 ID", 400)
                api.getBlogBundle(blogId)
            }

            "get_subject_topic" -> {
                val topicId = optNullableLong(args, 0) ?: throw BangumiApiException("缺少讨论 ID", 400)
                api.getSubjectTopic(topicId)
            }

            "get_group_topics" -> {
                val limit = optNullableInt(args, 0) ?: 20
                val offset = optNullableInt(args, 1) ?: 0
                api.getGroupTopics(limit, offset)
            }

            "get_group_topic" -> {
                val topicId = optNullableLong(args, 0) ?: throw BangumiApiException("缺少小组话题 ID", 400)
                api.getGroupTopic(topicId)
            }

            "get_trending_subjects" -> {
                val stype = optNullableInt(args, 0) ?: 2
                val limit = optNullableInt(args, 1) ?: 20
                val offset = optNullableInt(args, 2) ?: 0
                api.getTrendingSubjects(stype, limit, offset)
            }

            "browse_subjects" -> {
                val stype = optNullableInt(args, 0) ?: 2
                val sort = optNullableString(args, 1) ?: "rank"
                val page = optNullableInt(args, 2) ?: 1
                val year = optNullableInt(args, 3)
                val tag = optNullableString(args, 4)
                api.browseSubjects(stype, sort, page, year, tag)
            }

            "get_character_bundle" -> {
                val cid = optNullableInt(args, 0) ?: throw BangumiApiException("缺少角色 ID", 400)
                val key = "c:$cid"
                val now = System.currentTimeMillis()
                val cached = monoCache[key]
                if (cached != null && (now - cached.first < 600_000L)) {
                    cached.second
                } else {
                    val res = api.getCharacterBundle(cid)
                    monoCache[key] = now to res
                    res
                }
            }

            "get_person_bundle" -> {
                val pid = optNullableInt(args, 0) ?: throw BangumiApiException("缺少人物 ID", 400)
                val key = "p:$pid"
                val now = System.currentTimeMillis()
                val cached = monoCache[key]
                if (cached != null && (now - cached.first < 600_000L)) {
                    cached.second
                } else {
                    val res = api.getPersonBundle(pid)
                    monoCache[key] = now to res
                    res
                }
            }

            "get_notifications" -> {
                val limit = optNullableInt(args, 0) ?: 25
                val unreadOnly = args.optBoolean(1, false)
                api.getNotifications(limit, unreadOnly)
            }

            "clear_notifications" -> {
                val idsArr = args.optJSONArray(0)
                val ids = if (idsArr != null && idsArr.length() > 0) {
                    (0 until idsArr.length()).map { idsArr.getInt(it) }
                } else null
                api.clearNotifications(ids)
            }

            "create_timeline_say" -> {
                val content = (optNullableString(args, 0) ?: "").trim()
                if (content.isEmpty()) throw BangumiApiException("吐槽内容不能为空", 400)
                if (!api.hasNextSessionCookie() && config.accessToken.isEmpty()) {
                    throw BangumiApiException("请先在「我的 → 登录 Bangumi」登录后再发吐槽。", 401)
                }
                val token = TurnstileDialog.requestTokenBlocking(activity, config.theme == "dark" || config.theme == "amoled")
                if (token.isNullOrBlank()) {
                    JSONObject().put("cancelled", true)
                } else {
                    api.createTimelineSay(content, token)
                }
            }

            "create_reader_reply" -> {
                val kind = optNullableString(args, 0) ?: ""
                val targetId = optNullableLong(args, 1) ?: throw BangumiApiException("缺少目标 ID", 400)
                val content = (optNullableString(args, 2) ?: "").trim()
                val replyTo = optNullableLong(args, 3) ?: 0L
                if (content.isEmpty()) throw BangumiApiException("回复内容不能为空", 400)
                if (!api.hasNextSessionCookie() && config.accessToken.isEmpty()) {
                    throw BangumiApiException("请先在「我的 → 登录 Bangumi」登录后再发表回复。", 401)
                }
                val token = TurnstileDialog.requestTokenBlocking(activity, config.theme == "dark" || config.theme == "amoled")
                if (token.isNullOrBlank()) {
                    JSONObject().put("cancelled", true)
                } else {
                    api.createReaderReply(kind, targetId, content, replyTo, token)
                }
            }

            "get_subject_extras" -> {
                val sid = optNullableInt(args, 0) ?: throw BangumiApiException("缺少条目 ID", 400)
                val now = System.currentTimeMillis()
                val cached = extrasCache[sid]
                if (cached != null && (now - cached.first < 600_000L)) {
                    cached.second
                } else {
                    val extras = api.getSubjectExtrasParallel(sid)
                    extrasCache[sid] = now to extras
                    extras
                }
            }

            "get_user_profile" -> {
                val uname = (optNullableString(args, 0) ?: "").trim()
                if (uname.isEmpty()) throw BangumiApiException("缺少用户名", 400)
                val now = System.currentTimeMillis()
                val cached = userCache[uname]
                if (cached != null && (now - cached.first < 300_000L)) {
                    cached.second
                } else {
                    val profile = api.getUserProfile(uname)
                    userCache[uname] = now to profile
                    profile
                }
            }

            "get_user_timeline" -> {
                val uname = (optNullableString(args, 0) ?: "").trim()
                if (uname.isEmpty()) throw BangumiApiException("缺少用户名", 400)
                val until = optNullableLong(args, 1)
                val limit = optNullableInt(args, 2) ?: 20
                val fallback = userCache[uname]?.second
                    ?: try {
                        val p = api.getUserProfile(uname)
                        userCache[uname] = System.currentTimeMillis() to p
                        p
                    } catch (_: Exception) {
                        JSONObject().put("username", uname).put("nickname", uname)
                    }
                api.getUserTimelineByUsername(uname, limit, until, fallback)
            }

            "get_user_collections" -> {
                val uname = (optNullableString(args, 0) ?: "").trim()
                if (uname.isEmpty()) throw BangumiApiException("缺少用户名", 400)
                val subjectType = optNullableInt(args, 1)
                val colType = optNullableInt(args, 2) ?: 3
                val limit = optNullableInt(args, 3) ?: 20
                val offset = optNullableInt(args, 4) ?: 0
                api.getCollections(uname, subjectType, colType, limit, offset)
            }

            "save_collection_review" -> {
                val sid = optNullableInt(args, 0) ?: 0
                val colType = optNullableInt(args, 1) ?: 3
                val rate = optNullableInt(args, 2) ?: 0
                val comment = optNullableString(args, 3) ?: ""
                val tags = args.optJSONArray(4) ?: JSONArray()
                val isPrivate = args.optBoolean(5, false)
                val res = api.upsertCollection(sid, colType, rate, comment, tags, isPrivate)
                bundleCache.remove(sid)
                res
            }

            "set_episode_status" -> {
                val epId = optNullableInt(args, 0) ?: 0
                val statusType = optNullableInt(args, 1) ?: 0
                val sid = optNullableInt(args, 2)
                val res = api.setEpisodeStatus(epId, statusType)
                if (sid != null) {
                    airingCache.remove(sid)
                    bundleCache.remove(sid)
                }
                res
            }

            "batch_set_episodes" -> {
                val sid = optNullableInt(args, 0) ?: 0
                val idsArr = args.optJSONArray(1) ?: JSONArray()
                val statusType = optNullableInt(args, 2) ?: 2
                val ids = (0 until idsArr.length()).map { idsArr.getInt(it) }
                val res = api.batchSetEpisodesStatus(sid, ids, statusType)
                airingCache.remove(sid)
                bundleCache.remove(sid)
                res
            }

            "quick_watch_next" -> {
                val sid = optNullableInt(args, 0) ?: 0
                val res = api.incrementNextEpisode(sid)
                airingCache.remove(sid)
                bundleCache.remove(sid)
                res
            }

            "get_timeline" -> {
                val mode = optNullableString(args, 0) ?: "all"
                val until = optNullableLong(args, 1)
                val limit = optNullableInt(args, 2) ?: 20
                val cat = optNullableInt(args, 3)
                val username = if (mode == "me") ensureUsername() else config.cachedUser.optString("username", "")
                api.getTimeline(mode, username, limit, until, cat)
            }

            "get_timeline_replies" -> {
                val tid = optNullableLong(args, 0) ?: 0L
                api.getTimelineReplies(tid)
            }

            "create_timeline_reply" -> {
                val tid = optNullableLong(args, 0) ?: throw BangumiApiException("缺少动态 ID", 400)
                val content = (optNullableString(args, 1) ?: "").trim()
                val replyTo = optNullableLong(args, 2) ?: 0L
                if (content.isEmpty()) throw BangumiApiException("回复内容不能为空", 400)
                if (!api.hasNextSessionCookie() && config.accessToken.isEmpty()) {
                    throw BangumiApiException("请先在「我的 → 登录 Bangumi」登录后再回复好友动态。", 401)
                }
                val token = TurnstileDialog.requestTokenBlocking(activity, config.theme == "dark" || config.theme == "amoled")
                if (token.isNullOrBlank()) {
                    JSONObject().put("cancelled", true)
                } else {
                    api.createTimelineReply(tid, content, replyTo, token)
                }
            }

            "set_reaction" -> {
                val kind = optNullableString(args, 0) ?: ""
                val id = optNullableLong(args, 1) ?: 0L
                val value = optNullableInt(args, 2)
                api.setReaction(kind, id, value)
            }

            "search_subjects" -> {
                val kw = optNullableString(args, 0) ?: ""
                val stype = optNullableInt(args, 1)
                val offset = optNullableInt(args, 2) ?: 0
                if (kw.isBlank()) JSONObject().put("data", JSONArray()).put("total", 0)
                else api.searchSubjects(kw, stype, 15, offset)
            }

            "get_calendar" -> api.getCalendar()

            "test_connectivity" -> api.checkConnectivity()

            "open_bangumi_window" -> {
                val url = buildWebUrl(optNullableString(args, 0) ?: "/")
                val title = optNullableString(args, 1) ?: "Bangumi"
                mainHandler.post {
                    val intent = Intent(activity, BangumiWebActivity::class.java)
                        .putExtra(BangumiWebActivity.EXTRA_URL, url)
                        .putExtra(BangumiWebActivity.EXTRA_TITLE, title)
                    activity.startActivity(intent)
                }
                JSONObject().put("url", url)
            }

            "open_external_url" -> {
                val url = buildWebUrl(optNullableString(args, 0) ?: "/")
                mainHandler.post {
                    activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                }
                JSONObject().put("url", url)
            }

            else -> throw BangumiApiException("未知桥接方法：$method", 400)
        }
    }

    fun shutdown() {
        executor.shutdownNow()
        api.shutdown()
    }
}
