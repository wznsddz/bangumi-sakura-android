package com.sakura.bangumi

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Displays Bangumi's official Cloudflare Turnstile widget visibly so the user can
 * complete human verification before submitting a timeline reply.
 */
object TurnstileDialog {
    private const val SITE_KEY = "0x4AAAAAAABkMYinukE8nzYS"

    @SuppressLint("SetJavaScriptEnabled")
    fun requestTokenBlocking(activity: MainActivity, isDark: Boolean): String? {
        val result = AtomicReference<String?>(null)
        val latch = CountDownLatch(1)

        Handler(Looper.getMainLooper()).post {
            if (activity.isFinishing || activity.isDestroyed) {
                latch.countDown()
                return@post
            }

            fun dp(v: Int): Int = TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                v.toFloat(),
                activity.resources.displayMetrics
            ).toInt()

            val bg = if (isDark) Color.parseColor("#1E181B") else Color.parseColor("#FFFFFF")
            val fg = if (isDark) Color.parseColor("#F6EEF0") else Color.parseColor("#2A2024")
            val sub = if (isDark) Color.parseColor("#B9A6AD") else Color.parseColor("#75646A")

            val container = LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundColor(bg)
                setPadding(dp(16), dp(14), dp(16), dp(10))
            }

            container.addView(TextView(activity).apply {
                text = "安全验证"
                textSize = 16f
                setTextColor(fg)
            })
            container.addView(TextView(activity).apply {
                text = "Bangumi 要求提交回复前完成人机验证，验证通过后将自动发送："
                textSize = 12.5f
                setTextColor(sub)
                setPadding(0, dp(4), 0, dp(10))
            })

            val webView = WebView(activity).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(110)
                )
                setBackgroundColor(bg)
            }

            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

            webView.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            }
            webView.webViewClient = WebViewClient()

            container.addView(webView)

            val dialog = AlertDialog.Builder(activity)
                .setView(container)
                .setNegativeButton("取消") { d, _ -> d.dismiss() }
                .setCancelable(true)
                .create()

            val bridge = object {
                @JavascriptInterface
                fun onToken(token: String) {
                    result.set(token)
                    Handler(Looper.getMainLooper()).post {
                        if (dialog.isShowing) dialog.dismiss()
                    }
                }
            }
            webView.addJavascriptInterface(bridge, "TurnstileBridge")

            dialog.setOnDismissListener {
                try {
                    webView.destroy()
                } catch (_: Exception) {
                }
                latch.countDown()
            }

            val themeAttr = if (isDark) "dark" else "light"
            val bgHex = if (isDark) "#1E181B" else "#FFFFFF"
            val html = """
                <!DOCTYPE html>
                <html>
                <head>
                  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                  <style>
                    html, body {
                      margin: 0; padding: 0; background: $bgHex;
                      display: flex; align-items: center; justify-content: center;
                      min-height: 90px; overflow: hidden;
                    }
                  </style>
                  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
                </head>
                <body>
                  <div class="cf-turnstile"
                       data-sitekey="$SITE_KEY"
                       data-theme="$themeAttr"
                       data-callback="onTurnstilePass"></div>
                  <script>
                    function onTurnstilePass(token) {
                      if (window.TurnstileBridge) window.TurnstileBridge.onToken(token);
                    }
                  </script>
                </body>
                </html>
            """.trimIndent()

            dialog.show()
            webView.loadDataWithBaseURL("https://next.bgm.tv/", html, "text/html", "utf-8", null)
        }

        latch.await(120, TimeUnit.SECONDS)
        return result.get()
    }
}
