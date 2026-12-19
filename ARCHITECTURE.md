# BirdgerDroid — System Architecture (`ARCHITECTURE.md`)

> **Status:** Phase 0 Architecture Specification (Pre-Implementation Review)  
> **Primary Tier (Tier 1):** Windows 11 (`x64` / `arm64`) + Android (`minSdk 26`, `targetSdk 35`, optimized for Samsung One UI)  
> **Cross-Platform Tier (Tier 2):** Zero-Install LAN Web ShareDrop (iOS/iPadOS/macOS/Linux), Shared Rust/Tauri macOS Backend (`platform/macos.rs`), Community SwiftUI `/ios` Companion Scaffold

---

## 1. Project Identity, Naming & Visual Direction

### Recommended Name: **BirdgerDroid**
- **Slug / CLI / Package:** `BirdgerDroid` / `io.BirdgerDroid.app`
- **Rationale:** Short, trademark-clean, descriptive of a high-speed wired & wireless arc connecting PC and mobile devices without cloud lock-in.
- **Alternatives (if preferred before Phase 1):** `DeskBridge`, `TetherDeck`.

### Minimal SVG Logo Concept
- **Geometry:** Two clean rounded device frames (a desktop monitor silhouette and a compact phone silhouette) linked by a crisp, continuous cubic-Bezier electric arc (`stroke-width: 2.5`, `stroke-linecap: round`) with a single centered pulse node.
- **Palette:**
  - Deep Slate Surface: `#0F172A`
  - Electric Arc Cyan: `#38BDF8`
  - Bridge Accent Blue: `#2563EB`
  - Monochrome System Tray / Android Status Bar Vector: Single-path SVG (`24x24` viewBox, no gradients, crisp at 16px).
- **UI Philosophy:** Calm, tactile, minimalist **Fluent 2** (Windows/macOS) and **Material 3 / Material You** (Android). **Strictly zero full-window acrylic/mica/liquid-glass blur shaders** so GPU/RAM overhead remains negligible on low-end integrated GPUs.

---

## 2. Non-Negotiable Performance & Engineering Targets

| Metric | Target | Enforcement Strategy |
| :--- | :--- | :--- |
| **PC Idle RAM (Tray)** | **< 50 MB** (target ~15–25 MB) | Rust daemon holds all connections/services; WebView2 UI window unloads/suspends renderer when closed to tray and restores in <150 ms on open. |
| **PC Idle CPU** | **< 1%** | Event-driven Tokio async runtime (`epoll`/`IOCP`), zero polling loops, event-based `IAudioSessionNotification` and `adb track-devices`. |
| **USB Latency** | **< 5 ms** | `adb reverse` / `adb forward` TCP tunnel (`TCP_NODELAY`), dedicated real-time stream for input/media. |
| **Android Battery Impact** | **Minimal / Doze-friendly** | Single lean `BridgeForegroundService`; strict **lazy-loaded module registry** (disabled modules allocate zero threads, listeners, or codec buffers). |
| **Privacy & Telemetry** | **0 bytes outbound** | 100% LAN/USB local communication, no cloud relay by default, no Microsoft/Google account required, no analytics. |

---

## 3. Monorepo Layout

```text
BirdgerDroid/
├── ARCHITECTURE.md               # System design, OS APIs, performance budget
├── PROTOCOL.md                   # Versioned wire protocol & framing specification
├── AGENTS.md                     # Build commands, invariants, verification gates
├── README.md                     # LastWave-inspired showcase (Phase 9)
├── LICENSE                       # MIT License
├── .gitignore                    # Excludes keystores, builds, logs, raw screenshots
├── .github/
│   └── workflows/
│       ├── ci.yml                # PR checks (cargo test, clippy, gradle test, tsc)
│       └── release.yml           # Windows NSIS/MSI, Android APK, macOS .dmg, Ext .zip
├── shared-proto/
│   ├── schema/
│   │   └── bridge.proto          # Canonical Protobuf v3 schema (single source of truth)
│   └── vectors/                  # Cross-language test vectors (handshake, frames, OTP)
├── desktop/                      # Tauri v2 + Rust Core + React/TypeScript/Vite UI
│   ├── package.json
│   ├── vite.config.ts
│   ├── src/                      # Lightweight React 19 UI (Fluent 2 tokens)
│   │   ├── components/
│   │   ├── pages/                # Dashboard, Gallery, Clipboard, Notifications, Dock, Mirror, ShareDrop, Diagnostics, Settings
│   │   └── state/
│   └── src-tauri/
│       ├── Cargo.toml
│       └── src/
│           ├── main.rs
│           ├── core/             # Identity, TLS 1.3 + pinned Ed25519, Session/Failover, ADB tracker, mDNS+UDP, ShareDrop HTTP/WS
│           ├── modules/          # Clipboard, OTP, Gallery cache, Notifications, Dock/Macros, Peripherals, Mirroring, Calls/SMS, Media, Power, Rules
│           └── platform/
│               ├── mod.rs        # OS abstraction traits
│               ├── windows.rs    # Win32 / WinRT / Core Audio / MF Virtual Cam / OLE DoDragDrop
│               └── macos.rs      # CoreGraphics / UNUserNotificationCenter / CoreAudio / NSPasteboard
├── windows-vcam/                 # Lightweight Rust COM IMFMediaSource DLL for MFCreateVirtualCamera
├── android/                      # Native Kotlin + Jetpack Compose (Material 3), minSdk 26, targetSdk 35
│   ├── build.gradle.kts
│   ├── settings.gradle.kts
│   └── app/src/main/java/io/BirdgerDroid/app/
│       ├── core/                 # TLS 1.3 transport, session resume, mDNS/NSD, ADB/LAN failover, proto codec
│       ├── service/              # BridgeForegroundService + lazy module lifecycle manager
│       ├── modules/              # Clipboard+OTP, MediaStore Gallery, NotificationListener, Dock UI, Trackpad/HID, VirtualCam/Mic, Mirroring, Calls/SMS, Telemetry
│       ├── ui/                   # Compose Material 3 screens + Onboarding + Permission & Health Center
│       └── tiles/                # Quick Settings Tiles + Share Sheet Activity
├── browser-ext/                  # Manifest V3 Chrome/Chromium Extension (Tab handoff, context menu, Web OTP)
├── ios/                          # Tier 2 SwiftUI Companion Scaffold (Community Preview, Bonjour + Dock + Share Ext)
├── installer/                    # Windows NSIS hooks (private firewall rules, VC++ runtime check, clean uninstall)
└── docs/
    └── screenshots/              # Redacted/demo-mode screenshots for README
```

---

## 4. Core Connectivity, Security & Failover Architecture

### 4.1 Why Unified TCP + TLS 1.3 (Multi-Stream) Works Everywhere
- **Constraint:** PCs without Wi-Fi cards (Ethernet-only desktops) cannot use Wi-Fi Direct; `adb reverse` and `adb forward` exclusively tunnel **TCP** streams (not UDP).
- **Design:** Every transport path (LAN Wi-Fi/Ethernet, USB ADB Tunnel, optional Tailscale/WireGuard subnet) converges on the **exact same encrypted TCP + TLS 1.3 layer**:
  1. **Mutual Pinned Ed25519 TLS 1.3 (`rustls` on Desktop, `SSLContext` + Conscrypt/KeyStore on Android):**
     - First-run generates a persistent device Ed25519 keypair + self-signed X.509 certificate.
     - QR code / 1-click USB pairing exchanges the SHA-256 certificate SPKI fingerprint + ephemeral pairing nonce (`pair_secret`), verified visually via a 6-digit SAS code on manual PIN pairing.
     - Zero CA trust reliance, zero MITM vulnerability on open LANs.
  2. **Multi-Channel Socket Topology (Zero Head-of-Line Blocking):**
     - **Channel 0 — Control & Priority (`TCP_NODELAY`):** Handshake, capability bitmask, heartbeats, clipboard, OTP, notifications, dock triggers, mouse/keyboard events, calls/SMS.
     - **Channel 1 — Bulk Transfer (On-Demand Pooled Sockets):** Gallery thumbnail batches, full-res drag-drop downloads, resumable file/folder drops. Large files never stall mouse input or clipboard sync.
     - **Channel 2 — Real-Time Media (`TCP_NODELAY`, bounded drop-oldest ring buffer):** Screen mirroring H.264/HEVC NAL units, Virtual Camera frames, Virtual Mic Opus packets, PC→Phone Audio Opus packets. Under congestion, old non-IDR video frames or stale audio frames are dropped in userspace before socket write so latency never spirals.

### 4.2 Discovery & USB Auto-Tunneling
- **LAN Discovery:** `mdns-sd` (`_BirdgerDroid._tcp.local.`) paired with a lightweight UDP broadcast beacon (`port 53317`) as fallback for routers that filter multicast mDNS.
- **USB Plug-and-Play (No Polling Spawn Loops):**
  - Desktop maintains a single persistent connection to the local ADB daemon (`127.0.0.1:5037`) using `host:track-devices` (if bundled `adb.exe` is needed, starts `adb start-server` once on demand).
  - On `device` attach: runs `host:forward:tcp:<local>;localabstract:BirdgerDroid_usb` or `reverse:tcp:<pc_port>;tcp:<pc_port>` (preferring `adb reverse` so Phone initiates directly to PC's listening TLS port, or `adb forward` if reverse is blocked by OEM USB policy).

### 4.3 Resilient USB ↔ LAN Auto-Handoff
- Every authenticated link binds to a logical `session_id`.
- Control messages carry monotonic `seq` and `ack` numbers backed by a 256-message in-memory replay buffer.
- **Promotion Rule:** `USB Tunnel` (<5 ms) > `LAN Direct` > `VPN/Subnet`.
- **Seamless Switch:** When USB connects while LAN is active, Desktop establishes the USB TLS link, sends `SessionResume(session_id, last_rx_seq)`, replays unacked control frames, flips the active route atomically, and drains LAN. When USB disconnects abruptly, the standby LAN link (or immediate exponential-backoff reconnect: `100ms → 250ms → 500ms → 1s → 2s → 5s`) resumes with `SessionResume` — zero UI state loss, and bulk file transfers resume from `byte_offset`.

---

## 5. Exact OS API Strategy for Tricky Features

### 5.1 Android 10+ Background Clipboard & OTP Auto-Fill Bridge
Android 10+ blocks background `ClipboardManager` reads unless the app has window focus or privileged capabilities. BirdgerDroid implements a clean, honest 3-tier strategy:
1. **Tier 1 — 1-Click USB ADB Booster + Optional Shizuku (Seamless Background Sync):**
   - Over USB, Desktop's **Permission & Health Center** executes:
     - `adb shell appops set io.BirdgerDroid.app READ_CLIPBOARD allow`
     - `adb shell pm grant io.BirdgerDroid.app android.permission.READ_LOGS`
     - `adb shell appops set io.BirdgerDroid.app SYSTEM_ALERT_WINDOW allow`
   - If **Shizuku** is running, BirdgerDroid binds `IClipboard` directly for instant zero-focus clipboard reads/writes.
   - Without Shizuku (on boosted devices where OEM permits `READ_LOGS` + `SYSTEM_ALERT_WINDOW`), BirdgerDroid watches clipboard denial/copy events and briefly acquires a 1×1 transparent focusable `SYSTEM_ALERT_WINDOW` (<20 ms) to read `ClipboardManager` reliably on Android 10–14+.
2. **Tier 2 — Zero-Permission Native Triggers (Always Available):**
   - Android **Quick Settings Tile** (*"Send Clipboard to PC"*), persistent notification quick action (*"Push Clipboard"*), and Android **Share Sheet** (`ACTION_SEND`).
3. **Tier 3 — Optional Opt-In Accessibility / Mini-IME Fallback:**
   - Explicit user-enabled toggle for OEMs (e.g., aggressive MIUI/ColorOS/One UI builds) that restrict `READ_LOGS`.
- **Loop Prevention:** SHA-256 hash of normalized payload + `origin_device_id` + 1.5 s echo suppression window.
- **Sensitive Expiry:** Regex/entropy detector flags OTPs/passwords/tokens; Desktop auto-clears both BirdgerDroid history and Windows Clipboard (only if current clipboard hash still matches!) after configurable TTL (default `60s`).
- **OTP Auto-Fill:** `NotificationListenerService` (+ optional `RECEIVE_SMS`) parses 4–8 digit / alphanumeric OTPs with service/bank extraction across international & Indian UPI/banking formats (ignoring amounts/times). Desktop copies to clipboard and displays a non-focus-stealing Win32 pill (`WS_EX_NOACTIVATE | WS_EX_TOPMOST`) offering 1-click **Auto-Type** (`SendInput` with `KEYEVENTF_UNICODE`) or global hotkey (`Ctrl+Shift+V`).

### 5.2 Native Phone Gallery Viewer & True Windows Drag-and-Drop
- **Android Side:** Queries `MediaStore.Images.Media.EXTERNAL_CONTENT_URI` and `MediaStore.Video.Media.EXTERNAL_CONTENT_URI` via `ContentResolver` with `QUERY_ARG_SQL_SORT_ORDER` (`DATE_MODIFIED DESC`), `LIMIT`/`OFFSET` pagination, and album grouping (`BUCKET_ID` / `BUCKET_DISPLAY_NAME`). Thumbnails generated on-demand via `ContentResolver.loadThumbnail(uri, Size(320, 320), null)` → WebP (quality 75). `ContentObserver` watches `MediaStore` for new screenshots (`RELATIVE_PATH LIKE '%Screenshots%'` or `BUCKET_DISPLAY_NAME = 'Screenshots'`) and pushes an `InstantScreenshot` notification within <1 s.
- **Desktop Side:** Virtualized grid renders only visible tiles (`@tanstack/react-virtual` or custom fixed-row virtualizer — 20,000+ photos stay under ~35 DOM nodes). LRU disk cache in `%LOCALAPPDATA%\BirdgerDroid\thumb_cache` (default 250 MB cap).
- **Native Windows Drag-and-Drop (`DoDragDrop`):**
  - HTML5 drag inside WebView2 cannot drop virtual files into Discord, Chrome, WhatsApp Web, or File Explorer.
  - On drag-start (`onPointerDown` + drag threshold), Rust fetches/uses the cached full-res file into `%TEMP%\BirdgerDroid\drag_stage\<filename>` and invokes Win32 `DoDragDrop` with an `IDataObject` exposing `CF_HDROP` (`HDROP` file list) via `windows-rs`. External Windows apps treat it identically to dragging a file from File Explorer.

### 5.3 Two-Way Notifications, Calls/SMS, Media & Remote Power
- **Android:** `NotificationListenerService` captures `StatusBarNotification` (title, text, bigText, app icon PNG cached by package+version, `RemoteInput` reply actions, action buttons, group key, ongoing flag). Replies invoke `PendingIntent.send()` with `RemoteInput.addResultsToIntent()`.
- **Windows:**
  - Native Windows 11 Toasts via WinRT `ToastNotificationManager` (`windows::UI::Notifications`) with inline `<input>` text box for Quick Reply and action buttons; activated via COM/protocol activation inside Rust so replies work even when UI window is closed to tray!
  - **SMTC Two-Way Media Sync:** WinRT `GlobalSystemMediaTransportControlsSessionManager` monitors playback state, title, artist, album art, and executes `TryTogglePlayPauseAsync`, `TrySkipNextAsync`, `TrySkipPreviousAsync`.
  - **Auto-Pause on Call:** Android `TelephonyCallback` / `PhoneStateListener` reports `RINGING` / `OFFHOOK` → Desktop pauses active SMTC session and tracks `paused_by_call = true` → resumes on `IDLE`.
  - **Remote Power:** Win32 `LockWorkStation`, `SetSuspendState` (Sleep/Hibernate), `ExitWindowsEx`, `SendMessage(HWND_BROADCAST, WM_SYSCOMMAND, SC_MONITORPOWER, 2)` (Monitor Off), plus user-whitelisted shell/PowerShell commands with optional confirmation modal.

### 5.4 Custom PC Dock & Per-App Windows Audio Mixer
- **Core Audio Per-App Mixer (`windows-rs`):**
  - `IMMDeviceEnumerator::GetDefaultAudioEndpoint(eRender, eMultimedia)` → `IMMDevice::Activate(IAudioSessionManager2)` → `GetSessionEnumerator()` → `IAudioSessionControl2` (process ID, executable name, display name) + `ISimpleAudioVolume` (`GetMasterVolume`, `SetMasterVolume`, `GetMute`, `SetMute`).
  - Registers `IAudioSessionNotification` + `IAudioSessionEvents` so volume changes on Windows update the Android Dock sliders in real time.
- **Audio Output Switcher:** Enumerates active `eRender` endpoints (`DEVICE_STATE_ACTIVE`) and switches the default render device cleanly using `IPolicyConfig` COM interface.
- **Context-Aware Auto-Switching:** Win32 `SetWinEventHook(EVENT_SYSTEM_FOREGROUND, ...)` detects foreground window `HWND` → process executable name (e.g., `chrome.exe`, `Code.exe`, `Spotify.exe`) → automatically sends `DockSwitchPage` to the phone if a matching auto-rule is active.

### 5.5 Phone Peripherals (Trackpad, Virtual Camera, Virtual Microphone, PC Audio → Phone)
- **Phone Trackpad & Keyboard → PC:** Android `MotionEvent` multi-touch recognizer (1-finger move, tap-click, 2-finger scroll/right-click, 3-finger swipe mapped to Win+Tab / Desktop switch, pinch zoom, optional `Sensor.TYPE_GYROSCOPE` laser/air-mouse) → Win32 `SendInput` (`MOUSEINPUT` / `KEYBDINPUT` with `KEYEVENTF_UNICODE`).
- **PC Keyboard/Mouse → Phone:**
  - Inside Screen Mirroring: Touch/Key coordinates mapped to Android resolution and injected via ADB `input` / lightweight ADB-boosted `InputManager` instrumentation helper, OR native `BluetoothHidDevice` API (zero ADB required when Bluetooth paired!).
- **Virtual PC Camera (`MFCreateVirtualCamera`):**
  - Android `Camera2` / `CameraX` (`YCbCr_420_888` or Surface input) → `MediaCodec` hardware H.264 stream (Front/Rear/Ultrawide lens switch, torch, AF lock, exposure, rotation, mirror, 480p/720p/1080p @ 30/60fps).
  - Desktop decodes H.264 to NV12 frames into a named shared-memory ring buffer (`Local\BirdgerDroidVCamFrame`).
  - `windows-vcam` (`BirdgerDroid_vcam.dll`, pure Rust COM `IMFMediaSource` + `IMFMediaStream`) is registered per-user (`HKCU\Software\Classes\CLSID\{...}`) and activated via Windows 11 `MFCreateVirtualCamera(MFVirtualCameraType_SoftwareCameraSource, MFVirtualCameraLifetime_Session, MFVirtualCameraAccess_CurrentUser, ...)` — zero unsigned kernel drivers, instantly visible in Zoom, Meet, Discord, Chrome, OBS!
  - On USB plug with Android 14+, BirdgerDroid also detects if the device exposes native USB UVC Webcam mode and surfaces a quick hint.
- **Virtual PC Microphone:**
  - Android `AudioRecord` (48 kHz mono PCM) → Opus frames (20 ms) → Desktop decodes + runs `nnnoiseless` (pure-Rust RNNoise noise suppression) + gain/mute → renders via WASAPI (`cpal`) into a Windows Virtual Audio Input Endpoint (auto-detects installed virtual audio cable/driver; Permission & Health Center provides a 1-click guided installer/check for the lightweight virtual audio driver).
- **PC Audio → Phone Headphones:**
  - Desktop captures system output via **WASAPI Loopback** (`IAudioClient::Initialize` with `AUDCLNT_STREAMFLAGS_LOOPBACK`) → Opus 10–20 ms frames → Android `AudioTrack` (`MODE_STREAM`, `PERFORMANCE_MODE_LOW_LATENCY`) with adaptive jitter buffer slider.

### 5.6 Low-End Optimized Screen Mirroring
- **Android Capture & Encode:** `MediaProjection` + `VirtualDisplay` → `MediaCodec` hardware H.264 (`KEY_LOW_LATENCY`, `BITRATE_MODE_CBR` or constrained VBR, IDR every 2s + on-demand `PARAMETER_KEY_REQUEST_SYNC_FRAME`).
- **Presets:**
  - *Ultra-Light:* `540p` max edge, `30 fps`, `2 Mbps`
  - *Balanced:* `720p` max edge, `60 fps`, `4 Mbps`
  - *Crisp:* `1080p` max edge, `60 fps`, `8 Mbps`
  - Plus manual bitrate/FPS/resolution sliders & dynamic bitrate step-down on socket backpressure.
- **Screen-Off Mirroring:** Uses ADB-assisted display power control where permitted by the device's Android/One UI version, and automatically falls back to brightness-0 + wake-lock + AMOLED black touch-passthrough curtain on Android 13/14+ where `SurfaceControl` is restricted from unprivileged contexts — zero crash or black-out lockup.
- **Audio Forwarding:** Android 10/11+ `AudioPlaybackCaptureConfiguration` (`USAGE_MEDIA`, `USAGE_GAME`) → Opus stream → Desktop WASAPI render.
- **Desktop Decode:** Hardware-accelerated **WebCodecs `VideoDecoder`** (`avc1.42E01E` / `avc1.640028`) inside WebView2 (uses GPU DXVA2/D3D11 natively with minimal CPU and zero external FFmpeg DLL bloat), drawing `VideoFrame` directly to `<canvas>`.

### 5.7 Universal Zero-Install Web ShareDrop Bridge (iOS / iPadOS / macOS / Linux)
- Embedded `axum` HTTP + WebSocket server inside Rust core (`port 53318`, toggleable on-demand).
- Serves an in-binary embedded single-page Web UI (`rust-embed` / `include_str!`, zero external internet requests) + displays a scannable QR code & URL (`http://<lan-ip>:53318/?code=<6-char-token>`).
- Optional 1-tap Desktop approval prompt for incoming guest devices.
- Supports multipart streaming uploads/downloads (with live progress + SHA-256 verification), Safari-friendly image/video preview & download, and bidirectional text/URL clipboard box.

---

## 6. Cross-Platform Tier 2 Design (macOS & iOS)

- **macOS (`desktop/src-tauri/src/platform/macos.rs`):** Implements the exact same `PlatformBackend` Rust traits (`ClipboardBackend`, `InputBackend`, `NotificationBackend`, `MediaBackend`, `AudioMixerBackend`, `PowerBackend`, `DragDropBackend`) using `NSPasteboard`, `CGEventPost`, `UNUserNotificationCenter`, `MPNowPlayingInfoCenter` / AppleScript fallback, and `CoreAudio`. Compiled and verified via GitHub Actions `macos-latest` runner.
- **iOS (`/ios` SwiftUI Companion Scaffold):** Implements the exact same `PROTOCOL.md` v1 schema over `Network.framework` (`NWConnection` TLS 1.3 + `NWBrowser` Bonjour `_BirdgerDroid._tcp`), providing a SwiftUI PC Dock, Trackpad, Share Extension (`NSExtensionContext`), and Clipboard push via iOS Shortcuts. Clearly labeled *Community Preview (Hardware-Untested, requires Xcode)*.

---

## 7. Diagnostics, Settings & Total User Control
- Every module registers in a central `ModuleRegistry` with an independent `enabled: bool` toggle. Disabling a module unloads its Android foreground sub-workers and desktop hooks completely.
- **Settings Portability:** Full `BirdgerDroid-settings.json` export, import, and factory reset.
- **In-App Diagnostics & Live Log Viewer:** Real-time ring-buffered logs (Rust + Android log stream), live RTT latency ping (`ms`), throughput gauge, Windows Firewall rule validator, ADB status probe, and 1-click *"Test Connection / Fix Permissions / Check Firewall"* actions.
