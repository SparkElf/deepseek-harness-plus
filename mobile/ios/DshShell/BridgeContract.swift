import Foundation

/// mobile/bridge-contract（M1 定稿 2026-12-10）wire 常量的 Swift 镜像。
/// 契约包是唯一权威；本文件由 mobile/contract-consistency.test.mjs 与契约包及 Android/鸿蒙镜像比对。
enum BridgeContract {
    static let protocolVersion = 1

    /// WKScriptMessageHandler 通道名（平台传输细节，非 wire 合同）。
    static let nativeChannelName = "dshNative"

    /// 原生→JS 推送点按事件名；payload 闭集 {kind}，多一个字段即拒。
    static let eventPush = "push.event"

    /// 原生→JS 网络状态事件名（P1 加法事件）；payload 闭集 {type}。
    static let eventNetwork = "network.state"

    enum Methods {
        static let appGetInfo = "app.getInfo"
        static let pushRegister = "push.register"
        static let certAvailable = "cert.available"
        static let certSignChallenge = "cert.signChallenge"
        static let certLogin = "cert.login"
        static let biometricStatus = "biometric.status"
        static let biometricUnlock = "biometric.unlock"
    }

    /// wire 错误码闭集；'protocol-mismatch' 仅壳本地判定，不上 wire。
    enum ErrorCodes {
        static let unsupported = "unsupported"
        static let invalidParams = "invalid-params"
        static let denied = "denied"
        static let internalError = "internal"
    }

    /// 推送三事件种类（M1 定稿名，替代设计稿 §4.3 旧拟名）。
    enum PushKinds {
        static let approvalNeeded = "approval-needed"
        static let turnDone = "turn-done"
        static let turnFailed = "turn-failed"
        static let all: Set<String> = [approvalNeeded, turnDone, turnFailed]
    }

    /// network.state payload 闭集（P1 加法事件）。
    enum NetworkTypes {
        static let wifi = "wifi"
        static let cellular = "cellular"
        static let offline = "offline"
    }
}
