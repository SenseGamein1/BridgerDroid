<div align="center">

<img src="docs/logo.svg" alt="BridgerDroid Logo" width="112" height="112" />

<h1>BridgerDroid</h1>

<p><strong>Zero-bloat, privacy-first Windows 11 ↔ Android continuity &amp; control suite.</strong><br/>
A flagship Material 3 open-source successor to Microsoft Phone Link — built with Tauri v2, Rust, and Kotlin/Jetpack Compose.</p>

<p>
  <a href="https://github.com/SenseGamein1/BridgerDroid/releases/latest">
    <img src="https://img.shields.io/github/v/release/SenseGamein1/BridgerDroid?style=flat-square&color=727CF5&label=Release" alt="Latest Release" />
  </a>
  <a href="https://github.com/SenseGamein1/BridgerDroid/blob/main/obtainium.json">
    <img src="https://img.shields.io/badge/Obtainium-Auto--Update_APK-5C6BC0?style=flat-square" alt="Obtainium Auto-Update" />
  </a>
  <img src="https://img.shields.io/badge/Windows_11-Native_Tier_1-0078D4?style=flat-square&logo=windows11&logoColor=white" alt="Windows 11" />
  <img src="https://img.shields.io/badge/Android_8.0+-Native_Tier_1-3DDC84?style=flat-square&logo=android&logoColor=white" alt="Android 8.0+" />
  <img src="https://img.shields.io/badge/iOS_&_macOS-ShareDrop_Web_+_Preview-121420?style=flat-square&logo=apple&logoColor=white" alt="macOS and iOS" />
  <img src="https://img.shields.io/badge/Idle_RAM-28.6_MB_(7.9_MB_Priv)-16A34A?style=flat-square" alt="28.6 MB Idle RAM" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" />
</p>

<p>
  <a href="#screenshots">Screenshots</a> ·
  <a href="#why-bridgerdroid">Why BridgerDroid?</a> ·
  <a href="#features">Features</a> ·
  <a href="#3-step-setup">Quick Setup</a> ·
  <a href="#faq--troubleshooting">FAQ</a> ·
  <a href="#build-from-source">Build from Source</a>
</p>

</div>

---

## Screenshots

### Android (Material 3 · Desk Stand · Zero Idle Animations)

<p align="center">
  <img src="docs/screenshots/android-home.png" width="19%" alt="Live Connected Dashboard" />
  <img src="docs/screenshots/android-dock.png" width="19%" alt="Custom PC Dock" />
  <img src="docs/screenshots/android-trackpad.png" width="19%" alt="Pro Trackpad & Live Keyboard" />
  <img src="docs/screenshots/android-sketch.png" width="19%" alt="Quick Sign & Sketch Pad" />
  <img src="docs/screenshots/android-features.png" width="19%" alt="Lazy Feature Modules" />
</p>

<p align="center">
  <img src="docs/screenshots/android-deskstand.png" width="76%" alt="Horizontal AMOLED Desk Stand — Clock, Battery Temp, PC CPU/RAM & Media" />
</p>

### Desktop (Windows 11 · Unified Material 3 · Phone Wallpaper Dynamic Theme)

<p align="center">
  <img src="docs/screenshots/desktop-home.png" width="92%" alt="BridgerDroid v3.2 Material 3 Desktop — Live Phone Wallpaper Accent Sync" />
</p>

| All Notifications (Ultra-Private Mode + Rules) | Custom PC Dock, RNNoise Mic & AudioRelay |
| :---: | :---: |
| ![All Notifications](docs/screenshots/desktop-notifications.png) | ![PC Dock & Audio Mixer](docs/screenshots/desktop-dock.png) |

| Native Phone Gallery (Justified Grid + OCR) | Hardware Screen Mirroring & Virtual Cam PiP |
| :---: | :---: |
| ![Native Gallery](docs/screenshots/desktop-gallery.png) | ![Mirror & Camera](docs/screenshots/desktop-mirror.png) |

| Clipboard, Smart Chips & OTP Auto-Type | Universal Web ShareDrop (Zero-Install LAN) |
| :---: | :---: |
| ![Clipboard & OTP](docs/screenshots/desktop-clipboard.png) | ![Web ShareDrop](docs/screenshots/desktop-sharedrop.png) |

| Settings, Wallpaper Sync, Remote IP & Updates | Popup Style Modes, Ultra-Private & App Matrix |
| :---: | :---: |
| ![Desktop Settings](docs/screenshots/desktop-settings.png) | ![Notification Rules](docs/screenshots/desktop-notifications-rules.png) |

> *Screenshots captured live on Windows 11 + Samsung Galaxy F42 5G (`SM-E426B`, Android 13 / One UI 5.1) with personal content omitted. See [QA_AUDIT.md](QA_AUDIT.md) for verified v3.2.0 metrics.*

---

## Why BridgerDroid?

| Capability | BridgerDroid v3.2 | Microsoft Phone Link |
| :--- | :---: | :---: |
| **Desktop Idle Tray RAM** | **28.6 MB WS / 7.9 MB private** (`0` idle WebView2 procs!) | 180–350+ MB |
| **Idle CPU** | **< 0.2%** (event-driven `WM_CLIPBOARDUPDATE`, zero polling) | Elevated background |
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

### Tier 1 — Native Windows 11 & Android (`v3.2.0`, Live Hardware Verified)

- **Unified Material 3 Studio (Desktop ↔ Android)**
  - **Dynamic Sidebar & First-Run Setup Wizard** — hide unused modules from the Navigation Rail via the visual **Modules** drawer, greet brand-new installs with a 3-step 30-second QR/USB setup wizard, and switch paired devices from the **Multi-Device Quick Switcher Pill**.
  - **Phone Wallpaper → PC Dynamic Accent Sync** (pulls live `WallpaperManager` seed color from Android), plus Windows Accent, Light, Dark, and **Pure AMOLED Black** modes.
  - **Lazy System Tray Quick-Flyout (`380×520`)** & **Borderless PiP Window** — float Screen Mirroring or Virtual Camera preview always-on-top with hover-only controls; **native Windows taskbar progress (`ITaskbarList3`)** fills during transfers.
  - **Global Command Palette (`Ctrl+K`)**, **2-Second System Self-Test** (with **Copy Redacted Diagnostic Report**), **Tailscale / WireGuard Remote Mode**, **i18n scaffolding (`en.json`)**, auto-collapsing slim icon rail (`<820px`), `tabular-nums` everywhere, **zero idle breathing animations**.
  - **Android Adaptive Polish** — **Android 14/15/16-safe `MirrorForegroundService`** (eliminates startup `mediaProjection` crashes), **Ambient Light Auto-Dimming (`Sensor.TYPE_LIGHT`)** on Desk Stand, **Material You `<monochrome>` themed icon**, **Predictive Back**, ongoing notification **1-tap `Stop Streams`**, **Dual-Pane tablet/foldable/DeX rail**, and local uncaught crash reporter (`last_crash.txt`).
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
| **Chrome Extension (`browser-ext/`)** | Packaged (`v3.2.0`) | Manifest V3 `.zip` with right-click send link/image/text to phone + timestamp-preserving tab handoff |

---

## 3-Step Setup

1. **Download from [Releases](https://github.com/SenseGamein1/BridgerDroid/releases/latest):**
   - Windows: `BridgerDroid_3.2.0_x64-setup.exe` (configures Private-LAN Firewall rules, tray auto-start, Explorer *"Send to Phone"*, and `bridgerdroid_vcam.dll`).
   - `winget` manifest: `winget/manifests/s/SenseGamein1/BridgerDroid/3.2.0/`.
   - Android: `app-release.apk` (signed, R8-minified, Android 8.0+ / API 26–35) — or import [`obtainium.json`](obtainium.json) into **[Obtainium](https://github.com/ImranR98/Obtainium)** for automatic APK updates straight from GitHub Releases!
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

# Android (lint, unit tests, signed R8 release APK)
.\android\gradlew.bat -p android lintDebug testDebugUnitTest assembleRelease
```

---

## Architecture Overview

- `shared-proto/schema/bridge.proto` — Versioned Protobuf wire schema (`"BD"` framing magic, capability bitmask, TLS 1.3 + pinned ECDSA P-256).
- `desktop/src-tauri/src/` — `core/` (Identity, mDNS/UDP, ADB, Session), `platform/` (`windows.rs` / `macos.rs` traits), `modules/` (Clipboard `WM_CLIPBOARDUPDATE`, Notifications dedupe, Gallery, Transfer, ShareDrop, Dock/Audio/RNNoise/VCam).
- `windows-vcam/` — MSVC COM `MFCreateVirtualCamera` DLL (`bridgerdroid_vcam.dll`) with zero-admin per-user `HKCU` registration.
- `android/app/src/main/java/io/bridgerdroid/app/` — Kotlin + Jetpack Compose M3, `BridgeForegroundService` + Android 14+ `MirrorForegroundService`, `MirrorModule`, `CameraStreamModule`, `ClipboardModule` (3-tier), `OfflineQueue`, `BiometricApproval`, Home Widget & Quick Settings Tiles.
- `installer/firewall-hooks.nsh` — NSIS Private-LAN firewall, Explorer context menu & clean uninstall hooks.
- `browser-ext/` & `ios/` — Manifest V3 Chrome extension (`v3.2.0`) & community SwiftUI scaffold.

See [ARCHITECTURE.md](ARCHITECTURE.md), [PROTOCOL.md](PROTOCOL.md), and [QA_AUDIT.md](QA_AUDIT.md).

---

## Credits & Contact

- **Creator:** **Shreyansh Mishra**
- **Help & Feedback:** [sensegamein@gmail.com](mailto:sensegamein@gmail.com)
- **Issues & PRs:** [GitHub Issues](https://github.com/SenseGamein1/BridgerDroid/issues)

## License

Licensed under the [MIT License](LICENSE).
