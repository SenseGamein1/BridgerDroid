package io.bridgerdroid.app.core

import io.bridgerdroid.app.proto.Envelope
import io.bridgerdroid.app.proto.Hello
import io.bridgerdroid.app.proto.Ping
import io.bridgerdroid.app.proto.Platform
import io.bridgerdroid.app.proto.Pong
import io.bridgerdroid.app.proto.TransportKind
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.selects.select
import org.json.JSONObject
import java.net.InetSocketAddress
import java.net.URLDecoder
import java.security.cert.X509Certificate
import java.util.concurrent.atomic.AtomicLong
import javax.net.ssl.SSLSocket

data class PairingQrData(
    val deviceId: String,
    val name: String,
    val platform: String,
    val ips: List<String>,
    val port: Int,
    val fp: String,
    val secret: String
)

data class SessionState(
    val connected: Boolean = false,
    val peerName: String? = null,
    val peerDeviceId: String? = null,
    val peerMacAddress: String = "",
    val transport: String = "Disconnected",
    val sessionId: String? = null,
    val rttMs: Int? = null,
    val negotiatedCaps: Long = 0L,
    val lastError: String? = null
)

class SessionClient(private val identity: IdentityManager) {
    private val _state = MutableStateFlow(SessionState())
    val state: StateFlow<SessionState> = _state.asStateFlow()

    private val _inbound = MutableSharedFlow<Envelope>(extraBufferCapacity = 512)
    val inbound: SharedFlow<Envelope> = _inbound.asSharedFlow()

    private val txSeq = AtomicLong(1L)
    @Volatile private var lastRxSeq = 0L
    @Volatile private var activeSessionId: String? = null
    @Volatile private var activeSocket: SSLSocket? = null
    @Volatile private var activeTransport: TransportKind = TransportKind.TRANSPORT_UNKNOWN
    @Volatile private var userDisconnected = false
    @Volatile private var wakeFlag = false

    fun nudgeReconnect() {
        wakeFlag = true
    }

    private var autoLoopJob: Job? = null
    private var usbProbeJob: Job? = null
    private var writerJob: Job? = null

    // 3-Lane QoS priority writer queues (eliminates synchronized(sock) contention & 107ms spikes!)
    private val rtQueue = Channel<Envelope>(capacity = 128, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    private val mediaQueue = Channel<Envelope>(capacity = 16, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    // Bounded to 16 × 16 KB (256 KB) so bulk transfers apply backpressure quickly instead of delaying touch/audio
    private val bulkQueue = Channel<Envelope>(capacity = 16, onBufferOverflow = BufferOverflow.SUSPEND)

    private fun classifyChannel(env: Envelope): Int = when {
        env.hasMirrorVideo() || env.hasCameraVideo() || env.hasAudioPacket() -> WireFrame.CHANNEL_REALTIME
        // CRITICAL: TransferComplete MUST stay on CHANNEL_BULK so it NEVER overtakes TransferChunk frames!
        env.hasTransferChunk() || env.hasTransferComplete() || env.hasGalleryThumbRes() -> WireFrame.CHANNEL_BULK
        else -> WireFrame.CHANNEL_CONTROL
    }

    private val sessionScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val connectLock = Any()

    private fun enqueue(env: Envelope, blockingBulk: Boolean = false): Boolean {
        return when (classifyChannel(env)) {
            WireFrame.CHANNEL_REALTIME -> {
                mediaQueue.trySend(env).isSuccess
            }
            WireFrame.CHANNEL_BULK -> {
                if (blockingBulk) {
                    if (activeSocket == null) return false
                    runCatching {
                        kotlinx.coroutines.runBlocking {
                            withTimeoutOrNull(4_000L) { bulkQueue.send(env) } != null
                        }
                    }.getOrDefault(false)
                } else {
                    bulkQueue.trySend(env).isSuccess
                }
            }
            else -> rtQueue.trySend(env).isSuccess
        }
    }

    fun startAutoReconnect(scope: CoroutineScope, discovery: DiscoveryManager) {
        autoLoopJob?.cancel()
        usbProbeJob?.cancel()

        // Monitor USB ADB reverse tunnel (127.0.0.1:53317) even while connected via LAN
        usbProbeJob = scope.launch(Dispatchers.IO) {
            while (isActive) {
                delay(2500L)
                if (userDisconnected) continue
                val peers = identity.listTrustedPeers()
                if (peers.isEmpty()) continue

                if (_state.value.connected && activeTransport == TransportKind.TRANSPORT_LAN) {
                    val activeId = _state.value.peerDeviceId
                    val target = peers.firstOrNull { it.deviceId == activeId } ?: peers.first()
                    if (isTcpReachable("127.0.0.1", target.port, 350)) {
                        DiagnosticsLog.info("Failover", "USB ADB tunnel detected; promoting from LAN to USB")
                        runCatching {
                            connectSync(
                                host = "127.0.0.1",
                                port = target.port,
                                expectedFp = target.spkiSha256,
                                pairSecret = "",
                                transport = TransportKind.TRANSPORT_USB_ADB,
                                scope = sessionScope
                            )
                        }
                    }
                }
            }
        }

        autoLoopJob = scope.launch(Dispatchers.IO) {
            var backoffMs = 400L
            while (isActive) {
                if (userDisconnected || _state.value.connected) {
                    delay(1000L)
                    backoffMs = 400L
                    continue
                }

                val trusted = identity.listTrustedPeers()
                if (trusted.isNotEmpty()) {
                    var connectedNow = false
                    for (peer in trusted) {
                        // Priority 1: USB ADB reverse tunnel (<5 ms)
                        val usbOk = isTcpReachable("127.0.0.1", peer.port, 300)
                        val candidates = buildList {
                            if (usbOk) add("127.0.0.1" to TransportKind.TRANSPORT_USB_ADB)
                            discovery.hosts.value.firstOrNull { it.deviceId == peer.deviceId }?.ip?.let {
                                if (it.isNotBlank()) add(it to TransportKind.TRANSPORT_LAN)
                            }
                            if (peer.lastIp.isNotBlank() && peer.lastIp != "127.0.0.1") {
                                add(peer.lastIp to TransportKind.TRANSPORT_LAN)
                            }
                        }.distinctBy { "${it.first}:${it.second}" }

                        for ((targetHost, transport) in candidates) {
                            val res = runCatching {
                                connectSync(
                                    host = targetHost,
                                    port = peer.port,
                                    expectedFp = peer.spkiSha256,
                                    pairSecret = "",
                                    transport = transport,
                                    scope = scope
                                )
                            }
                            if (res.isSuccess) {
                                connectedNow = true
                                break
                            }
                        }
                        if (connectedNow) break
                    }
                    if (connectedNow) {
                        backoffMs = 300L
                        continue
                    }
                }

                // Ruthless fast reconnect: max 2.5s delay, interrupted immediately by network/USB nudge!
                var waited = 0L
                while (waited < backoffMs && !wakeFlag && !userDisconnected && !_state.value.connected) {
                    delay(200L)
                    waited += 200L
                }
                wakeFlag = false
                backoffMs = (backoffMs * 2).coerceAtMost(2500L)
            }
        }
    }

    fun pairWithQr(scope: CoroutineScope, uri: String, onResult: (Result<String>) -> Unit) {
        sessionScope.launch(Dispatchers.IO) {
            val res = runCatching {
                val data = parsePairingUri(uri)
                    ?: throw IllegalArgumentException("Invalid BridgerDroid QR code")
                userDisconnected = false
                // Try USB loopback first if plugged in, then each advertised LAN IP
                val candidates = buildList {
                    if (isTcpReachable("127.0.0.1", data.port, 350)) {
                        add("127.0.0.1" to TransportKind.TRANSPORT_USB_ADB)
                    }
                    data.ips.forEach { add(it to TransportKind.TRANSPORT_LAN) }
                }
                var lastErr: Throwable? = null
                for ((ip, transport) in candidates) {
                    val attempt = runCatching {
                        connectSync(
                            host = ip,
                            port = data.port,
                            expectedFp = data.fp,
                            pairSecret = data.secret,
                            transport = transport,
                            scope = sessionScope
                        )
                    }
                    if (attempt.isSuccess) {
                        return@runCatching "Paired with ${data.name} via ${if (transport == TransportKind.TRANSPORT_USB_ADB) "USB ADB" else "LAN ($ip)"}"
                    }
                    lastErr = attempt.exceptionOrNull()
                }
                throw lastErr?.let { friendlyLanError(data.name, it) }
                    ?: IllegalStateException("I can see ${data.name}'s QR code, but couldn't reach it over USB or LAN — check guest Wi-Fi, router AP isolation, mobile data, or a PC VPN.")
            }
            onResult(res)
        }
    }

    fun pairWithPin(
        scope: CoroutineScope,
        ip: String,
        port: Int,
        pin: String,
        expectedFp: String?,
        onResult: (Result<String>) -> Unit
    ) {
        sessionScope.launch(Dispatchers.IO) {
            val res = runCatching {
                userDisconnected = false
                val transport = if (ip == "127.0.0.1") {
                    TransportKind.TRANSPORT_USB_ADB
                } else {
                    TransportKind.TRANSPORT_LAN
                }
                connectSync(ip, port, expectedFp, pin, transport, sessionScope)
                "Connected to $ip:$port"
            }
            onResult(res)
        }
    }

    private fun friendlyLanError(peerName: String, err: Throwable): IllegalStateException {
        val msg = err.message.orEmpty()
        val isNet = err is java.net.SocketTimeoutException ||
            err is java.net.ConnectException ||
            err is java.net.NoRouteToHostException ||
            err is java.net.UnknownHostException ||
            msg.contains("ENETUNREACH", ignoreCase = true) ||
            msg.contains("EHOSTUNREACH", ignoreCase = true) ||
            msg.contains("timed out", ignoreCase = true) ||
            msg.contains("refused", ignoreCase = true)
        return if (isNet) {
            IllegalStateException(
                "I can see $peerName, but can't reach it over LAN — check if your phone is on mobile data/guest Wi-Fi, your router has AP isolation ON, or a VPN is active on the PC."
            )
        } else {
            IllegalStateException(msg.ifBlank { "Couldn't connect to $peerName — verify both devices share the same Wi-Fi/router or plug in USB." })
        }
    }

    fun disconnect() {
        userDisconnected = true
        runCatching { activeSocket?.close() }
        activeSocket = null
        _state.value = _state.value.copy(
            connected = false,
            transport = "Disconnected",
            rttMs = null
        )
        DiagnosticsLog.info("Session", "Disconnected by user")
    }

    fun sendPingNow(scope: CoroutineScope) {
        if (activeSocket == null) return
        val nowNs = System.nanoTime()
        val env = nextEnvelopeBuilder()
            .setPing(Ping.newBuilder().setNonce(nowNs).setClientTsNs(nowNs))
            .build()
        rtQueue.trySend(env)
    }

    fun sendEnvelopeBlocking(flags: Int = 0, block: Envelope.Builder.() -> Unit): Boolean {
        if (activeSocket == null) return false
        val env = nextEnvelopeBuilder().apply(block).build()
        return enqueue(env, blockingBulk = true)
    }

    fun sendEnvelope(scope: CoroutineScope, flags: Int = 0, block: Envelope.Builder.() -> Unit): Boolean {
        if (activeSocket == null) return false
        val env = nextEnvelopeBuilder().apply(block).build()
        return enqueue(env, blockingBulk = false)
    }

    private fun connectSync(
        host: String,
        port: Int,
        expectedFp: String?,
        pairSecret: String,
        transport: TransportKind,
        scope: CoroutineScope
    ) = synchronized(connectLock) {
        val sslCtx = identity.buildSslContext(expectedFp)
        val socket = sslCtx.socketFactory.createSocket() as SSLSocket
        socket.connect(InetSocketAddress(host, port), 3500)
        socket.soTimeout = 10_000
        socket.tcpNoDelay = true
        if ("TLSv1.3" in socket.supportedProtocols) {
            socket.enabledProtocols = arrayOf("TLSv1.3")
        }
        socket.startHandshake()

        val peerCert = socket.session.peerCertificates.firstOrNull() as? X509Certificate
            ?: throw IllegalStateException("Server did not present X.509 certificate")
        val peerFp = IdentityManager.spkiFingerprint(peerCert)

        val hello = nextEnvelopeBuilder()
            .setHello(
                Hello.newBuilder()
                    .setProtocolVersion(WireFrame.PROTOCOL_VERSION)
                    .setMinSupportedVersion(WireFrame.MIN_SUPPORTED_VERSION)
                    .setDeviceId(identity.deviceId)
                    .setDeviceName(identity.deviceName)
                    .setPlatform(Platform.PLATFORM_ANDROID)
                    .setCapabilities(WireFrame.Caps.androidPhase1())
                    .setPairSecret(pairSecret)
                    .setResumeSessionId(activeSessionId.orEmpty())
                    .setLastRxSeq(lastRxSeq)
                    .setTransport(transport)
                    .setAppVersion(io.bridgerdroid.app.BuildConfig.VERSION_NAME)
            )
            .build()

        WireFrame.writeFrame(socket.outputStream, WireFrame.CHANNEL_CONTROL, 0, hello)
        val ackFrame = WireFrame.readFrame(socket.inputStream)
        val ack = ackFrame.envelope.helloAck
        if (!ackFrame.envelope.hasHelloAck() || !ack.accepted) {
            val reason = if (ackFrame.envelope.hasHelloAck()) ack.rejectReason else "Invalid handshake response"
            socket.close()
            throw IllegalStateException(reason)
        }

        val resolvedIp = if (host == "127.0.0.1") {
            identity.listTrustedPeers().firstOrNull { it.deviceId == ack.deviceId }?.lastIp.orEmpty()
        } else {
            host
        }

        identity.saveTrustedPeer(
            TrustedHost(
                deviceId = ack.deviceId,
                deviceName = ack.deviceName,
                platform = ack.platform.name.lowercase(),
                spkiSha256 = peerFp,
                lastIp = resolvedIp,
                port = port
            )
        )

        // Replace any previous lower-priority socket cleanly
        val prev = activeSocket
        activeSocket = socket
        activeTransport = transport
        activeSessionId = ack.sessionId
        runCatching { prev?.close() }

        socket.soTimeout = 0
        val transportLabel = if (transport == TransportKind.TRANSPORT_USB_ADB) "USB ADB" else "LAN"
        _state.value = SessionState(
            connected = true,
            peerName = ack.deviceName,
            peerDeviceId = ack.deviceId,
            peerMacAddress = ack.hostMacAddress.orEmpty().ifBlank { _state.value.peerMacAddress },
            transport = transportLabel,
            sessionId = ack.sessionId,
            rttMs = _state.value.rttMs,
            negotiatedCaps = ack.capabilities,
            lastError = null
        )
        DiagnosticsLog.info("Session", "Connected to ${ack.deviceName} via $transportLabel ($host:$port)")

        writerJob?.cancel()
        writerJob = scope.launch(Dispatchers.IO) {
            val out = socket.outputStream
            try {
                while (isActive && activeSocket === socket && !socket.isClosed) {
                    // Drain Lane 0 (Real-Time Control) aggressively before touching media/bulk
                    val rtFirst = rtQueue.tryReceive().getOrNull()
                    if (rtFirst != null) {
                        WireFrame.writeFrame(out, WireFrame.CHANNEL_CONTROL, 0, rtFirst)
                        continue
                    }
                    val mediaFirst = mediaQueue.tryReceive().getOrNull()
                    if (mediaFirst != null) {
                        WireFrame.writeFrame(out, WireFrame.CHANNEL_REALTIME, 0, mediaFirst)
                        continue
                    }
                    val bulkFirst = bulkQueue.tryReceive().getOrNull()
                    if (bulkFirst != null) {
                        WireFrame.writeFrame(out, WireFrame.CHANNEL_BULK, 0, bulkFirst)
                        kotlinx.coroutines.yield()
                        continue
                    }
                    select<Unit> {
                        rtQueue.onReceive { env -> WireFrame.writeFrame(out, WireFrame.CHANNEL_CONTROL, 0, env) }
                        mediaQueue.onReceive { env -> WireFrame.writeFrame(out, WireFrame.CHANNEL_REALTIME, 0, env) }
                        bulkQueue.onReceive { env ->
                            WireFrame.writeFrame(out, WireFrame.CHANNEL_BULK, 0, env)
                            kotlinx.coroutines.yield()
                        }
                    }
                }
            } catch (_: Exception) {
                // Socket closed — reader handles state reset
            }
        }
        scope.launch(Dispatchers.IO) {
            readLoop(socket, ack.deviceName, transportLabel)
        }
        sendPingNow(scope)
    }

    private fun readLoop(socket: SSLSocket, peerName: String, transportLabel: String) {
        try {
            val input = socket.inputStream
            while (activeSocket === socket && !socket.isClosed) {
                val frame = WireFrame.readFrame(input)
                val env = frame.envelope
                if (env.seq > lastRxSeq) {
                    lastRxSeq = env.seq
                }
                when {
                    env.hasPing() -> {
                        val p = env.ping
                        val pong = nextEnvelopeBuilder()
                            .setPong(
                                Pong.newBuilder()
                                    .setNonce(p.nonce)
                                    .setClientTsNs(p.clientTsNs)
                                    .setServerTsNs(System.nanoTime())
                            )
                            .build()
                        rtQueue.trySend(pong)
                    }
                    env.hasPong() -> {
                        val p = env.pong
                        val now = System.nanoTime()
                        if (now >= p.clientTsNs) {
                            val rtt = ((now - p.clientTsNs) / 1_000_000L).toInt()
                            if (activeSocket === socket) {
                                _state.value = _state.value.copy(rttMs = rtt)
                            }
                        }
                    }
                    else -> {
                        // Never silently drop file transfer frames under heavy throughput; apply TCP backpressure
                        if (env.hasTransferOffer() || env.hasTransferAccept() || env.hasTransferChunk() || env.hasTransferComplete()) {
                            kotlinx.coroutines.runBlocking { _inbound.emit(env) }
                        } else {
                            _inbound.tryEmit(env)
                        }
                    }
                }
            }
        } catch (e: Exception) {
            if (activeSocket === socket) {
                DiagnosticsLog.warn("Session", "$peerName ($transportLabel) dropped: ${e.message}")
                _state.value = _state.value.copy(
                    connected = false,
                    transport = "Reconnecting...",
                    rttMs = null,
                    lastError = e.message
                )
                activeSocket = null
            }
        } finally {
            runCatching { socket.close() }
        }
    }

    private fun nextEnvelopeBuilder(): Envelope.Builder =
        Envelope.newBuilder()
            .setSeq(txSeq.getAndIncrement())
            .setAck(lastRxSeq)
            .setTimestampMs(System.currentTimeMillis())

    companion object {
        fun isTcpReachable(host: String, port: Int, timeoutMs: Int): Boolean =
            runCatching {
                java.net.Socket().use { s ->
                    s.connect(InetSocketAddress(host, port), timeoutMs)
                    true
                }
            }.getOrDefault(false)

        fun parsePairingUri(uri: String): PairingQrData? {
            if (!uri.startsWith("bridgerdroid://pair") && !uri.startsWith("birdgerdroid://pair")) return null
            val query = uri.substringAfter("data=", "")
            if (query.isBlank()) return null
            val decoded = URLDecoder.decode(query, "UTF-8")
            val json = JSONObject(decoded)
            val ipsArr = json.optJSONArray("ips")
            val ips = buildList {
                if (ipsArr != null) {
                    for (i in 0 until ipsArr.length()) {
                        add(ipsArr.getString(i))
                    }
                }
            }
            return PairingQrData(
                deviceId = json.getString("device_id"),
                name = json.optString("name", "Windows PC"),
                platform = json.optString("platform", "windows"),
                ips = ips,
                port = json.optInt("port", 53317),
                fp = json.getString("fp"),
                secret = json.getString("secret")
            )
        }
    }
}
