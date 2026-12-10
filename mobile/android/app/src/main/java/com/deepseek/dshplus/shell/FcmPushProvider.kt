package com.deepseek.dshplus.shell

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * FCM 推送 provider（海外/带 GMS 设备）。国内无 GMS 设备与警官华为/荣耀定向
 * 走 Push Kit：鸿蒙壳内置 pushService 实现，安卓 HMS 实现经警官 overlay 注入
 * mobile/android/police/（见 police/README.md），公开骨架不携带 HMS SDK。
 * 未配置 google-services.json 时 fetchToken 如实失败，push.register 返回 internal，
 * 页面跳过注册——无推送通道设备降级为前台 WS 实时通知（设计决策 D）。
 */
class FcmPushProvider(private val context: Context) : PushProvider {

    override val platform: String = "fcm"

    override fun fetchToken(onResult: (Result<String>) -> Unit) {
        if (FirebaseApp.getApps(context).isEmpty()) {
            onResult(Result.failure(IllegalStateException("FCM not configured: google-services.json missing")))
            return
        }
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            if (task.isSuccessful) onResult(Result.success(task.result))
            else onResult(Result.failure(task.exception ?: IllegalStateException("FCM token request failed")))
        }
    }

    override fun setListener(listener: (String) -> Unit) {
        holder.listener = listener
    }

    companion object {
        /**
         * OS 实例化 FirebaseMessagingService，无 DI 通道；进程内回调持有者是
         * 平台约束下的唯一接线位（provider 注册监听，service 投递）。
         */
        internal val holder = Holder()

        internal class Holder {
            var listener: ((String) -> Unit)? = null
        }
    }
}

/**
 * FCM 到达入口：payload 只携带闭集 kind（零会话内容）。前台直接发 push.event
 * 给页面；通知栏点按经 intent extra 把 kind 带回 MainActivity 再发事件。
 * 通知文案由中继按种类级文案下发（notification 字段），本服务不构造会话内容。
 */
class DshFirebaseMessagingService : FirebaseMessagingService() {

    override fun onMessageReceived(message: RemoteMessage) {
        val kind = message.data["kind"] ?: return
        if (kind !in BridgeContract.PushKinds.ALL) return
        FcmPushProvider.holder.listener?.invoke(kind)
        showNotification(kind, message.notification?.title, message.notification?.body)
    }

    override fun onNewToken(token: String) {
        // token 轮换由下一次页面加载的 push.register 重新注册，不另开上报通道。
    }

    private fun showNotification(kind: String, title: String?, body: String?) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, "DSH Plus", NotificationManager.IMPORTANCE_HIGH))
        }
        val intent = Intent(this, MainActivity::class.java).putExtra(EXTRA_PUSH_KIND, kind)
        val pending = PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title ?: "DSH Plus")
            .setContentText(body)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        manager.notify(kind.hashCode(), notification)
    }

    companion object {
        const val CHANNEL_ID = "dsh-plus-push"
        const val EXTRA_PUSH_KIND = "dshPushKind"
    }
}
