import { connection } from '@kit.NetworkKit';
import { BusinessError } from '@kit.BasicServicesKit';

/**
 * 壳原生网络检测（设计 ADR-P1-5 唯一 owner）：connection API 分类 wifi/cellular/offline，
 * 变化时经 onChange 发 network.state；页面适配层缓冲最近值，订阅即回放。
 * 回调行为待真机实测（设计证据局限节）。
 */
export class NetworkMonitor {
  current: string = 'wifi';
  private readonly netConnection: connection.NetConnection = connection.createNetConnection();
  private readonly onChange: (type: string) => void;

  constructor(onChange: (type: string) => void) {
    this.onChange = onChange;
  }

  start(): void {
    this.netConnection.on('netCapabilitiesChange', (info) => {
      const bearerTypes = info.netCap ? info.netCap.bearerTypes : [];
      let next = 'offline';
      if (bearerTypes.includes(connection.NetBearType.BEARER_WIFI)) {
        next = 'wifi';
      } else if (bearerTypes.includes(connection.NetBearType.BEARER_CELLULAR)) {
        next = 'cellular';
      }
      this.publish(next);
    });
    this.netConnection.on('netLost', () => {
      this.publish('offline');
    });
    this.netConnection.register((error: BusinessError) => {
      if (error) {
        return;
      }
      connection.getDefaultNet().then((handle: connection.NetHandle) => {
        connection.getNetCapabilities(handle).then((caps: connection.NetCapabilities) => {
          let next = 'offline';
          if (caps.bearerTypes.includes(connection.NetBearType.BEARER_WIFI)) {
            next = 'wifi';
          } else if (caps.bearerTypes.includes(connection.NetBearType.BEARER_CELLULAR)) {
            next = 'cellular';
          }
          this.publish(next);
        }).catch(() => {
          this.publish('offline');
        });
      }).catch(() => {
        this.publish('offline');
      });
    });
  }

  stop(): void {
    this.netConnection.unregister(() => {});
  }

  private publish(next: string): void {
    if (next === this.current) {
      return;
    }
    this.current = next;
    this.onChange(next);
  }
}
