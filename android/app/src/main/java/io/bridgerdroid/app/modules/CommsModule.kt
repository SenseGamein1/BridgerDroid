package io.bridgerdroid.app.modules

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import androidx.core.app.NotificationCompat
import io.bridgerdroid.app.R
import io.bridgerdroid.app.proto.NotificationEvent
import io.bridgerdroid.app.proto.NotificationOp
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.app.WallpaperManager
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.Telephony
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.proto.CallAction
import io.bridgerdroid.app.proto.CallCommand
import io.bridgerdroid.app.proto.CallEvent
import io.bridgerdroid.app.proto.CallStatus
import io.bridgerdroid.app.proto.FindDeviceCommand
import io.bridgerdroid.app.proto.MediaAction
import io.bridgerdroid.app.proto.MediaCommand
import io.bridgerdroid.app.proto.MediaState
import io.bridgerdroid.app.proto.RingerMode
import io.bridgerdroid.app.proto.SmsMessageItem
import io.bridgerdroid.app.proto.SmsSendRequest
import io.bridgerdroid.app.proto.SmsSyncRequest
import io.bridgerdroid.app.proto.SmsThreadList
import io.bridgerdroid.app.proto.TelemetrySnapshot
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class PcMediaInfo(
    val isPlaying: Boolean = false,
    val title: String = "",
    val artist: String = "",
    val sourceApp: String = ""
)

class CommsModule(
    private val context: Context,
    private val session: SessionClient
) {
    private var inboundJob: Job? = null
    private var telemetryJob: Job? = null
    private var activeRingtone: Ringtone? = null
    private var prevAlarmVol: Int = -1
    private var phoneStateReceiver: BroadcastReceiver? = null
    private var lastIncomingNumber: String = ""
    @Volatile private var lastDisconnectedAtMs: Long = 0L

    private val _pcMedia = MutableStateFlow(PcMediaInfo())
    val pcMedia: StateFlow<PcMediaInfo> = _pcMedia.asStateFlow()

    private val _pcCpuRam = MutableStateFlow(0f to 0f)
    val pcCpuRam: StateFlow<Pair<Float, Float>> = _pcCpuRam.asStateFlow()

    fun start(scope: CoroutineScope) {
        if (inboundJob != null) return

        inboundJob = scope.launch(Dispatchers.IO) {
            session.inbound.collectLatest { env ->
                when {
                    env.hasNotificationAction() -> {
                        BridgeNotificationListener.instance?.handleActionFromPc(env.notificationAction)
                    }
                    env.hasNotificationEvent() -> {
                        handleReverseNotification(env.notificationEvent)
                    }
                    env.hasDndSync() -> {
                        applyDnd(env.dndSync.enabled)
                    }
                    env.hasSmsSyncReq() -> sendSmsList(scope, env.smsSyncReq)
                    env.hasSmsSend() -> sendSms(env.smsSend)
                    env.hasCallCommand() -> handleCallCommand(env.callCommand)
                    env.hasFindDevice() -> handleFindDevice(env.findDevice)
                    env.hasMediaState() -> {
                        val ms = env.mediaState
                        _pcMedia.value = PcMediaInfo(ms.isPlaying, ms.title, ms.artist, ms.sourceApp)
                    }
                    env.hasTelemetry() -> {
                        val t = env.telemetry
                        if (t.pcCpuPct > 0f || t.pcRamPct > 0f) {
                            _pcCpuRam.value = t.pcCpuPct to t.pcRamPct
                        }
                    }
                }
            }
        }

        // Send all active notifications ONLY on real reconnect (>15s offline), NEVER on brief USB<->LAN blips!
        scope.launch(Dispatchers.IO) {
            session.state
                .map { it.connected }
                .distinctUntilChanged()
                .collectLatest { isConnected ->
                    if (isConnected) {
                        val wasLongOffline = lastDisconnectedAtMs == 0L ||
                            (System.currentTimeMillis() - lastDisconnectedAtMs) > 15_000L
                        delay(700L)
                        if (wasLongOffline) {
                            BridgeNotificationListener.instance?.syncAllActiveNotifications(resetIcons = true, silentHydrate = true)
                        }
                        pushTelemetry(scope)
                    } else {
                        lastDisconnectedAtMs = System.currentTimeMillis()
                    }
                }
        }

        telemetryJob = scope.launch(Dispatchers.IO) {
            while (isActive) {
                delay(15_000L)
                if (session.state.value.connected) {
                    pushTelemetry(scope)
                }
            }
        }

        registerPhoneStateReceiver(scope)
        DiagnosticsLog.info("Comms", "CommsModule active (Notifications, Calls/SMS, Telemetry, Find)")
    }

    fun stop() {
        stopRinging()
        inboundJob?.cancel()
        inboundJob = null
        telemetryJob?.cancel()
        telemetryJob = null
        phoneStateReceiver?.let { runCatching { context.unregisterReceiver(it) } }
        phoneStateReceiver = null
    }

    fun sendMediaCommand(scope: CoroutineScope, action: MediaAction) {
        session.sendEnvelope(scope) {
            setMediaCommand(MediaCommand.newBuilder().setAction(action))
        }
    }

    fun ringSelfTest() {
        startRinging()
    }

    fun stopRinging() {
        runCatching {
            activeRingtone?.stop()
            activeRingtone = null
            if (prevAlarmVol >= 0) {
                val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                am.setStreamVolume(AudioManager.STREAM_ALARM, prevAlarmVol, 0)
                prevAlarmVol = -1
            }
        }
    }

    private fun handleFindDevice(cmd: FindDeviceCommand) {
        if (cmd.hasSetRinger()) {
            val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.isNotificationPolicyAccessGranted) {
                am.ringerMode = when (cmd.setRinger) {
                    RingerMode.RINGER_VIBRATE -> AudioManager.RINGER_MODE_VIBRATE
                    RingerMode.RINGER_SILENT -> AudioManager.RINGER_MODE_SILENT
                    else -> AudioManager.RINGER_MODE_NORMAL
                }
            }
        }
        if (cmd.ringStart) startRinging() else stopRinging()
    }

    private fun startRinging() {
        runCatching {
            stopRinging()
            val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            prevAlarmVol = am.getStreamVolume(AudioManager.STREAM_ALARM)
            val max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM)
            am.setStreamVolume(AudioManager.STREAM_ALARM, max, 0)
            val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            activeRingtone = RingtoneManager.getRingtone(context, uri)?.apply {
                audioAttributes = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
                play()
            }
            DiagnosticsLog.info("FindPhone", "Ringing device at max alarm volume")
        }.onFailure { err ->
            DiagnosticsLog.warn("FindPhone", "Ring failed: ${err.message}")
        }
    }

    private fun applyDnd(enabled: Boolean) {
        runCatching {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.isNotificationPolicyAccessGranted) {
                nm.setInterruptionFilter(
                    if (enabled) NotificationManager.INTERRUPTION_FILTER_PRIORITY
                    else NotificationManager.INTERRUPTION_FILTER_ALL
                )
            }
        }
    }

    private fun pushTelemetry(scope: CoroutineScope) {
        val bm = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val pct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY).coerceIn(0, 100)
        val charging = bm.isCharging
        val stat = StatFs(Environment.getDataDirectory().path)
        val freeBytes = stat.availableBytes
        val totalBytes = stat.totalBytes

        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val ringer = when (am.ringerMode) {
            AudioManager.RINGER_MODE_VIBRATE -> RingerMode.RINGER_VIBRATE
            AudioManager.RINGER_MODE_SILENT -> RingerMode.RINGER_SILENT
            else -> RingerMode.RINGER_NORMAL
        }
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        @Suppress("DEPRECATION")
        val rssi = runCatching { wifi?.connectionInfo?.rssi ?: 0 }.getOrDefault(0)
        val battIntent = runCatching {
            context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        }.getOrNull()
        val tempC = (battIntent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0) / 10f
        val wallpaperHex = extractWallpaperSeedHex()

        session.sendEnvelope(scope) {
            setTelemetry(
                TelemetrySnapshot.newBuilder()
                    .setBatteryPct(pct)
                    .setIsCharging(charging)
                    .setWifiRssiDbm(rssi)
                    .setStorageFreeBytes(freeBytes)
                    .setStorageTotalBytes(totalBytes)
                    .setRingerMode(ringer)
                    .setWallpaperSeedHex(wallpaperHex)
                    .setBatteryTempC(tempC)
            )
        }
    }

    private fun extractWallpaperSeedHex(): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O_MR1) return ""
        return runCatching {
            val wm = WallpaperManager.getInstance(context)
            val colors = wm.getWallpaperColors(WallpaperManager.FLAG_SYSTEM) ?: return@runCatching ""
            val primary = colors.primaryColor.toArgb()
            String.format("#%06X", primary and 0xFFFFFF)
        }.getOrDefault("")
    }

    private fun sendSmsList(scope: CoroutineScope, req: SmsSyncRequest) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            DiagnosticsLog.warn("SMS", "READ_SMS permission not granted; enable in Health tab")
            return
        }
        val builder = SmsThreadList.newBuilder()
        val limit = if (req.limit <= 0) 40 else req.limit.coerceAtMost(100)
        runCatching {
            val proj = arrayOf(
                Telephony.Sms._ID,
                Telephony.Sms.THREAD_ID,
                Telephony.Sms.ADDRESS,
                Telephony.Sms.BODY,
                Telephony.Sms.DATE,
                Telephony.Sms.TYPE,
                Telephony.Sms.READ
            )
            context.contentResolver.query(
                Telephony.Sms.CONTENT_URI,
                proj,
                null,
                null,
                "${Telephony.Sms.DATE} DESC"
            )?.use { c ->
                var count = 0
                while (c.moveToNext() && count < limit) {
                    val addr = c.getString(2).orEmpty()
                    builder.addMessages(
                        SmsMessageItem.newBuilder()
                            .setId(c.getLong(0))
                            .setThreadId(c.getLong(1))
                            .setAddress(addr)
                            .setContactName(addr)
                            .setBody(c.getString(3).orEmpty())
                            .setTimestampMs(c.getLong(4))
                            .setIsOutgoing(c.getInt(5) == Telephony.Sms.MESSAGE_TYPE_SENT)
                            .setIsRead(c.getInt(6) == 1)
                    )
                    count++
                }
            }
        }
        session.sendEnvelope(scope) { setSmsThreads(builder) }
    }

    private fun sendSms(req: SmsSendRequest) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            DiagnosticsLog.warn("SMS", "SEND_SMS permission not granted")
            return
        }
        runCatching {
            val sms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                context.getSystemService(SmsManager::class.java)
            } else {
                @Suppress("DEPRECATION")
                SmsManager.getDefault()
            }
            sms.sendTextMessage(req.address, null, req.body, null, null)
            DiagnosticsLog.info("SMS", "Sent SMS to ${req.address}")
        }.onFailure { err ->
            DiagnosticsLog.warn("SMS", "SMS send failed: ${err.message}")
        }
    }

    @SuppressLint("MissingPermission")
    private fun handleCallCommand(cmd: CallCommand) {
        val telecom = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager ?: return
        runCatching {
            when (cmd.action) {
                CallAction.CALL_ACCEPT -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                        ContextCompat.checkSelfPermission(context, Manifest.permission.ANSWER_PHONE_CALLS)
                        == PackageManager.PERMISSION_GRANTED
                    ) {
                        @Suppress("DEPRECATION")
                        telecom.acceptRingingCall()
                    }
                }
                CallAction.CALL_REJECT, CallAction.CALL_HANGUP -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
                        ContextCompat.checkSelfPermission(context, Manifest.permission.ANSWER_PHONE_CALLS)
                        == PackageManager.PERMISSION_GRANTED
                    ) {
                        @Suppress("DEPRECATION")
                        telecom.endCall()
                    }
                }
                CallAction.CALL_QUICK_SMS -> {
                    val target = lastIncomingNumber
                    if (target.isNotBlank() && cmd.quickSmsText.isNotBlank()) {
                        sendSms(
                            SmsSendRequest.newBuilder()
                                .setAddress(target)
                                .setBody(cmd.quickSmsText)
                                .build()
                        )
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
                        ContextCompat.checkSelfPermission(context, Manifest.permission.ANSWER_PHONE_CALLS)
                        == PackageManager.PERMISSION_GRANTED
                    ) {
                        @Suppress("DEPRECATION")
                        telecom.endCall()
                    }
                }
                else -> {}
            }
        }
    }

    private fun handleReverseNotification(ev: NotificationEvent) {
        if (ev.op == NotificationOp.NOTIF_SYNC_ALL) {
            BridgeNotificationListener.instance?.syncAllActiveNotifications(resetIcons = true, silentHydrate = true)
            DiagnosticsLog.info("NotifListener", "Re-syncing active notifications silently to PC Hub")
            return
        }
        if (ev.op != NotificationOp.NOTIF_POSTED) return
        runCatching {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channelId = "bridgerdroid_pc_alerts"
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                nm.createNotificationChannel(
                    NotificationChannel(
                        channelId,
                        "PC Alerts & Reverse Notifications",
                        NotificationManager.IMPORTANCE_HIGH
                    ).apply {
                        description = "Alerts pushed from BridgerDroid Desktop"
                    }
                )
            }
            val notif = NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_stat_bridge)
                .setContentTitle(ev.title.ifBlank { "BridgerDroid PC" })
                .setContentText(ev.text)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .build()
            nm.notify((System.currentTimeMillis() and 0x7FFF_FFFF).toInt(), notif)
            DiagnosticsLog.info("Notif", "Displayed reverse PC alert '${ev.title}'")
        }.onFailure { DiagnosticsLog.warn("Notif", "Reverse alert failed: ${it.message}") }
    }

    private fun registerPhoneStateReceiver(scope: CoroutineScope) {
        val rx = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                if (intent?.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
                val stateStr = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
                @Suppress("DEPRECATION")
                val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER).orEmpty()
                if (number.isNotBlank()) lastIncomingNumber = number
                val status = when (stateStr) {
                    TelephonyManager.EXTRA_STATE_RINGING -> CallStatus.CALL_RINGING
                    TelephonyManager.EXTRA_STATE_OFFHOOK -> CallStatus.CALL_OFFHOOK
                    else -> CallStatus.CALL_IDLE
                }
                session.sendEnvelope(scope) {
                    setCallEvent(
                        CallEvent.newBuilder()
                            .setStatus(status)
                            .setPhoneNumber(number)
                            .setDisplayName(number.ifBlank { "Phone Call" })
                    )
                }
            }
        }
        phoneStateReceiver = rx
        runCatching {
            context.registerReceiver(rx, IntentFilter(TelephonyManager.ACTION_PHONE_STATE_CHANGED))
        }
    }
}
