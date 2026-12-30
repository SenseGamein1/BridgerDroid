# BridgerDroid Privacy Policy (`PRIVACY.md`)

**Short version:** BridgerDroid is 100% local-first, open-source (MIT), zero-cloud, and zero-ad. Your files, photos, notifications, clipboard contents, calls, SMS, camera, and microphone **never leave your local PC ↔ Phone connection**.

## 1. Local Continuity Data (Stays on Your Devices)
All pairing keys (`ECDSA P-256` TLS 1.3), clipboard history, gallery thumbnails, notification history, SMS threads, scratchpad notes, and virtual camera/mic streams stay strictly between your Windows PC and Android phone over USB or your private LAN.

## 2. Optional Daily Update Check & Zero-PII Active Count
When **"Automatic Update Check & Anonymous Daily Count"** is ON (you can inspect the exact URL or turn it OFF anytime in Settings → OFF sends **0 bytes**):
- Once per calendar day, the app calls `BridgerBase`:
  ```
  GET /v1/check?platform=win11&v=3.8.2&ping=1&first=0
  ```
- **What we NEVER collect, hash, or store:** IP addresses, device serials, hardware IDs, MAC addresses, usernames, email addresses, cookies, or location.
- **What we store (aggregate numbers only):** `daily_stats(date, platform, version, active_count, new_installs)`.

## 3. BridgerBase Community Hub (`/`, `/chat`, `/feedback`)
- **Website Visits:** Uses a tab-only `sessionStorage` flag (`visited_day`) to increment aggregate daily page counts with zero IP logging or tracking cookies.
- **Community Chat:** Optional nickname + device tag you choose. Stored strictly to display your messages; rate-limited using an ephemeral random browser token hash.
- **Feedback & Crash Reports:** Only sent when **you** click Submit. Crash logs are redacted before submission; contact info (Reddit/GitHub/email) is completely optional.

## 4. Owner Alerts (Zero Public Exposure)
If you submit a crash report or feedback item, the BridgerBase Worker may notify the maintainer privately via configured server-side secrets (WhatsApp / `ntfy.sh`). Your optional contact info is never shown publicly unless you intentionally post in public chat.

## 5. Questions or Removal Requests
Email: [sensegamein@gmail.com](mailto:sensegamein@gmail.com) or open an issue on [GitHub](https://github.com/SenseGamein1/BridgerDroid/issues).
