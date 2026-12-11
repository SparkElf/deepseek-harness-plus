import UIKit
import WebKit

/// 薄壳主控制器：WKWebView 容器加载远程 DSH web UI（中继 /bridge/ 手机页），
/// WKScriptMessageHandler 桥、相机系统权限（页内扫码，iOS 14.3+ WKWebView getUserMedia）、深链配对。
/// UI 单源在宿主，壳不打包 UI 资产；壳内 WKWebView 无 Web Push，推送走 APNs 原生通道（M6 接线）。
final class ShellViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private let config = ShellConfig.load()
    private let dispatcher: BridgeDispatcher
    let apnsProvider = ApnsPushProvider()
    private let networkMonitor = NetworkMonitor()
    private var pendingPushKind: String?
    private var pageReady = false
    private var webView: WKWebView!

    init() {
        let shellVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.1.0"
        let edition = Bundle.main.object(forInfoDictionaryKey: "DSHEdition") as? String ?? "public"
        dispatcher = BridgeDispatcher(registry: PortRegistry(
            appPort: DefaultAppPort(shellVersion: shellVersion, edition: edition, biometricIdleLockSeconds: config.biometricIdleLockSeconds),
            pushProvider: apnsProvider,
            biometricPort: BiometricPortImpl(),
        ))
        super.init(nibName: nil, bundle: nil)
        apnsProvider.setListener { [weak self] kind in
            self?.emitPushEvent(kind: kind)
        }
        networkMonitor.onChange = { [weak self] type in
            DispatchQueue.main.async { self?.emitNetworkState(type: type) }
        }
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used by the shell")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let controller = WKUserContentController()
        controller.add(self, name: BridgeContract.nativeChannelName)
        // 页面世界适配层：定义 window.dshNative，与 Android page.js 同握手（app.getInfo id=0 + 版本精确相等）。
        if let scriptURL = Bundle.main.url(forResource: "bridge", withExtension: "js"),
           let source = try? String(contentsOf: scriptURL, encoding: .utf8) {
            controller.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        let configuration = WKWebViewConfiguration()
        configuration.userContentController = controller
        webView = WKWebView(frame: view.bounds, configuration: configuration)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        view.addSubview(webView)
        networkMonitor.start()
        loadStartOrDeepLink(nil)
    }

    /// 深链 dshplus://pair?ticket=…（AppDelegate 转发）。
    func handleDeepLink(_ url: URL) {
        loadStartOrDeepLink(url)
    }

    private func loadStartOrDeepLink(_ deepLink: URL?) {
        var target = config.startUrl
        if let deepLink, deepLink.scheme == "dshplus", deepLink.host == "pair",
           let components = URLComponents(url: deepLink, resolvingAgainstBaseURL: false),
           let ticket = components.queryItems?.first(where: { $0.name == "ticket" })?.value, !ticket.isEmpty {
            let pairing = ShellConfig.pairingUrl(relayBaseUrl: config.relayBaseUrl, ticket: ticket)
            // 完整 URL 形态的票据只允许配置内 origin，深链不引入任意 URL 加载面。
            if config.isAllowedOrigin(URL(string: pairing)) { target = pairing }
        }
        if let url = URL(string: target) {
            webView.load(URLRequest(url: url))
        }
    }

    // MARK: WKScriptMessageHandler

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              config.isAllowedOrigin(message.frameInfo.request.url),
              let request = message.body as? [String: Any] else { return }
        dispatcher.handle(request) { [weak self] response in
            self?.dispatchToPage(response)
        }
        // 握手应答后回放当前网络状态与暂存的点按 kind：页面订阅晚于首帧也不丢。
        if request["method"] as? String == BridgeContract.Methods.appGetInfo {
            pageReady = true
            emitNetworkState(type: networkMonitor.current)
            if let kind = pendingPushKind {
                pendingPushKind = nil
                emitPushEvent(kind: kind)
            }
        }
    }

    /// 原生→JS：响应/事件经页面适配层 __dshNativeDispatch 分发。
    private func dispatchToPage(_ message: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: message),
              let json = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.__dshNativeDispatch && window.__dshNativeDispatch(\(json));", completionHandler: nil)
    }

    /// 推送到达 → 向页面发 push.event（payload 闭集 {kind}）。
    func emitPushEvent(kind: String) {
        guard let message = dispatcher.pushEventMessage(kind: kind) else { return }
        dispatchToPage(message)
    }

    /// 冷启动点按：页面尚未握手时暂存 kind，握手应答后再发。
    func queuePushEvent(kind: String) {
        if !pageReady {
            pendingPushKind = kind
            return
        }
        emitPushEvent(kind: kind)
    }

    /// 网络状态变化 → 向页面发 network.state（payload 闭集 {type}）。
    func emitNetworkState(type: String) {
        guard type == BridgeContract.NetworkTypes.wifi || type == BridgeContract.NetworkTypes.cellular || type == BridgeContract.NetworkTypes.offline else { return }
        dispatchToPage(["event": BridgeContract.eventNetwork, "payload": ["type": type]])
    }

    // MARK: WKNavigationDelegate

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // 只放行配置内 origin（中继/直连）；隧道资产与中继同源，不引入第二 origin。
        if config.isAllowedOrigin(navigationAction.request.url) {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
        }
    }
}
