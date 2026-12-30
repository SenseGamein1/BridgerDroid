package io.bridgerdroid.app.modules

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.WallpaperManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import android.provider.Settings
import androidx.core.app.NotificationCompat
import io.bridgerdroid.app.R
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.EditionCapabilities
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.proto.FindDeviceCommand
import io.bridgerdroid.app.proto.MediaAction
import io.bridgerdroid.app.proto.MediaCommand
import io.bridgerdroid.app.proto.NotificationEvent
import io.bridgerdroid.app.proto.NotificationOp
import io.bridgerdroid.app.proto.RingerMode
import io.bridgerdroid.app.proto.TelemetrySnapshot
import io.bridgerdroid.app.service.BridgeForegroundService
import io.bridgerdroid.app.ui.MainActivity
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
    private var activePlayer: MediaPlayer? = null
    private var ringAutoStopJob: Job? = null
    private var prevAlarmVol: Int = -1
    private var prevStreamType: Int = AudioManager.STREAM_ALARM
    private val mainHandler = Handler(Looper.getMainLooper())
    @Volatile private var lastDisconnectedAtMs: Long = 0L
    @Volatile private var lastRemoteInputWarnMs: Long = 0L

    private val _pcMedia = MutableStateFlow(PcMediaInfo())
    val pcMedia: StateFlow<PcMediaInfo> = _pcMedia.asStateFlow()

    private val _pcCpuRam = MutableStateFlow(0f to 0f)
    val pcCpuRam: StateFlow<Pair<Float, Float>> = _pcCpuRam.asStateFlow()

    private val _ringing = MutableStateFlow(false)
    val ringing: StateFlow<Boolean> = _ringing.asStateFlow()

    fun start(scope: CoroutineScope) {
        if (inboundJob != null) return

        inboundJob = scope.launch(Dispatchers.IO) {
            session.inbound.collect { env ->
                when {
                    env.hasNotificationAction() -> {
                        EditionCapabilities.handleNotificationAction(env.notificationAction)
                    }
                    env.hasNotificationEvent() -> {
                        handleReverseNotification(env.notificationEvent)
                    }
                    env.hasDndSync() -> {
                        applyDnd(env.dndSync.enabled)
                    }
                    env.hasSmsSyncReq() -> EditionCapabilities.sendSmsList(context, session, scope, env.smsSyncReq)
                    env.hasSmsSend() -> EditionCapabilities.sendSms(context, env.smsSend)
                    env.hasCallCommand() -> EditionCapabilities.handleCallCommand(context, env.callCommand)
                    env.hasFindDevice() -> handleFindDevice(scope, env.findDevice)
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
                    env.hasLinkNotice() && env.linkNotice.kind == "remote_input" -> {
                        runCatching {
                            val obj = org.json.JSONObject(env.linkNotice.body.ifBlank { "{}" })
                            val kind = obj.optString("kind", "")
                            val x = obj.optDouble("x", 0.0).toFloat()
                            val y = obj.optDouble("y", 0.0).toFloat()
                            val x2 = obj.optDouble("x2", 0.0).toFloat()
                            val y2 = obj.optDouble("y2", 0.0).toFloat()
                            val text = obj.optString("text", "")
                            val keycode = obj.optInt("keycode", 0)
                            val ok = EditionCapabilities.injectRemoteInput(kind, x, y, x2, y2, text, keycode)
                            if (!ok) {
                                val now = System.currentTimeMillis()
                                if (now - lastRemoteInputWarnMs >= 10_000L) {
                                    lastRemoteInputWarnMs = now
                                    DiagnosticsLog.warn("Mirror", "Wireless input '$kind' ignored (enable Accessibility service in Full edition or connect USB ADB)")
                                }
                            }
                        }.onFailure { err ->
                            DiagnosticsLog.warn("Mirror", "Invalid remote_input payload: ${err.message}")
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
                            EditionCapabilities.syncActiveNotifications(resetIcons = true, silentHydrate = true)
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

        EditionCapabilities.registerPhoneStateReceiver(context, session, scope)
        DiagnosticsLog.info("Comms", "CommsModule active (Telemetry, Find/Ringer, DND, Media)")
    }

    fun stop() {
        stopRinging()
        inboundJob?.cancel()
        inboundJob = null
        telemetryJob?.cancel()
        telemetryJob = null
        EditionCapabilities.unregisterPhoneStateReceiver(context)
    }

    fun sendMediaCommand(scope: CoroutineScope, action: MediaAction) {
        session.sendEnvelope(scope) {
            setMediaCommand(MediaCommand.newBuilder().setAction(action))
        }
    }

    fun ringSelfTest(scope: CoroutineScope? = null) {
        startRinging(scope)
    }

    fun stopRinging() {
        ringAutoStopJob?.cancel()
        ringAutoStopJob = null
        _ringing.value = false
        runCatching {
            activeRingtone?.stop()
            activeRingtone = null
        }
        runCatching {
            activePlayer?.stop()
            activePlayer?.release()
            activePlayer = null
        }
        runCatching {
            if (prevAlarmVol >= 0) {
                val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                am.setStreamVolume(prevStreamType, prevAlarmVol, 0)
                prevAlarmVol = -1
            }
        }
        runCatching {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(RING_NOTIF_ID)
        }
    }

    private fun handleFindDevice(scope: CoroutineScope, cmd: FindDeviceCommand) {
        if (cmd.hasSetRinger()) {
            val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val targetMode = when (cmd.setRinger) {
                RingerMode.RINGER_VIBRATE -> AudioManager.RINGER_MODE_VIBRATE
                RingerMode.RINGER_SILENT -> AudioManager.RINGER_MODE_SILENT
                else -> AudioManager.RINGER_MODE_NORMAL
            }
            val label = when (targetMode) {
                AudioManager.RINGER_MODE_VIBRATE -> "Vibrate"
                AudioManager.RINGER_MODE_SILENT -> "Silent"
                else -> "Normal"
            }
            val hasPolicy = nm.isNotificationPolicyAccessGranted
            val applied = runCatching {
                if (targetMode == AudioManager.RINGER_MODE_SILENT && !hasPolicy) {
                    throw SecurityException("Do Not Disturb policy access required for Silent mode")
                }
                am.ringerMode = targetMode
                am.ringerMode == targetMode
            }.onFailure { err ->
                DiagnosticsLog.warn("Ringer", "Could not switch to $label: ${err.message}")
                if (!hasPolicy) {
                    postLocalPolicyHint("Allow Do Not Disturb Access", "Tap to allow BridgerDroid to change Silent / DND mode.")
                }
            }.getOrDefault(false)
            if (applied) {
                DiagnosticsLog.info("Ringer", "Switched phone ringer mode -> $label")
            } else if (hasPolicy) {
                DiagnosticsLog.warn("Ringer", "Android OEM blocked ringer change to $label (current=${am.ringerMode})")
            }
            // Push hardware truth immediately so Desktop never snaps back or waits 15s!
            pushTelemetry(scope)
        }
        if (cmd.ringStart) startRinging(scope) else stopRinging()
    }

    private fun startRinging(scope: CoroutineScope?) {
        stopRinging()
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val streamType = if (am.getStreamMaxVolume(AudioManager.STREAM_ALARM) > 0) {
            AudioManager.STREAM_ALARM
        } else {
            AudioManager.STREAM_RING
        }
        prevStreamType = streamType
        prevAlarmVol = am.getStreamVolume(streamType)
        runCatching {
            val max = am.getStreamMaxVolume(streamType)
            am.setStreamVolume(streamType, max, 0)
        }.onFailure { err ->
            DiagnosticsLog.warn("FindPhone", "Could not maximize volume: ${err.message}")
        }

        val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        var started = false
        if (uri != null) {
            started = runCatching {
                val mp = MediaPlayer().apply {
                    setAudioAttributes(attrs)
                    setDataSource(context, uri)
                    isLooping = true
                    prepare()
                    start()
                }
                activePlayer = mp
                true
            }.onFailure { err ->
                DiagnosticsLog.warn("FindPhone", "MediaPlayer failed, trying Ringtone fallback: ${err.message}")
            }.getOrDefault(false)
        }
        if (!started && uri != null) {
            started = runCatching {
                val rt = RingtoneManager.getRingtone(context, uri) ?: return@runCatching false
                rt.audioAttributes = attrs
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    rt.isLooping = true
                }
                rt.play()
                activeRingtone = rt
                true
            }.onFailure { err ->
                DiagnosticsLog.warn("FindPhone", "Ringtone fallback failed: ${err.message}")
            }.getOrDefault(false)
        }

        if (!started) {
            DiagnosticsLog.warn("FindPhone", "No alarm/ringtone available to play")
            return
        }

        _ringing.value = true
        postRingingNotification()
        DiagnosticsLog.info("FindPhone", "Ringing device at max alarm volume (45s auto-stop)")

        ringAutoStopJob?.cancel()
        val jobScope = scope
        if (jobScope != null) {
            ringAutoStopJob = jobScope.launch(Dispatchers.IO) {
                delay(45_000L)
                stopRinging()
                DiagnosticsLog.info("FindPhone", "Auto-stopped ring after 45s")
            }
        } else {
            mainHandler.postDelayed({ if (_ringing.value) stopRinging() }, 45_000L)
        }
    }

    private fun postRingingNotification() {
        runCatching {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channelId = "bridgerdroid_pc_alerts"
            ensureAlertChannel(nm, channelId)
            val stopPi = PendingIntent.getService(
                context,
                401,
                Intent(context, BridgeForegroundService::class.java).setAction(BridgeForegroundService.ACTION_STOP_RINGING),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val openPi = PendingIntent.getActivity(
                context,
                402,
                Intent(context, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val notif = NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_stat_bridge)
                .setContentTitle("Finding Your Phone")
                .setContentText("Ringing from BridgerDroid PC — tap to stop")
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setOngoing(true)
                .setContentIntent(openPi)
                .addAction(0, "Stop Ringing", stopPi)
                .build()
            nm.notify(RING_NOTIF_ID, notif)
        }
    }

    private fun postLocalPolicyHint(title: String, body: String) {
        runCatching {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channelId = "bridgerdroid_pc_alerts"
            ensureAlertChannel(nm, channelId)
            val openSettings = PendingIntent.getActivity(
                context,
                403,
                Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val notif = NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_stat_bridge)
                .setContentTitle(title)
                .setContentText(body)
                .setAutoCancel(true)
                .setContentIntent(openSettings)
                .build()
            nm.notify(POLICY_NOTIF_ID, notif)
        }
    }

    private fun ensureAlertChannel(nm: NotificationManager, channelId: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(
                NotificationChannel(
                    channelId,
                    "PC Alerts & Find Phone",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "Alerts pushed from BridgerDroid Desktop and Find My Phone controls"
                }
            )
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
                DiagnosticsLog.info("DND", "Set phone Do Not Disturb -> ${if (enabled) "ON" else "OFF"}")
            } else {
                DiagnosticsLog.warn("DND", "Grant Do Not Disturb / Ringer Access in More -> Settings")
                postLocalPolicyHint("Allow Do Not Disturb Access", "Tap to allow BridgerDroid to sync Do Not Disturb.")
            }
        }.onFailure { err ->
            DiagnosticsLog.warn("DND", "Failed to toggle DND: ${err.message}")
        }
    }

    fun pushTelemetry(scope: CoroutineScope) {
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

    private fun handleReverseNotification(ev: NotificationEvent) {
        if (ev.op == NotificationOp.NOTIF_SYNC_ALL) {
            EditionCapabilities.syncActiveNotifications(resetIcons = true, silentHydrate = true)
            DiagnosticsLog.info("NotifListener", "Re-syncing active notifications silently to PC Hub")
            return
        }
        if (ev.op != NotificationOp.NOTIF_POSTED) return
        runCatching {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channelId = "bridgerdroid_pc_alerts"
            ensureAlertChannel(nm, channelId)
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

    companion object {
        private const val RING_NOTIF_ID = 2091
        private const val POLICY_NOTIF_ID = 2092
    }
}
