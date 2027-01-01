package com.sakura.bangumi

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class BangumiWebActivity : AppCompatActivity() {
    companion object {
        const val EXTRA_URL = "extra_url"
        const val EXTRA_TITLE = "extra_title"
    }

    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var titleView: TextView
    private lateinit var loginSuccessBanner: TextView
    private var currentUrl: String = "https://bgm.tv/"
    private var isLoginFlow: Boolean = false

    private fun dp(value: Int): Int = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        value.toFloat(),
        resources.displayMetrics
    ).toInt()

    private fun finishAndSaveCookies() {
        CookieManager.getInstance().flush()
        finish()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val config = AppConfig(this)
        val isDark = config.theme == "dark" || config.theme == "amoled"
        val barBg = when (config.theme) {
            "amoled" -> Color.parseColor("#0A0A0C")
            "dark" -> Color.parseColor("#1E181B")
            else -> Color.parseColor("#FFFFFF")
        }
        val barText = if (isDark) Color.parseColor("#F6EEF0") else Color.parseColor("#2A2024")
        val dividerColor = when (config.theme) {
            "amoled" -> Color.parseColor("#222228")
            "dark" -> Color.parseColor("#352A30")
            "matcha" -> Color.parseColor("#DCEADC")
            "sky" -> Color.parseColor("#DCE8F5")
            else -> Color.parseColor("#EEDEE2")
        }
        val accent = when (config.theme) {
            "matcha" -> Color.parseColor("#4FA673")
            "sky" -> Color.parseColor("#4A9BE8")
            else -> Color.parseColor("#F09199")
        }
        val pillBg = when (config.theme) {
            "amoled" -> Color.parseColor("#2C1D22")
            "dark" -> Color.parseColor("#3A252B")
            "matcha" -> Color.parseColor("#E6F5EC")
            "sky" -> Color.parseColor("#E6F2FD")
            else -> Color.parseColor("#FCEBED")
        }
        val pillText = when (config.theme) {
            "amoled", "dark" -> Color.parseColor("#FFBFC5")
            "matcha" -> Color.parseColor("#2F7D50")
            "sky" -> Color.parseColor("#256FC2")
            else -> Color.parseColor("#D35667")
        }

        @Suppress("DEPRECATION")
        window.statusBarColor = barBg
        @Suppress("DEPRECATION")
        window.navigationBarColor = barBg
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = !isDark
            isAppearanceLightNavigationBars = !isDark
        }

        currentUrl = intent.getStringExtra(EXTRA_URL) ?: "https://${config.domain}/"
        val initialTitle = intent.getStringExtra(EXTRA_TITLE) ?: "Bangumi"
        isLoginFlow = currentUrl.contains("/login", ignoreCase = true)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(barBg)
        }

        // Native top toolbar with prominent one-tap "← 返回应用" pill
        val toolbar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10), dp(6), dp(8), dp(6))
            setBackgroundColor(barBg)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(52)
            )
        }

        val returnPill = TextView(this).apply {
            text = "← 返回"
            textSize = 13.5f
            setTypeface(null, Typeface.BOLD)
            setTextColor(pillText)
            gravity = Gravity.CENTER
            setPadding(dp(12), dp(6), dp(12), dp(6))
            background = GradientDrawable().apply {
                setColor(pillBg)
                cornerRadius = dp(999).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                dp(34)
            )
            setOnClickListener { finishAndSaveCookies() }
        }

        titleView = TextView(this).apply {
            text = initialTitle
            textSize = 14.5f
            setTypeface(null, Typeface.BOLD)
            setTextColor(barText)
            maxLines = 1
            ellipsize = android.text.TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginStart = dp(10)
                marginEnd = dp(6)
            }
        }

        fun makeIconBtn(label: String, onClick: () -> Unit): TextView {
            return TextView(this).apply {
                text = label
                textSize = 17f
                setTextColor(barText)
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(dp(36), dp(36))
                setOnClickListener { onClick() }
            }
        }

        val btnWebBack = makeIconBtn("‹") {
            if (webView.canGoBack()) webView.goBack() else finishAndSaveCookies()
        }
        val btnReload = makeIconBtn("↻") { webView.reload() }
        val btnExternal = makeIconBtn("↗") {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(webView.url ?: currentUrl)))
        }

        toolbar.addView(returnPill)
        toolbar.addView(titleView)
        toolbar.addView(btnWebBack)
        toolbar.addView(btnReload)
        toolbar.addView(btnExternal)
        root.addView(toolbar)

        // Subtle divider
        root.addView(View(this).apply {
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1))
            setBackgroundColor(dividerColor)
        })

        // Auto-shown banner when user finishes logging in
        loginSuccessBanner = TextView(this).apply {
            text = "✓ 已登录成功 · 点此立即返回应用"
            textSize = 13.5f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#3FA66C"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            visibility = View.GONE
            setOnClickListener { finishAndSaveCookies() }
        }
        root.addView(loginSuccessBanner)

        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(3))
            max = 100
            progressDrawable?.setTint(accent)
        }
        root.addView(progressBar)

        webView = WebView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }
        root.addView(webView)
        setContentView(root)

        ViewCompat.setOnApplyWindowInsetsListener(root) { view, windowInsets ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            windowInsets
        }
        ViewCompat.requestApplyInsets(root)

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val scheme = request.url.scheme ?: return false
                if (scheme == "http" || scheme == "https") return false
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, request.url))
                    true
                } catch (_: Exception) {
                    false
                }
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                CookieManager.getInstance().flush()
                if (isLoginFlow && !url.isNullOrBlank() && !url.contains("/login", ignoreCase = true)) {
                    val cookies = CookieManager.getInstance().getCookie(url) ?: ""
                    if (cookies.contains("chii_auth") || cookies.contains("chiiNextSessionID")) {
                        loginSuccessBanner.visibility = View.VISIBLE
                    }
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progressBar.progress = newProgress
                progressBar.visibility = if (newProgress >= 100) View.GONE else View.VISIBLE
            }

            override fun onReceivedTitle(view: WebView, title: String?) {
                if (!title.isNullOrBlank()) titleView.text = title
            }
        }

        webView.loadUrl(currentUrl)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack() && loginSuccessBanner.visibility != View.VISIBLE) {
                    webView.goBack()
                } else {
                    finishAndSaveCookies()
                }
            }
        })
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onDestroy() {
        CookieManager.getInstance().flush()
        webView.destroy()
        super.onDestroy()
    }
}
