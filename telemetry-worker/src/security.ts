export interface Env {
  DB: D1Database;
  SITE_NAME?: string;
  GITHUB_REPO?: string;
  GITHUB_TOKEN?: string;
  ADMIN_SECRET?: string;
  METRICS_WEBHOOK_SECRET?: string;
  WA_PHONE?: string;
  CALLMEBOT_KEY?: string;
  NTFY_TOPIC?: string;
  NTFY_URL?: string;
  NTFY_TOKEN?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  DISCORD_WEBHOOK_URL?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
}

const enc = new TextEncoder();

export function createCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += String.fromCharCode(b);
  return btoa(out);
}

export function securityHeaders(
  origin?: string | null,
  allowOrigin?: string | null,
  cspNonce?: string | null,
  turnstileEnabled = false
): Record<string, string> {
  const scriptSrc = cspNonce
    ? `'self' 'nonce-${cspNonce}'${turnstileEnabled ? " https://challenges.cloudflare.com" : ""}`
    : "'self'";
  const frameSrc = turnstileEnabled ? " frame-src https://challenges.cloudflare.com;" : "";
  const h: Record<string, string> = {
    "Content-Security-Policy":
      `default-src 'self'; img-src 'self' data: https://raw.githubusercontent.com; style-src 'self' 'unsafe-inline'; script-src ${scriptSrc}; connect-src 'self';${frameSrc} frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  };
  if (allowOrigin) {
    h["Access-Control-Allow-Origin"] = allowOrigin;
    h["Access-Control-Allow-Methods"] = "GET,POST,PATCH,DELETE,OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type,X-Session-Token,X-Metrics-Secret";
    h["Vary"] = "Origin";
  } else if (origin && (origin.startsWith("tauri://") || origin === "http://tauri.localhost" || origin === "https://tauri.localhost")) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "GET,POST,OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type,X-Session-Token";
    h["Vary"] = "Origin";
  }
  return h;
}

export function jsonRes(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function clampStr(input: unknown, maxLen: number): string {
  if (typeof input !== "string") return "";
  return input.trim().slice(0, maxLen);
}

/** Constant-time byte comparison to prevent timing side-channels on secrets/HMACs. */
export function timingSafeEqual(a: string, b: string): boolean {
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacSignHex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function normalizeSecret(s?: string): string {
  return (s ?? "").trim();
}

export async function createAdminCookie(secret: string, ttlSec = 43200): Promise<string> {
  const keySecret = normalizeSecret(secret);
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const nonceBytes = new Uint8Array(12);
  crypto.getRandomValues(nonceBytes);
  const nonce = [...nonceBytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const payload = `${exp}.${nonce}`;
  const sig = await hmacSignHex(keySecret, payload);
  return `bd_admin=${payload}.${sig}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${ttlSec}`;
}

export async function verifyAdminCookie(cookieHeader: string | null, secret: string | undefined): Promise<boolean> {
  const keySecret = normalizeSecret(secret);
  if (!cookieHeader || keySecret.length < 8) return false;
  const m = cookieHeader.match(/(?:^|;\s*)bd_admin=([0-9]+\.[a-f0-9]+\.[a-f0-9]+)/);
  if (!m) return false;
  const parts = m[1].split(".");
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = await hmacSignHex(keySecret, `${expStr}.${nonce}`);
  return timingSafeEqual(sig, expected);
}

/** Lightweight client SHA-256 proof-of-work check (12 leading zero bits = ~4ms on phone, slows bots). */
export async function verifyPow(challenge: string, nonce: string, zeroBits = 12): Promise<boolean> {
  if (!challenge || !nonce || nonce.length > 32) return false;
  const hex = await sha256Hex(`${challenge}:${nonce}`);
  const fullNibbles = Math.floor(zeroBits / 4);
  for (let i = 0; i < fullNibbles; i++) {
    if (hex[i] !== "0") return false;
  }
  return true;
}

const BLOCKED_PATTERNS = [
  /javascript:/i,
  /vbscript:/i,
  /data:text\/html/i,
  /\b(?:bit\.ly|tinyurl\.com|grabify\.link|iplogger\.org)\b/i,
];

const PROFANITY = [
  "nigger",
  "faggot",
  "kys",
];

export function hasBlockedContent(text: string): string | null {
  for (const rx of BLOCKED_PATTERNS) {
    if (rx.test(text)) return "Blocked suspicious or unsafe link";
  }
  const low = text.toLowerCase();
  for (const w of PROFANITY) {
    if (low.includes(w)) return "Message blocked by moderation filter";
  }
  return null;
}

export async function verifyTurnstile(token: string, secret?: string): Promise<boolean> {
  if (!secret) return true; // Optional plug-in
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    const resp = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
    });
    const json = (await resp.json()) as { success?: boolean };
    return Boolean(json.success);
  } catch {
    return false;
  }
}

export function todayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function currentIstHour(): number {
  const nowUtcMs = Date.now();
  const ist = new Date(nowUtcMs + 5.5 * 3600 * 1000);
  return ist.getUTCHours();
}

export function isWithinQuietHours(hour: number, startHour: number, endHour: number): boolean {
  if (startHour === endHour) return false;
  if (startHour < endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

export const ALLOWED_PLATFORMS = new Set(["win11", "android", "macos", "ios", "linux", "unknown"]);
export const ALLOWED_PAGES = new Set(["home", "chat", "feedback"]);
export const ALLOWED_SOURCES = new Set(["web", "win11", "android", "macos", "ios", "linux"]);
export const SEMVER_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-[a-zA-Z0-9.]{1,12})?$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function sanitizeHeaderValue(input: string, maxLen = 120): string {
  return input.replace(/[\r\n\x00-\x1f]+/g, " ").trim().slice(0, maxLen);
}

export function nonNegInt(v: unknown, max = 100_000_000): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.floor(n));
}
