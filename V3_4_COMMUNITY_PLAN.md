# BridgerDroid v3.4.0 — Phase 0: Community Hub, Security, Zero-PII Analytics & Alert Plan

> **Strict SemVer (`VERSIONING.md`):** **`v3.4.0`** (minor bump — backward-compatible wire protocol, zero bloat added to Desktop `<30 MB` idle tray RAM or Android).  
> **Live Hardware Note:** `SM-E426B` is now connected wirelessly via `adb connect 192.168.1.8:45657` with signed **`v3.3.0` (`versionCode=8`)** installed & running cleanly (0 crashes, auto-clipboard + Gallery pre-warm verified live). Final Android/Desktop/Hub screenshots will be captured right after `v3.4.0` deploys.

---

## 1. System Architecture (`$0/month` Cloudflare Free Tier)

```mermaid
flowchart LR
  D["Desktop App (v3.4.0)"] -- "daily /v1/check + opt-in /v1/feedback" --> W["Cloudflare Worker (telemetry-worker)"]
  A["Android App (v3.4.0)"] -- "daily /v1/check + opt-in /v1/feedback" --> W
  B["Web Visitors (/, /chat, /feedback)"] -- "HTTPS + Strict CSP" --> W
  GH["GitHub Actions (metrics-snapshot.yml daily cron)"] -- "signed METRICS_WEBHOOK_SECRET" --> W
  W -- "5m Cache API (caches.default)" --> GHR["GitHub Releases API"]
  W -- "Indexed queries only" --> D1["Cloudflare D1 SQLite (500 MB Free)"]
  W -- "Owner Alerts (live toggles)" --> WA["WhatsApp (CallMeBot)"]
  W -- "Owner Alerts (urgent/backup)" --> NT["ntfy.sh Push"]
  W -- "Optional" --> TG["Telegram / Discord"]
```

- **Zero external frameworks** inside `/telemetry-worker`: TypeScript + vanilla HTML/CSS (Material 3 dark/light tokens matching BridgerDroid) rendered directly from edge strings & safe DOM APIs (`textContent` only — **never `innerHTML`**).
- **Zero-PII guarantee:** Worker **never reads, hashes, logs, or stores** `CF-Connecting-IP`, `User-Agent` fingerprints, hardware IDs, or tracking cookies.

---

## 2. Index-First D1 SQLite Schema (Free-Tier Budget Safe)

Every single query hits an explicit composite index (no unindexed `SELECT *`):

| Table | Primary Columns | Explicit Index(es) | Retention / Free-Tier Strategy |
| :--- | :--- | :--- | :--- |
| `daily_stats` | `date, platform, version, active_count, new_installs` | `PRIMARY KEY (date, platform, version)` | 1 row/day/platform/version — `<10 KB/year`. Atomic `INSERT ... ON CONFLICT DO UPDATE`. |
| `site_visits` | `date, page, views, unique_sessions` | `PRIMARY KEY (date, page)` | 1 row/day/page — zero IP storage. Client deduplicates via `sessionStorage`. |
| `github_snapshots` | `date, exe_downloads, apk_downloads, dmg_downloads, zip_downloads, stars, views_14d, clones_14d, per_version_json` | `PRIMARY KEY (date)` | Daily snapshot pushed by `metrics-snapshot.yml` + saved on orphan `metrics-data` branch. |
| `chat_messages` | `id INTEGER PK AUTOINCREMENT, room, nickname, device_tag, body, is_creator, is_pinned, reply_to_id, upvotes, session_token_hash, created_at` | `idx_chat_room_id ON (room, id)` · `idx_chat_pinned ON (room, is_pinned, id)` | Cursor polling: `WHERE room = ? AND id > ? ORDER BY id ASC LIMIT 50` (0 wasted rows!). Auto-trim >2,000 msgs/room or >90 days. |
| `feedback_items` | `id INTEGER PK AUTOINCREMENT, category, status, message, device_model, android_ver, windows_ver, contact, crash_log, source, public_roadmap, session_token_hash, created_at` | `idx_fb_status_id ON (status, id DESC)` · `idx_fb_roadmap ON (public_roadmap, id DESC)` | Stores both Website & in-app submissions; only explicitly approved items appear on public Roadmap. |
| `moderation_bans` | `session_token_hash PK, reason, expires_at` | `PRIMARY KEY (session_token_hash)` | 1-click mute/ban from `/admin`. |
| `rate_limits` | `bucket_key PK, count, reset_at` | `PRIMARY KEY (bucket_key)` | Fixed-window limits (chat 1/5s, feedback 3/hr, admin login 5/15m lockout). |
| `owner_alert_settings` | `id = 1 PK, master_enabled, wa_enabled, ntfy_enabled, extra_enabled, alert_crash, alert_feedback, alert_chat, chat_cooldown_min, quiet_start_ist, quiet_end_ist, last_chat_alert_at` | `PRIMARY KEY (id)` | **Live 1-tap toggles inside `/admin` — zero redeploys needed!** |

*(We will run `EXPLAIN QUERY PLAN` against every query during local `wrangler dev` testing before deploying.)*

---

## 3. Hardened Web & API Security Checklist

- **Headers on every response:** `Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, strict CORS locked to Worker origin + Tauri/app origins.
- **Zero-XSS:** Server & client strictly escape user text; DOM rendering uses `textContent` exclusively. Hard length caps: nickname `24`, device tag `32`, chat `500`, feedback `4,000`, crash log `6,000`.
- **`/admin` auth:** Constant-time comparison (`crypto.subtle` timing-safe byte loop) against `ADMIN_SECRET`, signed `HMAC-SHA256` session cookie (`HttpOnly; Secure; SameSite=Strict; Path=/admin`, 12h TTL), 5-attempt / 15-minute brute-force lockout. Never stores secrets in `localStorage` or query strings.
- **Zero-cost anti-spam:** Hidden honeypot field, lightweight SHA-256 client proof-of-work (`16`-bit leading zero nonce, ~5–15ms on phones), optional plug-in **Cloudflare Turnstile** (`TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET`), rate limiting, basic profanity + malicious URL filter (`javascript:`, `data:`, common phishing shorteners).
- **Secrets hygiene:** `.dev.vars`, `.env`, `WA_PHONE`, `CALLMEBOT_KEY`, `NTFY_TOPIC`, `ADMIN_SECRET`, and `METRICS_WEBHOOK_SECRET` strictly gitignored / stored only in Cloudflare Secrets & GitHub Actions Secrets.

---

## 4. Creative Thought-Bomb Ideas (Scored: Delight vs D1 / Complexity Cost)

| # | Idea | Benefit | Delight | Cost | Build in `v3.4.0`? |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **1** | **Edge-Cached `latest.json` (`caches.default`, 5m TTL)** | Even 10,000 apps checking updates simultaneously trigger only **1 GitHub API call per 5 minutes** — zero rate-limit failures, instant `<20ms` edge response. | **9.5/10** | **0 MB** / Low | **YES** |
| **2** | **Verified `Creator` Badge on `/admin` Replies** | Replies you post in `#general` / `#help-and-setup` from `/admin` render with a crisp emerald `Creator` pill — zero impersonation possible! | **9/10** | **0 D1 extra** / Low | **YES** |
| **3** | **`.bdeck` Community Deck Preview Cards in `#deck-sharing`** | Messages containing valid `.bdeck` JSON render as structured safe-text cards (page name + tile count + 1-click Copy JSON button) — turns `#deck-sharing` into a real community gallery. | **9/10** | **0 D1 extra** / Low | **YES** |
| **4** | **1-Tap Redacted Crash → Pre-Filled Feedback Bridge** | Links Android's `last_crash.txt` & Desktop's `Self-Test` redacted report straight into `/v1/feedback` (`category = crash`) so users report exact stack traces in 5 seconds instead of `"it crashed"`. | **9.5/10** | **0 MB** / Low | **YES** |
| **5** | **Honest "Real Active Users" Breakdown in `/admin`** | Clearly separates **Real Binary Downloads** (`.exe` vs `.apk` — excluding `SHA256SUMS.txt` / JSON noise) from **Today's Unique DAU**, **7-Day Avg DAU**, **Cumulative First-Run Installs**, and **Website Unique Sessions** — zero inflated vanity stats! | **9/10** | **0 D1 extra** / Low | **YES** |

---

## 5. Automated Execution & Human Pause Points

1. **Build & locally test `/telemetry-worker`** (`npm` + `wrangler`, unit tests for XSS escaping, constant-time auth, HMAC cookies, PoW, rate limits, D1 `EXPLAIN QUERY PLAN`).
2. **Deploy live to Cloudflare:**
   - **Pause #1 (only if needed):** `npx wrangler login` browser **Allow** click.
   - Provision D1 (`bridgerdroid-hub`), write real `database_id` to `wrangler.toml`, apply remote migrations.
   - Generate strong `ADMIN_SECRET` & `METRICS_WEBHOOK_SECRET` (push webhook secrets to GitHub via `gh secret set`).
   - **Pause #2:** Ask for your **WhatsApp number + CallMeBot API key** (send `"I allow callmebot to send me messages"` to `+34 644 44 21 48`) and optional **secret `ntfy.sh` topic name** — then set via `wrangler secret put`.
   - Deploy live (`npx wrangler deploy`), run smoke tests (security headers, XSS escape, `/v1/check` cache, `/admin` auth lockout), trigger `metrics-snapshot.yml`, send **1 live Test Alert**!
3. **Wire live `COMMUNITY_HUB_URL` into Desktop + Android (`v3.4.0`):**
   - Desktop: *"Community & Help"* in Settings, Health, `Ctrl+K`, Tray Flyout; `/v1/check` w/ **"Inspect Exact Request"** URL preview & OFF = `0 bytes`; 5-second Quick Feedback + Redacted Crash Reporter.
   - Android: *"Community & Help"* in `More` + onboarding; 5-second Quick Feedback + `last_crash.txt` sender; one-time dismissible **7-day milestone nudge**.
   - Add `.github/ISSUE_TEMPLATE/` (`bug_report.yml`, `feature_request.yml`, `device_compatibility.yml`, `config.yml`), root `PRIVACY.md`, and `telemetry-worker/DEPLOY.md`.
4. **Live QA, Fresh Screenshots & `v3.4.0` Release (NO Reddit posts!):**
   - Build & pass all checks, install `v3.4.0` on PC + `SM-E426B` (`192.168.1.8:45657` wireless ADB!), verify live alerts, `<30 MB` idle tray RAM, OFF = 0 bytes, capture fresh redacted **Community Hub + `/admin` + Android `v3.4.0` Desk Stand/Dock/Sketch/Health** screenshots, update `README.md` + `winget/3.4.0/`, publish **`v3.4.0`** release, confirm CI green.

---

## Approval Gate
Say **"Go ahead"** to begin building `/telemetry-worker` and executing the live Cloudflare deployment!
