package com.deepseek.dshplus.shell

import android.content.Context
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import org.json.JSONObject

/** 中继 update feed 返回的 latest.json 描述。 */
class UpdateInfo(
    val versionCode: Int,
    val versionName: String,
    val apk: String,
    val size: Long,
    val sha256: String,
    val minVersionCode: Int?,
    val notes: String?,
    val publishedAt: String?,
)

/** 更新包下载或校验失败；message 直接展示给用户。 */
class UpdateException(message: String) : IOException(message)

/**
 * 原生更新器：版本源恒为当前生效的中继基址（`<base>/bridge/app/latest.json`，base 含路径前缀），
 * 不依赖页内 JS。自动检查每 24 小时最多一次，手动检查不受限；下载后校验 size 与 sha256。
 */
object UpdateChecker {
    private const val PREF_LAST_AUTO_CHECK = "update_last_auto_check_ms"
    private const val PREF_DISMISSED_VERSION = "update_dismissed_version_code"
    private const val PREF_DISMISSED_AT = "update_dismissed_at_ms"
    private const val AUTO_CHECK_INTERVAL_MS = 24L * 60 * 60 * 1000
    private const val CONNECT_TIMEOUT_MS = 10_000
    private const val READ_TIMEOUT_MS = 10_000
    private const val MAX_REDIRECTS = 5
    private const val MANIFEST_LIMIT_BYTES = 1024 * 1024

    /** 由中继地址推导清单 URL：`<scheme>://<authority>[<prefix>]/bridge/app/latest.json`。 */
    fun manifestUrl(relayBaseUrl: String): String? {
        val base = relayBase(relayBaseUrl) ?: return null
        return "$base/bridge/app/latest.json"
    }

    /**
     * 解析 APK 地址：绝对 http(s) 地址原样使用；其余按中继基址解析为
     * `<base>/bridge/app/<apk>`（也接受以 bridge/ 开头的站内相对路径）。
     */
    fun resolveApkUrl(relayBaseUrl: String, apk: String): String? {
        val value = apk.trim()
        if (value.isEmpty()) return null
        if (value.startsWith("https://") || value.startsWith("http://")) return value
        val base = relayBase(relayBaseUrl) ?: return null
        val relative = value.trimStart('/')
        return if (relative.startsWith("bridge/")) "$base/$relative" else "$base/bridge/app/$relative"
    }

    /** 中继站点基址：scheme://authority 加 `/bridge` 之前的路径前缀（无前缀时为 origin）。 */
    private fun relayBase(relayBaseUrl: String): String? {
        return try {
            val uri = URI(relayBaseUrl)
            val scheme = uri.scheme?.lowercase()
            if (scheme != "http" && scheme != "https") return null
            val authority = uri.rawAuthority?.takeIf { it.isNotEmpty() } ?: return null
            var path = (uri.rawPath ?: "").trimEnd('/')
            if (path.endsWith("/bridge")) path = path.removeSuffix("/bridge")
            "$scheme://$authority$path"
        } catch (_: Exception) {
            null
        }
    }

    /** 拉取并校验 latest.json；网络或格式错误一律返回 null（自动检查静默失败）。 */
    fun fetchLatest(relayBaseUrl: String): UpdateInfo? {
        val url = manifestUrl(relayBaseUrl) ?: return null
        return try {
            parseManifest(httpGetText(url))
        } catch (_: Exception) {
            null
        }
    }

    private fun parseManifest(body: String): UpdateInfo? {
        return try {
            val json = JSONObject(body)
            val versionCode = json.getInt("versionCode")
            val versionName = json.getString("versionName").trim()
            val apk = json.getString("apk").trim()
            val size = json.getLong("size")
            val sha256 = json.getString("sha256").trim().lowercase()
            if (versionCode <= 0 || versionName.isEmpty() || apk.isEmpty() || size <= 0) return null
            if (!Regex("^[0-9a-f]{64}$").matches(sha256)) return null
            val minVersionCode = if (json.isNull("minVersionCode")) null else json.getInt("minVersionCode")
            val notes = if (json.isNull("notes")) null else json.getString("notes")
            val publishedAt = if (json.isNull("publishedAt")) null else json.getString("publishedAt")
            UpdateInfo(versionCode, versionName, apk, size, sha256, minVersionCode, notes, publishedAt)
        } catch (_: Exception) {
            null
        }
    }

    /** 清单中的 versionCode 严格大于当前安装版本才提示更新。 */
    fun isNewer(info: UpdateInfo, currentVersionCode: Int): Boolean = info.versionCode > currentVersionCode

    /** 当前安装版本低于清单要求的 minVersionCode 时为强制更新。 */
    fun isForced(info: UpdateInfo, currentVersionCode: Int): Boolean =
        info.minVersionCode?.let { currentVersionCode < it } ?: false

    private fun httpGetText(url: String): String {
        val connection = openConnection(url)
        try {
            connection.inputStream.use { input ->
                val buffer = ByteArray(8192)
                val output = java.io.ByteArrayOutputStream()
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    output.write(buffer, 0, read)
                    if (output.size() > MANIFEST_LIMIT_BYTES) throw IOException("manifest too large")
                }
                return output.toString("UTF-8")
            }
        } finally {
            connection.disconnect()
        }
    }

    private fun openConnection(url: String, redirects: Int = 0): HttpURLConnection {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = CONNECT_TIMEOUT_MS
        connection.readTimeout = READ_TIMEOUT_MS
        connection.instanceFollowRedirects = false
        connection.setRequestProperty("Accept", "application/json, application/vnd.android.package-archive, */*")
        connection.connect()
        val code = connection.responseCode
        if (code in 300..399 && redirects < MAX_REDIRECTS) {
            val location = connection.getHeaderField("Location")
            connection.disconnect()
            if (location.isNullOrEmpty()) throw IOException("redirect without location")
            val next = URI(url).resolve(location).toString()
            val scheme = URI(next).scheme?.lowercase()
            if (scheme != "http" && scheme != "https") throw IOException("unsupported redirect scheme")
            return openConnection(next, redirects + 1)
        }
        if (code != HttpURLConnection.HTTP_OK) {
            connection.disconnect()
            throw IOException("HTTP $code")
        }
        return connection
    }

    /**
     * 下载到 `filesDir/update/<versionCode>.apk`，全部写完后校验字节数与 sha256；
     * 任一不符都删除临时文件并抛 [UpdateException]。回调在调用线程触发。
     */
    fun downloadApk(context: Context, relayBaseUrl: String, info: UpdateInfo, onProgress: (Int) -> Unit): File {
        val url = resolveApkUrl(relayBaseUrl, info.apk) ?: throw UpdateException("更新地址无效")
        val dir = File(context.filesDir, "update")
        if (!dir.exists() && !dir.mkdirs()) throw UpdateException("无法创建更新目录")
        val target = File(dir, "${info.versionCode}.apk")
        val part = File(dir, "${info.versionCode}.apk.part")
        if (part.exists()) part.delete()
        val connection = openConnection(url)
        try {
            val digest = MessageDigest.getInstance("SHA-256")
            var written = 0L
            var lastPercent = -1
            connection.inputStream.use { input ->
                part.outputStream().use { output ->
                    val buffer = ByteArray(16 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        written += read
                        val percent = ((written * 100) / info.size).toInt().coerceIn(0, 100)
                        if (percent != lastPercent) {
                            lastPercent = percent
                            onProgress(percent)
                        }
                    }
                    output.flush()
                }
            }
            val actualSha = digest.digest().joinToString("") { byte ->
                (byte.toInt() and 0xff).toString(16).padStart(2, '0')
            }
            if (written != info.size) {
                part.delete()
                throw UpdateException("更新包大小不一致（$written / ${info.size} 字节）")
            }
            if (actualSha != info.sha256.lowercase()) {
                part.delete()
                throw UpdateException("更新包 SHA-256 校验失败")
            }
            if (target.exists()) target.delete()
            if (!part.renameTo(target)) {
                part.delete()
                throw UpdateException("保存更新包失败")
            }
            dir.listFiles()?.forEach { file ->
                if (file != target && file.name.endsWith(".apk")) file.delete()
            }
            return target
        } catch (error: Exception) {
            if (part.exists()) part.delete()
            throw if (error is UpdateException) error else UpdateException(error.message ?: "下载更新失败")
        } finally {
            connection.disconnect()
        }
    }

    /** 自动检查是否已超过 24 小时节流窗口。 */
    fun autoCheckDue(context: Context, now: Long = System.currentTimeMillis()): Boolean {
        val prefs = context.getSharedPreferences(ShellConfig.PREFS_NAME, Context.MODE_PRIVATE)
        return now - prefs.getLong(PREF_LAST_AUTO_CHECK, 0L) >= AUTO_CHECK_INTERVAL_MS
    }

    /** 记录本次自动检查时间（发起请求前写入，失败同样进入 24 小时冷却）。 */
    fun markAutoChecked(context: Context, now: Long = System.currentTimeMillis()) {
        context.getSharedPreferences(ShellConfig.PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putLong(PREF_LAST_AUTO_CHECK, now).apply()
    }

    /** 用户点了「稍后」：记录版本号，24 小时内自动检查不再为同一版本弹窗。 */
    fun markDismissed(context: Context, versionCode: Int, now: Long = System.currentTimeMillis()) {
        context.getSharedPreferences(ShellConfig.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putInt(PREF_DISMISSED_VERSION, versionCode)
            .putLong(PREF_DISMISSED_AT, now)
            .apply()
    }

    /** 同一版本是否仍在 24 小时「稍后」静默窗口内。 */
    fun isDismissed(context: Context, versionCode: Int, now: Long = System.currentTimeMillis()): Boolean {
        val prefs = context.getSharedPreferences(ShellConfig.PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getInt(PREF_DISMISSED_VERSION, -1) == versionCode &&
            now - prefs.getLong(PREF_DISMISSED_AT, 0L) < AUTO_CHECK_INTERVAL_MS
    }
}
