package com.deepseek.dshplus.shell

import android.content.Context
import android.content.Intent
import java.net.URI
import java.net.URISyntaxException

/**
 * URL 配置位：bridge 中继 URL（默认加载中继 /bridge/ 手机页）与直连 URL（开发/冒烟）。
 * 中继优先级：运行期 intent extra relayUrl > 壳内设置保存的地址（SharedPreferences）> 构建期默认值；
 * 壳不打包 UI、不参与降级资产根探测（特性探测唯一 owner 是 bridge 手机页，M1 契约）。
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
        const val PREFS_NAME = "dsh_shell"
        const val PREF_RELAY_URL = "relay_base_url"
        private val PATH_SEGMENT = Regex("^[A-Za-z0-9._~-]+$")

        fun from(intent: Intent?, context: Context): ShellConfig {
            val relay = intent?.getStringExtra(EXTRA_RELAY_URL)?.takeIf { it.isNotEmpty() }
                ?: savedRelayUrl(context)
                ?: BuildConfig.RELAY_BASE_URL
            val direct = intent?.getStringExtra(EXTRA_DIRECT_URL)?.takeIf { it.isNotEmpty() }
                ?: BuildConfig.DIRECT_BASE_URL
            val idleLock = intent?.getIntExtra(EXTRA_BIOMETRIC_IDLE_LOCK_SECONDS, -1)?.takeIf { it > 0 }
                ?: BuildConfig.BIOMETRIC_IDLE_LOCK_SECONDS
            return ShellConfig(relay, direct, idleLock)
        }

        /** 读取已保存的中继地址；缺失或损坏时返回 null（回落到构建期默认值）。 */
        fun savedRelayUrl(context: Context): String? =
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString(PREF_RELAY_URL, null)
                ?.let { normalizeRelayUrl(it) }

        /** 校验并保存中继地址；地址非法返回 false 且不落盘。 */
        fun saveRelayUrl(context: Context, raw: String): Boolean {
            val normalized = normalizeRelayUrl(raw) ?: return false
            return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putString(PREF_RELAY_URL, normalized).commit()
        }

        /** 清除已保存的中继地址（恢复构建期默认值）。 */
        fun clearSavedRelayUrl(context: Context) {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().remove(PREF_RELAY_URL).commit()
        }

        /**
         * 校验用户输入并规范化为 `<scheme>://<host>[:<port>][/<prefix>]/bridge/`。
         * 仅接受 http(s)；拒绝用户信息、查询串、片段、空段、`.`/`..` 段与不安全的路径字符；
         * 路径可为空、`/bridge` 或安全前缀（如 `/YJZS_TEST`、`/YJZS_TEST/bridge`，缺 `/bridge` 时自动补齐）；默认端口省略。
         */
        fun normalizeRelayUrl(raw: String): String? {
            val value = raw.trim()
            if (value.isEmpty()) return null
            val uri = try {
                URI(value)
            } catch (_: URISyntaxException) {
                return null
            }
            val scheme = uri.scheme?.lowercase() ?: return null
            if (scheme != "http" && scheme != "https") return null
            val host = uri.host?.lowercase()?.takeIf { it.isNotEmpty() } ?: return null
            if (uri.rawUserInfo != null || uri.rawQuery != null || uri.rawFragment != null) return null
            val trimmedPath = (uri.rawPath ?: "").trimEnd('/')
            val segments = if (trimmedPath.isEmpty()) emptyList() else trimmedPath.split('/')
            if (segments.isNotEmpty()) {
                if (segments.first() != "") return null
                for (segment in segments.drop(1)) {
                    if (segment.isEmpty() || segment == "." || segment == ".." || !PATH_SEGMENT.matches(segment)) return null
                }
            }
            val prefixSegments = segments.drop(1).let { if (it.isNotEmpty() && it.last() == "bridge") it.dropLast(1) else it }
            val basePath = if (prefixSegments.isEmpty()) "" else "/" + prefixSegments.joinToString("/")
            val port = uri.port
            if (port != -1 && (port < 1 || port > 65535)) return null
            val defaultPort = if (scheme == "https") 443 else 80
            val hostPart = if (host.contains(':') && !host.startsWith("[")) "[$host]" else host
            val portPart = if (port != -1 && port != defaultPort) ":$port" else ""
            return "$scheme://$hostPart$portPart$basePath/bridge/"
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
