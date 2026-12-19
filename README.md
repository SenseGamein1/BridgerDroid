<div align="center">

<img src="docs/logo.svg" alt="BirdgerDroid Logo" width="112" height="112" />

<h1>BirdgerDroid</h1>

<p><strong>Zero-bloat, privacy-first Windows 11 ↔ Android continuity &amp; control suite.</strong><br/>
A fast, open-source spiritual successor to Microsoft Phone Link — built with Tauri v2, Rust, and Kotlin/Jetpack Compose.</p>

<p>
  <a href="https://github.com/SenseGamein1/BirdgerDroid/releases/latest">
    <img src="https://img.shields.io/github/v/release/SenseGamein1/BirdgerDroid?style=flat-square&color=727CF5&label=Release" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Windows_11-Native_Tier_1-0078D4?style=flat-square&logo=windows11&logoColor=white" alt="Windows 11" />
  <img src="https://img.shields.io/badge/Android_8.0+-Native_Tier_1-3DDC84?style=flat-square&logo=android&logoColor=white" alt="Android 8.0+" />
  <img src="https://img.shields.io/badge/iOS_&_macOS-ShareDrop_Web_+_Preview-121420?style=flat-square&logo=apple&logoColor=white" alt="macOS and iOS" />
  <img src="https://img.shields.io/badge/Idle_RAM-~35--40_MB-16A34A?style=flat-square" alt="Low RAM" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" />
</p>

<p>
  <a href="#screenshots">Screenshots</a> ·
  <a href="#why-birdgerdroid">Why BirdgerDroid?</a> ·
  <a href="#features">Features</a> ·
  <a href="#3-step-setup">Quick Setup</a> ·
  <a href="#faq--troubleshooting">FAQ</a> ·
  <a href="#build-from-source">Build from Source</a>
</p>

</div>

---

## Screenshots

### Desktop (Windows 11 · Material You Accent Sync)

| Custom PC Dock & Core Audio Mixer | All Notifications (incl. Android System) |
| :---: | :---: |
| ![PC Dock & Audio Mixer](docs/screenshots/desktop-dock.png) | ![All Notifications](docs/screenshots/desktop-notifications.png) |

| Clipboard, History & OTP Auto-Type | Universal Web ShareDrop (Zero-Install LAN) |
| :---: | :---: |
| ![Clipboard & OTP](docs/screenshots/desktop-clipboard.png) | ![Web ShareDrop](docs/screenshots/desktop-sharedrop.png) |

| Material You Settings & Startup | Notification Rules, Quiet Hours & Privacy |
| :---: | :---: |
| ![Desktop Settings](docs/screenshots/desktop-settings.png) | ![Notification Rules](docs/screenshots/desktop-notifications-rules.png) |

### Android (Material 3 · Edge-to-Edge · Low-End Optimized)

<p align="center">
  <img src="docs/screenshots/android-home.png" width="19%" alt="Connect & Pair" />
  <img src="docs/screenshots/android-dock.png" width="19%" alt="PC Dock" />
  <img src="docs/screenshots/android-trackpad.png" width="19%" alt="Trackpad & Keyboard" />
  <img src="docs/screenshots/android-features.png" width="19%" alt="Feature Modules" />
  <img src="docs/screenshots/android-health.png" width="19%" alt="Permission Health" />
</p>

> *All screenshots captured live on Windows 11 + Samsung Galaxy F42 5G (`SM-E426B`, Android 13 / One UI 5.1) with personal content omitted.*

---

## Why BirdgerDroid?

| Capability | BirdgerDroid | Microsoft Phone Link |
| :--- | :---: | :---: |
| **Desktop RAM Usage** | **~34–40 MB** (WebView2 tray hibernation drops even lower) | 180–350+ MB |
| **Account / Cloud Required** | **None** — 100% local TLS 1.3 + pinned ECDSA P-256 | Microsoft Account required |
| **Ethernet-Only PC Support** | **Yes** — mDNS + UDP broadcast fallback | Limited / Wi-Fi oriented |
| **Wired USB (<5 ms latency)** | **Yes** — automatic ADB reverse port tunneling | No |
| **Mirror Android System / One UI Alerts** | **Yes** — mirrors *every* app + SystemUI/Android alerts | Filtered / incomplete |
| **Custom PC Dock & Per-App Audio Mixer** | **Yes** — customizable decks + Core Audio + `IPolicyConfig` | No |
| **OTP Auto-Detect & `Ctrl+Shift+V` Auto-Type** | **Yes** — 60s auto-expiry sensitive purge | No |
| **Universal Web ShareDrop (iOS / Mac / Linux)** | **Yes** — zero-install LAN web portal + QR | No |
| **Heavy Blur / Liquid-Glass Overhead** | **Zero** — calm, crisp Material You / Fluent styling | Heavy Mica/effects |
| **Open Source** | **MIT** | Proprietary |

---

## Features

### Tier 1 — Native Windows 11 & Android (Live Hardware Verified)

- **Self-Healing USB + LAN Connectivity**
  - Auto-discovery via mDNS (`_birdgerdroid._tcp.`) + UDP broadcast fallback — works great on **Ethernet-only PCs**.
  - Automatic USB ADB reverse tunneling (`127.0.0.1:53317`) verified at **4–5 ms round-trip latency**.
  - Mutual **TLS 1.3** with pinned **ECDSA P-256** SPKI fingerprints, 6-digit expiring pairing PINs & QR codes.
  - Always-on background across restarts (`HKCU\...\Run --minimized` tray auto-start on Windows; `BootReceiver` on `BOOT_COMPLETED` / `MY_PACKAGE_REPLACED` on Android).
- **ALL Notifications (incl. Android System & One UI), Images, Icons, Calls & SMS**
  - Mirrors every notification — apps, `android`, `com.android.systemui`, Samsung One UI, and ongoing/silent alerts — with **real Android app icons, tinted status-bar small icon badges, `largeIcon` circular avatars, inline `BigPicture` WebP previews (with Lightbox + Copy/Open Image), `MessagingStyle` threads, progress bars, exact channel names, accent-color stripes, badge counts, and timestamps**.
  - Rich **Windows 11 WinRT Toasts** with circular avatars/app logos, hero images, attribution text, progress bars, silent/Quiet Hours audio suppression, tag/group in-place replacement & synced removal, and live **inline Quick Reply** & action buttons.
  - 4-subtab Notification Center (**Active** · **History** with JSON export · **Calls, SMS & Find Phone** · **Rules & Privacy**), app-icon quick-filter strip, Group by App, Search, **Open on Phone**, Privacy Mode (hide bodies in popups), Quiet Hours, DND sync, and **Blocked / Muted Toasts / Priority** per-app lists.
  - Incoming Call banner with Accept / Decline / Quick-SMS reply + **Auto-Pause PC Media** via Windows SMTC (auto-resumes on hangup).
  - SMS sync & send hub, real reverse PC→Phone alerts, Battery Full/Low alerts, Wi-Fi/storage telemetry, **Find / Ring My Phone** (overrides Silent/Vibrate via alarm stream), and remote Ringer Mode switcher.
- **Clipboard, History & OTP Auto-Type Bridge**
  - Two-way text & image clipboard sync with SHA-256 loop suppression, searchable/pinnable history, and **60s sensitive auto-expiry**.
  - Local Android OTP regex/context parser (SMS + Notifications) copies codes to Windows clipboard and enables global **`Ctrl+Shift+V`** Unicode auto-type (`SendInput`).
  - Built-in 1-click **USB ADB Permission Booster** grants background clipboard, overlay, notification listener, and One UI Doze battery whitelist without typing commands.
- **Native Phone Gallery (`MediaStore`) & Quick Storage Browser**
  - Streams paginated albums & crisp **WebP thumbnails** (~30 KB avg, 250 MB LRU disk cache; tested live against **6,016 photos & videos**).
  - **Instant Screenshot Auto-Pop** banner, Lightbox viewer, Favorite/Delete requests, full-res fetch + Windows `CF_HDROP` clipboard staging, and separate Quick Phone Storage Browser.
- **Custom PC Dock, Core Audio Mixer & Remote Input**
  - 5 built-in preset decks (*Windows Essentials*, *Media & Audio*, *Browser & Productivity*, *Meetings & Calls*, *Developer & Creator*) + full **in-app Custom Tile & Page Builder** synced live to Android.
  - **Desk Stand** AMOLED-dimmed mode & **context-aware foreground app auto-switching**.
  - Real **Windows Core Audio per-app mixer** (`IAudioSessionManager2`) + friendly device names (`PKEY_Device_FriendlyName`) + 1-click **`IPolicyConfig` output switching** (e.g., Headphones ↔ Speakers).
  - Low-latency Phone **Trackpad**, scroll, `Win+Tab` gestures, wireless keyboard/dictation typing, SMTC two-way media controls, **PC→Phone Tab/URL Handoff**, and Remote PC Power + **whitelisted PowerShell commands**.
- **Material You UI & Strict Android Lazy Loading**
  - Desktop automatically harmonizes its tonal Material You palette with your live Windows 11 accent color (plus 6 presets and Dark/Light/System modes).
  - Android uses strict lazy-loaded modules in `ModuleManager` — disabled modules allocate zero threads or observers.

### Universal Web ShareDrop (Zero-Install · Works Everywhere)

- One click launches an on-demand token-protected LAN web portal on port `:53318` with a QR code.
- Any **iPhone, iPad, Mac, Windows, or Linux** device can open it in Safari/Chrome with **zero app install** to:
  - Drag & drop **large photos/videos** to PC (streamed directly to disk, no 2 MB limit),
  - **Download files** shared from PC,
  - Exchange **text snippets & links** with 1-click copy.

### Tier 2 — Cross-Platform Ready & Roadmap

| Component | Status | Notes |
| :--- | :---: | :--- |
| **macOS Desktop (`platform/macos.rs`)** | CI Checked / Preview | Shared Tauri/Rust core; automated macOS `.dmg` workflow in `.github/workflows/release.yml` |
| **iOS Companion (`/ios` SwiftUI)** | Community Preview | SwiftUI protocol scaffold (requires Xcode build); iPhone/iPad works day-1 via **Web ShareDrop** |
| **Chrome Extension (`browser-ext/`)** | Packaged (`v1.0.0`) | Manifest V3 extension `.zip` for instant tab handoff & ShareDrop shortcut |
| **Screen Mirroring (`MediaProjection` H.264)** | Roadmap (v1.1) | Control signaling & quality presets live; hardware capture + WebCodecs decode next |
| **Virtual Camera (`windows-vcam/`) & Mic** | Roadmap (v1.1) | Control signaling live; `MFCreateVirtualCamera` COM DLL placeholder; Android 14+ USB Webcam works alongside |

---

## 3-Step Setup

1. **Download from [Releases](https://github.com/SenseGamein1/BirdgerDroid/releases/latest):**
   - Windows: `BirdgerDroid_1.1.0_x64-setup.exe` (automatically registers Private-LAN Windows Firewall rules for ports `53317` & `53318`).
   - Android: `app-release.apk` (R8-minified, signed release build, Android 8.0+ / API 26–35).
   - Optional: `BirdgerDroid-ChromeExt.zip` (load unpacked in `chrome://extensions` with Developer Mode).
2. **Install & Launch Both Apps:**
   - Run the Windows installer — BirdgerDroid launches ready and registers silent startup-to-tray.
   - Install the APK on your Android phone and open **More → Health** to enable notification & media permissions (or connect USB with USB Debugging and click **Boost via USB** on Desktop).
3. **Pair in 5 Seconds:**
   - Scan the **Desktop QR Code** *or* type the **6-digit PIN** (valid for 5 minutes) over LAN or USB (`127.0.0.1:53317`).
   - Verify checksums anytime against `SHA256SUMS.txt` attached to the release.

---

## FAQ & Troubleshooting

- **Samsung One UI stops background sync:** Open **Settings → Apps → BirdgerDroid → Battery → Unrestricted**, and exclude BirdgerDroid from *Sleeping apps*. The app's **More → Health** screen deep-links right there.
- **Windows SmartScreen warning on unsigned indie installer:** Click **More info → Run anyway** (or build from source below). Release hashes are published in `SHA256SUMS.txt`.
- **LAN pairing blocked:** Ensure your Windows network profile is set to **Private**, then open **Health & Logs → Windows Firewall → Configure** (or re-run the installer).
- **USB tunnel not connecting:** Enable *Developer options → USB debugging*, accept the RSA prompt on your phone, then click **Probe USB** on Desktop.

---

## Build from Source

### Prerequisites
- **Rust** (stable) + **MSVC C++ Build Tools** + **Windows SDK** (Windows)
- **Node.js 20+**
- **JDK 17** + **Android SDK 35**

```powershell
# Desktop (typecheck, clippy, unit tests, NSIS installer)
npm --prefix desktop ci
npm --prefix desktop run typecheck
cargo clippy --manifest-path desktop/src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path desktop/src-tauri/Cargo.toml
npm --prefix desktop run tauri build

# Android (unit tests + R8 release APK; provide android/signing.properties for release key)
cd android
.\gradlew.bat testDebugUnitTest assembleRelease
```

---

## Architecture Overview

- `shared-proto/schema/bridge.proto` — Versioned Protobuf wire schema (`"BD"` framing magic, capability bitmask, TLS 1.3 transport).
- `desktop/src-tauri/src/core/` — Identity (ECDSA P-256), mDNS/UDP discovery, ADB auto-tunneling, TLS session manager, diagnostics.
- `desktop/src-tauri/src/platform/` — Strict OS isolation traits (`windows.rs` for Win32/WinRT/Core Audio/`IPolicyConfig`/SMTC; `macos.rs` for macOS).
- `desktop/src-tauri/src/modules/` — Clipboard/OTP, Gallery, Transfer, ShareDrop (`axum`), Notifications/Calls/SMS/Telemetry, Dock & Peripherals.
- `android/app/src/main/java/io/birdgerdroid/app/` — Kotlin + Jetpack Compose M3 UI, `BridgeForegroundService`, lazy `ModuleManager`, `BootReceiver`, Quick Settings tile, Share Sheet target.
- `installer/firewall-hooks.nsh` — NSIS post-install/pre-uninstall Private-LAN firewall & Run-key cleanup.
- `ios/` & `browser-ext/` & `windows-vcam/` — Tier 2 SwiftUI scaffold, Manifest V3 Chrome extension, and Virtual Camera placeholder.

See [ARCHITECTURE.md](ARCHITECTURE.md) and [PROTOCOL.md](PROTOCOL.md) for deep technical specs.

---

## Contributing

Contributions are warmly welcome — especially for **macOS (`platform/macos.rs`)**, **iOS (`/ios` SwiftUI)**, **Screen Mirroring (`MediaProjection` + WebCodecs)**, and **Windows Virtual Camera (`windows-vcam/`)**. Please keep PRs zero-bloat, clippy-clean, and free of secrets or personal artifacts.

## License

Licensed under the [MIT License](LICENSE).
