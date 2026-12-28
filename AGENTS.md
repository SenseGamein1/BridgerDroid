# BridgerDroid — Agent & Engineering Guide (`AGENTS.md`)

This document governs all development, verification, and release engineering across the BridgerDroid monorepo.

---

## 1. Local Toolchain Audit (Observed Baseline)

| Tool | Observed Status | Action Required |
| :--- | :--- | :--- |
| **Node.js / npm** | `v24.19.0` (`C:\Program Files\nodejs\node.exe`) | Ready |
| **JDK 17** | Temurin `17.0.21.1` (`JAVA_HOME` configured) | Ready |
| **Android SDK** | `android-35` & `build-tools 35.0.0` (`%ANDROID_SDK_ROOT%`) | Ready |
| **ADB** | `37.0.1` (`%ANDROID_PLATFORM_TOOLS%\adb.exe`) | Ready; Samsung test phone (`SM-E426B` / Android 13) connected |
| **Git & GitHub CLI** | `git` + `gh` authenticated as `SenseGamein1` (`repo`, `workflow`) | Ready |
| **Rust (`rustc`/`cargo`)** | Ready (`%USERPROFILE%\.cargo\bin`) | Add the Rust bin directory to `PATH` for build commands |
| **MSVC C++ Build Tools + Windows SDK** | Ready on the development PC | Required to build the Windows desktop app |
| **NSIS / WiX** | Not yet installed (Tauri bundler can also auto-download NSIS or install via `winget`) | Verify during Phase 1 / Phase 7 |

---

## 2. Non-Negotiable Coding & Architecture Invariants

1. **Zero Bloat:** No Electron. No heavy background services left running after app exit. No full-window blur/acrylic/liquid-glass shaders.
2. **No Stubs or Silent Failures:** Never ship placeholder buttons, fake data, or swallowed errors. Every error surfaces an actionable remediation in UI + structured log entry in Diagnostics.
3. **Platform Isolation:**
   - All Windows-specific code (`windows-rs`, WinRT, Core Audio, `DoDragDrop`, `MFCreateVirtualCamera`) lives strictly inside `desktop/src-tauri/src/platform/windows.rs` and `windows-vcam/`.
   - macOS equivalents live strictly inside `desktop/src-tauri/src/platform/macos.rs` behind the shared `PlatformBackend` traits in `platform/mod.rs`.
4. **Strict Security Hygiene:**
   - Never commit `.jks`, `.keystore`, `signing.properties`, TLS private keys, local `.env`, or unredacted personal screenshots/logs.
   - Shell/PowerShell Dock actions must support explicit command whitelisting and optional confirmation prompts.
   - Universal Web ShareDrop must bind to LAN/requested interface with a per-session random access token and optional Desktop approval prompt.
5. **Android Lifecycle Discipline:**
   - `BridgeForegroundService` owns a lazy `ModuleManager`: disabled modules allocate zero threads, zero `ContentObserver`s, zero `AudioRecord`/`Camera2`/`MediaCodec` instances.
   - Always target `minSdk = 26`, `targetSdk = 35`, and test R8/ProGuard release minification before declaring any phase finished.
6. **Strict SemVer Versioning (see `VERSIONING.md`):**
   - `PATCH` (`3.3.1`): Bug fixes, crash patches, tiny polish.
   - `MINOR` (`3.3.0`, `3.4.0`): New modules, UI overhauls, QoS/perf upgrades (backward-compatible wire protocol).
   - `MAJOR` (`4.0.0`): Reserved strictly for breaking wire-protocol redesigns or Tier-1 native macOS/iOS launches.

---

## 3. Build, Lint & Verification Commands

*(Exact commands will be activated as each workspace directory is initialized in Phase 1+)*

- **Desktop (Rust + Tauri):**
  - `cargo check --workspace` / `cargo clippy --workspace -- -D warnings`
  - `cargo test --workspace`
  - `npm --prefix desktop run typecheck && npm --prefix desktop run build`
  - `npm --prefix desktop run tauri build` (NSIS/MSI installer)
- **Android:**
  - `./gradlew testDebugUnitTest`
  - `./gradlew lintDebug`
  - `./gradlew assembleRelease` (verified with R8 minification enabled)
- **Browser Extension:**
  - Typecheck + Manifest V3 bundle check + zip packaging
- **Live Device Verification:**
  - `adb devices -l`
  - `adb install -r android/app/build/outputs/apk/release/app-release.apk`
  - `adb logcat -s BridgerDroid:* AndroidRuntime:E`

---

## 4. Strict Phased Execution Plan & Verification Gates

No phase may begin until the previous phase passes its build, automated test, and verification gates:

- **Phase 0 — Architecture, Naming & Specs (CURRENT):**
  - Deliver `ARCHITECTURE.md`, `PROTOCOL.md`, `AGENTS.md`, toolchain audit, and phased roadmap for user approval. Zero source code generated yet.
- **Phase 1 — Toolchain Bootstrap, Core Connectivity & Onboarding:**
  - Install Rust + MSVC Build Tools + Windows SDK; initialize monorepo (`/shared-proto`, `/desktop`, `/android`, `/installer`, `/ios`, `/browser-ext` skeletons).
  - Implement TLS 1.3 pinned Ed25519 transport, mDNS + UDP fallback discovery, `adb track-devices` + `adb reverse`/`forward` auto-tunneling, QR/PIN onboarding wizard, resilient USB↔LAN `SessionResume` failover, Diagnostics & Live Log Viewer, and refined calm Fluent 2 / Material 3 shell UIs.
  - **Gate:** Automated Rust/Kotlin unit tests pass; live USB + LAN pairing and USB-unplug failover verified between this PC and `SM-E426B`.
- **Phase 2 — Clipboard, History & OTP Auto-Fill Bridge:**
  - Two-way text/HTML/image clipboard with loop-prevention hash, searchable/pinnable History UI, sensitive auto-expiry, 3-tier Android background clipboard + 1-click USB ADB Permission Booster, OTP regex/context parser + non-focus-stealing Windows auto-type toast (`SendInput`).
  - **Gate:** Live two-way text+image copy, 60s sensitive expiry, and SMS/Notification OTP auto-type verified on live hardware.
- **Phase 3 — Native Gallery Viewer, Quick Drop & Universal ShareDrop Web Bridge:**
  - `MediaStore` paginated WebP gallery + album filter, Desktop virtualized grid + LRU disk cache, native Win32 `DoDragDrop` (`CF_HDROP`) to external apps, <1s instant screenshot auto-pop, resumable chunked file/folder drop, and zero-install ShareDrop LAN web portal + QR code.
  - **Gate:** Scroll 1,000+ photos smoothly, drag photo directly into Windows browser/Explorer, transfer multi-100 MB file with pause/resume, and test ShareDrop in browser.
- **Phase 4 — Interactive Notifications, Calls/SMS, Media/Telemetry & Remote Power:**
  - Android `NotificationListenerService` ↔ WinRT Toasts with inline Quick Reply & synced dismissal, per-app filters, DND sync, Calls/SMS hub + SMTC two-way media sync + Auto-Pause on incoming call, battery/ringer telemetry, Find My Phone, and Remote PC Power/whitelisted commands.
  - **Gate:** Reply to live notification from Win11 toast, trigger incoming call auto-pause on PC music, ring phone on Silent mode.
- **Phase 5 — Custom PC Dock (Macro Deck) & Wireless/Wired Peripherals:**
  - Customizable grid PC Dock + 5 built-in preset decks + Desk Stand AMOLED-dimmed mode + context-aware foreground app switcher + Core Audio `IAudioSessionManager2` per-app volume mixer & output switcher.
  - Phone trackpad/keyboard/gyro → PC `SendInput`, PC keyboard/mouse → Phone (`BluetoothHidDevice` / ADB bridge), `windows-vcam` (`MFCreateVirtualCamera`) phone webcam, Virtual Mic (`nnnoiseless` RNNoise + guided virtual audio sink), and PC Audio WASAPI Loopback → Phone headphones.
  - **Gate:** Verify live webcam in Windows Camera/browser, per-app mixer slider changes Chrome/Spotify volume live, trackpad latency & dock hotkeys verified.
- **Phase 6 — Screen Mirroring, Browser Extension & macOS/iOS Portability Check:**
  - `MediaCodec` hardware H.264 mirroring + Ultra-Light/Balanced/Crisp presets + adaptive bitrate + Screen-Off mode + phone audio forwarding; Manifest V3 Chrome extension; `cargo check` for `platform/macos.rs` & complete `/ios` SwiftUI companion scaffold.
  - **Gate:** Live mirroring FPS/latency benchmark, Chrome tab handoff, macOS CI/check validation.
- **Phase 7 — Packaging & Zero-Friction Installers:**
  - Windows NSIS/MSI installer configuring private-LAN Windows Firewall rules cleanly + clean uninstaller; local release keystore (gitignored) + R8-minified signed Android APK; Chrome Extension `.zip`.
  - **Gate:** Clean install of Windows `.exe` + R8 release `.apk` with zero ProGuard crashes.
- **Phase 8 — Live End-to-End Verification & Auto-Fix:**
  - Full live hardware checklist on PC + `SM-E426B` (idle RAM <50 MB, CPU <1%, USB↔LAN handoff, every module tested, `logcat` + Desktop logs audited, any One UI/firewall/permission snag fixed and folded into onboarding/installer).
- **Phase 9 — Screenshots, LastWave-Inspired README & `v1.0.0` GitHub Release:**
  - Sanitized/demo-mode screenshots, `README.md`, security audit, GitHub Actions CI/Release workflow, public repo creation under `SenseGamein1`, and `v1.0.0` release with `SHA256SUMS.txt`.
