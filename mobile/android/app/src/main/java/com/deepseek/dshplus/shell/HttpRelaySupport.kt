package com.deepseek.dshplus.shell

import android.content.Context
import androidx.annotation.OptIn
import org.mozilla.geckoview.ExperimentalGeckoViewApi
import org.mozilla.geckoview.GeckoPreferenceController
import java.io.File
import java.net.URI

/**
 * 纯 HTTP 中继地址在 GeckoView 里拿到安全上下文与 Service Worker 所需的 Gecko 首选项。
 * dom.securecontext.allowlist 把当前中继主机视为安全上下文（crypto.subtle、navigator.serviceWorker、
 * CacheStorage 才可用）；dom.serviceWorkers.testing.enabled 作为非安全来源上的兜底测试开关。
 */
object HttpRelaySupport {
    const val PREF_SERVICE_WORKERS_TESTING = "dom.serviceWorkers.testing.enabled"
    const val PREF_SECURE_CONTEXT_ALLOWLIST = "dom.securecontext.allowlist"
    private const val CONFIG_FILE_NAME = "geckoview-relay-prefs.yaml"

    /** 从地址中取主机名（IPv6 去括号、小写）；无法解析返回 null。 */
    fun hostOf(url: String): String? = try {
        URI(url).host?.lowercase()?.removeSurrounding("[", "]")?.takeIf { it.isNotEmpty() }
    } catch (_: Exception) {
        null
    }

    /**
     * 写入 GeckoRuntime 启动前读取的 YAML 配置（prefs 分支）。
     * @return 配置文件绝对路径，供 GeckoRuntimeSettings.Builder.configFilePath 使用。
     */
    fun writeRuntimeConfig(context: Context, hosts: Collection<String>): String {
        val file = File(context.filesDir, CONFIG_FILE_NAME)
        val allowed = hosts.joinToString(",")
        file.writeText(
            "prefs:\n" +
                "  $PREF_SERVICE_WORKERS_TESTING: true\n" +
                "  $PREF_SECURE_CONTEXT_ALLOWLIST: \"$allowed\"\n",
        )
        return file.absolutePath
    }

    /** GeckoRuntime 启动后把新中继主机并入安全上下文允许列表。 */
    @OptIn(ExperimentalGeckoViewApi::class)
    fun updateSecureContextAllowlist(hosts: Collection<String>) {
        try {
            GeckoPreferenceController.setGeckoPref(
                PREF_SECURE_CONTEXT_ALLOWLIST,
                hosts.joinToString(","),
                GeckoPreferenceController.PREF_BRANCH_USER,
            )
        } catch (_: Throwable) {
            // 更新失败只影响运行期新主机的安全上下文；启动配置里的允许列表与 SW 测试开关仍然生效。
        }
    }
}
