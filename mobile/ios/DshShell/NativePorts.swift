import Foundation

/// app 端口：握手/版本信息。result 字段宽容（警官扩展可携带额外字段）。
protocol AppPort {
    func getInfo() -> [String: Any]
}

/// cert 端口（警官槽）：公开构建不注册，分发器返回 unsupported。
/// 实现经警官 overlay 注入 mobile/ios/Police/（SecIdentity + Keychain），见 Police/README.md。
protocol CertPort {
    func available() -> [String: Any]
    func signChallenge(_ challenge: String) -> [String: Any]
    func login() -> [String: Any]
}

/// biometric 端口：status 同步；unlock 异步（LAContext），拒绝/取消以 BiometricDeniedError 表达。
protocol BiometricPort {
    func status() -> [String: Any]
    func unlock(reason: String, completion: @escaping (Result<[String: Any], Error>) -> Void)
}

/// 推送 provider 注入槽：公开构建携带 APNs 实现；未注入时 push.register 返回 unsupported。
protocol PushProvider {
    /// 契约 push.register 返回的 platform 值：apns。
    var platform: String { get }

    /// 异步取设备 token；失败以 Result.failure 携带原因。
    func fetchToken(completion: @escaping (Result<String, Error>) -> Void)

    /// 注册推送到达监听；回调参数为事件种类（PushKinds.all 闭集成员）。
    func setListener(_ listener: @escaping (String) -> Void)
}

/// 端口注册表：可选端口为 nil 即「未注册」，分发器据此返回 unsupported（无空实现）。
final class PortRegistry {
    let appPort: AppPort
    let pushProvider: PushProvider?
    let certPort: CertPort?
    let biometricPort: BiometricPort?

    init(appPort: AppPort, pushProvider: PushProvider? = nil, certPort: CertPort? = nil, biometricPort: BiometricPort? = nil) {
        self.appPort = appPort
        self.pushProvider = pushProvider
        self.certPort = certPort
        self.biometricPort = biometricPort
    }
}

/// 公开构建的 app 端口实现；edition 由构建注入位决定（public/police）。
final class DefaultAppPort: AppPort {
    private let shellVersion: String
    private let edition: String
    private let biometricIdleLockSeconds: Int

    init(shellVersion: String, edition: String, biometricIdleLockSeconds: Int) {
        self.shellVersion = shellVersion
        self.edition = edition
        self.biometricIdleLockSeconds = biometricIdleLockSeconds
    }

    func getInfo() -> [String: Any] {
        [
            "platform": "ios",
            "shellVersion": shellVersion,
            "bridgeProtocolVersion": BridgeContract.protocolVersion,
            "edition": edition,
            "biometricIdleLockSeconds": biometricIdleLockSeconds,
        ]
    }
}
