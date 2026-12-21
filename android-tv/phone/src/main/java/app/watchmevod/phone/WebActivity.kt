// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import app.watchmevod.core.I18n
import app.watchmevod.core.data.LibraryMatch
import app.watchmevod.core.tr
import org.json.JSONObject
import java.net.URI

/**
 * Pozycja z Plex/Jellyfin na telefonie: aplikacja webowa serwera w WebView, od razu zalogowana
 * (logowanie z komputera wpisane do localStorage strony serwera – LibraryMatch.bootstrapHtml).
 */
class WebActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private var fullscreen: View? = null
    private var fullscreenCallback: WebChromeClient.CustomViewCallback? = null

    companion object {
        private const val EXTRA_URL = "url"
        private const val EXTRA_STORAGE = "storage"

        fun open(context: Context, url: String, storage: Map<String, String>): Boolean {
            val ok = runCatching { WebView.getCurrentWebViewPackage() != null }.getOrDefault(false)
            if (!ok) return false
            val i = Intent(context, WebActivity::class.java)
                .putExtra(EXTRA_URL, url)
                .putExtra(EXTRA_STORAGE, JSONObject(storage).toString())
            if (context !is Activity) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(i)
            return true
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        I18n.init(this)
        super.onCreate(savedInstanceState)
        val url = intent.getStringExtra(EXTRA_URL)?.takeIf { it.startsWith("https://") || it.startsWith("http://") } ?: return finish()
        web = try {
            WebView(this)
        } catch (e: Exception) {
            Toast.makeText(this, tr("This device can’t show websites (the system WebView component is missing)."), Toast.LENGTH_LONG).show()
            finish()
            return
        }
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(root)

        CookieManager.getInstance().setAcceptCookie(true)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.scheme == "http" || u.scheme == "https") return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)) }
                return true
            }

            override fun onPageFinished(view: WebView, url: String?) {
                CookieManager.getInstance().flush()
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                exitFullscreen()
                fullscreen = view
                fullscreenCallback = callback
                root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                web.visibility = View.INVISIBLE
            }

            override fun onHideCustomView() = exitFullscreen()
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    fullscreen != null -> exitFullscreen()
                    web.canGoBack() -> web.goBack()
                    else -> finish()
                }
            }
        })
        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState)
            return
        }
        val storage = runCatching {
            val o = JSONObject(intent.getStringExtra(EXTRA_STORAGE) ?: "{}")
            o.keys().asSequence().associateWith { o.getString(it) }
        }.getOrDefault(emptyMap())
        if (storage.isEmpty()) {
            web.loadUrl(url)
        } else {
            // Pusta strona w originie serwera wpisuje logowanie i przechodzi do pozycji.
            val origin = runCatching {
                val u = URI(url)
                if (u.scheme != null && u.rawAuthority != null) "${u.scheme}://${u.rawAuthority}/" else null
            }.getOrNull()
            if (origin != null) web.loadDataWithBaseURL(origin, LibraryMatch.bootstrapHtml(url, storage), "text/html", "utf-8", null)
            else web.loadUrl(url)
        }
    }

    private fun exitFullscreen() {
        val v = fullscreen ?: return
        root.removeView(v)
        fullscreen = null
        web.visibility = View.VISIBLE
        fullscreenCallback?.onCustomViewHidden()
        fullscreenCallback = null
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::web.isInitialized) web.saveState(outState)
    }

    override fun onResume() {
        super.onResume()
        if (::web.isInitialized) web.onResume()
    }

    override fun onPause() {
        if (::web.isInitialized) {
            web.onPause()
            CookieManager.getInstance().flush()
        }
        super.onPause()
    }

    override fun onDestroy() {
        if (::root.isInitialized && ::web.isInitialized) {
            root.removeView(web)
            web.destroy()
        }
        super.onDestroy()
    }
}
