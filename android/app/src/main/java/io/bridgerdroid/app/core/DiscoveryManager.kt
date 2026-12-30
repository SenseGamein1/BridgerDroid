package io.bridgerdroid.app.core

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress

data class DiscoveredHost(
    val deviceId: String,
    val deviceName: String,
    val platform: String,
    val ip: String,
    val port: Int,
    val spkiSha256: String,
    val lastSeenMs: Long
)

class DiscoveryManager(
    private val context: Context,
    private val ownDeviceId: String
) {
    private val _hosts = MutableStateFlow<List<DiscoveredHost>>(emptyList())
    val hosts: StateFlow<List<DiscoveredHost>> = _hosts.asStateFlow()

    private val map = LinkedHashMap<String, DiscoveredHost>()
    private var nsdManager: NsdManager? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null
    private var multicastLock: WifiManager.MulticastLock? = null
    private var udpJob: Job? = null
    private var udpSocket: DatagramSocket? = null

    fun start(scope: CoroutineScope, port: Int = 53317) {
        stop()
        startNsd()
        startUdpListener(scope, port)
    }

    fun stop() {
        runCatching {
            discoveryListener?.let { nsdManager?.stopServiceDiscovery(it) }
        }
        discoveryListener = null
        runCatching {
            if (multicastLock?.isHeld == true) multicastLock?.release()
        }
        multicastLock = null
        udpJob?.cancel()
        udpJob = null
        runCatching { udpSocket?.close() }
        udpSocket = null
    }

    private fun startNsd() {
        val mgr = context.getSystemService(Context.NSD_SERVICE) as? NsdManager ?: return
        nsdManager = mgr

        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        runCatching {
            multicastLock = wifi?.createMulticastLock("bridgerdroid_mdns")?.apply {
                setReferenceCounted(false)
                acquire()
            }
        }

        val listener = object : NsdManager.DiscoveryListener {
            override fun onStartDiscoveryFailed(serviceType: String?, errorCode: Int) {
                DiagnosticsLog.warn("Discovery", "NSD start failed ($errorCode)")
            }

            override fun onStopDiscoveryFailed(serviceType: String?, errorCode: Int) {}
            override fun onDiscoveryStarted(serviceType: String?) {
                DiagnosticsLog.info("Discovery", "mDNS browsing $serviceType")
            }

            override fun onDiscoveryStopped(serviceType: String?) {}
            override fun onServiceLost(serviceInfo: NsdServiceInfo?) {}

            override fun onServiceFound(serviceInfo: NsdServiceInfo?) {
                if (serviceInfo == null) return
                fun handleResolved(resolved: NsdServiceInfo, hostAddr: String?) {
                    val ip = hostAddr ?: return
                    val attrs = resolved.attributes
                    val devId = attrs["id"]?.decodeToString().orEmpty()
                    if (devId.isBlank() || devId == ownDeviceId) return
                    val name = attrs["name"]?.decodeToString() ?: resolved.serviceName
                    val plat = attrs["platform"]?.decodeToString() ?: "windows"
                    val fp = attrs["fp"]?.decodeToString().orEmpty()
                    upsert(
                        DiscoveredHost(
                            deviceId = devId,
                            deviceName = name,
                            platform = plat,
                            ip = ip,
                            port = resolved.port,
                            spkiSha256 = fp,
                            lastSeenMs = System.currentTimeMillis()
                        )
                    )
                }
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    val cb = object : NsdManager.ServiceInfoCallback {
                        override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) {}
                        override fun onServiceUpdated(resolved: NsdServiceInfo) {
                            val ip = resolved.hostAddresses.firstOrNull { it is java.net.Inet4Address }?.hostAddress
                                ?: resolved.hostAddresses.firstOrNull()?.hostAddress
                            handleResolved(resolved, ip)
                            runCatching { mgr.unregisterServiceInfoCallback(this) }
                        }
                        override fun onServiceLost() {}
                        override fun onServiceInfoCallbackUnregistered() {}
                    }
                    runCatching { mgr.registerServiceInfoCallback(serviceInfo, java.util.concurrent.Executors.newSingleThreadExecutor(), cb) }
                } else {
                    @Suppress("DEPRECATION")
                    mgr.resolveService(serviceInfo, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(info: NsdServiceInfo?, errorCode: Int) {}
                        override fun onServiceResolved(resolved: NsdServiceInfo?) {
                            if (resolved == null) return
                            @Suppress("DEPRECATION")
                            handleResolved(resolved, resolved.host?.hostAddress)
                        }
                    })
                }
            }
        }
        discoveryListener = listener
        runCatching {
            mgr.discoverServices("_bridgerdroid._tcp.", NsdManager.PROTOCOL_DNS_SD, listener)
        }
    }

    private fun startUdpListener(scope: CoroutineScope, port: Int) {
        udpJob = scope.launch(Dispatchers.IO) {
            runCatching {
                val sock = DatagramSocket(port, InetAddress.getByName("0.0.0.0")).apply {
                    broadcast = true
                    reuseAddress = true
                }
                udpSocket = sock
                DiagnosticsLog.info("Discovery", "UDP discovery listening on :$port")
                val buf = ByteArray(2048)
                val packet = DatagramPacket(buf, buf.size)
                while (isActive) {
                    sock.receive(packet)
                    val text = String(packet.data, 0, packet.length, Charsets.UTF_8)
                    val json = runCatching { JSONObject(text) }.getOrNull() ?: continue
                    val devId = json.optString("device_id")
                    if (devId.isBlank() || devId == ownDeviceId) continue
                    val ip = packet.address.hostAddress ?: continue
                    upsert(
                        DiscoveredHost(
                            deviceId = devId,
                            deviceName = json.optString("device_name", "PC"),
                            platform = json.optString("platform", "windows"),
                            ip = ip,
                            port = json.optInt("port", port),
                            spkiSha256 = json.optString("fp"),
                            lastSeenMs = System.currentTimeMillis()
                        )
                    )
                }
            }.onFailure { err ->
                if (isActive) {
                    DiagnosticsLog.warn("Discovery", "UDP listener stopped: ${err.message}")
                }
            }
        }
    }

    @Synchronized
    private fun upsert(host: DiscoveredHost) {
        val isNew = !map.containsKey(host.deviceId)
        map[host.deviceId] = host
        if (isNew) {
            DiagnosticsLog.info("Discovery", "Found PC ${host.deviceName} at ${host.ip}:${host.port}")
        }
        val now = System.currentTimeMillis()
        val iter = map.entries.iterator()
        while (iter.hasNext()) {
            if (now - iter.next().value.lastSeenMs > 30_000L) iter.remove()
        }
        _hosts.value = map.values.toList()
    }
}
