import Foundation

/// window.dshNative wire 合同的原生分发器：{id, method, params} → {id, result} | {id, error:{code, message}}。
/// 响应经回调异步发出（push.register 的 token 获取是异步的）。
final class BridgeDispatcher {
    private let registry: PortRegistry

    init(registry: PortRegistry) {
        self.registry = registry
    }

    func handle(_ request: [String: Any], respond: @escaping ([String: Any]) -> Void) {
        guard let id = request["id"] as? Int else {
            respond(Self.error(id: nil, code: BridgeContract.ErrorCodes.invalidParams, message: "id must be a number"))
            return
        }
        let params = request["params"] as? [String: Any] ?? [:]
        let method = request["method"] as? String ?? ""
        switch method {
        case BridgeContract.Methods.appGetInfo:
            respond(Self.result(id: id, value: registry.appPort.getInfo()))

        case BridgeContract.Methods.pushRegister:
            guard let provider = registry.pushProvider else {
                respond(Self.error(id: id, code: BridgeContract.ErrorCodes.unsupported, message: "push provider not injected"))
                return
            }
            provider.fetchToken { outcome in
                switch outcome {
                case .success(let token):
                    respond(Self.result(id: id, value: ["platform": provider.platform, "token": token]))
                case .failure(let failure):
                    respond(Self.error(id: id, code: BridgeContract.ErrorCodes.internalError, message: failure.localizedDescription))
                }
            }

        case BridgeContract.Methods.certAvailable:
            withOptionalPort(id, registry.certPort, respond) { $0.available() }

        case BridgeContract.Methods.certSignChallenge:
            guard let challenge = params["challenge"] as? String, !challenge.isEmpty else {
                respond(Self.error(id: id, code: BridgeContract.ErrorCodes.invalidParams, message: "challenge required"))
                return
            }
            withOptionalPort(id, registry.certPort, respond) { $0.signChallenge(challenge) }

        case BridgeContract.Methods.certLogin:
            withOptionalPort(id, registry.certPort, respond) { $0.login() }

        case BridgeContract.Methods.biometricStatus:
            withOptionalPort(id, registry.biometricPort, respond) { $0.status() }

        case BridgeContract.Methods.biometricUnlock:
            guard let reason = params["reason"] as? String, !reason.isEmpty else {
                respond(Self.error(id: id, code: BridgeContract.ErrorCodes.invalidParams, message: "reason required"))
                return
            }
            guard let port = registry.biometricPort else {
                respond(Self.error(id: id, code: BridgeContract.ErrorCodes.unsupported, message: "port not registered"))
                return
            }
            port.unlock(reason: reason) { outcome in
                switch outcome {
                case .success(let value):
                    respond(Self.result(id: id, value: value))
                case .failure(let failure):
                    let code = failure is BiometricDeniedError ? BridgeContract.ErrorCodes.denied : BridgeContract.ErrorCodes.internalError
                    respond(Self.error(id: id, code: code, message: failure.localizedDescription))
                }
            }

        default:
            respond(Self.error(id: id, code: BridgeContract.ErrorCodes.unsupported, message: "unknown method: \(method)"))
        }
    }

    /// 构造推送点按事件消息。payload 是闭集 {kind}：kind 不在闭集内返回 nil（拒发），
    /// 构造时只放 kind 一个字段，不透传 provider 的任何额外字段（隐私零内容保证）。
    func pushEventMessage(kind: String) -> [String: Any]? {
        guard BridgeContract.PushKinds.all.contains(kind) else { return nil }
        return ["event": BridgeContract.eventPush, "payload": ["kind": kind]]
    }

    private func withOptionalPort<P>(_ id: Int, _ port: P?, _ respond: @escaping ([String: Any]) -> Void, _ call: (P) -> [String: Any]) {
        guard let port else {
            respond(Self.error(id: id, code: BridgeContract.ErrorCodes.unsupported, message: "port not registered"))
            return
        }
        respond(Self.result(id: id, value: call(port)))
    }

    static func result(id: Int, value: [String: Any]) -> [String: Any] {
        ["id": id, "result": value]
    }

    static func error(id: Int?, code: String, message: String) -> [String: Any] {
        ["id": id ?? NSNull(), "error": ["code": code, "message": message]]
    }
}
