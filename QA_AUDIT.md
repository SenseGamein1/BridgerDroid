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
