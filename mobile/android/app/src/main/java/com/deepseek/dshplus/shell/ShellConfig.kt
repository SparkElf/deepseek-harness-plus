package com.deepseek.dshplus.shell

import android.content.Context
import android.content.Intent
import java.net.URI
import java.net.URISyntaxException

/**
 * URL 配置位：bridge 中继 URL（默认加载中继 /bridge/ 手机页）与直连 URL（开发/冒烟）。
 * 构建期 BuildConfig 默认值 + 运行期 intent extra 覆盖；壳不打包 UI、不参与降级资产根探测
 * （特性探测唯一 owner 是 bridge 手机页，M1 契约）。
 */
class ShellConfig private constructor(
    val relayBaseUrl: String,
    val directBaseUrl: String,
    /** 生物锁空闲阈值（秒）：0 = 关闭（默认）；>0 时后台超过该秒数或冷启动上锁。 */
    val biometricIdleLockSeconds: Int,
) {

    val startUrl: String
        get() = if (directBaseUrl.isNotEmpty()) directBaseUrl else relayBaseUrl

    private val allowedOrigins: Set<String> =
        listOfNotNull(originOf(relayBaseUrl), originOf(directBaseUrl)).toSet()

    /** 桥端口只对配置内 origin 的顶层页面开放（E2EE 信任边界不变，设计 §1）。 */
    fun isAllowedOrigin(url: String?): Boolean {
        val origin = originOf(url ?: return false) ?: return false
        return origin in allowedOrigins
    }

    companion object {
        const val EXTRA_RELAY_URL = "relayUrl"
        const val EXTRA_DIRECT_URL = "directUrl"
        const val EXTRA_BIOMETRIC_IDLE_LOCK_SECONDS = "biometricIdleLockSeconds"

        fun from(intent: Intent?, context: Context): ShellConfig {
            val relay = intent?.getStringExtra(EXTRA_RELAY_URL)?.takeIf { it.isNotEmpty() }
                ?: BuildConfig.RELAY_BASE_URL
            val direct = intent?.getStringExtra(EXTRA_DIRECT_URL)?.takeIf { it.isNotEmpty() }
                ?: BuildConfig.DIRECT_BASE_URL
            val idleLock = intent?.getIntExtra(EXTRA_BIOMETRIC_IDLE_LOCK_SECONDS, -1)?.takeIf { it > 0 }
                ?: BuildConfig.BIOMETRIC_IDLE_LOCK_SECONDS
            return ShellConfig(relay, direct, idleLock)
        }

        /**
         * 深链票据 → 配对 URL。ticket 复用桌面 QR 的 fragment payload
         * （pairingUrl = serverUrl + '/bridge/#' + encodeURIComponent(JSON)，实读 mobile-bridge/src/index.ts:602）；
         * 也接受完整 QR URL（origin 校验在调用方）。不新造凭据。
         */
        fun pairingUrl(relayBaseUrl: String, ticket: String): String {
            if (ticket.startsWith("https://") || ticket.startsWith("http://")) return ticket
            return relayBaseUrl.trimEnd('/') + "/#" + ticket
        }

        private fun originOf(url: String): String? = try {
            val uri = URI(url)
            if (uri.scheme == null || uri.host == null) null
            else uri.scheme + "://" + uri.host + (if (uri.port != -1) ":" + uri.port else "")
        } catch (_: URISyntaxException) {
            // 非法 URL 不产生 allowed origin；配置错误在加载时暴露为页面失败。
            null
        }
    }
}
