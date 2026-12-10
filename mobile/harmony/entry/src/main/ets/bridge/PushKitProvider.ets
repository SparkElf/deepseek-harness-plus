import { pushService } from '@kit.PushKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { PushProvider } from './NativePorts';

/**
 * Push Kit provider（国内优先，设计决策 D）：系统 pushService.getToken，
 * AGC 配置（agconnect-services.json）随分发管线注入，公开仓不含凭据。
 * 通知由系统展示；点按经 want.parameters 把闭集 kind 带回 EntryAbility → notify。
 * 真机可达性待实测（设计 §5.3）。
 */
export class PushKitProvider implements PushProvider {
  private listener: ((kind: string) => void) | null = null;

  platform(): string {
    return 'push-kit';
  }

  fetchToken(onResult: (token: string | null, error: string | null) => void): void {
    pushService.getToken().then((token: string) => {
      onResult(token, null);
    }).catch((error: BusinessError) => {
      onResult(null, error.message);
    });
  }

  setListener(listener: (kind: string) => void): void {
    this.listener = listener;
  }

  /** 点按/到达入口：只接受闭集 kind（分发器构造 payload 时再次把关）。 */
  notify(kind: string): void {
    if (this.listener !== null) {
      this.listener(kind);
    }
  }
}
