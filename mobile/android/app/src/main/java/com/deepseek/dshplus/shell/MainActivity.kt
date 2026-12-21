package com.deepseek.dshplus.shell

import android.Manifest
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.os.BundleCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.fragment.app.FragmentActivity
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView

/**
 * 薄壳主 Activity：GeckoView 容器加载远程 DSH web UI（中继 /bridge/ 手机页），
 * 相机权限委托（页内扫码）、文件选择、深链配对、后退导航、生物锁/推送/网络检测端口接线。
 * UI 单源在宿主，壳不打包 UI 资产。FragmentActivity 基类供 BiometricPrompt 使用。
 */
class MainActivity : FragmentActivity() {

    private companion object {
        var sharedRuntime: GeckoRuntime? = null
        const val STATE_SESSION = "dsh.sessionState"
        const val STATE_URL = "dsh.currentUrl"
    }


    private lateinit var config: ShellConfig
    private lateinit var runtime: GeckoRuntime
    private lateinit var geckoView: GeckoView
    private lateinit var rootView: FrameLayout
    private lateinit var bridge: GeckoBridge
    private lateinit var networkMonitor: NetworkMonitor
    private var session: GeckoSession? = null
    private var sessionState: GeckoSession.SessionState? = null
    private var canGoBack = false
    private var currentUrl: String? = null
    private var cameraCallback: GeckoSession.PermissionDelegate.Callback? = null
    private var pendingFile: PendingFile? = null

    /** Paint the bars' backing area to match the page theme and flip the system icon color. */
    private fun applySystemBarTheme(dark: Boolean) {
        rootView.setBackgroundColor(if (dark) Color.parseColor("#151517") else Color.WHITE)
        val controller = WindowCompat.getInsetsController(window, rootView)
        controller.isAppearanceLightStatusBars = !dark
        controller.isAppearanceLightNavigationBars = !dark
    }

    private class PendingFile(
        val prompt: GeckoSession.PromptDelegate.FilePrompt,
        val result: GeckoResult<GeckoSession.PromptDelegate.PromptResponse>,
    )

    private val filePicker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { outcome ->
        val pending = pendingFile ?: return@registerForActivityResult
        pendingFile = null
        val response = if (outcome.resultCode == RESULT_OK) {
            val uris = collectUris(outcome.data)
            if (uris.isEmpty()) pending.prompt.dismiss()
            else pending.prompt.confirm(this, uris.toTypedArray())
        } else {
            pending.prompt.dismiss()
        }
        pending.result.complete(response)
    }

    private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val callback = cameraCallback ?: return@registerForActivityResult
        cameraCallback = null
        if (granted) callback.grant() else callback.reject()
    }

    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        config = ShellConfig.from(intent, this)
        geckoView = GeckoView(this)
        // targetSdk 35+ enforces edge-to-edge on Android 15+: keep the web content
        // clear of the status bar, cutout, navigation bar and the on-screen IME.
        rootView = FrameLayout(this)
        rootView.addView(geckoView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(rootView)
        ViewCompat.setOnApplyWindowInsetsListener(rootView) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout(),
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        installSettingsButton()

        // GeckoRuntime is process-wide; re-creating it crashes with "Only one GeckoRuntime instance is allowed".
        runtime = sharedRuntime ?: GeckoRuntime.create(applicationContext).also { sharedRuntime = it }
        val registry = PortRegistry(
            appPort = DefaultAppPort(BuildConfig.VERSION_NAME, BuildConfig.EDITION, config.biometricIdleLockSeconds),
            pushProvider = FcmPushProvider(this),
            biometricPort = BiometricPortImpl(this, config.biometricIdleLockSeconds > 0),
        )
        networkMonitor = NetworkMonitor(this) { type -> bridge.emitNetworkState(type) }
        bridge = GeckoBridge(runtime, { config }, BridgeDispatcher(registry), { currentUrl }, { networkMonitor.current }) { dark -> applySystemBarTheme(dark) }
        bridge.install()
        networkMonitor.register()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        intent?.getStringExtra(DshFirebaseMessagingService.EXTRA_PUSH_KIND)?.let { bridge.queuePushEvent(it) }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (canGoBack) session?.goBack() else finish()
            }
        })
        // Recreated after the system reclaimed the background process: restore
        // the saved page instead of replaying a (possibly consumed) deep link or
        // reloading the /bridge/ landing page.
        val restoredState = savedInstanceState?.let {
            BundleCompat.getParcelable(it, STATE_SESSION, GeckoSession.SessionState::class.java)
        }
        val restoredUrl = savedInstanceState?.getString(STATE_URL)
        if (restoredState != null) {
            currentUrl = restoredUrl
            openSession(restoredUrl ?: resolveLoadUrl(intent), restoredState)
        } else if (restoredUrl != null) {
            // The process died before Gecko reported a session state; still
            // resume the last page instead of falling back to /bridge/.
            openSession(restoredUrl)
        } else {
            openSession(resolveLoadUrl(intent))
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        session?.flushSessionState()
        currentUrl?.let { outState.putString(STATE_URL, it) }
        sessionState?.let { outState.putParcelable(STATE_SESSION, it) }
    }

    override fun onPause() {
        session?.flushSessionState()
        super.onPause()
    }

    /** 新建并挂载 GeckoSession（设置保存后重建会话会再次调用）。 */
    private fun openSession(url: String, restoreState: GeckoSession.SessionState? = null) {
        val previous = session
        if (previous != null) {
            geckoView.releaseSession()
            if (previous.isOpen) previous.close()
        }
        canGoBack = false
        currentUrl = null
        sessionState = restoreState

        val geckoSession = GeckoSession()
        geckoSession.open(runtime)
        geckoSession.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onCanGoBack(session: GeckoSession, value: Boolean) {
                canGoBack = value
            }

            override fun onLocationChange(
                session: GeckoSession,
                uri: String?,
                permissions: List<GeckoSession.PermissionDelegate.ContentPermission>,
                isTopLevel: Boolean,
            ) {
                if (isTopLevel && uri != null) currentUrl = uri
            }
        }
        geckoSession.progressDelegate = object : GeckoSession.ProgressDelegate {
            override fun onPageStart(session: GeckoSession, url: String) {
                // 早于 document_start 内容脚本握手，保证首条消息的 origin 门有值。
                currentUrl = url
            }

            override fun onSessionStateChange(session: GeckoSession, state: GeckoSession.SessionState) {
                if (session === this@MainActivity.session) sessionState = state
            }
        }
        geckoSession.permissionDelegate = object : GeckoSession.PermissionDelegate {
            override fun onAndroidPermissionsRequest(
                session: GeckoSession,
                permissions: Array<String>?,
                callback: GeckoSession.PermissionDelegate.Callback,
            ) {
                if (permissions != null && permissions.contains(Manifest.permission.CAMERA)) {
                    cameraCallback = callback
                    cameraPermission.launch(Manifest.permission.CAMERA)
                } else {
                    callback.reject()
                }
            }

            override fun onMediaPermissionRequest(
                session: GeckoSession,
                uri: String,
                video: Array<GeckoSession.PermissionDelegate.MediaSource>?,
                audio: Array<GeckoSession.PermissionDelegate.MediaSource>?,
                callback: GeckoSession.PermissionDelegate.MediaCallback,
            ) {
                // 页内扫码只需后置摄像头视频源；GeckoView 无 BarcodeDetector，页面自动走 ZXing WASM 兜底。
                val camera = video?.firstOrNull { it.source == GeckoSession.PermissionDelegate.MediaSource.SOURCE_CAMERA }
                if (camera == null) callback.reject() else callback.grant(camera.id, null)
            }
        }
        geckoSession.promptDelegate = object : GeckoSession.PromptDelegate {
            override fun onFilePrompt(
                session: GeckoSession,
                prompt: GeckoSession.PromptDelegate.FilePrompt,
            ): GeckoResult<GeckoSession.PromptDelegate.PromptResponse> {
                val result = GeckoResult<GeckoSession.PromptDelegate.PromptResponse>()
                pendingFile = PendingFile(prompt, result)
                val pickerIntent = when (prompt.type) {
                    GeckoSession.PromptDelegate.FilePrompt.Type.FOLDER -> Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                    else -> Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        val mimes = prompt.mimeTypes
                        if (mimes != null && mimes.isNotEmpty()) putExtra(Intent.EXTRA_MIME_TYPES, mimes)
                        if (prompt.type == GeckoSession.PromptDelegate.FilePrompt.Type.MULTIPLE) {
                            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        }
                    }
                }
                filePicker.launch(pickerIntent)
                return result
            }
        }
        session = geckoSession
        geckoView.setSession(geckoSession)
        if (restoreState != null) {
            currentUrl = url
            geckoSession.restoreState(restoreState)
        } else {
            geckoSession.loadUri(url)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.getStringExtra(DshFirebaseMessagingService.EXTRA_PUSH_KIND)?.let { bridge.queuePushEvent(it) }
        // A launcher resume or notification tap delivers a plain intent here;
        // only an explicit pairing deep link changes the page. Reloading the
        // start URL would discard the current page and return to /bridge/.
        deepLinkUrl(intent)?.let { target -> session?.loadUri(target) }
    }

    override fun onDestroy() {
        networkMonitor.unregister()
        session?.close()
        session = null
        super.onDestroy()
    }

    private fun resolveLoadUrl(intent: Intent?): String = deepLinkUrl(intent) ?: config.startUrl

    private fun deepLinkUrl(intent: Intent?): String? {
        val data = intent?.data ?: return null
        if (data.scheme != "dshplus" || data.host != "pair") return null
        val ticket = data.getQueryParameter("ticket") ?: return null
        if (ticket.isEmpty()) return null
        val pairingUrl = ShellConfig.pairingUrl(config.relayBaseUrl, ticket)
        // 完整 URL 形态的票据只允许配置内 origin，深链不引入任意 URL 加载面。
        return if (config.isAllowedOrigin(pairingUrl)) pairingUrl else null
    }

    /** 右上角半透明齿轮：页面加载失败时也能进入原生中继地址设置。 */
    private fun installSettingsButton() {
        val density = resources.displayMetrics.density
        val size = (44 * density).toInt()
        val margin = (8 * density).toInt()
        val padding = (10 * density).toInt()
        val button = ImageView(this).apply {
            setImageResource(R.drawable.ic_settings)
            scaleType = ImageView.ScaleType.CENTER
            setPadding(padding, padding, padding, padding)
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#A6000000"))
            }
            alpha = 0.55f
            contentDescription = "桥接服务设置"
            setOnClickListener { showRelaySettingsDialog() }
        }
        val params = FrameLayout.LayoutParams(size, size, Gravity.TOP or Gravity.END).apply {
            setMargins(margin, margin, margin, margin)
        }
        rootView.addView(button, params)
    }

    private fun showRelaySettingsDialog() {
        val density = resources.displayMetrics.density
        val input = EditText(this).apply {
            setText(config.relayBaseUrl)
            hint = "https://relay.example.com/bridge/"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            isSingleLine = true
            selectAll()
        }
        val guidance = TextView(this).apply {
            text = "填写中继（桥接）服务地址，例如 https://relay.example.com/bridge/ 。" +
                "生产环境请使用 HTTPS（需 TLS）；未写路径会自动补全 /bridge/。\n" +
                "内置默认：${BuildConfig.RELAY_BASE_URL}"
            textSize = 12f
            setTextColor(Color.parseColor("#666666"))
        }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding((20 * density).toInt(), (8 * density).toInt(), (20 * density).toInt(), 0)
            addView(input, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            addView(guidance, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                topMargin = (10 * density).toInt()
            })
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle("桥接服务设置")
            .setView(content)
            .setPositiveButton("保存", null)
            .setNeutralButton("恢复默认", null)
            .setNegativeButton("取消", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val normalized = ShellConfig.normalizeRelayUrl(input.text.toString())
                if (normalized == null) {
                    input.error = "请输入合法的 http(s) 地址，例如 https://relay.example.com/bridge/"
                    Toast.makeText(this, "地址无效：请输入合法的 http(s) 地址，例如 https://relay.example.com/bridge/", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                dialog.dismiss()
                saveRelayUrlAndReload(normalized)
            }
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener {
                dialog.dismiss()
                restoreDefaultRelayAndReload()
            }
        }
        dialog.show()
    }

    private fun saveRelayUrlAndReload(normalizedUrl: String) {
        if (!ShellConfig.saveRelayUrl(this, normalizedUrl)) {
            Toast.makeText(this, "保存桥接服务地址失败", Toast.LENGTH_SHORT).show()
            return
        }
        // 用户在设置页显式保存后，旧启动 intent 的中继覆盖不再优先。
        intent?.removeExtra(ShellConfig.EXTRA_RELAY_URL)
        config = ShellConfig.from(intent, this)
        openSession(config.relayBaseUrl)
    }

    private fun restoreDefaultRelayAndReload() {
        ShellConfig.clearSavedRelayUrl(this)
        intent?.removeExtra(ShellConfig.EXTRA_RELAY_URL)
        config = ShellConfig.from(intent, this)
        openSession(config.relayBaseUrl)
    }

    private fun collectUris(data: Intent?): List<Uri> {
        if (data == null) return emptyList()
        val clip = data.clipData
        if (clip != null) return (0 until clip.itemCount).map { clip.getItemAt(it).uri }
        return listOfNotNull(data.data)
    }
}
