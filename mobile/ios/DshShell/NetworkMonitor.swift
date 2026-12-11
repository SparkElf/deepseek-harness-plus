import Foundation
import Network

/// 壳原生网络检测（设计 ADR-P1-5 唯一 owner）：NWPathMonitor 分类 wifi/cellular/offline，
/// 变化时经 onChange 发 network.state；页面适配层缓冲最近值，订阅即回放。
final class NetworkMonitor {
    private let monitor = NWPathMonitor()
    private let queue = DispatchQueue(label: "dsh-shell-network")
    private(set) var current: String = "wifi"
    var onChange: ((String) -> Void)?

    func start() {
        monitor.pathUpdateHandler = [weak self] path in
            guard let self else { return }
            let next: String
            if path.status != .satisfied {
                next = "offline"
            } else if path.usesInterfaceType(.wifi) {
                next = "wifi"
            } else if path.usesInterfaceType(.cellular) {
                next = "cellular"
            } else {
                next = "offline"
            }
            if next != self.current {
                self.current = next
                self.onChange?(next)
            }
        }
        monitor.start(queue: queue)
    }

    func stop() {
        monitor.cancel()
    }
}
