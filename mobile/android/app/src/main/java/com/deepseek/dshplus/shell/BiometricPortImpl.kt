package com.deepseek.dshplus.shell

import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import org.json.JSONObject

/**
 * 公开构建生物锁端口：仅 BIOMETRIC_STRONG（Class 3），弱生物识别不接受（设计风险 7）。
 * status 同步查询硬件/录入状态；unlock 经 BiometricPrompt 异步完成，
 * 用户取消/拒绝以 [BiometricDeniedException] 收敛为契约 denied，其余失败为 internal。
 */
class BiometricPortImpl(
    private val activity: FragmentActivity,
    /** false when the shell's biometric lock is disabled (default); the page then never engages the lock. */
    private val enabled: Boolean = true,
) : BiometricPort {

    override fun status(): JSONObject {
        if (!enabled) return JSONObject().put("available", false).put("enrolled", false)
        val can = BiometricManager.from(activity).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
        val available = can != BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE &&
            can != BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE &&
            can != BiometricManager.BIOMETRIC_ERROR_UNSUPPORTED
        return JSONObject()
            .put("available", available)
            .put("enrolled", can == BiometricManager.BIOMETRIC_SUCCESS)
    }

    override fun unlock(reason: String, onResult: (Result<JSONObject>) -> Unit) {
        if (!enabled) { onResult(Result.success(JSONObject().put("unlocked", true))); return }
        val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                onResult(Result.success(JSONObject().put("unlocked", true)))
            }

            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                val denied = errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                    errorCode == BiometricPrompt.ERROR_USER_CANCELED ||
                    errorCode == BiometricPrompt.ERROR_CANCELED
                val failure = if (denied) BiometricDeniedException(errString.toString()) else RuntimeException(errString.toString())
                onResult(Result.failure(failure))
            }

            override fun onAuthenticationFailed() {
                // 单次比对不中不终止提示；系统持续询问直到成功或用户取消。
            }
        })
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle(reason)
            .setNegativeButtonText(activity.getText(android.R.string.cancel))
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
            .build()
        prompt.authenticate(info)
    }
}
