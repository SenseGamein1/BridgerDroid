import { dispatchOwnerAlert, getAlertSettings } from "./alerts";
import {
  ALLOWED_PAGES,
  ALLOWED_PLATFORMS,
  ALLOWED_SOURCES,
  DATE_RE,
  Env,
  SEMVER_RE,
  clampStr,
  createAdminCookie,
  createCspNonce,
  hasBlockedContent,
  jsonRes,
  nonNegInt,
  securityHeaders,
  sha256Hex,
  timingSafeEqual,
  todayUtcDate,
  verifyAdminCookie,
  verifyPow,
  verifyTurnstile,
} from "./security";
import { FAVICON_SVG, renderAdminPage, renderChatPage, renderFeedbackPage, renderHomePage } from "./ui";

const ROOMS = new Set(["general", "help-and-setup", "deck-sharing", "feature-ideas"]);
const CATEGORIES = new Set(["crash", "bug", "feature", "help", "praise"]);

interface CachedRelease {
  tag_name: string;
  html_url: string;
  body: string;
  exe_url: string;
  apk_url: string;
  checksums_url: string;
}

async function getLatestReleaseCached(env: Env, ctx: ExecutionContext): Promise<CachedRelease> {
  const repo = env.GITHUB_REPO || "SenseGamein1/BridgerDroid";
  const fallback: CachedRelease = {
    tag_name: "v3.3.1",
    html_url: `https://github.com/${repo}/releases/latest`,
    body: "",
    exe_url: `https://github.com/${repo}/releases/latest`,
    apk_url: `https://github.com/${repo}/releases/latest`,
    checksums_url: `https://github.com/${repo}/releases/latest`,
  };
  const cacheKey = new Request(`https://cache.bridgerbase.local/latest/${repo}`);
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  if (hit) {
    return (await hit.json()) as CachedRelease;
  }
  try {
    const resp = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { "User-Agent": "BridgerBase-Worker" },
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return fallback;
    const raw = (await resp.json()) as {
      tag_name?: string;
      html_url?: string;
      body?: string;
      assets?: Array<{ name: string; browser_download_url: string }>;
    };
    const assets = raw.assets || [];
    const data: CachedRelease = {
      tag_name: raw.tag_name || fallback.tag_name,
      html_url: raw.html_url || fallback.html_url,
      body: (raw.body || "").slice(0, 800),
      exe_url: assets.find((a) => a.name.endsWith(".exe"))?.browser_download_url || fallback.html_url,
      apk_url: assets.find((a) => a.name.endsWith(".apk"))?.browser_download_url || fallback.html_url,
      checksums_url: assets.find((a) => a.name === "SHA256SUMS.txt")?.browser_download_url || fallback.html_url,
    };
    ctx.waitUntil(
      cache.put(
        cacheKey,
        new Response(JSON.stringify(data), {
          headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
        })
      )
    );
    return data;
  } catch {
    return fallback;
  }
}

async function checkRateLimit(db: D1Database, bucket: string, maxCount: number, windowSec: number): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const row = await db.prepare("SELECT count, reset_at FROM rate_limits WHERE bucket_key = ?").bind(bucket).first<{ count: number; reset_at: number }>();
  if (!row || row.reset_at <= now) {
    await db
      .prepare("INSERT INTO rate_limits (bucket_key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(bucket_key) DO UPDATE SET count = 1, reset_at = excluded.reset_at")
      .bind(bucket, now + windowSec)
      .run();
    return true;
  }
  if (row.count >= maxCount) return false;
  await db.prepare("UPDATE rate_limits SET count = count + 1 WHERE bucket_key = ?").bind(bucket).run();
  return true;
}

async function runRetentionCleanup(db: D1Database): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const cutoff = now - 90 * 86400;
  await db.prepare("DELETE FROM chat_messages WHERE created_at < ? AND is_pinned = 0").bind(cutoff).run();
  await db.prepare("DELETE FROM rate_limits WHERE reset_at < ?").bind(now).run();
  await db.prepare("DELETE FROM moderation_bans WHERE expires_at < ?").bind(now).run();
  for (const room of ROOMS) {
    await db
      .prepare(
        "DELETE FROM chat_messages WHERE room = ? AND is_pinned = 0 AND id NOT IN (SELECT id FROM chat_messages WHERE room = ? ORDER BY id DESC LIMIT 2000)"
      )
      .bind(room, room)
      .run();
  }
}

async function isBanned(db: D1Database, tokHash: string): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const row = await db
    .prepare("SELECT expires_at FROM moderation_bans WHERE session_token_hash = ?")
    .bind(tokHash)
    .first<{ expires_at: number }>();
  return Boolean(row && row.expires_at > now);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const origin = url.origin;
    const reqOrigin = request.headers.get("Origin");
    const hdrs = securityHeaders(reqOrigin, reqOrigin === origin ? origin : null);
    const siteName = env.SITE_NAME || "BridgerBase";
    const repo = env.GITHUB_REPO || "SenseGamein1/BridgerDroid";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: hdrs });
    }

    try {
      // === OFFICIAL FAVICON / BROWSER TAB LOGO ===
      if (request.method === "GET" && (path === "/favicon.svg" || path === "/favicon.ico")) {
        return new Response(FAVICON_SVG, {
          headers: {
            "Content-Type": "image/svg+xml; charset=utf-8",
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }

      // === PUBLIC HTML PAGES (nonce-protected strict CSP) ===
      if (request.method === "GET" && (path === "/" || path === "/index.html" || path === "/chat" || path === "/feedback" || path === "/admin")) {
        const nonce = createCspNonce();
        const pageHdrs = securityHeaders(reqOrigin, null, nonce, Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET));
        if (path === "/" || path === "/index.html") {
          const rel = await getLatestReleaseCached(env, ctx);
          const ver = rel.tag_name.replace(/^v/, "");
          const snap = await env.DB.prepare(
            "SELECT exe_downloads, apk_downloads, dmg_downloads, stars FROM github_snapshots ORDER BY date DESC LIMIT 1"
          )
            .first<{ exe_downloads: number; apk_downloads: number; dmg_downloads: number; stars: number }>()
            .catch(() => null);
          const totalDl = (snap?.exe_downloads || 0) + (snap?.apk_downloads || 0) + (snap?.dmg_downloads || 0);
          const stars = snap?.stars || 0;
          return new Response(
            renderHomePage(siteName, ver, rel.exe_url, rel.apk_url, repo, nonce, totalDl, stars, origin),
            {
              headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...pageHdrs },
            }
          );
        }
        if (path === "/chat") {
          return new Response(renderChatPage(siteName, nonce), {
            headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...pageHdrs },
          });
        }
        if (path === "/feedback") {
          return new Response(renderFeedbackPage(siteName, nonce), {
            headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...pageHdrs },
          });
        }
        return new Response(renderAdminPage(siteName, nonce), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...pageHdrs },
        });
      }

      // === PUBLIC ZERO-PII CHECK & UPDATE ENDPOINT ===
      if (request.method === "GET" && path === "/v1/check") {
        const rel = await getLatestReleaseCached(env, ctx);
        if (url.searchParams.get("ping") === "1") {
          const rawPlat = clampStr(url.searchParams.get("platform") || "unknown", 16).toLowerCase();
          const plat = ALLOWED_PLATFORMS.has(rawPlat) ? rawPlat : "unknown";
          const rawVer = clampStr(url.searchParams.get("v") || "0.0.0", 20);
          const ver = SEMVER_RE.test(rawVer) ? rawVer : "other";
          const isFirst = url.searchParams.get("first") === "1" ? 1 : 0;
          const day = todayUtcDate();
          ctx.waitUntil(
            env.DB.prepare(
              "INSERT INTO daily_stats (date, platform, version, active_count, new_installs) VALUES (?, ?, ?, 1, ?) ON CONFLICT(date, platform, version) DO UPDATE SET active_count = active_count + 1, new_installs = new_installs + excluded.new_installs"
            )
              .bind(day, plat, ver, isFirst)
              .run()
              .catch(() => {})
          );
        }
        return jsonRes(rel, 200, hdrs);
      }

      if (request.method === "GET" && path === "/v1/public-stats") {
        const snap = await env.DB.prepare("SELECT exe_downloads, apk_downloads, dmg_downloads, stars FROM github_snapshots ORDER BY date DESC LIMIT 1").first<{
          exe_downloads: number;
          apk_downloads: number;
          dmg_downloads: number;
          stars: number;
        }>();
        const total = (snap?.exe_downloads || 0) + (snap?.apk_downloads || 0) + (snap?.dmg_downloads || 0);
        return jsonRes({ total_downloads: total, stars: snap?.stars || 0 }, 200, { ...hdrs, "Cache-Control": "public, max-age=120" });
      }

      if (request.method === "POST" && path === "/v1/visit") {
        const b = (await request.json().catch(() => ({}))) as { page?: string; unique?: number };
        const rawPage = clampStr(b.page || "home", 24).toLowerCase();
        if (!ALLOWED_PAGES.has(rawPage)) return jsonRes({ ok: true }, 200, hdrs);
        const uniq = b.unique === 1 ? 1 : 0;
        const day = todayUtcDate();
        await env.DB.prepare(
          "INSERT INTO site_visits (date, page, views, unique_sessions) VALUES (?, ?, 1, ?) ON CONFLICT(date, page) DO UPDATE SET views = views + 1, unique_sessions = unique_sessions + excluded.unique_sessions"
        )
          .bind(day, rawPage, uniq)
          .run();
        return jsonRes({ ok: true }, 200, hdrs);
      }

      // === COMMUNITY CHAT ===
      if (request.method === "GET" && path === "/v1/chat") {
        const room = clampStr(url.searchParams.get("room") || "general", 24);
        if (!ROOMS.has(room)) return jsonRes({ error: "Invalid room" }, 400, hdrs);
        const sinceId = Math.max(0, Math.floor(Number(url.searchParams.get("since_id") || "0") || 0));
        if (sinceId === 0) {
          const pinned = (
            await env.DB.prepare(
              "SELECT id, room, nickname, device_tag, body, is_creator, is_pinned, reply_to_id, upvotes, created_at FROM chat_messages WHERE room = ? AND is_pinned = 1 ORDER BY id DESC LIMIT 5"
            )
              .bind(room)
              .all<{ id: number }>()
          ).results;
          const recent = (
            await env.DB.prepare(
              "SELECT id, room, nickname, device_tag, body, is_creator, is_pinned, reply_to_id, upvotes, created_at FROM chat_messages WHERE room = ? ORDER BY id DESC LIMIT 40"
            )
              .bind(room)
              .all<{ id: number }>()
          ).results.reverse();
          const seen = new Set(recent.map((m) => m.id));
          const merged = [...pinned.filter((p) => !seen.has(p.id)).reverse(), ...recent];
          return jsonRes({ messages: merged }, 200, hdrs);
        }
        const rows = (
          await env.DB.prepare(
            "SELECT id, room, nickname, device_tag, body, is_creator, is_pinned, reply_to_id, upvotes, created_at FROM chat_messages WHERE room = ? AND id > ? ORDER BY id ASC LIMIT 50"
          )
            .bind(room, sinceId)
            .all()
        ).results;
        return jsonRes({ messages: rows }, 200, hdrs);
      }

      if (request.method === "POST" && path === "/v1/chat") {
        const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        if (clampStr(b.hp, 10)) return jsonRes({ ok: true }, 200, hdrs); // Honeypot trap
        const room = clampStr(b.room, 24);
        const nickname = clampStr(b.nickname, 36);
        const deviceTag = clampStr(b.device_tag, 48);
        const body = clampStr(b.body, 2000);
        const replyNum = Number(b.reply_to_id);
        const replyTo = Number.isInteger(replyNum) && replyNum > 0 ? replyNum : null;
        if (!ROOMS.has(room) || !nickname || !body) return jsonRes({ error: "Invalid chat message" }, 400, hdrs);
        const block = hasBlockedContent(`${nickname} ${body}`);
        if (block) return jsonRes({ error: block }, 400, hdrs);
        if (!(await verifyPow(clampStr(b.pow_c, 24), clampStr(b.pow_n, 32)))) {
          return jsonRes({ error: "Anti-spam verification failed" }, 403, hdrs);
        }
        if (!(await verifyTurnstile(clampStr(b.turnstile, 2048), env.TURNSTILE_SECRET))) {
          return jsonRes({ error: "Captcha check failed" }, 403, hdrs);
        }
        const rawTok = request.headers.get("X-Session-Token") || "anon";
        const tokHash = (await sha256Hex(`bd-chat:${rawTok}`)).slice(0, 32);
        if (await isBanned(env.DB, tokHash)) return jsonRes({ error: "Session muted by moderation" }, 403, hdrs);
        if (!(await checkRateLimit(env.DB, `chat:${tokHash}`, 1, 5))) {
          return jsonRes({ error: "Please wait 5 seconds between messages" }, 429, hdrs);
        }
        const now = Math.floor(Date.now() / 1000);
        const res = await env.DB.prepare(
          "INSERT INTO chat_messages (room, nickname, device_tag, body, is_creator, is_pinned, reply_to_id, upvotes, session_token_hash, created_at) VALUES (?, ?, ?, ?, 0, 0, ?, 0, ?, ?)"
        )
          .bind(room, nickname, deviceTag, body, replyTo, tokHash, now)
          .run();
        ctx.waitUntil(
          dispatchOwnerAlert(env, origin, "chat", `#${room} · ${nickname}`, body).catch(() => {})
        );
        return jsonRes({ ok: true, id: res.meta.last_row_id }, 201, hdrs);
      }

      if (request.method === "POST" && path === "/v1/chat/upvote") {
        const b = (await request.json().catch(() => ({}))) as { id?: number };
        const id = Number(b.id || 0);
        if (!Number.isInteger(id) || id <= 0) return jsonRes({ error: "Bad id" }, 400, hdrs);
        const rawTok = request.headers.get("X-Session-Token") || "anon";
        const tokHash = (await sha256Hex(`up:${rawTok}:${id}`)).slice(0, 32);
        if (!(await checkRateLimit(env.DB, `up:${tokHash}`, 1, 86400))) {
          const cur = await env.DB.prepare("SELECT upvotes FROM chat_messages WHERE id = ?").bind(id).first<{ upvotes: number }>();
          return jsonRes({ upvotes: cur?.upvotes ?? 0 }, 200, hdrs);
        }
        await env.DB.prepare("UPDATE chat_messages SET upvotes = upvotes + 1 WHERE id = ?").bind(id).run();
        const cur = await env.DB.prepare("SELECT upvotes FROM chat_messages WHERE id = ?").bind(id).first<{ upvotes: number }>();
        return jsonRes({ upvotes: cur?.upvotes ?? 0 }, 200, hdrs);
      }

      // === FEEDBACK, BUGS & CRASH REPORTS ===
      if (request.method === "GET" && path === "/v1/roadmap") {
        const rows = (
          await env.DB.prepare(
            "SELECT id, category, status, message, created_at FROM feedback_items WHERE public_roadmap = 1 ORDER BY id DESC LIMIT 40"
          ).all()
        ).results;
        return jsonRes({ items: rows }, 200, { ...hdrs, "Cache-Control": "public, max-age=60" });
      }

      if (request.method === "POST" && path === "/v1/feedback") {
        const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        if (clampStr(b.hp, 10)) return jsonRes({ ok: true, id: 0 }, 200, hdrs);
        const category = clampStr(b.category || "bug", 24);
        const message = clampStr(b.message, 12000);
        const rawSource = clampStr(b.source || "web", 16).toLowerCase();
        const source = ALLOWED_SOURCES.has(rawSource) ? rawSource : "web";
        if (!CATEGORIES.has(category) || !message) return jsonRes({ error: "Category and message required" }, 400, hdrs);
        const block = hasBlockedContent(message);
        if (block) return jsonRes({ error: block }, 400, hdrs);
        if (source === "web" && !(await verifyPow(clampStr(b.pow_c, 24), clampStr(b.pow_n, 32)))) {
          return jsonRes({ error: "Anti-spam verification failed" }, 403, hdrs);
        }
        if (source === "web" && !(await verifyTurnstile(clampStr(b.turnstile, 2048), env.TURNSTILE_SECRET))) {
          return jsonRes({ error: "Captcha check failed" }, 403, hdrs);
        }
        const rawTok = request.headers.get("X-Session-Token") || `${source}-anon`;
        const tokHash = (await sha256Hex(`bd-fb:${rawTok}`)).slice(0, 32);
        if (await isBanned(env.DB, tokHash)) return jsonRes({ error: "Session muted by moderation" }, 403, hdrs);
        if (!(await checkRateLimit(env.DB, `fb:${tokHash}`, 3, 3600))) {
          return jsonRes({ error: "Rate limit reached (3 reports / hour)" }, 429, hdrs);
        }
        const deviceModel = clampStr(b.device_model, 100);
        const androidVer = clampStr(b.android_ver, 48);
        const windowsVer = clampStr(b.windows_ver, 80);
        const contact = clampStr(b.contact, 200);
        const crashLog = clampStr(b.crash_log, 20000);
        const now = Math.floor(Date.now() / 1000);
        const res = await env.DB.prepare(
          "INSERT INTO feedback_items (category, status, message, device_model, android_ver, windows_ver, contact, crash_log, source, public_roadmap, session_token_hash, created_at) VALUES (?, 'new', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)"
        )
          .bind(category, message, deviceModel, androidVer, windowsVer, contact, crashLog, source, tokHash, now)
          .run();
        const kind = category === "crash" ? "crash" : "feedback";
        const meta = [deviceModel, windowsVer, source].filter(Boolean).join(" · ");
        ctx.waitUntil(
          dispatchOwnerAlert(env, origin, kind, `${category.toUpperCase()}${meta ? ` (${meta})` : ""}`, message).catch(() => {})
        );
        return jsonRes({ ok: true, id: res.meta.last_row_id }, 201, hdrs);
      }

      // === SIGNED GITHUB METRICS WEBHOOK ===
      if (request.method === "POST" && path === "/v1/metrics/github") {
        const provided = request.headers.get("X-Metrics-Secret") || "";
        if (!env.METRICS_WEBHOOK_SECRET || !timingSafeEqual(provided, env.METRICS_WEBHOOK_SECRET)) {
          return jsonRes({ error: "Unauthorized" }, 401, hdrs);
        }
        const b = (await request.json().catch(() => ({}))) as {
          date?: string;
          exe_downloads?: number;
          apk_downloads?: number;
          dmg_downloads?: number;
          zip_downloads?: number;
          stars?: number;
          views_14d?: number;
          clones_14d?: number;
          per_version?: unknown;
        };
        const rawDate = clampStr(b.date || todayUtcDate(), 10);
        const date = DATE_RE.test(rawDate) ? rawDate : todayUtcDate();
        await env.DB.prepare(
          "INSERT INTO github_snapshots (date, exe_downloads, apk_downloads, dmg_downloads, zip_downloads, stars, views_14d, clones_14d, per_version_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET exe_downloads=excluded.exe_downloads, apk_downloads=excluded.apk_downloads, dmg_downloads=excluded.dmg_downloads, zip_downloads=excluded.zip_downloads, stars=excluded.stars, views_14d=excluded.views_14d, clones_14d=excluded.clones_14d, per_version_json=excluded.per_version_json"
        )
          .bind(
            date,
            nonNegInt(b.exe_downloads),
            nonNegInt(b.apk_downloads),
            nonNegInt(b.dmg_downloads),
            nonNegInt(b.zip_downloads),
            nonNegInt(b.stars),
            nonNegInt(b.views_14d),
            nonNegInt(b.clones_14d),
            JSON.stringify(b.per_version || {}).slice(0, 16000)
          )
          .run();
        return jsonRes({ ok: true, date }, 200, hdrs);
      }

      // === ADMIN LOGIN / LOGOUT ===
      if (request.method === "POST" && path === "/api/admin/login") {
        if (!(await checkRateLimit(env.DB, "admin_login_fail", 5, 900))) {
          return jsonRes({ error: "Too many attempts — locked for 15 minutes" }, 429, hdrs);
        }
        const b = (await request.json().catch(() => ({}))) as { secret?: string };
        const candidate = clampStr(b.secret, 256);
        if (!env.ADMIN_SECRET || env.ADMIN_SECRET.length < 16 || !timingSafeEqual(candidate, env.ADMIN_SECRET)) {
          return jsonRes({ error: "Invalid admin secret" }, 401, hdrs);
        }
        await env.DB.prepare("DELETE FROM rate_limits WHERE bucket_key = 'admin_login_fail'").run();
        const cookie = await createAdminCookie(env.ADMIN_SECRET);
        return jsonRes({ ok: true }, 200, { ...hdrs, "Set-Cookie": cookie });
      }
      if (request.method === "POST" && path === "/api/admin/logout") {
        return jsonRes({ ok: true }, 200, {
          ...hdrs,
          "Set-Cookie": "bd_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0",
        });
      }

      // === PROTECTED ADMIN API ===
      if (path.startsWith("/api/admin/")) {
        if (!(await verifyAdminCookie(request.headers.get("Cookie"), env.ADMIN_SECRET))) {
          return jsonRes({ error: "Unauthorized" }, 401, hdrs);
        }

        if (request.method === "GET" && path === "/api/admin/overview") {
          const today = todayUtcDate();
          const snap = await env.DB.prepare("SELECT * FROM github_snapshots ORDER BY date DESC LIMIT 1").first();
          const dauRows = (
            await env.DB.prepare(
              "SELECT date, SUM(active_count) as v, SUM(new_installs) as n FROM daily_stats GROUP BY date ORDER BY date DESC LIMIT 30"
            ).all<{ date: string; v: number; n: number }>()
          ).results.reverse();
          const siteRows = (
            await env.DB.prepare(
              "SELECT date, SUM(unique_sessions) as v FROM site_visits GROUP BY date ORDER BY date DESC LIMIT 30"
            ).all<{ date: string; v: number }>()
          ).results.reverse();
          const dauTodayRow = dauRows.find((r) => r.date === today);
          const siteTodayRow = siteRows.find((r) => r.date === today);
          const last7Dau = dauRows.slice(-7);
          const dau7Avg = last7Dau.length ? Math.round(last7Dau.reduce((a, b) => a + b.v, 0) / last7Dau.length) : 0;
          const site7 = siteRows.slice(-7).reduce((a, b) => a + b.v, 0);
          const feedback = (
            await env.DB.prepare("SELECT id, category, status, message, device_model, android_ver, windows_ver, contact, crash_log, source, public_roadmap, created_at FROM feedback_items ORDER BY id DESC LIMIT 100").all()
          ).results;
          const versionAdoption = (
            await env.DB.prepare(
              "SELECT version, SUM(active_count) as count FROM daily_stats WHERE date >= date('now', '-7 days') GROUP BY version ORDER BY count DESC LIMIT 10"
            ).all<{ version: string; count: number }>()
          ).results;
          const alertSettings = await getAlertSettings(env.DB);
          return jsonRes(
            {
              latest_snapshot: snap,
              dau_today: dauTodayRow?.v || 0,
              new_today: dauTodayRow?.n || 0,
              dau_7d_avg: dau7Avg,
              site_today: siteTodayRow?.v || 0,
              site_7d: site7,
              dau_series: dauRows,
              site_series: siteRows,
              version_adoption: versionAdoption,
              alert_settings: alertSettings,
              feedback,
            },
            200,
            hdrs
          );
        }

        if (request.method === "PATCH" && path === "/api/admin/alerts") {
          const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
          const cur = await getAlertSettings(env.DB);
          const num = (k: keyof typeof cur) => (typeof b[k] === "number" ? Number(b[k]) : cur[k]);
          await env.DB.prepare(
            "UPDATE owner_alert_settings SET master_enabled=?, wa_enabled=?, ntfy_enabled=?, extra_enabled=?, alert_crash=?, alert_feedback=?, alert_chat=?, chat_cooldown_min=?, quiet_start_ist=?, quiet_end_ist=? WHERE id = 1"
          )
            .bind(
              num("master_enabled") ? 1 : 0,
              num("wa_enabled") ? 1 : 0,
              num("ntfy_enabled") ? 1 : 0,
              num("extra_enabled") ? 1 : 0,
              num("alert_crash") ? 1 : 0,
              num("alert_feedback") ? 1 : 0,
              num("alert_chat") ? 1 : 0,
              Math.max(1, Math.min(120, num("chat_cooldown_min"))),
              Math.max(0, Math.min(23, num("quiet_start_ist"))),
              Math.max(0, Math.min(23, num("quiet_end_ist")))
            )
            .run();
          return jsonRes({ ok: true }, 200, hdrs);
        }

        if (request.method === "POST" && path === "/api/admin/alerts/test") {
          const out = await dispatchOwnerAlert(
            env,
            origin,
            "test",
            "Live Alert Test",
            "Your BridgerBase owner alerts are working!"
          );
          return jsonRes(out, 200, hdrs);
        }

        if (request.method === "PATCH" && path.startsWith("/api/admin/feedback/")) {
          const id = Number(path.split("/").pop());
          if (!Number.isInteger(id) || id <= 0) return jsonRes({ error: "Invalid id" }, 400, hdrs);
          const b = (await request.json().catch(() => ({}))) as { status?: string; public_roadmap?: number };
          if (typeof b.status === "string" && ["new", "replied", "fixed"].includes(b.status)) {
            await env.DB.prepare("UPDATE feedback_items SET status = ? WHERE id = ?").bind(b.status, id).run();
          }
          if (typeof b.public_roadmap === "number") {
            await env.DB.prepare("UPDATE feedback_items SET public_roadmap = ? WHERE id = ?").bind(b.public_roadmap ? 1 : 0, id).run();
          }
          return jsonRes({ ok: true }, 200, hdrs);
        }

        if (request.method === "GET" && path === "/api/admin/chat") {
          const room = clampStr(url.searchParams.get("room") || "general", 24);
          if (!ROOMS.has(room)) return jsonRes({ error: "Invalid room" }, 400, hdrs);
          const rows = (
            await env.DB.prepare(
              "SELECT id, room, nickname, device_tag, body, is_creator, is_pinned, session_token_hash, created_at FROM chat_messages WHERE room = ? ORDER BY id DESC LIMIT 40"
            )
              .bind(room)
              .all()
          ).results;
          return jsonRes({ messages: rows }, 200, hdrs);
        }

        if (request.method === "POST" && path === "/api/admin/chat/reply") {
          const b = (await request.json().catch(() => ({}))) as { room?: string; body?: string };
          const room = clampStr(b.room || "general", 24);
          const body = clampStr(b.body, 2000);
          if (!ROOMS.has(room) || !body) return jsonRes({ error: "Invalid reply" }, 400, hdrs);
          const now = Math.floor(Date.now() / 1000);
          await env.DB.prepare(
            "INSERT INTO chat_messages (room, nickname, device_tag, body, is_creator, is_pinned, reply_to_id, upvotes, session_token_hash, created_at) VALUES (?, 'Shreyansh', 'Maintainer', ?, 1, 0, NULL, 0, 'creator', ?)"
          )
            .bind(room, body, now)
            .run();
          return jsonRes({ ok: true }, 201, hdrs);
        }

        if (request.method === "PATCH" && path.startsWith("/api/admin/chat/")) {
          const id = Number(path.split("/").pop());
          if (!Number.isInteger(id) || id <= 0) return jsonRes({ error: "Invalid id" }, 400, hdrs);
          const b = (await request.json().catch(() => ({}))) as { is_pinned?: number };
          await env.DB.prepare("UPDATE chat_messages SET is_pinned = ? WHERE id = ?").bind(b.is_pinned ? 1 : 0, id).run();
          return jsonRes({ ok: true }, 200, hdrs);
        }

        if (request.method === "DELETE" && path.startsWith("/api/admin/chat/")) {
          const id = Number(path.split("/").pop());
          if (!Number.isInteger(id) || id <= 0) return jsonRes({ error: "Invalid id" }, 400, hdrs);
          await env.DB.prepare("DELETE FROM chat_messages WHERE id = ?").bind(id).run();
          return jsonRes({ ok: true }, 200, hdrs);
        }

        if (request.method === "POST" && path === "/api/admin/ban") {
          const b = (await request.json().catch(() => ({}))) as { session_token_hash?: string; reason?: string };
          const th = clampStr(b.session_token_hash, 64);
          if (!th || th === "creator") return jsonRes({ error: "Invalid target" }, 400, hdrs);
          const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
          await env.DB.prepare(
            "INSERT INTO moderation_bans (session_token_hash, reason, expires_at) VALUES (?, ?, ?) ON CONFLICT(session_token_hash) DO UPDATE SET expires_at=excluded.expires_at"
          )
            .bind(th, clampStr(b.reason, 80), exp)
            .run();
          return jsonRes({ ok: true }, 200, hdrs);
        }
      }

      return jsonRes({ error: "Not found" }, 404, hdrs);
    } catch {
      return jsonRes({ error: "Temporary edge error — please retry" }, 500, hdrs);
    }
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runRetentionCleanup(env.DB).catch(() => {}));
  },
};
