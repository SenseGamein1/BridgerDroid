package io.bridgerdroid.app.modules

object OtpParser {
    private val contextRegex = Regex(
        """(?i)\b(otp|one[\s-]*time|verification|verify|passcode|pass[\s-]*code|auth(?:entication)?|2fa|security\s*code|login\s*code|pin\s*(?:is|:)|code\s*(?:is|:))\b"""
    )
    private val excludeAmountRegex = Regex(
        """(?i)(?:rs\.?|inr|usd|\$|€|£)\s*\d[\d,]*(?:\.\d+)?"""
    )
    private val numericOtpRegex = Regex("""(?<![\d.,:/-])\b(\d{4,8})\b(?![\d.,:/-])""")
    private val alphaOtpRegex = Regex("""\b([A-Z0-9]{6,8})\b""")

    data class ParsedOtp(
        val code: String,
        val sender: String,
        val preview: String
    )

    fun extractOtp(sender: String, title: String, body: String): ParsedOtp? {
        val combined = "$title\n$body".trim()
        if (combined.isBlank()) return null
        if (!contextRegex.containsMatchIn(combined)) return null

        // Strip currency amounts so INR/USD figures aren't mistaken for OTPs
        val sanitized = excludeAmountRegex.replace(combined, " ")

        val numericMatch = numericOtpRegex.findAll(sanitized)
            .map { it.groupValues[1] }
            .firstOrNull { candidate ->
                // Reject obvious years like 2024..2030 when standalone unless length != 4 or explicit
                !(candidate.length == 4 && candidate.startsWith("20") && candidate.toIntOrNull() in 2020..2035)
            }

        val code = numericMatch ?: alphaOtpRegex.findAll(sanitized)
            .map { it.groupValues[1] }
            .firstOrNull { tok -> tok.any { it.isDigit() } && tok.any { it.isLetter() } }
            ?: return null

        val cleanSender = sender.ifBlank { title.ifBlank { "SMS / Notification" } }
        val preview = combined.replace('\n', ' ').take(120)
        return ParsedOtp(code = code, sender = cleanSender, preview = preview)
    }
}
