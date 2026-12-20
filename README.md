<div align="center">

<img src="docs/logo.svg" alt="BridgerDroid Logo" width="112" height="112" />

<h1>BridgerDroid</h1>

<p><strong>Zero-bloat, privacy-first Windows 11 ↔ Android continuity &amp; control suite.</strong><br/>
A fast, open-source spiritual successor to Microsoft Phone Link — built with Tauri v2, Rust, and Kotlin/Jetpack Compose.</p>

<p>
  <a href="https://github.com/SenseGamein1/BridgerDroid/releases/latest">
    <img src="https://img.shields.io/github/v/release/SenseGamein1/BridgerDroid?style=flat-square&color=727CF5&label=Release" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Windows_11-Native_Tier_1-0078D4?style=flat-square&logo=windows11&logoColor=white" alt="Windows 11" />
  <img src="https://img.shields.io/badge/Android_8.0+-Native_Tier_1-3DDC84?style=flat-square&logo=android&logoColor=white" alt="Android 8.0+" />
  <img src="https://img.shields.io/badge/iOS_&_macOS-ShareDrop_Web_+_Preview-121420?style=flat-square&logo=apple&logoColor=white" alt="macOS and iOS" />
  <img src="https://img.shields.io/badge/Idle_RAM-~35--40_MB-16A34A?style=flat-square" alt="Low RAM" />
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

### Android (Material 3 · Edge-to-Edge · Low-End Optimized)

<p align="center">
  <img src="docs/screenshots/android-home.png" width="19%" alt="Connect & Pair" />
  <img src="docs/screenshots/android-dock.png" width="19%" alt="PC Dock" />
  <img src="docs/screenshots/android-trackpad.png" width="19%" alt="Trackpad & Keyboard" />
  <img src="docs/screenshots/android-features.png" width="19%" alt="Feature Modules" />
  <img src="docs/screenshots/android-health.png" width="19%" alt="Permission Health" />
</p>

### Desktop (Windows 11 · Integrated Titlebar · Material 3)

| Custom PC Dock, RNNoise Mic & AudioRelay | All Notifications (incl. Android System & Termux) |
| :---: | :---: |
| ![PC Dock & Audio Mixer](docs/screenshots/desktop-dock.png) | ![All Notifications](docs/screenshots/desktop-notifications.png) |

| Clipboard, History & Retention | Universal Web ShareDrop (Zero-Install LAN) |
| :---: | :---: |
| ![Clipboard & OTP](docs/screenshots/desktop-clipboard.png) | ![Web ShareDrop](docs/screenshots/desktop-sharedrop.png) |

| Settings, Auto-Lock, Updates & Credits | Popup Privacy Styles, IME Filter & App Matrix |
| :---: | :---: |
| ![Desktop Settings](docs/screenshots/desktop-settings.png) | ![Notification Rules](docs/screenshots/desktop-notifications-rules.png) |

> *All screenshots captured live on Windows 11 + Samsung Galaxy F42 5G (`SM-E426B`, Android 13 / One UI 5.1) with personal content omitted.*

---

## Why BridgerDroid?

| Capability | BridgerDroid | Microsoft Phone Link |
| :--- | :---: | :---: |
| **Desktop RAM Usage** | **~34–40 MB** (WebView2 tray hibernation drops even lower) | 180–350+ MB |
| **Account / Cloud Required** | **None** — 100% local TLS 1.3 + pinned ECDSA P-256 | Microsoft Account required |
| **Ethernet-Only PC Support** | **Yes** — mDNS + UDP broadcast fallback | Limited / Wi-Fi oriented |
| **Wired USB (<5 ms latency)** | **Yes** — automatic ADB reverse port tunneling | No |
| **Native Phone Gallery (`MediaStore`)** | **Yes** — direct albums, crisp WebP thumbs & `CF_HDROP` drag (rare in open-source linkers!) | Yes (heavy) |
| **Seamless Dual-Way Auto Clipboard** | **Yes** — automatic PC ↔ Phone text & image sync (no manual push button needed!) | Limited / buggy |
| **ALL Android System & Termux Notifications** | **Yes** — mirrors *every* app, `android`, SystemUI, One UI & **Termux** (unlike other open-source linkers) | Filtered / incomplete |
| **PC Keyboard & Mouse → Phone (Multi Control)** | **Yes** — works on any Windows 11 PC (`Ctrl+Alt+P` + ADB) | No (Galaxy Book only) |
| **Virtual Mic (RNNoise) & Virtual Camera** | **Yes** — pure-Rust RNNoise checkbox + `bridgerdroid_vcam.dll` | No |
| **PC Audio → Phone Headphone Bridge** | **Yes** — WASAPI Loopback AudioRelay-style | No |
| **Wake-on-LAN & Walk-Away Auto-Lock** | **Yes** — auto-learned PC MAC + Quick Settings tile | No |
| **Two-Way Termux Hooks & `.bdeck` Decks** | **Yes** — shareable community deck bundles | No |
| **Custom PC Dock & Horizontal Desk Stand** | **Yes** — AMOLED landscape display + Core Audio + `IPolicyConfig` mixer | No |
| **OTP Auto-Detect & `Ctrl+Shift+V` Auto-Type** | **Yes** — custom retention or Never Delete | No |
| **Universal Web ShareDrop (iOS / Mac / Linux)** | **Yes** — zero-install LAN web portal + QR | No |
| **Heavy Blur / Liquid-Glass Overhead** | **Zero** — calm, crisp Material You / Fluent styling | Heavy Mica/effects |
| **Open Source** | **MIT** | Proprietary |

---

## Features

### Tier 1 — Native Windows 11 & Android (Live Hardware Verified)

- **Self-Healing USB + LAN Connectivity & Hardened PIN Security**
  - Auto-discovery via mDNS (`_bridgerdroid._tcp.`) + UDP broadcast fallback — works great on **Ethernet-only PCs**.
  - Automatic USB ADB reverse tunneling (`127.0.0.1:53317`) verified at **4–5 ms round-trip latency**.
  - Mutual **TLS 1.3** with strict pinned **ECDSA P-256** SPKI fingerprints, **single-use 6-digit pairing PINs**, and **5-attempt brute-force lockout** so no random PC on the LAN can connect.
  - Always-on background across updates & restarts (`HKCU\...\Run --minimized` tray auto-start written by the installer on Windows; `BootReceiver` on `BOOT_COMPLETED` / `MY_PACKAGE_REPLACED` on Android), plus an Android toggle to **minimize/hide the persistent connected notification**.
- **ALL Notifications (incl. Android System & Termux), Images, Icons, Calls & SMS**
  - **Standout feature vs other open-source linkers:** mirrors *every* notification — apps, `android`, `com.android.systemui`, Samsung One UI, and **Termux** — with **real Android app icons, tinted status-bar small icon badges, `largeIcon` circular avatars, inline `BigPicture` WebP previews (toggleable ON/OFF in hub + Lightbox + Copy/Open Image), `MessagingStyle` threads, progress bars, exact channel names, accent-color stripes, badge counts, and timestamps**.
  - **Smart Keyboard / IME Noise Filter:** hide Samsung Keyboard / *"Select keyboard"* / *"Change input method"* system chatter (plus custom noise keywords) without turning off real Android System or Termux alerts.
  - Rich **Windows 11 WinRT Toasts** branded with the **BridgerDroid logo**, circular avatars/app logos, hero images, progress bars, silent/Quiet Hours audio suppression, **deduplicated in-place updates & synced dismissal** (clearing on Android removes the Windows toast), and live **inline Quick Reply**.
  - 4-subtab Notification Center (**Active** · **History** with JSON export · **Calls, SMS & Find Phone** · **Rules & Privacy**) featuring a **1-tap Per-App Toggle Matrix** (`Allow` / `Toast` / `★ Priority`), app-icon quick-filter strip, Group by App, Search, **Open on Phone**, Privacy Mode, Quiet Hours, and DND sync.
  - Incoming Call banner with Accept / Decline / Quick-SMS reply + **Auto-Pause PC Media** via Windows SMTC (only resumes if BridgerDroid paused it for that call — never unpauses already-paused videos when declining).
  - SMS sync & send hub, real reverse PC→Phone alerts, Battery Full/Low alerts, Wi-Fi/storage telemetry, **Find / Ring My Phone** (overrides Silent/Vibrate via alarm stream), and remote Ringer Mode switcher.
- **Seamless Dual-Way Auto Clipboard, History & OTP Auto-Type Bridge**
  - **Standout feature vs other open-source linkers:** automatic **two-way text & image clipboard sync** in both directions (PC → Phone and Phone → PC seamlessly without needing a manual push button), SHA-256 loop suppression, searchable/pinnable history, **Undo snackbar** on delete, and **custom auto-delete retention or Never Delete** (separate settings for normal history and sensitive/OTP items).
  - Local Android OTP regex/context parser (SMS + Notifications) copies codes to Windows clipboard and enables global **`Ctrl+Shift+V`** Unicode auto-type (`SendInput`).
  - Built-in 1-click **USB ADB Permission Booster** grants background clipboard, overlay, notification listener, and One UI Doze battery whitelist without typing commands.
- **Native Phone Gallery (`MediaStore`) & Quick Storage Browser**
  - **Standout feature vs other open-source linkers:** full **Phone Link–style native Gallery** reading Android's `MediaStore` directly — paginated albums & crisp **WebP thumbnails** (~30 KB avg, 250 MB LRU disk cache; tested live against **6,016 photos & videos**).
  - **Instant Screenshot Auto-Pop** banner, Lightbox viewer, Favorite/Delete requests, full-res fetch + Windows `CF_HDROP` clipboard staging, **native File Explorer folder picker** for downloads, and separate Quick Phone Storage Browser.
- **Custom PC Dock, Horizontal Desk Stand, Core Audio Mixer, Mic-Only & Live Keyboard**
  - 5 built-in preset decks (*Windows Essentials*, *Media & Audio*, *Browser & Productivity*, *Meetings & Calls*, *Developer & Creator*) + full **in-app Custom Tile & Page Builder** (with **Undo** on deleted tiles, pages, and commands) synced live to Android.
  - **Horizontal Landscape Desk Stand Display** (AMOLED pure black with large clock/date/battery, PC CPU/RAM, Now Playing, master volume, and 4-column deck grid) & **context-aware foreground app auto-switching**.
  - **Dedicated Phone Mic-Only Stream** (pure mono PCM16 `16/48 kHz`, zero camera usage, gain, mute, live VU meter, PC output monitor / virtual cable support).
  - Real **Windows Core Audio per-app mixer** (`IAudioSessionManager2`) + friendly device names (`PKEY_Device_FriendlyName`) + 1-click **`IPolicyConfig` output switching** (e.g., Headphones ↔ Speakers).
  - Low-latency Phone **Trackpad**, scroll, `Win+Tab` gestures, **Live PC Keyboard** (real-time keystroke streaming as you type), SMTC two-way media controls, **PC→Phone Tab/URL Handoff**, and Remote PC Power + **whitelisted PowerShell commands**.
- **Material You UI & Strict Android Lazy Loading**
  - Redesigned Desktop dashboard with grouped sidebar navigation, bento grids, sleek custom scrollbars, live Windows 11 accent color sync (plus 6 presets and Dark/Light/System modes), and zero heavy blur/liquid-glass effects.
  - Android uses strict lazy-loaded modules in `ModuleManager`, a **Back button navigation stack**, and auto-collapsing setup/permission cards once healthy.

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
| **Virtual Camera (`windows-vcam/`) & RNNoise Mic** | Built (`v2.0.0`) | `bridgerdroid_vcam.dll` COM DLL + pure-Rust `nnnoiseless` denoising checkbox + VB-Cable setup link |

---

## 3-Step Setup

1. **Download from [Releases](https://github.com/SenseGamein1/BridgerDroid/releases/latest):**
   - Windows: `BridgerDroid_2.0.0_x64-setup.exe` (automatically registers Private-LAN Windows Firewall rules for ports `53317` & `53318`, zero-taskbar tray auto-start, and `bridgerdroid_vcam.dll`).
   - `winget` manifest included in `winget/manifests/s/SenseGamein1/BridgerDroid/2.0.0/`.
   - Android: `app-release.apk` (R8-minified, signed release build, Android 8.0+ / API 26–35).
   - Optional: `BridgerDroid-ChromeExt.zip` (load unpacked in `chrome://extensions` with Developer Mode).
2. **Install & Launch Both Apps:**
   - Run the Windows installer — BridgerDroid launches ready and registers silent startup-to-tray.
   - Install the APK on your Android phone and open **More → Health** to enable notification & media permissions (or connect USB with USB Debugging and click **Boost via USB** on Desktop).
3. **Pair in 5 Seconds:**
   - Scan the **Desktop QR Code** *or* type the **6-digit PIN** (valid for 5 minutes) over LAN or USB (`127.0.0.1:53317`).
   - Verify checksums anytime against `SHA256SUMS.txt` attached to the release.

---

## FAQ & Troubleshooting

- **Samsung One UI stops background sync:** Open **Settings → Apps → BridgerDroid → Battery → Unrestricted**, and exclude BridgerDroid from *Sleeping apps*. The app's **More → Health** screen deep-links right there.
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
- `android/app/src/main/java/io/bridgerdroid/app/` — Kotlin + Jetpack Compose M3 UI, `BridgeForegroundService`, lazy `ModuleManager`, `BootReceiver`, Quick Settings tile, Share Sheet target.
- `installer/firewall-hooks.nsh` — NSIS post-install/pre-uninstall Private-LAN firewall & Run-key cleanup.
- `ios/` & `browser-ext/` & `windows-vcam/` — Tier 2 SwiftUI scaffold, Manifest V3 Chrome extension, and Virtual Camera placeholder.

See [ARCHITECTURE.md](ARCHITECTURE.md) and [PROTOCOL.md](PROTOCOL.md) for deep technical specs.

---

## Contributing

Contributions are warmly welcome — especially for **macOS (`platform/macos.rs`)**, **iOS (`/ios` SwiftUI)**, **Screen Mirroring (`MediaProjection` + WebCodecs)**, and **Windows Virtual Camera (`windows-vcam/`)**. Please keep PRs zero-bloat, clippy-clean, and free of secrets or personal artifacts.

## Credits & Contact

- **Creator:** **Shreyansh Mishra**
- **Help & Feedback:** [sensegamein@gmail.com](mailto:sensegamein@gmail.com)
- **Issues & Feature Requests:** [GitHub Issues](https://github.com/SenseGamein1/BridgerDroid/issues)

## License

Licensed under the [MIT License](LICENSE).
