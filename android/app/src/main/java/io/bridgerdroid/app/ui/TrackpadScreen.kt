package io.bridgerdroid.app.ui

import android.Manifest
import android.content.pm.PackageManager
import android.view.HapticFeedbackConstants
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.ui.focus.onFocusChanged
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import io.bridgerdroid.app.modules.MicStateUi
import io.bridgerdroid.app.proto.InputEvent
import io.bridgerdroid.app.proto.InputKind
import io.bridgerdroid.app.proto.PowerAction
import io.bridgerdroid.app.service.BridgeForegroundService
import io.bridgerdroid.app.ui.components.BridgerSlider
import io.bridgerdroid.app.ui.components.bridgerScrollPadding

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun TrackpadScreen(
    service: BridgeForegroundService?,
    onBanner: (String) -> Unit
) {
    val context = LocalContext.current
    val view = LocalView.current
    val scope = rememberCoroutineScope()
    var sensitivity by remember { mutableFloatStateOf(1.6f) }
    var textInput by remember { mutableStateOf("") }
    var liveKeyboard by remember { mutableStateOf(true) }
    var lastLiveText by remember { mutableStateOf("") }
    var presentationMode by remember { mutableStateOf(false) }
    val prefs = remember { context.getSharedPreferences("bridgerdroid_prefs", android.content.Context.MODE_PRIVATE) }
    var sendAsEnter by remember { mutableStateOf(prefs.getBoolean("kbd_send_enter", true)) }
    var subMode by remember { mutableIntStateOf(0) } // 0=Trackpad, 1=Cam & Mic, 2=Sketch
    var padSize by remember { mutableStateOf(prefs.getString("trackpad_size", "normal") ?: "normal") }
    var talkTimerRunning by remember { mutableStateOf(false) }
    var talkTimerSec by remember { mutableIntStateOf(0) }
    val listState = rememberLazyListState()
    val kbdBringIntoView = remember { BringIntoViewRequester() }
    androidx.compose.runtime.LaunchedEffect(talkTimerRunning) {
        while (talkTimerRunning) {
            delay(1000L)
            talkTimerSec += 1
        }
    }
    var camPreviewOff by remember { mutableStateOf(false) }

    val camActive by (service?.cameraStreamModule?.active?.collectAsState() ?: remember { mutableStateOf(false) })
    val camErr by (service?.cameraStreamModule?.lastError?.collectAsState() ?: remember { mutableStateOf<String?>(null) })
    val camZoom by (service?.cameraStreamModule?.zoomRatio?.collectAsState() ?: remember { mutableFloatStateOf(1.0f) })
    val camFilter by (service?.cameraStreamModule?.filter?.collectAsState() ?: remember { mutableStateOf("none") })
    val camLens by (service?.cameraStreamModule?.lens?.collectAsState() ?: remember { mutableStateOf("front") })
    val camTorch by (service?.cameraStreamModule?.torch?.collectAsState() ?: remember { mutableStateOf(false) })
    val camPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) service?.cameraStreamModule?.startStreaming(scope, lens = camLens, torch = camTorch)
        else onBanner("Camera permission is needed to Use as Camera.")
    }

    val micState by (service?.micModule?.state?.collectAsState() ?: remember {
        mutableStateOf(MicStateUi())
    })
    val micPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            service?.startMicStream()
        } else {
            onBanner("Microphone permission is needed for Mic-Only mode.")
        }
    }

    fun sendVk(vk: Int) {
        service?.session?.sendEnvelope(scope) {
            setInputEvent(
                InputEvent.newBuilder()
                    .setKind(InputKind.INPUT_KEY_EVENT)
                    .setButtonOrKey(vk)
                    .setPressed(true)
            )
        }
        service?.session?.sendEnvelope(scope) {
            setInputEvent(
                InputEvent.newBuilder()
                    .setKind(InputKind.INPUT_KEY_EVENT)
                    .setButtonOrKey(vk)
                    .setPressed(false)
            )
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        SingleChoiceSegmentedButtonRow(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)
        ) {
            listOf("Trackpad", "Cam & Mic", "Sketch").forEachIndexed { idx, lbl ->
                SegmentedButton(
                    selected = subMode == idx,
                    onClick = {
                        view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                        subMode = idx
                    },
                    shape = SegmentedButtonDefaults.itemShape(index = idx, count = 3),
                    colors = SegmentedButtonDefaults.colors(
                        activeContainerColor = MaterialTheme.colorScheme.primaryContainer,
                        activeContentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                        inactiveContainerColor = MaterialTheme.colorScheme.surfaceContainerLow,
                        inactiveContentColor = MaterialTheme.colorScheme.onSurfaceVariant
                    ),
                    label = { Text(lbl, maxLines = 1) }
                )
            }
        }

        AnimatedContent(
            targetState = subMode,
            transitionSpec = {
                val dir = if (targetState > initialState) 1 else -1
                (slideInHorizontally(tween(180)) { it / 6 * dir } + fadeIn(tween(180))) togetherWith
                    (slideOutHorizontally(tween(140)) { -it / 6 * dir } + fadeOut(tween(110)))
            },
            label = "trackpad_sub_switch",
            modifier = Modifier.weight(1f)
        ) { activeMode ->
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize().imePadding(),
                contentPadding = bridgerScrollPadding(horizontal = 16, top = 4, extraBottom = 96),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
        if (activeMode == 0) item(key = "mod_bar") {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                item {
                    FilterChip(
                        selected = presentationMode,
                        onClick = { presentationMode = !presentationMode },
                        label = { Text(if (presentationMode) "Exit Slides" else "Present Mode") }
                    )
                }
                item { OutlinedButton(onClick = { view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP); sendVk(0x1B) }) { Text("Esc") } }
                item { OutlinedButton(onClick = { view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP); sendVk(0x09) }) { Text("Tab") } }
                item { OutlinedButton(onClick = { view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP); sendVk(0x5B) }) { Text("Win") } }
                item { OutlinedButton(onClick = { view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP); service?.dockModule?.sendGesture(scope, "copy") }) { Text("Copy") } }
                item { OutlinedButton(onClick = { view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP); service?.dockModule?.sendGesture(scope, "paste") }) { Text("Paste") } }
                item { OutlinedButton(onClick = { view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP); sendVk(0x25) }) { Text("←") } }
                item { OutlinedButton(onClick = { view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP); sendVk(0x26) }) { Text("↑") } }
                item { OutlinedButton(onClick = { view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP); sendVk(0x28) }) { Text("↓") } }
                item { OutlinedButton(onClick = { view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP); sendVk(0x27) }) { Text("→") } }
            }
        }

        if (activeMode == 0 && presentationMode) {
            item(key = "present_controls") {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        val mm = talkTimerSec / 60
                        val ss = talkTimerSec % 60
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text("PPT Presenter Remote", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                                Text(
                                    "Talk timer: %02d:%02d".format(mm, ss),
                                    style = MaterialTheme.typography.labelLarge.merge(
                                        androidx.compose.ui.text.TextStyle(fontFeatureSettings = "tnum")
                                    ),
                                    color = MaterialTheme.colorScheme.primary
                                )
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedButton(onClick = { talkTimerRunning = !talkTimerRunning }) {
                                    Text(if (talkTimerRunning) "Pause" else "Timer", maxLines = 1)
                                }
                                OutlinedButton(onClick = { talkTimerRunning = false; talkTimerSec = 0 }) {
                                    Text("Reset", maxLines = 1)
                                }
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedButton(modifier = Modifier.weight(1f), onClick = {
                                view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                                sendVk(0x74) // F5 Start Slideshow
                            }) { Text("Start (F5)", maxLines = 1) }
                            OutlinedButton(modifier = Modifier.weight(1f), onClick = {
                                view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                                service?.dockModule?.sendGesture(scope, "blank_screen")
                            }) { Text("Blank (B)", maxLines = 1) }
                            OutlinedButton(modifier = Modifier.weight(1f), onClick = {
                                view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                                sendVk(0x1B) // Esc End Slideshow
                            }) { Text("End", maxLines = 1) }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth().height(132.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Button(
                                modifier = Modifier.weight(1f).fillMaxHeight(),
                                shape = RoundedCornerShape(22.dp),
                                onClick = {
                                    view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                                    service?.dockModule?.sendGesture(scope, "prev_slide")
                                }
                            ) { Text("← Previous", style = MaterialTheme.typography.titleMedium) }
                            Button(
                                modifier = Modifier.weight(1f).fillMaxHeight(),
                                shape = RoundedCornerShape(22.dp),
                                onClick = {
                                    view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                                    service?.dockModule?.sendGesture(scope, "next_slide")
                                }
                            ) { Text("Next Slide →", style = MaterialTheme.typography.titleMedium) }
                        }
                    }
                }
            }
        }

        if (activeMode == 0) item(key = "pad") {
            val screenH = androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp
            val padHeight = when (padSize) {
                "large" -> (screenH * 0.42f).coerceIn(200f, 360f).dp
                "huge" -> (screenH * 0.56f).coerceIn(240f, 480f).dp
                else -> (screenH * 0.30f).coerceIn(155f, 230f).dp
            }
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Pad Size", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    val sizeOpts = listOf("normal" to "Compact", "large" to "Large", "huge" to "Max")
                    SingleChoiceSegmentedButtonRow(modifier = Modifier.weight(1f)) {
                        sizeOpts.forEachIndexed { idx, (id, lbl) ->
                            SegmentedButton(
                                selected = padSize == id,
                                onClick = {
                                    view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                                    padSize = id
                                    prefs.edit().putString("trackpad_size", id).apply()
                                },
                                shape = SegmentedButtonDefaults.itemShape(index = idx, count = sizeOpts.size),
                                label = { Text(lbl, maxLines = 1) }
                            )
                        }
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth().height(padHeight),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(26.dp))
                        .background(MaterialTheme.colorScheme.surfaceContainerHigh)
                        .pointerInput(sensitivity) {
                            detectTapGestures(
                                onTap = { service?.dockModule?.sendMouseClick(scope, 0) },
                                onDoubleTap = {
                                    service?.dockModule?.sendMouseClick(scope, 0)
                                    service?.dockModule?.sendMouseClick(scope, 0)
                                },
                                onLongPress = { service?.dockModule?.sendMouseClick(scope, 1) }
                            )
                        }
                        .pointerInput(sensitivity) {
                            detectDragGestures { change, dragAmount ->
                                change.consume()
                                service?.dockModule?.sendMouseMove(
                                    scope,
                                    dragAmount.x * sensitivity,
                                    dragAmount.y * sensitivity
                                )
                            }
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            "Touchpad",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text(
                            "Tap = Left · Hold = Right · Edge = Scroll",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                // One-thumb right-edge scroll strip
                Box(
                    modifier = Modifier
                        .width(42.dp)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(18.dp))
                        .background(MaterialTheme.colorScheme.surfaceContainerHighest)
                        .pointerInput(Unit) {
                            detectDragGestures { change, dragAmount ->
                                change.consume()
                                service?.dockModule?.sendScroll(scope, -dragAmount.y * 4f)
                            }
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Text("⇅", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            }
        }

        if (activeMode == 0) item(key = "buttons") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    modifier = Modifier.weight(1f),
                    onClick = { service?.dockModule?.sendMouseClick(scope, 0) }
                ) { Text("Left") }
                OutlinedButton(
                    modifier = Modifier.weight(1f),
                    onClick = { service?.dockModule?.sendMouseClick(scope, 2) }
                ) { Text("Middle") }
                OutlinedButton(
                    modifier = Modifier.weight(1f),
                    onClick = { service?.dockModule?.sendMouseClick(scope, 1) }
                ) { Text("Right") }
            }
        }

        if (activeMode == 0) item(key = "scroll_gestures") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    modifier = Modifier.weight(1f),
                    onClick = { service?.dockModule?.sendScroll(scope, 180f) }
                ) { Text("Scroll ↑") }
                OutlinedButton(
                    modifier = Modifier.weight(1f),
                    onClick = { service?.dockModule?.sendScroll(scope, -180f) }
                ) { Text("Scroll ↓") }
                OutlinedButton(
                    modifier = Modifier.weight(1f),
                    onClick = { service?.dockModule?.sendGesture(scope, "task_view") }
                ) { Text("Win+Tab") }
            }
        }

        if (activeMode == 0) item(key = "sensitivity") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text("Speed", style = MaterialTheme.typography.labelLarge)
                BridgerSlider(
                    modifier = Modifier.weight(1f),
                    value = sensitivity,
                    onValueChange = { sensitivity = it },
                    valueRange = 0.6f..3.6f
                )
                Text("${"%.1f".format(sensitivity)}x", style = MaterialTheme.typography.labelSmall)
            }
        }

        if (activeMode == 0) item(key = "live_keyboard") {
            Card(
                modifier = Modifier.fillMaxWidth().bringIntoViewRequester(kbdBringIntoView),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Live PC Keyboard", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                            Text(
                                if (liveKeyboard) "Every keystroke types live on your PC"
                                else "Type full message then press Send",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Switch(checked = liveKeyboard, onCheckedChange = {
                            liveKeyboard = it
                            lastLiveText = textInput
                        })
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedTextField(
                            value = textInput,
                            onValueChange = { next ->
                                if (liveKeyboard) {
                                    // Diff previous vs next text to send exact live characters or Backspace
                                    val prev = lastLiveText
                                    if (next.length > prev.length && next.startsWith(prev)) {
                                        val added = next.substring(prev.length)
                                        service?.dockModule?.sendText(scope, added)
                                    } else if (next.length < prev.length && prev.startsWith(next)) {
                                        repeat(prev.length - next.length) { sendVk(0x08) } // VK_BACK
                                    } else if (next != prev) {
                                        // Fallback for swipe-replace / IME correction
                                        val common = prev.commonPrefixWith(next).length
                                        repeat(prev.length - common) { sendVk(0x08) }
                                        val added = next.substring(common)
                                        if (added.isNotEmpty()) service?.dockModule?.sendText(scope, added)
                                    }
                                    lastLiveText = next
                                    // Keep buffer short so typing never lags
                                    if (next.length > 48) {
                                        textInput = ""
                                        lastLiveText = ""
                                    } else {
                                        textInput = next
                                    }
                                } else {
                                    textInput = next
                                }
                            },
                            placeholder = {
                                Text(if (liveKeyboard) "Start typing or dictating..." else "Type message to send...")
                            },
                            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                                imeAction = if (sendAsEnter) androidx.compose.ui.text.input.ImeAction.Send
                                else androidx.compose.ui.text.input.ImeAction.Default
                            ),
                            keyboardActions = androidx.compose.foundation.text.KeyboardActions(
                                onSend = {
                                    if (!liveKeyboard && textInput.isNotEmpty()) {
                                        service?.dockModule?.sendText(scope, textInput)
                                        textInput = ""
                                    }
                                    sendVk(0x0D)
                                }
                            ),
                            modifier = Modifier.weight(1f).onFocusChanged { fs ->
                                if (fs.isFocused) {
                                    scope.launch {
                                        delay(140L)
                                        val lastIdx = (listState.layoutInfo.totalItemsCount - 1).coerceAtLeast(0)
                                        runCatching { listState.animateScrollToItem(lastIdx) }
                                        runCatching { kbdBringIntoView.bringIntoView() }
                                    }
                                }
                            },
                            singleLine = true
                        )
                        if (!liveKeyboard) {
                            Button(onClick = {
                                if (textInput.isNotEmpty()) {
                                    service?.dockModule?.sendText(scope, textInput)
                                    if (sendAsEnter) sendVk(0x0D)
                                    textInput = ""
                                    onBanner(if (sendAsEnter) "Sent + Enter" else "Typed into active PC window")
                                } else if (sendAsEnter) {
                                    sendVk(0x0D)
                                }
                            }) {
                                Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send")
                            }
                        } else {
                            OutlinedButton(onClick = {
                                sendVk(0x08) // VK_BACK
                            }) { Text("⌫") }
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        FilterChip(
                            selected = sendAsEnter,
                            onClick = {
                                sendAsEnter = !sendAsEnter
                                prefs.edit().putBoolean("kbd_send_enter", sendAsEnter).apply()
                            },
                            label = { Text(if (sendAsEnter) "Send key = Enter ↵ (ON)" else "Send key = Enter ↵", maxLines = 1) }
                        )
                    }
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        item { OutlinedButton(onClick = { sendVk(0x0D) }) { Text("Enter") } }
                        item { OutlinedButton(onClick = { sendVk(0x09) }) { Text("Tab") } }
                        item { OutlinedButton(onClick = { sendVk(0x1B) }) { Text("Esc") } }
                        item { OutlinedButton(onClick = { service?.dockModule?.sendGesture(scope, "copy") }) { Text("Ctrl+C") } }
                        item { OutlinedButton(onClick = { service?.dockModule?.sendGesture(scope, "paste") }) { Text("Ctrl+V") } }
                        item { OutlinedButton(onClick = { sendVk(0x25) }) { Text("←") } }
                        item { OutlinedButton(onClick = { sendVk(0x26) }) { Text("↑") } }
                        item { OutlinedButton(onClick = { sendVk(0x28) }) { Text("↓") } }
                        item { OutlinedButton(onClick = { sendVk(0x27) }) { Text("→") } }
                    }
                }
            }
        }

        if (activeMode == 1) item(key = "wireless_headset_combo") {
            val relayState by (service?.audioRelayModule?.state?.collectAsState() ?: remember {
                mutableStateOf(io.bridgerdroid.app.modules.AudioRelayUiState())
            })
            val comboOn = relayState.active && micState.streaming
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(
                    containerColor = if (comboOn) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainerLow
                )
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                        Text("Wireless Headset Mode", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                        Text(
                            if (comboOn) "PC Audio + RNNoise Mic both live (keep earphones plugged in)"
                            else "1-tap AudioRelay + Mic combo — use wired earphones wirelessly",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Button(onClick = {
                        if (comboOn) {
                            service?.stopMicStream()
                            service?.audioRelayModule?.requestRelay(scope, false)
                            onBanner("Stopped Wireless Headset Mode")
                        } else {
                            val ok = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                            if (!ok) {
                                micPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                            } else {
                                service?.startMicStream()
                                service?.audioRelayModule?.requestRelay(scope, true)
                                onBanner("Wireless Headset Mode ON — keep earphones plugged in to avoid echo!")
                            }
                        }
                    }) {
                        Text(if (comboOn) "Stop" else "Start", maxLines = 1)
                    }
                }
            }
        }

        if (activeMode == 1) item(key = "mic_only") {
            Card(
                modifier = Modifier.fillMaxWidth().bringIntoViewRequester(kbdBringIntoView),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Mic-Only Stream (No Camera)", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                            Text(
                                micState.error ?: if (micState.streaming) {
                                    "Live · ${micState.sampleRateHz / 1000} kHz mono PCM"
                                } else {
                                    "Stream phone microphone directly to PC audio"
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = if (micState.error != null) MaterialTheme.colorScheme.error
                                else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Button(onClick = {
                            if (micState.streaming) {
                                service?.stopMicStream()
                            } else {
                                val granted = ContextCompat.checkSelfPermission(
                                    context, Manifest.permission.RECORD_AUDIO
                                ) == PackageManager.PERMISSION_GRANTED
                                if (granted) service?.startMicStream()
                                else micPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                            }
                        }) {
                            Icon(if (micState.streaming) Icons.Default.MicOff else Icons.Default.Mic, contentDescription = null)
                            Text(if (micState.streaming) " Stop" else " Start")
                        }
                    }

                    LinearProgressIndicator(
                        progress = { micState.vuLevel },
                        modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(999.dp))
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        FilterChip(
                            selected = micState.muted,
                            onClick = { service?.micModule?.setMuted(!micState.muted) },
                            label = { Text(if (micState.muted) "Muted" else "Mute") }
                        )
                        FilterChip(
                            selected = micState.sampleRateHz == 16000,
                            onClick = { service?.micModule?.setSampleRate(16000) },
                            label = { Text("16 kHz") }
                        )
                        FilterChip(
                            selected = micState.sampleRateHz == 48000,
                            onClick = { service?.micModule?.setSampleRate(48000) },
                            label = { Text("48 kHz") }
                        )
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Gain", style = MaterialTheme.typography.labelLarge)
                        BridgerSlider(
                            modifier = Modifier.weight(1f).padding(horizontal = 4.dp),
                            value = micState.gain,
                            onValueChange = { service?.micModule?.setGain(it) },
                            valueRange = 0.5f..3.0f
                        )
                        Text("${"%.1f".format(micState.gain)}x", style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }

        if (activeMode == 1) item(key = "use_as_camera") {
            Card(
                modifier = Modifier.fillMaxWidth().bringIntoViewRequester(kbdBringIntoView),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text("Use as PC Camera", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                            Text(
                                camErr ?: if (camActive) "Streaming live ($camLens · ${"%.1f".format(camZoom)}× · $camFilter)" else "Front/Rear/Ultrawide + Zoom & Filters",
                                style = MaterialTheme.typography.bodySmall,
                                color = if (camErr != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Button(onClick = {
                            if (camActive) {
                                service?.cameraStreamModule?.stopStreaming()
                            } else {
                                val ok = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                                if (ok) service?.cameraStreamModule?.startStreaming(scope, lens = camLens, torch = camTorch)
                                else camPermLauncher.launch(Manifest.permission.CAMERA)
                            }
                        }) {
                            Text(if (camActive) "Stop" else "Start")
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("front" to "Front", "back" to "Rear", "ultrawide" to "Wide").forEach { (id, lbl) ->
                            FilterChip(
                                selected = camLens == id,
                                onClick = {
                                    if (camActive) {
                                        service?.cameraStreamModule?.startStreaming(scope, lens = id, torch = camTorch)
                                    } else {
                                        val ok = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                                        if (ok) service?.cameraStreamModule?.startStreaming(scope, lens = id, torch = camTorch)
                                        else camPermLauncher.launch(Manifest.permission.CAMERA)
                                    }
                                },
                                label = { Text(lbl, maxLines = 1) }
                            )
                        }
                        if (camLens != "front") {
                            FilterChip(
                                selected = camTorch,
                                onClick = {
                                    service?.cameraStreamModule?.setTorch(!camTorch)
                                },
                                label = { Text("Torch", maxLines = 1) }
                            )
                        }
                    }

                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Zoom", style = MaterialTheme.typography.labelLarge)
                        BridgerSlider(
                            modifier = Modifier.weight(1f).padding(horizontal = 4.dp),
                            value = camZoom,
                            onValueChange = { service?.cameraStreamModule?.setZoom(it) },
                            valueRange = 1.0f..5.0f
                        )
                        Text("${"%.1f".format(camZoom)}×", style = MaterialTheme.typography.labelSmall)
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        val filters = listOf(
                            "none" to "Natural",
                            "warm" to "Warm",
                            "cool" to "Cool",
                            "bw" to "B&W",
                            "vivid" to "Vivid",
                            "cinema" to "Cinema"
                        )
                        filters.forEach { (fid, flbl) ->
                            FilterChip(
                                selected = camFilter == fid,
                                onClick = { service?.cameraStreamModule?.setFilter(fid) },
                                label = { Text(flbl, maxLines = 1, softWrap = false) }
                            )
                        }
                        FilterChip(
                            selected = camPreviewOff,
                            onClick = { camPreviewOff = !camPreviewOff },
                            label = { Text(if (camPreviewOff) "Preview Off" else "Preview On", maxLines = 1, softWrap = false) }
                        )
                    }
                }
            }
        }

        if (activeMode == 2) item(key = "sketch_pad") {
            SketchPadCard(service = service, onBanner = onBanner)
        }
            }
        }
    }
}
