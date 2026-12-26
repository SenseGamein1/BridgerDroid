package io.bridgerdroid.app.service

import io.bridgerdroid.app.core.DiagnosticsLog
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class FeatureModuleInfo(
    val key: String,
    val title: String,
    val summary: String,
    val availableNow: Boolean,
    val enabled: Boolean
)

/**
 * Strict lazy-loaded module registry.
 * Disabled modules allocate zero threads, zero ContentObservers, and zero codecs.
 */
class ModuleManager(
    private val onToggleChanged: (key: String, enabled: Boolean) -> Unit = { _, _ -> }
) {
    private val _states = MutableStateFlow(
        linkedMapOf(
            "clipboard" to true,
            "otp_bridge" to true,
            "gallery" to true,
            "notifications" to true,
            "calls_sms" to true,
            "pc_dock" to true,
            "peripherals" to true,
            "mic_only" to true,
            "audio_relay" to true,
            "virtual_camera" to true,
            "termux_hooks" to false,
            "screen_mirror" to true
        )
    )
    val states: StateFlow<Map<String, Boolean>> = _states.asStateFlow()

    fun setModuleEnabled(key: String, enabled: Boolean) {
        val next = LinkedHashMap(_states.value)
        next[key] = enabled
        _states.value = next
        onToggleChanged(key, enabled)
        DiagnosticsLog.info("Modules", "Module '$key' -> ${if (enabled) "enabled" else "disabled (unloaded)"}")
    }

    fun isEnabled(key: String): Boolean = _states.value[key] == true

    fun descriptors(statesMap: Map<String, Boolean>): List<FeatureModuleInfo> = listOf(
        FeatureModuleInfo(
            key = "clipboard",
            title = "Clipboard & History Sync",
            summary = "Two-way PC ↔ Phone clipboard sync with searchable history, pinning & 60s sensitive auto-purge.",
            availableNow = true,
            enabled = statesMap["clipboard"] == true
        ),
        FeatureModuleInfo(
            key = "otp_bridge",
            title = "OTP Auto-Detect & PC Auto-Type",
            summary = "Detects SMS & app OTPs locally, copies to Windows clipboard & types via Ctrl+Shift+V.",
            availableNow = true,
            enabled = statesMap["otp_bridge"] == true
        ),
        FeatureModuleInfo(
            key = "notifications",
            title = "ALL Notifications (incl. Android System)",
            summary = "Mirrors every app AND Android/One UI system notification to Windows Toasts with Quick Reply & synced dismissal.",
            availableNow = true,
            enabled = statesMap["notifications"] == true
        ),
        FeatureModuleInfo(
            key = "gallery",
            title = "Native Phone Gallery & File Drop",
            summary = "Browse MediaStore photos/videos from Desktop, drag into Windows apps & send instant screenshots (<1s).",
            availableNow = true,
            enabled = statesMap["gallery"] == true
        ),
        FeatureModuleInfo(
            key = "calls_sms",
            title = "Calls, SMS, Telemetry & Find Phone",
            summary = "Incoming call banners, SMTC auto-pause PC media, SMS sync, battery alerts & ring on Silent mode.",
            availableNow = true,
            enabled = statesMap["calls_sms"] == true
        ),
        FeatureModuleInfo(
            key = "pc_dock",
            title = "Custom PC Dock & Per-App Audio Mixer",
            summary = "Macro Deck tiles, Desk Stand mode, context-aware switching & live Chrome/Spotify volume sliders.",
            availableNow = true,
            enabled = statesMap["pc_dock"] == true
        ),
        FeatureModuleInfo(
            key = "peripherals",
            title = "Trackpad, Keyboard & Power Remote",
            summary = "Multi-touch PC trackpad, scroll, keyboard typing, presentation remote & Lock/Sleep/Monitor Off.",
            availableNow = true,
            enabled = statesMap["peripherals"] == true
        ),
        FeatureModuleInfo(
            key = "mic_only",
            title = "Mic-Only Stream (Phone → PC)",
            summary = "Pure mono PCM16 microphone with RNNoise AI noise suppression & zero camera.",
            availableNow = true,
            enabled = statesMap["mic_only"] == true
        ),
        FeatureModuleInfo(
            key = "audio_relay",
            title = "PC Audio → Phone (AudioRelay)",
            summary = "Stream PC system audio over USB/LAN to your phone headphones with buffer & volume control.",
            availableNow = true,
            enabled = statesMap["audio_relay"] == true
        ),
        FeatureModuleInfo(
            key = "virtual_camera",
            title = "Phone Virtual Webcam",
            summary = "Stream Front or Rear Camera2 frames to Windows 11 Virtual Camera (BridgerDroid Camera).",
            availableNow = true,
            enabled = statesMap["virtual_camera"] == true
        ),
        FeatureModuleInfo(
            key = "termux_hooks",
            title = "Two-Way Termux Hooks",
            summary = "Trigger Termux scripts from PC Dock tiles and post alerts/clipboard from local curl endpoint.",
            availableNow = true,
            enabled = statesMap["termux_hooks"] == true
        ),
        FeatureModuleInfo(
            key = "screen_mirror",
            title = "Hardware Screen Mirroring (H.264)",
            summary = "Low-latency MediaProjection H.264 mirroring with Ultra-Light 540p, Screen-Off AMOLED curtain & audio.",
            availableNow = true,
            enabled = statesMap["screen_mirror"] == true
        )
    )
}
