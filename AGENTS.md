# BridgerDroid — Agent & Engineering Guide (`AGENTS.md`)

Governs development, verification, and release engineering across the BridgerDroid monorepo (`desktop/`, `android/`, `windows-vcam/`, `shared-proto/`, `browser-ext/`, `telemetry-worker/`, `ios/`, `installer/`).

> **Community & AI-Assisted Contributions:** Community pull requests — including well-scoped AI-assisted PRs — are warmly welcome as long as they follow the invariants below, respect `CONTRIBUTING.md`, and pass all CI checks.

---

## 1. Local Toolchain & Hardware Baseline

| Component | Baseline |
| :--- | :--- |
| **Host & Device** | Windows 11 x64 (`DESKTOP-SENSER`) · Test phone: Samsung Galaxy F42 5G (`SM-E426B`, Android 13 / One UI 5.1) |
| **Node.js / JDK / SDK** | Node `v24.19.0` · Temurin JDK 17 (`JAVA_HOME`) · Android SDK `android-35` / `build-tools 35.0.0` · ADB `37.0.1` |
| **Rust / Native** | Rust (`%USERPROFILE%\.cargo\bin` — prepend to `PATH`) · MSVC C++ Build Tools + Windows SDK · Tauri NSIS bundler |
| **Git / GitHub** | `git` + `gh` authenticated as `SenseGamein1` (`main` branch, MIT) |

---

## 2. Non-Negotiable Coding & Architecture Invariants

1. **Zero Bloat:** No Electron. No heavy background services left running after app exit. No full-window blur/acrylic/liquid-glass shaders or idle breathing/pulsing animations (`tabular-nums` static pills only). Keep hibernated tray idle RAM `<30 MB` WS with `0` idle WebView2 children (lazy-create/destroy flyout).
2. **No Stubs or Silent Failures:** Never ship placeholder buttons, fake data, or swallowed errors. Every error surfaces an actionable remediation in UI plus a structured log entry in Diagnostics.
3. **Platform Isolation:**
   - All Windows-specific code (`windows-rs`, WinRT, Core Audio, `SHDoDragDrop`, `IMFMediaSourceEx` / `MFCreateVirtualCamera`) lives strictly inside `desktop/src-tauri/src/platform/windows.rs` and `windows-vcam/`.
   - macOS equivalents live strictly inside `desktop/src-tauri/src/platform/macos.rs` behind the shared `PlatformBackend` traits in `platform/mod.rs`.
   - Keep blocking COM/FrameServer/CoreAudio Tauri commands off the UI thread (`async` + `tauri::async_runtime::spawn_blocking`).
4. **Strict Security & Privacy Hygiene:**
   - Never commit `.jks`, `.keystore`, `signing.properties`, `keystore.properties`, `local.properties`, TLS private keys (`*.pem`, `*.key`, `*.crt`), `.env*`, `.dev.vars*`, `.admin-note.txt`, `HANDOVER.md`, `.ai/`, or unredacted personal screenshots/logs.
   - `telemetry-worker/` is intentionally untracked in git — never `git add telemetry-worker/`.
   - Shell/PowerShell Dock actions must enforce explicit command whitelisting and optional confirmation prompts.
   - Universal Web ShareDrop must bind to the LAN/requested interface with a per-session random access token and optional Desktop approval prompt.
   - Keep `Anonymous daily count` explicitly disclosed and user-toggleable per `PRIVACY.md` (zero PII, never hidden).
5. **Android Lifecycle & Play-Protect Flavor Discipline:**
   - `BridgeForegroundService` owns a lazy `ModuleManager`: disabled modules allocate zero threads, zero `ContentObserver`s, and zero `AudioRecord`/`Camera2`/`MediaCodec` instances.
   - Keep `MirrorForegroundService` isolated for Android 14+/15 FGS consent compliance.
   - Target `minSdk = 26`, `targetSdk = 35`, and verify R8/ProGuard release minification before declaring Android work complete.
   - **Strict Play-Protect Rule:** The `standard` flavor must **never** contain `READ_SMS`, `CALL_LOG`, `NotificationListenerService`, or `AccessibilityService` permissions or code. Those capabilities belong strictly to `full`.
6. **Key Runtime Invariants:**
   - `TransferComplete` must stay on `CHANNEL_BULK` so completion frames never overtake queued file-chunk payloads.
   - Windows Virtual Camera registers in `HKLM` only (never `HKCU`).
   - `telemetry-worker/` remains intentionally untracked in git.
7. **Strict SemVer Versioning (see `VERSIONING.md`):**
   - `PATCH` (`3.x.y`): Bug fixes, crash patches, tiny polish.
   - `MINOR` (`3.x.0`): New modules, UI overhauls, QoS/perf upgrades (backward-compatible wire protocol).
   - `MAJOR` (`4.0.0`): Reserved strictly for breaking wire-protocol redesigns or Tier-1 native macOS/iOS launches.

---

## 3. Build, Lint & Verification Commands

- **Desktop (PowerShell):**
  - `$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"`
  - `npm --prefix desktop run typecheck && npm --prefix desktop run build`
  - `cargo clippy --release --manifest-path desktop/src-tauri/Cargo.toml -- -D warnings`
  - `cargo test --release --manifest-path desktop/src-tauri/Cargo.toml`
  - `npm --prefix desktop run tauri build` (NSIS installer)
- **Android (Dual Flavors — `full` & `standard`):**
  - `cd android; .\gradlew.bat testFullDebugUnitTest testStandardDebugUnitTest lintVitalFullRelease lintVitalStandardRelease assembleFullRelease assembleStandardRelease --no-daemon`
- **Browser Extension / Telemetry Worker:**
  - `browser-ext/`: Manifest V3 check + zip packaging
  - `telemetry-worker/`: `npm --prefix telemetry-worker run typecheck && npm --prefix telemetry-worker test`
- **Live Device Verification (`SM-E426B`):**
  - `adb devices -l`
  - `adb install -r android/app/build/outputs/apk/full/release/app-full-release.apk`
  - `adb logcat -s BridgerDroid:* AndroidRuntime:E`

> *Historical Note:* The original pre-`v1.0.0` Phase 0–9 bootstrap roadmap has been archived to `%USERPROFILE%\.gemini\dc-memory\projects\bridgerdroid-archive.md`.

---

## 4. Headless Worker Rules (`agy` / `run-agy-worker.ps1`)

When `agy` is invoked headlessly to execute `.ai/WORKER_TASK.md`, ALL rules below are mandatory:

1. **Strict Scope to `.ai/WORKER_TASK.md`:** Read `.ai/WORKER_TASK.md` first and edit **ONLY** the files explicitly listed under allowed/target files. Never modify files listed under `Do Not Touch`, never refactor unrelated code, and never invent extra features or cleanup outside the task.
2. **No Git Auto-Commits or Branch/History Edits:** Never run `git commit`, `git push`, `git tag`, `git merge`, `git rebase`, `git reset`, `git checkout --`, `git clean`, or branch-switching commands. Leave all edits uncommitted in the working tree for lead review and `git diff` audit.
3. **Forbidden Files (Never Read/Modify/Stage Unless Explicitly Named in `.ai/WORKER_TASK.md`):**
   - Secrets & local config: `*.jks`, `*.keystore`, `*.p12`, `*.pfx`, `*.pem`, `*.key`, `*.crt`, `signing.properties`, `keystore.properties`, `local.properties`, `.env*`, `.dev.vars*`, `.admin-note.txt`, `.wrangler/`, `HANDOVER.md`.
   - Governance, CI & release metadata: `AGENTS.md`, `VERSIONING.md`, `PRIVACY.md`, `.github/workflows/*`, `winget/*`, `fastlane/*`, `obtainium.json`, `SHA256SUMS.txt`.
4. **Forbidden System & Dependency Actions:** Never delete or modify files/directories outside `E:\sides\AntigravityProjects\BridgerDroid`, never install global packages, never run `wrangler deploy` / `gh release`, and never add or upgrade dependencies (`Cargo.toml`, `package.json`, `build.gradle.kts`) unless `.ai/WORKER_TASK.md` explicitly requests it.
5. **Verification Discipline & Stop Condition:** Run only the exact build/lint/test commands specified in `.ai/WORKER_TASK.md`. If a command fails twice with the same error, stop immediately and report the exact failure output instead of guessing workarounds or weakening checks/lints.
6. **Concise Handoff Output:** Finish with a short summary listing: (a) modified files, (b) exact verification command outcomes (pass/fail), and (c) any blockers or ambiguities.
