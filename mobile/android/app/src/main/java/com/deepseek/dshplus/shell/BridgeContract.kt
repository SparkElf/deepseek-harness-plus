package com.deepseek.dshplus.shell

/**
 * mobile/bridge-contract（M1 定稿 2026-12-10）wire 常量的 Kotlin 镜像。
 * 契约包是唯一权威；本文件由 mobile/contract-consistency.test.mjs 与契约包及 iOS/鸿蒙镜像比对。
 */
object BridgeContract {
    const val PROTOCOL_VERSION = 1

    /** GeckoView WebExtension 原生消息通道名（setMessageDelegate ↔ connectNative）；须匹配 ^\w+(\.\w+)*$（连字符非法）。 */
    const val NATIVE_APP_ID = "dsh_native"

    /** 原生→JS 推送点按事件名；payload 闭集 {kind}，多一个字段即拒。 */
    const val EVENT_PUSH = "push.event"

    /** 原生→JS 网络状态事件名（P1 加法事件）；payload 闭集 {type}。 */
    const val EVENT_NETWORK = "network.state"

    object Methods {
        const val APP_GET_INFO = "app.getInfo"
        const val PUSH_REGISTER = "push.register"
        const val CERT_AVAILABLE = "cert.available"
        const val CERT_SIGN_CHALLENGE = "cert.signChallenge"
        const val CERT_LOGIN = "cert.login"
        const val BIOMETRIC_STATUS = "biometric.status"
        const val BIOMETRIC_UNLOCK = "biometric.unlock"
    }

    /** wire 错误码闭集；'protocol-mismatch' 仅壳本地判定，不上 wire。 */
    object ErrorCodes {
        const val UNSUPPORTED = "unsupported"
        const val INVALID_PARAMS = "invalid-params"
        const val DENIED = "denied"
        const val INTERNAL = "internal"
    }

    /** 推送三事件种类（M1 定稿名，替代设计稿 §4.3 旧拟名）。 */
    object PushKinds {
        const val APPROVAL_NEEDED = "approval-needed"
        const val TURN_DONE = "turn-done"
        const val TURN_FAILED = "turn-failed"
        val ALL = setOf(APPROVAL_NEEDED, TURN_DONE, TURN_FAILED)
    }

    /** network.state payload 闭集（P1 加法事件）。 */
    object NetworkTypes {
        const val WIFI = "wifi"
        const val CELLULAR = "cellular"
        const val OFFLINE = "offline"
    }
}
