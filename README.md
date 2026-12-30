<div align="center">

<img src="docs/logo.svg" alt="BridgerDroid Logo" width="112" height="112" />

<h1>BridgerDroid</h1>

<p><strong>Zero-bloat, privacy-first Windows 11 ↔ Android continuity &amp; control suite.</strong><br/>
A flagship Material 3 open-source successor to Microsoft Phone Link — built with Tauri v2, Rust, and Kotlin/Jetpack Compose.</p>

<p>
  <a href="https://github.com/SenseGamein1/BridgerDroid/releases/latest">
    <img src="https://img.shields.io/github/v/release/SenseGamein1/BridgerDroid?style=flat-square&color=727CF5&label=Release" alt="Latest Release" />
  </a>
  <a href="https://bridgerbase.sensegamein.workers.dev">
    <img src="https://img.shields.io/badge/BridgerBase-Community_Hub_%26_Chat-727CF5?style=flat-square" alt="BridgerBase Community Hub" />
  </a>
  <a href="https://github.com/SenseGamein1/BridgerDroid/blob/main/obtainium.json">
    <img src="https://img.shields.io/badge/Obtainium-Auto--Update_APK-5C6BC0?style=flat-square" alt="Obtainium Auto-Update" />
  </a>
  <a href="PRIVACY.md">
    <img src="https://img.shields.io/badge/Privacy-Zero_IP_Tracking-16A34A?style=flat-square" alt="Zero IP Tracking" />
  </a>
  <img src="https://img.shields.io/badge/Windows_11-Native_Tier_1-0078D4?style=flat-square&logo=windows11&logoColor=white" alt="Windows 11" />
  <img src="https://img.shields.io/badge/Android_8.0+-Native_Tier_1-3DDC84?style=flat-square&logo=android&logoColor=white" alt="Android 8.0+" />
  <img src="https://img.shields.io/badge/Idle_RAM-30.1_MB_(9.6_MB_Priv)-16A34A?style=flat-square" alt="30.1 MB Idle RAM" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" />
</p>

<p>
  <a href="https://bridgerbase.sensegamein.workers.dev"><strong>BridgerBase Community</strong></a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#why-bridgerdroid">Why BridgerDroid?</a> ·
  <a href="#features">Features</a> ·
  <a href="#3-step-setup">Quick Setup</a> ·
  <a href="PRIVACY.md">Privacy</a> ·
  <a href="#faq--troubleshooting">FAQ</a>
</p>

</div>

---

## Screenshots

### Android (Material 3 · Immersive Desk Stand · BridgerBase · Zero Idle Animations)

<p align="center">
  <img src="docs/screenshots/android-home.png" width="19%" alt="Live Connected Dashboard" />
  <img src="docs/screenshots/android-dock.png" width="19%" alt="Custom PC Dock" />
  <img src="docs/screenshots/android-trackpad.png" width="19%" alt="Pro Trackpad & Live Keyboard" />
  <img src="docs/screenshots/android-features.png" width="19%" alt="Lazy Feature Modules" />
  <img src="docs/screenshots/android-health.png" width="19%" alt="BridgerBase & Zero-PII Settings" />
</p>

<p align="center">
  <img src="docs/screenshots/android-deskstand.png" width="76%" alt="Immersive Fullscreen AMOLED Desk Stand — Clock, Battery Temp, Live CPU/RAM Sparklines & Media" />
</p>

### BridgerBase — Free Community Hub, Chat & Feedback ([bridgerbase.sensegamein.workers.dev](https://bridgerbase.sensegamein.workers.dev))

| Community Hub & Downloads | Zero-Account Chat Rooms (`.bdeck`) | Feedback, Crash Reports & Roadmap |
| :---: | :---: | :---: |
| ![BridgerBase Home](docs/screenshots/bridgerbase-home.png) | ![BridgerBase Chat](docs/screenshots/bridgerbase-chat.png) | ![BridgerBase Feedback](docs/screenshots/bridgerbase-feedback.png) |

### Desktop (Windows 11 · Unified Material 3 · Phone Wallpaper Dynamic Theme)

<p align="center">
  <img src="docs/demo.gif" width="92%" alt="BridgerDroid v3.8.0 Desktop Walkthrough" />
</p>

<p align="center">
  <img src="docs/screenshots/desktop-dock.png" width="92%" alt="BridgerDroid v3.8.0 Material 3 Desktop — PC Dock & Audio Mixer" />
</p>

| Calls, SMS & Find My Phone | Segmented Mirror & Cam (PC Second Screen + PiP) |
| :---: | :---: |
| ![Calls & SMS](docs/screenshots/desktop-calls.png) | ![Mirror & Camera](docs/screenshots/desktop-mirror.png) |

| Windows Virtual Camera (Segmented Controls) | 1-Tap Wireless Headset Mode (Echo Guard) |
| :---: | :---: |
| ![Virtual Camera](docs/screenshots/desktop-camera.png) | ![Wireless Headset](docs/screenshots/desktop-headset.png) |

| Settings, File Sharing & Port Controls | Universal Web ShareDrop (Zero-Install LAN) |
| :---: | :---: |
| ![Desktop Settings](docs/screenshots/desktop-settings.png) | ![Web ShareDrop](docs/screenshots/desktop-sharedrop.png) |

> *Screenshots captured live on Windows 11 + Samsung Galaxy F42 5G (`SM-E426B`) with personal content omitted. See [QA_AUDIT.md](QA_AUDIT.md) and [PRIVACY.md](PRIVACY.md) for verified v3.8.0 details.*

---

## Why BridgerDroid?

| Capability | BridgerDroid v3.6 | Microsoft Phone Link |
| :--- | :---: | :---: |
| **Desktop Idle Tray RAM** | **30.1 MB WS / 9.6 MB private** (`0` idle WebView2 procs!) | 180–350+ MB |
| **Idle CPU** | **0.013%** (`0.016 s` / 10 s; event-driven `WM_CLIPBOARDUPDATE`) | Elevated background |
| **Account / Cloud Required** | **None** — 100% local TLS 1.3 + pinned ECDSA P-256 | Microsoft Account required |
| **Ethernet-Only PC Support** | **Yes** — mDNS + UDP broadcast fallback | Limited |
| **Wired USB Latency** | **3–5 ms** — automatic ADB reverse tunneling | No |
| **Zero-Button Dual-Way Auto Clipboard** | **Yes** — `READ_LOGS` logcat hook + overlay + Accessibility fallback | Buggy / inconsistent |
| **ALL Android System & Termux Notifications** | **Yes** — mirrors apps, `android`, SystemUI, One UI & **Termux** (strict 1-alert dedupe!) | Filtered / incomplete |
| **Native Phone Gallery (`MediaStore`)** | **Yes** — Month/Year scrubber, OCR, Shift multi-select & lossless originals | Yes (heavy) |
| **PC Keyboard & Mouse → Phone (Multi Control)** | **Yes** — `Ctrl+Alt+P` + optional Edge-Slide on any Windows 11 PC | Galaxy Book only |
| **Virtual Camera (`MFCreateVirtualCamera`) & RNNoise Mic** | **Yes** — `bridgerdroid_vcam.dll` + pure-Rust `nnnoiseless` + VB-Cable router | No |
| **Hardware Screen Mirroring (WebCodecs H.264)** | **Yes** — `MediaProjection` + Ultra-Light 540p + Screen-Off saver | No |
| **PC Audio → Phone Headphones (AudioRelay)** | **Yes** — reverse WASAPI Loopback streaming | No |
| **AMOLED Desk Stand & Quick Sign Pad** | **Yes** — 3 swipeable modes w/ Dim & pixel-shift + transparent PNG signature pad | No |
| **Wake-on-LAN, Game Mode & Auto-Privacy Shield** | **Yes** — auto-hides toasts in OBS/Zoom & pauses polling in fullscreen games | No |
| **Universal Web ShareDrop (iOS / Mac / Linux)** | **Yes** — zero-install LAN web portal + QR | No |
| **Heavy Blur / Liquid-Glass Overhead** | **Zero** — calm Material 3 tonal surfaces & `tabular-nums` | Heavy Mica/effects |
| **Open Source** | **MIT** | Proprietary |

---

## Features

### Tier 1 — Native Windows 11, Linux & Android (`v3.8.2`, Live Hardware Verified)

- **Virtual Camera HKLM Fix, Sharper Interactive Mirroring & Android Theming (`v3.8.2`)**
  - **Virtual Camera UAC Fix:** Fixed `bridgerdroid_vcam.dll` writing to `HKEY_CLASSES_ROOT` (which Windows silently redirected to `HKCU` when shadowed), now registering directly under `HKLM\SOFTWARE\Classes` so Windows 11 `FrameServer` and Windows 10 DirectShow reliably detect *BridgerDroid Camera*.
  - **Home Gallery Auto-Load & Alive Touches:** Reconnecting automatically hydrates thumbnails for the first 8 captures (zero empty *Recent Phone Captures*), added **Now Playing** mini controls, 1-click **Ping** RTT readout, inline **Beam URL**, version pill in Settings, and a subtle one-shot activity indicator flash (0% idle animation).
  - **Sharper Screen Mirroring + Wireless Controls:** Defaulted to 720p with higher CBR/VBR bitrate (`3.5 / 6 / 12 Mbps`), added full tap/swipe/scroll/keyboard/Back/Home/Recents/Power controls directly inside the main Mirror preview, and added encrypted wireless Accessibility fallback for the Full edition when USB ADB isn't attached.
  - **Android Appearance & Theme Controls:** Choose **Auto / Light / Dark / AMOLED Black** plus **Wallpaper Dynamic** or 5 curated accent swatches (*Indigo, Emerald, Rose, Amber, Ocean*) matching Desktop.

- **Windows Freeze / Deadlock Hotfix (`v3.8.1`)**
  - Fixed the root-cause Win32 STA UI deadlock (`"Not Responding"` / Event ID 1002 hang on launch & reconnect) where `get_comms_snapshot` invoked WinRT SMTC (`GlobalSystemMediaTransportControlsSessionManager::RequestAsync().get()`) synchronously on the UI thread.
  - Cached PC media state off-thread, wrapped WinRT SMTC and OCR calls in bounded MTA worker threads, moved `check_for_updates` and `get_comms_snapshot` to `async fn` + `spawn_blocking`, and dispatched `ITaskbarList3` taskbar progress updates safely on the owning UI thread.

- **In-App APK Updater, Global Drag-and-Drop, Customizable Home & Codec/PiP Fixes (`v3.8.0`)**
  - **In-App Direct APK Updater (Android):** Downloads the matching **Standard** or **Full** edition APK straight inside BridgerDroid with live progress, strict SHA-256 verification against `SHA256SUMS.txt`, and native installer launch (zero browser hops).
  - **Global Drag-and-Drop + Queue Mode (Desktop):** Drop files anywhere onto BridgerDroid Windows to beam uncompressed originals straight to your phone (or queue for 1-click **Send All** when offline).
  - **Customizable & Reorderable Home Dashboard:** Add, hide, and reorder 8 Home cards (**Quick File Drop Zone**, Ongoing Events, Recent Captures, Latest Clipboard, Audio Output, Notifications, Quick Controls, **PC Quick Actions**) with 1-click **Reset Default**.
  - **H.264 Mirroring, Camera PiP & 1080p Fixes:** Eliminated `"Unknown or ambiguous codec name"` via strict SPS validation + WebCodecs `isConfigSupported()` probing, fixed Camera PiP & Tray Flyout IPC capabilities (`"pip"`, `"flyout"`), added live Camera-stop clearing inside PiP, and unlocked true **1080p** Android Virtual Camera output.

- **PiP Fix, Two-Way Camera Sync, Clipboard Image Fix & Flagship Android UI (`v3.7.0`)**
  - Fixed Pop-Out PiP H.264 stalling (dynamic SPS codec detection, zero-re-render canvas painting, subscribe-before-snapshot order & software/hardware decode fallback).
  - Live two-way Camera sync (zoom, filter, lens, torch, fps, resolution) with zero-restart Camera2 updates and pooled filter bitmaps for smoother streaming.
  - Fixed externally copied clipboard images turning into garbage text symbols (reads `image/*` URIs via `ImageDecoder` before text fallback) plus optional sync confirmation toast and **`Send key = Enter`** toggle on the Phone keyboard.
  - Fixed **PC Second Screen** button on Android (handles `TabHandoff` directly with inline link fallback), moved **Remote PC Power** to Home, upgraded **Sketch & Signature Studio** (Pen, Highlighter, Eraser, Backgrounds, Save PNG), introduced chunky tactile capsule sliders + Audio Mixer `-5%/+5%` step controls, and unified the `More` section with collapsible Termux/security details.

- **Tray Reopen Hotfix, Unbreakable `/v1/check` & One-Time Update Ping (`v3.6.1`)**
  - Fixed Desktop failing to reopen after `--minimized` / tray hibernation (`visible=true` + off-main-thread WebView2 recreation + async close-to-tray destroy).
  - Hardened BridgerBase `/v1/check` with zero-quota GitHub redirect resolution, D1 `release_cache`, and client-side degraded-mode fallback so update checks never get stuck on rate-limited fallback tags.
  - Added silent, once-per-release background update notification pings on Windows and Android (respecting `auto_update_check`; deduplicated Android startup check).

- **PC Second Screen, Interactive PiP & Shell-Freeze Fix (`v3.6.0`)**
  - **Zero-Driver PC Second Screen (`:53326`):** Cast your Windows screen straight to any Android phone, tablet, or iPad browser over LAN/USB (`MJPEG` + touch-to-click / right-click / Fit/Fill / Fullscreen) with 1 tap from Desktop **Mirror & Cam** or Android **Features** — zero virtual display driver required.
  - **Interactive Pop-Out PiP Window:** Rebuilt with separate SPS/PPS + IDR caching, a slim draggable top bar, tap/swipe/scroll forwarding mapped to phone resolution, and a quick keyboard input bar.
  - **Alt+Tab / Taskbar Freeze Fix:** Throttled mirror frame emits strictly to visible `main`/`pip` windows (zero hidden-window event flooding), guarded `ITaskbarList3` COM calls so Explorer isn't spammed every second, and added automatic stuck-modifier (`Alt`/`Ctrl`/`Shift`/`Win`) key-up release on exit.
  - **Motorola / Redmi QR Scanner & Port `53317` Conflict UX:** Compact QR payloads with generous white quiet zones, rotation-aware YUV decoding, `TRY_HARDER` + inverted + `GlobalHistogramBinarizer` fallback, tap-to-focus, flash toggle, **Scan QR from Gallery**, **Paste Pairing Link**, and a clear amber banner when port `53317` is occupied (e.g., Smart Connect / LocalSend) and auto-switches.
  - **Customizable Home, File Sharing Controls, PPT Remote & Signing:** Toggle which cards appear on Home, configure auto-accept / open-on-receive / ShareDrop `Pending/` / max clipboard image MB / listen port, use the upgraded **PPT Presenter Remote** (live talk timer, `F5`, `B`, `Esc`, huge Prev/Next), follow the built-in 3-tap **Android 13+ "Restricted setting"** unlock guide in Full edition, and get consistently **release-keystore-signed** APKs.

- **BridgerBase Community Hub, Full-Screen Auto-Updater & Zero-PII Transparency (`v3.6.0`)**
  - Official free, zero-account hub at **[bridgerbase.sensegamein.workers.dev](https://bridgerbase.sensegamein.workers.dev)** — unified frameless obsidian `#09090B` editorial design with interlocking bridge **`/favicon.svg`**, sun/moon icon theme toggle across all 4 pages, verified `390×844` mobile layout (`0px` overflow), community chat rooms (`#general`, `#help-and-setup`, `#deck-sharing` w/ `.bdeck` cards, `#feature-ideas`), feedback & crash inbox, public approved roadmap, and real binary download tracking.
  - Hardened Cloudflare Worker + index-first D1 SQLite: **per-request CSP script nonces**, `textContent` XSS-safe rendering, 12-bit SHA-256 PoW anti-spam, HMAC-SHA256 `HttpOnly` admin auth w/ brute-force lockout, and daily retention cleanup.
  - **Self-healing & transparent:** In-app **Quick Feedback**, 1-click **Send Crash Report**, **Inspect Exact Request** URL preview, and toggleable **Anonymous Daily Count** (OFF = **0 bytes** sent; fallback directly to GitHub Releases if unreachable). Plain-English **[PRIVACY.md](PRIVACY.md)**.

- **3-Lane QoS Transport & Peak Reliability**
  - Priority writer across Rust & Kotlin (`CHANNEL_CONTROL > CHANNEL_REALTIME > CHANNEL_BULK` with `32 KB` bulk chunk pacing and drop-old media conflation) keeps Trackpad, Dock, and Ping responsive (`2–4 ms` LAN/USB) even during large file drops — **100% backward-compatible wire protocol**.
  - **Self-healing reconnect**, strict **SemVer policy** ([VERSIONING.md](VERSIONING.md)), **IzzyOnDroid Fastlane metadata** (`fastlane/metadata/android/en-US/`), and **1-click Obtainium auto-updates** ([obtainium.json](obtainium.json)).
- **Unified Flagship Material 3 Studio (Zero Raw Browser Controls)**
  - **Calm Neutral Charcoal Dark Surfaces** (3–6% subtle wallpaper tint cap — zero saturated color bleed), custom `<M3Switch>`, `<M3Segmented>`, `<M3Select>`, tactile **Keycap Badges** (`Win` `Shift` `S`), real Windows accent swatch dot, bottom-left **connected device pill & switcher**, and friendly device names (`SM-E426B` → `Galaxy F42 5G` + click-to-rename).
  - **Active Home Daily Cockpit** (Recent Phone Captures, Latest Clipboard, Audio Output Switcher, Unread Notifications, **Device & Setup** drawer) + **Synced Quick Scratchpad & Snippet Vault** (`ScratchpadSync`).
  - **Dynamic Sidebar & First-Run Setup Wizard**, **Lazy Tray Quick-Flyout**, **Borderless PiP**, **`ITaskbarList3` Taskbar Progress**, **`Ctrl+K` Command Palette**, **2-Second System Self-Test** (w/ redacted report), and **Tailscale/WireGuard Remote Mode**.
  - **Segmented `Mirror & Cam` Studio** (`Screen Mirroring · Virtual Camera · Mic & Wireless Headset`) with **1-Tap Wireless Headset Mode** (AudioRelay + RNNoise Mic w/ echo guard) and **Single-App Window Launch** (USB ADB or PiP fallback).
  - **Overhauled Android UI** — True **immersive fullscreen `HorizontalPager` Desk Stand** (`WindowInsetsControllerCompat`, auto-fade chrome, 60s CPU/RAM `Canvas` sparklines, `12h/24h`, `Auto-Dim`, smart idle hero tiles, **hardware volume rocker → PC volume**), live auto-synced Volume Mixer w/ Material icons, segmented **Control Tab** (`Trackpad · Cam & Mic · Sketch`), **dark-slate checkerboard Sketch Pad** w/ Redo & S-Pen filter, status dots on Features, and collapsible **`All Permissions Healthy ✓`** banner on Health.
- **Single-Alert Notifications (incl. Android System & Termux) + Ultra-Private Mode**
  - **1-Click Ultra-Private Popups Toggle** — suppress logos completely and show only `"1 new notification"` with granular toggles for app name, sender name, short snippet, and max character length (`0/15/24/40/80`).
  - Strict **single-choice Notification Style Mode** (never fires duplicates): **Concise / Short**, **Balanced**, **Rich** (inline hero images & threads), **Private**, and **Whisper Pill**, with a **Live Test Toast preview** inside the slide-over **Rules & Privacy Drawer**.
  - Cross-key content deduplication & `FLAG_GROUP_SUMMARY` twin suppression eliminate double WhatsApp alerts; `<queries>` + safe icon fallback eliminates missing-icon twins.
  - Smart Samsung/IME keyboard noise filter, per-app matrix (`Allow` / `Mute` / `★ Priority`), Quiet Hours, DND sync, dedicated **Calls & SMS** view (auto-pause PC media only if actively playing!), Battery Guardian (**80/85/90% charge limit + overheat alerts**), and **Find / Ring My Phone**.
- **Zero-Button Two-Way Auto Clipboard, Smart Chips & OTP Bridge**
  - 3-tier Android background clipboard (**1-click USB ADB `READ_LOGS` + overlay**, opt-in **Accessibility fallback**, Quick Settings Tile / Share Sheet + **Offline "Deliver When Home" Queue**).
  - Event-driven Windows **`WM_CLIPBOARDUPDATE`** listener (**0% idle CPU!**), SHA-256 loop suppression, **Smart Regex Chips** (clean tracking URL params, color swatch preview, UPI open, phone digits), **Paste Stack (`Ctrl+Alt+V`)**, custom retention / Never Delete, Undo snackbar, and **`Ctrl+Shift+V` OTP Auto-Type**.
- **Native `MediaStore` Gallery, ShareDrop, Folder Watcher & APK Tools**
  - **Justified aspect-ratio grid**, **full keyboard navigation** (`Arrows`, `Space` quick-look, `Ctrl+C` original, `O` OCR, `Del` trash, `Esc`), filter chips (`All · Screenshots · Camera · Videos · WhatsApp`), sticky **Month/Year scrubber**, hover quick-actions (`Copy / OCR / Save`), **Windows OCR text extraction**, Shift-click multi-select floating bar, **100% uncompressed originals**, actionable empty states, and **Explorer right-click *"Send to Phone"***.
  - **Zero-Install LAN Web ShareDrop** (`:53318`) with QR code for iPhone/iPad/Mac/Linux, **Folder / Build Watcher (*"Ping Me When Done"*)**, **ADB APK Sideloader & App Backup**, and quick storage drawer.
- **Custom PC Dock, Desk Stand, Virtual Cam/Mic & Screen Mirroring**
  - **Horizontal AMOLED Desk Stand** (3 modes: *Clock & PC HUD w/ Dim toggle, battery temp, PC CPU/RAM & 2px/60s pixel-shift*, *Vertical Audio Mixer*, *PC Dock*), equal-width tab strip (zero scrolling needed for 4 decks), **One-Tap Workspace Scenes**, `.bdeck` import/export, **`BiometricPrompt` step-up approval** for sensitive commands, and **Termux `RUN_COMMAND` hooks**.
  - **Crash-Free Virtual Camera** (`bridgerdroid_vcam.dll` with zero-admin `HKCU` `MFCreateVirtualCamera`, **1×–5× zoom**, **6 live filters**: Natural/Warm/Cool/B&W/Vivid/Cinema + torch & lens switch), **Virtual Mic** (pure-Rust **`nnnoiseless`** RNNoise checkbox, **1-click in-app VB-Cable download & installer**, live VU meter), **AudioRelay** (PC WASAPI Loopback → Phone headphones), and **Hardware Screen Mirroring** (`MediaProjection` H.264 → **WebCodecs `VideoDecoder`** `<canvas>`, Ultra-Light 540p & Screen-Off saver).
  - **Pro Trackpad & Live PC Keyboard** (**Compact / Large / Max touchpad sizes**, modifier bar, right-edge scroll strip, Presentation Mode), **Quick Sign / Sketch Pad** (transparent PNG → Windows clipboard), **Reverse PC Screenshot (`Ctrl+Alt+S` → Phone)**, **Multi Control (`Ctrl+Alt+P` + Edge-Slide)**, **Auto-Privacy Shield** (OBS/Zoom/Teams), **Auto Game Mode**, **Wake-on-LAN**, **Walk-Away Auto-Lock**, and **SHA-256 Verified Auto-Updater**.

### Tier 2 — Cross-Platform Ready

| Component | Status | Notes |
| :--- | :---: | :--- |
| **macOS Desktop (`platform/macos.rs`)** | CI Checked / Preview | Shared Tauri/Rust core; automated macOS `.dmg` workflow in `.github/workflows/release.yml` |
| **iOS Companion (`/ios` SwiftUI)** | Community Preview | SwiftUI protocol scaffold (requires Xcode); iPhone/iPad works day-1 via **Web ShareDrop** |
| **Linux Desktop (`platform/linux.rs`)** | Packaged (`v3.8.0`) | Native `.AppImage` & `.deb` with PipeWire/PulseAudio, MPRIS, `xdotool`/`wtype`, `notify-send` & UFW support |
| **Chrome Extension (`browser-ext/`)** | Packaged (`v3.8.0`) | Manifest V3 `.zip` with right-click send link/image/text to phone + timestamp-preserving tab handoff |

---

## 3-Step Setup

1. **Download from [Releases](https://github.com/SenseGamein1/BridgerDroid/releases/latest):**
   - Windows: `BridgerDroid_3.8.2_x64-setup.exe` (configures Private-LAN Firewall rules, tray auto-start, Explorer *"Send to Phone"*, and `bridgerdroid_vcam.dll`).
   - Linux: `.AppImage` or `.deb` package.
   - `winget` manifest: `winget/manifests/s/SenseGamein1/BridgerDroid/3.8.2/`.
   - Android (signed, R8-minified, Android 8.0+ / API 26–35):
     - **Standard APK (recommended):** `BridgerDroid-v3.8.2-standard.apk` — Play-Protect clean (zero SMS, Call, Notification Listener, or Accessibility permissions/code).
     - **Full APK (opt-in power users):** `BridgerDroid-v3.8.2-full.apk` — adds Notification Mirroring, OTP Auto-Type, Auto-Clipboard (`READ_LOGS` / Overlay / Accessibility), Calls/SMS, and Termux hooks.
     - Import [`obtainium.json`](obtainium.json) into **[Obtainium](https://github.com/ImranR98/Obtainium)** for automatic APK updates straight from GitHub Releases!
   - Optional: `BridgerDroid-ChromeExt.zip` (load unpacked in `chrome://extensions`).
2. **Install & Launch Both Apps:**
   - Run the Windows installer — starts cleanly with zero taskbar clutter when minimized to tray.
   - Install the APK and grant notification/media permissions in **More → Health** (or plug in USB Debugging and click **1-Click ADB Permission Booster** on Desktop for zero-button background clipboard sync).
3. **Pair in 5 Seconds:**
   - Scan the **Desktop QR Code** or enter the **6-digit PIN** over LAN or USB (`127.0.0.1:53317`). Verify release hashes anytime via `SHA256SUMS.txt`.

---

## FAQ & Troubleshooting

- **Samsung One UI kills background sync:** Open **Settings → Apps → BridgerDroid → Battery → Unrestricted** and remove from *Sleeping apps*.
- **Zero-button clipboard on Android 10–15 without ADB:** Open **More → Auto-Clipboard Engine → Enable Accessibility Fallback** (lightweight, `canRetrieveWindowContent="false"`).
- **Windows SmartScreen warning on unsigned indie installer:** Click **More info → Run anyway**, verify SHA-256 against `SHA256SUMS.txt`, or build from source below. *(Free OSS code signing via SignPath Foundation is tracked for upcoming releases.)*
- **Virtual Mic routing in Discord/Zoom:** Click **1-Click Download & Install VB-Cable** right inside **Mirror & Cam** (no browser needed!) — accept the Windows UAC prompt, click *Install Driver*, and BridgerDroid auto-detects `CABLE Input` and prevents mic audio from spilling into your speakers.

---

## Build from Source

```powershell
# Desktop (typecheck, clippy, unit tests, NSIS installer)
npm --prefix desktop ci
npm --prefix desktop run typecheck
cargo clippy --release --manifest-path desktop/src-tauri/Cargo.toml -- -D warnings
cargo test --release --manifest-path desktop/src-tauri/Cargo.toml
npm --prefix desktop run tauri build

# Android (lint, unit tests, signed R8 Standard & Full APKs)
.\android\gradlew.bat -p android testFullDebugUnitTest testStandardDebugUnitTest lintVitalFullRelease lintVitalStandardRelease assembleFullRelease assembleStandardRelease
```

---

## Architecture Overview

- `shared-proto/schema/bridge.proto` — Versioned Protobuf wire schema (`"BD"` framing magic, capability bitmask, TLS 1.3 + pinned ECDSA P-256).
- `desktop/src-tauri/src/` — `core/` (Identity, mDNS/UDP, ADB, Session), `platform/` (`windows.rs` / `macos.rs` traits), `modules/` (Clipboard `WM_CLIPBOARDUPDATE`, Notifications dedupe, Gallery, Transfer, ShareDrop, Dock/Audio/RNNoise/VCam).
- `windows-vcam/` — MSVC COM `MFCreateVirtualCamera` DLL (`bridgerdroid_vcam.dll`) with zero-admin per-user `HKCU` registration.
- `android/app/src/main/java/io/bridgerdroid/app/` — Kotlin + Jetpack Compose M3, `BridgeForegroundService` + Android 14+ `MirrorForegroundService`, `MirrorModule`, `CameraStreamModule`, `ClipboardModule` (3-tier), `OfflineQueue`, `BiometricApproval`, Home Widget & Quick Settings Tiles.
- `installer/firewall-hooks.nsh` — NSIS Private-LAN firewall, Explorer context menu & clean uninstall hooks.
- `browser-ext/` & `ios/` — Manifest V3 Chrome extension (`v3.8.0`) & community SwiftUI scaffold.
- `telemetry-worker/` — **BridgerBase** Cloudflare Worker + D1 community hub, zero-PII daily check-in, and multi-channel owner alerts.

See [ARCHITECTURE.md](ARCHITECTURE.md), [PROTOCOL.md](PROTOCOL.md), and [QA_AUDIT.md](QA_AUDIT.md).

---

## Credits & Contact

- **Made in India**
- **Creator:** **Shreyansh Mishra**
- **Help & Feedback:** [sensegamein@gmail.com](mailto:sensegamein@gmail.com)
- **Issues & PRs:** [GitHub Issues](https://github.com/SenseGamein1/BridgerDroid/issues)

## License

Licensed under the [MIT License](LICENSE).
