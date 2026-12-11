/**
 * mobile/bridge-contract（M1 定稿 2026-12-10）wire 常量的 ArkTS 镜像。
 * 契约包是唯一权威；本文件由 mobile/contract-consistency.test.mjs 与契约包及 Android/iOS 镜像比对。
 */
export class BridgeContract {
  static readonly PROTOCOL_VERSION: number = 1;
  /** ArkWeb javaScriptProxy 原生对象名（平台传输细节，非 wire 合同）。 */
  static readonly NATIVE_OBJECT_NAME: string = 'dshNativePort';
  /** 原生→JS 推送点按事件名；payload 闭集 {kind}，多一个字段即拒。 */
  static readonly EVENT_PUSH: string = 'push.event';
  /** 原生→JS 网络状态事件名（P1 加法事件）；payload 闭集 {type}。 */
  static readonly EVENT_NETWORK: string = 'network.state';
}

export class BridgeMethods {
  static readonly APP_GET_INFO: string = 'app.getInfo';
  static readonly PUSH_REGISTER: string = 'push.register';
  static readonly CERT_AVAILABLE: string = 'cert.available';
  static readonly CERT_SIGN_CHALLENGE: string = 'cert.signChallenge';
  static readonly CERT_LOGIN: string = 'cert.login';
  static readonly BIOMETRIC_STATUS: string = 'biometric.status';
  static readonly BIOMETRIC_UNLOCK: string = 'biometric.unlock';
}

/** wire 错误码闭集；'protocol-mismatch' 仅壳本地判定，不上 wire。 */
export class BridgeErrorCodes {
  static readonly UNSUPPORTED: string = 'unsupported';
  static readonly INVALID_PARAMS: string = 'invalid-params';
  static readonly DENIED: string = 'denied';
  static readonly INTERNAL: string = 'internal';
}

/** 推送三事件种类（M1 定稿名，替代设计稿 §4.3 旧拟名）。 */
export class BridgePushKinds {
  static readonly APPROVAL_NEEDED: string = 'approval-needed';
  static readonly TURN_DONE: string = 'turn-done';
  static readonly TURN_FAILED: string = 'turn-failed';
  static readonly ALL: string[] = [BridgePushKinds.APPROVAL_NEEDED, BridgePushKinds.TURN_DONE, BridgePushKinds.TURN_FAILED];
}

/** network.state payload 闭集（P1 加法事件）。 */
export class BridgeNetworkTypes {
  static readonly WIFI: string = 'wifi';
  static readonly CELLULAR: string = 'cellular';
  static readonly OFFLINE: string = 'offline';
}
