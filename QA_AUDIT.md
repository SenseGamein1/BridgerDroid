# BridgerDroid v3.4.3 — Full Visual Audit & Polish Release

**Date:** 2026-12-28  
**PC:** Windows 11 (`DESKTOP-SENSER`, x64) — `BridgerDroid_3.4.3_x64-setup.exe` (`5,717,077 bytes`, SHA-256 `A60AF67889DF3FC3D36CE2D36930D70F72F53C01729AB3F05607A40DA1A61281`)  
**Android Build:** Signed R8-minified `app-release.apk` (`4,466,266 bytes`, `versionCode = 12`, `versionName = "3.4.3"`, SHA-256 `B020603E148D85FE3973208EF02B08CA80FA1C2B7048A9AF319CE35FEA76EFC1`)  
**Chrome Extension:** `BridgerDroid-ChromeExt.zip` (`4,632 bytes`, SHA-256 `C95B5B11E9A444C3CB8E42C7929C0956452C58D76801811BD5B98E88EF2D89A5`)

## v3.4.3 Highlights & Live Verification
- **BridgerBase Unified Obsidian Editorial UI (`https://bridgerbase.sensegamein.workers.dev`, Version ID `ff4447d9-3203-4861-96d4-9eb36ad4b45c`):**
  - Unified frameless sticky topbar + sun/moon SVG icon toggle across `/`, `/chat`, `/feedback`, and `/admin`; `img-src 'self' data: https://raw.githubusercontent.com` CSP verified with live screenshot preview and zero CSP errors.
  - Verified true mobile `390×844` layout via CDP `Emulation.setDeviceMetricsOverride`: `vw = 390, sw = 390, bw = 390` (`0px` page overflow; only comparison `<table>` scrolls inside `overflow-x: auto`).
  - Replaced ASCII `->` with `→` in `/feedback` crash log placeholder; Worker `tsc --noEmit` + `8/8` security tests PASS.
- **Desktop `v3.4.3` Full-Corner CDP Visual Audit & Fixes (`DESKTOP-SENSER`):**
  - Fixed-width hero RTT readout (`minWidth: 48`, `tabular-nums`) stops layout jitter when crossing `99 ms`; inherited font stack across `button, input, textarea, select`; crisp ring border on active Material You swatch dots.
  - Compacted Notifications toolbar onto 1 crisp row (`Active / History / Concise / Short` | `Test / Rules / ↻ / Clear`); honest Clipboard `Auto-Sync · Instant` / `PC Watcher · Offline` pill + `Paste Stack`.
  - Shortened PC Dock chips (`Essentials / Media / Browser / Meetings / Dev`) onto 1 row; shortened `Multi Control` & `Auto (VB-Cable)` labels; truncated `Received Files Directory` w/ ellipsis + outlined `Open`; inline `sensegamein@gmail.com` mail link under Settings credits.
  - **Live Idle Tray Metrics (`--minimized`):** **`VER=3.4.3`**, **`WS_MB=30.09`**, **`PRIV_MB=9.56`**, **`KIDS=0`** (`0` idle WebView2 procs), **`DCPU_6S=0.031`**, **`RESPONDING=True`**.
- **Android `v3.4.3` (`versionCode = 12`):**
  - Friendly Dock tile subtitles (`play_pause` → `Toggle Play`, `VolMute` → `Mute PC`, `monitor_off` → `Display Off`, etc.); honest `Live` / `Offline` Windows Volume Mixer badge wired to live session state; `errorContainer` styling on error banners; stop-dot-free `AudioRelay` sliders (`drawStopIndicator = {}`, `thumbTrackGapSize = 4.dp`).
  - Gradle `lintDebug` + `testDebugUnitTest` + `lintVitalRelease` + signed R8 `assembleRelease` all PASS.
- **Honest Live Verification Notes:** `SM-E426B` remained linked to PC over LAN (`LAN · 7 ms`) during Desktop CDP verification, while wireless ADB slept (`adb devices` empty) before final APK sideload — so the signed `v3.4.3` APK passed all automated/R8 gates and is published ready for Obtainium or manual install. Also note `POST /api/admin/login` returned HTTP 401 with the local `.admin-note.txt` value (existing Cloudflare `ADMIN_SECRET` & `NTFY_TOPIC` were left untouched).

---

# BridgerDroid v3.4.2 — Live Hardware QA Audit

**Date:** 2026-12-28  
**PC:** Windows 11 (`DESKTOP-SENSER`, x64) — `BridgerDroid_3.4.2_x64-setup.exe` (`5,711,649 bytes`, SHA-256 `9991D022EB11E3BAE7BD50FC3A1D8C324F2EE7B298A5EFDD7E1811ABCF6F392C`)  
**Phone:** Samsung Galaxy F42 5G (`SM-E426B`, Android 13 / API 33 / One UI 5.1) — signed R8-minified `app-release.apk` (`4,466,266 bytes`, `versionCode = 11`, `versionName = "3.4.2"`, SHA-256 `7EB13FF3AC5556A8CACD52B021C459FDB56315BF9A165B8B5F558C0E86F4780E`)  
**Chrome Extension:** `BridgerDroid-ChromeExt.zip` (`4,632 bytes`, SHA-256 `C24CF5A66CA9B9A2B73D3A63E4CE5643E125BBD6E29885AB30DF02B093793DF1`)

## v3.4.2 Highlights & Live Verification
- **BridgerBase Official Landing & Favicon (`https://bridgerbase.sensegamein.workers.dev`, Version ID `3ab4f9cf-0363-47f0-8d55-532973524370`):**
  - Interlocking bridge logo served from `GET /favicon.svg` + `/favicon.ico` (`image/svg+xml; charset=utf-8`, `max-age=86400`) and linked across all 4 pages with inline fallback.
  - Balanced 3×2 feature grid, 3-step setup strip, server-rendered D1 downloads (`42`) & stars (`3`), per-request `{{CSP_NONCE}}`, unified `bridgerbase_theme` key, `tsc --noEmit` + `8/8` Worker security tests PASS.
  - Live `POST /api/admin/alerts/test` returned `{"sent":["ntfy"],"errors":[]}` on the dedicated `Sensegamein` Cloudflare account.
- **Desktop Idle Headless Tray Metrics (`--minimized` on `DESKTOP-SENSER`):**
  - **`VER=3.4.2`**, **`WS_MB=29.99`**, **`PRIV_MB=9.39`**, **`KIDS=0`** (`0` idle WebView2 procs), **`DCPU_10S=0.016`** (**`0.013%` CPU**), **`RESPONDING=True`**.
- **Reliability & Architecture Upgrades:**
  - Monotonic RTT timing (`Instant` nonce map in `session.rs`), honest `USB ADB` vs `ADB Wi-Fi` status pill (`is_wireless` serial detection in `adb.rs`), hidden top-level Win32 `WM_POWERBROADCAST` (`PBT_APMRESUMEAUTOMATIC` / `PBT_APMRESUMESUSPEND`) sleep/resume refresh (`mDNS` + `ADB` + `Core Audio`), atomic `.tmp → sync_all → .bak → rename` persistence (`config.rs`, `identity.rs`, `dock.rs`, `notifications.rs`, `scratchpad.json`, `hub_token.txt`), and Android `NotificationListenerService.requestRebind`.
  - Auto-hydration on reconnect: `SM-E426B` auto-restarted on `MY_PACKAGE_REPLACED`, connected to `DESKTOP-SENSER` over LAN in **`0.36 s`**, re-synced notifications, auto-sent **`60/6,160` Gallery items in `273 ms`**, and auto-synced clipboard (`44 chars`) with zero button press and zero fatal exceptions.
- **Desktop & Android Flagship UI Polish:**
  - Desktop: `Calls & SMS` auto-sync on mount, dynamic Battery icon, real Ringer status, segmented `Normal | Vibrate | Silent`, toggleable Ring button; friendly Core Audio app names (`Chrome` instead of `chrome`), ignored self focus switch; aligned `Tailscale / WireGuard Remote` row.
  - Android: redesigned `All Permissions Healthy` card (`8/8 active`, emerald tonal badge, `● Ready` dots, USB Boost card), distinct Material icons across all 5 PC Dock decks (`+`/`×`/`↻`/`|←`/`→|`/`Layers`), stop-dot-free sliders with fixed right-edge padding, real-sample gradient Desk Stand sparklines + `Volume %` + `Headphones` Output Switcher chip, unclipped `Live PC Keyboard`, segmented `Pad Size`, `Auto-Clipboard · Active`, top-right hero `Disconnect`, friendly device name on `About`, dimmed `Anonymous daily count` when auto-update is OFF.
- **Automated Quality Gates:** `tsc --noEmit` (0 errors), Vite build (`406.7 kB` JS / `28.7 kB` CSS), `cargo clippy --release -- -D warnings` (0 warnings), Rust tests (`8/8`), Android `lintDebug` + `testDebugUnitTest` + `lintVitalRelease` + signed R8 `assembleRelease` PASS.
- **Honest Transport Note:** `SM-E426B` was paired over Wi-Fi (`LAN · 64 ms` / wireless ADB `_adb-tls-connect._tcp`) because the PC's physical USB port previously returned Windows Code 43. Wired USB `<5 ms` latency requires a working data USB cable/port; BridgerDroid now accurately distinguishes `"ADB Wi-Fi"` from physical `"USB ADB"`. Note: `adb reverse --remove-all` only auto-restores on device re-attach, explicit probe, or sleep/resume (not continuous polling, preserving `<0.02%` idle CPU).

---

# BridgerDroid v3.3.0 — Live Hardware QA Audit

**Date:** 2026-12-28  
**PC:** Windows 11 (`DESKTOP-SENSER`, x64) — `BridgerDroid_3.3.0_x64-setup.exe` (`5,689,924 bytes`, SHA-256 `CEFCD09522DCBF0BE53D1B3AAE6863A14E45ABF7A5D3CED2D610A23AF0F57E34`)  
**Android Build:** Signed R8-minified `app-release.apk` (`4,449,878 bytes`, `versionCode = 8`, `versionName = "3.3.0"`, SHA-256 `9AA1A868B7FD74F03D580A42AFFECA75105EF926458D9BD54B52377445F89369`)

## v3.3.0 Highlights & Live Verification
- **Hibernated Idle Tray RAM/CPU (`DESKTOP-SENSER`):** **`26.7 MB` WS / `7.9 MB` private**, **`0.016 s` CPU delta / 10 s (`0.02%` avg)**, **`0` idle WebView2 children**, `RESPONDING = True`!
- **3-Lane QoS Priority Transport (`CHANNEL_CONTROL > CHANNEL_REALTIME > CHANNEL_BULK`, `32 KB` bulk chunks):** Verified live backward wire compatibility — `v3.3.0` Desktop auto-connected to `SM-E426B` (`v3.2.0` APK) over encrypted LAN at **`2–4 ms` RTT** and auto-hydrated **`60` Gallery items (`6,152` total) within `164 ms` of connecting** (zero manual Refresh!).
- **Zero Raw Browser Controls:** Automated grep confirmed `TOTAL RAW CONTROLS: 0` across `desktop/src/` (`<M3Switch>`, `<M3Segmented>`, `<M3Select>`, `<M3ToggleChip>`).
- **Flagship Visual Audit (all fresh `v3.3.0` Desktop captures inspected via `read_file`):**
  - Calm neutral charcoal surfaces (3–6% wallpaper tint, zero maroon bleed), friendly **`Galaxy F42 5G`** name + rename pencil, bottom-left device pill, balanced 2-column Settings w/ real Windows accent dot, sticky `Rules & Privacy` header + `Send Live Test Toast` CTA, unmistakable OFF-state switch contrast, keycap badges (`Win` `Shift` `S`), segmented `Mirror & Cam` (`Screen Mirroring · Virtual Camera · Mic & Wireless Headset`), 1-Tap Wireless Headset Mode, Single-App Window Launch, Quick Scratchpad, and clean `Install APK` button.
- **Automated Quality Gates:** `cargo clippy --release -- -D warnings` (0 warnings), Rust tests (`8/8`), `tsc --noEmit` (0 errors), Vite build (`400.1 kB` JS / `28.7 kB` CSS), Android `lintDebug`, `testDebugUnitTest`, `lintVitalRelease`, and R8 `assembleRelease` all PASS.
- **Honest Manual Follow-Up Notes:** `SM-E426B` was unplugged from USB ADB during the final install step, so live Android `v3.3.0` APK installation & fresh Android Desk Stand / Sketch / Dock screenshots remain ready to capture as soon as USB debugging is plugged back in. Real `Wireless Headset` acoustic call test & physical Android 14/15/16 verification also remain open for user feedback. Generated lightweight `docs/demo.gif` (`710.2 KB`, 9-view desktop walkthrough) via `ffmpeg`.

---

# BridgerDroid v3.2.0 — Live Hardware QA Audit

**Date:** 2026-12-28  
**PC:** Windows 11 (`DESKTOP-SENSER`, x64) — `BridgerDroid_3.2.0_x64-setup.exe` (`5,668,681 bytes`, SHA-256 `DB1FFAF9E696641539FC4F9586B47499FB68A341F615A46118D164D6E2BD3C97`)  
**Phone:** Samsung Galaxy F42 5G (`SM-E426B`, `R9ZR90Q3WPD`, Android 13 / API 33 / One UI 5.1) — signed R8-minified `app-release.apk` (`4,398,926 bytes`, `versionCode = 7`, `versionName = "3.2.0"`, SHA-256 `EEE9F845B5E4CC6B864E60E8774710FB3446A63D2BEC4ABA2AC2DD828DE8485F`)

## v3.2.0 Highlights & Live Verification
- **Android 14/15/16 FGS crash fix:** Split `mediaProjection` into dedicated `MirrorForegroundService` started strictly after user consent; hardened `BridgeForegroundService` with `ServiceCompat.startForeground(..., FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)` + `DATA_SYNC` fallback; added local uncaught crash recorder (`last_crash.txt` + Copy button). *Note: verified API-35 lint/compile compliance + live launch on API 33 (`SM-E426B`); physical Android 14/15 hardware test remains open for community verification.*
- **MirrorModule coroutine lifecycle fix:** Fixed `MirrorConsentActivity` passing its dying `lifecycleScope` to `MirrorModule.onConsentGranted(...)`; encoder & audio capture now run on `BridgeForegroundService`'s long-lived scope so mirroring survives consent activity `finish()`.
- **Ultra-Private Notification Mode:** 1-click shield toggle + granular `Hide logo on ALL popups`, `Show app name`, `Show sender name`, `Show short snippet`, and max snippet length (`0/15/24/40/80`), verified visually in `docs/screenshots/desktop-notifications-rules.png`.
- **Desktop & Android Polish:** Dynamic sidebar + Modules drawer, first-run 3-step Setup Wizard, borderless always-on-top PiP (`open_pip_window`), `ITaskbarList3` taskbar progress, justified keyboard-driven Gallery (`6,152` items indexed on `SM-E426B`), actionable empty states, Multi-Device quick switcher, Tailscale/WireGuard Remote Mode, `en.json` i18n scaffolding, Ambient Light Auto-Dim (`Sensor.TYPE_LIGHT`) on Desk Stand, Material You `<monochrome>` icon, Predictive Back, ongoing `Stop Streams` notification action, and Dual-Pane `NavigationRail` (`screenWidthDp >= 720`).
- **Live v3.2.0 Metrics:**
  - `cargo clippy --release -- -D warnings`: **PASS (0 warnings)** · `cargo test --release`: **8/8 PASS** · `tsc --noEmit`: **0 errors** · Android `lintDebug` + `testDebugUnitTest` + R8 `assembleRelease`: **PASS (0 errors)**
  - Hibernated tray idle RAM: **`28.56 MB` WS / `7.89 MB` private** (`12.48 MB` immediately post-trim), **`0` WebView2 children**, **`0.078 s` CPU / 10 s**, `RESPONDING = True`
  - Live `2-Second System Self-Test`: `USB ADB · 3 ms RTT`, `ECDSA P-256`, `Port 53317 allowed`, `COM registered`, `42.3 MB working set` (full window open)
  - All Desktop screenshots replaced with clean `v3.2.0` captures via background `PrintWindow` (zero old `v1.2`/`v2.0` shots left).
  - CI timeout fix: added Rust, npm, and Gradle caching + raised job timeouts (`25/30/20m`) in `.github/workflows/ci.yml`.
  - Android auto-update config: added `obtainium.json` + `winget/manifests/s/SenseGamein1/BridgerDroid/3.2.0/`.

---

# BridgerDroid v3.0.0 — Live Hardware QA Audit

**Date:** 2026-12-26  
**PC:** Windows 11 (`DESKTOP-SENSER`, x64) — `BridgerDroid_3.0.0_x64-setup.exe` (`5,636,628 bytes`)  
**Phone:** Samsung Galaxy F42 5G (`SM-E426B`, `R9ZR90Q3WPD`, Android 13 / API 33 / One UI 5.1) — signed R8-minified `app-release.apk` (`4,381,762 bytes`, `versionCode = 5`, `versionName = "3.0.0"`)

---

## Automated Quality Gates

| Check | Result |
| :--- | :---: |
| `cargo clippy --release -- -D warnings` | **PASS (0 warnings)** |
| `cargo test --release` | **PASS (8/8 tests)** |
| `npm --prefix desktop run typecheck` (`tsc --noEmit`) | **PASS (0 errors)** |
| `npm --prefix desktop run build` (Vite) | **PASS (`359.1 kB` JS / `24.0 kB` CSS)** |
| `npm --prefix desktop run tauri build` (NSIS) | **PASS (`5.38 MiB`)** |
| Android `lintDebug` | **PASS (0 errors)** |
| Android `testDebugUnitTest` | **PASS** |
| Android `assembleRelease` (R8 minified) | **PASS (`4.18 MiB`)** |

---

## Real Live Performance & Memory Audit (Hibernated in Windows Tray)

| Metric | v2.0.0 Baseline | v3.0.0 Measured | Target |
| :--- | :---: | :---: | :---: |
| **Tray Working Set RAM** | `59.1 MB` | **`28.24 MB`** (`26.44 MB` init) | `< 45 MB` |
| **Tray Private Memory** | — | **`7.49 MB`** | — |
| **Idle `msedgewebview2.exe` Children** | 0 (before flyout) / 1 (`127.1 MB` pre-fix) | **`0`** (lazy-created & destroyed on blur) | `0` |
| **Idle CPU Delta (10 s)** | `156.8 s` cumulative | **`0.094 s`** (`< 0.2%` total multi-core CPU) | `< 1%` |
| **USB ADB Round-Trip Latency** | `4–5 ms` | **`5 ms` (Desktop) / `9 ms` (Android cold)** | `< 10 ms` |

---

## Core Bug Extermination Verification

| Issue | Live Verification Result |
| :--- | :--- |
| **Duplicate Notifications (1 w/ icon, 1 w/o)** | Fixed root cause in both `BridgeNotificationListener.kt` (`FLAG_GROUP_SUMMARY` filter + 12 s cross-key dedupe + safe `<queries>`/`runCatching` icon load — **0 `E/Icon` errors** in live logcat) and `notifications.rs` (30 s content-hash dedupe + 4 strict single-choice modes: `concise`, `balanced`, `rich`, `private`, plus `whisper` pill + Live Test Toast). |
| **Zero-Button Android → PC Auto-Clipboard** | **VERIFIED LIVE:** `READ_LOGS` added to `AndroidManifest.xml`, granted via ADB Booster (`READ_LOGS=granted`, `SYSTEM_ALERT_WINDOW=allow`, `READ_CLIPBOARD=allow`). Logcat confirmed: `Zero-button READ_LOGS clipboard hook started (0% idle CPU)` → `Auto-synced phone clipboard (42 chars) -> PC` **with zero button press**. Zero `E/ClipboardService` denials. |
| **"Use as Camera" Instant Crash** | **VERIFIED LIVE:** Stride- and pixelStride-aware `yuv420888ToJpeg`, runtime permission check, and thread-safe session lifecycle ran cleanly on `SM-E426B`: `[VCam] Streaming front camera (640x480) -> PC`, UI flipped to `Streaming live to Windows Virtual Camera [Stop]`, **ZERO `AndroidRuntime` fatal exceptions**. |
| **Idle "Breathing" Animations** | Removed all idle opacity/scale loops on both Desktop and Android. Replaced with static `tabular-nums` pills (`USB · 5 ms` emerald / `LAN` accent). |
| **Hidden Flyout WebView2 RAM Leak** | Caught during v3.0.0 live audit (`KIDS=1`, `127.1 MB` `msedgewebview2.exe`). Fixed by removing static `flyout` from `tauri.conf.json`, creating lazily on tray click, and `.destroy()`ing on blur/close (`KIDS=0`, **`28.24 MB` WS**). |
| **Android Visual / Navigation Polish** | Caught & fixed live on `SM-E426B`: `"Featur / es"` wrap & redundant Home buttons (replaced with PC Live Vitals dashboard + collapsible pairing), missing initial `Ping` (`RTT: -- ms` → `USB ADB · 9ms`), Desk Stand Back-button portrait restore (`BackHandler` + `SCREEN_ORIENTATION_PORTRAIT`), and Sketch Pad `"Sen / d / PN / G"` wrap (now full-width `Send Transparent PNG to PC`). |
| **Installer & Explorer Integration** | NSIS exit `0`, `bridgerdroid_vcam.dll` (`156,160 B`) deployed, `HKCU\...\*\shell\BridgerDroidSend` (`Send to Phone (BridgerDroid)`) registered, Private-LAN firewall rules verified active. |
| **Offline Queue Delivery** | **VERIFIED LIVE:** Logcat confirmed `[OfflineQueue] Queued text (1 waiting)` → `[OfflineQueue] Delivered 1 queued item(s) to PC!` automatically upon reconnect. |

---

## Live Observations & Items Requiring Manual User Interaction
- **Phone's own BridgerDroid notifications** are currently muted in Android Settings by user preference (`Suppressing notification from package io.bridgerdroid.app by user request`); harmless, re-enable in Android App Info if you want phone-side connect/disconnect banners.
- **Microsoft Phone Link (`com.microsoft.appmanager`)** remains enabled in `enabled_notification_listeners` on `SM-E426B` alongside BridgerDroid.
- **Interactive hardware checks left for end-user confirmation:** real incoming cellular call auto-pause/resume check, live Zoom/Discord virtual camera & VB-Cable mic call test, and `MediaProjection` screen-mirroring consent dialog tap on device (requires live user tap on system prompt).
- **Tier 2 (`platform/macos.rs` & `/ios` SwiftUI)** remains clearly marked Preview / CI-checked without physical Apple hardware testing.
