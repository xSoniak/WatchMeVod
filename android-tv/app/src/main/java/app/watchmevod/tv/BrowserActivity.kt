// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv

import android.annotation.SuppressLint
import android.app.Activity
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import app.watchmevod.core.I18n
import app.watchmevod.core.tr

/*
 * Prosta przeglądarka dla własnych stron na telewizorze (WebView).
 * Pilot: strzałki przesuwają kursor (przy krawędzi przewijają stronę), OK klika, Wstecz cofa,
 * Play/Pauza steruje filmem na stronie. Ciasteczka (logowania) zostają w aplikacji.
 */
class BrowserActivity : ComponentActivity() {
    private lateinit var root: KeyRoot
    private lateinit var web: WebView
    private lateinit var cursor: Cursor
    private lateinit var progress: ProgressBar
    private lateinit var hint: TextView
    private var fullscreen: View? = null
    private var fullscreenCallback: WebChromeClient.CustomViewCallback? = null
    private val ui = Handler(Looper.getMainLooper())
    private val dp get() = resources.displayMetrics.density

    companion object {
        private const val EXTRA_URL = "url"
        private const val EXTRA_NAME = "name"
        private const val EXTRA_STORAGE = "storage"

        /**
         * false, gdy system nie ma komponentu WebView. [storage] – localStorage do wpisania w originie strony
         * przed jej otwarciem (logowanie do Plex/Jellyfin z komputera).
         */
        fun open(context: Context, name: String, url: String, storage: Map<String, String> = emptyMap()): Boolean {
            if (!hasWebView(context)) return false
            val i = Intent(context, BrowserActivity::class.java).putExtra(EXTRA_URL, url).putExtra(EXTRA_NAME, name)
                .putExtra(EXTRA_STORAGE, org.json.JSONObject(storage).toString())
            if (context !is Activity) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(i)
            return true
        }

        private fun hasWebView(context: Context): Boolean =
            runCatching { CookieManager.getInstance(); WebView.getCurrentWebViewPackage() != null }.getOrDefault(false)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        I18n.init(this)
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val url = intent.getStringExtra(EXTRA_URL)?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
            ?: return finish()
        web = try {
            WebView(this)
        } catch (e: Exception) { // brak albo uszkodzony WebView
            Toast.makeText(this, tr("This TV can’t show websites (the system WebView component is missing)."), Toast.LENGTH_LONG).show()
            finish()
            return
        }

        root = KeyRoot(this, ::onRemoteKey).apply { setBackgroundColor(Color.BLACK) }
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; isIndeterminate = false }
        root.addView(progress, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (4 * dp).toInt(), Gravity.TOP))
        hint = TextView(this).apply {
            text = tr("{name} · arrows move the pointer, OK clicks, Back goes back", "name" to (intent.getStringExtra(EXTRA_NAME) ?: ""))
            setTextColor(Color.WHITE)
            textSize = 14f
            setPadding((16 * dp).toInt(), (8 * dp).toInt(), (16 * dp).toInt(), (8 * dp).toInt())
            background = android.graphics.drawable.GradientDrawable().apply { setColor(0xCC111827.toInt()); cornerRadius = 20 * dp }
        }
        root.addView(hint, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { bottomMargin = (24 * dp).toInt() })
        ui.postDelayed({ hint.animate().alpha(0f).setDuration(600) }, 6000)
        cursor = Cursor(this)
        root.addView(cursor, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportMultipleWindows(false)
            builtInZoomControls = false
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            // Bez znaczników „wv”/„Version/4.0”: część stron odrzuca wbudowane przeglądarki.
            userAgentString = userAgentString.replace("; wv)", ")").replace(Regex("""\s?Version/\d+(\.\d+)*"""), "")
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.scheme == "http" || u.scheme == "https") return false
                // intent://, market:// itp. – do aplikacji systemu, jeśli jakaś je obsłuży.
                runCatching {
                    val i = if (u.scheme == "intent") Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, u)
                    i.addCategory(Intent.CATEGORY_BROWSABLE).setComponent(null).setSelector(null)
                    startActivity(i)
                }
                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                progress.visibility = View.VISIBLE
            }

            override fun onPageFinished(view: WebView, url: String?) {
                progress.visibility = View.GONE
                CookieManager.getInstance().flush()
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progress.progress = newProgress
            }

            // Filmy z DRM (Widevine) – tylko ta zgoda; kamera, mikrofon itp. odrzucone.
            override fun onPermissionRequest(request: PermissionRequest) {
                if (request.resources.contains(PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID)) request.grant(arrayOf(PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID))
                else request.deny()
            }

            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                exitFullscreen()
                fullscreen = view
                fullscreenCallback = callback
                root.addView(view, 1, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                web.visibility = View.INVISIBLE
                cursor.hideSoon()
            }

            override fun onHideCustomView() = exitFullscreen()
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    fullscreen != null -> web.evaluateJavascript("document.exitFullscreen && document.exitFullscreen()", null).also { exitFullscreen() }
                    web.canGoBack() -> web.goBack()
                    else -> finish()
                }
            }
        })
        val storage = runCatching {
            val o = org.json.JSONObject(intent.getStringExtra(EXTRA_STORAGE) ?: "{}")
            o.keys().asSequence().associateWith { o.getString(it) }
        }.getOrDefault(emptyMap())
        when {
            savedInstanceState != null -> web.restoreState(savedInstanceState)
            storage.isEmpty() -> web.loadUrl(url)
            else -> {
                // Pusta strona w originie serwera wpisuje logowanie i przechodzi do pozycji.
                val origin = runCatching {
                    val u = java.net.URI(url)
                    if (u.scheme != null && u.rawAuthority != null) "${u.scheme}://${u.rawAuthority}/" else null
                }.getOrNull()
                if (origin != null) web.loadDataWithBaseURL(origin, app.watchmevod.core.data.LibraryMatch.bootstrapHtml(url, storage), "text/html", "utf-8", null)
                else web.loadUrl(url)
            }
        }
        web.requestFocus()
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
        ui.removeCallbacksAndMessages(null)
        if (::root.isInitialized) {
            root.removeView(web)
            web.destroy()
        }
        super.onDestroy()
    }

    // ---------- pilot ----------

    /** Klawisze pilota przed stroną (kontener nad WebView); false = idą dalej do strony. */
    private fun onRemoteKey(event: KeyEvent): Boolean {
        val down = event.action == KeyEvent.ACTION_DOWN
        when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> {
                if (down) move(event.keyCode, event.repeatCount)
                return true
            }
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_BUTTON_A -> {
                if (down && event.repeatCount == 0) click()
                return true
            }
            KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_PAGE_UP, KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_DOWN -> {
                if (down) {
                    val up = event.keyCode == KeyEvent.KEYCODE_CHANNEL_UP || event.keyCode == KeyEvent.KEYCODE_PAGE_UP
                    repeat(5) { scroll(0f, if (up) 1f else -1f) }
                }
                return true
            }
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                if (down && event.repeatCount == 0) {
                    val js = when (event.keyCode) {
                        KeyEvent.KEYCODE_MEDIA_PLAY -> "v.play()"
                        KeyEvent.KEYCODE_MEDIA_PAUSE -> "v.pause()"
                        else -> "v.paused ? v.play() : v.pause()"
                    }
                    web.evaluateJavascript("(function(){var v=[...document.querySelectorAll('video')].find(x=>x.offsetWidth)||document.querySelector('video');if(v){$js}})()", null)
                }
                return true
            }
        }
        return false
    }

    private fun move(key: Int, repeat: Int) {
        val step = (8 + minOf(repeat, 14) * 3) * dp
        val (dx, dy) = when (key) {
            KeyEvent.KEYCODE_DPAD_LEFT -> -step to 0f
            KeyEvent.KEYCODE_DPAD_RIGHT -> step to 0f
            KeyEvent.KEYCODE_DPAD_UP -> 0f to -step
            else -> 0f to step
        }
        val w = root.width.toFloat()
        val h = root.height.toFloat()
        if (w <= 1f || h <= 1f) return
        val nx = (cursor.x0 + dx).coerceIn(0f, w - 1)
        val ny = (cursor.y0 + dy).coerceIn(0f, h - 1)
        // Na krawędzi ekranu: przewijanie elementu pod kursorem, jak kółkiem myszy.
        if (dy != 0f && ((dy < 0 && ny <= 0f) || (dy > 0 && ny >= h - 1))) scroll(0f, if (dy < 0) 1f else -1f)
        if (dx != 0f && ((dx < 0 && nx <= 0f) || (dx > 0 && nx >= w - 1))) scroll(if (dx < 0) -1f else 1f, 0f)
        cursor.moveTo(nx, ny)
        val ev = pointerEvent(MotionEvent.ACTION_HOVER_MOVE, nx, ny)
        target().dispatchGenericMotionEvent(ev)
        ev.recycle()
    }

    private fun target(): View = fullscreen ?: web

    private fun pointerEvent(action: Int, x: Float, y: Float, h: Float = 0f, v: Float = 0f): MotionEvent {
        val p = MotionEvent.PointerProperties().apply { id = 0; toolType = MotionEvent.TOOL_TYPE_MOUSE }
        val c = MotionEvent.PointerCoords().apply { this.x = x; this.y = y; setAxisValue(MotionEvent.AXIS_HSCROLL, h); setAxisValue(MotionEvent.AXIS_VSCROLL, v) }
        val t = SystemClock.uptimeMillis()
        return MotionEvent.obtain(t, t, action, 1, arrayOf(p), arrayOf(c), 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_MOUSE, 0)
    }

    /**
     * Przewijanie jak kółkiem myszy. Pionowe trafia w środek ekranu (treść strony), bo przy krawędzi
     * kursor często stoi nad przypiętym nagłówkiem albo stopką, które się nie przewijają.
     */
    private fun scroll(h: Float, v: Float) {
        val y = if (v != 0f) root.height / 2f else cursor.y0
        val ev = pointerEvent(MotionEvent.ACTION_SCROLL, cursor.x0, y, h, v)
        target().dispatchGenericMotionEvent(ev)
        ev.recycle()
    }

    private fun click() {
        cursor.press()
        val t = SystemClock.uptimeMillis()
        val x = cursor.x0
        val y = cursor.y0
        val v = target()
        listOf(MotionEvent.ACTION_DOWN to t, MotionEvent.ACTION_UP to t + 60).forEach { (action, at) ->
            val e = MotionEvent.obtain(t, at, action, x, y, 0)
            e.source = InputDevice.SOURCE_TOUCHSCREEN
            v.dispatchTouchEvent(e)
            e.recycle()
        }
    }

    /** Kontener strony: widzi klawisze pilota przed WebView. */
    private class KeyRoot(context: Context, private val onKey: (KeyEvent) -> Boolean) : FrameLayout(context) {
        override fun dispatchKeyEvent(event: KeyEvent): Boolean = onKey(event) || super.dispatchKeyEvent(event)
    }

    /** Kursor: strzałka rysowana nad stroną; znika po chwili bezczynności w trybie pełnoekranowym. */
    private inner class Cursor(context: Context) : View(context) {
        var x0 = 0f
            private set
        var y0 = 0f
            private set
        private var placed = false
        private var pressed = false
        private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
        private val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF7C4DFF.toInt(); style = Paint.Style.STROKE; strokeWidth = 2.5f * dp; strokeJoin = Paint.Join.ROUND }
        private val arrow = Path()
        private val hide = Runnable { animate().alpha(0f).setDuration(400) }

        init {
            isFocusable = false
        }

        override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
            if (!placed) {
                x0 = w / 2f
                y0 = h / 2f
                placed = true
            }
        }

        fun moveTo(x: Float, y: Float) {
            x0 = x
            y0 = y
            show()
            invalidate()
        }

        fun press() {
            pressed = true
            show()
            invalidate()
            postDelayed({ pressed = false; invalidate() }, 150)
        }

        private fun show() {
            animate().cancel()
            alpha = 1f
            removeCallbacks(hide)
            postDelayed(hide, if (fullscreen != null) 2500 else 15000)
        }

        fun hideSoon() {
            removeCallbacks(hide)
            postDelayed(hide, 1500)
        }

        override fun onDraw(canvas: Canvas) {
            val s = (if (pressed) 0.85f else 1f) * dp
            arrow.reset()
            arrow.moveTo(x0, y0)
            arrow.lineTo(x0, y0 + 22 * s)
            arrow.lineTo(x0 + 6 * s, y0 + 17 * s)
            arrow.lineTo(x0 + 10 * s, y0 + 26 * s)
            arrow.lineTo(x0 + 14 * s, y0 + 24 * s)
            arrow.lineTo(x0 + 10 * s, y0 + 15 * s)
            arrow.lineTo(x0 + 17 * s, y0 + 15 * s)
            arrow.close()
            canvas.drawPath(arrow, fill)
            canvas.drawPath(arrow, edge)
        }
    }
}
