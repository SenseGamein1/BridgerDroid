# BridgerDroid — Complete Handover (`HANDOVER.md`)

> **DO NOT COMMIT THIS FILE TO GIT.** Keep `HANDOVER.md` untracked locally.
> **Last Updated:** 2026-12-23
> **Current Repo Path:** `E:\sides\AntigravityProjects\BridgerDroid` (moved from `e:\sides\Antigravity\PhoneLink`)
> **GitHub Repo:** `https://github.com/SenseGamein1/BridgerDroid` (public, MIT License)
> **Creator:** **Shreyansh Mishra** (`sensegamein@gmail.com`)

---

## 1. Current Shipped State (`v2.0.0`)

- **Latest Tag & Commit:** `v2.0.0` (`a27df39` on `main`), unified `versionCode = 4`, `versionName = "2.0.0"`.
- **Previous Releases:** `v1.0.0` (`ba21308`), `v1.1.0` (`7b6ef4c`), `v1.2.0` (`625809a`), `v2.0.0` (`a27df39`).
- **CI Status (Run `50610343227` — ALL 3 JOBS GREEN):**
  - `android`: `4m12s` (`lintDebug` 0 errors, `testDebugUnitTest`, R8 signed APK)
  - `desktop-windows`: `8m33s` (`typecheck`, `vite build`, `cargo clippy -- -D warnings`, `cargo test` 8/8)
  - `desktop-macos-check`: `2m05s` (`vite build`, `cargo check`)
- **Installed Windows App:** `C:\Users\Admin\AppData\Local\BridgerDroid\bridgerdroid-desktop.exe` (`settings.json` + `uninstall.exe` present; `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\BridgerDroid` configured with `--minimized`).
- **Local Signing Keys (strictly gitignored):** `android/release.jks` + `android/signing.properties`.
- **Test Phone:** Samsung Galaxy F42 5G (`SM-E426B`, serial `R9ZR90Q3WPD`, Android 13 / One UI 5.1) — user confirmed reconnected with USB debugging.

### `v2.0.0` Release SHA-256 Checksums (`SHA256SUMS.txt`)
```text
2ad6e0e221a46016457179a03fe0a3f1cdef4f284c62c6340709cfc9780c9d48  BridgerDroid_2.0.0_x64-setup.exe
46f0607de84c30ebe62dbeae9a3d5304a156806df6ddd6fdebff8d17e415f26b  app-release.apk
6e45ce8c0c325297c28fcc0e1efeb76a1fc7ce238690ee41b7924ecdefe076e6  bridgerdroid_vcam.dll
d0ce038d7bca66ee11980272c0b13c8ba0ef27193b29ab00349b028f8d1f0841  BridgerDroid-ChromeExt.zip
```

---

## 2. Diagnosed Root Causes of Reported Bugs

1. **Android Camera Crash (`CameraStreamModule.kt`):**
   - `yuv420ToJpeg` previously copied `yBuf/vBuf/uBuf` directly without respecting `rowStride` / `pixelStride` (crashes/corrupts on Samsung semi-planar NV12/NV21 buffers).
   - Missing runtime `CAMERA` permission guard, missing lock around `cameraDevice`/`captureSession`/`imageReader`, missing `SCALER_STREAM_CONFIGURATION_MAP` size selection, and missing `try/catch` around `createCaptureSession` / `setRepeatingRequest`.
   - **Status:** Fixed in `CameraStreamModule.kt` (needs Gradle build + live `SM-E426B` verification).
2. **Windows Virtual Camera Not Listed in Zoom/Discord/OBS/Camera (`bridgerdroid_vcam.cpp` + `windows.rs`):**
   - `regsvr32 bridgerdroid_vcam.dll` only registers `HKCR\CLSID\{B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D55}`.
   - Windows 11 apps only enumerate Media Foundation virtual cameras created via **`MFCreateVirtualCamera(MFVirtualCameraType_SoftwareCameraSource, MFVirtualCameraLifetime_Session, MFVirtualCameraAccess_CurrentUser, ...)`** + `IMFVirtualCamera::Start(nullptr)`.
   - **Next Action:** Add `MFCreateVirtualCamera` session host activation in `desktop/src-tauri/src/platform/windows.rs` (plus `HKCU\Software\Classes\CLSID\...` registration fallback so zero admin rights are needed) and show a live local Camera preview inside BridgerDroid.
3. **No Native Phone Mic Input Registered on Windows (`windows.rs` + `dock.rs`):**
   - `run_waveout_player` in `windows.rs` always opens `WAVE_MAPPER` (default speakers!) instead of routing PCM16 specifically to `CABLE Input` when VB-Cable is installed.
   - **Next Action:** Enumerate both render (`eRender`, looking for `CABLE Input` / `VB-Audio` / `VoiceMeeter`) and capture (`eCapture`, looking for `CABLE Output`) endpoints, let `waveOutOpen` target the matched virtual cable device index directly (keep speakers strictly behind Monitor toggle), and build an **Audio & Camera Readiness Card** with live Mic VU test + guided VB-Cable install trigger.
4. **Hardware Screen Mirroring Fails (`dock.rs` + `SecondaryTabs.tsx` + Android):**
   - Only `MirrorControl` protobuf signaling and `latest_mirror_frame` DTO exist — there is **no `MirrorModule.kt`** on Android and **no WebCodecs `VideoDecoder` canvas** on Desktop yet.
   - **Next Action:** Implement `MirrorModule.kt` (`MediaProjection` + `VirtualDisplay` + `MediaCodec` H.264, `Ultra-Light 540p/30fps`, `Balanced 720p/60fps`, `Crisp 1080p/60fps`, Screen-Off AMOLED overlay, Android 10+ `AudioPlaybackCaptureConfiguration` forwarding) + Desktop WebCodecs/canvas viewer.
5. **Idle Breathing / Pulsing Animations:**
   - Removed `@keyframes m3Pulse`, `.m3-status-dot.pulsing`, indeterminate pulse in `desktop/src/styles.css`, and `rememberInfiniteTransition` in `android/.../MainActivity.kt`.
   - Replaced with static `tabular-nums` pills (`USB · 4 ms` emerald / `LAN · 11 ms` accent).
6. **Home Screen Clutter & `README.md` Contradictions:**
   - Removed redundant 5-card `Quick Launch Features` grid from `desktop/src/App.tsx`.
   - Fixed `README.md` contradictions (Virtual Camera, Screen Mirroring `v2.1`, Chrome Extension `v2.0.0`, full `Features` parity with `Why BridgerDroid?`, `Architecture Overview`, `Contributing`).

---

## 3. Edits Already Applied in `E:\sides\AntigravityProjects\BridgerDroid` (Uncompiled — Needs Build/Test)

- [CameraStreamModule.kt](file:///E:/sides/AntigravityProjects/BridgerDroid/android/app/src/main/java/io/bridgerdroid/app/modules/CameraStreamModule.kt) — Stride-aware YUV_420_888→NV21 converter, runtime permission check, `lock` + `sessionToken` lifecycle safety, `pickBestYuvSize`, `ultrawide` lens support, `_lastError` flow.
- [MainActivity.kt](file:///E:/sides/AntigravityProjects/BridgerDroid/android/app/src/main/java/io/bridgerdroid/app/ui/MainActivity.kt) — Static `tabular-nums` `StatusChip` (zero idle animation, emerald for USB, accent for LAN).
- [styles.css](file:///E:/sides/AntigravityProjects/BridgerDroid/desktop/src/styles.css) — Killed `@keyframes m3Pulse`, added `.m3-num` (`tabular-nums`), `.connected-lan`, and `@media (max-width: 820px)` narrow-snap icon-rail collapse.
- [App.tsx](file:///E:/sides/AntigravityProjects/BridgerDroid/desktop/src/App.tsx) — Removed 5-card Quick Launch clutter on Home, switched header status pill to calm static `tabular-nums` pill.
- [README.md](file:///E:/sides/AntigravityProjects/BridgerDroid/README.md) — Fixed all contradictions & added missing feature entries.

---

## 4. Remaining `v2.1.0` Execution Checklist

### Phase A — Finish Critical Fixes & Build
- `windows.rs` + `dock.rs`: Implement `MFCreateVirtualCamera` session start/stop (`HKCU` CLSID fallback), `waveOutOpen` explicit device-index routing to `CABLE Input`, capture endpoint (`CABLE Output`) detection, and **Audio & Camera Readiness Card** (with live Mic VU test + local Camera preview).
- `android/.../modules/MirrorModule.kt` + `BridgeForegroundService.kt` + `SecondaryTabs.tsx`: Full hardware screen mirroring (`MediaProjection` + `MediaCodec` H.264 + WebCodecs `VideoDecoder` + `Ultra-Light 540p/30fps` + Screen-Off + audio forwarding). Note: keep `ServiceCompat.startForeground` type flags matching currently granted permissions so Android 14+/API 35 never throws `SecurityException` on boot.

### Phase B — UI Upgrades (Zero Blur, Low-End Friendly)
- **Desktop:** System Tray Quick-Flyout (`380×520`), `Ctrl+K` Command Palette, Dynamic Pill for ongoing events (OTPs, deliveries, rides, timers, Termux jobs), split **Calls & SMS** to sidebar + **Rules & Privacy** to slide-over panel (with **Visual Toast Style Previewer**), upgraded Gallery (sticky Month/Year scrubber, filter chips, hover actions, Shift-click multi-select bar), floating OTP & Screenshot cards (with `[Extract Text (OCR)]` & drag-handle).
- **Android:** **Desk Stand 2.0** (3 swipeable modes: Pro Clock/PC HUD w/ `2px`/60s pixel-shift, Physical Vertical Audio Mixer, Stateful PC Dock Grid), Quick Settings Tiles (Wake, Lock, Mute PC Mic, Send Clipboard, Open Desk Stand, Toggle ShareDrop), Material You `4×1`/`4×2` Home Widget, **Pro Trackpad** (modifier bar, right-edge scroll strip, Presentation Mode w/ volume rocker), `HapticFeedbackConstants` haptics.

### Phase C — High-Value New Features
- Sketch/Signature Pad (transparent PNG → Win clipboard)
- Camera-to-PC OCR & Barcode/QR Auto-Type (ML Kit → `SendInput`)
- Auto-Privacy Shield process watcher (OBS, Discord, Zoom, Meet, Teams)
- One-tap Workspace / Audio Scenes on PC Dock
- Edge-Slide Multi Control upgrade
- Explorer Right-Click `"Send to Phone"` (`installer/firewall-hooks.nsh`) + Chrome Extension right-click send
- Offline `"Deliver When Home"` Share Sheet queue
- Drag-and-Drop APK Sideloader & Quick App Backup
- Built-in Tauri v2 Auto-Updater (SHA-256 verified)

### Phase D — Verify, Capture Screenshots, Publish `v2.1.0` & Clean Disk
1. Add **Native Gallery** and **Horizontal Desk Stand** screenshots near the top of `README.md` (Android screenshots stay above PC screenshots).
2. Remove unused `Mic` import in `App.tsx` if flagged by `tsc`!
3. Run Desktop checks:
   ```powershell
   $env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
   npm --prefix desktop run typecheck
   npm --prefix desktop run build
   cargo clippy --release --manifest-path desktop/src-tauri/Cargo.toml -- -D warnings
   cargo test --release --manifest-path desktop/src-tauri/Cargo.toml
   npm --prefix desktop run tauri build
   ```
4. Run Android checks:
   ```powershell
   cd android; .\gradlew.bat lintDebug testDebugUnitTest assembleRelease --no-daemon
   ```
5. Live test on `SM-E426B` (`adb install -r` + `logcat`), Windows NSIS `/S` install, Camera (no crash!), Mic routing, Screen Mirroring, Desk Stand 2.0, and Tray Flyout.
6. Secret-scan (exclude `HANDOVER.md`, `.jks`, `signing.properties`), bump `version` to `2.1.0` / `versionCode = 5`, update `SHA256SUMS.txt` & `winget/`, commit, tag `v2.1.0`, push, verify all 3 CI jobs green, create GitHub Release, then prune `target/debug`, `target/release/{build,incremental}`, and `android/app/build/{intermediates,tmp,kotlin,outputs/apk/debug}` to keep `E:` lean.

---

## 5. Non-Negotiable Constraints
- Zero Electron, zero heavy blur/acrylic/liquid-glass shaders.
- Every toggle/feature must be user-disableable.
- Credit **Shreyansh Mishra** / `sensegamein@gmail.com`.
- Never commit `HANDOVER.md`, `.jks`, `.keystore`, `signing.properties`, or personal screenshots.
- Preserve `E:` and `C:` free disk space.

---

## v3.5.0 Release Snapshot (2026-12-29)
- **Status:** Shipped & live-verified on Windows 11 + Android (SM-E426B) + BridgerBase (https://bridgerbase.sensegamein.workers.dev).
- **BridgerBase:** D1 migration  002_granular_alerts.sql applied, lert_chat = 1, ADMIN_SECRET rotated & verified (HTTP 200 on /api/admin/login + /api/admin/overview), live GitHub stats synced (113 real downloads, 14 stars), Worker  923007e-ce5f-4869-b1ad-49b269f2629e deployed.
- **Live Hardware Verification:**
  - Windows Desktop (BridgerDroid_3.5.0_x64-setup.exe, ProductVersion=3.5.0): 29.59 MB WS / 12.32 MB priv / 0 idle WebView2 / Responding=True
  - Android Signed Full APK (pp-release.apk): versionCode=13 minSdk=26 targetSdk=35 |     versionName=3.5.0
- **Checksums (3.5.0):**
  - BridgerDroid_3.5.0_x64-setup.exe: `093E70450A56DFB9138634D06DC3605FD51B81E3E65A5634F63836A13E0ECD90`
  - pp-release.apk: `C2CCBB88DE3A9235340D8F177E41859F212E1D02C19F5F3FA500081316B6366A`
  - BridgerDroid-v3.5.0-standard.apk: `1E3504F7AE941EFBA7F4F89C377F2B120EDF750D99036348D1E7EC9EC759D861`
  - BridgerDroid-ChromeExt.zip: `7CF43BFDA06C65E83257D84986CC3E9B9BCD8EA149239D363721AB676C0C1009`