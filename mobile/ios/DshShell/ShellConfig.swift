import Foundation

/// URL 配置位：bridge 中继 URL（默认加载中继 /bridge/ 手机页）与直连 URL（开发/冒烟）。
/// Info.plist DSHRelayBaseURL/DSHDirectBaseURL 默认值 + UserDefaults 覆盖
/// （启动参数 -relayUrl/-directUrl 经 NSArgumentDomain 生效，供 CI 冒烟）。
/// 壳不打包 UI、不参与降级资产根探测（特性探测唯一 owner 是 bridge 手机页，M1 契约）。
struct ShellConfig {
    let relayBaseUrl: String
    let directBaseUrl: String
    /// 后台返回超过该秒数即重新上锁；冷启动始终上锁（设计 §5.1）。
    let biometricIdleLockSeconds: Int

    var startUrl: String { directBaseUrl.isEmpty ? relayBaseUrl : directBaseUrl }

    private let allowedOrigins: Set<String>

    init(relayBaseUrl: String, directBaseUrl: String, biometricIdleLockSeconds: Int = 300) {
        self.relayBaseUrl = relayBaseUrl
        self.directBaseUrl = directBaseUrl
        self.biometricIdleLockSeconds = biometricIdleLockSeconds
        self.allowedOrigins = Set([relayBaseUrl, directBaseUrl].compactMap { Self.origin(of: $0) })
    }

    static func load() -> ShellConfig {
        let defaults = UserDefaults.standard
        let plistRelay = Bundle.main.object(forInfoDictionaryKey: "DSHRelayBaseURL") as? String
        let plistDirect = Bundle.main.object(forInfoDictionaryKey: "DSHDirectBaseURL") as? String
        let relay = defaults.string(forKey: "relayUrl") ?? plistRelay ?? "https://www.tokensfree.eu.cc/bridge/"
        let direct = defaults.string(forKey: "directUrl") ?? plistDirect ?? ""
        let plistIdle = Bundle.main.object(forInfoDictionaryKey: "DSHBiometricIdleLockSeconds") as? Int
        let idleLock = defaults.object(forKey: "biometricIdleLockSeconds") as? Int ?? plistIdle ?? 300
        return ShellConfig(relayBaseUrl: relay, directBaseUrl: direct, biometricIdleLockSeconds: idleLock)
    }

    /// 桥端口只对配置内 origin 的顶层页面开放（E2EE 信任边界不变，设计 §1）。
    func isAllowedOrigin(_ url: URL?) -> Bool {
        guard let url, let origin = Self.origin(of: url.absoluteString) else { return false }
        return allowedOrigins.contains(origin)
    }

    /// 深链票据 → 配对 URL。ticket 复用桌面 QR 的 fragment payload
    /// （pairingUrl 协议，实读 mobile-bridge/src/index.ts:602）；也接受完整 QR URL（origin 校验在调用方）。不新造凭据。
    static func pairingUrl(relayBaseUrl: String, ticket: String) -> String {
        if ticket.hasPrefix("https://") || ticket.hasPrefix("http://") { return ticket }
        return relayBaseUrl.hasSuffix("/") ? relayBaseUrl + "#" + ticket : relayBaseUrl + "/#" + ticket
    }

    private static func origin(of urlString: String) -> String? {
        guard let url = URL(string: urlString), let scheme = url.scheme, let host = url.host else { return nil }
        if let port = url.port { return "\(scheme)://\(host):\(port)" }
        return "\(scheme)://\(host)"
    }
}
