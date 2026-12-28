# BridgerDroid Versioning Policy (`VERSIONING.md`)

BridgerDroid strictly follows **Semantic Versioning 2.0.0 (`MAJOR.MINOR.PATCH`)** so version numbers stay meaningful and never inflate unnecessarily.

## Rules

| Segment | When to Bump | Examples |
| :--- | :--- | :--- |
| **`PATCH`** (`3.3.1`, `3.3.2`, ...) | Bug fixes, crash patches, security fixes, tiny visual tweaks, dependency bumps with zero breaking changes. | Fixing an Android 15 FGS crash, tuning switch contrast, patching a parser edge case. |
| **`MINOR`** (`3.3.0`, `3.4.0`, `3.5.0`, ...) | New feature modules, significant UI redesigns, QoS/performance architecture upgrades, new metadata/community features — **while remaining backward-compatible on the wire protocol**. | `v3.3.0` (3-Lane QoS, Flagship UI Polish, Wireless Headset, Scratchpad), `v3.4.0` (Community Hub, zero-PII opt-in analytics, feedback alerts). |
| **`MAJOR`** (`4.0.0`, ...) | Reserved strictly for rare, incompatible wire-protocol redesigns (breaking `MIN_SUPPORTED_VERSION`) or full native Tier-1 macOS/iOS launches. | `v4.0.0` (future breaking protocol or Tier-1 Apple suite). |

## Coordinated Release Targets

Every release keeps these version fields synchronized:
- `desktop/src-tauri/Cargo.toml` (`version`)
- `desktop/src-tauri/tauri.conf.json` (`version`)
- `desktop/package.json` (`version`)
- `browser-ext/manifest.json` (`version`)
- `android/app/build.gradle.kts` (`versionName` + monotonically incremented `versionCode`)
- `winget/manifests/s/SenseGamein1/BridgerDroid/<version>/`
- `fastlane/metadata/android/en-US/changelogs/<versionCode>.txt`
