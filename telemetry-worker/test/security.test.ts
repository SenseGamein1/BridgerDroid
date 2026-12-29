import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import {
  createAdminCookie,
  createCspNonce,
  escapeHtml,
  hasBlockedContent,
  isWithinQuietHours,
  nonNegInt,
  normalizeSecret,
  sanitizeHeaderValue,
  securityHeaders,
  sha256Hex,
  timingSafeEqual,
  verifyAdminCookie,
  verifyPow,
} from "../src/security.ts";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./security" && context.parentURL?.endsWith("/src/ui.ts")) {
      return nextResolve("./security.ts", context);
    }
    return nextResolve(specifier, context);
  },
});

const { renderAdminPage, renderHomePage } = await import("../src/ui.ts");

test("escapeHtml neutralizes XSS vectors", () => {
  assert.equal(escapeHtml(`<script>alert("x")</script>`), "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
});

test("timingSafeEqual matches exact secrets only", () => {
  assert.equal(timingSafeEqual("supersecret123", "supersecret123"), true);
  assert.equal(timingSafeEqual("supersecret123", "supersecret124"), false);
  assert.equal(timingSafeEqual("short", "longer"), false);
});

test("HMAC admin cookie signs, verifies, and rejects tampering", async () => {
  const secret = "test-admin-secret-very-strong";
  const setCookie = await createAdminCookie(secret, 600);
  const pair = setCookie.split(";")[0];
  assert.equal(await verifyAdminCookie(pair, secret), true);
  assert.equal(await verifyAdminCookie(pair, "wrong-secret"), false);
  assert.equal(await verifyAdminCookie(pair.slice(0, -2) + "ff", secret), false);
});

test("client proof-of-work verification works", async () => {
  const challenge = "123456";
  let found = "";
  for (let i = 0; i < 50000; i++) {
    const h = await sha256Hex(`${challenge}:${i}`);
    if (h.startsWith("000")) {
      found = String(i);
      break;
    }
  }
  assert.ok(found.length > 0);
  assert.equal(await verifyPow(challenge, found, 12), true);
  assert.equal(await verifyPow(challenge, "bad", 12), false);
});

test("blocked content filter catches javascript: and phishing shorteners", () => {
  assert.ok(hasBlockedContent("click javascript:alert(1)"));
  assert.ok(hasBlockedContent("visit https://bit.ly/evil"));
  assert.equal(hasBlockedContent("BridgerDroid works great on Pixel 8!"), null);
});

test("normalizeSecret trims whitespace and cookie accepts >= 8 char secrets", async () => {
  assert.equal(normalizeSecret("  mysecret \r\n"), "mysecret");
  assert.equal(normalizeSecret(undefined), "");
  const padded = "  secret89  ";
  const setCookie = await createAdminCookie(padded, 600);
  const pair = setCookie.split(";")[0];
  assert.equal(await verifyAdminCookie(pair, "secret89"), true);
  assert.equal(await verifyAdminCookie(pair, "  secret89\n"), true);
  assert.equal(await verifyAdminCookie(pair, "short7!"), false);
  const shortCookie = await createAdminCookie("short7!", 600);
  assert.equal(await verifyAdminCookie(shortCookie.split(";")[0], "short7!"), false);
});

test("quiet hours wrap cleanly across midnight IST and disable when start === end", () => {
  assert.equal(isWithinQuietHours(23, 23, 8), true);
  assert.equal(isWithinQuietHours(3, 23, 8), true);
  assert.equal(isWithinQuietHours(8, 23, 8), false);
  assert.equal(isWithinQuietHours(14, 23, 8), false);
  assert.equal(isWithinQuietHours(0, 12, 12), false);
  assert.equal(isWithinQuietHours(12, 12, 12), false);
  assert.equal(isWithinQuietHours(23, 0, 0), false);
});

test("CSP nonce eliminates unsafe-inline from script-src", () => {
  const nonce = createCspNonce();
  assert.ok(nonce.length >= 16);
  const h = securityHeaders(null, null, nonce, false);
  assert.ok(h["Content-Security-Policy"].includes(`script-src 'self' 'nonce-${nonce}'`));
  assert.ok(!h["Content-Security-Policy"].includes("script-src 'self' 'unsafe-inline'"));
});

test("sanitizeHeaderValue strips CRLF and nonNegInt clamps bad values", () => {
  assert.equal(sanitizeHeaderValue("Hello\r\nInjected: 1"), "Hello Injected: 1");
  assert.equal(nonNegInt(-5), 0);
  assert.equal(nonNegInt(NaN), 0);
  assert.equal(nonNegInt(42.9), 42);
});

test("renderHomePage includes Windows 10/11, macOS .dmg, Linux, and Play-Protect-clean APK copy", () => {
  const html = renderHomePage(
    "BridgerBase",
    "3.5.1",
    "https://example.com/BridgerDroid-3.5.1.exe",
    "https://example.com/BridgerDroid-3.5.1-standard.apk",
    "https://example.com/BridgerDroid-3.5.1.dmg",
    "SenseGamein1/BridgerDroid",
    "test-nonce-123",
    120,
    45,
    "https://bridgerbase.example.com",
    "https://example.com/BridgerDroid-3.5.1-full.apk",
    "https://example.com/BridgerDroid-3.5.1.AppImage"
  );
  assert.ok(html.includes("Download for Windows 10 / 11"));
  assert.ok(html.includes("Windows 10/11, macOS &amp; Android"));
  assert.ok(html.includes("Your Android phone, native to Windows 10 / 11."));
  assert.ok(html.includes("Any Windows 10 / 11 PC"));
  assert.ok(html.includes("Win 10 &amp; 11 · Built-in"));
  assert.ok(html.includes("Download for macOS (.dmg)"));
  assert.ok(html.includes("https://example.com/BridgerDroid-3.5.1.dmg"));
  assert.ok(html.includes("https://example.com/BridgerDroid-3.5.1-standard.apk"));
  assert.ok(html.includes("https://example.com/BridgerDroid-3.5.1-full.apk"));
  assert.ok(html.includes("https://example.com/BridgerDroid-3.5.1.AppImage"));
  assert.ok(html.includes("Play-Protect Clean Standard APK"));
  assert.ok(html.includes("SHA-256"));
  assert.ok(html.includes("Standard APK"));
  assert.ok(html.includes("Full APK"));
  assert.ok(html.includes("Zero Cloud Relay"));
  assert.ok(html.includes(`<div class="metric-val">120</div><div class="metric-label">Real Downloads</div>`));
  assert.ok(html.includes(`<div class="metric-val">45</div><div class="metric-label">GitHub Stars</div>`));
  assert.ok(!html.includes("Download for Windows 11<"));
});

test("renderAdminPage renders owner-only hardened console with CSP nonce", () => {
  const html = renderAdminPage("BridgerBase", "nonce-abc");
  assert.ok(html.includes("Owner Protected Console"));
  assert.ok(html.includes("CSRF Locked"));
  assert.ok(html.includes(`nonce="nonce-abc"`));
});

test("renderHomePage escapes dynamic inputs against raw HTML injection", () => {
  const xss = `<script>alert("xss")</script>`;
  const html = renderHomePage(
    "BridgerBase",
    `3.5.0${xss}`,
    `https://example.com/a.exe?q=${xss}`,
    `https://example.com/a.apk?q=${xss}`,
    `https://example.com/a.dmg?q=${xss}`,
    `owner/${xss}`,
    `n"${xss}`,
    10,
    5,
    `https://origin.example/${xss}`
  );
  assert.ok(!html.includes(xss));
  assert.ok(html.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"));
});
