import UIKit
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    var window: UIWindow?
    private let shellViewController = ShellViewController()

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = shellViewController
        window.makeKeyAndVisible()
        self.window = window
        UNUserNotificationCenter.current().delegate = self
        if let url = launchOptions?[.url] as? URL {
            shellViewController.handleDeepLink(url)
        }
        // 冷启动点按：本地通知 userInfo 携带闭集 kind，进壳即发 push.event。
        if let notification = launchOptions?[.localNotification] as? UILocalNotification,
           let kind = notification.userInfo?["kind"] as? String {
            shellViewController.queuePushEvent(kind: kind)
        }
        return true
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        shellViewController.handleDeepLink(url)
        return true
    }

    // MARK: APNs 注册回传

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        shellViewController.apnsProvider.didRegister(deviceToken: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        shellViewController.apnsProvider.didFailToRegister(error: error)
    }

    // MARK: UNUserNotificationCenterDelegate

    /// 前台到达：展示横幅并把 kind 发给页面（前台 WS 通知与原生通知并行不悖）。
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        shellViewController.apnsProvider.didReceive(userInfo: notification.request.content.userInfo)
        completionHandler([.banner, .sound])
    }

    /// 点按：开壳 → 隧道取详情；kind 经 push.event 进页面。
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        shellViewController.apnsProvider.didReceive(userInfo: response.notification.request.content.userInfo)
        completionHandler()
    }
}
