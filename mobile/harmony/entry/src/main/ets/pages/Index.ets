import { webview } from '@kit.ArkWeb';
import { abilityAccessCtrl, common, Permissions } from '@kit.AbilityKit';
import { BridgeContract, BridgeNetworkTypes } from '../bridge/BridgeContract';
import { BridgeDispatcher, BridgeResponse } from '../bridge/BridgeDispatcher';
import { DefaultAppPort, PortRegistry } from '../bridge/NativePorts';
import { BiometricPortImpl } from '../bridge/BiometricPortImpl';
import { PushKitProvider } from '../bridge/PushKitProvider';
import { NetworkMonitor } from '../bridge/NetworkMonitor';
import { ShellConfig } from '../bridge/ShellConfig';
import { BRIDGE_JS } from '../bridge/bridgeJs';

/**
 * javaScriptProxy 原生对象：JS→原生 wire 消息（JSON 字符串）进分发器，
 * 响应/事件经 runJavaScript 回页面适配层 __dshNativeDispatch。
 */
class NativeBridgeProxy {
  private readonly controller: webview.WebviewController;
  private readonly dispatcher: BridgeDispatcher;
  private readonly config: ShellConfig;
  private readonly currentNetworkState: () => string;
  private pendingPushKind: string | null = null;
  private pageReady: boolean = false;

  constructor(controller: webview.WebviewController, dispatcher: BridgeDispatcher, config: ShellConfig,
    currentNetworkState: () => string) {
    this.controller = controller;
    this.dispatcher = dispatcher;
    this.config = config;
    this.currentNetworkState = currentNetworkState;
  }

  postMessage(json: string): void {
    // 桥端口只对配置内 origin 开放（导航拦截为主，此处复核当前 URL）。
    if (!this.config.isAllowedOrigin(this.controller.getUrl())) {
      return;
    }
    let request: Record<string, Object>;
    try {
      request = JSON.parse(json) as Record<string, Object>;
    } catch (error) {
      // 非法 JSON 无法解析出 id，无法按 wire 合同回应；丢弃（页面侧 Promise 由超时治理）。
      return;
    }
    this.dispatcher.handle(request, (response: BridgeResponse): void => {
      this.dispatchToPage(response);
    });
    // 握手应答后回放当前网络状态与暂存的点按 kind：页面订阅晚于首帧也不丢。
    const methodValue: Object | undefined = request['method'];
    if (typeof methodValue === 'string' && methodValue === BridgeContract.Methods.APP_GET_INFO) {
      this.pageReady = true;
      this.emitNetworkState(this.currentNetworkState());
      if (this.pendingPushKind !== null) {
        const kind = this.pendingPushKind;
        this.pendingPushKind = null;
        this.emitPushEvent(kind);
      }
    }
  }

  dispatchToPage(message: BridgeResponse): void {
    const json = JSON.stringify(message);
    this.controller.runJavaScript('window.__dshNativeDispatch && window.__dshNativeDispatch(' + json + ');');
  }

  /** 推送到达 → 向页面发 push.event（payload 闭集 {kind}）。 */
  emitPushEvent(kind: string): void {
    const message = this.dispatcher.pushEventMessage(kind);
    if (message !== null) {
      this.dispatchToPage(message);
    }
  }

  /** 冷启动点按：页面尚未握手时暂存 kind，握手应答后再发。 */
  queuePushEvent(kind: string): void {
    if (this.pageReady) {
      this.emitPushEvent(kind);
      return;
    }
    this.pendingPushKind = kind;
  }

  /** 网络状态变化 → 向页面发 network.state（payload 闭集 {type}）。 */
  emitNetworkState(type: string): void {
    if (type !== BridgeNetworkTypes.WIFI && type !== BridgeNetworkTypes.CELLULAR && type !== BridgeNetworkTypes.OFFLINE) {
      return;
    }
    const payload: Record<string, Object> = { 'type': type };
    const message: BridgeResponse = { 'event': BridgeContract.EVENT_NETWORK, 'payload': payload };
    this.dispatchToPage(message);
  }
}

/**
 * 薄壳主页：Web 组件（ArkWeb=系统自带 Chromium 系内核）容器加载远程 DSH web UI（中继 /bridge/ 手机页），
 * javaScriptProxy/runJavaScript 桥、onPermissionRequest 相机授予、深链配对。
 * UI 单源在宿主，壳不打包 UI 资产；推送走 Push Kit 原生通道（M6 接线）。
 */
@Entry
@Component
struct Index {
  @StorageLink('dshStartUrl') startUrl: string = ShellConfig.DEFAULT_RELAY_URL;
  @StorageLink('dshRelayUrl') relayUrl: string = ShellConfig.DEFAULT_RELAY_URL;
  @StorageLink('dshDirectUrl') directUrl: string = '';
  @StorageLink('dshBiometricIdleLockSeconds') idleLockSeconds: number = ShellConfig.DEFAULT_BIOMETRIC_IDLE_LOCK_SECONDS;
  @StorageLink('dshPushKind') @Watch('onPushKind') pushKind: string = '';
  private controller: webview.WebviewController = new webview.WebviewController();
  private config: ShellConfig = new ShellConfig(this.relayUrl, this.directUrl);
  private pushProvider: PushKitProvider = new PushKitProvider();
  private dispatcher: BridgeDispatcher =
    new BridgeDispatcher(new PortRegistry(new DefaultAppPort('0.1.0', 'public', this.idleLockSeconds),
      this.pushProvider, null, new BiometricPortImpl()));
  private networkMonitor: NetworkMonitor = new NetworkMonitor((type: string): void => {
    this.proxy.emitNetworkState(type);
  });
  private proxy: NativeBridgeProxy = new NativeBridgeProxy(this.controller, this.dispatcher, this.config,
    (): string => this.networkMonitor.current);

  aboutToAppear(): void {
    this.pushProvider.setListener((kind: string): void => {
      this.proxy.emitPushEvent(kind);
    });
    this.networkMonitor.start();
  }

  aboutToDisappear(): void {
    this.networkMonitor.stop();
  }

  onPushKind(): void {
    if (this.pushKind.length > 0) {
      this.proxy.queuePushEvent(this.pushKind);
      AppStorage.setOrCreate('dshPushKind', '');
    }
  }

  build() {
    Column() {
      Web({ src: this.startUrl, controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .javaScriptOnDocumentStart([
          { script: BRIDGE_JS, scriptRules: ['*'] }
        ])
        .javaScriptProxy({
          object: this.proxy,
          name: BridgeContract.NATIVE_OBJECT_NAME,
          methodList: ['postMessage'],
          controller: this.controller
        })
        .onLoadIntercept((event) => {
          // 只放行配置内 origin（中继/直连）；隧道资产与中继同源，不引入第二 origin。
          return !this.config.isAllowedOrigin(event.data.getRequestUrl());
        })
        .onPermissionRequest((event) => {
          this.handlePermissionRequest(event);
        })
        .width('100%')
        .height('100%')
    }
    .width('100%')
    .height('100%')
  }

  private handlePermissionRequest(event: OnPermissionRequestEvent): void {
    const resources: Array<string> = event.request.getAccessibleResource();
    // 页内扫码需要相机：先向用户申请 user_grant 权限，再授予 Web 资源。
    if (resources.includes('ohos.permission.CAMERA')) {
      const context = getContext(this) as common.UIAbilityContext;
      const atManager = abilityAccessCtrl.createAtManager();
      const permissions: Permissions[] = ['ohos.permission.CAMERA'];
      atManager.requestPermissionsFromUser(context, permissions).then((result) => {
        if (result.authResults.length > 0 && result.authResults[0] === 0) {
          event.request.grant(resources);
        } else {
          event.request.deny();
        }
      }).catch(() => {
        event.request.deny();
      });
    } else {
      event.request.deny();
    }
  }
}
