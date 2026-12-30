/**
 * Safe WebCodecs H.264 codec string helpers.
 * Strictly validates SPS profile/level bytes and probes VideoDecoder.isConfigSupported()
 * so malformed or ambiguous codec strings never fail with "Unknown or ambiguous codec name".
 */
const VALID_PROFILES = new Set([0x42, 0x4d, 0x58, 0x64, 0x6e, 0x7a, 0xf4]);
const FALLBACK_CODECS = [
  "avc1.42e01f",
  "avc1.42001e",
  "avc1.42e028",
  "avc1.42e02a",
  "avc1.4d001f",
  "avc1.4d0028",
  "avc1.64001f",
  "avc1.640028",
  "avc1.64002a",
];

export function extractValidAvcCodec(bytes: Uint8Array): string | null {
  for (let i = 0; i + 7 < bytes.length; i++) {
    const startLen =
      bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1
        ? 3
        : bytes[i] === 0 &&
          bytes[i + 1] === 0 &&
          bytes[i + 2] === 0 &&
          bytes[i + 3] === 1
        ? 4
        : 0;
    if (
      startLen > 0 &&
      (bytes[i + startLen] & 0x80) === 0 &&
      (bytes[i + startLen] & 0x1f) === 7
    ) {
      const profile = bytes[i + startLen + 1];
      const compat = bytes[i + startLen + 2];
      const level = bytes[i + startLen + 3];
      if (!VALID_PROFILES.has(profile) || level < 0x0a || level > 0x3e) {
        continue;
      }
      const p = profile.toString(16).padStart(2, "0");
      const c = compat.toString(16).padStart(2, "0");
      const l = level.toString(16).padStart(2, "0");
      return `avc1.${p}${c}${l}`;
    }
  }
  return null;
}

export function buildCodecCandidates(preferred?: string | null): string[] {
  const out: string[] = [];
  if (preferred && /^avc1\.[0-9a-f]{6}$/.test(preferred)) {
    out.push(preferred);
  }
  for (const c of FALLBACK_CODECS) {
    if (!out.includes(c)) out.push(c);
  }
  return out;
}

export async function pickSupportedAvcConfig(
  preferred: string | null | undefined,
  preferSoftware: boolean
): Promise<VideoDecoderConfig | null> {
  if (typeof VideoDecoder === "undefined") return null;
  const codecs = buildCodecCandidates(preferred);
  const hwOrder: HardwareAcceleration[] = preferSoftware
    ? ["prefer-software", "no-preference"]
    : ["no-preference", "prefer-software"];
  for (const hw of hwOrder) {
    for (const codec of codecs) {
      const cfg: VideoDecoderConfig = {
        codec,
        optimizeForLatency: true,
        hardwareAcceleration: hw,
      };
      try {
        const res = await VideoDecoder.isConfigSupported(cfg);
        if (res.supported) return cfg;
      } catch {
        // try next candidate
      }
    }
  }
  return null;
}
