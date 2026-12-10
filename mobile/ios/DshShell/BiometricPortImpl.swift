import Foundation
import LocalAuthentication

/// 用户拒绝/取消生物提示；分发器据此回 denied，其余失败回 internal。
struct BiometricDeniedError: Error {
    let message: String
}

/// 公开构建生物锁端口：LAContext 仅生物识别（deviceOwnerAuthenticationWithBiometrics），
/// 不回退设备口令——警官设备口令路径在私有 overlay（设计决策 C）。
final class BiometricPortImpl: BiometricPort {
    func status() -> [String: Any] {
        let context = LAContext()
        var error: NSError?
        if context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) {
            return ["available": true, "enrolled": true]
        }
        let code = error?.code
        let notAvailable = code == LAError.biometryNotAvailable.rawValue
        let notEnrolled = code == LAError.biometryNotEnrolled.rawValue
        return ["available": !notAvailable, "enrolled": !notAvailable && !notEnrolled]
    }

    func unlock(reason: String, completion: @escaping (Result<[String: Any], Error>) -> Void) {
        let context = LAContext()
        context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason) { success, error in
            DispatchQueue.main.async {
                if success {
                    completion(.success(["unlocked": true]))
                    return
                }
                if let laError = error as? LAError,
                   laError.code == .userCancel || laError.code == .appCancel || laError.code == .systemCancel {
                    completion(.failure(BiometricDeniedError(message: laError.localizedDescription)))
                    return
                }
                completion(.failure(error ?? NSError(domain: "dsh-shell-biometric", code: 0)))
            }
        }
    }
}
