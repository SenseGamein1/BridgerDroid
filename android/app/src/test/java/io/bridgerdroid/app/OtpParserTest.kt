package io.bridgerdroid.app

import io.bridgerdroid.app.modules.OtpParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class OtpParserTest {
    @Test
    fun extractsIndianBankAndStandardOtps() {
        val bank = OtpParser.extractOtp(
            "HDFC Bank",
            "HDFC Alert",
            "Rs. 1,250.00 debited? No, 482910 is your OTP for login. Do not share."
        )
        assertNotNull(bank)
        assertEquals("482910", bank!!.code)

        val alpha = OtpParser.extractOtp(
            "Auth",
            "Verification Code",
            "Use passcode AB79K2 to sign in to your account."
        )
        assertNotNull(alpha)
        assertEquals("AB79K2", alpha!!.code)
    }

    @Test
    fun ignoresPlainAmountsWithoutOtpContext() {
        val normal = OtpParser.extractOtp(
            "Bank",
            "Transaction",
            "You spent Rs. 4500 at Cafe Coffee Day on 18-12-2026."
        )
        assertNull(normal)
    }
}
