import { BridgeContract, BridgeErrorCodes, BridgeMethods, BridgePushKinds } from './BridgeContract';
import { PortRegistry } from './NativePorts';

/** wire 响应：{id, result} | {id, error:{code, message}}；id 不可解析时为 null。 */
export type BridgeResponse = Record<string, Object | null>;
export type RespondFn = (response: BridgeResponse) => void;

/**
 * window.dshNative wire 合同的原生分发器：{id, method, params} → {id, result} | {id, error:{code, message}}。
 * 响应经回调异步发出（push.register 的 token 获取是异步的）。
 */
export class BridgeDispatcher {
  private readonly registry: PortRegistry;

  constructor(registry: PortRegistry) {
    this.registry = registry;
  }

  handle(request: Record<string, Object>, respond: RespondFn): void {
    const idValue: Object | undefined = request['id'];
    if (typeof idValue !== 'number') {
      respond(BridgeDispatcher.error(null, BridgeErrorCodes.INVALID_PARAMS, 'id must be a number'));
      return;
    }
    const id: number = idValue as number;
    const paramsValue: Object | undefined = request['params'];
    const params: Record<string, Object> =
      (paramsValue !== undefined && paramsValue !== null) ? paramsValue as Record<string, Object> : {};
    const methodValue: Object | undefined = request['method'];
    const method: string = typeof methodValue === 'string' ? methodValue as string : '';

    if (method === BridgeMethods.APP_GET_INFO) {
      respond(BridgeDispatcher.result(id, this.registry.appPort.getInfo()));
      return;
    }
    if (method === BridgeMethods.PUSH_REGISTER) {
      const provider = this.registry.pushProvider;
      if (provider === null) {
        respond(BridgeDispatcher.error(id, BridgeErrorCodes.UNSUPPORTED, 'push provider not injected'));
        return;
      }
      provider.fetchToken((token: string | null, errorText: string | null): void => {
        if (token !== null) {
          const registration: Record<string, Object> = { 'platform': provider.platform(), 'token': token };
          respond(BridgeDispatcher.result(id, registration));
        } else {
          respond(BridgeDispatcher.error(id, BridgeErrorCodes.INTERNAL, errorText !== null ? errorText : 'push token failed'));
        }
      });
      return;
    }
    if (method === BridgeMethods.CERT_AVAILABLE) {
      const port = this.registry.certPort;
      if (port === null) {
        respond(BridgeDispatcher.error(id, BridgeErrorCodes.UNSUPPORTED, 'port not registered'));
      } else {
        respond(BridgeDispatcher.result(id, port.available()));
      }
      return;
    }
    if (method === BridgeMethods.CERT_SIGN_CHALLENGE) {
      const challengeValue: Object | undefined = params['challenge'];
      const challenge: string = typeof challengeValue === 'string' ? challengeValue as string : '';
      if (challenge.length === 0) {
        respond(BridgeDispatcher.error(id, BridgeErrorCodes.INVALID_PARAMS, 'challenge required'));
        return;
      }
      const port = this.registry.certPort;
      if (port === null) {
        respond(BridgeDispatcher.error(id, BridgeErrorCodes.UNSUPPORTED, 'port not registered'));
      } else {
        respond(BridgeDispatcher.result(id, port.signChallenge(challenge)));
      }
      return;
    }
    if (method === BridgeMethods.CERT_LOGIN) {
      const port = this.registry.certPort;
      if (port === null) {
        respond(BridgeDispatcher.error(id, BridgeErrorCodes.UNSUPPORTED, 'port not registered'));
      } else {
        respond(BridgeDispatcher.result(id, port.login()));
      }
      return;
    }
    if (method === BridgeMethods.BIOMETRIC_STATUS) {
      const port = this.registry.biometricPort;
      if (port === null) {
        respond(BridgeDispatcher.error(id, BridgeErrorCodes.UNSUPPORTED, 'port not registered'));
      } else {
        respond(BridgeDispatcher.result(id, port.status()));
      }
      return;
    }
    if (method === BridgeMethods.BIOMETRIC_UNLOCK) {
      const reasonValue: Object | undefined = params['reason'];
      const reason: string = typeof reasonValue === 'string' ? reasonValue as string : '';
      if (reason.length === 0) {
        respond(BridgeDispatcher.error(id, BridgeErrorCodes.INVALID_PARAMS, 'reason required'));
        return;
      }
      const port = this.registry.biometricPort;
      if (port === null) {
        respond(BridgeDispatcher.error(id, BridgeErrorCodes.UNSUPPORTED, 'port not registered'));
        return;
      }
      port.unlock(reason, (unlocked: boolean, denied: boolean, errorText: string | null): void => {
        if (unlocked) {
          const value: Record<string, Object> = { 'unlocked': true };
          respond(BridgeDispatcher.result(id, value));
        } else if (denied) {
          respond(BridgeDispatcher.error(id, BridgeErrorCodes.DENIED, errorText !== null ? errorText : 'biometric denied'));
        } else {
          respond(BridgeDispatcher.error(id, BridgeErrorCodes.INTERNAL, errorText !== null ? errorText : 'biometric unlock failed'));
        }
      });
      return;
    }
    respond(BridgeDispatcher.error(id, BridgeErrorCodes.UNSUPPORTED, 'unknown method: ' + method));
  }

  /**
   * 构造推送点按事件消息。payload 是闭集 {kind}：kind 不在闭集内返回 null（拒发），
   * 构造时只放 kind 一个字段，不透传 provider 的任何额外字段（隐私零内容保证）。
   */
  pushEventMessage(kind: string): BridgeResponse | null {
    if (!BridgePushKinds.ALL.includes(kind)) {
      return null;
    }
    const payload: Record<string, Object> = { 'kind': kind };
    const message: BridgeResponse = { 'event': BridgeContract.EVENT_PUSH, 'payload': payload };
    return message;
  }

  static result(id: number, value: Record<string, Object>): BridgeResponse {
    const response: BridgeResponse = { 'id': id, 'result': value };
    return response;
  }

  static error(id: number | null, code: string, message: string): BridgeResponse {
    const error: Record<string, Object> = { 'code': code, 'message': message };
    const response: BridgeResponse = { 'id': id, 'error': error };
    return response;
  }
}
