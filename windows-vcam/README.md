# BridgerDroid Windows 11 Virtual Camera (`windows-vcam`)

Implements a real, zero-kernel-driver Windows 11 Media Foundation Virtual Camera COM server (`bridgerdroid_vcam.dll`, CLSID `{B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D55}`).

- Exposes a live `1280x720` `30 fps` `RGB32` (`BGRA`) `IMFMediaSource` / `IMFMediaStream` fed from shared memory `Local\BridgerDroid_VCam`.
- Build with `.\build_vcam.ps1` (MSVC 2022 x64 Build Tools + Windows SDK `mfvirtualcamera.h`).
- Register once (elevated): `regsvr32 /s bridgerdroid_vcam.dll` (or click **Register Virtual Camera** in BridgerDroid Desktop).
- Unregister cleanly: `regsvr32 /u /s bridgerdroid_vcam.dll`.
