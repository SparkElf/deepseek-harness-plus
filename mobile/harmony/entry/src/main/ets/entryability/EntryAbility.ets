import { AbilityConstant, UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { ShellConfig } from '../bridge/ShellConfig';

const TAG: string = 'DshShell';

/**
 * 薄壳入口 Ability：解析深链 dshplus://pair?ticket=…（复用桌面 QR fragment payload 协议）
 * 与 want.parameters URL 配置位覆盖，把启动 URL 经 AppStorage 交给 Index 页。
 */
export default class EntryAbility extends UIAbility {
  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    this.applyWant(want);
  }

  onNewIntent(want: Want): void {
    this.applyWant(want);
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/Index', (err) => {
      if (err.code) {
        hilog.error(0x0000, TAG, 'loadContent failed: %{public}s', JSON.stringify(err));
      }
    });
  }

  private applyWant(want: Want): void {
    const params = want.parameters;
    const relayParam: Object | undefined = params !== undefined ? params['relayUrl'] as Object : undefined;
    const directParam: Object | undefined = params !== undefined ? params['directUrl'] as Object : undefined;
    const idleParam: Object | undefined = params !== undefined ? params['biometricIdleLockSeconds'] as Object : undefined;
    const idleLock: number = typeof idleParam === 'number' && (idleParam as number) > 0
      ? idleParam as number : ShellConfig.DEFAULT_BIOMETRIC_IDLE_LOCK_SECONDS;
    AppStorage.setOrCreate('dshBiometricIdleLockSeconds', idleLock);
    // Push Kit 点按把闭集 kind 经 want.parameters 带回；Index 页握手后发 push.event。
    const kindParam: Object | undefined = params !== undefined ? params['kind'] as Object : undefined;
    if (typeof kindParam === 'string' && (kindParam as string).length > 0) {
      AppStorage.setOrCreate('dshPushKind', kindParam as string);
    }
    const relay: string = (typeof relayParam === 'string' && (relayParam as string).length > 0)
      ? relayParam as string : ShellConfig.DEFAULT_RELAY_URL;
    const direct: string = typeof directParam === 'string' ? directParam as string : '';
    const config = new ShellConfig(relay, direct);
    let startUrl = config.startUrl();
    const uri = want.uri;
    if (uri !== undefined && uri.startsWith('dshplus://pair')) {
      const ticket = ShellConfig.ticketFromUri(uri);
      if (ticket !== null && ticket.length > 0) {
        const pairing = ShellConfig.pairingUrl(config.relayBaseUrl, ticket);
        // 完整 URL 形态的票据只允许配置内 origin，深链不引入任意 URL 加载面。
        if (config.isAllowedOrigin(pairing)) {
          startUrl = pairing;
        }
      }
    }
    AppStorage.setOrCreate('dshStartUrl', startUrl);
    AppStorage.setOrCreate('dshRelayUrl', relay);
    AppStorage.setOrCreate('dshDirectUrl', direct);
  }
}
