## What does this PR do?

<!-- Briefly describe the fix, feature, or improvement and why it helps the community. -->

- Closes # (optional)

## Platforms / Components Touched

- [ ] Desktop Rust (`desktop/src-tauri`)
- [ ] Desktop UI (`desktop/src`)
- [ ] Android (`android/` — Standard & Full)
- [ ] Windows Virtual Camera (`windows-vcam/`)
- [ ] Chrome Extension (`browser-ext/`)
- [ ] Docs / Packaging / CI

## Testing Done

<!-- Tell us what you tested and on which OS / Android device model. -->

- [ ] `npm --prefix desktop run typecheck` & `npm --prefix desktop run build` (if Desktop UI touched)
- [ ] `cargo clippy --release --manifest-path desktop/src-tauri/Cargo.toml -- -D warnings` & `cargo test --release` (if Rust touched)
- [ ] Both `standard` and `full` Android flavors compile and pass unit tests (if Android touched)
- [ ] Standard Android edition stays free of SMS / Call / NotificationListener / Accessibility permissions

## Screenshots / Clips (if UI changed)

<!-- Optional, but super helpful for reviewers! -->
