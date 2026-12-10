package com.deepseek.dshplus.shell

import org.json.JSONObject

/**
 * window.dshNative wire 合同的原生分发器：{id, method, params} → {id, result} | {id, error:{code, message}}。
 * 响应经回调异步发出（push.register 的 token 获取是异步的）。
 */
class BridgeDispatcher(private val registry: PortRegistry) {

    fun handle(request: JSONObject, respond: (JSONObject) -> Unit) {
        val id = request.opt("id")
        if (id !is Int && id !is Long) {
            respond(error(null, BridgeContract.ErrorCodes.INVALID_PARAMS, "id must be a number"))
            return
        }
        val params = request.optJSONObject("params") ?: JSONObject()
        when (val method = request.optString("method", "")) {
            BridgeContract.Methods.APP_GET_INFO ->
                respond(result(id, registry.appPort.getInfo()))

            BridgeContract.Methods.PUSH_REGISTER -> {
                val provider = registry.pushProvider
                if (provider == null) {
                    respond(error(id, BridgeContract.ErrorCodes.UNSUPPORTED, "push provider not injected"))
                } else {
                    provider.fetchToken { outcome ->
                        outcome.fold(
                            { token ->
                                respond(result(id, JSONObject()
                                    .put("platform", provider.platform)
                                    .put("token", token)))
                            },
                            { failure ->
                                respond(error(id, BridgeContract.ErrorCodes.INTERNAL, failure.message ?: "push token failed"))
                            },
                        )
                    }
                }
            }

            BridgeContract.Methods.CERT_AVAILABLE ->
                withOptionalPort(id, registry.certPort, respond) { it.available() }

            BridgeContract.Methods.CERT_SIGN_CHALLENGE -> {
                val challenge = params.optString("challenge", "")
                if (challenge.isEmpty()) {
                    respond(error(id, BridgeContract.ErrorCodes.INVALID_PARAMS, "challenge required"))
                } else {
                    withOptionalPort(id, registry.certPort, respond) { it.signChallenge(challenge) }
                }
            }

            BridgeContract.Methods.CERT_LOGIN ->
                withOptionalPort(id, registry.certPort, respond) { it.login() }

            BridgeContract.Methods.BIOMETRIC_STATUS ->
                withOptionalPort(id, registry.biometricPort, respond) { it.status() }

            BridgeContract.Methods.BIOMETRIC_UNLOCK -> {
                val reason = params.optString("reason", "")
                if (reason.isEmpty()) {
                    respond(error(id, BridgeContract.ErrorCodes.INVALID_PARAMS, "reason required"))
                } else {
                    val port = registry.biometricPort
                    if (port == null) {
                        respond(error(id, BridgeContract.ErrorCodes.UNSUPPORTED, "port not registered"))
                    } else {
                        port.unlock(reason) { outcome ->
                            outcome.fold(
                                { value -> respond(result(id, value)) },
                                { failure ->
                                    val code = if (failure is BiometricDeniedException) BridgeContract.ErrorCodes.DENIED else BridgeContract.ErrorCodes.INTERNAL
                                    respond(error(id, code, failure.message ?: "biometric unlock failed"))
                                },
                            )
                        }
                    }
                }
            }

            else -> respond(error(id, BridgeContract.ErrorCodes.UNSUPPORTED, "unknown method: $method"))
        }
    }

    /**
     * 构造推送点按事件消息。payload 是闭集 {kind}：kind 不在闭集内返回 null（拒发），
     * 构造时只放 kind 一个字段，不透传 provider 的任何额外字段（隐私零内容保证）。
     */
    fun pushEventMessage(kind: String): JSONObject? {
        if (kind !in BridgeContract.PushKinds.ALL) return null
        return JSONObject()
            .put("event", BridgeContract.EVENT_PUSH)
            .put("payload", JSONObject().put("kind", kind))
    }

    private fun <T> withOptionalPort(id: Any, port: T?, respond: (JSONObject) -> Unit, call: (T) -> JSONObject) {
        if (port == null) {
            respond(error(id, BridgeContract.ErrorCodes.UNSUPPORTED, "port not registered"))
            return
        }
        try {
            respond(result(id, call(port)))
        } catch (failure: Exception) {
            // 端口实现抛出的任何异常都收敛为 internal，不让异常穿透到 Gecko 消息循环。
            respond(error(id, BridgeContract.ErrorCodes.INTERNAL, failure.message ?: "port call failed"))
        }
    }

    companion object {
        fun result(id: Any, value: JSONObject): JSONObject = JSONObject()
            .put("id", id)
            .put("result", value)

        fun error(id: Any?, code: String, message: String): JSONObject = JSONObject()
            .put("id", id ?: JSONObject.NULL)
            .put("error", JSONObject().put("code", code).put("message", message))

        /** 非对象 wire 消息的定型拒绝（id 不可解析）。 */
        fun malformed(): JSONObject = error(null, BridgeContract.ErrorCodes.INVALID_PARAMS, "request must be an object")
    }
}
