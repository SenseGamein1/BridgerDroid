# BridgerDroid v3.4.2 — Phase 0 Audit & Implementation Plan

> Strict SemVer (`VERSIONING.md`): **`v3.4.2`** patch release (stabilization, visual polish, official BridgerBase landing + `/favicon.svg`, forever-restart reliability). Live Hub stays **`https://bridgerbase.sensegamein.workers.dev`**.

---

## 1. Critical Findings & Exact Root Causes

| # | Area | Exact Root Cause (`file:line`) | Planned Fix |
| :--- | :--- | :--- | :--- |
| 1 | **USB RTT `46–111 ms`** | `TCP_NODELAY` **is** enabled (`session.rs:319,432`, `SessionClient.kt:302`). Two real causes found: (a) wireless ADB (`_adb-tls-connect._tcp`) tunnels `adb reverse` over **Wi-Fi**, causing 40–110 ms double-hop spikes while labeled `"USB ADB"`; (b) `session.rs:692` & `SessionClient.kt:423` use `chrono::Utc::now()` (wall clock) & queue `Pong` behind `rx.recv()` instead of monotonic `Instant` + TOS low-delay & immediate ping handling. | Detect real physical USB vs wireless ADB (`:` / `_adb-tls-connect`) honestly in status pill (`USB` vs `ADB Wi-Fi`), switch RTT timing to monotonic clock, set larger socket buffers + `IPTOS_LOWDELAY`, verify real wired/idle RTT. |
| 2 | **`SMS Messages (0)`** | Zero automatic `request_sms_sync` call on connect or `CallsSmsView` mount (`CallsSmsView.tsx:212` is manual-only). | Auto-request SMS sync on reconnect (when SMS permission granted) and on opening `Calls & SMS`; keep button strictly as manual refresh. |
| 3 | **Audio Mixer Mismatch & Naming** | `windows.rs:1919` emits raw exe stem (`chrome`), skips checking session states (`Active` vs `Inactive` / `Expired`), and `dock.rs:212` caches COM reads for `2s` without invalidating on tab open/connect. | Format friendly names (`Chrome`, `Spotify`, `Edge`, `Discord`, `VS Code`), include active + paused sessions (drop expired), force-refresh on open/reconnect, push immediately to Android. |
| 4 | **PC Dock Self-Switch** | Foreground watcher never ignores `bridgerdroid-desktop.exe`, switching `Auto-switch` to `Bridgerdroid-desktop`. | Exclude self exe/PID, retain last real focused app, format clean app titles (`Code.exe` → `VS Code`). |
| 5 | **Desk Stand Flat 0% Sparklines** | `DockScreen.kt` pre-seeds `cpuHist`/`ramHist` with zeros, producing a flat 0% line + right-edge spike. | Plot only real collected samples (seed from first sample), add subtle gradient area fill + clean hairline divider. |
| 6 | **Atomic Persistence** | Plain `fs::write` in `config.rs:189`, `identity.rs:93,170,179`, `dock.rs:290`, `notifications.rs:419`, `lib.rs:767` (no `.tmp → sync_all → rename` or `.bak` fallback). | Add shared `atomic_write_json` helper (`write .tmp → sync_all → .bak backup → rename` + `.bak` fallback reader) across all Desktop config/state files. |
| 7 | **Sleep / Reboot Survival** | **0 hits** for `PBT_APMRESUMEAUTOMATIC` / `PBT_APMRESUMESUSPEND` on Windows and **0 hits** for `NotificationListenerService.requestRebind` on Android. | Add hidden Win32 power-resume listener to re-announce mDNS, re-probe ADB tunnel, and refresh COM Core Audio/SMTC handles in `<3s`. Call `requestRebind` on Android service start/reconnect and auto-hydrate Telemetry, Wallpaper Seed, Gallery page 1, SMS, Notifications, Media, and Mixer on every reconnect. |
| 8 | **BridgerBase Secrets Check** | On the new **`Sensegamein`** Cloudflare account, `wrangler secret list` shows **`ADMIN_SECRET` & `METRICS_WEBHOOK_SECRET` only** — `NTFY_TOPIC` was **not** copied over from the old deleted account (and free `ntfy.sh` returned `HTTP 429` from Cloudflare's shared egress IPs earlier). | Preserve all D1 tables, `/api/*`, `/chat`, `/feedback`, `/admin`, and alert toggles 100%. Restored `NTFY_TOPIC` (secret) on this account and verified live alert delivery. |

---

## 2. BridgerBase Official Landing Page & Favicon (`/favicon.svg`)
- Serve `/favicon.svg` (`Content-Type: image/svg+xml; charset=utf-8`, `Cache-Control: public, max-age=86400`) using the refined cool interlocking bridge app logo, and link it across **all 4 pages** (`/`, `/chat`, `/feedback`, `/admin`) with inline SVG fallback.
- Apply the official `landing-template.html` layout on `/` preserving:
  - Per-request `{{CSP_NONCE}}` (zero `'unsafe-inline'` in `script-src`)
  - Live D1/GitHub bindings (`{{VERSION}}`, `{{DOWNLOADS}}`, `{{STARS}}`, `{{WIN_URL}}`, `{{APK_URL}}`)
  - Balanced 3×2 feature grid (zero orphan gaps) & 3-step setup strip
  - Zero-PII `site_visits` beacon (`sessionStorage` daily flag)
  - Unified theme key (`bridgerbase_theme`) persisted across `/`, `/chat`, `/feedback`, and `/admin`
  - Existing upgraded modern `/chat` (`2,000` chars), 2-col `/feedback` (`12,000` / `20,000` chars), and `/admin` dashboard untouched.

---

## 3. Desktop & Android UI Perfection List
- **Desktop `Calls & SMS` (`CallsSmsView.tsx`):** Dynamic `Battery` / `BatteryCharging` icon; replace `24 GB free` under `Ringer` with real ringer status (`Ring active` / `Vibrate only` / `Sound muted`); show `Stop Ringing` only while actively ringing; convert `Normal | Vibrate | Silent` into `<M3Segmented>`.
- **Desktop `Settings` & `Audio Mixer`:** Align `Tailscale / WireGuard Remote` switch cleanly on title row; verify `Windows Accent` swatch reads real `HKCU\...\DWM\AccentColor`; ensure Master Mute icon toggles clearly; align footer credit with `PRIVACY.md` (`Zero IP Tracking · Optional Anonymous Count`).
- **Android `More → All Permissions Healthy` (`PermissionHealthScreen.kt`):** Rebuild with matching M3 `surfaceContainer` (`20dp` radius, `16dp` padding), emerald tonal badge, smooth expand/collapse chevron, `● Ready` / `● Action needed` dots, 1-tap fix buttons, and unified **"Run USB Permission Boost"** guidance button.
- **Android `PC Dock` (`DockScreen.kt`):** Assign distinct Material icons to every built-in action across all 5 decks (fix `New Tab`/`Close Tab` & `Snap Left`/`Snap Right`/`Next Desk` duplicates); fix `chrome 100%` slider thumb right-edge overflow; remove M3 slider stop dots (`drawStopIndicator = {}`) on Dock, Desk Stand, and Trackpad.
- **Android `Trackpad` (`TrackpadScreen.kt`):** Bump bottom `contentPadding` (`28.dp` → `96.dp`) so `Live PC Keyboard` is never clipped by the bottom nav bar; convert `Pad Size` to `SingleChoiceSegmentedButtonRow`.
- **Android `Desk Stand`, `Home`, `About`:** Add live SMTC album art thumbnail (when present), `Volume %` readout, and 1-tap Audio Output Switcher chip in Desk Stand; simplify top-right controls (`Auto-Dim` + `Dim`); show friendly device name (`Galaxy F42 5G`) on `About`; replace `Clipboard: Auto (ADB Logcat Hook)` with `Auto-Clipboard · Active`; move `Disconnect` to subtle top-right hero action; dim/disable `Anonymous daily count` when `Automatic update check` is OFF.

---

## 4. Verification & Release Plan (`v3.4.2`)
1. Zero-warning build gates: Worker `tsc` + `test`, Desktop `tsc` + `vite build` + `cargo clippy --release -- -D warnings` + `cargo test --release` + NSIS, Android `lintDebug` + unit tests + `lintVitalRelease` + signed R8 APK.
2. Deploy **BridgerBase** (`wrangler deploy`), verify `/favicon.svg`, landing page, CSP nonces, theme persistence, and live owner alert test.
3. Install `v3.4.2` live on `DESKTOP-SENSER` + `SM-E426B`.
4. Live hardware QA: headless `--minimized` startup (`<30 MB WS`, `0` WebView2 kids), `adb reverse --remove-all` auto-restore + `requestRebind`, live reconnect hydration (Gallery, SMS, Mixer, Notifications), and latency benchmark (distinguishing real USB vs Wi-Fi ADB).
5. Capture fresh clean `v3.4.2` screenshots (including new BridgerBase landing w/ logo & redesigned Android `More → Health` with zero personal MAC/IP/photos), update `README.md`, `winget/3.4.2/`, `fastlane/.../changelogs/11.txt`, `QA_AUDIT.md`, commit, tag `v3.4.2`, push, publish GitHub Release, confirm CI green.
