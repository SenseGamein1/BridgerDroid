# Contributing to BridgerDroid

**BridgerDroid is your app and your community.**

It started because connecting an Android phone to a PC shouldn't require a cloud account, gigabytes of telemetry bloat, or brand-locked hardware. Whether you fix a one-line typo, report a quirk on your specific phone, share a `.bdeck` macro pack, improve Linux/macOS support, or build a brand-new module — you're helping shape an open, privacy-first tool that belongs to everyone who uses it.

No contribution is too small, and you don't need to be an expert in Rust, Kotlin, or C++ to jump in.

---

## Ways You Can Contribute

- **Test on your device:** Android OEMs (Samsung One UI, Xiaomi HyperOS, OnePlus OxygenOS, Pixel, Nothing, Motorola) all behave differently. Open a [Device Compatibility report](.github/ISSUE_TEMPLATE/device_compatibility.yml) to tell us what works and what needs work.
- **Report bugs & suggest ideas:** Found a rough edge or have a killer workflow idea? Open a [Bug Report](.github/ISSUE_TEMPLATE/bug_report.yml) or [Feature Request](.github/ISSUE_TEMPLATE/feature_request.yml).
- **Fix bugs or build features:** Pick an open issue (look for `good first issue` or `help wanted`) or propose your own improvement.
- **Improve docs, UX, or translations:** Clearer setup tips, troubleshooting entries for specific OEMs, accessibility fixes, and UI polish are always welcome.
- **Grow macOS, Linux, and iOS support:** The Rust platform traits (`desktop/src-tauri/src/platform/`) and `ios/` SwiftUI scaffold are wide open for community contributors.

---

## Where Everything Lives

Finding your way around the codebase takes two minutes:

| Area | Path | Tech Stack |
|---|---|---|
| **Wire Protocol** | `shared-proto/schema/bridge.proto` | Protobuf v3 (`BD` framed, TLS 1.3) |
| **Desktop Core & Modules** | `desktop/src-tauri/src/` | Rust + Tauri v2 (`core/`, `platform/`, `modules/`) |
| **Desktop UI** | `desktop/src/` | React 19 + TypeScript + Vite (Material 3) |
| **Android App (Shared)** | `android/app/src/main/` | Kotlin + Jetpack Compose |
| **Android Editions** | `android/app/src/standard/` & `android/app/src/full/` | Play-Protect-clean `standard` vs opt-in `full` |
| **Windows Virtual Camera** | `windows-vcam/` | C++ COM DLL (Media Foundation + DirectShow) |
| **Chrome Extension** | `browser-ext/` | Manifest V3 JS |
| **Installer & Packaging** | `installer/`, `winget/`, `fastlane/` | NSIS, Winget, Obtainium/Fastlane |

> **Important Android rule:** Keep `standard` completely free of `READ_SMS`, `CALL_LOG`, `NotificationListenerService`, and `AccessibilityService` permissions or references so it stays 100% Play-Protect clean. Gate sensitive integrations behind `EditionCapabilities` in `src/standard/` and `src/full/`.

---

## Quick Local Development Setup

### Prerequisites
- **Desktop:** [Node.js 20+](https://nodejs.org/), [Rust stable](https://rustup.rs/), and platform Tauri prerequisites (WebView2 + MSVC Build Tools on Windows; `libwebkit2gtk` on Linux; Xcode CLI tools on macOS).
- **Android:** JDK 17 + Android SDK (API 35) — Android Studio or command-line tools.
- **Optional (VCam DLL):** Visual Studio 2022 C++ Build Tools (Windows).

### Run & Verify Locally

```powershell
# 1. Desktop frontend dev / typecheck
npm --prefix desktop ci
npm --prefix desktop run typecheck
npm --prefix desktop run tauri dev

# 2. Desktop Rust lint & unit tests
cargo clippy --release --manifest-path desktop/src-tauri/Cargo.toml -- -D warnings
cargo test --release --manifest-path desktop/src-tauri/Cargo.toml

# 3. Android tests, lint, and debug/release builds (both editions!)
.\android\gradlew.bat -p android testFullDebugUnitTest testStandardDebugUnitTest
.\android\gradlew.bat -p android assembleFullDebug assembleStandardDebug
```

On macOS/Linux, use `./android/gradlew` instead of `.\android\gradlew.bat`.

---

## Submitting a Pull Request

1. **Fork the repo** and create a focused branch from `main` (e.g., `fix/clipboard-image-paste` or `feat/linux-mpris-controls`).
2. **Keep changes scoped:** Small, clear PRs are much faster to review and merge.
3. **Run checks before opening your PR:**
   - Frontend: `npm --prefix desktop run typecheck && npm --prefix desktop run build`
   - Rust: `cargo clippy --release --manifest-path desktop/src-tauri/Cargo.toml -- -D warnings` and `cargo test --release --manifest-path desktop/src-tauri/Cargo.toml`
   - Android (if touched): `testFullDebugUnitTest` + `testStandardDebugUnitTest` and verify both `standard` and `full` flavors compile.
4. **Keep it local-first & private:** Never introduce cloud relays, analytics tracking, or third-party ad SDKs. Read [PRIVACY.md](PRIVACY.md) if you're unsure.
5. **Open your PR** using the pull request template and describe what you tested (OS + phone model if applicable).

Not sure if your idea fits or how to approach an implementation? Open an Issue or Discussion first — we're happy to brainstorm with you before you write a single line of code.

---

## Community Spaces

- **GitHub Issues & PRs:** [SenseGamein1/BridgerDroid/issues](https://github.com/SenseGamein1/BridgerDroid/issues)
- **Community Hub (BridgerBase):** [bridgerbase.sensegamein.workers.dev](https://bridgerbase.sensegamein.workers.dev)
- **Code of Conduct:** Please read [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — we keep this space respectful, welcoming, and constructive for everyone.

Thank you for helping build BridgerDroid!
