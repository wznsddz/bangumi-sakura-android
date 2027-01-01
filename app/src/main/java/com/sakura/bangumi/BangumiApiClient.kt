package com.sakura.bangumi

import okhttp3.ConnectionPool
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.time.LocalDate
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class BangumiApiException(
    override val message: String,
    val statusCode: Int = 0
) : Exception(message)

class BangumiApiClient(
    private val config: AppConfig,
    private val cookieProvider: (String) -> String = { "" }
) {
    companion object {
        private const val API_V0_BASE = "https://api.bgm.tv"
        private const val API_P1_BASE = "https://next.bgm.tv/p1"
        private val JSON_MEDIA = "application/json".toMediaType()

        private val TIMELINE_SUBJECT_VERBS = mapOf(
            1 to "想读", 2 to "想看", 3 to "想听", 4 to "想玩",
            5 to "读过", 6 to "看过", 7 to "听过", 8 to "玩过",
            9 to "在读", 10 to "在看", 11 to "在听", 12 to "在玩",
            13 to "搁置了", 14 to "抛弃了"
        )
    }

    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectionPool(ConnectionPool(12, 5, TimeUnit.MINUTES))
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private val probeClient: OkHttpClient = httpClient.newBuilder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(6, TimeUnit.SECONDS)
        .build()

    // Keep background batch hydration isolated from foreground user-triggered detail requests
    private val batchPool = Executors.newFixedThreadPool(3)
    private val detailPool = Executors.newFixedThreadPool(4)

    private fun buildUrl(base: String, params: Map<String, String?> = emptyMap()): String {
        val builder = base.toHttpUrl().newBuilder()
        for ((k, v) in params) {
            if (!v.isNullOrEmpty()) builder.addQueryParameter(k, v)
        }
        return builder.build().toString()
    }

    private fun requestRaw(
        method: String,
        url: String,
        jsonBody: String? = null,
        auth: Boolean = true,
        timeoutSec: Long = 15,
        useSessionCookie: Boolean = false
    ): Pair<Int, String> {
        val reqBuilder = Request.Builder()
            .url(url)
            .header("User-Agent", config.userAgent)
            .header("Accept", "application/json")

        val sessionCookie = if (useSessionCookie) cookieProvider(url) else ""
        if (sessionCookie.isNotEmpty()) {
            reqBuilder.header("Cookie", sessionCookie)
            reqBuilder.header("Origin", "https://next.bgm.tv")
            reqBuilder.header("Referer", "https://next.bgm.tv/")
        } else {
            val token = config.accessToken
            if (auth && token.isNotEmpty()) {
                reqBuilder.header("Authorization", "Bearer $token")
            }
        }

        // Send exact "Content-Type: application/json" without "; charset=utf-8" (Bangumi strictly checks exact match)
        val body = jsonBody?.toByteArray(Charsets.UTF_8)?.toRequestBody(JSON_MEDIA)
        val emptyJsonBody = "{}".toByteArray(Charsets.UTF_8).toRequestBody(JSON_MEDIA)
        if (body != null || method.uppercase() in setOf("POST", "PUT", "PATCH")) {
            reqBuilder.header("Content-Type", "application/json")
        }
        when (method.uppercase()) {
            "GET" -> reqBuilder.get()
            "HEAD" -> reqBuilder.head()
            "POST" -> reqBuilder.post(body ?: emptyJsonBody)
            "PUT" -> reqBuilder.put(body ?: emptyJsonBody)
            "PATCH" -> reqBuilder.patch(body ?: emptyJsonBody)
            "DELETE" -> if (body != null) reqBuilder.delete(body) else reqBuilder.delete()
        }

        val client = if (timeoutSec <= 6L) probeClient else httpClient

        try {
            client.newCall(reqBuilder.build()).execute().use { resp ->
                val text = resp.body?.string() ?: ""
                return resp.code to text
            }
        } catch (e: IOException) {
            throw BangumiApiException("网络请求失败：${e.message ?: "请检查网络连接或代理"}", 0)
        }
    }

    private fun requestJson(
        method: String,
        url: String,
        jsonBody: String? = null,
        auth: Boolean = true,
        useSessionCookie: Boolean = false
    ): Any {
        val (code, text) = requestRaw(method, url, jsonBody, auth, useSessionCookie = useSessionCookie)
        if (code == 204) return JSONObject().put("ok", true)
        if (code >= 400) {
            var msg = "HTTP $code"
            try {
                val obj = JSONObject(text)
                msg = obj.optString("description")
                    .ifEmpty { obj.optString("title") }
                    .ifEmpty { obj.optString("message") }
                    .ifEmpty { msg }
            } catch (_: Exception) {
                if (text.isNotEmpty()) msg = "$msg: ${text.take(140)}"
            }
            if (code == 401) msg = "Access Token 无效或已过期，请在设置中重新配置。"
            throw BangumiApiException(msg, code)
        }
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return JSONObject()
        return when {
            trimmed.startsWith("[") -> JSONArray(trimmed)
            trimmed.startsWith("{") -> JSONObject(trimmed)
            else -> JSONObject().put("raw", trimmed)
        }
    }

    fun getMe(): JSONObject {
        if (config.accessToken.isEmpty()) {
            throw BangumiApiException("尚未配置 Access Token。", 401)
        }
        return requestJson("GET", "$API_V0_BASE/v0/me") as JSONObject
    }

    fun getCollections(
        username: String,
        subjectType: Int?,
        collectionType: Int?,
        limit: Int = 30,
        offset: Int = 0
    ): JSONObject {
        val params = mutableMapOf(
            "limit" to limit.coerceIn(1, 50).toString(),
            "offset" to offset.coerceAtLeast(0).toString()
        )
        if (subjectType != null && subjectType > 0) params["subject_type"] = subjectType.toString()
        if (collectionType != null && collectionType > 0) params["type"] = collectionType.toString()
        val url = buildUrl("$API_V0_BASE/v0/users/$username/collections", params)
        return requestJson("GET", url) as JSONObject
    }

    fun getUserSubjectCollection(username: String, subjectId: Int): JSONObject? {
        return try {
            requestJson("GET", "$API_V0_BASE/v0/users/$username/collections/$subjectId") as JSONObject
        } catch (e: BangumiApiException) {
            if (e.statusCode == 404) null else throw e
        }
    }

    fun upsertCollection(
        subjectId: Int,
        collectionType: Int?,
        rate: Int?,
        comment: String?,
        tags: JSONArray?,
        isPrivate: Boolean?
    ): JSONObject {
        if (config.accessToken.isEmpty()) {
            throw BangumiApiException("请先配置 Access Token 才能修改收藏和写评价。", 401)
        }
        val payload = JSONObject()
        if (collectionType != null) payload.put("type", collectionType)
        if (rate != null) payload.put("rate", rate.coerceIn(0, 10))
        if (comment != null) payload.put("comment", comment)
        if (tags != null) payload.put("tags", tags)
        if (isPrivate != null) payload.put("private", isPrivate)
        return requestJson(
            "POST",
            "$API_V0_BASE/v0/users/-/collections/$subjectId",
            jsonBody = payload.toString()
        ) as JSONObject
    }

    fun getSubject(subjectId: Int): JSONObject {
        return requestJson("GET", "$API_V0_BASE/v0/subjects/$subjectId") as JSONObject
    }

    fun getSubjectCharacters(subjectId: Int): JSONArray {
        val raw = requestJson("GET", "$API_V0_BASE/v0/subjects/$subjectId/characters", auth = false)
        val arr = raw as? JSONArray ?: JSONArray()
        val list = mutableListOf<JSONObject>()
        for (i in 0 until arr.length()) {
            arr.optJSONObject(i)?.let { list.add(it) }
        }
        fun relRank(rel: String): Int = when {
            rel.contains("主角") -> 0
            rel.contains("配角") -> 1
            rel.contains("客串") -> 2
            else -> 3
        }
        list.sortBy { relRank(it.optString("relation", "")) }
        val sorted = JSONArray()
        for (c in list) sorted.put(c)
        return sorted
    }

    fun getSubjectRelations(subjectId: Int): JSONArray {
        val raw = requestJson("GET", "$API_V0_BASE/v0/subjects/$subjectId/subjects", auth = false)
        return raw as? JSONArray ?: JSONArray()
    }

    fun getSubjectExtrasParallel(subjectId: Int): JSONObject {
        val charFut = detailPool.submit<JSONArray> {
            try { withRetry { getSubjectCharacters(subjectId) } }
            catch (_: Exception) { JSONArray() }
        }
        val relFut = detailPool.submit<JSONArray> {
            try { withRetry { getSubjectRelations(subjectId) } }
            catch (_: Exception) { JSONArray() }
        }
        return JSONObject()
            .put("characters", charFut.get())
            .put("relations", relFut.get())
    }

    fun getUserProfile(username: String): JSONObject {
        val encoded = java.net.URLEncoder.encode(username.trim(), "UTF-8").replace("+", "%20")
        return requestJson("GET", "$API_V0_BASE/v0/users/$encoded", auth = config.accessToken.isNotEmpty()) as JSONObject
    }

    fun getUserTimelineByUsername(
        username: String,
        limit: Int = 20,
        until: Long? = null,
        fallbackUser: JSONObject? = null
    ): JSONArray {
        val encoded = java.net.URLEncoder.encode(username.trim(), "UTF-8").replace("+", "%20")
        val params = mutableMapOf("limit" to limit.coerceIn(1, 20).toString())
        if (until != null && until > 0) params["until"] = until.toString()
        val url = buildUrl("$API_P1_BASE/users/$encoded/timeline", params)
        val raw = requestJson("GET", url, auth = config.accessToken.isNotEmpty())
        val arr = when (raw) {
            is JSONArray -> raw
            is JSONObject -> raw.optJSONArray("data") ?: JSONArray()
            else -> JSONArray()
        }
        val out = JSONArray()
        for (i in 0 until arr.length()) {
            val it = arr.optJSONObject(i) ?: continue
            out.put(normalizeTimelineItem(it, config.domain, fallbackUser))
        }
        return out
    }

    fun getUserEpisodes(subjectId: Int, limit: Int = 100, offset: Int = 0): JSONObject {
        if (config.accessToken.isEmpty()) {
            return wrapPublicEpisodes(subjectId, limit, offset)
        }
        return try {
            val url = buildUrl(
                "$API_V0_BASE/v0/users/-/collections/$subjectId/episodes",
                mapOf("limit" to limit.toString(), "offset" to offset.toString())
            )
            requestJson("GET", url) as JSONObject
        } catch (e: BangumiApiException) {
            if (e.statusCode == 404) wrapPublicEpisodes(subjectId, limit, offset) else throw e
        }
    }

    private fun wrapPublicEpisodes(subjectId: Int, limit: Int, offset: Int): JSONObject {
        val url = buildUrl(
            "$API_V0_BASE/v0/episodes",
            mapOf("subject_id" to subjectId.toString(), "limit" to limit.toString(), "offset" to offset.toString())
        )
        val raw = requestJson("GET", url, auth = false) as JSONObject
        val src = raw.optJSONArray("data") ?: JSONArray()
        val wrapped = JSONArray()
        for (i in 0 until src.length()) {
            wrapped.put(JSONObject().put("episode", src.getJSONObject(i)).put("type", 0))
        }
        return JSONObject()
            .put("data", wrapped)
            .put("total", raw.optInt("total", wrapped.length()))
            .put("uncollected", true)
    }

    fun setEpisodeStatus(episodeId: Int, statusType: Int): JSONObject {
        if (config.accessToken.isEmpty()) {
            throw BangumiApiException("请先配置 Access Token 才能更新追番进度。", 401)
        }
        val body = JSONObject().put("type", statusType).toString()
        return requestJson("PUT", "$API_V0_BASE/v0/users/-/collections/-/episodes/$episodeId", body) as JSONObject
    }

    fun batchSetEpisodesStatus(subjectId: Int, episodeIds: List<Int>, statusType: Int): JSONObject {
        if (config.accessToken.isEmpty()) {
            throw BangumiApiException("请先配置 Access Token 才能批量更新进度。", 401)
        }
        if (episodeIds.isEmpty()) return JSONObject().put("ok", true).put("count", 0)
        val arr = JSONArray()
        episodeIds.forEach { arr.put(it) }
        val body = JSONObject().put("episode_id", arr).put("type", statusType).toString()
        return try {
            requestJson("PATCH", "$API_V0_BASE/v0/users/-/collections/$subjectId/episodes", body)
            JSONObject().put("ok", true).put("count", episodeIds.size)
        } catch (e: BangumiApiException) {
            if (e.statusCode in setOf(400, 404, 405, 422)) {
                for (id in episodeIds) setEpisodeStatus(id, statusType)
                JSONObject().put("ok", true).put("count", episodeIds.size).put("fallback", true)
            } else {
                throw e
            }
        }
    }

    fun incrementNextEpisode(subjectId: Int): JSONObject {
        val epsResp = getUserEpisodes(subjectId, 100, 0)
        val items = epsResp.optJSONArray("data") ?: JSONArray()
        val mainList = mutableListOf<JSONObject>()
        val allList = mutableListOf<JSONObject>()
        for (i in 0 until items.length()) {
            val it = items.getJSONObject(i)
            allList.add(it)
            val ep = it.optJSONObject("episode")
            if (ep != null && ep.optInt("type", 0) == 0) mainList.add(it)
        }
        val target = mainList.ifEmpty { allList }
        for (it in target) {
            if (it.optInt("type", 0) != 2) {
                val ep = it.optJSONObject("episode") ?: continue
                val epId = ep.optInt("id", 0)
                if (epId > 0) {
                    setEpisodeStatus(epId, 2)
                    return JSONObject()
                        .put("ok", true)
                        .put("episode_id", epId)
                        .put("sort", ep.opt("sort"))
                        .put("name", ep.optString("name_cn").ifEmpty { ep.optString("name") })
                }
            }
        }
        return JSONObject().put("ok", false).put("message", "当前所有正片章节都已标记看过！")
    }

    fun summarizeEpisodesAiring(episodesData: JSONArray): JSONObject {
        val todayIso = LocalDate.now().toString()
        var totalMain = 0
        var airedCount = 0
        var watchedAired = 0
        var latestAiredSort: Double? = null
        var nextAirdate = ""
        val compactEps = JSONArray()

        for (i in 0 until episodesData.length()) {
            val item = episodesData.optJSONObject(i) ?: continue
            val ep = item.optJSONObject("episode") ?: continue
            if (ep.optInt("type", 0) != 0) continue
            totalMain++

            val airdate = ep.optString("airdate", "").trim()
            val status = item.optInt("type", 0)
            val sortVal = ep.optDouble("sort", Double.NaN)
            val validDate = airdate.length == 10 && airdate[4] == '-' && airdate[7] == '-'
            if (validDate) {
                if (airdate <= todayIso) {
                    airedCount++
                    if (status == 2) watchedAired++
                    if (!sortVal.isNaN() && (latestAiredSort == null || sortVal > latestAiredSort)) {
                        latestAiredSort = sortVal
                    }
                } else if (nextAirdate.isEmpty() || airdate < nextAirdate) {
                    nextAirdate = airdate
                }
            }

            val epId = ep.optInt("id", 0)
            if (epId > 0) {
                compactEps.put(
                    JSONObject()
                        .put("id", epId)
                        .put("sort", ep.opt("sort"))
                        .put("ep_type", 0)
                        .put("status", status)
                        .put("airdate", airdate)
                        .put("name", ep.optString("name_cn").ifEmpty { ep.optString("name") })
                )
            }
        }

        return JSONObject()
            .put("total_main", totalMain)
            .put("aired_count", airedCount)
            .put("watched_aired", watchedAired)
            .put("unwatched_aired", (airedCount - watchedAired).coerceAtLeast(0))
            .put("latest_aired_sort", latestAiredSort?.let { if (it % 1.0 == 0.0) it.toInt() else it } ?: JSONObject.NULL)
            .put("next_airdate", nextAirdate)
            .put("episodes", compactEps)
    }

    fun getAiringProgressBatch(subjectIds: List<Int>): JSONObject {
        val unique = subjectIds.distinct().take(30)
        val result = JSONObject()
        if (unique.isEmpty()) return result

        val futures = unique.map { sid ->
            batchPool.submit<Pair<Int, JSONObject?>> {
                var lastSummary: JSONObject? = null
                for (attempt in 0..1) {
                    try {
                        val eps = getUserEpisodes(sid, 100, 0)
                        lastSummary = summarizeEpisodesAiring(eps.optJSONArray("data") ?: JSONArray())
                        break
                    } catch (_: Exception) {
                        if (attempt == 0) {
                            try { Thread.sleep(250) } catch (_: InterruptedException) {}
                        }
                    }
                }
                sid to lastSummary
            }
        }
        for (f in futures) {
            val (sid, summary) = f.get()
            if (summary != null) result.put(sid.toString(), summary)
        }
        return result
    }

    private fun <T> withRetry(block: () -> T): T {
        var lastErr: Exception? = null
        for (attempt in 0..1) {
            try {
                return block()
            } catch (e: BangumiApiException) {
                lastErr = e
                // Don't retry client errors like 401/403/404
                if (e.statusCode in 400..499 && e.statusCode != 429) throw e
                if (attempt == 0) {
                    try { Thread.sleep(300) } catch (_: InterruptedException) {}
                }
            } catch (e: Exception) {
                lastErr = e
                if (attempt == 0) {
                    try { Thread.sleep(300) } catch (_: InterruptedException) {}
                }
            }
        }
        throw lastErr ?: BangumiApiException("网络请求失败，请稍后重试", 0)
    }

    fun getSubjectBundleParallel(subjectId: Int, username: String?): JSONObject {
        val subjFut = detailPool.submit<Pair<JSONObject?, String?>> {
            try { withRetry { getSubject(subjectId) } to null }
            catch (e: Exception) { null to (e.message ?: "条目信息加载超时") }
        }
        val epsFut = detailPool.submit<Pair<JSONObject?, String?>> {
            try { withRetry { getUserEpisodes(subjectId, 100, 0) } to null }
            catch (e: Exception) { null to (e.message ?: "分集列表加载超时") }
        }
        val colFut = if (!username.isNullOrEmpty()) {
            detailPool.submit<JSONObject?> {
                try { withRetry { getUserSubjectCollection(username, subjectId) } }
                catch (_: Exception) { null }
            }
        } else null

        val (subject, subjErr) = subjFut.get()
        val (episodes, epsErr) = epsFut.get()
        val collection: Any = colFut?.get() ?: JSONObject.NULL

        if (subject == null && episodes == null) {
            throw BangumiApiException(subjErr ?: epsErr ?: "条目详情加载超时，请重试", 0)
        }

        return JSONObject()
            .put("subject", subject ?: JSONObject().put("id", subjectId))
            .put("collection", collection)
            .put("episodes", episodes ?: JSONObject().put("data", JSONArray()).put("total", 0))
            .put("subject_error", subjErr ?: JSONObject.NULL)
            .put("episodes_error", epsErr ?: JSONObject.NULL)
            .put("partial", subjErr != null || epsErr != null)
    }

    fun shutdown() {
        batchPool.shutdownNow()
        detailPool.shutdownNow()
    }

    fun searchSubjects(keyword: String, subjectType: Int?, limit: Int = 15, offset: Int = 0): JSONObject {
        val kw = keyword.trim()
        val lim = limit.coerceIn(1, 20)
        val off = offset.coerceAtLeast(0)

        // 1. Primary: fast slim p1 search (~4x faster & ~6x smaller payload than v0 search)
        try {
            val body = JSONObject().put("keyword", kw)
            if (subjectType != null && subjectType > 0) {
                body.put("filter", JSONObject().put("type", JSONArray().put(subjectType)))
            }
            val url = buildUrl(
                "$API_P1_BASE/search/subjects",
                mapOf("limit" to lim.toString(), "offset" to off.toString())
            )
            val raw = requestJson("POST", url, body.toString(), auth = config.accessToken.isNotEmpty()) as JSONObject
            val arr = raw.optJSONArray("data") ?: JSONArray()
            val normalized = JSONArray()
            for (i in 0 until arr.length()) {
                val s = arr.optJSONObject(i) ?: continue
                normalized.put(
                    JSONObject()
                        .put("id", s.optInt("id", 0))
                        .put("name", s.optString("name", ""))
                        .put("name_cn", s.optString("nameCN").ifEmpty { s.optString("name_cn") })
                        .put("type", s.optInt("type", 0))
                        .put("summary", s.optString("info").ifEmpty { s.optString("summary") })
                        .put("rating", s.optJSONObject("rating") ?: JSONObject())
                        .put("images", s.optJSONObject("images") ?: JSONObject())
                )
            }
            return JSONObject()
                .put("data", normalized)
                .put("total", raw.optInt("total", normalized.length()))
        } catch (primaryErr: Exception) {
            // 2. Fallback: fast legacy GET search endpoint
            try {
                val encodedKw = java.net.URLEncoder.encode(kw, "UTF-8").replace("+", "%20")
                val params = mutableMapOf(
                    "responseGroup" to "small",
                    "max_results" to lim.toString(),
                    "start" to off.toString()
                )
                if (subjectType != null && subjectType > 0) params["type"] = subjectType.toString()
                val legacyUrl = buildUrl("$API_V0_BASE/search/subject/$encodedKw", params)
                val raw = requestJson("GET", legacyUrl, auth = false) as JSONObject
                val arr = raw.optJSONArray("list") ?: JSONArray()
                val normalized = JSONArray()
                for (i in 0 until arr.length()) {
                    val s = arr.optJSONObject(i) ?: continue
                    normalized.put(
                        JSONObject()
                            .put("id", s.optInt("id", 0))
                            .put("name", s.optString("name", ""))
                            .put("name_cn", s.optString("name_cn", ""))
                            .put("type", s.optInt("type", 0))
                            .put("date", s.optString("air_date", ""))
                            .put("summary", s.optString("summary", ""))
                            .put("rating", s.optJSONObject("rating") ?: JSONObject())
                            .put("images", s.optJSONObject("images") ?: JSONObject())
                    )
                }
                return JSONObject()
                    .put("data", normalized)
                    .put("total", raw.optInt("results", normalized.length()))
            } catch (_: Exception) {
                throw primaryErr
            }
        }
    }

    fun getCalendar(): JSONArray {
        return requestJson("GET", "$API_V0_BASE/calendar", auth = false) as JSONArray
    }

    fun getTimeline(mode: String, username: String, limit: Int = 20, until: Long? = null, cat: Int? = null): JSONArray {
        val params = mutableMapOf("limit" to limit.coerceIn(1, 20).toString())
        if (until != null && until > 0) params["until"] = until.toString()
        if (cat != null && cat > 0) params["cat"] = cat.toString()

        val url = if (mode == "me") {
            if (username.isEmpty()) throw BangumiApiException("查看个人动态需要先配置 Access Token。", 401)
            buildUrl("$API_P1_BASE/users/$username/timeline", params)
        } else {
            params["mode"] = if (mode == "friends") "friends" else "all"
            buildUrl("$API_P1_BASE/timeline", params)
        }

        val raw = requestJson("GET", url, auth = (mode != "all" || config.accessToken.isNotEmpty()))
        val arr = when (raw) {
            is JSONArray -> raw
            is JSONObject -> raw.optJSONArray("data") ?: JSONArray()
            else -> JSONArray()
        }
        val out = JSONArray()
        val fallbackUser = if (mode == "me") config.cachedUser else null
        for (i in 0 until arr.length()) {
            val it = arr.optJSONObject(i) ?: continue
            out.put(normalizeTimelineItem(it, config.domain, fallbackUser))
        }
        return out
    }

    fun hasNextSessionCookie(): Boolean {
        val c = cookieProvider("https://next.bgm.tv/")
        return c.contains("chiiNextSessionID")
    }

    fun getTimelineReplies(timelineId: Long): JSONArray {
        val raw = requestJson("GET", "$API_P1_BASE/timeline/$timelineId/replies", auth = config.accessToken.isNotEmpty())
        return raw as? JSONArray ?: JSONArray()
    }

    fun createTimelineReply(
        timelineId: Long,
        content: String,
        replyTo: Long = 0L,
        turnstileToken: String
    ): JSONObject {
        val useCookie = hasNextSessionCookie()
        if (!useCookie && config.accessToken.isEmpty()) {
            throw BangumiApiException("请先在「我的 → 登录 Bangumi」登录后才能回复好友动态。", 401)
        }
        val payload = JSONObject()
            .put("content", content)
            .put("replyTo", replyTo)
            .put("turnstileToken", turnstileToken)
            .toString()
        val url = "$API_P1_BASE/timeline/$timelineId/replies"
        return try {
            requestJson("POST", url, payload, auth = true, useSessionCookie = useCookie) as JSONObject
        } catch (e: BangumiApiException) {
            if (e.statusCode == 401 || e.statusCode == 403) {
                throw BangumiApiException(
                    "回复权限不足或未登录新站会话，请先在「我的 → 登录 Bangumi」登录一次再试。",
                    e.statusCode
                )
            }
            throw e
        }
    }

    fun setReaction(targetKind: String, targetId: Long, value: Int?): JSONObject {
        val useCookie = hasNextSessionCookie()
        if (!useCookie && config.accessToken.isEmpty()) {
            throw BangumiApiException("请先配置 Access Token 或在「我的 → 登录 Bangumi」登录后才能贴表情。", 401)
        }
        val url = when (targetKind) {
            "timeline" -> "$API_P1_BASE/timeline/$targetId/like"
            "collect" -> "$API_P1_BASE/subjects/-/collects/$targetId/like"
            "comment" -> "$API_P1_BASE/subjects/-/comments/$targetId/like"
            "ep_comment" -> "$API_P1_BASE/episodes/-/comments/$targetId/like"
            else -> throw BangumiApiException("不支持的表态目标类型：$targetKind", 400)
        }
        return try {
            if (value == null) {
                requestJson("DELETE", url, auth = true, useSessionCookie = useCookie) as JSONObject
            } else {
                requestJson("PUT", url, JSONObject().put("value", value).toString(), auth = true, useSessionCookie = useCookie) as JSONObject
            }
        } catch (e: BangumiApiException) {
            if (e.statusCode == 403) {
                throw BangumiApiException(
                    "当前 Token 缺少贴表情权限，请在「我的 → 登录 Bangumi」登录一次即可直接原生贴表情！",
                    403
                )
            }
            throw e
        }
    }

    fun getSubjectCommunity(subjectId: Int, tab: String, offset: Int = 0): JSONObject {
        val path = when (tab) {
            "reviews" -> "reviews"
            "topics" -> "topics"
            else -> "comments"
        }
        val limit = if (tab == "reviews") 10 else 15
        val url = buildUrl(
            "$API_P1_BASE/subjects/$subjectId/$path",
            mapOf("limit" to limit.toString(), "offset" to offset.toString())
        )
        return requestJson("GET", url, auth = config.accessToken.isNotEmpty()) as JSONObject
    }

    fun getEpisodeBundle(episodeId: Long): JSONObject {
        val epFut = detailPool.submit<JSONObject?> {
            try { withRetry { requestJson("GET", "$API_P1_BASE/episodes/$episodeId", auth = config.accessToken.isNotEmpty()) as JSONObject } }
            catch (_: Exception) { null }
        }
        val commFut = detailPool.submit<JSONArray> {
            withRetry {
                requestJson("GET", "$API_P1_BASE/episodes/$episodeId/comments", auth = config.accessToken.isNotEmpty()) as? JSONArray ?: JSONArray()
            }
        }
        val ep = epFut.get() ?: JSONObject().put("id", episodeId)
        val comments = commFut.get()
        return JSONObject().put("episode", ep).put("comments", comments)
    }

    fun getBlogBundle(blogId: Long): JSONObject {
        val blogFut = detailPool.submit<JSONObject> {
            withRetry { requestJson("GET", "$API_P1_BASE/blogs/$blogId", auth = config.accessToken.isNotEmpty()) as JSONObject }
        }
        val commFut = detailPool.submit<JSONArray> {
            try {
                withRetry {
                    requestJson("GET", "$API_P1_BASE/blogs/$blogId/comments", auth = config.accessToken.isNotEmpty()) as? JSONArray ?: JSONArray()
                }
            } catch (_: Exception) {
                JSONArray()
            }
        }
        return JSONObject().put("blog", blogFut.get()).put("comments", commFut.get())
    }

    fun getSubjectTopic(topicId: Long): JSONObject {
        return withRetry {
            requestJson("GET", "$API_P1_BASE/subjects/-/topics/$topicId", auth = config.accessToken.isNotEmpty()) as JSONObject
        }
    }

    fun getGroupTopics(limit: Int = 20, offset: Int = 0): JSONObject {
        val url = buildUrl(
            "$API_P1_BASE/groups/-/topics",
            mapOf("mode" to "all", "limit" to limit.coerceIn(1, 30).toString(), "offset" to offset.coerceAtLeast(0).toString())
        )
        return withRetry {
            requestJson("GET", url, auth = config.accessToken.isNotEmpty()) as JSONObject
        }
    }

    fun getGroupTopic(topicId: Long): JSONObject {
        return withRetry {
            requestJson("GET", "$API_P1_BASE/groups/-/topics/$topicId", auth = config.accessToken.isNotEmpty()) as JSONObject
        }
    }

    private fun normalizeP1Subject(s: JSONObject): JSONObject {
        return JSONObject()
            .put("id", s.optInt("id", 0))
            .put("name", s.optString("name", ""))
            .put("name_cn", s.optString("nameCN").ifEmpty { s.optString("name_cn") })
            .put("type", s.optInt("type", 0))
            .put("summary", s.optString("info").ifEmpty { s.optString("summary") })
            .put("meta_tags", s.optJSONArray("metaTags") ?: JSONArray())
            .put("rating", s.optJSONObject("rating") ?: JSONObject())
            .put("images", s.optJSONObject("images") ?: JSONObject())
    }

    fun getTrendingSubjects(subjectType: Int = 2, limit: Int = 20, offset: Int = 0): JSONObject {
        val url = buildUrl(
            "$API_P1_BASE/trending/subjects",
            mapOf(
                "type" to subjectType.toString(),
                "limit" to limit.coerceIn(1, 30).toString(),
                "offset" to offset.coerceAtLeast(0).toString()
            )
        )
        val raw = withRetry { requestJson("GET", url, auth = false) as JSONObject }
        val arr = raw.optJSONArray("data") ?: JSONArray()
        val normalized = JSONArray()
        for (i in 0 until arr.length()) {
            val entry = arr.optJSONObject(i) ?: continue
            val s = entry.optJSONObject("subject") ?: entry
            val obj = normalizeP1Subject(s)
            if (entry.has("count")) obj.put("trend_count", entry.optInt("count", 0))
            normalized.put(obj)
        }
        return JSONObject()
            .put("data", normalized)
            .put("total", raw.optInt("total", normalized.length()))
    }

    fun browseSubjects(
        subjectType: Int = 2,
        sort: String = "rank",
        page: Int = 1,
        year: Int? = null,
        tag: String? = null
    ): JSONObject {
        val validSort = if (sort in setOf("rank", "trends", "collects", "date", "title")) sort else "rank"
        val params = mutableMapOf(
            "type" to subjectType.toString(),
            "sort" to validSort,
            "page" to page.coerceAtLeast(1).toString()
        )
        if (year != null && year in 1900..2100) params["year"] = year.toString()
        if (!tag.isNullOrBlank()) {
            params["tags"] = tag.trim()
            params["tagsCat"] = "subject"
        }
        val url = buildUrl("$API_P1_BASE/subjects", params)
        var raw = withRetry { requestJson("GET", url, auth = false) as JSONObject }
        var arr = raw.optJSONArray("data") ?: JSONArray()
        // Fallback to wiki meta tag lookup if user-tag query returned empty
        if (arr.length() == 0 && !tag.isNullOrBlank()) {
            params["tagsCat"] = "meta"
            val metaUrl = buildUrl("$API_P1_BASE/subjects", params)
            raw = withRetry { requestJson("GET", metaUrl, auth = false) as JSONObject }
            arr = raw.optJSONArray("data") ?: JSONArray()
        }
        val normalized = JSONArray()
        for (i in 0 until arr.length()) {
            val s = arr.optJSONObject(i) ?: continue
            normalized.put(normalizeP1Subject(s))
        }
        return JSONObject()
            .put("data", normalized)
            .put("total", raw.optInt("total", normalized.length()))
    }

    fun getCharacterBundle(charId: Int): JSONObject {
        val infoFut = detailPool.submit<JSONObject> {
            withRetry { requestJson("GET", "$API_V0_BASE/v0/characters/$charId", auth = false) as JSONObject }
        }
        val subjFut = detailPool.submit<JSONArray> {
            try { withRetry { requestJson("GET", "$API_V0_BASE/v0/characters/$charId/subjects", auth = false) as? JSONArray ?: JSONArray() } }
            catch (_: Exception) { JSONArray() }
        }
        val prsnFut = detailPool.submit<JSONArray> {
            try { withRetry { requestJson("GET", "$API_V0_BASE/v0/characters/$charId/persons", auth = false) as? JSONArray ?: JSONArray() } }
            catch (_: Exception) { JSONArray() }
        }
        return JSONObject()
            .put("info", infoFut.get())
            .put("subjects", subjFut.get())
            .put("persons", prsnFut.get())
    }

    fun getPersonBundle(personId: Int): JSONObject {
        val infoFut = detailPool.submit<JSONObject> {
            withRetry { requestJson("GET", "$API_V0_BASE/v0/persons/$personId", auth = false) as JSONObject }
        }
        val subjFut = detailPool.submit<JSONArray> {
            try { withRetry { requestJson("GET", "$API_V0_BASE/v0/persons/$personId/subjects", auth = false) as? JSONArray ?: JSONArray() } }
            catch (_: Exception) { JSONArray() }
        }
        val charFut = detailPool.submit<JSONArray> {
            try { withRetry { requestJson("GET", "$API_V0_BASE/v0/persons/$personId/characters", auth = false) as? JSONArray ?: JSONArray() } }
            catch (_: Exception) { JSONArray() }
        }
        return JSONObject()
            .put("info", infoFut.get())
            .put("subjects", subjFut.get())
            .put("characters", charFut.get())
    }

    fun getNotifications(limit: Int = 25, unreadOnly: Boolean = false): JSONObject {
        val useCookie = hasNextSessionCookie()
        if (!useCookie && config.accessToken.isEmpty()) {
            throw BangumiApiException("查看通知需先配置 Token 或登录内置浏览器。", 401)
        }
        val params = mutableMapOf("limit" to limit.coerceIn(1, 40).toString())
        if (unreadOnly) params["unread"] = "true"
        val url = buildUrl("$API_P1_BASE/notify", params)
        val raw = requestJson("GET", url, auth = true, useSessionCookie = useCookie)
        return when (raw) {
            is JSONObject -> raw
            is JSONArray -> JSONObject().put("data", raw).put("total", raw.length())
            else -> JSONObject().put("data", JSONArray()).put("total", 0)
        }
    }

    fun clearNotifications(ids: List<Int>? = null): JSONObject {
        val useCookie = hasNextSessionCookie()
        if (!useCookie && config.accessToken.isEmpty()) {
            throw BangumiApiException("请先登录或配置 Token。", 401)
        }
        val body = JSONObject()
        if (!ids.isNullOrEmpty()) {
            val arr = JSONArray()
            ids.forEach { arr.put(it) }
            body.put("id", arr)
        }
        return requestJson("POST", "$API_P1_BASE/clear-notify", body.toString(), auth = true, useSessionCookie = useCookie) as JSONObject
    }

    fun createTimelineSay(content: String, turnstileToken: String): JSONObject {
        val useCookie = hasNextSessionCookie()
        if (!useCookie && config.accessToken.isEmpty()) {
            throw BangumiApiException("请先在「我的 → 登录 Bangumi」登录后才能发布时间线吐槽。", 401)
        }
        val payload = JSONObject()
            .put("content", content)
            .put("turnstileToken", turnstileToken)
            .toString()
        return try {
            requestJson("POST", "$API_P1_BASE/timeline", payload, auth = true, useSessionCookie = useCookie) as JSONObject
        } catch (e: BangumiApiException) {
            if (e.statusCode == 401 || e.statusCode == 403) {
                throw BangumiApiException("发布权限不足或未登录新站会话，请先在「我的 → 登录 Bangumi」登录一次再试。", e.statusCode)
            }
            throw e
        }
    }

    fun createReaderReply(
        kind: String,
        targetId: Long,
        content: String,
        replyTo: Long = 0L,
        turnstileToken: String
    ): JSONObject {
        val useCookie = hasNextSessionCookie()
        if (!useCookie && config.accessToken.isEmpty()) {
            throw BangumiApiException("请先在「我的 → 登录 Bangumi」登录后才能发表回复。", 401)
        }
        val url = when (kind) {
            "episode" -> "$API_P1_BASE/episodes/$targetId/comments"
            "blog" -> "$API_P1_BASE/blogs/$targetId/comments"
            "subject_topic" -> "$API_P1_BASE/subjects/-/topics/$targetId/replies"
            "group_topic" -> "$API_P1_BASE/groups/-/topics/$targetId/replies"
            else -> throw BangumiApiException("不支持的回复类型：$kind", 400)
        }
        val payload = JSONObject()
            .put("content", content)
            .put("replyTo", replyTo)
            .put("turnstileToken", turnstileToken)
            .toString()
        return try {
            requestJson("POST", url, payload, auth = true, useSessionCookie = useCookie) as JSONObject
        } catch (e: BangumiApiException) {
            if (e.statusCode == 401 || e.statusCode == 403) {
                throw BangumiApiException("回复权限不足或未登录新站会话，请先在「我的 → 登录 Bangumi」登录一次再试。", e.statusCode)
            }
            throw e
        }
    }

    fun checkConnectivity(): JSONArray {
        val targets = listOf(
            "官方 API (api.bgm.tv)" to "$API_V0_BASE/calendar",
            "动态/社区 API (next.bgm.tv)" to "$API_P1_BASE/timeline?limit=1",
            "封面图床 (lain.bgm.tv)" to "https://lain.bgm.tv/img/no_icon_subject.png"
        )
        val out = JSONArray()
        for ((name, url) in targets) {
            val t0 = System.currentTimeMillis()
            try {
                var (code, _) = requestRaw("HEAD", url, auth = false, timeoutSec = 6)
                if (code == 405) {
                    val res = requestRaw("GET", url, auth = false, timeoutSec = 6)
                    code = res.first
                }
                val ms = System.currentTimeMillis() - t0
                out.put(
                    JSONObject()
                        .put("name", name)
                        .put("ok", code in 200..399)
                        .put("status", code)
                        .put("latency_ms", ms)
                )
            } catch (e: Exception) {
                val ms = System.currentTimeMillis() - t0
                out.put(
                    JSONObject()
                        .put("name", name)
                        .put("ok", false)
                        .put("status", 0)
                        .put("latency_ms", ms)
                        .put("error", (e.message ?: "连接失败").take(90))
                )
            }
        }
        return out
    }

    private fun normalizeReactions(raw: JSONArray?): JSONArray {
        val out = JSONArray()
        if (raw == null) return out
        for (i in 0 until raw.length()) {
            val entry = raw.optJSONObject(i) ?: continue
            val usersRaw = entry.optJSONArray("users") ?: continue
            val users = JSONArray()
            for (j in 0 until usersRaw.length()) {
                val u = usersRaw.optJSONObject(j) ?: continue
                val uname = u.optString("username", "")
                users.put(
                    JSONObject()
                        .put("id", u.opt("id"))
                        .put("username", uname)
                        .put("nickname", u.optString("nickname").ifEmpty { uname })
                )
            }
            if (users.length() > 0) {
                out.put(JSONObject().put("value", entry.optInt("value", 0)).put("users", users))
            }
        }
        return out
    }

    private fun normalizeTimelineItem(
        item: JSONObject,
        domain: String,
        fallbackUser: JSONObject? = null
    ): JSONObject {
        val cat = item.optInt("cat", 0)
        val subType = item.optInt("type", 0)
        val memo = item.optJSONObject("memo") ?: JSONObject()
        val user = item.optJSONObject("user") ?: fallbackUser ?: JSONObject()
        val itemId = item.optLong("id", 0L)
        val username = user.optString("username").ifEmpty { user.optString("id") }
        val avatar = user.optJSONObject("avatar")

        val out = JSONObject()
            .put("id", itemId)
            .put("cat", cat)
            .put("type", subType)
            .put("batch", item.optBoolean("batch", false))
            .put("created_at", item.optLong("createdAt", 0L))
            .put("replies", item.optInt("replies", 0))
            .put("reactions", normalizeReactions(item.optJSONArray("reactions")))
            .put("reaction_target", JSONObject.NULL)
            .put("can_inline_replies", itemId > 0L)
            .put("source", item.optJSONObject("source")?.optString("name", "") ?: "")
            .put(
                "user",
                JSONObject()
                    .put("id", user.opt("id"))
                    .put("username", username)
                    .put("nickname", user.optString("nickname").ifEmpty { username.ifEmpty { "匿名用户" } })
                    .put("avatar", avatar?.optString("medium")?.ifEmpty { avatar.optString("small") } ?: "")
            )
            .put("action_text", "发布了新动态")
            .put("text", "")
            .put("rate", 0)
            .put("subjects", JSONArray())
            .put("blog", JSONObject.NULL)
            .put("index", JSONObject.NULL)
            .put("monos", JSONArray())
            .put("web_url", if (username.isNotEmpty()) "https://$domain/user/$username/timeline" else "https://$domain/timeline")
            .put("reply_url", if (username.isNotEmpty()) "https://$domain/user/$username/timeline" else "https://$domain/timeline")

        when (cat) {
            3 -> {
                val subjList = memo.optJSONArray("subject")
                if (subjList != null) {
                    out.put("action_text", TIMELINE_SUBJECT_VERBS[subType] ?: "收藏了")
                    val cards = JSONArray()
                    val comments = mutableListOf<String>()
                    var rate = 0
                    var collectId = 0L
                    for (i in 0 until subjList.length()) {
                        val entry = subjList.optJSONObject(i) ?: continue
                        val subj = entry.optJSONObject("subject") ?: JSONObject()
                        val imgs = subj.optJSONObject("images")
                        val rating = subj.optJSONObject("rating")
                        cards.put(
                            JSONObject()
                                .put("id", subj.optInt("id", 0))
                                .put("name", subj.optString("nameCN").ifEmpty { subj.optString("name") })
                                .put("name_orig", subj.optString("name"))
                                .put("type", subj.optInt("type", 0))
                                .put("info", subj.optString("info", ""))
                                .put("cover", imgs?.optString("common")?.ifEmpty { imgs.optString("medium") } ?: "")
                                .put("score", rating?.optDouble("score", 0.0) ?: 0.0)
                                .put("rank", rating?.optInt("rank", 0) ?: 0)
                                .put("rating_total", rating?.optInt("total", 0) ?: 0)
                        )
                        val c = entry.optString("comment", "")
                        if (c.isNotEmpty()) comments.add(c)
                        if (rate == 0) rate = entry.optInt("rate", 0)
                        if (collectId == 0L) collectId = entry.optLong("collectID", 0L)
                    }
                    out.put("subjects", cards)
                    out.put("text", comments.joinToString("\n"))
                    out.put("rate", rate)
                    if (collectId > 0L) {
                        out.put("reaction_target", JSONObject().put("kind", "collect").put("id", collectId))
                    }
                    if (cards.length() > 0) {
                        val firstId = cards.getJSONObject(0).optInt("id", 0)
                        if (firstId > 0) out.put("web_url", "https://$domain/subject/$firstId")
                    }
                    if (username.isNotEmpty()) {
                        out.put("reply_url", "https://$domain/user/$username/timeline?type=subject")
                    }
                }
            }
            4 -> {
                val prog = memo.optJSONObject("progress")
                val single = prog?.optJSONObject("single")
                val batch = prog?.optJSONObject("batch")
                if (single != null) {
                    val ep = single.optJSONObject("episode") ?: JSONObject()
                    val subj = single.optJSONObject("subject") ?: JSONObject()
                    val imgs = subj.optJSONObject("images")
                    val verb = when (subType) { 1 -> "想看"; 2 -> "看过"; 3 -> "抛弃"; else -> "更新了" }
                    val sortStr = ep.optString("sort", "")
                    val epName = ep.optString("nameCN").ifEmpty { ep.optString("name") }
                    out.put("action_text", "$verb ep.$sortStr $epName".trim())
                    val sid = subj.optInt("id", 0)
                    if (sid > 0) {
                        out.put(
                            "subjects",
                            JSONArray().put(
                                JSONObject()
                                    .put("id", sid)
                                    .put("name", subj.optString("nameCN").ifEmpty { subj.optString("name") })
                                    .put("cover", imgs?.optString("common")?.ifEmpty { imgs.optString("medium") } ?: "")
                                    .put("score", subj.optJSONObject("rating")?.optDouble("score", 0.0) ?: 0.0)
                            )
                        )
                        out.put("web_url", "https://$domain/subject/$sid")
                    }
                    val eid = ep.optInt("id", 0)
                    if (eid > 0) out.put("reply_url", "https://$domain/ep/$eid")
                } else if (batch != null) {
                    val subj = batch.optJSONObject("subject") ?: JSONObject()
                    val imgs = subj.optJSONObject("images")
                    val total = batch.optString("epsTotal", "?")
                    val upd = batch.optString("epsUpdate", "")
                    out.put("action_text", if (upd.isNotEmpty()) "完成了 $upd/$total 话" else "更新了收视进度（共 $total 话）")
                    val sid = subj.optInt("id", 0)
                    if (sid > 0) {
                        out.put(
                            "subjects",
                            JSONArray().put(
                                JSONObject()
                                    .put("id", sid)
                                    .put("name", subj.optString("nameCN").ifEmpty { subj.optString("name") })
                                    .put("cover", imgs?.optString("common")?.ifEmpty { imgs.optString("medium") } ?: "")
                                    .put("score", subj.optJSONObject("rating")?.optDouble("score", 0.0) ?: 0.0)
                            )
                        )
                        out.put("web_url", "https://$domain/subject/$sid")
                        out.put("reply_url", "https://$domain/subject/$sid")
                    }
                }
            }
            5 -> {
                val st = memo.optJSONObject("status")
                if (st != null) {
                    val tsukkomi = st.optString("tsukkomi", "")
                    val sign = st.optString("sign", "")
                    val nickname = st.optJSONObject("nickname")
                    when {
                        tsukkomi.isNotEmpty() -> {
                            out.put("action_text", "吐槽道")
                            out.put("text", tsukkomi)
                            if (itemId > 0L) {
                                out.put("reaction_target", JSONObject().put("kind", "timeline").put("id", itemId))
                                out.put("can_inline_replies", true)
                            }
                        }
                        sign.isNotEmpty() -> {
                            out.put("action_text", "更新了签名")
                            out.put("text", sign)
                        }
                        nickname != null -> {
                            out.put("action_text", "修改了昵称：${nickname.optString("before")} → ${nickname.optString("after")}")
                        }
                        else -> out.put("action_text", "更新了状态")
                    }
                    if (itemId > 0L && username.isNotEmpty()) {
                        out.put("reply_url", "https://$domain/user/$username/timeline/status/$itemId")
                    }
                }
            }
            6 -> {
                val blog = memo.optJSONObject("blog")
                if (blog != null) {
                    val bid = blog.optInt("id", 0)
                    out.put("action_text", "发表了新日志")
                    out.put(
                        "blog",
                        JSONObject()
                            .put("id", bid)
                            .put("title", blog.optString("title").ifEmpty { "无标题日志" })
                            .put("summary", blog.optString("summary"))
                            .put("icon", blog.optString("icon"))
                            .put("replies", blog.optInt("replies", 0))
                    )
                    if (bid > 0) {
                        out.put("web_url", "https://$domain/blog/$bid")
                        out.put("reply_url", "https://$domain/blog/$bid")
                    }
                }
            }
            7 -> {
                val idx = memo.optJSONObject("index")
                if (idx != null) {
                    val iid = idx.optInt("id", 0)
                    out.put("action_text", "更新了目录")
                    out.put(
                        "index",
                        JSONObject()
                            .put("id", iid)
                            .put("title", idx.optString("title").ifEmpty { "未命名目录" })
                            .put("total", idx.optInt("total", 0))
                    )
                    if (iid > 0) {
                        out.put("web_url", "https://$domain/index/$iid")
                        out.put("reply_url", "https://$domain/index/$iid")
                    }
                }
            }
            8 -> {
                val mono = memo.optJSONObject("mono")
                if (mono != null) {
                    out.put("action_text", if (subType == 1) "收藏了角色/人物" else "更新了角色/人物")
                    val monos = JSONArray()
                    val chars = mono.optJSONArray("characters") ?: JSONArray()
                    for (i in 0 until chars.length()) {
                        val c = chars.optJSONObject(i) ?: continue
                        val cid = c.optInt("id", 0)
                        val imgs = c.optJSONObject("images")
                        monos.put(
                            JSONObject()
                                .put("kind", "character")
                                .put("id", cid)
                                .put("name", c.optString("nameCN").ifEmpty { c.optString("name") })
                                .put("image", imgs?.optString("medium")?.ifEmpty { imgs.optString("small") } ?: "")
                                .put("url", "https://$domain/character/$cid")
                        )
                    }
                    val persons = mono.optJSONArray("persons") ?: JSONArray()
                    for (i in 0 until persons.length()) {
                        val p = persons.optJSONObject(i) ?: continue
                        val pid = p.optInt("id", 0)
                        val imgs = p.optJSONObject("images")
                        monos.put(
                            JSONObject()
                                .put("kind", "person")
                                .put("id", pid)
                                .put("name", p.optString("nameCN").ifEmpty { p.optString("name") })
                                .put("image", imgs?.optString("medium")?.ifEmpty { imgs.optString("small") } ?: "")
                                .put("url", "https://$domain/person/$pid")
                        )
                    }
                    out.put("monos", monos)
                    if (monos.length() > 0) {
                        val firstUrl = monos.getJSONObject(0).optString("url")
                        out.put("web_url", firstUrl)
                        out.put("reply_url", firstUrl)
                    }
                }
            }
            1 -> {
                val dailyMap = mapOf(1 to "注册了 Bangumi", 2 to "添加了新好友", 3 to "加入了小组", 4 to "创建了小组", 5 to "加入了乐园")
                out.put("action_text", dailyMap[subType] ?: "进行了一次日常操作")
            }
        }
        return out
    }
}
