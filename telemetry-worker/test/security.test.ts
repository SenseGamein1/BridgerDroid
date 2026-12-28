import test from "node:test";
import assert from "node:assert/strict";
import {
  createAdminCookie,
  createCspNonce,
  escapeHtml,
  hasBlockedContent,
  isWithinQuietHours,
  nonNegInt,
  sanitizeHeaderValue,
  securityHeaders,
  sha256Hex,
  timingSafeEqual,
  verifyAdminCookie,
  verifyPow,
} from "../src/security.ts";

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

test("quiet hours wrap cleanly across midnight IST", () => {
  assert.equal(isWithinQuietHours(23, 23, 8), true);
  assert.equal(isWithinQuietHours(3, 23, 8), true);
  assert.equal(isWithinQuietHours(8, 23, 8), false);
  assert.equal(isWithinQuietHours(14, 23, 8), false);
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
