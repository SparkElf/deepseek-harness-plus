import Foundation
import UIKit
import UserNotifications

/// APNs 推送 provider：壳内 WKWebView 无 Web Push，APNs 是唯一可靠路径（P0 已核证）。
/// fetchToken 触发授权请求 + registerForRemoteNotifications，AppDelegate 回传 deviceToken；
/// payload 只携带闭集 kind（零会话内容），点按/前台到达经 listener 发 push.event。
final class ApnsPushProvider: NSObject, PushProvider {
    let platform = "apns"

    private var listener: ((String) -> Void)?
    private var pendingToken: ((Result<String, Error>) -> Void)?
    private var token: String?
    private var failure: Error?

    func fetchToken(completion: @escaping (Result<String, Error>) -> Void) {
        if let token {
            completion(.success(token))
            return
        }
        if let failure {
            completion(.failure(failure))
            return
        }
        pendingToken = completion
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, error in
            DispatchQueue.main.async {
                if let error {
                    self.deliver(.failure(error))
                    return
                }
                guard granted else {
                    self.deliver(.failure(NSError(domain: "dsh-shell-push", code: 0, userInfo: [NSLocalizedDescriptionKey: "notification authorization denied"])))
                    return
                }
                UIApplication.shared.registerForRemoteNotifications()
            }
        }
    }

    func setListener(_ listener: @escaping (String) -> Void) {
        self.listener = listener
    }

    /// AppDelegate 注册成功回传：token 十六进制串即契约 push.register 的 token。
    func didRegister(deviceToken: Data) {
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        token = hex
        failure = nil
        deliver(.success(hex))
    }

    /// AppDelegate 注册失败回传：如实失败，页面跳过注册（前台 WS 通知兜底）。
    func didFailToRegister(error: Error) {
        failure = error
        deliver(.failure(error))
    }

    /// 通知到达（前台展示或点按）：只取闭集 kind 发事件。
    func didReceive(userInfo: [AnyHashable: Any]) {
        guard let kind = userInfo["kind"] as? String else { return }
        listener?(kind)
    }

    private func deliver(_ result: Result<String, Error>) {
        let pending = pendingToken
        pendingToken = nil
        pending?(result)
    }
}
