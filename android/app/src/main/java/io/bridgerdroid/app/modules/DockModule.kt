package io.bridgerdroid.app.modules

import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.proto.AudioMixerCommand
import io.bridgerdroid.app.proto.AudioMixerState
import io.bridgerdroid.app.proto.DockTrigger
import io.bridgerdroid.app.proto.InputEvent
import io.bridgerdroid.app.proto.InputKind
import io.bridgerdroid.app.proto.PowerAction
import io.bridgerdroid.app.proto.PowerCommand
import io.bridgerdroid.app.proto.TabHandoff
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import org.json.JSONObject

data class DockTileUi(
    val id: String,
    val label: String,
    val icon: String,
    val color: String,
    val actionKind: String,
    val payload: String,
    val confirm: Boolean = false
)

data class DockPageUi(
    val id: String,
    val name: String,
    val cols: Int,
    val tiles: List<DockTileUi>
)

data class MixerAppUi(
    val sessionId: String,
    val appName: String,
    val volume: Float,
    val muted: Boolean
)

data class AudioOutputUi(
    val endpointId: String,
    val name: String,
    val isDefault: Boolean
)

data class MixerStateUi(
    val masterVolume: Float = 1f,
    val masterMuted: Boolean = false,
    val sessions: List<MixerAppUi> = emptyList(),
    val outputs: List<AudioOutputUi> = emptyList()
)

class DockModule(private val session: SessionClient) {
    private val _pages = MutableStateFlow(defaultAndroidPages())
    val pages: StateFlow<List<DockPageUi>> = _pages.asStateFlow()

    private val _activePageId = MutableStateFlow("essentials")
    val activePageId: StateFlow<String> = _activePageId.asStateFlow()

    private val _mixer = MutableStateFlow(MixerStateUi())
    val mixer: StateFlow<MixerStateUi> = _mixer.asStateFlow()

    private val _lastPcScreenUrl = MutableStateFlow<String?>(null)
    val lastPcScreenUrl: StateFlow<String?> = _lastPcScreenUrl.asStateFlow()

    @Volatile var onTabHandoff: ((url: String, title: String, openImmediately: Boolean) -> Unit)? = null

    private var inboundJob: Job? = null

    fun start(scope: CoroutineScope) {
        if (inboundJob != null) return
        inboundJob = scope.launch(Dispatchers.IO) {
            session.inbound.collect { env ->
                when {
                    env.hasDockLayout() -> parseDockJson(env.dockLayout.jsonConfig)
                    env.hasDockContext() -> {
                        val id = env.dockContext.matchedPageId
                        if (id.isNotBlank() && _pages.value.any { it.id == id }) {
                            _activePageId.value = id
                        }
                    }
                    env.hasAudioMixerState() -> updateMixer(env.audioMixerState)
                    env.hasTabHandoff() -> {
                        val tab = env.tabHandoff
                        val url = tab.url.trim()
                        if (url.startsWith("http://") || url.startsWith("https://")) {
                            if (url.contains(":53326")) {
                                _lastPcScreenUrl.value = url
                            }
                            onTabHandoff?.invoke(url, tab.title, tab.openImmediately)
                        }
                    }
                }
            }
        }
    }

    fun stop() {
        inboundJob?.cancel()
        inboundJob = null
    }

    fun selectPage(id: String) {
        _activePageId.value = id
    }

    fun triggerTile(scope: CoroutineScope, tile: DockTileUi) {
        session.sendEnvelope(scope) {
            setDockTrigger(
                DockTrigger.newBuilder()
                    .setTileId(tile.id)
                    .setActionKind(tile.actionKind)
                    .setPayloadJson(tile.payload)
            )
        }
    }

    fun setVolume(scope: CoroutineScope, targetId: String, volume: Float?, muted: Boolean?) {
        val b = AudioMixerCommand.newBuilder().setTargetId(targetId)
        if (volume != null) b.volume = volume
        if (muted != null) b.muted = muted
        session.sendEnvelope(scope) { setAudioMixerCmd(b) }
    }

    fun setDefaultOutput(scope: CoroutineScope, endpointId: String) {
        session.sendEnvelope(scope) {
            setAudioMixerCmd(
                AudioMixerCommand.newBuilder()
                    .setTargetId(endpointId)
                    .setSetDefaultOutput(true)
            )
        }
    }

    fun requestMixerSync(scope: CoroutineScope) {
        session.sendEnvelope(scope) {
            setDockTrigger(
                DockTrigger.newBuilder()
                    .setTileId("refresh_mixer")
                    .setActionKind("sync_mixer")
                    .setPayloadJson("")
            )
        }
    }

    fun sendPower(scope: CoroutineScope, action: PowerAction) {
        session.sendEnvelope(scope) {
            setPowerCmd(PowerCommand.newBuilder().setAction(action))
        }
    }

    fun sendMouseMove(scope: CoroutineScope, dx: Float, dy: Float) {
        session.sendEnvelope(scope) {
            setInputEvent(
                InputEvent.newBuilder()
                    .setKind(InputKind.INPUT_MOUSE_MOVE_REL)
                    .setDx(dx)
                    .setDy(dy)
            )
        }
    }

    fun sendMouseClick(scope: CoroutineScope, button: Int) {
        session.sendEnvelope(scope) {
            setInputEvent(
                InputEvent.newBuilder()
                    .setKind(InputKind.INPUT_MOUSE_BUTTON)
                    .setButtonOrKey(button)
                    .setPressed(true)
            )
        }
        session.sendEnvelope(scope) {
            setInputEvent(
                InputEvent.newBuilder()
                    .setKind(InputKind.INPUT_MOUSE_BUTTON)
                    .setButtonOrKey(button)
                    .setPressed(false)
            )
        }
    }

    fun sendScroll(scope: CoroutineScope, dy: Float) {
        session.sendEnvelope(scope) {
            setInputEvent(
                InputEvent.newBuilder()
                    .setKind(InputKind.INPUT_MOUSE_SCROLL)
                    .setDy(dy)
            )
        }
    }

    fun sendText(scope: CoroutineScope, text: String) {
        if (text.isEmpty()) return
        session.sendEnvelope(scope) {
            setInputEvent(
                InputEvent.newBuilder()
                    .setKind(InputKind.INPUT_TEXT_UTF8)
                    .setText(text)
            )
        }
    }

    fun sendGesture(scope: CoroutineScope, gesture: String) {
        session.sendEnvelope(scope) {
            setInputEvent(
                InputEvent.newBuilder()
                    .setKind(InputKind.INPUT_GESTURE)
                    .setText(gesture)
            )
        }
    }

    fun sendTabUrl(scope: CoroutineScope, url: String) {
        session.sendEnvelope(scope) {
            setTabHandoff(
                TabHandoff.newBuilder()
                    .setUrl(url)
                    .setOpenImmediately(true)
            )
        }
    }

    private fun updateMixer(st: AudioMixerState) {
        _mixer.value = MixerStateUi(
            masterVolume = st.masterVolume,
            masterMuted = st.masterMuted,
            sessions = st.sessionsList.map {
                MixerAppUi(it.sessionId, it.appName, it.volume, it.muted)
            },
            outputs = st.outputsList.map {
                AudioOutputUi(it.endpointId, it.name, it.isDefault)
            }
        )
    }

    private fun parseDockJson(json: String) {
        runCatching {
            val root = JSONObject(json)
            val arr = root.getJSONArray("pages")
            val parsed = buildList {
                for (i in 0 until arr.length()) {
                    val p = arr.getJSONObject(i)
                    val tilesArr = p.getJSONArray("tiles")
                    val tiles = buildList {
                        for (j in 0 until tilesArr.length()) {
                            val t = tilesArr.getJSONObject(j)
                            add(
                                DockTileUi(
                                    id = t.getString("id"),
                                    label = t.getString("label"),
                                    icon = t.optString("icon", "zap"),
                                    color = t.optString("color", "#4F5DE8"),
                                    actionKind = t.getString("action_kind"),
                                    payload = t.getString("payload"),
                                    confirm = t.optBoolean("confirm", false)
                                )
                            )
                        }
                    }
                    add(
                        DockPageUi(
                            id = p.getString("id"),
                            name = p.getString("name"),
                            cols = p.optInt("cols", 3),
                            tiles = tiles
                        )
                    )
                }
            }
            if (parsed.isNotEmpty()) _pages.value = parsed
        }
    }

    companion object {
        fun defaultAndroidPages(): List<DockPageUi> = listOf(
            DockPageUi(
                id = "essentials",
                name = "Essentials",
                cols = 3,
                tiles = listOf(
                    DockTileUi("snip", "Snip", "crop", "#4F5DE8", "hotkey", "Win+Shift+S"),
                    DockTileUi("lock", "Lock PC", "lock", "#DC2626", "power", "lock"),
                    DockTileUi("mon_off", "Monitor Off", "monitor", "#334155", "power", "monitor_off"),
                    DockTileUi("taskmgr", "Task Mgr", "activity", "#0284C7", "hotkey", "Ctrl+Shift+Esc"),
                    DockTileUi("emoji", "Emoji", "smile", "#D97706", "hotkey", "Win+."),
                    DockTileUi("clip", "Win Clip", "clipboard", "#0D9488", "hotkey", "Win+V")
                )
            ),
            DockPageUi(
                id = "media",
                name = "Media",
                cols = 3,
                tiles = listOf(
                    DockTileUi("prev", "Prev", "skip-back", "#475569", "media", "prev"),
                    DockTileUi("play", "Play/Pause", "play", "#16A34A", "media", "play_pause"),
                    DockTileUi("next", "Next", "skip-forward", "#475569", "media", "next"),
                    DockTileUi("mute", "Mute", "volume-x", "#B91C1C", "hotkey", "VolMute"),
                    DockTileUi("vol_dn", "Vol -", "volume-1", "#1D4ED8", "hotkey", "VolDown"),
                    DockTileUi("vol_up", "Vol +", "volume-2", "#1D4ED8", "hotkey", "VolUp")
                )
            ),
            DockPageUi(
                id = "browser",
                name = "Browser",
                cols = 3,
                tiles = listOf(
                    DockTileUi("new_tab", "New Tab", "plus", "#2563EB", "hotkey", "Ctrl+T"),
                    DockTileUi("close_tab", "Close Tab", "x", "#DC2626", "hotkey", "Ctrl+W"),
                    DockTileUi("reopen", "Reopen", "rotate-ccw", "#7C3AED", "hotkey", "Ctrl+Shift+T"),
                    DockTileUi("snap_l", "Snap Left", "left", "#0284C7", "hotkey", "Win+Left"),
                    DockTileUi("snap_r", "Snap Right", "right", "#0284C7", "hotkey", "Win+Right"),
                    DockTileUi("desk_r", "Next Desk", "layers", "#0D9488", "hotkey", "Ctrl+Win+Right")
                )
            ),
            DockPageUi(
                id = "slides",
                name = "Present",
                cols = 3,
                tiles = listOf(
                    DockTileUi("prev_s", "Prev Slide", "left", "#475569", "hotkey", "Left"),
                    DockTileUi("next_s", "Next Slide", "right", "#16A34A", "hotkey", "Right"),
                    DockTileUi("blank", "Blackout", "monitor", "#0F172A", "hotkey", "B")
                )
            )
        )
    }
}
