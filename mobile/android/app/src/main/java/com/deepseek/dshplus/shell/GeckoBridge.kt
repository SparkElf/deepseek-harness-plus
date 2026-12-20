package com.deepseek.dshplus.shell

import android.util.Log
import org.json.JSONObject
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.WebExtension
import java.util.concurrent.CopyOnWriteArrayList

/**
 * GeckoView 官方桥模式：内置 WebExtension + setMessageDelegate（原生侧）↔
 * browser.runtime.connectNative port（content script 侧）。JSON 消息合同原样过 port，
 * 页面世界适配由 assets/bridge-ext/ 的 content.js（隔离世界，port 持有者）+
 * page.js（MAIN 世界，window.dshNative 定义者）经 window.postMessage 中继完成。
 */
class GeckoBridge(
    private val runtime: GeckoRuntime,
    private val currentConfig: () -> ShellConfig,
    private val dispatcher: BridgeDispatcher,
    private val currentUrl: () -> String?,
    private val currentNetworkState: () -> String,
    private val onTheme: (Boolean) -> Unit,
) {
    private val ports = CopyOnWriteArrayList<WebExtension.Port>()
    private var pendingPushKind: String? = null

    fun install() {
        runtime.webExtensionController.installBuiltIn(EXTENSION_LOCATION).accept({ extension ->
            if (extension == null) {
                Log.e(TAG, "built-in bridge extension missing at $EXTENSION_LOCATION")
                return@accept
            }
            extension.setMessageDelegate(object : WebExtension.MessageDelegate {
                override fun onConnect(port: WebExtension.Port) {
                    val sender = port.sender
                    // port 来自扩展 background（Gecko 仅允许 privileged 上下文用 nativeMessaging），
                    // sender.url 是 moz-extension 背景页；origin 门改用会话顶层 URL 逐消息校验。
                    if (sender.environmentType != WebExtension.MessageSender.ENV_TYPE_EXTENSION ||
                        sender.webExtension?.id != extension.id
                    ) {
                        Log.d(TAG, "bridge port disconnected: identity gate")
                        port.disconnect()
                        return
                    }
                    ports.add(port)
                    port.setDelegate(object : WebExtension.PortDelegate {
                        override fun onPortMessage(message: Any, port: WebExtension.Port) {
                            if (!currentConfig().isAllowedOrigin(currentUrl())) {
                                Log.d(TAG, "bridge port disconnected: origin gate")
                                port.disconnect()
                                return
                            }
                            val request = message as? JSONObject
                            if (request == null) {
                                port.postMessage(BridgeDispatcher.malformed())
                                return
                            }
                            if (request.has("__dshTheme")) {
                                onTheme(request.optBoolean("__dshTheme", false))
                                return
                            }
                            dispatcher.handle(request) { response -> port.postMessage(response) }
                            // 握手应答后回放当前网络状态：页面订阅晚于首帧也不丢（适配层缓冲最近值）。
                            if (request.optString("method") == BridgeContract.Methods.APP_GET_INFO) {
                                networkStateMessage(currentNetworkState())?.let { port.postMessage(it) }
                                pendingPushKind?.let { kind ->
                                    pendingPushKind = null
                                    emitPushEvent(kind)
                                }
                            }
                        }

                        override fun onDisconnect(port: WebExtension.Port) {
                            ports.remove(port)
                        }
                    })
                }
            }, BridgeContract.NATIVE_APP_ID)
        }, { failure ->
            Log.e(TAG, "bridge extension install failed", failure)
        })
    }

    /** 推送到达 → 向全部已连接页面发 push.event（payload 闭集 {kind}）。 */
    fun emitPushEvent(kind: String) {
        if (!currentConfig().isAllowedOrigin(currentUrl())) return
        val message = dispatcher.pushEventMessage(kind) ?: return
        for (port in ports) port.postMessage(message)
    }

    /** 冷启动点按：页面尚未握手时暂存 kind，握手应答后再发，避免首帧丢失。 */
    fun queuePushEvent(kind: String) {
        if (ports.isEmpty()) {
            pendingPushKind = kind
            return
        }
        emitPushEvent(kind)
    }

    /** 网络状态变化 → 向全部已连接页面发 network.state（payload 闭集 {type}）。 */
    fun emitNetworkState(type: String) {
        if (!currentConfig().isAllowedOrigin(currentUrl())) return
        val message = networkStateMessage(type) ?: return
        for (port in ports) port.postMessage(message)
    }

    companion object {
        private const val TAG = "DshShell"
        private const val EXTENSION_LOCATION = "resource://android/assets/bridge-ext/"

        /** network.state 事件消息；type 不在闭集内拒发。 */
        fun networkStateMessage(type: String): JSONObject? {
            if (type != BridgeContract.NetworkTypes.WIFI && type != BridgeContract.NetworkTypes.CELLULAR && type != BridgeContract.NetworkTypes.OFFLINE) return null
            return JSONObject()
                .put("event", BridgeContract.EVENT_NETWORK)
                .put("payload", JSONObject().put("type", type))
        }
    }
}
