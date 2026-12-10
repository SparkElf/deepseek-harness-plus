package com.deepseek.dshplus.shell

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest

/**
 * 壳原生网络检测（设计 ADR-P1-5 唯一 owner）：ConnectivityManager 回调分类
 * wifi/cellular/offline，变化时经 [onChange] 发 network.state 事件；
 * 页面适配层缓冲最近一次状态，订阅即回放，握手后首帧不丢。
 * 不做 UA 嗅探，不读 Chromium 专属 navigator.connection。
 */
class NetworkMonitor(context: Context, private val onChange: (String) -> Unit) {

    private val manager = context.getSystemService(ConnectivityManager::class.java)

    @Volatile
    var current: String = classify(manager.activeNetwork)
        private set

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
            publish(classifyCapabilities(capabilities))
        }

        override fun onLost(network: Network) {
            // 失去一条网络不等于离线：以当前活跃网络重新分类。
            publish(classify(manager.activeNetwork))
        }
    }

    fun register() {
        val request = NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build()
        manager.registerNetworkCallback(request, callback)
    }

    fun unregister() {
        manager.unregisterNetworkCallback(callback)
    }

    private fun publish(next: String) {
        if (next == current) return
        current = next
        onChange(next)
    }

    private fun classify(network: Network?): String {
        if (network == null) return "offline"
        return classifyCapabilities(manager.getNetworkCapabilities(network))
    }

    private fun classifyCapabilities(capabilities: NetworkCapabilities?): String = when {
        capabilities == null -> "offline"
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
        else -> "offline"
    }
}
