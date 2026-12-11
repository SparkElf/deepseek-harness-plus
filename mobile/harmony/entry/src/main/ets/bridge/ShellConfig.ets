import { url } from '@kit.ArkTS';

/**
 * URL 配置位：bridge 中继 URL（默认加载中继 /bridge/ 手机页）与直连 URL（开发/冒烟）。
 * 默认常量 + want.parameters 运行期覆盖（EntryAbility 透传）。
 * 壳不打包 UI、不参与降级资产根探测（特性探测唯一 owner 是 bridge 手机页，M1 契约）。
 */
export class ShellConfig {
  static readonly DEFAULT_RELAY_URL: string = 'https://www.tokensfree.eu.cc/bridge/';
  /** 生物锁后台空闲阈值默认秒数；want.parameters 可覆盖（设计 §5.1）。 */
  static readonly DEFAULT_BIOMETRIC_IDLE_LOCK_SECONDS: number = 300;
  readonly relayBaseUrl: string;
  readonly directBaseUrl: string;
  private readonly allowedOrigins: string[];

  constructor(relayBaseUrl: string, directBaseUrl: string) {
    this.relayBaseUrl = relayBaseUrl;
    this.directBaseUrl = directBaseUrl;
    const origins: string[] = [];
    const relayOrigin = ShellConfig.originOf(relayBaseUrl);
    if (relayOrigin !== null) {
      origins.push(relayOrigin);
    }
    if (directBaseUrl.length > 0) {
      const directOrigin = ShellConfig.originOf(directBaseUrl);
      if (directOrigin !== null) {
        origins.push(directOrigin);
      }
    }
    this.allowedOrigins = origins;
  }

  startUrl(): string {
    return this.directBaseUrl.length > 0 ? this.directBaseUrl : this.relayBaseUrl;
  }

  /** 桥端口只对配置内 origin 的页面开放（E2EE 信任边界不变，设计 §1）。 */
  isAllowedOrigin(targetUrl: string): boolean {
    const origin = ShellConfig.originOf(targetUrl);
    return origin !== null && this.allowedOrigins.includes(origin);
  }

  /**
   * 深链票据 → 配对 URL。ticket 复用桌面 QR 的 fragment payload
   * （pairingUrl 协议，实读 mobile-bridge/src/index.ts:602）；也接受完整 QR URL（origin 校验在调用方）。不新造凭据。
   */
  static pairingUrl(relayBaseUrl: string, ticket: string): string {
    if (ticket.startsWith('https://') || ticket.startsWith('http://')) {
      return ticket;
    }
    const base = relayBaseUrl.endsWith('/') ? relayBaseUrl : relayBaseUrl + '/';
    return base + '#' + ticket;
  }

  /** dshplus://pair?ticket=… 的 ticket 查询参数提取。 */
  static ticketFromUri(uri: string): string | null {
    const queryStart = uri.indexOf('?');
    if (queryStart < 0) {
      return null;
    }
    const pairs = uri.substring(queryStart + 1).split('&');
    for (const pair of pairs) {
      const eq = pair.indexOf('=');
      if (eq > 0 && pair.substring(0, eq) === 'ticket') {
        return decodeURIComponent(pair.substring(eq + 1));
      }
    }
    return null;
  }

  private static originOf(targetUrl: string): string | null {
    try {
      const parsed = url.URL.parseURL(targetUrl);
      const protocol = parsed.protocol;
      const hostname = parsed.hostname;
      if (protocol.length === 0 || hostname.length === 0) {
        return null;
      }
      const port = parsed.port;
      return port.length > 0 ? protocol + '//' + hostname + ':' + port : protocol + '//' + hostname;
    } catch (error) {
      // 非法 URL 不产生 allowed origin；配置错误在加载时暴露为页面失败。
      return null;
    }
  }
}
