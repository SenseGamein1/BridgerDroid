import { AlertEventKind, dispatchOwnerAlert, getAlertSettings } from "./alerts";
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
  normalizeSecret,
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
  apk_standard_url: string;
  dmg_url: string;
  linux_url: string;
  checksums_url: string;
  degraded?: boolean;
}

function buildReleaseFromTag(repo: string, tagName: string, body = ""): CachedRelease {
  const cleanVer = tagName.replace(/^v/, "");
  const base = `https://github.com/${repo}/releases/download/${tagName}`;
  return {
    tag_name: tagName,
    html_url: `https://github.com/${repo}/releases/tag/${tagName}`,
    body,
    exe_url: `${base}/BridgerDroid_${cleanVer}_x64-setup.exe`,
    apk_url: `${base}/BridgerDroid-${tagName}-full.apk`,
    apk_standard_url: `${base}/BridgerDroid-${tagName}-standard.apk`,
    dmg_url: `https://github.com/${repo}/releases/tag/${tagName}`,
    linux_url: `https://github.com/${repo}/releases/tag/${tagName}`,
    checksums_url: `${base}/SHA256SUMS.txt`,
  };
}

function githubHeaders(env: Env, accept = "application/vnd.github+json"): Record<string, string> {
  const hdrs: Record<string, string> = {
    "User-Agent": "BridgerBase-Worker",
    Accept: accept,
  };
  const tok = env.GITHUB_TOKEN?.trim();
  if (tok) {
    hdrs.Authorization = `Bearer ${tok}`;
  }
  return hdrs;
}

async function persistReleaseCache(
  cache: Cache,
  cacheKey: Request,
  env: Env,
  ctx: ExecutionContext,
  repo: string,
  data: CachedRelease
): Promise<void> {
  const payloadJson = JSON.stringify(data);
  ctx.waitUntil(
    cache.put(
      cacheKey,
      new Response(payloadJson, {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
      })
    )
  );
  // Write to D1 only when tag changes (near-zero writes/day on Free Tier)
  ctx.waitUntil(
    (async () => {
      const existing = await env.DB.prepare("SELECT tag_name FROM release_cache WHERE repo = ?")
        .bind(repo)
        .first<{ tag_name: string }>()
        .catch(() => null);
      if (existing?.tag_name !== data.tag_name) {
        await env.DB.prepare(
          "INSERT INTO release_cache (repo, tag_name, payload_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(repo) DO UPDATE SET tag_name = excluded.tag_name, payload_json = excluded.payload_json, updated_at = excluded.updated_at"
        )
          .bind(repo, data.tag_name, payloadJson, Math.floor(Date.now() / 1000))
          .run();
      }
    })().catch(() => {})
  );
}

async function getLatestReleaseCached(env: Env, ctx: ExecutionContext): Promise<CachedRelease> {
  const repo = env.GITHUB_REPO || "SenseGamein1/BridgerDroid";
  const fallback: CachedRelease = {
    ...buildReleaseFromTag(repo, "v3.8.2"),
    degraded: true,
  };
  // Bump cache key to latest-v2 so any stale v3.5.1 response is evicted immediately
  const cacheKey = new Request(`https://cache.bridgerbase.local/latest-v2/${repo}`);
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  if (hit) {
    return (await hit.json()) as CachedRelease;
  }

  // Layer 1: GitHub REST API (gives exact asset URLs + release notes)
  try {
    const resp = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: githubHeaders(env),
      signal: AbortSignal.timeout(5000),
    });
    if (resp.ok) {
      const raw = (await resp.json()) as {
        tag_name?: string;
        html_url?: string;
        body?: string;
        assets?: Array<{ name: string; browser_download_url: string }>;
      };
      if (raw.tag_name && /^v?\d+\.\d+\.\d+$/.test(raw.tag_name)) {
        const tag = raw.tag_name.startsWith("v") ? raw.tag_name : `v${raw.tag_name}`;
        const assets = raw.assets || [];
        const baseRel = buildReleaseFromTag(repo, tag, (raw.body || "").slice(0, 800));
        const data: CachedRelease = {
          tag_name: tag,
          html_url: raw.html_url || baseRel.html_url,
          body: baseRel.body,
          exe_url: assets.find((a) => a.name.endsWith(".exe"))?.browser_download_url || baseRel.exe_url,
          apk_url: assets.find((a) => a.name === "app-release.apk" || a.name.endsWith("-full.apk") || a.name.endsWith(".apk"))?.browser_download_url || baseRel.apk_url,
          apk_standard_url: assets.find((a) => a.name.endsWith("-standard.apk"))?.browser_download_url || assets.find((a) => a.name.endsWith(".apk"))?.browser_download_url || baseRel.apk_standard_url,
          dmg_url: assets.find((a) => a.name.endsWith(".dmg"))?.browser_download_url || baseRel.dmg_url,
          linux_url: assets.find((a) => a.name.endsWith(".AppImage") || a.name.endsWith(".deb"))?.browser_download_url || baseRel.linux_url,
          checksums_url: assets.find((a) => a.name === "SHA256SUMS.txt")?.browser_download_url || baseRel.checksums_url,
        };
        await persistReleaseCache(cache, cacheKey, env, ctx, repo, data);
        return data;
      }
    }
  } catch {
    // Fall through to zero-quota redirect check
  }

  // Layer 2: Zero-quota GitHub web redirect (immune to REST API 60 req/hr shared-IP limits!)
  try {
    const redir = await fetch(`https://github.com/${repo}/releases/latest`, {
      method: "HEAD",
      redirect: "manual",
      headers: { "User-Agent": "BridgerBase-Worker" },
      signal: AbortSignal.timeout(4000),
    });
    const loc = redir.headers.get("Location") || "";
    const m = loc.match(/\/releases\/tag\/(v\d+\.\d+\.\d+)/);
    if (m?.[1]) {
      const data = buildReleaseFromTag(repo, m[1]);
      await persistReleaseCache(cache, cacheKey, env, ctx, repo, data);
      return data;
    }
  } catch {
    // Fall through to D1 persisted last-known release
  }

  // Layer 3: Last-known real release persisted in D1
  const dbRow = await env.DB.prepare("SELECT payload_json FROM release_cache WHERE repo = ?")
    .bind(repo)
    .first<{ payload_json: string }>()
    .catch(() => null);
  if (dbRow?.payload_json) {
    try {
      const parsed = JSON.parse(dbRow.payload_json) as CachedRelease;
      if (parsed.tag_name) return parsed;
    } catch {
      // Fall through to hardcoded latest
    }
  }

  return fallback;
}

interface LiveGitHubStats {
  total_downloads: number;
  all_downloads: number;
  exe_downloads: number;
  apk_downloads: number;
  dmg_downloads: number;
  zip_downloads: number;
  stars: number;
}

async function getLiveGitHubStatsCached(env: Env, ctx: ExecutionContext): Promise<LiveGitHubStats> {
  const repo = env.GITHUB_REPO || "SenseGamein1/BridgerDroid";
  const cacheKey = new Request(`https://cache.bridgerbase.local/gh-stats/${repo}`);
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  if (hit) {
    return (await hit.json()) as LiveGitHubStats;
  }

  // Read D1 fallback first in case GitHub API is rate-limited
  const snap = await env.DB.prepare(
    "SELECT exe_downloads, apk_downloads, dmg_downloads, zip_downloads, stars FROM github_snapshots ORDER BY date DESC LIMIT 1"
  )
    .first<{ exe_downloads: number; apk_downloads: number; dmg_downloads: number; zip_downloads: number; stars: number }>()
    .catch(() => null);
  const fbExe = snap?.exe_downloads || 0;
  const fbApk = snap?.apk_downloads || 0;
  const fbDmg = snap?.dmg_downloads || 0;
  const fbZip = snap?.zip_downloads || 0;
  const fallback: LiveGitHubStats = {
    exe_downloads: fbExe,
    apk_downloads: fbApk,
    dmg_downloads: fbDmg,
    zip_downloads: fbZip,
    total_downloads: fbExe + fbApk + fbDmg,
    all_downloads: fbExe + fbApk + fbDmg + fbZip,
    stars: snap?.stars || 0,
  };

  try {
    const hdrs = githubHeaders(env);
    const [repoRes, relsRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${repo}`, { headers: hdrs, signal: AbortSignal.timeout(5000) }),
      fetch(`https://api.github.com/repos/${repo}/releases?per_page=100`, { headers: hdrs, signal: AbortSignal.timeout(5000) }),
    ]);
    if (!repoRes.ok || !relsRes.ok) return fallback;
    const repoJson = (await repoRes.json()) as { stargazers_count?: number };
    const relsJson = (await relsRes.json()) as Array<{
      tag_name?: string;
      assets?: Array<{ name?: string; download_count?: number }>;
    }>;

    let exe = 0;
    let apk = 0;
    let dmg = 0;
    let zip = 0;
    const perVer: Record<string, { exe: number; apk: number; dmg: number; zip: number }> = {};
    for (const rel of relsJson) {
      const tag = rel.tag_name || "unknown";
      const row = { exe: 0, apk: 0, dmg: 0, zip: 0 };
      for (const a of rel.assets || []) {
        const n = (a.name || "").toLowerCase();
        const c = Number(a.download_count || 0);
        if (n.endsWith(".exe") || n.endsWith(".msi")) {
          exe += c;
          row.exe += c;
        } else if (n.endsWith(".apk")) {
          apk += c;
          row.apk += c;
        } else if (n.endsWith(".dmg")) {
          dmg += c;
          row.dmg += c;
        } else if (n.endsWith(".zip")) {
          zip += c;
          row.zip += c;
        }
      }
      perVer[tag] = row;
    }
    const stars = Number(repoJson.stargazers_count || fallback.stars);
    const mergedExe = Math.max(exe, fallback.exe_downloads);
    const mergedApk = Math.max(apk, fallback.apk_downloads);
    const mergedDmg = Math.max(dmg, fallback.dmg_downloads);
    const mergedZip = Math.max(zip, fallback.zip_downloads);
    const live: LiveGitHubStats = {
      exe_downloads: mergedExe,
      apk_downloads: mergedApk,
      dmg_downloads: mergedDmg,
      zip_downloads: mergedZip,
      total_downloads: Math.max(exe + apk + dmg, fallback.total_downloads),
      all_downloads: Math.max(mergedExe + mergedApk + mergedDmg + mergedZip, fallback.all_downloads),
      stars: Math.max(stars, fallback.stars),
    };
    ctx.waitUntil(
      Promise.all([
        cache.put(
          cacheKey,
          new Response(JSON.stringify(live), {
            headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=600" },
          })
        ),
        env.DB.prepare(
          "INSERT INTO github_snapshots (date, exe_downloads, apk_downloads, dmg_downloads, zip_downloads, stars, views_14d, clones_14d, per_version_json) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?) ON CONFLICT(date) DO UPDATE SET exe_downloads = MAX(exe_downloads, excluded.exe_downloads), apk_downloads = MAX(apk_downloads, excluded.apk_downloads), dmg_downloads = MAX(dmg_downloads, excluded.dmg_downloads), zip_downloads = MAX(zip_downloads, excluded.zip_downloads), stars = MAX(stars, excluded.stars), per_version_json = excluded.per_version_json"
        )
          .bind(todayUtcDate(), live.exe_downloads, live.apk_downloads, live.dmg_downloads, zip, live.stars, JSON.stringify(perVer))
          .run()
          .catch(() => {}),
      ])
    );
    return live;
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
    const baseHdrs = securityHeaders(reqOrigin, reqOrigin === origin ? origin : null);
    const hdrs: Record<string, string> = path.startsWith("/api/admin/")
      ? { ...baseHdrs, "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow" }
      : baseHdrs;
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
          const [rel, ghStats] = await Promise.all([
            getLatestReleaseCached(env, ctx),
            getLiveGitHubStatsCached(env, ctx),
          ]);
          const ver = rel.tag_name.replace(/^v/, "");
          return new Response(
            renderHomePage(siteName, ver, rel.exe_url, rel.apk_standard_url, rel.dmg_url, repo, nonce, ghStats.total_downloads, ghStats.stars, origin, rel.apk_url, rel.linux_url),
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
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store, private",
            "X-Robots-Tag": "noindex, nofollow",
            ...pageHdrs,
          },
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
        const ghStats = await getLiveGitHubStatsCached(env, ctx);
        return jsonRes(
          {
            total_downloads: ghStats.total_downloads,
            all_downloads: ghStats.all_downloads,
            exe_downloads: ghStats.exe_downloads,
            apk_downloads: ghStats.apk_downloads,
            zip_downloads: ghStats.zip_downloads,
            stars: ghStats.stars,
          },
          200,
          { ...hdrs, "Cache-Control": "public, max-age=120" }
        );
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

      if (request.method === "GET" && path === "/v1/me") {
        const isOwner = await verifyAdminCookie(request.headers.get("Cookie"), env.ADMIN_SECRET);
        return jsonRes({ is_owner: isOwner }, 200, { ...hdrs, "Cache-Control": "no-store" });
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
        const isOwner = await verifyAdminCookie(request.headers.get("Cookie"), env.ADMIN_SECRET);
        const room = clampStr(b.room, 24);
        const nickname = clampStr(b.nickname, 36) || (isOwner ? "Shreyansh" : "");
        const deviceTag = clampStr(b.device_tag, 48) || (isOwner ? "Maintainer" : "");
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
        const tokHash = isOwner ? "creator" : (await sha256Hex(`bd-chat:${rawTok}`)).slice(0, 32);
        if (!isOwner) {
          if (await isBanned(env.DB, tokHash)) return jsonRes({ error: "Session muted by moderation" }, 403, hdrs);
          if (!(await checkRateLimit(env.DB, `chat:${tokHash}`, 1, 5))) {
            return jsonRes({ error: "Please wait 5 seconds between messages" }, 429, hdrs);
          }
        }
        const now = Math.floor(Date.now() / 1000);
        const res = await env.DB.prepare(
          "INSERT INTO chat_messages (room, nickname, device_tag, body, is_creator, is_pinned, reply_to_id, upvotes, session_token_hash, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, ?)"
        )
          .bind(room, nickname, deviceTag, body, isOwner ? 1 : 0, replyTo, tokHash, now)
          .run();
        if (!isOwner) {
          ctx.waitUntil(
            dispatchOwnerAlert(env, origin, "chat", `#${room} · ${nickname}`, body).catch(() => {})
          );
        }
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
        const kind: AlertEventKind =
          category === "crash"
            ? "crash"
            : category === "bug"
              ? "bug"
              : category === "feature"
                ? "feature"
                : category === "help"
                  ? "question"
                  : "feedback";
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
        const sfs = request.headers.get("Sec-Fetch-Site");
        if ((reqOrigin && reqOrigin !== origin) || (sfs && sfs === "cross-site")) {
          return jsonRes({ error: "Cross-origin admin request blocked" }, 403, hdrs);
        }
        const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
        const ipHash = (await sha256Hex(`admin-login:${clientIp}`)).slice(0, 24);
        const loginBucket = `admin_login_fail:${ipHash}`;
        if (!(await checkRateLimit(env.DB, loginBucket, 5, 900))) {
          return jsonRes({ error: "Too many attempts — locked for 15 minutes" }, 429, hdrs);
        }
        const b = (await request.json().catch(() => ({}))) as { secret?: string };
        const adminSecret = normalizeSecret(env.ADMIN_SECRET);
        const candidate = normalizeSecret(clampStr(b.secret, 256));
        if (adminSecret.length < 8 || !timingSafeEqual(candidate, adminSecret)) {
          return jsonRes({ error: "Invalid admin secret" }, 401, hdrs);
        }
        await env.DB.prepare("DELETE FROM rate_limits WHERE bucket_key = ?").bind(loginBucket).run();
        const cookie = await createAdminCookie(adminSecret);
        return jsonRes({ ok: true }, 200, { ...hdrs, "Set-Cookie": cookie });
      }
      if (request.method === "POST" && path === "/api/admin/logout") {
        return jsonRes({ ok: true }, 200, {
          ...hdrs,
          "Set-Cookie": "bd_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0",
        });
      }

      // === PROTECTED ADMIN API (Owner-Only + CSRF + no-store) ===
      if (path.startsWith("/api/admin/")) {
        if (request.method !== "GET" && request.method !== "HEAD") {
          const sfs = request.headers.get("Sec-Fetch-Site");
          if ((reqOrigin && reqOrigin !== origin) || (sfs && sfs === "cross-site")) {
            return jsonRes({ error: "Cross-origin admin request blocked" }, 403, hdrs);
          }
        }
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
              channels_configured: {
                ntfy: Boolean(env.NTFY_TOPIC),
                wa: Boolean(env.WA_PHONE && env.CALLMEBOT_KEY),
                extra: Boolean((env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) || env.DISCORD_WEBHOOK_URL),
              },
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
          const master = num("master_enabled") ? 1 : 0;
          const wa = num("wa_enabled") ? 1 : 0;
          const ntfy = num("ntfy_enabled") ? 1 : 0;
          const extra = num("extra_enabled") ? 1 : 0;
          const crash = num("alert_crash") ? 1 : 0;
          const bug = num("alert_bug") ? 1 : 0;
          const feature = num("alert_feature") ? 1 : 0;
          const question = num("alert_question") ? 1 : 0;
          const feedback = num("alert_feedback") ? 1 : 0;
          const chat = num("alert_chat") ? 1 : 0;
          const cooldown = Math.max(0, Math.min(120, Math.floor(num("chat_cooldown_min"))));
          const qStart = Math.max(0, Math.min(23, Math.floor(num("quiet_start_ist"))));
          const qEnd = Math.max(0, Math.min(23, Math.floor(num("quiet_end_ist"))));
          try {
            await env.DB.prepare(
              "UPDATE owner_alert_settings SET master_enabled=?, wa_enabled=?, ntfy_enabled=?, extra_enabled=?, alert_crash=?, alert_bug=?, alert_feature=?, alert_question=?, alert_feedback=?, alert_chat=?, chat_cooldown_min=?, quiet_start_ist=?, quiet_end_ist=? WHERE id = 1"
            )
              .bind(master, wa, ntfy, extra, crash, bug, feature, question, feedback, chat, cooldown, qStart, qEnd)
              .run();
          } catch {
            await env.DB.prepare(
              "UPDATE owner_alert_settings SET master_enabled=?, wa_enabled=?, ntfy_enabled=?, extra_enabled=?, alert_crash=?, alert_feedback=?, alert_chat=?, chat_cooldown_min=?, quiet_start_ist=?, quiet_end_ist=? WHERE id = 1"
            )
              .bind(master, wa, ntfy, extra, crash, feedback, chat, cooldown, qStart, qEnd)
              .run();
          }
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
