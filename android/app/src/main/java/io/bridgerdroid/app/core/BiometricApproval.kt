package io.bridgerdroid.app.core

import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import androidx.core.content.ContextCompat

/**
 * Lightweight zero-dependency step-up confirmation using Android's framework BiometricPrompt.
 * Used before executing high-impact PC Dock commands (restart, shutdown, confirm=true PowerShell).
 */
object BiometricApproval {
    fun request(
        context: Context,
        title: String,
        subtitle: String,
        onApproved: () -> Unit,
        onCancelled: (String) -> Unit = {}
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            onApproved()
            return
        }
        runCatching {
            val builder = BiometricPrompt.Builder(context)
                .setTitle(title)
                .setSubtitle(subtitle)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                builder.setAllowedAuthenticators(
                    BiometricManager.Authenticators.BIOMETRIC_WEAK or
                        BiometricManager.Authenticators.DEVICE_CREDENTIAL
                )
            } else {
                builder.setNegativeButton(
                    "Cancel",
                    ContextCompat.getMainExecutor(context)
                ) { _, _ -> onCancelled("Cancelled") }
            }
            val prompt = builder.build()
            prompt.authenticate(
                CancellationSignal(),
                ContextCompat.getMainExecutor(context),
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) {
                        onApproved()
                    }

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) {
                        onCancelled(errString?.toString().orEmpty())
                    }
                }
            )
        }.onFailure {
            // Device has no biometric hardware or lockscreen enrolled — allow direct confirmation.
            onApproved()
        }
    }
}
