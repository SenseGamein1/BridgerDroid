# BirdgerDroid Windows Virtual Camera (`windows-vcam`)

> **Status: Architecture Placeholder (Roadmap)**

This crate is reserved for a standalone Rust/C++ COM `IMFMediaSource` DLL registered via the Windows 11 Media Foundation `MFCreateVirtualCamera` API (zero unsigned kernel drivers).

Until this DLL is implemented and signed, BirdgerDroid's **Mirror & Cam** controls send camera configuration messages over the encrypted session while Android 14+ users can use native **USB Webcam** mode directly alongside BirdgerDroid.
