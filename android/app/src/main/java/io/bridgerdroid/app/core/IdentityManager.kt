package io.bridgerdroid.app.core

import android.content.Context
import android.os.Build
import android.util.Base64
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.ECGenParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Date
import java.util.UUID
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

data class TrustedHost(
    val deviceId: String,
    val deviceName: String,
    val platform: String,
    val spkiSha256: String,
    val lastIp: String,
    val port: Int
)

class IdentityManager(private val filesDir: File) {
    val deviceId: String
    val deviceName: String
    val spkiSha256: String
    private val certificate: X509Certificate
    private val privateKey: PrivateKey

    private val peersFile = File(filesDir, "trusted_peers.json")
    private val trustedPeers = LinkedHashMap<String, TrustedHost>()

    init {
        filesDir.mkdirs()
        val idFile = File(filesDir, "identity.json")
        if (idFile.exists()) {
            val json = JSONObject(idFile.readText())
            deviceId = json.getString("device_id")
            deviceName = json.getString("device_name")
            val certBytes = Base64.decode(json.getString("cert_der_b64"), Base64.NO_WRAP)
            val keyBytes = Base64.decode(json.getString("key_pkcs8_b64"), Base64.NO_WRAP)
            certificate = CertificateFactory.getInstance("X.509")
                .generateCertificate(ByteArrayInputStream(certBytes)) as X509Certificate
            privateKey = KeyFactory.getInstance("EC")
                .generatePrivate(PKCS8EncodedKeySpec(keyBytes))
            spkiSha256 = spkiFingerprint(certificate)
        } else {
            deviceId = UUID.randomUUID().toString()
            deviceName = "${Build.MANUFACTURER} ${Build.MODEL}".trim()
                .ifEmpty { "Android Device" }

            val kpg = KeyPairGenerator.getInstance("EC")
            kpg.initialize(ECGenParameterSpec("secp256r1"), SecureRandom())
            val kp = kpg.generateKeyPair()

            val now = System.currentTimeMillis()
            val notBefore = Date(now - 86_400_000L)
            val notAfter = Date(now + 10L * 365L * 86_400_000L)
            val dn = X500Name("CN=BridgerDroid-$deviceId")
            val serial = BigInteger(64, SecureRandom())
            val builder = JcaX509v3CertificateBuilder(
                dn, serial, notBefore, notAfter, dn, kp.public
            )
            val signer = JcaContentSignerBuilder("SHA256withECDSA")
                .build(kp.private)
            val holder = builder.build(signer)
            certificate = CertificateFactory.getInstance("X.509")
                .generateCertificate(ByteArrayInputStream(holder.encoded)) as X509Certificate
            privateKey = kp.private
            spkiSha256 = spkiFingerprint(certificate)

            val json = JSONObject().apply {
                put("device_id", deviceId)
                put("device_name", deviceName)
                put("cert_der_b64", Base64.encodeToString(certificate.encoded, Base64.NO_WRAP))
                put("key_pkcs8_b64", Base64.encodeToString(privateKey.encoded, Base64.NO_WRAP))
                put("spki_sha256", spkiSha256)
            }
            idFile.writeText(json.toString())
        }
        loadTrustedPeers()
    }

    @Synchronized
    private fun loadTrustedPeers() {
        if (!peersFile.exists()) return
        runCatching {
            val arr = JSONArray(peersFile.readText())
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val host = TrustedHost(
                    deviceId = o.getString("device_id"),
                    deviceName = o.getString("device_name"),
                    platform = o.optString("platform", "windows"),
                    spkiSha256 = o.getString("spki_sha256"),
                    lastIp = o.optString("last_ip", ""),
                    port = o.optInt("port", 53317)
                )
                trustedPeers[host.deviceId] = host
            }
        }
    }

    @Synchronized
    fun saveTrustedPeer(host: TrustedHost) {
        trustedPeers[host.deviceId] = host
        persistPeers()
    }

    @Synchronized
    fun removePeer(deviceId: String) {
        trustedPeers.remove(deviceId)
        persistPeers()
    }

    @Synchronized
    fun listTrustedPeers(): List<TrustedHost> = trustedPeers.values.toList()

    @Synchronized
    fun isTrustedFingerprint(fp: String): Boolean =
        trustedPeers.values.any { it.spkiSha256.equals(fp, ignoreCase = true) }

    private fun persistPeers() {
        val arr = JSONArray()
        for (p in trustedPeers.values) {
            arr.put(JSONObject().apply {
                put("device_id", p.deviceId)
                put("device_name", p.deviceName)
                put("platform", p.platform)
                put("spki_sha256", p.spkiSha256)
                put("last_ip", p.lastIp)
                put("port", p.port)
            })
        }
        peersFile.writeText(arr.toString())
    }

    fun buildSslContext(expectedFingerprint: String?): SSLContext {
        val ks = KeyStore.getInstance(KeyStore.getDefaultType()).apply {
            load(null, null)
            setKeyEntry("bridgerdroid", privateKey, charArrayOf(), arrayOf(certificate))
        }
        val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply {
            init(ks, charArrayOf())
        }

        val trustManager = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {}
            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                val leaf = chain?.firstOrNull()
                    ?: throw java.security.cert.CertificateException("Empty server certificate chain")
                val actualFp = spkiFingerprint(leaf)
                if (!expectedFingerprint.isNullOrBlank()) {
                    if (!actualFp.equals(expectedFingerprint, ignoreCase = true)) {
                        val subject = leaf.subjectX500Principal?.name.orEmpty()
                        val hint = if (!subject.contains("BridgerDroid", ignoreCase = true)) {
                            "Port conflict: another app (such as LocalSend) is using this port. Close it or update BridgerDroid Desktop to v3.5.0+."
                        } else {
                            "Pinned fingerprint mismatch: generate a fresh QR code on Desktop and retry."
                        }
                        throw java.security.cert.CertificateException(hint)
                    }
                } else {
                    val emptyTrusted: Boolean
                    val trustedMatch: Boolean
                    synchronized(this@IdentityManager) {
                        emptyTrusted = trustedPeers.isEmpty()
                        trustedMatch = isTrustedFingerprint(actualFp)
                    }
                    if (!emptyTrusted && !trustedMatch) {
                        throw java.security.cert.CertificateException(
                            "Untrusted server certificate ($actualFp); pair with the 6-digit PIN or QR code first."
                        )
                    }
                }
            }

            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }

        val ctx = SSLContext.getInstance("TLS")
        ctx.init(kmf.keyManagers, arrayOf<TrustManager>(trustManager), SecureRandom())
        return ctx
    }

    companion object {
        private val KNOWN_MODELS = mapOf(
            "SM-E426B" to "Galaxy F42 5G",
            "SM-S918B" to "Galaxy S23 Ultra",
            "SM-S928B" to "Galaxy S24 Ultra",
            "SM-S921B" to "Galaxy S24",
            "SM-S911B" to "Galaxy S23",
            "SM-A546B" to "Galaxy A54 5G",
            "SM-A556B" to "Galaxy A55 5G",
            "SM-A346B" to "Galaxy A34 5G",
            "SM-M346B" to "Galaxy M34 5G",
            "SM-F946B" to "Galaxy Z Fold5",
            "SM-F731B" to "Galaxy Z Flip5",
            "CPH2449" to "OnePlus 11",
            "CPH2573" to "OnePlus 12",
            "NE2215" to "OnePlus 10 Pro"
        )

        fun friendlyDeviceName(raw: String?): String {
            if (raw.isNullOrBlank()) return "Android Device"
            val upper = raw.uppercase()
            for ((code, label) in KNOWN_MODELS) {
                if (upper.contains(code)) return label
            }
            return raw
        }

        fun spkiFingerprint(cert: X509Certificate): String {
            val digest = MessageDigest.getInstance("SHA-256").digest(cert.publicKey.encoded)
            return digest.joinToString("") { "%02x".format(it) }
        }

        fun fromContext(context: Context): IdentityManager = IdentityManager(context.filesDir)
    }
}
