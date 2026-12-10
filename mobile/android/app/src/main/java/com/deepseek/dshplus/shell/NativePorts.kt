package com.deepseek.dshplus.shell

import org.json.JSONObject

/** app 端口：握手/版本信息。result 字段宽容（警官扩展可携带额外字段）。 */
interface AppPort {
    fun getInfo(): JSONObject
}

/**
 * cert 端口（警官槽）：公开构建不注册，分发器返回 unsupported。
 * 实现经警官 overlay 注入 mobile/android/police/（KeyStore 客户端证书），见 police/README.md。
 */
interface CertPort {
    fun available(): JSONObject
    fun signChallenge(challenge: String): JSONObject
    fun login(): JSONObject
}

/** biometric 端口（P1 槽）：公开构建不注册，分发器返回 unsupported。 */
interface BiometricPort {
    fun status(): JSONObject
    fun unlock(reason: String): JSONObject
}

/**
 * 推送 provider 注入槽：FCM 实现随 M6 推送服务端接线；警官定向可经 overlay 注入。
 * 公开骨架不携带 provider 实现，push.register 返回 unsupported。
 */
interface PushProvider {
    /** 契约 push.register 返回的 platform 值：fcm。 */
    val platform: String

    /** 异步取设备 token；失败以 Result.failure 携带原因。 */
    fun fetchToken(onResult: (Result<String>) -> Unit)

    /** 注册推送到达监听；回调参数为事件种类（PushKinds.ALL 闭集成员）。 */
    fun setListener(listener: (String) -> Unit)
}

/** 端口注册表：可选端口为 null 即「未注册」，分发器据此返回 unsupported（无空实现）。 */
class PortRegistry(
    val appPort: AppPort,
    val pushProvider: PushProvider? = null,
    val certPort: CertPort? = null,
    val biometricPort: BiometricPort? = null,
)

/** 公开构建的 app 端口实现；edition 由构建注入位决定（public/police）。 */
class DefaultAppPort(private val shellVersion: String, private val edition: String) : AppPort {
    override fun getInfo(): JSONObject = JSONObject()
        .put("platform", "android")
        .put("shellVersion", shellVersion)
        .put("bridgeProtocolVersion", BridgeContract.PROTOCOL_VERSION)
        .put("edition", edition)
}
