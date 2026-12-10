import { webview } from '@kit.ArkWeb';
import { abilityAccessCtrl, common, Permissions } from '@kit.AbilityKit';
import { BridgeContract } from '../bridge/BridgeContract';
import { BridgeDispatcher, BridgeResponse } from '../bridge/BridgeDispatcher';
import { DefaultAppPort, PortRegistry } from '../bridge/NativePorts';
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

  constructor(controller: webview.WebviewController, dispatcher: BridgeDispatcher, config: ShellConfig) {
    this.controller = controller;
    this.dispatcher = dispatcher;
    this.config = config;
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
  private controller: webview.WebviewController = new webview.WebviewController();
  private config: ShellConfig = new ShellConfig(this.relayUrl, this.directUrl);
  private dispatcher: BridgeDispatcher =
    new BridgeDispatcher(new PortRegistry(new DefaultAppPort('0.1.0', 'public')));
  private proxy: NativeBridgeProxy = new NativeBridgeProxy(this.controller, this.dispatcher, this.config);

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
