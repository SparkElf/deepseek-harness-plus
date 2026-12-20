package com.deepseek.dshplus.shell

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.graphics.Color
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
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
    }


    private lateinit var config: ShellConfig
    private lateinit var geckoView: GeckoView
    private lateinit var rootView: FrameLayout
    private lateinit var bridge: GeckoBridge
    private lateinit var networkMonitor: NetworkMonitor
    private var session: GeckoSession? = null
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

        // GeckoRuntime is process-wide; re-creating it crashes with "Only one GeckoRuntime instance is allowed".
        val runtime = sharedRuntime ?: GeckoRuntime.create(applicationContext).also { sharedRuntime = it }
        val registry = PortRegistry(
            appPort = DefaultAppPort(BuildConfig.VERSION_NAME, BuildConfig.EDITION, config.biometricIdleLockSeconds),
            pushProvider = FcmPushProvider(this),
            biometricPort = BiometricPortImpl(this, config.biometricIdleLockSeconds > 0),
        )
        networkMonitor = NetworkMonitor(this) { type -> bridge.emitNetworkState(type) }
        bridge = GeckoBridge(runtime, config, BridgeDispatcher(registry), { currentUrl }, { networkMonitor.current }) { dark -> applySystemBarTheme(dark) }
        bridge.install()
        networkMonitor.register()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        intent?.getStringExtra(DshFirebaseMessagingService.EXTRA_PUSH_KIND)?.let { bridge.queuePushEvent(it) }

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

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (canGoBack) geckoSession.goBack() else finish()
            }
        })
        loadStartOrDeepLink(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        loadStartOrDeepLink(intent)
        intent.getStringExtra(DshFirebaseMessagingService.EXTRA_PUSH_KIND)?.let { bridge.queuePushEvent(it) }
    }

    override fun onDestroy() {
        networkMonitor.unregister()
        session?.close()
        session = null
        super.onDestroy()
    }

    private fun loadStartOrDeepLink(intent: Intent?) {
        val data = intent?.data
        val url = if (data != null && data.scheme == "dshplus" && data.host == "pair") {
            val ticket = data.getQueryParameter("ticket")
            if (ticket.isNullOrEmpty()) {
                config.startUrl
            } else {
                val pairingUrl = ShellConfig.pairingUrl(config.relayBaseUrl, ticket)
                // 完整 URL 形态的票据只允许配置内 origin，深链不引入任意 URL 加载面。
                if (config.isAllowedOrigin(pairingUrl)) pairingUrl else config.startUrl
            }
        } else {
            config.startUrl
        }
        session?.loadUri(url)
    }

    private fun collectUris(data: Intent?): List<Uri> {
        if (data == null) return emptyList()
        val clip = data.clipData
        if (clip != null) return (0 until clip.itemCount).map { clip.getItemAt(it).uri }
        return listOfNotNull(data.data)
    }
}
