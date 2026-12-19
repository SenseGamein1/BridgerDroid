package io.birdgerdroid.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.birdgerdroid.app.proto.PowerAction
import io.birdgerdroid.app.service.BridgeForegroundService

@Composable
fun TrackpadScreen(
    service: BridgeForegroundService?,
    onBanner: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var sensitivity by remember { mutableFloatStateOf(1.6f) }
    var textInput by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "pad") {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(270.dp)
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
                        "Touchpad Area",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Text(
                        "Drag to move · Tap = Left Click · Hold = Right Click",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }

        item(key = "buttons") {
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

        item(key = "scroll_gestures") {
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

        item(key = "sensitivity") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text("Speed", style = MaterialTheme.typography.labelLarge)
                Slider(
                    modifier = Modifier.weight(1f),
                    value = sensitivity,
                    onValueChange = { sensitivity = it },
                    valueRange = 0.6f..3.6f
                )
                Text("${"%.1f".format(sensitivity)}x", style = MaterialTheme.typography.labelSmall)
            }
        }

        item(key = "keyboard") {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(
                    containerColor = MaterialTheme.colorScheme.surfaceContainerLow
                )
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Wireless Keyboard & Dictation", style = MaterialTheme.typography.titleSmall)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedTextField(
                            value = textInput,
                            onValueChange = { textInput = it },
                            placeholder = { Text("Type or dictate into PC...") },
                            modifier = Modifier.weight(1f),
                            singleLine = true
                        )
                        Button(onClick = {
                            if (textInput.isNotEmpty()) {
                                service?.dockModule?.sendText(scope, textInput)
                                textInput = ""
                                onBanner("Typed into active PC window")
                            }
                        }) {
                            Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send")
                        }
                    }
                }
            }
        }

        item(key = "power") {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(
                    containerColor = MaterialTheme.colorScheme.surfaceContainerLow
                )
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Remote PC Power", style = MaterialTheme.typography.titleSmall)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { service?.dockModule?.sendPower(scope, PowerAction.POWER_LOCK) }) {
                            Text("Lock")
                        }
                        OutlinedButton(onClick = { service?.dockModule?.sendPower(scope, PowerAction.POWER_MONITOR_OFF) }) {
                            Text("Screen Off")
                        }
                        OutlinedButton(onClick = { service?.dockModule?.sendPower(scope, PowerAction.POWER_SLEEP) }) {
                            Text("Sleep")
                        }
                    }
                }
            }
        }
    }
}
