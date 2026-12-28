# BridgerDroid v3.3.0 — Phase 0 Audit, Thought-Bomb & Implementation Plan

> **Strict Continuity & SemVer:** `v3.2.0` is live, green on GitHub CI (6/6), and verified at **28.56 MB idle tray RAM (7.89 MB private, 0 idle WebView2 procs)**. This release is strictly **`v3.3.0`** (minor — backward-compatible wire protocol; `v4.0.0` is reserved for breaking protocol redesigns or native Tier-1 macOS/iOS launches).

---

## 1. Exact `v3.2.0` Codebase & Screenshot Audit

Every rough edge identified from the live `v3.2.0` screenshots mapped straight to its root cause in code:

| Area | Root Cause Found in Repo | Fix in `v3.3.0` |
| :--- | :--- | :--- |
| **`107ms` USB latency spikes** (`android-dock.png`) | `proto.rs` & `WireFrame.kt` already define `CHANNEL_CONTROL (0)`, `CHANNEL_BULK (1)`, and `CHANNEL_REALTIME (2)`, yet **neither side uses them**. `session.rs:568` routes everything through one FIFO `mpsc::channel(128)`, and `SessionClient.kt:243/254/269` holds `synchronized(sock)` directly across `128 KB` chunks and thumb batches. | **3-Lane Priority Writer** (Lane 0 Real-Time Control, Lane 1 Live Media w/ drop-old-frame conflation, Lane 2 Bulk paced at `32 KB` slices) on both Rust and Kotlin. Zero wire-breaking change (`CHANNEL_*` header byte already exists). |
| **Gallery opens as `(0)`** (`desktop-gallery.png`) | `gallery.rs` never pre-warms page 1 on session connect; `SecondaryViews.tsx` fires `gallery_list` once on mount and waits on a `1500ms` poll. | Auto-prefetch page 1 (`60` items + albums) immediately upon `LinkLifecycleEvent { connected: true }` and push instant snapshot refresh via Tauri event (`gallery-updated`). |
| **Saturated maroon dark surfaces** (`desktop-home.png`) | `desktop/src/theme.ts:53` sets `neutralSat = Math.max(8, Math.min(18, sat * 0.24))` and `--md-primary-container` saturation up to `~70%`, bleeding intense crimson into every card. | Cap dark neutral surface tint at **3–6%**, keep cards clean charcoal (`#121316`–`#1c1e22`), and reserve strong accent strictly for active pills, primary CTAs, and focus rings. |
| **Raw checkboxes & `<select>` menus** | Exact inventory: **8 raw checkboxes & 11 raw `<select>` elements** (`App.tsx`: 1 cb / 5 sel; `MirrorPeripheralsView.tsx`: 7 cb / 6 sel). | Replace all with reusable `<M3Switch />`, `<M3Segmented />` (for 2–3 options), and `<M3Select />` popover components — zero native browser chrome anywhere. |
| **Legacy `"BirdgerDroid"` check** | Zero active code bugs; only 4 intentional backward-compat lines (`config.rs` legacy dir migration + QR parser accepting old URI). `android-health.png` is simply an old screenshot. | Keep migration lines, replace `android-health.png` with fresh `v3.3.0` capture. |
| **Android Desk Stand chrome & idle card** (`android-deskstand.png`) | `MainActivity` edge-to-edge leaves system status bar & gesture pill visible (`8:11` + `20:11` and dual `55%`). Right card sits empty (`Now Playing · Idle`). | True immersive fullscreen (`WindowInsetsControllerCompat` hiding status & nav bars), `HorizontalPager` swipeable modes, auto-fading chrome (5s idle), 60s CPU/RAM `Canvas` sparklines, and idle right card crossfading to 6 pinned PC Dock hero tiles. |
| **Android Camera filter clip & Sketch canvas** (`android-camera-zoom.png`, `android-sketch.png`) | Horizontal filter chips clip `"V..."` without fade hint; white Sketch box makes `White` ink invisible; Trackpad/Mic/Cam/Sketch all share one vertical scroll. | Segmented top switcher (`Trackpad` · `Cam & Mic` · `Sketch & OCR`), fade-edged filter strip, **dark-slate transparency checkerboard** Sketch canvas w/ thickness + Redo + S-Pen palm rejection (`MotionEvent.TOOL_TYPE_STYLUS`). |
| **Android `Features` & `Health` polish** | `Active` outlined boxes resemble buttons; `Health` bottom text clips and lists every healthy permission loudly. | Clean status dots (`● Active` / `○ Unloaded`), collapse healthy permissions into one expandable **`All Permissions Healthy ✓`** banner, replace harsh mint pill with dark emerald `USB · 4 ms`. |

---

## 2. Original Thought-Bomb Ideas (Scored: User Delight vs RAM / Complexity Cost)

| # | Idea | Why It's Special | Delight | RAM / Cost | Ship in `v3.3.0`? |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **1** | **Instant `Copy` → `QR` / `Send` Zero-Copy Binary Thumbnail Streaming (`tauri` Events)** | Replacing `1400–1800ms` React `setInterval` polling on Gallery, Notifications, Clipboard, and Peripherals with push-based Tauri events (`emit()`) makes tabs feel **instant** AND cuts open-window CPU/IPC traffic significantly while keeping **0 ms idle tray overhead**. | **9.5/10** | **0 MB** / Low | **YES** |
| **2** | **Phone Marketing Name Resolver (`Build.MODEL` → `"Galaxy F42 5G"`) + Inline Rename** | Maps common `SM-E426B`, Pixel, OnePlus, Xiaomi codenames via a tiny ~3 KB local lookup table (zero internet!) + lets users click-to-rename any paired phone right on Home. Instant consumer polish vs raw `samsung SM-E426B`. | **8.5/10** | **~3 KB** / Low | **YES** |
| **3** | **Desk Stand "Smart Idle Shift" + Hardware Volume Rocker → PC Volume** | When PC media is paused, Desk Stand crossfades from a dead `"Idle"` box into 6 instant hero tiles (*Mute Mic*, *Lock PC*, *PC Shot*, *Switch Audio*, *25m Focus Timer*, *Stealth Privacy*). Intercepting phone `VOLUME_UP/DOWN` in Desk Stand lets your desk phone act like a **physical desktop volume knob**. | **9.5/10** | **0 MB** / Low | **YES** |
| **4** | **Desk Stand Auto-Launch on USB + Landscape** | Listening to `ACTION_POWER_CONNECTED` / docked charging while in landscape offers/launches Desk Stand seamlessly (opt-in toggle, off by default so it never surprises users). | **8/10** | **0 MB** / Low | **YES** |
| **5** | **Keycap Badge Renderer for PC Dock Actions** | Parses `"Win+Shift+S"` or `"power: monitor_off"` into tactile rounded keycap chips (`[Win] [Shift] [S]`) + crisp Lucide/Material icons — eliminates raw developer strings on both Desktop & Android. | **8.5/10** | **0 MB** / Low | **YES** |
| **6** | **Smart Adaptive Thermal & Call Guard** | Uses Android's live `BatteryManager.EXTRA_TEMPERATURE` + `TelephonyCallback` state: if phone exceeds `40°C` during Camera/Mirroring, automatically drops FPS `60 → 30` / shows a calm amber pill instead of overheating or killing the stream; smoothly pauses/resumes Camera/Mic across calls. | **9/10** | **0 MB** / Low | **YES** |
| **7** | **1-Tap `Wireless Headset` Acoustic Echo Guard** | Running AudioRelay + Phone Mic simultaneously risks speaker feedback. Auto-prompts/enforces a wired/Bluetooth headset check (`AudioDeviceInfo.TYPE_WIRED_HEADSET`/`BLUETOOTH_A2DP`) + soft noise gate when relaying mic & PC audio together, so users never get howling feedback. | **9/10** | **0 MB** / Low | **YES** |
| **8** | **Zero-Cost Magnetic Screen-Edge Drop Shelf (Opt-In)** | Polls only while the left mouse button is down + cursor nears screen edge (`GetAsyncKeyState(VK_LBUTTON)`) — spawns a tiny frameless pill *only during real drags* and destroys immediately on drop/cancel (**0 idle WebView2 procs!**). | **8.5/10** | **0 MB idle** / Med | **YES** |
| **9** | **On-Demand Single-App Window Launch (Honest Fallback Architecture)** | Full isolated `VirtualDisplay` requires privileged ADB shell/Shizuku on Android 13–15. When USB ADB is active, launch the chosen Android app onto a **dedicated secondary virtual display via `adb shell`** (or cleanly launch the app on screen + open focused PiP mirroring with honest status badge when wireless/unprivileged). **Zero fake stubs.** | **8.5/10** | **0 MB idle** / Med-High | **YES** (clean ADB path + graceful PiP fallback) |
| **10** | **Local Encrypted Clipboard Snippet Vault + Quick Scratchpad** | Reuses `app_data_dir()` JSON storage + existing `CHANNEL_CONTROL` envelope (`ScratchpadSync` msg) for a tiny two-way Markdown/text scratchpad & reusable snippet drawer (email templates, addresses, commands). | **8/10** | **<100 KB** / Low | **YES** |

*(Deferred cleanly to `v3.4.0`: Community Hub website, zero-PII opt-in analytics, and feedback webhook/push alerts.)*

---

## 3. Clean `v3.3.0` Execution Milestones

### M1 — Versioning Policy & Wire Additions
- Create `VERSIONING.md` (strict SemVer policy; `v3.3.0` target, `v4.0.0` reserved).
- Append SemVer rules to `AGENTS.md`.
- Bump versions to **`3.3.0`** (`versionCode = 8`): `Cargo.toml`, `tauri.conf.json`, `desktop/package.json`, `browser-ext/manifest.json`, `android/app/build.gradle.kts`.
- Backward-compatible `shared-proto/schema/bridge.proto` additions (new optional `Envelope` oneof tags, keeping all existing tags untouched):
  - `ScratchpadSync` (field `95`)
  - `AppLaunchRequest` (field `96`) / `AppLaunchResponse` (field `97`)
  - `DeviceFriendlyRename` / optional `friendly_name` field on `TelemetrySnapshot`

### M2 — 3-Lane QoS Transport, Instant Event Push & Reliability
- **Rust (`session.rs`):** Replace single `mpsc::channel(128)` with:
  - Lane 0 (`rx_rt`): `Ping/Pong`, `InputEvent`, `DockTrigger`, `LinkNotice`, `MultiControl`, `AudioMixerCommand` — **always drained first**.
  - Lane 1 (`rx_media`): `MirrorVideoFrame`, `CameraVideoFrame`, `AudioStreamPacket` — **bounded + conflate/drop stale frames** so latency never piles up.
  - Lane 2 (`rx_bulk`): `TransferChunk` (paced at **`32 KB` slices** instead of `128 KB`), `GalleryThumbResponse` — yields between every frame so Lane 0 stays **<8 ms under 2 GB file drops**.
  - Stamp actual `CHANNEL_CONTROL / CHANNEL_REALTIME / CHANNEL_BULK` header bytes.
- **Kotlin (`SessionClient.kt`):** Replace direct `synchronized(sock)` writes with a single dedicated writer coroutine draining 3 priority `Channel`s (matching Lane 0 > Lane 1 drop-stale > Lane 2 paced `32 KB` chunks!).
- **Self-Healing Media & Thermal Guard:** Thermal check (`>40°C` throttles FPS `60 → 30` + amber pill); graceful Camera/Mic/Mirror pause/resume on incoming calls & screen lock/unlock; audio device swap resilience on Windows.
- **Gallery Instant Hydration:** Auto-call `gallery_list("", 0, 60, true)` on connect + emit Tauri `"gallery-updated"` event.
- **HEIC / WebP → JPG / PNG Auto-Convert:** Optional toggle (`convert_heic_webp` in `AppSettings`) using pure-Rust `image` / Windows WIC fallback when pulling Gallery originals or file drops so Windows apps accept every Samsung photo.
- **Timestamp-Aware Handoff Upgrade:** Verify/enhance `browser-ext` + desktop `send_url_to_phone` so YouTube/podcasts preserve exact `&t=` playback seconds (content script snippet or URL query preservation) and Google Maps keeps `@lat,lng` coordinates.

### M3 — Desktop Flagship Material 3 UI Overhaul
- **New Reusable UI Primitives (`desktop/src/components/M3Controls.tsx`):** `<M3Switch />`, `<M3Segmented />`, `<M3Select />` (keyboard-accessible, tonal surface menu), `<KeycapRow />`, `<DeviceNameEditor />`.
- **Theme Fix (`theme.ts`):** Neutral charcoal surfaces (3–6% wallpaper tint cap); real active Windows accent color displayed on the `Windows Accent` swatch dot.
- **Global Rail & Shell (`App.tsx`):** Bottom-left pill shows **connected Android device** (`Galaxy F42 5G · 74% · USB 4ms`) and doubles as the **Multi-Device Quick Switcher**. Zero raw ADB serials on Home; clean friendly names + plain-English pills.
- **Page-by-Page Refinements:**
  - **Home Cockpit:** Calm Hero (friendly name + rename, battery/ETA/temp/storage, `PC Shot`, `Ring`, `Desk Stand`, `Stealth Privacy`) + **Recent 4 Phone Captures** + **Latest Clipboard & OTP** + **Live Now Playing + Audio Output Switcher** + **Unread Notifications Glance**; `Device & Setup` drawer hidden cleanly when healthy/connected.
  - **Gallery:** Auto-loaded on open (zero `(0)` bug!), consistent tonal `Refresh` & outlined `Clear Cache`, HEIC/WebP auto-convert toggle.
  - **Mirror & Cam:** Top segmented tabs (**`Screen Mirroring` · `Virtual Camera` · `Mic & Wireless Headset`**), **1-Tap Wireless Headset Mode** card (with headset check / echo guard), **Single-App Window Launch** drawer (USB ADB virtual display or PiP app launch fallback), tabular status pills instead of raw debug footers.
  - **PC Dock & Audio:** `+ Add Tile`, `+ New Scene`, `Edit` controls right on Dock view, keycap badges, `Auto-switch: Chrome` pill, Master Mute + compact empty mixer state.
  - **Notifications & Rules Drawer:** Tighter 2-row toolbar, unmistakable OFF-state switch contrast, sticky drawer header + sticky `Send Live Test Toast` button while toggles scroll inside.
  - **Settings:** Balanced 2-column grid (move `Tailscale Remote` + `Updates & About` cleanly beneath `Appearance`), real Windows accent swatch dot, `Magnetic Edge Drop Shelf` toggle, `Scratchpad & Snippets` shortcut.
  - **Scratchpad & Snippet Vault + Magnetic Edge Drop Shelf:** Clean lightweight views/overlays (zero idle WebView2 procs!).

### M4 — Android Flagship UI Overhaul
- **Desk Stand Overhaul (`DockScreen.kt`):**
  - True immersive fullscreen via `WindowInsetsControllerCompat` (hides status & nav bars — zero duplicate time/battery).
  - Clean segmented pill (`HUD · Mixer · Dock`) + utility strip (`USB · 4ms · 55% · 28°C`, `Auto-Dim`, `12h/24h`, `Exit`); auto-fade after 5s idle in HUD mode (tap to reveal).
  - `HorizontalPager` swipe between HUD, Vertical Mixer, and Dock; 60s Compose `Canvas` CPU/RAM sparklines; subtle 2px/60s OLED pixel-shift.
  - Idle right card crossfades (`200ms`) into 6 pinned 1-tap hero tiles (*Mute Mic*, *Lock PC*, *PC Shot*, *Switch Audio*, *25m Focus Timer*, *Stealth Privacy*) + Master Volume & Audio Output switcher; live SMTC Album Art + scrub bar when playing.
  - Toggleable **Hardware Volume Buttons → PC Master Volume** + **Auto-Launch Desk Stand on USB Landscape**.
- **PC Dock (`DockScreen.kt`):** Material Symbols icons, `1×1` / `2×1` hero tiles, live stateful glow/tint (Mic Muted crimson, active output, Play/Pause, Privacy Shield), haptics, auto-synced live Volume Mixer (remove manual `Sync` button).
- **Control Tab (`TrackpadScreen.kt`, `SketchPadScreen.kt`):** Top segmented switcher (**`Trackpad` · `Cam & Mic` · `Sketch & OCR`**) — zero scroll conflicts; Camera fade-edged filter strip + Preview Off power saver; **dark-slate checkerboard Sketch canvas** w/ thickness, Redo, S-Pen palm rejection.
- **Home, Features & Health (`MainActivity.kt`, `FeaturesScreen.kt`, `PermissionHealthScreen.kt`):** Dark emerald `USB · 4 ms` pill, hide `Stop Ring` unless ringing, add Quick Actions + Last Synced Clipboard on Home; status dots (`● Active` / `○ Unloaded`) on Features; collapsible **`All Permissions Healthy ✓`** banner + fix bottom clipping on Health; friendly device model name map (`SM-E426B` → `Galaxy F42 5G`).
- **Wireless Headset, Thermal Guard & Scratchpad:** Wire `Wireless Headset` mode, `>40°C` thermal guard, and `Scratchpad` screen/card cleanly into Android.
- **IzzyOnDroid Metadata:** Create `fastlane/metadata/android/en-US/` (`title.txt`, `short_description.txt`, `full_description.txt`, `changelogs/8.txt`).

### M5 — Build, Live Hardware QA, Fresh Screenshots, Demo Clip & `v3.3.0` Release
- Full automated gates: `tsc --noEmit`, Vite build, `cargo clippy --release -- -D warnings`, Rust unit tests (add QoS ordering unit test!), NSIS build, Android `lintDebug` + `testDebugUnitTest` + signed R8 `assembleRelease`.
- Live install on `DESKTOP-SENSER` + `SM-E426B`: verify **<30 MB idle tray RAM (0 idle WebView2 procs)**, **<8 ms Lane 0 RTT during bulk file drop**, Gallery instant auto-load, immersive Desk Stand, Wireless Headset mode, zero raw browser form controls, zero `logcat`/desktop errors.
- Capture all fresh privacy-safe `v3.3.0` Desktop + Android screenshots + **10–15s Demo Clip** (`docs/demo.webm` / `demo.gif` or MP4).
- Update `README.md`, `QA_AUDIT.md`, `winget/manifests/s/SenseGamein1/BridgerDroid/3.3.0/`, secret-audit (never commit `HANDOVER.md`, `SHA256SUMS.txt`, `.jks`, `signing.properties`), push `main` + `v3.3.0`, publish GitHub Release, confirm 6/6 CI green, prune build caches.

---

## 4. Approval Gate
Zero source files have been modified yet. Say **"Go ahead"** (or let me know if you want any tweak — e.g. dropping or renaming any item above) and I will execute **M1 → M5** end-to-end!
