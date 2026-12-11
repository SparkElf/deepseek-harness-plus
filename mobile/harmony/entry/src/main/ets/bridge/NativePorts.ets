import { BridgeContract } from './BridgeContract';

/** app 端口：握手/版本信息。result 字段宽容（警官扩展可携带额外字段）。 */
export interface AppPort {
  getInfo(): Record<string, Object>;
}

/**
 * cert 端口（警官槽）：公开构建不注册，分发器返回 unsupported。
 * 实现经警官 overlay 注入 mobile/harmony/police/（HUKS 证书），见 police/README.md。
 */
export interface CertPort {
  available(): Record<string, Object>;
  signChallenge(challenge: string): Record<string, Object>;
  login(): Record<string, Object>;
}

/** biometric 端口：status 同步；unlock 异步（userAuth），denied 单独标记供分发器映射错误码。 */
export interface BiometricPort {
  status(): Record<string, Object>;
  unlock(reason: string, onResult: (unlocked: boolean, denied: boolean, error: string | null) => void): void;
}

/**
 * 推送 provider 注入槽：公开构建携带 Push Kit 实现（国内优先，设计决策 D）；
 * 未注入时 push.register 返回 unsupported。
 */
export interface PushProvider {
  /** 契约 push.register 返回的 platform 值：push-kit。 */
  platform(): string;

  /** 异步取设备 token；失败以 error 文本携带原因（token 为 null）。 */
  fetchToken(onResult: (token: string | null, error: string | null) => void): void;

  /** 注册推送到达监听；回调参数为事件种类（BridgePushKinds.ALL 闭集成员）。 */
  setListener(listener: (kind: string) => void): void;
}

/** 端口注册表：可选端口为 null 即「未注册」，分发器据此返回 unsupported（无空实现）。 */
export class PortRegistry {
  readonly appPort: AppPort;
  readonly pushProvider: PushProvider | null;
  readonly certPort: CertPort | null;
  readonly biometricPort: BiometricPort | null;

  constructor(appPort: AppPort, pushProvider: PushProvider | null = null, certPort: CertPort | null = null,
    biometricPort: BiometricPort | null = null) {
    this.appPort = appPort;
    this.pushProvider = pushProvider;
    this.certPort = certPort;
    this.biometricPort = biometricPort;
  }
}

/** 公开构建的 app 端口实现；edition 由构建注入位决定（public/police）。 */
export class DefaultAppPort implements AppPort {
  private readonly shellVersion: string;
  private readonly edition: string;
  private readonly biometricIdleLockSeconds: number;

  constructor(shellVersion: string, edition: string, biometricIdleLockSeconds: number = 300) {
    this.shellVersion = shellVersion;
    this.edition = edition;
    this.biometricIdleLockSeconds = biometricIdleLockSeconds;
  }

  getInfo(): Record<string, Object> {
    const info: Record<string, Object> = {
      'platform': 'harmony',
      'shellVersion': this.shellVersion,
      'bridgeProtocolVersion': BridgeContract.PROTOCOL_VERSION,
      'edition': this.edition,
      'biometricIdleLockSeconds': this.biometricIdleLockSeconds
    };
    return info;
  }
}
