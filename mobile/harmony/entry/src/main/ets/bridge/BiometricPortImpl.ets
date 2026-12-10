import { userAuth } from '@kit.UserAuthenticationKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { BiometricPort } from './NativePorts';

/**
 * 公开构建生物锁端口：userAuth FACE/FINGERPRINT 按设备能力（设计 §5.1）。
 * 认证强度 ATL3；用户取消映射 denied，其余失败 internal。
 * 平台 API 行为待真机实测（设计证据局限节），错误码映射以实测为准修订。
 */
export class BiometricPortImpl implements BiometricPort {
  private preferredType(): userAuth.UserAuthType | null {
    const types: userAuth.UserAuthType[] = [userAuth.UserAuthType.FACE, userAuth.UserAuthType.FINGERPRINT];
    for (const authType of types) {
      try {
        userAuth.getAvailableStatus(authType, userAuth.AuthTrustLevel.ATL3);
        return authType;
      } catch (error) {
        // 该认证类型不可用/未录入：尝试下一种。
      }
    }
    return null;
  }

  status(): Record<string, Object> {
    const available = this.preferredType() !== null;
    const result: Record<string, Object> = { 'available': available, 'enrolled': available };
    return result;
  }

  unlock(reason: string, onResult: (unlocked: boolean, denied: boolean, error: string | null) => void): void {
    const authType = this.preferredType();
    if (authType === null) {
      onResult(false, false, 'biometric unavailable');
      return;
    }
    const challenge = cryptoFramework.createRandom().generateRandomSync(16).data;
    userAuth.auth(challenge, authType, userAuth.AuthTrustLevel.ATL3).then(() => {
      onResult(true, false, null);
    }).catch((error: BusinessError) => {
      // 用户取消/切换认证方式的错误码待真机核对；其余失败按 internal 上报。
      const denied = error.code === 12700002 || error.code === 12700003;
      onResult(false, denied, error.message);
    });
  }
}
