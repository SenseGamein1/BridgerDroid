# BridgerDroid Privacy Policy (`PRIVACY.md`)

**Short version:** BridgerDroid is 100% local-first, open-source (MIT), zero-cloud, and zero-ad. Your files, photos, notifications, clipboard contents, calls, SMS, camera, and microphone **never leave your local PC ↔ Phone connection**.

## 1. Local Continuity Data (Stays on Your Devices)
All pairing keys (`ECDSA P-256` TLS 1.3), clipboard history, gallery thumbnails, notification history, SMS threads, scratchpad notes, and virtual camera/mic streams stay strictly between your PC and Android phone over USB or your private LAN.

## 2. Optional Daily Update Check & Zero-PII Active Count
Both controls live independently in **Settings → Updates, Privacy & Credits**:
- **Auto-Check for Updates** (`auto_update_check`): when OFF, BridgerDroid makes **0** update/check-in requests.
- **Anonymous Daily Active Count** (`telemetry_checkin_enabled`): when ON, once per calendar day the app calls `BridgerBase` (`GET /v1/check?platform=win11&v=3.9.1&ping=1&first=0`, plus optional `edition=full|standard` on Android). Turning it OFF switches update checks directly to GitHub Releases with zero check-in count.
- **What we NEVER collect, hash, or store:** raw IP addresses, device serials, hardware IDs, MAC addresses, usernames, email addresses, cookies, or location.
- **What we store (aggregate numbers only):** `daily_stats(date, platform, version, active_count, new_installs)` and `edition_stats(date, platform, edition, version, active_count, new_installs)`.

## 3. BridgerBase Community Hub (`/`, `/chat`, `/feedback`)
- **Website Visits:** Uses a tab-only `sessionStorage` flag (`visited_day`) to increment aggregate daily page counts with zero tracking cookies.
- **Community Chat:** Optional nickname + device tag you choose. Stored strictly to display your messages; rate-limited using an ephemeral random browser token hash (plus a daily salted transient edge bucket hash that is never persisted as an IP address).
- **Feedback, Crash Reports & Attachments:** Only sent when **you** click Submit or attach a file. Crash logs are PII-redacted before submission. Optional attachments (`≤350 KB` PNG/JPEG/WebP/GIF/log/text/`.bdeck`) are stored in D1 with magic-byte verification and auto-pruned after 30 days (chat) or 90 days (feedback).

## 4. Owner Alerts (Zero Public Exposure)
If you submit a crash report, feedback item, or chat message, the BridgerBase Worker may notify the maintainer privately via configured server-side secrets (WhatsApp / `ntfy.sh`). Your optional contact info is never shown publicly unless you intentionally post in public chat.

## 5. Questions or Removal Requests
Email: [sensegamein@gmail.com](mailto:sensegamein@gmail.com) or open an issue on [GitHub](https://github.com/SenseGamein1/BridgerDroid/issues).
